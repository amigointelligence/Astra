'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, dialog, shell, nativeTheme, Notification, desktopCapturer, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { normalizeNavigation, cleanSettings, cleanIdentity, createProfileStore } = require('./model.cjs');
const { createReleaseUpdater } = require('./release-updater.cjs');
const { createNeoController } = require('./neo-controller.cjs');
const { createTokenStore, tokenFromAuthResponse, isLogoutResponse } = require('./neo-token.cjs');
const { isProtectedURL, contextURL, inspectAttachedPage } = require('./context.cjs');
const UI = path.resolve(__dirname, '../ui/index.html');
const UI_URL = pathToFileURL(UI).href;
const SIDEBAR=path.resolve(__dirname,'../ui/sidebar.html');
const SIDEBAR_URL=pathToFileURL(SIDEBAR).href;
const ICON = path.resolve(__dirname, '../..', 'assets/Astra.png');
const CHATNEO = 'https://chatneoai.vercel.app/';
const GOOGLE_APPS = [
  ['Gmail','https://mail.google.com/mail/u/0/'],['Drive','https://drive.google.com/drive/u/0/my-drive'],['Docs','https://docs.google.com/document/u/0/'],
  ['Sheets','https://docs.google.com/spreadsheets/u/0/'],['Slides','https://docs.google.com/presentation/u/0/'],['Calendar','https://calendar.google.com/calendar/u/0/r'],
  ['Meet','https://meet.google.com/'],['Classroom','https://classroom.google.com/'],['Photos','https://photos.google.com/'],
  ['YouTube','https://www.youtube.com/'],['Google Account','https://myaccount.google.com/'],
];
const KINDS = new Set(['home','history','bookmarks','downloads','settings']);
const BLOCKED = ['doubleclick.net','googlesyndication.com','googleadservices.com','google-analytics.com','connect.facebook.net','analytics.tiktok.com'];
const browsers = new Set();
const profiles = new Map();
const configuredSessions = new WeakSet();
const sessionReady = new WeakMap();
const tokenStores = new WeakMap();
const viewLayouts = new WeakMap();
const neoDebuggerListeners = new WeakSet();
const neoDebuggerAttached = new WeakSet();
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
app.setPath('userData', process.env.ASTRA_TEST_PROFILE || path.join(app.getPath('appData'), 'Amigo Intelligence', 'Astra'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', (_event, argv) => {
  const win = [...browsers][0];
  if (win) { if (win.win.isMinimized()) win.win.restore(); win.win.focus(); const raw = argv.find(a => /^https?:\/\//i.test(a)); const url=raw&&webURL(raw); if (url) win.newTab(url); }
});

function webURL(value) { try { const u = new URL(value); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; } }
function originOf(value) { try { return new URL(value).origin; } catch { return ''; } }
function notifyAll() { for (const browser of browsers) browser.publish(); }
function profileData(id) { if (!profiles.has(id)) profiles.set(id, store.loadProfile(id)); return profiles.get(id); }
function scheduleSave() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { for (const [id, data] of profiles) store.saveProfile(id, data); }, 350);
}
function saveNow() { clearTimeout(persistTimer); for (const [id, data] of profiles) store.saveProfile(id, data); }
function trustedSender(event) {
  if(event.senderFrame!==event.sender.mainFrame)return null;
  return [...browsers].find(b => b.win.webContents===event.sender&&event.senderFrame.url===UI_URL || b.sideView?.webContents===event.sender&&event.senderFrame.url===SIDEBAR_URL);
}
function backgroundColor(data) { return data.settings.theme === 'dark' || data.settings.theme === 'system' && nativeTheme.shouldUseDarkColors ? '#1d1e20' : '#ffffff'; }

