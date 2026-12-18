'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, dialog, shell, nativeTheme, Notification, desktopCapturer, safeStorage, nativeImage, powerMonitor, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { normalizeNavigation, cleanSettings, cleanIdentity, cleanBookmarkFavicon, createProfileStore } = require('./model.cjs');
const { createReleaseUpdater } = require('./release-updater.cjs');
const { createNeoController } = require('./neo-controller.cjs');
const { Neo } = require('./neo-client.cjs');
const { createTokenStore, tokenFromAuthResponse, isLogoutResponse, applyWebSessionHeaders } = require('./neo-token.cjs');
const { isProtectedURL, contextURL, inspectAttachedPage } = require('./context.cjs');
const {avatarAddress,fetchProfileAvatar,composeBadge,iconFile}=require('./profile-avatar.cjs');
const {createVault,loginOrigin}=require('./password-vault.cjs');
const {historyUrl,findHistoryMatches}=require('./address-history.cjs');
const {siteOrigin,canChooseVisibility,canShareTab,connectionStatus}=require('./site-info.cjs');
const UI = path.resolve(__dirname, '../ui/index.html');
const UI_URL = pathToFileURL(UI).href;
const SIDEBAR=path.resolve(__dirname,'../ui/sidebar.html');
const SIDEBAR_URL=pathToFileURL(SIDEBAR).href;
const ICON = path.resolve(__dirname, '../..', 'assets/Astra.png');
const CHATNEO = 'https://chatneoai.vercel.app/';
const KINDS = new Set(['home','history','bookmarks','downloads','settings','passwords']);
const vaults=new Map(),vaultTabs=new WeakMap();
const disposableTestProfile=path.basename(process.env.ASTRA_TEST_PROFILE||'').startsWith('astra-browser-test-');
const vaultLoopback=process.env.ASTRA_VAULT_SMOKE_TEST==='1'&&disposableTestProfile;
const BLOCKED = ['doubleclick.net','googlesyndication.com','googleadservices.com','google-analytics.com','connect.facebook.net','analytics.tiktok.com'];
const browsers = new Set();
const profiles = new Map();
const configuredSessions = new WeakSet();
const sessionReady = new WeakMap();
const tokenStores = new WeakMap();
const viewLayouts = new WeakMap();
const neoDebuggerListeners = new WeakSet();
const neoDebuggerAttached = new WeakSet();
const ghostSessions = new Map();
function placeView(view,visible,bounds) {
  const previous=viewLayouts.get(view)||{};
  if(previous.visible!==visible)view.setVisible(visible);
  const key=bounds ? `${bounds.x},${bounds.y},${bounds.width},${bounds.height}` : previous.key;
  if(visible && key!==previous.key)view.setBounds(bounds);
  viewLayouts.set(view,{visible,key});
}
let store, updater, persistTimer, quitting=false, quitReady=false;
const version = app.getVersion();
app.setName('Astra');
app.setAppUserModelId('com.amigointelligence.astra');
app.setPath('userData', process.env.ASTRA_TEST_PROFILE || process.env.ASTRA_PREVIEW_PROFILE || path.join(app.getPath('appData'), 'Amigo Intelligence', 'Astra'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', (_event, argv) => {
  const requested=store&&requestedProfile(argv);
  const win = requested ? openProfileWindow(requested) : [...browsers].find(b=>b.profileId===store?.config.activeProfile)||[...browsers][0];
  if (win) { if (win.win.isMinimized()) win.win.restore(); win.win.focus(); const raw = argv.find(a => /^https?:\/\//i.test(a)); const url=raw&&webURL(raw); if (url) win.newTab(url); }
});

function webURL(value) { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } }
function originOf(value) { try { return new URL(value).origin; } catch { return ''; } }
function requestedProfile(argv){
  const id=argv.find(a=>/^--astra-profile=[A-Za-z0-9_-]{1,80}$/.test(a))?.slice(16);
  return store?.config.profiles.some(p=>p.id===id)?id:null;
}
function openProfileWindow(id){
  if(!store?.config.profiles.some(p=>p.id===id))return null;
  store.config.activeProfile=id;store.saveConfig();
  const existing=[...browsers].find(b=>b.profileId===id&&!b.private&&!b.closing&&!b.win.isDestroyed());
  const browser=existing||new AstraWindow(id,false,undefined,{restore:true});
  if(browser.win.isMinimized())browser.win.restore();
  if(browser.win.isVisible())browser.win.focus();
  else browser.win.once('ready-to-show',()=>{if(!browser.win.isDestroyed())browser.win.focus();});
  return browser;
}
async function withAccountAvatar(session,identity,token,previous,force=false){
  const avatarSource=avatarAddress(identity?.avatarUrl);
  if(!avatarSource)return {...identity,avatar:'',avatarSource:''};
  const cached=previous?.id===identity.id&&previous.avatarSource===avatarSource?previous.avatar:'';
  if(cached&&!force)return {...identity,avatar:cached,avatarSource};
  try{const avatar=await fetchProfileAvatar({session,nativeImage,url:avatarSource,token});return {...identity,avatar:avatar||cached||'',avatarSource};}
  catch{return {...identity,avatar:cached||'',avatarSource};}
}
function notifyAll() { for (const browser of browsers) browser.publish(); }
function profileData(id) { if (!profiles.has(id)) profiles.set(id, store.loadProfile(id)); return profiles.get(id); }
function localVault(id){
  if(!vaults.has(id))vaults.set(id,createVault({file:path.join(app.getPath('userData'),'profiles',id,'password-vault.json'),safeStorage,profileId:id,allowLoopback:vaultLoopback}));
  return vaults.get(id);
}
function cleanVaultSession(){for(const vault of vaults.values())vault.lock();notifyAll();}
function scheduleSave() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { for (const [id, data] of profiles) store.saveProfile(id, data); }, 350);
}
function saveNow() { clearTimeout(persistTimer); for (const [id, data] of profiles) store.saveProfile(id, data); }
function trustedSender(event) {
  if(event.senderFrame!==event.sender.mainFrame)return null;
  const OVERLAY_URL = pathToFileURL(path.resolve(__dirname, '../ui/overlay.html')).href;
  return [...browsers].find(b => b.win.webContents===event.sender&&event.senderFrame.url===UI_URL || b.sideView?.webContents===event.sender&&event.senderFrame.url===SIDEBAR_URL || b.overlayView?.webContents===event.sender&&event.senderFrame.url===OVERLAY_URL);
}
function backgroundColor(data) { return data.settings.theme === 'dark' || data.settings.theme === 'system' && nativeTheme.shouldUseDarkColors ? '#1d1e20' : '#ffffff'; }
function configureGhostSession(ses, settings) {
  ses.setUserAgent(ses.getUserAgent().replace(/\sElectron\/[\w.]+/g,'').replace(/\sastra-browser\/[\w.-]+/gi,'') + ` Astra/${version}`);
  ses.setPermissionCheckHandler(() => false);
  ses.setPermissionRequestHandler((_wc,_permission,callback) => callback(false));
  ses.webRequest.onBeforeRequest((details,callback) => {
    let block=false;
    if(settings?.blockTrackers && details.resourceType!=='mainFrame'){
      try { const host=new URL(details.url).hostname; block=BLOCKED.some(domain=>host===domain||host.endsWith('.'+domain)); } catch {}
    }
    callback({cancel:block});
  });
  ses.webRequest.onBeforeSendHeaders((details,callback) => {
    const headers={...details.requestHeaders};
    if(settings?.doNotTrack){headers.DNT='1';headers['Sec-GPC']='1';}
    callback({requestHeaders:headers});
  });
  ses.on('will-download',(_event,item)=>item.cancel());
  return Promise.resolve();
}
function saveNativeAccount(data, profileId, token, identity) {
  let tokens = tokenStores.get(data);
  if (!tokens) {
    tokens = createTokenStore({ safeStorage, read: () => data.neoToken, write: value => { data.neoToken = value; } });
    tokenStores.set(data, tokens);
  }
  tokens.set(token);
  data.neoIdentity = cleanIdentity(identity);
  store.saveProfile(profileId, data);
  notifyAll();
}

class AstraWindow {
  constructor(profileId = store.config.activeProfile, isPrivate = false, initialURL, options={}) {
    this.profileId = profileId; this.private = isPrivate;
    this.vault=isPrivate?null:localVault(profileId);
    this.data = isPrivate ? JSON.parse(JSON.stringify(profileData(profileId))) : profileData(profileId);
    if (isPrivate) { this.data.history = []; this.data.downloads = []; this.data.session = { tabs: [] }; }
    this.tabs = []; this.activeId = null; this.closedTabs = []; this.sidebar = false;
    this.top = 94; this.left = 0; this.popups = new Set(); this.findText = '';
    this.htmlFullscreen = false;
    this.contextAttached=true;this.contextMode='tab';this.selectedScreen=null;
    this.session = session.fromPartition(isPrivate ? `astra-private-${crypto.randomUUID()}` : `persist:astra-${profileId}`);
    this.win = new BrowserWindow({
      title: isPrivate ? 'Astra — Ghost' : 'Astra', width: 1320, height: 880, minWidth: 740, minHeight: 520,
      show: false, frame: false, paintWhenInitiallyHidden:true, autoHideMenuBar: true, icon: ICON, backgroundColor: backgroundColor(this.data),
      webPreferences: { preload: path.join(__dirname,'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: true, backgroundThrottling:false },
    });
    if (!this.private) {
      this.tokens = tokenStores.get(this.data);
      if (!this.tokens) {
        this.tokens = createTokenStore({
          safeStorage,
          read: () => this.data.neoToken,
          write: value => { this.data.neoToken = value; this.changed(); },
        });
        tokenStores.set(this.data, this.tokens);
      }
    } else this.tokens = null;
    browsers.add(this); this.sessionReady=this.configureSession();
    this.neo=createNeoController({session:this.session,isPrivate,getToken:()=>this.tokens?.value||'',onExpired:token=>{if(this.tokens?.value===token)this.clearNeoSession();},send:packet=>this.sendCommand(packet)});
    this.identity=this.private?null:cleanIdentity(this.data.neoIdentity);
    this.applyProfileBadge();
    this.win.loadFile(UI);
    this.win.webContents.on('did-finish-load', () => this.publish());
    this.win.once('ready-to-show', () => { this.win.show(); this.publish(); });
    this.win.on('resize', () => { this.layout(); this.publish(); });
    this.win.on('maximize', () => this.publish()); this.win.on('unmaximize', () => this.publish());
    this.win.on('enter-full-screen', () => { this.layout(); this.publish(); });
    this.win.on('leave-full-screen', () => { this.layout(); this.publish(); });
    this.win.on('close', () => { if(!quitting){this.closing=true;this.persistSession();saveNow();} if(!this.private&&typeof this.session.cookies.flushStore==='function')this.session.cookies.flushStore().catch(()=>{}); });
    this.win.on('closed', () => {
      for (const tab of this.tabs) { this.destroyTabView(tab); this.releaseGhostSession(tab); }
      if (this.sideView && !this.sideView.webContents.isDestroyed()) this.sideView.webContents.close();
      if (this.overlayView && !this.overlayView.webContents.isDestroyed()) this.overlayView.webContents.close();
      for (const popup of this.popups) if (!popup.isDestroyed()) popup.close();
      browsers.delete(this);
      this.neo.dispose();
      if (this.private) this.session.clearStorageData().catch(() => {});
    });
    this.win.webContents.on('will-navigate', event => event.preventDefault());
    this.win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
    this.attachKeys(this.win.webContents);
    if (initialURL) this.newTab(initialURL);
    else if (options.restore && !isPrivate && this.data.settings.restoreSession && this.data.session?.tabs?.length) {
      const saved = this.data.session;
      for (const tab of saved.tabs.slice(0,40)) this.newTab(tab.url, { activate:false, pinned:!!tab.pinned, lazy:true });
      this.activate(this.tabs[Math.min(saved.activeIndex || 0, this.tabs.length - 1)]?.id);
    } else this.newTab();
  }
  changed() { if (!this.private) scheduleSave(); notifyAll(); }
  applyProfileBadge(){
    if(process.platform!=='win32'||this.private||this.win.isDestroyed())return;
    const profile=store.config.profiles.find(p=>p.id===this.profileId);
    if(!profile)return;
    const avatar=this.identity?.avatar||this.data.settings.profilePhoto||'';
    const version=JSON.stringify([profile.name,profile.accountId,avatar]);
    if(version===this.profileBadgeVersion)return;
    try{
      const base=nativeImage.createFromPath(ICON);
      const photo=avatar?nativeImage.createFromDataURL(avatar):null;
      const hint=crypto.createHash('sha256').update(profile.id).digest();
      const badge=profile.accountId||avatar?composeBadge(base,photo,nativeImage,[170+hint[0]%70,135+hint[1]%70,75+hint[2]%70]):base.resize({width:64,height:64});
      const dir=path.join(app.getPath('userData'),'profile-icons');fs.mkdirSync(dir,{recursive:true});
      const ico=path.join(dir,profile.id+'.ico');fs.writeFileSync(ico,iconFile(badge));
      this.win.setIcon(badge);
      const relaunch='"'+process.execPath+'"'+(process.defaultApp?' "'+app.getAppPath()+'"':'')+' --astra-profile='+profile.id;
      this.win.setAppDetails({appId:'com.amigointelligence.astra.profile.'+profile.id,appIconPath:ico,appIconIndex:0,relaunchCommand:relaunch,relaunchDisplayName:'Astra ('+profile.name+')'});
      this.profileBadgeVersion=version;
      this.profileIconPath=ico;
    }catch(error){console.warn('Astra profile badge:',error.message);}
  }
  setIdentity(value, persist = true) {
    const identity = this.private ? null : cleanIdentity(value);
    const previous = JSON.stringify(this.identity || null);
    const next = JSON.stringify(identity || null);
    this.identity = identity;
    if (!this.private && persist) {
      this.data.neoIdentity=identity;
      for(const browser of browsers)if(!browser.private&&browser.profileId===this.profileId){browser.identity=identity;browser.applyProfileBadge();}
      this.changed();
    }
    else if (previous !== next) this.publish();
  }
  clearNeoSession() {
    this.tokens?.clear();
    this.setIdentity(null, true);
  }
  async syncNeoAccount(forceAvatar=false){
    const token=this.tokens?.value||'';
    const current=await this.neo.account();
    const linked=store.config.profiles.find(p=>p.id===this.profileId);
    if(current?.id&&linked?.accountId&&current.id!==linked.accountId)return this.identity;
    const identity=current?await withAccountAvatar(this.session,current,token,this.identity,forceAvatar):null;
    if((this.tokens?.value||'')===token){
      if(linked&&!linked.accountId&&identity?.id&&token){linked.accountId=identity.id;store.saveConfig();}
      this.setIdentity(identity,!!identity);
    }
    return this.identity;
  }
  refreshIdentity(forceAvatar=false) {
    if (this.private) return;
    this.forceAvatarRefresh=this.forceAvatarRefresh||forceAvatar;
    clearTimeout(this.identityTimer);
    this.identityTimer = setTimeout(async () => {
      if (this.win.isDestroyed()) return;
      const force=this.forceAvatarRefresh;this.forceAvatarRefresh=false;
      try { await this.syncNeoAccount(force); } catch {}
    }, 350);
  }
  watchNeoLogin(wc) {
    if (this.private || !wc || wc.isDestroyed() || !wc.debugger) return;
    const dbg = wc.debugger;
    if (!neoDebuggerListeners.has(wc)) {
      neoDebuggerListeners.add(wc);
      dbg.on('detach', () => neoDebuggerAttached.delete(wc));
      dbg.on('message', (_event, method, params, sessionId) => {
        if (method !== 'Network.responseReceived') return;
        const response = params?.response;
        if (!response?.url || originOf(response.url) !== originOf(CHATNEO)) return;
        if (!(response.status >= 200 && response.status < 300)) return;
        if (isLogoutResponse(response.url)) { this.clearNeoSession(); return; }
        if (!/\/api\/auth\/(login|register)$/.test(new URL(response.url).pathname))return;
        dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId }, sessionId).then(result => {
          const token = tokenFromAuthResponse(response.url, result?.body);
          if (!token) return;
          const profile=store.config.profiles.find(p=>p.id===this.profileId);
          new Neo(this.session,token).account().then(identity=>{
            if(!identity?.id||profile?.accountId&&profile.accountId!==identity.id||this.win.isDestroyed())return;
            this.tokens?.set(token);this.refreshIdentity();
          }).catch(()=>{});
        }).catch(() => {});
      });
    }
    if (!dbg.isAttached()) {
      try { dbg.attach('1.3'); } catch { return; }
    }
    if(!neoDebuggerAttached.has(wc)){
      neoDebuggerAttached.add(wc);
      dbg.sendCommand('Network.enable').catch(()=>neoDebuggerAttached.delete(wc));
    }
  }
  configureSession() {
    if (configuredSessions.has(this.session)) return sessionReady.get(this.session);
    configuredSessions.add(this.session);
    // Identify the actual Chromium-based product; do not spoof an unrelated browser.
    this.session.setUserAgent(this.session.getUserAgent().replace(/\sElectron\/[\w.]+/g,'').replace(/\sastra-browser\/[\w.-]+/gi,'') + ` Astra/${version}`);
    this.session.setPermissionCheckHandler((_wc, permission, origin,details) => {
      const type=details?.mediaType;
      const key=permission==='media' ? ['audio','video'].includes(type) ? `${originOf(origin)}|media|${type}` : '' : `${originOf(origin)}|${permission}`;
      return !!key && this.data.permissions?.[key]===true;
    });
    this.session.setPermissionRequestHandler(async (wc, permission, callback, details) => {
      try {
      const origin = originOf(details.requestingUrl || wc.getURL());
      if (!origin.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin)) return callback(false);
      const allowedTypes = ['media','notifications','geolocation','fullscreen','clipboard-read','pointerLock','speaker-selection'];
      if (!allowedTypes.includes(permission)) return callback(false);
      const mediaTypes=permission==='media' ? (details.mediaTypes||[]).filter(type=>['audio','video'].includes(type)) : [];
      if(permission==='media' && !mediaTypes.length)return callback(false);
      const keys=permission==='media' ? mediaTypes.map(type=>`${origin}|media|${type}`) : [`${origin}|${permission}`];
      if(keys.some(key=>this.data.permissions?.[key]===false))return callback(false);
      if(keys.every(key=>this.data.permissions?.[key]===true))return callback(true);
      const parent = BrowserWindow.fromWebContents(wc) || [...browsers].find(b => b.tabs.some(t => t.view?.webContents === wc))?.win || this.win;
      if (parent.isDestroyed()) return callback(false);
      const label = permission === 'media' ? mediaTypes.map(type=>type==='audio'?'microphone':'camera').join(' and ') : permission;
      const result = await dialog.showMessageBox(parent, { type:'question', title:'Website permission', message:`Allow ${origin} to use ${label}?`, buttons:['Allow','Block'], defaultId:1, cancelId:1, checkboxLabel:'Remember for this profile', checkboxChecked:false });
      if (result.checkboxChecked && !this.private) { this.data.permissions ||= {}; for(const key of keys)this.data.permissions[key] = result.response === 0; this.changed(); }
      callback(result.response === 0);
      } catch { callback(false); }
    });
    this.session.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const owner = [...browsers].find(b => b.tabs.some(t => t.view?.webContents.mainFrame === request.frame)) || this;
        if (owner.win.isDestroyed()) return callback({});
        const sources = await desktopCapturer.getSources({ types:['screen'], thumbnailSize:{width:0,height:0} });
        const result = await dialog.showMessageBox(owner.win, { title:'Share your screen', message:`Choose a screen to share with ${originOf(request.securityOrigin)}.`, buttons:[...sources.map((s,i) => `${i+1}. ${s.name}`),'Cancel'], defaultId:sources.length, cancelId:sources.length, checkboxLabel:request.audioRequested ? 'Share computer audio' : undefined });
        if (result.response >= sources.length) return callback({});
        callback({ video:sources[result.response], ...(result.checkboxChecked && request.audioRequested ? {audio:'loopback'} : {}) });
      } catch { callback({}); }
    }, { useSystemPicker:true });
    this.session.webRequest.onBeforeRequest((details, callback) => {
      let block = false;
      if (this.data.settings.blockTrackers && details.resourceType !== 'mainFrame') {
        try { const host = new URL(details.url).hostname; block = BLOCKED.some(domain => host === domain || host.endsWith('.'+domain)); } catch {}
      }
      callback({ cancel:block });
    });
    this.session.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = { ...details.requestHeaders };
      if (this.data.settings.doNotTrack) { headers.DNT = '1'; headers['Sec-GPC'] = '1'; }
      try {
        if (!this.private) applyWebSessionHeaders(details,headers,this.tokens?.value);
      } catch {}
      callback({ requestHeaders:headers });
    });
    this.session.on('will-download', (_event, item, wc) => {
      const owner = [...browsers].find(b => b.session === this.session && (b.tabs.some(t => t.view?.webContents === wc) || b.sideView?.webContents === wc)) || [...browsers].find(b => b.session === this.session);
      if (!owner) return item.cancel();
      const record = { id:crypto.randomUUID(), name:item.getFilename(), url:item.getURL(), received:0, total:item.getTotalBytes(), state:'progressing', path:'', startedAt:Date.now() };
      owner.data.downloads.unshift(record); owner.data.downloads = owner.data.downloads.slice(0,200);
      owner.liveDownloads ||= new Map(); owner.liveDownloads.set(record.id,item);
      const update = () => { record.received=item.getReceivedBytes(); record.total=item.getTotalBytes(); record.path=item.getSavePath(); record.paused=item.isPaused(); owner.changed(); };
      item.on('updated', (_event,state) => { record.state=state; update(); });
      item.once('done', (_event,state) => { record.state=state; update(); owner.liveDownloads.delete(record.id); if (!owner.win.isDestroyed()) owner.win.setProgressBar(-1); });
      update();
    });
    const ready = Promise.all((this.private ? [] : this.data.extensionPaths || []).map(folder => this.session.extensions.loadExtension(folder,{allowFileAccess:false}).catch(error => console.warn('An Astra extension could not load:', error.message))));
    sessionReady.set(this.session,ready); return ready;
  }
  get active() { return this.tabs.find(tab => tab.id === this.activeId); }
  get ghostActive() { return !!this.active?.ghost; }
  get neoModel(){return !this.private&&!this.ghostActive&&this.identity?.plus&&['exo','4.2 exo','neo-4.2 exo','gemini_3_1_pro','gpt-5.6-terra'].includes(String(this.identity.model||'').toLowerCase())?'exo':'io';}
  isGhost(tab=this.active) { return !!tab?.ghost; }
  ghostSession(tab) {
    if (!ghostSessions.has(tab.id)) {
      const ses = session.fromPartition(`astra-ghost-${tab.id}`);
      const neo=createNeoController({session:ses,isPrivate:true,send:packet=>this.sendCommand(packet)});
      ghostSessions.set(tab.id, { ses, neo, ready: configureGhostSession(ses, this.data.settings) });
    }
    return ghostSessions.get(tab.id);
  }
  releaseGhostSession(tab) {
    const entry = ghostSessions.get(tab.id);
    if (!entry) return;
    ghostSessions.delete(tab.id);
    entry.neo.dispose();
    if (!entry.ses.isDestroyed?.()) entry.ses.clearStorageData().catch(()=>{});
  }
  newTab(value, options={}) {
    const url = value ? normalizeNavigation(value, this.data.settings.searchEngine) : null;
    if (value && !url) throw new Error('Enter a website address or search.');
    const tab = { id:crypto.randomUUID(), title:url ? new URL(url).hostname : 'New tab', url:url || '', kind:url ? 'web' : 'home', ghost:!!options.ghost, pinned:!!options.pinned, loading:false, favicon:'', canGoBack:false, canGoForward:false, muted:false, audible:false, view:null };
    this.tabs.push(tab);
    if (url && !options.lazy) this.createTabView(tab);
    if (options.activate !== false || this.tabs.length === 1) this.activate(tab.id);
    this.persistSession(); this.publish(); return tab.id;
  }
  createTabView(tab) {
    if (tab.view || tab.kind !== 'web') return;
    const ghost = this.isGhost(tab);
    const ses = ghost ? this.ghostSession(tab).ses : this.session;
    tab.view = new WebContentsView({ webPreferences:{ session:ses, nodeIntegration:false, contextIsolation:true, sandbox:true, webSecurity:true, spellcheck:true, backgroundThrottling:true, ...(!ghost&&!this.private?{preload:path.join(__dirname,'password-site-preload.cjs')}:{}) } });
    tab.view.setBackgroundColor(ghost ? '#000000' : backgroundColor(this.data));
    tab.view.setVisible(false); viewLayouts.set(tab.view,{visible:false}); this.win.contentView.addChildView(tab.view);
    const wc = tab.view.webContents; this.secureContents(wc,ses);
    if(!ghost&&!this.private)this.attachVaultSite(tab,wc);
    if (!this.private && !ghost && originOf(tab.url) === originOf(CHATNEO)) this.watchNeoLogin(wc);
    const update = () => {
      if (wc.isDestroyed() || this.win.isDestroyed()) return;
      const current = wc.getURL(); if (webURL(current)) tab.url = current;
      tab.title=wc.getTitle() || tab.title;
      tab.loading=wc.isLoading(); tab.canGoBack=wc.navigationHistory.canGoBack(); tab.canGoForward=wc.navigationHistory.canGoForward();
      tab.audible=wc.isCurrentlyAudible(); tab.muted=wc.isAudioMuted(); this.publish();
    };
    for (const name of ['did-start-loading','did-stop-loading','page-title-updated','did-navigate','did-navigate-in-page','media-started-playing','media-paused']) wc.on(name,update);
    tab.sitePending=true;tab.siteTarget=tab.url;
    const dbg=wc.debugger;
    let statusTimer;
    let mainFrameId='',visibleState=null,documentTLS=null;
    const pendingTLS=new Map();
    const publishSecurity=()=>{
      const current=(tab.sitePending?tab.siteTarget||'':wc.getURL()).split('#')[0];
      const origin=siteOrigin(current);
      const latest=documentTLS?.origin===origin&&documentTLS?.url===current?documentTLS:null;
      tab.siteTLS=latest?{origin,url:current,state:['insecure','insecure-broken'].includes(visibleState)||latest.mixed?'insecure':latest.state,certificate:latest.certificate}:null;
      if(this.active===tab&&this.overlay?.kind==='site-info')this.publishOverlay();
    };
    const enableSecurity=()=>{
      try{
        if(!dbg.isAttached())dbg.attach('1.3');
        for(const domain of ['Page','Security','Network'])dbg.sendCommand(domain+'.enable').catch(()=>{});
        dbg.sendCommand('Page.getFrameTree').then(tree=>{
          mainFrameId=tree.frameTree.frame.id;
          documentTLS=pendingTLS.get(mainFrameId)||documentTLS;
          if(!wc.isDestroyed())publishSecurity();
        }).catch(()=>{});
      }catch{}
    };
    dbg.on('message', (_event,method,params,sessionId)=>{
      if(wc.isDestroyed()||sessionId)return;
      if(method==='Page.frameNavigated'&&!params.frame?.parentId){mainFrameId=params.frame.id;documentTLS=pendingTLS.get(mainFrameId)||null;publishSecurity();}
      if(method==='Security.visibleSecurityStateChanged'){
        visibleState=params?.visibleSecurityState?.securityState;
        if(!tab.sitePending)publishSecurity();
      }
      if(method!=='Network.responseReceived')return;
      const response=params.response;
      if(params.type==='Document'){
        const origin=siteOrigin(response.url),cert=response.securityDetails;
        const info=origin?{origin,url:response.url.split('#')[0],loader:params.loaderId,state:response.securityState,mixed:false,
          certificate:cert&&response.securityState==='secure'?{issuer:String(cert.issuer||'').slice(0,160),protocol:String(cert.protocol||'').slice(0,40)}:null}:null;
        if(pendingTLS.size<80||pendingTLS.has(params.frameId)||params.frameId===mainFrameId)pendingTLS.set(params.frameId,info);
        if(params.frameId===mainFrameId){documentTLS=info;publishSecurity();}
      }else if(documentTLS?.loader===params.loaderId&&/^http:\/\//i.test(response.url)&&documentTLS.origin.startsWith('https:')){
        documentTLS.mixed=true;if(!tab.sitePending)publishSecurity();
      }
    });
    dbg.on('detach',()=>{documentTLS=null;visibleState=null;tab.siteTLS=null;if(this.active===tab&&this.overlay?.kind==='site-info')this.publishOverlay();});
    wc.once('destroyed',()=>clearTimeout(statusTimer));
    wc.on('devtools-closed',enableSecurity);
    enableSecurity();
    wc.on('did-start-navigation', details => {
      if(!details.isMainFrame||details.isInPlace)return;
      tab.favicon='';tab.siteTLS=null;visibleState=null;documentTLS=null;pendingTLS.clear();tab.sitePending=true;
      tab.siteTarget=details.url;tab.siteCheckTimedOut=false;
      clearTimeout(statusTimer);
      statusTimer=setTimeout(()=>{tab.siteCheckTimedOut=true;if(this.active===tab&&this.overlay?.kind==='site-info')this.publishOverlay();},1800);
      if(this.active===tab)this.publish();
    });
    wc.on('did-redirect-navigation',details=>{if(details.isMainFrame){tab.siteTarget=details.url;publishSecurity();}});
    wc.on('did-navigate',()=>{
      clearTimeout(statusTimer);tab.sitePending=false;tab.siteTarget='';tab.error=null;publishSecurity();
      if(this.active===tab)this.publish();
    });
    wc.on('page-favicon-updated', (_event,icons) => {
      const favicon=icons.map(cleanBookmarkFavicon).find(Boolean)||'';
      tab.favicon=favicon;
      const url=webURL(wc.getURL());
      if(!this.private&&!ghost&&url&&favicon){
        const origin=originOf(url);let changed=false;
        for(const bookmark of this.data.bookmarks){
          if((bookmark.url===url||(!bookmark.favicon&&originOf(bookmark.url)===origin))&&bookmark.favicon!==favicon){bookmark.favicon=favicon;changed=true;}
        }
        if(changed){this.changed();return;}
      }
      this.publish();
    });
    const recordVisit=()=>{
      if (!this.private && !ghost && webURL(tab.url) && historyUrl(tab.url)) {
        this.data.history = this.data.history.filter(row=>row.url!==tab.url);
        this.data.history.unshift({id:crypto.randomUUID(), title:tab.title, url:tab.url, visitedAt:Date.now()});
        this.data.history=this.data.history.slice(0,3000); this.changed();
      }
    };
    wc.on('did-finish-load', () => {
      tab.error=null; update(); recordVisit();
      if (!this.private && !ghost && originOf(tab.url) === originOf(CHATNEO)) this.refreshIdentity();
      this.persistSession();
    });
    wc.on('did-navigate-in-page', (_event,_url,isMainFrame) => {
      if(!isMainFrame||tab.error)return;
      if(documentTLS?.origin===siteOrigin(wc.getURL())){documentTLS.url=wc.getURL().split('#')[0];publishSecurity();}
      update(); recordVisit(); this.persistSession();
      if(!this.private&&!ghost&&originOf(tab.url)===originOf(CHATNEO))this.refreshIdentity();
    });
    wc.on('did-fail-load', (_event,code,description,url,isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      clearTimeout(statusTimer);tab.error = `${description} (${code})`; tab.siteTLS=null;tab.sitePending=false;tab.siteTarget='';tab.loading=false; this.publish();
    });
    wc.on('render-process-gone', () => { tab.error='This tab stopped responding. Reload to reopen it.'; tab.loading=false; this.publish(); });
    wc.on('found-in-page', (_event,result) => this.sendCommand({type:'find-result',...result}));
    wc.on('enter-html-full-screen', () => { this.htmlFullscreen=true; this.win.setFullScreen(true); this.layout(); });
    wc.on('leave-html-full-screen', () => { this.htmlFullscreen=false; this.win.setFullScreen(false); this.layout(); });
    this.attachKeys(wc);
    const ready = ghost ? this.ghostSession(tab).ready : this.sessionReady;
    ready.then(()=>{if(!wc.isDestroyed())wc.loadURL(tab.url).catch(()=>{});});
  }
  secureContents(wc, ses=this.session) {
    const checkNavigation = (event,url) => {
      if (webURL(url) || url === 'about:blank') return;
      event.preventDefault();
      if (/^(mailto:|tel:)/i.test(url)) this.external(url);
    };
    wc.on('will-navigate',checkNavigation); wc.on('will-redirect',checkNavigation);
    wc.on('will-navigate', (_event,url) => { if (!this.private && ses === this.session && originOf(url) === originOf(CHATNEO)) this.watchNeoLogin(wc); });
    wc.on('will-redirect', (_event,url) => { if (!this.private && ses === this.session && originOf(url) === originOf(CHATNEO)) this.watchNeoLogin(wc); });
    wc.setWindowOpenHandler(details => {
      const url = webURL(details.url);
      if (details.url === 'about:blank' || (url && (details.disposition === 'new-window' || /accounts\.google\.com|\/oauth|\/auth\/|\/signin|\/login/i.test(url)))) {
        return {action:'allow',overrideBrowserWindowOptions:{ parent:this.win, width:560,height:760,icon:ICON,autoHideMenuBar:true,webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true} }};
      }
      if (url) this.newTab(url,{activate:details.disposition!=='background-tab',ghost:ses!==this.session});
      else if (/^(mailto:|tel:)/i.test(details.url)) this.external(details.url);
      return {action:'deny'};
    });
    wc.on('did-create-window', popup => { this.popups.add(popup); this.secureContents(popup.webContents); popup.on('closed',()=>this.popups.delete(popup)); });
    wc.on('context-menu', (_event,p) => {
      const template=[];
      if (webURL(p.linkURL)) template.push({label:'Open link in new tab',click:()=>this.newTab(p.linkURL)},{label:'Copy link address',click:()=>require('electron').clipboard.writeText(p.linkURL)});
      if (p.isEditable) template.push({role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'});
      else if (p.selectionText) template.push({role:'copy'},{label:'Search for selection',click:()=>this.newTab(normalizeNavigation(p.selectionText,this.data.settings.searchEngine))});
      template.push({type:'separator'},{label:'Back',enabled:wc.navigationHistory.canGoBack(),click:()=>wc.navigationHistory.goBack()},{label:'Reload',click:()=>wc.reload()},{label:'Save page as…',click:()=>this.savePage(wc)},{label:'Print…',click:()=>wc.print({})},{type:'separator'},{label:'Inspect',click:()=>wc.inspectElement(p.x,p.y)});
      Menu.buildFromTemplate(template).popup({window:this.win});
    });
  }
  destroyTabView(tab) { if (tab.view) { if (!this.win.isDestroyed()) this.win.contentView.removeChildView(tab.view); if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close(); tab.view=null; } }
  activate(id) {
    const tab=this.tabs.find(t=>t.id===id); if (!tab) return;
    if(this.activeId!==id)this.closeOverlay();
    const previous=this.active;
    this.activeId=id;
    if(previous&&previous!==tab){this.syncVaultSite(previous);this.clearVaultCandidate(previous);}
    if (!this.win.isDestroyed()) this.win.setBackgroundColor(this.isGhost(tab) ? '#000000' : backgroundColor(this.data));
    if (tab.kind==='web') this.createTabView(tab);
    this.layout(); this.publish(); this.persistSession();
    if (tab.kind==='web') tab.view.webContents.focus(); else this.win.webContents.focus();
  }
  closeTab(id) {
    const index=this.tabs.findIndex(t=>t.id===id); if (index<0) return;
    const tab=this.tabs[index]; if (!this.private && !this.isGhost(tab) && webURL(tab.url)) this.closedTabs.push({url:tab.url,pinned:tab.pinned});
    this.destroyTabView(tab); this.releaseGhostSession(tab); this.tabs.splice(index,1);
    if (!this.tabs.length) this.newTab();
    else if (this.activeId===id) this.activate(this.tabs[Math.min(index,this.tabs.length-1)].id);
    this.layout(); this.persistSession(); this.publish();
  }
  navigate(value,newTab=false) {
    this.closeOverlay();
    const internal=String(value).match(/^astra:\/\/(home|history|bookmarks|downloads|settings|passwords)\/?$/i);
    if (internal) {
      const kind=internal[1].toLowerCase();
      if (kind==='bookmarks') return this.sendCommand({type:'bookmarks'});
      return this.page(kind);
    }
    const url=normalizeNavigation(value,this.data.settings.searchEngine); if (!url) throw new Error('That address cannot be opened.');
    if (newTab || !this.active) return this.newTab(url);
    const tab=this.active;
    if (tab.kind!=='web') { tab.kind='web'; tab.url=url; tab.title=new URL(url).hostname; this.createTabView(tab); }
    else { tab.url=url; tab.error=null; tab.sitePending=true;tab.siteTarget=url;tab.siteTLS=null;tab.view.webContents.loadURL(url).catch(()=>{}); }
    this.layout(); this.publish(); this.persistSession();
  }
  page(kind) {
    if (!KINDS.has(kind)||kind==='passwords'&&(this.private||this.ghostActive)) return;
    const existing=this.tabs.find(t=>t.kind===kind); if (existing) return this.activate(existing.id);
    const id=this.newTab(); const tab=this.tabs.find(t=>t.id===id); tab.kind=kind; tab.title=kind==='home'?'New tab':kind[0].toUpperCase()+kind.slice(1); this.layout(); this.publish();
  }
  vaultOrigin(tab=this.active){
    if(this.private||this.isGhost(tab)||tab?.kind!=='web'||!this.vault?.isUnlocked())return '';
    const wc=tab.view?.webContents;
    return wc&&!wc.isDestroyed()?loginOrigin(wc.getURL(),vaultLoopback):'';
  }
  attachVaultSite(tab,wc){
    const data={present:false,origin:'',candidate:null,timer:null,documentReady:false};
    vaultTabs.set(tab,data);
    wc.on('dom-ready',()=>{data.documentReady=true;this.syncVaultSite(tab);});
    wc.on('did-start-navigation',details=>{
      if(!details.isMainFrame||details.isInPlace)return;
      data.documentReady=false;data.present=false;data.origin='';
      if(data.candidate&&loginOrigin(details.url,vaultLoopback)!==data.candidate.origin)this.clearVaultCandidate(tab);
    });
    wc.on('did-fail-load',(_e,code,_desc,_url,isMainFrame)=>{if(isMainFrame&&code!==-3)this.clearVaultCandidate(tab);});
    wc.once('destroyed',()=>{clearTimeout(data.timer);data.candidate=null;});
  }
  clearVaultCandidate(tab=this.active){
    const data=vaultTabs.get(tab);
    if(data){clearTimeout(data.timer);data.candidate=null;}
  }
  syncVaultSite(tab=this.active){
    const data=vaultTabs.get(tab);
    if(!data?.documentReady)return;
    const origin=tab===this.active?this.vaultOrigin(tab):'';
    if(origin===data.origin)return;
    data.origin=origin;data.present=false;
    if(!origin)this.clearVaultCandidate(tab);
    const wc=tab.view?.webContents;if(wc&&!wc.isDestroyed())wc.send('astra:vault-config',{origin});
  }
  passwordState(){
    const regular=!this.private&&!this.ghostActive;
    if(!regular||!this.vault)return {configured:false,unlocked:false,canFill:false,offer:null,stamp:0};
    const state=this.vault.status(),data=vaultTabs.get(this.active),origin=this.vaultOrigin(),candidate=data?.candidate;
    const offer=state.unlocked&&candidate?.ready&&candidate.origin===origin?{id:candidate.id,origin,username:candidate.username,update:this.vault.matches(origin).some(row=>row.username===candidate.username)}:null;
    return {...state,canFill:!!(origin&&data?.present&&this.vault.matches(origin).length),offer};
  }
  fillLogin(id){
    const tab=this.active,origin=this.vaultOrigin(),data=vaultTabs.get(tab);
    if(!origin||!data?.present)return;
    const send=key=>{
      if(this.active!==tab||this.vaultOrigin(tab)!==origin||!data.present||!tab.view||tab.view.webContents.isDestroyed())return;
      const row=this.vault.get(key,origin);
      tab.view.webContents.send('astra:vault-fill',{origin,username:row.username,password:row.password});
    };
    if(id)return send(id);
    const rows=this.vault.matches(origin);
    if(rows.length===1)return send(rows[0].id);
    if(rows.length>1)Menu.buildFromTemplate(rows.map(row=>({label:row.username.replaceAll('&','&&')||'Saved login',click:()=>{try{send(row.id);}catch{}}}))).popup({window:this.win});
  }
  persistSession(force=false) {
    if (this.private || quitting&&!force) return;
    const open=[...browsers].filter(b=>!b.private && b.profileId===this.profileId && (!b.closing||force));
    const saved=(open.length?open:[this]).flatMap(b=>b.tabs).filter(t=>t.kind==='web' && !t.ghost && webURL(t.url) && !/accounts\.google\.com|\/oauth|\/callback/i.test(t.url));
    this.data.session={tabs:saved.map(t=>({url:t.url,pinned:t.pinned})),activeIndex:Math.max(0,saved.findIndex(t=>t.id===this.activeId))};
    scheduleSave();
  }
  toggleSidebar() {
    if(!this.sidebar)this.closeOverlay();
    this.sidebar=!this.sidebar;
    this.layout();this.publish();
  }
  layout() {
    if (this.win.isDestroyed()) return;
    const [width,height]=this.win.getContentSize();
    const full=this.htmlFullscreen;
    const top=full?0:Math.min(this.top,Math.max(0,height-100)), left=full?0:this.left;
    const side=this.sidebar?Math.min(400,Math.floor(width*.34)):0;
    const available=width-left-side;
    const active=this.active;
    for (const tab of this.tabs) if (tab.view) {
      placeView(tab.view,tab===active&&!this.authOpen,{x:left,y:top,width:Math.max(1,available),height:Math.max(1,height-top)});
    }
    if (this.sidebar && !this.sideView) {
      this.sideView=new WebContentsView({webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:false}});
      this.sideView.setVisible(false); viewLayouts.set(this.sideView,{visible:false});
      this.win.contentView.addChildView(this.sideView);this.attachKeys(this.sideView.webContents);
      this.sideView.webContents.on('will-navigate',event=>event.preventDefault());
      this.sideView.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      this.sideView.webContents.on('did-finish-load',()=>this.publish());
      this.sideView.webContents.loadFile(SIDEBAR).catch(error=>console.warn('Sidebar:',error.message));
    }
    if (this.sideView) placeView(this.sideView,this.sidebar&&!this.authOpen,{x:width-side,y:top,width:side,height:Math.max(1,height-top)});
    this.layoutOverlay();
  }
  closeOverlay(notify=true) {
    if(!this.overlay?.show)return;
    this.overlay=null;
    this.layoutOverlay();this.publishOverlay();
    if(notify)this.sendCommand({type:'overlay-closed'});
  }
  sizeSiteInfoOverlay() {
    const overlay=this.overlay;
    if(overlay?.kind!=='site-info')return;
    const [width,height]=this.win.getContentSize();
    const w=Math.min(width-20,overlay.flyout?568:328);
    const x=Math.max(10,Math.min(width-w-10,overlay.anchor));
    overlay.rect={x,y:overlay.rect.y,width:w,height:Math.min(224,height-overlay.rect.y)};
  }
  layoutOverlay() {
    if (this.win.isDestroyed()) return;
    if (!this.overlayView) return;
    const show=!!this.overlay?.show && !this.htmlFullscreen;
    const rect=this.overlay?.rect || {x:0,y:0,width:320,height:320};
    placeView(this.overlayView, show, rect);
    if (show) this.win.contentView.addChildView(this.overlayView); // ensure topmost among children
  }
  ensureOverlay() {
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) return this.overlayView;
    this.overlayView = new WebContentsView({webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:false}});
    this.overlayView.setBackgroundColor('#00000000');
    this.overlayView.setVisible(false); viewLayouts.set(this.overlayView,{visible:false});
    this.win.contentView.addChildView(this.overlayView);
    this.attachKeys(this.overlayView.webContents);
    this.overlayView.webContents.on('will-navigate',event=>event.preventDefault());
    this.overlayView.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    this.overlayView.webContents.on('did-finish-load',()=>{this.publishOverlay();if(this.overlay?.kind==='site-info')this.overlayView.webContents.focus();});
    this.overlayView.webContents.loadFile(path.resolve(__dirname,'../ui/overlay.html')).catch(error=>console.warn('Overlay:',error.message));
    return this.overlayView;
  }
  publishOverlay() {
    if (!this.overlayView || this.overlayView.webContents.isDestroyed()) return;
    if (this.overlayView.webContents.getURL() !== pathToFileURL(path.resolve(__dirname,'../ui/overlay.html')).href) return;
    const overlay=this.overlay||{show:false,kind:''};
    const siteMenu=overlay.kind==='site-info';
    const state=siteMenu||!overlay.show?{settings:{theme:this.data.settings.theme},ghost:this.private||this.ghostActive}:this.state();
    this.overlayView.webContents.send('astra:overlay',{...overlay,state,...(siteMenu?{site:this.siteInfo()}:{})});
  }
  state() {
    const ghost=this.private||this.ghostActive;
    return {version,private:ghost,ghost,ghostId:this.active?.ghost?this.active.id:null,profile:store.config.profiles.find(p=>p.id===this.profileId),profiles:ghost?[]:store.config.profiles.map(p=>({id:p.id,name:p.name,avatar:profileData(p.id).neoIdentity?.avatar||'',connected:!!p.accountId})),
      vault:this.passwordState(),tabs:this.tabs.map(({view,neoVisibilityBlocked,siteTLS,siteTarget,...tab})=>tab),activeId:this.activeId,bookmarks:this.data.bookmarks,history:ghost?[]:this.data.history.slice(0,500),downloads:this.data.downloads,
      settings:this.data.settings,closedTabs:this.closedTabs.length,sidebar:this.sidebar,update:updater?.getState() || {status:'disabled',message:'Preview build'},maximized:this.win.isMaximized(),extensions:this.session.extensions.getAllExtensions(),neoModel:this.neoModel,identity:ghost?null:this.identity,welcome:!ghost&&!this.identity&&!this.data.settings.welcomeSeen};
  }
  siteInfo() {
    const tab=this.active,url=tab?.view?.webContents?.getURL()||tab?.url||'';
    const displayUrl=tab?.sitePending&&tab.siteTarget?tab.siteTarget:url;
    const origin=siteOrigin(displayUrl),locked=this.private||this.ghostActive;
    return {id:tab?.id,origin,title:tab?.title||'New tab',status:connectionStatus(tab,displayUrl),
      available:canChooseVisibility(tab,url,locked),allowed:canShareTab(tab,url,locked),
      reason:locked?'ChatNeo cannot view Ghost tabs.':tab?.kind!=='web'?'Open a website to allow page visibility.':tab.sitePending?'Wait for the page to finish loading.':tab.error?'This page did not load.':isProtectedURL(url)?'Sign-in and payment pages are not shared.':''};
  }
  canShareScreen() {
    // An explicit screen attachment cannot bypass another visible Astra tab's choice.
    return !this.private&&!this.ghostActive&&![...browsers].some(b=>{
      if(b.win.isDestroyed()||b.win.isMinimized()||!b.win.isVisible())return false;
      const t=b.active;
      return b.private||t?.ghost||t?.kind==='web'&&!canShareTab(t,t.view?.webContents?.getURL(),b.private);
    });
  }
  sidebarState() {
    const tab=this.active;
    const ghost=this.private||this.ghostActive;
    const site=this.siteInfo(),screenAllowed=this.canShareScreen();
    const reason=ghost?'Page sharing is off in Ghost tabs.':this.contextMode==='screen'?(!screenAllowed?'Screen sharing is paused while an Astra window shows a tab that cannot be shared.':!this.selectedScreen?'Choose a screen to attach.':''):site.available?(site.allowed?'':'Allow ChatNeo page visibility in the address bar to attach this tab.'):site.reason;
    return {version,private:ghost,settings:{theme:this.data.settings.theme},tabs:this.tabs.map(t=>({id:t.id,title:t.title,url:t.url,kind:t.kind,protected:isProtectedURL(t.url),favicon:t.favicon})),activeId:this.activeId,neoModel:this.neoModel,identity:ghost?null:this.identity,contextAttached:this.contextAttached&&!reason,screenAllowed,contextMode:this.contextMode,contextTitle:this.contextMode==='screen'?this.selectedScreen?.name||'Screen':tab?.title||'',contextReason:reason};
  }
  publish() {
    if(this.win.isDestroyed())return;
    this.syncVaultSite();
    if(this.win.webContents.getURL()===UI_URL)this.win.webContents.send('astra:state',this.state());
    if(this.sideView&&!this.sideView.webContents.isDestroyed()&&this.sideView.webContents.getURL()===SIDEBAR_URL)this.sideView.webContents.send('astra:state',this.sidebarState());
    this.publishOverlay();
    const tab=this.active;this.win.setTitle(`${tab?.title||'Astra'}${(this.private||this.ghostActive)?' — Ghost':''} — Astra`);
  }
  sendCommand(command) {
    if(!this.win.isDestroyed())this.win.webContents.send('astra:ui',command);
    if(this.sideView&&!this.sideView.webContents.isDestroyed())this.sideView.webContents.send('astra:ui',command);
  }
  async selectScreen() {
    if(!this.canShareScreen())throw new Error('Screen sharing is paused while an Astra window shows a tab that cannot be shared.');
    const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});
    if(!sources.length)throw new Error('No screen is available to share.');
    const result=await dialog.showMessageBox(this.win,{title:'Attach a screen to ChatNeo',message:'Choose a screen. Its visible contents will be sent to ChatNeo when you ask a question, until you detach it.',buttons:[...sources.map((s,i)=>`${i+1}. ${s.name}`),'Cancel'],defaultId:sources.length,cancelId:sources.length});
    if(result.response<sources.length&&this.canShareScreen()){const source=sources[result.response];this.selectedScreen={id:source.id,name:source.name};this.contextMode='screen';this.contextAttached=true;this.publish();}
  }
  async captureContext(tabOnly=false) {
    if(this.private||this.ghostActive||!this.contextAttached)return undefined;
    if(this.contextMode==='screen'){
      if(tabOnly||!this.canShareScreen())return undefined;
      if(!this.selectedScreen)throw new Error('Choose a screen first.');
      const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1600,height:1000}});
      const source=sources.find(s=>s.id===this.selectedScreen.id);
      if(!this.canShareScreen())return undefined;
      if(!source||source.thumbnail.isEmpty())throw new Error('The attached screen is unavailable. Choose it again.');
      return {title:this.selectedScreen.name,url:'',capture:'desktop-screen',text:'The user explicitly attached this desktop screen. Only the screenshot is available; do not claim access beyond it.',screenshot:'data:image/jpeg;base64,'+source.thumbnail.toJPEG(75).toString('base64')};
    }
    const tab=this.active,wc=tab?.view?.webContents;
    if(!wc||wc.isDestroyed())return undefined;
    const before=wc.getURL();
    const stillAllowed=()=>this.active===tab&&!wc.isDestroyed()&&wc.getURL()===before&&this.contextAttached&&this.contextMode==='tab'&&canShareTab(tab,before,this.private);
    if(!stillAllowed())return undefined;
    const inspect=()=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:`(${inspectAttachedPage.toString()})()`}]);
    const page=await inspect();
    if(!stillAllowed())return undefined;
    if(page.sensitive)throw new Error('This page contains sign-in or payment fields. Detach it to ask a general question.');
    let screenshot='';
    try {let image=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(!image.isEmpty()){const size=image.getSize();if(size.width>1600)image=image.resize({width:1600});screenshot='data:image/jpeg;base64,'+image.toJPEG(75).toString('base64');}}catch{}
    if(!stillAllowed())return undefined;
    const recheck=await inspect();
    if(!stillAllowed()||recheck.sensitive)return undefined;
    const text=page.text.slice(0,17000);
    if(!text&&!screenshot)throw new Error('This page is not readable yet. Try again after it loads.');
    return {title:String(tab.title).slice(0,500),url:contextURL(before),text,screenshot};
  }
  attachKeys(wc) {
    if(wc!==this.win.webContents&&wc!==this.overlayView?.webContents)wc.on('before-mouse-event',(_event,input)=>{if(input.type==='mouseDown')this.closeOverlay();});
    wc.on('before-input-event',(event,input)=>{
      if (input.type!=='keyDown') return;
      const key=input.key.toLowerCase(), ctrl=input.control || input.meta;
      let handled=true;
      if (ctrl && key==='l') {this.win.webContents.focus();this.sendCommand({type:'focus-address'});}
      else if (ctrl && key==='t' && input.shift) { const tab=this.closedTabs.pop(); if (tab) this.newTab(tab.url,tab); }
      else if (ctrl && key==='t') this.newTab();
      else if (ctrl && key==='w') this.closeTab(this.activeId);
      else if (ctrl && key==='n') input.shift ? this.newTab('',{ghost:true}) : new AstraWindow(this.profileId);
      else if (ctrl && (key==='r' || key==='f5')) this.active?.view?.webContents.reload();
      else if (ctrl && key==='f') this.sendCommand({type:'find'});
      else if (ctrl && key==='d') this.bookmark();
      else if (ctrl && key==='h') this.page('history');
      else if (ctrl && key==='j') this.page('downloads');
      else if (ctrl && key==='tab') { const i=this.tabs.findIndex(t=>t.id===this.activeId); this.activate(this.tabs[(i+(input.shift?-1:1)+this.tabs.length)%this.tabs.length].id); }
      else if (ctrl && /^[1-9]$/.test(key)) this.activate(this.tabs[Math.min(Number(key)-1,this.tabs.length-1)]?.id);
      else if (ctrl && ['+','=','-','0'].includes(key)) this.zoom(key==='0'?'reset':key==='-'?'out':'in');
      else if (ctrl && input.shift && key==='y') this.toggleSidebar();
      else if (ctrl && input.shift && key==='i' || key==='f12') (this.active?.view?.webContents || this.win.webContents).toggleDevTools();
      else if (key==='f11') this.win.setFullScreen(!this.win.isFullScreen());
      else if (key==='f5') this.active?.view?.webContents.reload();
      else if (input.alt && key==='arrowleft') this.back();
      else if (input.alt && key==='arrowright') this.forward();
      else if (key==='escape') { const fromSite=this.overlay?.kind==='site-info';if(this.overlay?.show)this.closeOverlay();else if(!this.authOpen)this.active?.view?.webContents.stop(); if(fromSite){this.win.webContents.focus();this.sendCommand({type:'focus-site-info'});}else this.sendCommand({type:'escape'}); }
      else handled=false;
      if (handled) event.preventDefault();
    });
  }
  back() { const wc=this.active?.view?.webContents; if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
  forward() { const wc=this.active?.view?.webContents; if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
  zoom(direction) { const wc=this.active?.view?.webContents; if (wc) wc.setZoomLevel(direction==='reset'?0:Math.max(-5,Math.min(6,wc.getZoomLevel()+(direction==='in'?0.5:-0.5)))); }
  bookmark() {
    const tab=this.active; if (!webURL(tab?.url)) return;
    const existing=this.data.bookmarks.findIndex(b=>b.url===tab.url);
    if (existing>=0) this.data.bookmarks.splice(existing,1); else this.data.bookmarks.push({id:crypto.randomUUID(),title:tab.title,url:tab.url,favicon:this.isGhost(tab)||this.private?'':cleanBookmarkFavicon(tab.favicon)||this.data.bookmarks.find(b=>originOf(b.url)===originOf(tab.url)&&b.favicon)?.favicon||''});
    this.changed();
  }
  async external(url) {
    if (!webURL(url) && !/^(mailto:|tel:)[^\r\n]+$/i.test(url)) return;
    const result=await dialog.showMessageBox(this.win,{type:'question',title:'Open outside Astra?',message:`Open ${url.slice(0,200)} in another application?`,buttons:['Open','Cancel'],defaultId:1,cancelId:1});
    if (result.response===0) await shell.openExternal(url);
  }
  async savePage(wc) { const result=await dialog.showSaveDialog(this.win,{defaultPath:'Page.html',filters:[{name:'Web page',extensions:['html']}]}); if (result.filePath) await wc.savePage(result.filePath,'HTMLComplete'); }
  showMenu(kind,id) {
    if (kind!=='tab') return;
    const tab=this.tabs.find(t=>t.id===id); if (!tab) return;
    const template=[{label:tab.pinned?'Unpin tab':'Pin tab',click:()=>{tab.pinned=!tab.pinned;this.persistSession();this.publish();}},{label:tab.muted?'Unmute tab':'Mute tab',enabled:!!tab.view,click:()=>{tab.view.webContents.setAudioMuted(!tab.muted);tab.muted=!tab.muted;this.publish();}},{label:'Duplicate tab',click:()=>this.newTab(tab.url)},{type:'separator'},{label:'Close tab',click:()=>this.closeTab(id)}];
    Menu.buildFromTemplate(template).popup({window:this.win});
  }
}

function vaultSource(event){
  const w=event.sender;
  if(w.isDestroyed()||event.senderFrame!==w.mainFrame)return null;
  const b=[...browsers].find(browser=>browser.active?.view?.webContents===w);
  if(!b||b.win.isDestroyed()||!b.vaultOrigin())return null;
  if(event.senderFrame.url!==w.getURL())return null;
  const tab=b.active,data=vaultTabs.get(tab),origin=b.vaultOrigin();
  if(!data||data.origin!==origin)return null;
  return {b,tab,data,origin};
}
ipcMain.on('astra:vault-form',(event,payload)=>{
  const source=vaultSource(event);if(!source||typeof payload?.present!=='boolean')return;
  const {b,data,origin}=source;
  data.present=payload.present;
  if(data.candidate?.origin===origin)data.candidate.ready=!data.present;
  b.publish();
});
ipcMain.on('astra:vault-submit',(event,payload)=>{
  const source=vaultSource(event);if(!source)return;
  const {b,tab,data,origin}=source,{username,password}=payload||{};
  if(typeof username!=='string'||username.length>320||typeof password!=='string'||!password||password.length>1024)return;
  b.clearVaultCandidate(tab);
  data.candidate={id:crypto.randomUUID(),origin,username,password,ready:false};
  data.timer=setTimeout(()=>{b.clearVaultCandidate(tab);b.publish();},25000);
});
ipcMain.handle('astra:command', async (event,action,payload={}) => {
  const b=trustedSender(event); if (!b) throw new Error('This page cannot control Astra.');
  if (!payload || typeof payload!=='object' || Array.isArray(payload)) throw new Error('Invalid browser command.');
  const fromSidebar=b.sideView?.webContents===event.sender;
  const fromOverlay=b.overlayView?.webContents===event.sender;
  if(fromSidebar&&!new Set(['sidebar-ready','toggle-sidebar','neo-submit','neo-contact-list','neo-gmail-connect','neo-gmail-recheck','neo-connector-resolve','neo-cancel','neo-account','neo-history','neo-messages','neo-model','neo-login','neo-context-toggle','neo-select-screen','activate-tab','navigate']).has(action))throw new Error('This action is not available in the sidebar.');
  if(fromOverlay&&!new Set(['overlay','ready','navigate','new-tab','show-page','bookmark','delete-bookmark','settings','set-profile-photo','set-profile','toggle-private','reopen-tab','ui-auth','address-pick','site-flyout','site-visibility']).has(action))throw new Error('This action is not available in the overlay.');
  const wc=b.active?.view?.webContents;
  if(typeof action==='string'&&action.startsWith('vault-')){
    if(event.sender!==b.win.webContents||b.private||b.ghostActive)throw new Error('The vault is not available here.');
    if(!['vault-fill','vault-offer'].includes(action)&&b.active?.kind!=='passwords')throw new Error('Open Astra Passwords first.');
    const vault=b.vault;
    switch(action){
      case 'vault-unlock': {const result=await vault.unlock(payload.passphrase,payload.setup===true);notifyAll();return result;}
      case 'vault-lock': vault.lock();notifyAll();return vault.status();
      case 'vault-list': return vault.entries();
      case 'vault-reveal': return {password:vault.get(payload.id).password};
      case 'vault-copy': {
        const value=vault.get(payload.id).password;clipboard.writeText(value);
        setTimeout(()=>{if(clipboard.readText()===value)clipboard.clear();},20000);
        return true;
      }
      case 'vault-save': {const result=vault.save(payload.origin,payload.username,payload.password,payload.id);b.publish();return result;}
      case 'vault-remove': vault.remove(payload.id);b.publish();return true;
      case 'vault-fill': return b.fillLogin();
      case 'vault-offer': {
        const tab=b.active,candidate=vaultTabs.get(tab)?.candidate;
        if(!candidate?.ready||candidate.id!==payload.id||candidate.origin!==b.vaultOrigin(tab))return false;
        b.clearVaultCandidate(tab);
        if(payload.save===true)vault.save(candidate.origin,candidate.username,candidate.password);
        b.publish();return true;
      }
      default: throw new Error('Unknown password action.');
    }
  }
  switch (action) {
    case 'ready': if(event.sender===b.win.webContents&&!b.overlayView)b.ensureOverlay(); b.publish(); return true;
    case 'neo-submit': {
      if(b.ghostActive)return b.ghostSession(b.active).neo.submit(payload);
      const activeId=b.activeId, account=b.identity?.id;
      if(payload.connector&&(b.private||!account))throw new Error('Sign in to ChatNeo to use productivity connectors.');
      let context=fromSidebar&&payload.task!=='image'?await b.captureContext(!!payload.connector):undefined;
      if(context&&(b.activeId!==activeId||(context.capture==='desktop-screen'?!b.canShareScreen():!b.siteInfo().allowed)))context=undefined;
      if(payload.connector&&(b.activeId!==activeId||b.ghostActive||b.identity?.id!==account))throw new Error('The attached tab or account changed. Send the request again.');
      if(context)b.sendCommand({type:'neo-packet',key:payload.key,shared:{title:context.title,visual:!!context.screenshot,text:!!context.text}});
      return b.neo.submit(payload.connector?{...payload,accountId:account}:payload,context,event.sender.id);
    }
    case 'neo-contact-list': {
      const account=b.identity?.id;
      if(b.private||b.ghostActive||!account)throw new Error('Sign in to ChatNeo to see your saved contacts.');
      const rows=await b.neo.contacts();
      if(b.identity?.id!==account||b.ghostActive)throw new Error('The active profile changed. Reopen Contacts.');
      return rows;
    }
    case 'neo-gmail-connect': {
      if(!b.identity?.id||b.private||b.ghostActive)throw Error('Sign in to ChatNeo in a regular Astra tab first.');
      await shell.openExternal('https://chatneoai.vercel.app/chat');
      return true;
    }
    case 'neo-gmail-status': {
      const account=b.identity?.id;
      if(!account||b.private||b.ghostActive)throw Error('Sign in to ChatNeo in a regular Astra tab to check Gmail.');
      const info=await b.neo.gmailStatus(account);
      if(b.identity?.id!==account||b.private||b.ghostActive)throw Error('ChatNeo account changed. Check Gmail again.');
      return info;
    }
    case 'neo-gmail-recheck': {
      const account=b.identity?.id;
      if(!account||b.private||b.ghostActive)throw Error('Sign in to ChatNeo to check Gmail.');
      return b.neo.recheckEmailDraft(payload.draftId,event.sender.id,()=>!b.private&&!b.ghostActive&&b.identity?.id===account);
    }
    case 'neo-connector-resolve': {
      const account=b.identity?.id;
      if(!account||typeof payload.confirmed!=='boolean')throw new Error('Sign in to ChatNeo to use productivity connectors.');
      return b.neo.resolveDraft(payload.draftId,event.sender.id,payload.confirmed,()=>!!account&&!b.private&&!b.ghostActive&&b.identity?.id===account);
    }
    case 'neo-cancel': return b.neo.cancel(payload.key)||(b.ghostActive&&b.ghostSession(b.active).neo.cancel(payload.key));
    case 'neo-account': { if(b.private||b.ghostActive)return null; return b.syncNeoAccount(true); }
    case 'neo-history': if(b.private||b.ghostActive)return []; return b.neo.history();
    case 'neo-messages': if(b.private||b.ghostActive)return []; return b.neo.messages(payload.id);
    case 'neo-model': {
      if(b.private||b.ghostActive||!b.identity)return 'io';
      const model=b.identity.plus&&payload.model==='exo'?'exo':'io';
      const token=b.tokens?.value||'';
      const identity=await b.neo.updateModel(model);
      if((b.tokens?.value||'')!==token)throw Error('ChatNeo account changed. Try again.');
      b.setIdentity({...identity,avatar:b.identity?.avatar,avatarSource:b.identity?.avatarSource},true);
      return b.neoModel;
    }
    case 'neo-login': if(!b.private&&!b.ghostActive)b.sendCommand({type:'open-auth',mode:'login'}); return;
    case 'neo-native-auth': {
      if (b.private || b.ghostActive) throw new Error('Sign in to ChatNeo from a regular tab.');
      if(b.authBusy)throw new Error('A sign-in is already running.');
      b.authBusy=true;
      try{
        const mode=payload.mode==='register'?'register':'login',adding=payload.addAccount===true;
        const existing=store.config.profiles.find(p=>p.id===b.profileId);
        const label=String(payload.profileName||payload.fullName||'').trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,40);
        const client=new Neo(b.session);
        const result=await client.auth(mode,payload,false);
        const token=tokenFromAuthResponse(CHATNEO+'api/auth/'+mode,JSON.stringify(result));
        if(!token)throw new Error('ChatNeo did not return a valid session.');
        const remote=await client.account(token);
        if(!remote?.id)throw new Error('ChatNeo account could not be verified.');
        if(b.win.isDestroyed())return;
        if(!adding&&existing?.accountId&&existing.accountId!==remote.id)throw new Error('This Astra profile belongs to another account. Use + in the profile menu to add this account separately.');
        const duplicate=store.config.profiles.find(p=>p.accountId===remote.id||profileData(p.id).neoIdentity?.id===remote.id);
        if(duplicate&&(adding||duplicate.id!==b.profileId)){
          const data=profileData(duplicate.id);
          const identity=await withAccountAvatar(b.session,{...remote,email:remote.email||payload.email},token,data.neoIdentity);
          if(b.win.isDestroyed())return;
          saveNativeAccount(data,duplicate.id,token,identity);
          const owner=openProfileWindow(duplicate.id);owner?.setIdentity(identity,true);
          return {identity:cleanIdentity(identity),profile:duplicate,existing:true};
        }
        const identity=await withAccountAvatar(b.session,{...remote,email:remote.email||payload.email},token,adding?null:b.identity);
        if(b.win.isDestroyed())return;
        const name=label||String(remote.name||remote.firstName||'ChatNeo').slice(0,40);
        const profile=adding?{id:crypto.randomUUID(),name,accountId:remote.id}:existing;
        if(!profile)throw new Error('Astra could not find this profile.');
        const data=adding?profileData(profile.id):b.data;
        data.settings=cleanSettings({...data.settings,welcomeSeen:true});
        saveNativeAccount(data,profile.id,token,identity);
        if(adding)store.config.profiles.push(profile);
        else {if(!profile.accountId||label)profile.name=name;profile.accountId=remote.id;}
        store.saveConfig();
        if(adding)openProfileWindow(profile.id);
        else b.setIdentity(identity,true);
        notifyAll();
        return {identity:cleanIdentity(identity),profile};
      }finally{b.authBusy=false;}
    }
    case 'sidebar-ready': b.publish();return;
    case 'neo-context-toggle': if(payload.mode==='tab'){b.contextMode='tab';b.contextAttached=true;}else b.contextAttached=!b.contextAttached;b.publish();return;
    case 'neo-select-screen': return b.selectScreen();
    case 'layout': b.top=Math.max(70,Math.min(200,Number(payload.top)||94)); b.left=Math.max(0,Math.min(300,Number(payload.left)||0)); b.authOpen=payload.authOpen===true; b.layout(); return;
    case 'address-suggest':
      return b.private||b.ghostActive?[]:findHistoryMatches(b.data.history,payload.query);
    case 'address-pick': {
      const row=fromOverlay&&!b.private&&!b.ghostActive&&b.overlay?.kind==='address'&&b.overlay.rows?.[payload.index];
      if(!row||!b.data.history.some(entry=>(entry?.url||entry)===row.url))return;
      return b.navigate(row.url,payload.newTab===true);
    }
    case 'site-flyout': {
      if(!fromOverlay||b.overlay?.kind!=='site-info')return;
      b.overlay.flyout=!b.overlay.flyout;
      b.sizeSiteInfoOverlay();b.layoutOverlay();b.publishOverlay();
      return;
    }
    case 'site-visibility': {
      if(!fromOverlay||b.overlay?.kind!=='site-info'||typeof payload.allowed!=='boolean')return;
      const site=b.siteInfo();
      if(!site.available||site.id!==payload.id||site.origin!==payload.origin)return;
      b.active.neoVisibilityBlocked??=new Set();
      if(payload.allowed)b.active.neoVisibilityBlocked.delete(site.origin);
      else b.active.neoVisibilityBlocked.add(site.origin);
      if(payload.allowed){b.contextMode='tab';b.contextAttached=true;}
      notifyAll();
      return;
    }
    case 'overlay': {
      if (b.win.isDestroyed()) return;
      const top=Math.max(70,Math.min(200,Number(payload.top)||94));
      const [width,height]=b.win.getContentSize();
      const show=!!payload.show&&!b.htmlFullscreen;
      if(!show){b.closeOverlay(fromOverlay);return;}
      if(fromOverlay||!['menu','profile','bookmarks','address','site-info'].includes(payload.kind)||b.authOpen)return;
      const address=payload.kind==='address';
      const rows=address&&!b.private&&!b.ghostActive?findHistoryMatches(b.data.history,payload.query):[];
      if(address&&!rows.length){if(b.overlay?.kind==='address')b.closeOverlay();return;}
      if(payload.kind==='profile'&&b.overlay?.kind!=='profile'&&b.tokens?.value&&Date.now()-(b.profileRefreshAt||0)>10000){b.profileRefreshAt=Date.now();b.refreshIdentity(true);}
      b.ensureOverlay();
      const margin=10;
      const maxW=Math.max(260,Math.min(width-margin*2,address?width:560));
      const w=Math.max(260,Math.min(maxW,Math.floor(Number(payload.width)||320)));
      const minH=address?48:120;
      const maxH=Math.max(minH,height-top-margin);
      const h=Math.max(minH,Math.min(maxH,Math.floor(Number(payload.height)||420)));
      const x=Math.max(margin,Math.min(width-w-margin,Math.floor(Number(payload.x)||width-w-margin)));
      const y=Math.max(top,Math.min(height-h-margin,Math.floor(Number(payload.y)||top+8)));
      const openingSite=payload.kind==='site-info'&&b.overlay?.kind!=='site-info';
      const siteFlyoutWasOpen=b.overlay?.kind==='site-info'&&b.overlay.flyout===true;
      b.overlay={show,kind:String(payload.kind||''),rect:{x,y,width:w,height:h}};
      if(address){b.overlay.rows=rows;b.overlay.selected=Number.isInteger(payload.selected)?payload.selected:-1;}
      if(payload.kind==='site-info'){
        b.overlay.anchor=Math.round(Number(payload.x)||12);
        b.overlay.flyout=siteFlyoutWasOpen;
        b.sizeSiteInfoOverlay();
      }
      b.layoutOverlay();
      b.publishOverlay();
      if(openingSite&&b.overlayView.webContents.getURL().endsWith('/ui/overlay.html'))b.overlayView.webContents.focus();
      return;
    }
    case 'ui-auth': b.closeOverlay(false); b.sendCommand({type:'open-auth',mode:payload.mode==='register'?'register':'login',add:!!payload.addAccount||!!payload.add}); return;
    case 'navigate': return b.navigate(String(payload.value||'').slice(0,12000),!!payload.newTab);
    case 'new-tab': return b.newTab(payload.url);
    case 'activate-tab': if(fromSidebar){b.contextMode='tab';b.contextAttached=true;}return b.activate(payload.id);
    case 'close-tab': return b.closeTab(payload.id);
    case 'move-tab': { const from=b.tabs.findIndex(t=>t.id===payload.id),to=b.tabs.findIndex(t=>t.id===payload.targetId); if(from>=0&&to>=0){const [tab]=b.tabs.splice(from,1);b.tabs.splice(to,0,tab);b.persistSession();b.publish();}return; }
    case 'back': return b.back(); case 'forward': return b.forward();
    case 'reload': if (wc) wc.isLoading()?wc.stop():wc.reload(); return;
    case 'bookmark': return b.bookmark();
    case 'show-page': if(payload.kind==='bookmarks'){b.sendCommand({type:'bookmarks'});return;}return b.page(payload.kind);
    case 'menu': return b.showMenu(payload.kind,payload.id);
    case 'window': if(payload.action==='minimize')b.win.minimize();else if(payload.action==='maximize')b.win.isMaximized()?b.win.unmaximize():b.win.maximize();else if(payload.action==='close')b.win.close();return;
    case 'find': if (wc && payload.text) wc.findInPage(String(payload.text).slice(0,1000),{forward:payload.forward!==false,findNext:!!payload.next}); else wc?.stopFindInPage('clearSelection'); return;
    case 'stop-find': wc?.stopFindInPage('clearSelection'); return;
    case 'zoom': return b.zoom(payload.direction);
    case 'toggle-sidebar': return b.toggleSidebar();
    case 'toggle-private': return b.newTab('',{ghost:true});
    case 'new-window': return void new AstraWindow(b.profileId);
    case 'reopen-tab': {const tab=b.closedTabs.pop();if(tab)b.newTab(tab.url,tab);return;}
    case 'settings': b.data.settings=cleanSettings({...b.data.settings,...payload.changes});b.layout();b.changed();return;
    case 'set-profile-photo': {
      if(b.private)return;
      const value=typeof payload.data==='string'?payload.data:'';
      if(value && value.length>2000000) throw new Error('Choose a smaller image.');
      b.data.settings=cleanSettings({...b.data.settings,profilePhoto:value});
      b.applyProfileBadge();b.changed();return;
    }
    case 'dismiss-welcome': if(!b.private){b.data.settings=cleanSettings({...b.data.settings,welcomeSeen:true});b.changed();}return;
    case 'delete-bookmark': b.data.bookmarks=b.data.bookmarks.filter(x=>String(x.id)!==String(payload.id));b.changed();return;
    case 'clear-history': b.data.history=[];for(const win of browsers)if(win.profileId===b.profileId&&win.overlay?.kind==='address')win.closeOverlay();b.changed();return;
    case 'clear-data': {
      if(payload.scope==='cache'){await b.session.clearCache();b.sendCommand({type:'toast',message:'Cached files cleared.'});return;}
      const {response}=await dialog.showMessageBox(b.win,{type:'warning',title:'Clear site data?',message:'Clear cookies and website storage for this Astra profile? You will be signed out of websites.',buttons:['Clear site data','Cancel'],defaultId:1,cancelId:1});
      if(response===0){await b.session.clearStorageData();b.data.permissions={};b.clearNeoSession();b.changed();}return;
    }
    case 'open-download': {const d=b.data.downloads.find(x=>x.id===payload.id);if(d?.state==='completed'&&d.path){const err=await shell.openPath(d.path);if(err)b.sendCommand({type:'toast',message:err});}return;}
    case 'show-download': {const d=b.data.downloads.find(x=>x.id===payload.id);if(d?.path)shell.showItemInFolder(d.path);return;}
    case 'download-control': {const d=b.liveDownloads?.get(payload.id);if(d){if(payload.action==='cancel')d.cancel();else if(payload.action==='pause')d.pause();else if(payload.action==='resume')d.resume();}return;}
    case 'open-external': return b.external(String(payload.url||''));
    case 'add-profile': if(!b.private&&!b.ghostActive){b.closeOverlay();b.sendCommand({type:'open-auth',mode:'login',add:true});}return;
    case 'set-profile': if(!b.private&&!b.ghostActive)openProfileWindow(payload.id);return;
    case 'extensions': return b.page('settings');
    case 'install-extension': {
      if(b.private)throw new Error('Extensions are disabled in private windows.');
      const result=await dialog.showOpenDialog(b.win,{title:'Select an unpacked Chromium extension folder',properties:['openDirectory']});
      if(!result.canceled){await b.session.extensions.loadExtension(result.filePaths[0],{allowFileAccess:false});b.data.extensionPaths||=[];if(!b.data.extensionPaths.includes(result.filePaths[0]))b.data.extensionPaths.push(result.filePaths[0]);b.changed();}return;
    }
    case 'default-browser': return shell.openExternal('ms-settings:defaultapps');
    case 'update-check': return updater.check();
    case 'update-download': {const result=await updater.download();if(payload.install===true&&result.status==='ready'){saveNow();return updater.install();}return result;}
    case 'update-install': saveNow();return updater.install();
    case 'export-bookmarks': {const r=await dialog.showSaveDialog(b.win,{defaultPath:'Astra-bookmarks.json',filters:[{name:'Bookmarks',extensions:['json']}]});if(r.filePath)fs.writeFileSync(r.filePath,JSON.stringify(b.data.bookmarks,null,2));return;}
    case 'import-bookmarks': {const r=await dialog.showOpenDialog(b.win,{filters:[{name:'Bookmarks',extensions:['json']}],properties:['openFile']});if(!r.canceled){const rows=JSON.parse(fs.readFileSync(r.filePaths[0],'utf8'));if(!Array.isArray(rows))throw new Error('Choose a JSON bookmarks export.');for(const row of rows.slice(0,5000)){const url=webURL(row.url);if(url&&!b.data.bookmarks.some(x=>x.url===url))b.data.bookmarks.push({id:crypto.randomUUID(),title:String(row.title||url).slice(0,300),url,favicon:cleanBookmarkFavicon(row.favicon)});}b.changed();}return;}
    default: throw new Error('Unknown browser command.');
  }
});