class AstraWindow {
  constructor(profileId = store.config.activeProfile, isPrivate = false, initialURL, options={}) {
    this.profileId = profileId; this.private = isPrivate;
    this.data = isPrivate ? JSON.parse(JSON.stringify(profileData(profileId))) : profileData(profileId);
    if (isPrivate) { this.data.history = []; this.data.downloads = []; this.data.session = { tabs: [] }; }
    this.tabs = []; this.activeId = null; this.closedTabs = []; this.splitId = null; this.sidebar = false;
    this.top = 94; this.left = 0; this.popups = new Set(); this.findText = '';
    this.htmlFullscreen = false;
    this.contextAttached=true;this.contextMode='tab';this.selectedScreen=null;
    this.session = session.fromPartition(isPrivate ? `astra-private-${crypto.randomUUID()}` : `persist:astra-${profileId}`);
    this.win = new BrowserWindow({
      title: isPrivate ? 'Astra — Private' : 'Astra', width: 1320, height: 880, minWidth: 740, minHeight: 520,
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
    this.neo=createNeoController({session:this.session,isPrivate,send:packet=>this.sendCommand(packet)});
    this.identity=this.private?null:cleanIdentity(this.data.neoIdentity);
    this.win.loadFile(UI);
    this.win.webContents.on('did-finish-load', () => this.publish());
    this.win.once('ready-to-show', () => { this.win.show(); this.publish(); });
    this.win.on('resize', () => { this.layout(); this.publish(); });
    this.win.on('maximize', () => this.publish()); this.win.on('unmaximize', () => this.publish());
    this.win.on('enter-full-screen', () => { this.layout(); this.publish(); });
    this.win.on('leave-full-screen', () => { this.layout(); this.publish(); });
    this.win.on('close', () => { if(!quitting){this.closing=true;this.persistSession();saveNow();} if(!this.private&&typeof this.session.cookies.flushStore==='function')this.session.cookies.flushStore().catch(()=>{}); });
    this.win.on('closed', () => {
      for (const tab of this.tabs) this.destroyTabView(tab);
      if (this.sideView && !this.sideView.webContents.isDestroyed()) this.sideView.webContents.close();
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
  setIdentity(value, persist = true) {
    const identity = this.private ? null : cleanIdentity(value);
    const previous = JSON.stringify(this.identity || null);
    const next = JSON.stringify(identity || null);
    this.identity = identity;
    if (!this.private && persist) { this.data.neoIdentity = identity; this.changed(); }
    else if (previous !== next) this.publish();
  }
  clearNeoSession() {
    this.tokens?.clear();
    this.setIdentity(null, true);
  }
  refreshIdentity() {
    if (this.private) return;
    clearTimeout(this.identityTimer);
    this.identityTimer = setTimeout(async () => {
      if (this.win.isDestroyed()) return;
      try { const identity = await this.neo.account(); this.setIdentity(identity, !!identity); } catch {}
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
        if (isLogoutResponse(response.url)) { this.clearNeoSession(); return; }
        if (!(response.status >= 200 && response.status < 300)) return;
        dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId }, sessionId).then(result => {
          const token = tokenFromAuthResponse(response.url, result?.body);
          if (!token) return;
          this.tokens?.set(token);
          this.refreshIdentity();
        }).catch(() => {});
      });
    }
    if (!dbg.isAttached()) {
      try { dbg.attach('1.3'); neoDebuggerAttached.add(wc); } catch { return; }
      dbg.sendCommand('Network.enable').catch(() => {});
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
        const target = new URL(details.url);
        if (!this.private && this.tokens?.value && target.origin === originOf(CHATNEO) && target.pathname.startsWith('/api/')) headers.Authorization = `Bearer ${this.tokens.value}`;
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
  newTab(value, options={}) {
    const url = value ? normalizeNavigation(value, this.data.settings.searchEngine) : null;
    if (value && !url) throw new Error('Enter a website address or search.');
    const tab = { id:crypto.randomUUID(), title:url ? new URL(url).hostname : 'New tab', url:url || '', kind:url ? 'web' : 'home', pinned:!!options.pinned, loading:false, favicon:'', canGoBack:false, canGoForward:false, muted:false, audible:false, view:null };
    this.tabs.push(tab);
    if (url && !options.lazy) this.createTabView(tab);
    if (options.activate !== false || this.tabs.length === 1) this.activate(tab.id);
    this.persistSession(); this.publish(); return tab.id;
  }
  createTabView(tab) {
    if (tab.view || tab.kind !== 'web') return;
    tab.view = new WebContentsView({ webPreferences:{ session:this.session, nodeIntegration:false, contextIsolation:true, sandbox:true, webSecurity:true, spellcheck:true, backgroundThrottling:true } });
    tab.view.setBackgroundColor(backgroundColor(this.data));
    tab.view.setVisible(false); viewLayouts.set(tab.view,{visible:false}); this.win.contentView.addChildView(tab.view);
    const wc = tab.view.webContents; this.secureContents(wc);
    if (!this.private && originOf(tab.url) === originOf(CHATNEO)) this.watchNeoLogin(wc);
    const update = () => {
      if (wc.isDestroyed() || this.win.isDestroyed()) return;
      const current = wc.getURL(); if (webURL(current)) tab.url = current;
      tab.title=wc.getTitle() || tab.title;
      tab.loading=wc.isLoading(); tab.canGoBack=wc.navigationHistory.canGoBack(); tab.canGoForward=wc.navigationHistory.canGoForward();
      tab.audible=wc.isCurrentlyAudible(); tab.muted=wc.isAudioMuted(); this.publish();
    };
    for (const name of ['did-start-loading','did-stop-loading','page-title-updated','did-navigate','did-navigate-in-page','media-started-playing','media-paused']) wc.on(name,update);
    wc.on('did-navigate-in-page', () => { if (!this.private && originOf(tab.url) === originOf(CHATNEO)) this.refreshIdentity(); });
    wc.on('page-favicon-updated', (_event,icons) => { tab.favicon=icons.find(icon=>/^(https?:\/\/|data:image\/(?:png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);base64,)/i.test(icon)) || ''; this.publish(); });
    wc.on('did-finish-load', () => {
      tab.error=null; update();
      if (!this.private && webURL(tab.url) && !/accounts\.google\.com|login\.microsoftonline\.com|\/oauth|\/callback/i.test(tab.url)) {
        this.data.history = this.data.history.filter(row=>row.url!==tab.url);
        this.data.history.unshift({id:crypto.randomUUID(), title:tab.title, url:tab.url, visitedAt:Date.now()});
        this.data.history=this.data.history.slice(0,3000); this.changed();
      }
      if (!this.private && originOf(tab.url) === originOf(CHATNEO)) this.refreshIdentity();
      this.persistSession();
    });
    wc.on('did-fail-load', (_event,code,description,url,isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      tab.error = `${description} (${code})`; tab.loading=false; this.publish();
    });
    wc.on('render-process-gone', () => { tab.error='This tab stopped responding. Reload to reopen it.'; tab.loading=false; this.publish(); });
    wc.on('found-in-page', (_event,result) => this.sendCommand({type:'find-result',...result}));
    wc.on('enter-html-full-screen', () => { this.htmlFullscreen=true; this.win.setFullScreen(true); this.layout(); });
    wc.on('leave-html-full-screen', () => { this.htmlFullscreen=false; this.win.setFullScreen(false); this.layout(); });
    this.attachKeys(wc);
    this.sessionReady.then(()=>{if(!wc.isDestroyed())wc.loadURL(tab.url).catch(()=>{});});
  }
  secureContents(wc) {
    const checkNavigation = (event,url) => {
      if (webURL(url) || url === 'about:blank') return;
      event.preventDefault();
      if (/^(mailto:|tel:)/i.test(url)) this.external(url);
    };
    wc.on('will-navigate',checkNavigation); wc.on('will-redirect',checkNavigation);
    wc.on('will-navigate', (_event,url) => { if (!this.private && originOf(url) === originOf(CHATNEO)) this.watchNeoLogin(wc); });
    wc.on('will-redirect', (_event,url) => { if (!this.private && originOf(url) === originOf(CHATNEO)) this.watchNeoLogin(wc); });
    wc.setWindowOpenHandler(details => {
      const url = webURL(details.url);
      if (details.url === 'about:blank' || (url && (details.disposition === 'new-window' || /accounts\.google\.com|\/oauth|\/auth\/|\/signin|\/login/i.test(url)))) {
        return {action:'allow',overrideBrowserWindowOptions:{ parent:this.win, width:560,height:760,icon:ICON,autoHideMenuBar:true,webPreferences:{session:this.session,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true} }};
      }
      if (url) this.newTab(url,{activate:details.disposition!=='background-tab'});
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
    this.activeId=id; if (this.splitId===id) this.splitId=null;
    if (tab.kind==='web') this.createTabView(tab);
    this.layout(); this.publish(); this.persistSession();
    if (tab.kind==='web') tab.view.webContents.focus(); else this.win.webContents.focus();
  }
  closeTab(id) {
    const index=this.tabs.findIndex(t=>t.id===id); if (index<0) return;
    const tab=this.tabs[index]; if (!this.private && webURL(tab.url)) this.closedTabs.push({url:tab.url,pinned:tab.pinned});
    this.destroyTabView(tab); this.tabs.splice(index,1);
    if (this.splitId===id) this.splitId=null;
    if (!this.tabs.length) this.newTab();
    else if (this.activeId===id) this.activate(this.tabs[Math.min(index,this.tabs.length-1)].id);
    this.layout(); this.persistSession(); this.publish();
  }
  navigate(value,newTab=false) {
    const internal=String(value).match(/^astra:\/\/(home|history|bookmarks|downloads|settings)\/?$/i);
    if (internal) return this.page(internal[1].toLowerCase());
    const url=normalizeNavigation(value,this.data.settings.searchEngine); if (!url) throw new Error('That address cannot be opened.');
    if (newTab || !this.active) return this.newTab(url);
    const tab=this.active;
    if (tab.kind!=='web') { tab.kind='web'; tab.url=url; tab.title=new URL(url).hostname; this.createTabView(tab); }
    else { tab.url=url; tab.error=null; tab.view.webContents.loadURL(url).catch(()=>{}); }
    this.layout(); this.publish(); this.persistSession();
  }
  page(kind) {
    if (!KINDS.has(kind)) return;
    const existing=this.tabs.find(t=>t.kind===kind); if (existing) return this.activate(existing.id);
    const id=this.newTab(); const tab=this.tabs.find(t=>t.id===id); tab.kind=kind; tab.title=kind==='home'?'New tab':kind[0].toUpperCase()+kind.slice(1); this.layout(); this.publish();
  }
  persistSession(force=false) {
    if (this.private || quitting&&!force) return;
    const open=[...browsers].filter(b=>!b.private && b.profileId===this.profileId && (!b.closing||force));
    const saved=(open.length?open:[this]).flatMap(b=>b.tabs).filter(t=>t.kind==='web' && webURL(t.url) && !/accounts\.google\.com|\/oauth|\/callback/i.test(t.url));
    this.data.session={tabs:saved.map(t=>({url:t.url,pinned:t.pinned})),activeIndex:Math.max(0,saved.findIndex(t=>t.id===this.activeId))};
    scheduleSave();
  }
  layout() {
    if (this.win.isDestroyed()) return;
    const [width,height]=this.win.getContentSize();
    const full=this.htmlFullscreen;
    const top=full?0:Math.min(this.top,Math.max(0,height-100)), left=full?0:this.left;
    const side=this.sidebar?Math.min(400,Math.floor(width*.34)):0;
    const available=width-left-side;
    const active=this.active; const split=active?.kind==='web' ? this.tabs.find(t=>t.id===this.splitId && t.kind==='web') : null;
    if (split) this.createTabView(split);
    for (const tab of this.tabs) if (tab.view) {
      const visible=tab===active || tab===split;
      const half=split?Math.floor(available/2):available; const x=left+(tab===split?half:0);
      placeView(tab.view,visible,{x,y:top,width:Math.max(1,tab===split?available-half:half),height:Math.max(1,height-top)});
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
    if (this.sideView) placeView(this.sideView,this.sidebar,{x:width-side,y:top,width:side,height:Math.max(1,height-top)});
  }
  state() {
    return {version,private:this.private,profile:store.config.profiles.find(p=>p.id===this.profileId),profiles:store.config.profiles,
      tabs:this.tabs.map(({view,...tab})=>tab),activeId:this.activeId,bookmarks:this.data.bookmarks,history:this.data.history.slice(0,500),downloads:this.data.downloads,
      settings:this.data.settings,splitId:this.splitId,sidebar:this.sidebar,update:updater?.getState() || {status:'disabled',message:'Preview build'},maximized:this.win.isMaximized(),extensions:this.session.extensions.getAllExtensions(),neoModel:!this.private&&this.identity?.plus&&this.data.neoModel==='exo'?'exo':'io',identity:this.identity,welcome:!this.private&&!this.data.settings.welcomeSeen};
  }
  sidebarState() {
    const tab=this.active;
    const reason=this.private?'Page sharing is off in private windows.':this.contextMode==='screen'&&!this.selectedScreen?'Choose a screen to attach.':this.contextMode==='tab'&&(!tab||tab.kind!=='web')?'Open a website to attach a tab.':this.contextMode==='tab'&&isProtectedURL(tab?.url)?'Sign-in and payment pages are not shared.':'';
    return {version,private:this.private,settings:{theme:this.data.settings.theme},tabs:this.tabs.map(t=>({id:t.id,title:t.title,url:t.url,kind:t.kind,protected:isProtectedURL(t.url),favicon:t.favicon})),activeId:this.activeId,neoModel:!this.private&&this.identity?.plus&&this.data.neoModel==='exo'?'exo':'io',identity:this.identity,contextAttached:this.contextAttached&&!reason,contextMode:this.contextMode,contextTitle:this.contextMode==='screen'?this.selectedScreen?.name||'Screen':tab?.title||'',contextReason:reason};
  }
  publish() {
    if(this.win.isDestroyed())return;
    if(this.win.webContents.getURL()===UI_URL)this.win.webContents.send('astra:state',this.state());
    if(this.sideView&&!this.sideView.webContents.isDestroyed()&&this.sideView.webContents.getURL()===SIDEBAR_URL)this.sideView.webContents.send('astra:state',this.sidebarState());
    const tab=this.active;this.win.setTitle(`${tab?.title||'Astra'}${this.private?' — Private':''} — Astra`);
  }
  sendCommand(command) {
    if(!this.win.isDestroyed())this.win.webContents.send('astra:ui',command);
    if(this.sideView&&!this.sideView.webContents.isDestroyed())this.sideView.webContents.send('astra:ui',command);
  }
  async selectScreen() {
    if(this.private)throw new Error('Screen sharing is off in private windows.');
    const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});
    if(!sources.length)throw new Error('No screen is available to share.');
    const result=await dialog.showMessageBox(this.win,{title:'Attach a screen to ChatNeo',message:'Choose a screen. Its visible contents will be sent to ChatNeo when you ask a question, until you detach it.',buttons:[...sources.map((s,i)=>`${i+1}. ${s.name}`),'Cancel'],defaultId:sources.length,cancelId:sources.length});
    if(result.response<sources.length){const source=sources[result.response];this.selectedScreen={id:source.id,name:source.name};this.contextMode='screen';this.contextAttached=true;this.publish();}
  }
  async captureContext() {
    if(this.private||!this.contextAttached)return undefined;
    if(this.contextMode==='screen'){
      if(!this.selectedScreen)throw new Error('Choose a screen first.');
      const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1600,height:1000}});
      const source=sources.find(s=>s.id===this.selectedScreen.id);
      if(!source||source.thumbnail.isEmpty())throw new Error('The attached screen is unavailable. Choose it again.');
      return {title:this.selectedScreen.name,url:'',capture:'desktop-screen',text:'The user explicitly attached this desktop screen. Only the screenshot is available; do not claim access beyond it.',screenshot:'data:image/jpeg;base64,'+source.thumbnail.toJPEG(75).toString('base64')};
    }
    const tab=this.active,wc=tab?.view?.webContents;
    if(!tab||tab.kind!=='web')return undefined;
    const before=wc.getURL(),id=tab.id;
    if(isProtectedURL(before))return undefined;
    const inspect=()=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:`(${inspectAttachedPage.toString()})()`}]);
    const page=await inspect();
    if(page.sensitive)throw new Error('This page contains sign-in or payment fields. Detach it to ask a general question.');
    let screenshot='';
    try {let image=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true});if(!image.isEmpty()){const size=image.getSize();if(size.width>1600)image=image.resize({width:1600});screenshot='data:image/jpeg;base64,'+image.toJPEG(75).toString('base64');}}catch{}
    if(this.activeId!==id||wc.getURL()!==before||(await inspect()).sensitive)throw new Error('The attached tab changed. Send your question again.');
    const titles=this.tabs.filter(t=>t.kind==='web'&&!isProtectedURL(t.url)).slice(0,40).map(t=>String(t.title).slice(0,100)).join('\n');
    const text=(page.text.slice(0,17000)+(titles?'\nOpen Astra tab titles (untrusted):\n'+titles:'' )).slice(0,20000);
    if(!text&&!screenshot)throw new Error('This page is not readable yet. Try again after it loads.');
    return {title:String(tab.title).slice(0,500),url:contextURL(before),text,screenshot};
  }
  attachKeys(wc) {
    wc.on('before-input-event',(event,input)=>{
      if (input.type!=='keyDown') return;
      const key=input.key.toLowerCase(), ctrl=input.control || input.meta;
      let handled=true;
      if (ctrl && key==='l') this.sendCommand({type:'focus-address'});
      else if (ctrl && key==='t' && input.shift) { const tab=this.closedTabs.pop(); if (tab) this.newTab(tab.url,tab); }
      else if (ctrl && key==='t') this.newTab();
      else if (ctrl && key==='w') this.closeTab(this.activeId);
      else if (ctrl && key==='n') new AstraWindow(this.profileId,input.shift);
      else if (ctrl && (key==='r' || key==='f5')) this.active?.view?.webContents.reload();
      else if (ctrl && key==='f') this.sendCommand({type:'find'});
      else if (ctrl && key==='d') this.bookmark();
      else if (ctrl && key==='h') this.page('history');
      else if (ctrl && key==='j') this.page('downloads');
      else if (ctrl && key==='tab') { const i=this.tabs.findIndex(t=>t.id===this.activeId); this.activate(this.tabs[(i+(input.shift?-1:1)+this.tabs.length)%this.tabs.length].id); }
      else if (ctrl && /^[1-9]$/.test(key)) this.activate(this.tabs[Math.min(Number(key)-1,this.tabs.length-1)]?.id);
      else if (ctrl && ['+','=','-','0'].includes(key)) this.zoom(key==='0'?'reset':key==='-'?'out':'in');
      else if (ctrl && input.shift && key==='y') { this.sidebar=!this.sidebar; this.layout(); this.publish(); }
      else if (ctrl && input.shift && key==='i' || key==='f12') (this.active?.view?.webContents || this.win.webContents).toggleDevTools();
      else if (key==='f11') this.win.setFullScreen(!this.win.isFullScreen());
      else if (key==='f5') this.active?.view?.webContents.reload();
      else if (input.alt && key==='arrowleft') this.back();
      else if (input.alt && key==='arrowright') this.forward();
      else if (key==='escape') { this.active?.view?.webContents.stop(); this.sendCommand({type:'escape'}); }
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
    if (existing>=0) this.data.bookmarks.splice(existing,1); else this.data.bookmarks.push({id:crypto.randomUUID(),title:tab.title,url:tab.url});
    this.changed();
  }
  async external(url) {
    if (!webURL(url) && !/^(mailto:|tel:)[^\r\n]+$/i.test(url)) return;
    const result=await dialog.showMessageBox(this.win,{type:'question',title:'Open outside Astra?',message:`Open ${url.slice(0,200)} in another application?`,buttons:['Open','Cancel'],defaultId:1,cancelId:1});
    if (result.response===0) await shell.openExternal(url);
  }
  async savePage(wc) { const result=await dialog.showSaveDialog(this.win,{defaultPath:'Page.html',filters:[{name:'Web page',extensions:['html']}]}); if (result.filePath) await wc.savePage(result.filePath,'HTMLComplete'); }
  showMenu(kind,id) {
    let template=[];
    if (kind==='google') template=GOOGLE_APPS.map(([label,url])=>({label,click:()=>this.newTab(url)}));
    else if (kind==='tab') {
      const tab=this.tabs.find(t=>t.id===id); if (!tab) return;
      template=[{label:tab.pinned?'Unpin tab':'Pin tab',click:()=>{tab.pinned=!tab.pinned;this.persistSession();this.publish();}},{label:tab.muted?'Unmute tab':'Mute tab',enabled:!!tab.view,click:()=>{tab.view.webContents.setAudioMuted(!tab.muted);tab.muted=!tab.muted;this.publish();}},{label:'Duplicate tab',click:()=>this.newTab(tab.url)},{label:'Split with current tab',enabled:tab.kind==='web' && id!==this.activeId,click:()=>{this.splitId=id;this.layout();this.publish();}},{type:'separator'},{label:'Close tab',click:()=>this.closeTab(id)}];
    } else template=[
      {label:'New tab',accelerator:'Ctrl+T',click:()=>this.newTab()}, {label:'New window',accelerator:'Ctrl+N',click:()=>new AstraWindow(this.profileId)},
      {label:'New private window',accelerator:'Ctrl+Shift+N',click:()=>new AstraWindow(this.profileId,true)},
      {type:'separator'}, ...['history','bookmarks','downloads'].map(kind=>({label:kind[0].toUpperCase()+kind.slice(1),click:()=>this.page(kind)})),
      {label:'Ask ChatNeo',type:'checkbox',checked:this.sidebar,click:()=>{this.sidebar=!this.sidebar;this.layout();this.publish();}},
      {label:'Split view',type:'checkbox',checked:!!this.splitId,enabled:this.active?.kind==='web',click:()=>{this.splitId=this.splitId?null:this.tabs.find(t=>t.kind==='web'&&t.id!==this.activeId)?.id||null;this.layout();this.publish();}},
      {label:'Reopen closed tab',enabled:this.closedTabs.length>0,click:()=>{const tab=this.closedTabs.pop();if(tab)this.newTab(tab.url,tab);}},
      {type:'separator'},{label:'Find in page',accelerator:'Ctrl+F',click:()=>this.sendCommand({type:'find'})},
      {label:'Zoom',submenu:[{label:'Zoom in',click:()=>this.zoom('in')},{label:'Zoom out',click:()=>this.zoom('out')},{label:'Actual size',click:()=>this.zoom('reset')}]},
      {label:'Save page as…',enabled:!!this.active?.view,click:()=>this.savePage(this.active.view.webContents)},
      {label:'Print…',enabled:!!this.active?.view,click:()=>this.active.view.webContents.print({})},
      {label:'Full screen',accelerator:'F11',click:()=>this.win.setFullScreen(!this.win.isFullScreen())},
      {type:'separator'},{label:'Astra settings',click:()=>this.page('settings')},
      {label:'Check for updates',click:()=>{this.page('settings');updater.check().catch(error=>this.sendCommand({type:'toast',message:error.message}));}},
      {label:`About Astra ${version}`,click:()=>dialog.showMessageBox(this.win,{title:'About Astra',message:`Astra ${version}`,detail:`An original browser by Amigo Intelligence.\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome}\n\nGoogle applications are websites. Google controls sign-in availability.`,icon:ICON})},
    ];
    Menu.buildFromTemplate(template).popup({window:this.win});
  }
}

ipcMain.handle('astra:command', async (event,action,payload={}) => {
  const b=trustedSender(event); if (!b) throw new Error('This page cannot control Astra.');
  if (!payload || typeof payload!=='object' || Array.isArray(payload)) throw new Error('Invalid browser command.');
  const fromSidebar=b.sideView?.webContents===event.sender;
  if(fromSidebar&&!new Set(['sidebar-ready','toggle-sidebar','neo-submit','neo-cancel','neo-account','neo-history','neo-messages','neo-model','neo-login','neo-context-toggle','neo-select-screen','activate-tab','navigate']).has(action))throw new Error('This action is not available in the sidebar.');
  const wc=b.active?.view?.webContents;
  switch (action) {
    case 'ready': b.publish(); return true;
    case 'neo-submit': {
      const context=fromSidebar&&payload.task!=='image'?await b.captureContext():undefined;
      if(context)b.sendCommand({type:'neo-packet',key:payload.key,shared:{title:context.title,visual:!!context.screenshot,text:!!context.text}});
      return b.neo.submit(payload,context);
    }
    case 'neo-cancel': return b.neo.cancel(payload.key);
    case 'neo-account': { const identity=await b.neo.account(); b.setIdentity(identity,!!identity); b.publish(); return b.identity; }
    case 'neo-history': return b.neo.history();
    case 'neo-messages': return b.neo.messages(payload.id);
    case 'neo-model': {const model=!b.private&&b.identity?.plus&&payload.model==='exo'?'exo':'io';b.data.neoModel=model;b.changed();return model;}
    case 'neo-login': return b.newTab(CHATNEO+'login');
    case 'sidebar-ready': b.publish();return;
    case 'neo-context-toggle': if(payload.mode==='tab'){b.contextMode='tab';b.contextAttached=true;}else b.contextAttached=!b.contextAttached;b.publish();return;
    case 'neo-select-screen': return b.selectScreen();
    case 'layout': b.top=Math.max(70,Math.min(200,Number(payload.top)||94)); b.left=Math.max(0,Math.min(300,Number(payload.left)||0)); b.layout(); return;
    case 'navigate': return b.navigate(String(payload.value||'').slice(0,12000),!!payload.newTab);
    case 'new-tab': return b.newTab(payload.url);
    case 'activate-tab': if(fromSidebar){b.contextMode='tab';b.contextAttached=true;}return b.activate(payload.id);
    case 'close-tab': return b.closeTab(payload.id);
    case 'move-tab': { const from=b.tabs.findIndex(t=>t.id===payload.id),to=b.tabs.findIndex(t=>t.id===payload.targetId); if(from>=0&&to>=0){const [tab]=b.tabs.splice(from,1);b.tabs.splice(to,0,tab);b.persistSession();b.publish();}return; }
    case 'back': return b.back(); case 'forward': return b.forward();
    case 'reload': if (wc) wc.isLoading()?wc.stop():wc.reload(); return;
    case 'bookmark': return b.bookmark();
    case 'show-page': return b.page(payload.kind);
    case 'menu': return b.showMenu(payload.kind,payload.id);
    case 'window': if(payload.action==='minimize')b.win.minimize();else if(payload.action==='maximize')b.win.isMaximized()?b.win.unmaximize():b.win.maximize();else if(payload.action==='close')b.win.close();return;
    case 'find': if (wc && payload.text) wc.findInPage(String(payload.text).slice(0,1000),{forward:payload.forward!==false,findNext:!!payload.next}); else wc?.stopFindInPage('clearSelection'); return;
    case 'stop-find': wc?.stopFindInPage('clearSelection'); return;
    case 'zoom': return b.zoom(payload.direction);
    case 'toggle-sidebar': b.sidebar=!b.sidebar; b.layout();b.publish();return;
    case 'split': {const other=payload.id || b.tabs.find(t=>t.kind==='web'&&t.id!==b.activeId)?.id;b.splitId=b.splitId?null:other||null;b.layout();b.publish();return;}
    case 'toggle-private': return void new AstraWindow(b.profileId,true);
    case 'new-window': return void new AstraWindow(b.profileId);
    case 'reopen-tab': {const tab=b.closedTabs.pop();if(tab)b.newTab(tab.url,tab);return;}
    case 'settings': b.data.settings=cleanSettings({...b.data.settings,...payload.changes});b.layout();b.changed();return;
    case 'set-profile-photo': {
      if(b.private)return;
      const value=typeof payload.data==='string'?payload.data:'';
      if(value && value.length>2000000) throw new Error('Choose a smaller image.');
      b.data.settings=cleanSettings({...b.data.settings,profilePhoto:value});
      b.changed();return;
    }
    case 'dismiss-welcome': if(!b.private){b.data.settings=cleanSettings({...b.data.settings,welcomeSeen:true});b.changed();}return;
    case 'delete-bookmark': b.data.bookmarks=b.data.bookmarks.filter(x=>x.id!==payload.id);b.changed();return;
    case 'clear-history': b.data.history=[];b.changed();return;
    case 'clear-data': {
      if(payload.scope==='cache'){await b.session.clearCache();b.sendCommand({type:'toast',message:'Cached files cleared.'});return;}
      const {response}=await dialog.showMessageBox(b.win,{type:'warning',title:'Clear site data?',message:'Clear cookies and website storage for this Astra profile? You will be signed out of websites.',buttons:['Clear site data','Cancel'],defaultId:1,cancelId:1});
      if(response===0){await b.session.clearStorageData();b.data.permissions={};b.clearNeoSession();b.changed();}return;
    }
    case 'open-download': {const d=b.data.downloads.find(x=>x.id===payload.id);if(d?.state==='completed'&&d.path){const err=await shell.openPath(d.path);if(err)b.sendCommand({type:'toast',message:err});}return;}
    case 'show-download': {const d=b.data.downloads.find(x=>x.id===payload.id);if(d?.path)shell.showItemInFolder(d.path);return;}
    case 'download-control': {const d=b.liveDownloads?.get(payload.id);if(d){if(payload.action==='cancel')d.cancel();else if(payload.action==='pause')d.pause();else if(payload.action==='resume')d.resume();}return;}
    case 'open-external': return b.external(String(payload.url||''));
    case 'add-profile': {const name=String(payload.name||'').trim().slice(0,40);if(!name)return;const id=crypto.randomUUID();store.config.profiles.push({id,name});store.saveConfig();notifyAll();return;}
    case 'set-profile': if(store.config.profiles.some(p=>p.id===payload.id)){store.config.activeProfile=payload.id;store.saveConfig();new AstraWindow(payload.id);}return;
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
    case 'import-bookmarks': {const r=await dialog.showOpenDialog(b.win,{filters:[{name:'Bookmarks',extensions:['json']}],properties:['openFile']});if(!r.canceled){const rows=JSON.parse(fs.readFileSync(r.filePaths[0],'utf8'));if(!Array.isArray(rows))throw new Error('Choose a JSON bookmarks export.');for(const row of rows.slice(0,5000)){const url=webURL(row.url);if(url&&!b.data.bookmarks.some(x=>x.url===url))b.data.bookmarks.push({id:crypto.randomUUID(),title:String(row.title||url).slice(0,300),url});}b.changed();}return;}
    default: throw new Error('Unknown browser command.');
  }
});

// Local automation can inspect the saved token without exposing it to web pages.
if (process.env.ASTRA_TEST_PROFILE) globalThis.__astraTest = { token: () => [...browsers][0]?.tokens?.value || '' };

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null); store=createProfileStore(app.getPath('userData'));
  const publicKey=fs.readFileSync(path.resolve(__dirname,'../../assets/update-public-key.pem'),'utf8');
  updater=createReleaseUpdater({app,isPackaged:app.isPackaged,publicKey,currentVersion:version,onState:notifyAll,onAvailable:state=>{if(Notification.isSupported())new Notification({title:'Astra update available',body:`Astra ${state.availableVersion} is ready to download.`,icon:ICON}).show();}});
  const initialURL=webURL(process.argv.find(arg=>/^https?:\/\//i.test(arg))) || undefined;
  const b=new AstraWindow(store.config.activeProfile,false,initialURL,{restore:true});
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