// Local automation can inspect the saved token without exposing it to web pages.
if (disposableTestProfile) globalThis.__astraTest = { token: () => [...browsers][0]?.tokens?.value || '', ...(vaultLoopback?{vault:()=>{const b=[...browsers][0],t=b?.active,d=vaultTabs.get(t);return {documentReady:!!d?.documentReady,present:!!d?.present,staged:!!d?.candidate,offer:!!d?.candidate?.ready,unlocked:!!b?.vault?.isUnlocked(),allowed:!!b?.vaultOrigin()};}}:{}) };

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null); store=createProfileStore(app.getPath('userData'));
  powerMonitor.on('lock-screen',cleanVaultSession);powerMonitor.on('suspend',cleanVaultSession);
  const vaultClock=setInterval(()=>{for(const b of browsers){if(!b.vault)continue;const st=b.vault.status();if(b.lastVaultStamp!==st.stamp){b.lastVaultStamp=st.stamp;b.publish();}}},5000);vaultClock.unref();
  const publicKey=fs.readFileSync(path.resolve(__dirname,'../../assets/update-public-key.pem'),'utf8');
  updater=createReleaseUpdater({app,isPackaged:app.isPackaged,publicKey,currentVersion:version,onState:notifyAll,onAvailable:state=>{if(Notification.isSupported())new Notification({title:'Astra update available',body:`Astra ${state.availableVersion} is ready to download.`,icon:ICON}).show();}});
  const initialURL=webURL(process.argv.find(arg=>/^https?:\/\//i.test(arg))) || undefined;
  const b=new AstraWindow(requestedProfile(process.argv)||store.config.activeProfile,false,initialURL,{restore:true});
  app.on('activate',()=>{if(!browsers.size)new AstraWindow();});
});
nativeTheme.on('updated',notifyAll);
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
app.on('before-quit',event=>{
  if(quitReady)return;
  event.preventDefault();if(quitting)return;
  quitting=true;if(store){for(const b of browsers)b.persistSession(true);saveNow();}
  for(const b of browsers)b.neo.dispose();
  Promise.resolve(updater?.dispose()).catch(error=>console.warn('Update cleanup:',error.message)).finally(()=>{quitReady=true;app.quit();});
});
