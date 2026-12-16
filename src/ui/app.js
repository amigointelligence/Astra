'use strict';

const $ = id => document.getElementById(id);
const paths = {
  back:'M19 12H5m6-6-6 6 6 6',forward:'M5 12h14m-6-6 6 6-6 6',up:'M12 20V4m-7 7 7-7 7 7',
  plus:'M12 5v14M5 12h14',close:'m6 6 12 12M18 6 6 18',down:'m6 9 6 6 6-6',
  reload:'M20 10a8 8 0 1 0-.4 5M20 4v6h-6',stop:'M5 5h14v14H5Z',
  sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  star:'m12 2.5 2.95 5.98 6.6 .96 -4.78 4.66 1.13 6.58 -5.9 3.1 1.13 -6.58 -6.6 -.96Z',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM16 16l5 5',
  history:'M3.5 11a8.5 8.5 0 1 1 2.3 7M3.5 5.5V11H9m3-4v5l3 2',
  chat:'M4 8a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5H9l-5 2V8ZM8 9h8m-8 4h5',
  panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',
  split:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM12 4v16',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z',
  settings:'M12 8a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM9 3h6l.6 3 2 1.2 2.8-.9 3 5.2-2.3 2.1v2.3l2.3 2.1-3 5.2-2.8-.9-2 1.2-.6 3H9l-.6-3-2-1.2-2.8.9-3-5.2L3 13.9v-2.3L.6 9.5l3-5.2 2.8.9 2-1.2Z',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',folder:'M3 7h7l2 2h9v11H3ZM3 7V4h7l2 3',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  check:'m5 12 4 4L19 6',shield:'M12 3 3 6v6c0 5 9 9 9 9s9-4 9-9V6ZM8 12l3 3 5-6',
  more:'M12 5h.01M12 12h.01M12 19h.01',minimize:'M5 12h14',maximize:'M5 5h14v14H5Z',restore:'M8 8h12v12H8ZM5 16H3V3h13v2',
  mail:'M3 5h18v14H3ZM3 5l9 7 9-7',drive:'m9 3 6 0 7 12-3 6H5l-3-6ZM9 3l7 12H2m20 0H8l7-12',
  doc:'M6 3h8l4 4v14H6ZM14 3v5h4M9 12h6m-6 4h6',calendar:'M4 5h16v16H4ZM4 10h16M8 3v4m8-4v4',
  video:'M5 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM17 10l5-3v10l-5-3',
  sound:'M4 9h4l5-4v14l-5-4H4ZM17 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  moon:'M20 14A8 8 0 0 1 10 4a9 9 0 1 0 10 10Z',
  pause:'M8 5v14M16 5v14',play:'m8 4 12 8-12 8Z'
};
function icon(name,size=18){return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3.3:1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.globe}"/></svg>`;}
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function safeImage(value){try{const u=new URL(value);return u.protocol==='https:'||/^data:image\/(png|jpe?g|gif|webp|x-icon|vnd.microsoft.icon);/i.test(value)?value:'';}catch{return '';}}
let state={version:'',private:false,profile:{id:'default',name:'Personal'},profiles:[],tabs:[],activeId:null,bookmarks:[],history:[],downloads:[],settings:{theme:'system',searchEngine:'google',restoreSession:true,verticalTabs:false,blockTrackers:true,doNotTrack:false,showBookmarksBar:false,accentColor:'default',profilePhoto:'',welcomeSeen:false},update:{status:'unavailable'},extensions:[],identity:null,neoModel:'io',welcome:false};
let pageKey='',pageSnapshot='',toastTimer,findVisible=false,layoutFrame,historyQuery='';
const neoChats=new Map(),neoJobs=new Map(),neoAccounts=new Set(),seenTabs=new Set(),arrivingTabs=new Map(),homeArrivals=new Map();
const ARRIVAL_MS=500;
let tabsRendered=false;
const active=()=>state.tabs.find(t=>t.id===state.activeId);
const exoAllowed=()=>!state.private&&!!state.identity?.plus;
const chatModel=()=>exoAllowed()&&state.neoModel==='exo'?'exo':'io';

const ACCENTS=[
  {id:'default',label:'Default',color:''},
  {id:'slate',label:'Slate',color:'#6b7280'},
  {id:'blue',label:'Blue',color:'#4a90e2'},
  {id:'violet',label:'Violet',color:'#8b5cf6'},
  {id:'pink',label:'Pink',color:'#ec4899'},
  {id:'orange',label:'Orange',color:'#f59e0b'},
  {id:'green',label:'Green',color:'#22a06a'},
  {id:'teal',label:'Teal',color:'#14b8a6'}
];
function applyAccent(id){
  const found=ACCENTS.find(a=>a.id===id) || ACCENTS[0];
  const root=document.documentElement;
  if(!found.color){
    root.style.removeProperty('--strip');
    root.style.removeProperty('--accent');
    root.dataset.accent='default';
    return;
  }
  root.style.setProperty('--accent', found.color);
  root.style.setProperty('--strip', "color-mix(in srgb, " + found.color + " 18%, var(--bg))");
  root.dataset.accent=found.id;
}
function renderProfileMenu(){
  const menu=$('profile-menu'); if(!menu) return;
  const photo=(state.settings?.profilePhoto||'').trim();
  const initial=(state.identity?.firstName || state.profile?.name || 'Personal').slice(0,1).toUpperCase();
  const avatar=$('profile-menu-avatar');
  avatar.textContent = photo ? '' : initial;
  avatar.style.backgroundImage = photo ? 'url("' + photo + '")' : '';
  avatar.classList.toggle('has-photo', !!photo);
  $('profile-menu-name').textContent = state.identity?.name || state.profile?.name || 'Personal';
  const acct = state.identity ? ('Signed in as ' + (state.identity.name || state.identity.firstName || 'ChatNeo user')) : 'Not signed in to ChatNeo';
  $('profile-menu-account').textContent = acct;
  $('profile-signin').textContent = state.identity ? 'Open ChatNeo account' : 'Sign in to ChatNeo';
  $('profile-photo-remove').hidden = !photo;
  const swatches=$('accent-swatches');
  const current=state.settings?.accentColor||'default';
  swatches.innerHTML = ACCENTS.map(a=>'<button type="button" class="accent-swatch ' + (a.id===current?'selected':'') + '" data-accent="' + a.id + '" title="' + a.label + '" aria-label="' + a.label + '" aria-pressed="' + (a.id===current) + '" style="--swatch:' + (a.color||'var(--soft)') + '">' + (a.id===current?'<span class="swatch-dot"></span>':'') + '</button>').join('');
}
function toggleProfileMenu(force){
  const menu=$('profile-menu'); if(!menu) return;
  const show = typeof force==='boolean' ? force : menu.hidden;
  if(show) { renderProfileMenu(); invoke('neo-account').then(r=>{ if(r && (r.id||r.name)){ state.identity=r; renderProfileMenu(); } }).catch(()=>{}); }
  menu.hidden = !show;
}
function closeProfileMenu(){ toggleProfileMenu(false); }
function showWelcomeIfNeeded(){
  const modal=$('welcome-modal'); if(!modal) return;
  const should = !!state.welcome && !state.private;
  modal.hidden = !should;
}
async function handleProfilePhotoFile(file){
  if(!file) return;
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)){ toast('Choose a PNG, JPG, WEBP, or GIF image.'); return; }
  try {
    const dataUrl = await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(new Error('Could not read that image.'));
      reader.onload=()=>{
        const img=new Image();
        img.onerror=()=>reject(new Error('Could not load that image.'));
        img.onload=()=>{
          const size=128, canvas=document.createElement('canvas');
          canvas.width=size; canvas.height=size;
          const ctx=canvas.getContext('2d');
          const scale=Math.max(size/img.width, size/img.height);
          const w=img.width*scale, h=img.height*scale;
          ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,size,size);
          ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
          resolve(canvas.toDataURL('image/jpeg',0.88));
        };
        img.src=String(reader.result||'');
      };
      reader.readAsDataURL(file);
    });
    await invoke('set-profile-photo',{data:dataUrl});
    closeProfileMenu();
  } catch(err) { toast(err.message || 'Could not set profile photo.'); }
}
async function invoke(action,payload={}){
  try{
    if(!window.astra?.invoke)throw Error('Astra is still connecting. Try again in a moment.');
    const result=await window.astra.invoke(action,payload);
    if(result?.error)toast(result.error);
    return result;
  }catch(error){toast(error.message||'That action could not be completed.');return null;}
}
function toast(message){clearTimeout(toastTimer);$('toast').textContent=String(message);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
function setIcon(id,name,size){$(id).innerHTML=icon(name,size);}
function queueLayout(){cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{
  const top=Math.ceil($('browser-header').getBoundingClientRect().height);
  const left=state.settings.verticalTabs?Math.ceil($('vertical-rail').getBoundingClientRect().width):0;
  $('vertical-rail').style.top=`${top}px`;
  $('content').style.marginRight=state.sidebar?`${Math.min(400,Math.floor(window.innerWidth*.34))}px`:'0px';
  invoke('layout',{top,left});
});}
function tabMarkup(tab){
  const favicon=safeImage(tab.favicon);
  const visual=tab.loading?'<span class="loading"></span>':favicon?`<img src="${esc(favicon)}" alt="" referrerpolicy="no-referrer">`:tab.kind==='web'?icon('globe',15):'<img class="new-tab-icon" src="../../assets/Astra-newtab.png" alt="">';
  let entering=false,delay=0;
  if(tabsRendered){
    const start=arrivingTabs.get(tab.id);
    if(start===undefined){
      if(!seenTabs.has(tab.id)){
        const now=Date.now();
        arrivingTabs.set(tab.id,now);
        if(tab.kind==='home')homeArrivals.set(tab.id,now);
        entering=true;
      }
    }else{
      delay=Date.now()-start;
      if(delay>=ARRIVAL_MS)arrivingTabs.delete(tab.id);
      else entering=true;
    }
  }
  const arrivalStyle=entering?` style="animation-delay:-${Math.max(0,Math.min(delay,ARRIVAL_MS-1))}ms"`:'';
  return `<div class="tab${tab.id===state.activeId?' active':''}${tab.pinned?' pinned':''}${entering?' tab-new':''}"${arrivalStyle} role="tab" aria-selected="${tab.id===state.activeId}" tabindex="${tab.id===state.activeId?0:-1}" draggable="true" data-tab="${esc(tab.id)}" title="${esc(tab.title||'New Tab')}"><span class="favicon">${visual}</span><span class="tab-label">${esc(tab.title||'New Tab')}</span>${tab.audible?`<span class="tab-audio">${icon('sound',12)}</span>`:''}<button class="tab-close" data-close-tab="${esc(tab.id)}" title="Close tab" aria-label="Close ${esc(tab.title||'tab')}">${icon('close',12)}</button></div>`;
}
function renderTabLists(){
  const markup=state.tabs.map(tabMarkup).join('');
  $('tabs').innerHTML=markup;
  $('vertical-tabs').innerHTML=markup;
  seenTabs.clear();
  for(const tab of state.tabs)seenTabs.add(tab.id);
  tabsRendered=true;
}
function sameId(value){return state.tabs.find(t=>String(t.id)===value)?.id;}
function bindTabs(container){
  container.onclick=event=>{const close=event.target.closest('[data-close-tab]');const tab=event.target.closest('[data-tab]');if(close){event.stopPropagation();invoke('close-tab',{id:sameId(close.dataset.closeTab)});}else if(tab)invoke('activate-tab',{id:sameId(tab.dataset.tab)});};
  container.onauxclick=event=>{const tab=event.target.closest('[data-tab]');if(event.button===1&&tab){event.preventDefault();invoke('close-tab',{id:sameId(tab.dataset.tab)});}};
  container.oncontextmenu=event=>{const tab=event.target.closest('[data-tab]');if(tab){event.preventDefault();invoke('menu',{kind:'tab',id:sameId(tab.dataset.tab)});}};
  container.ondragstart=event=>{const tab=event.target.closest('[data-tab]');if(tab)event.dataTransfer.setData('text/astra-tab',tab.dataset.tab);};
  container.ondragover=event=>{if(event.target.closest('[data-tab]'))event.preventDefault();};
  container.ondrop=event=>{const tab=event.target.closest('[data-tab]');const source=event.dataTransfer.getData('text/astra-tab');if(tab&&source){event.preventDefault();invoke('move-tab',{id:sameId(source),targetId:sameId(tab.dataset.tab)});}};
  container.onkeydown=event=>{const tab=event.target.closest('[data-tab]');if(!tab)return;const index=state.tabs.findIndex(t=>String(t.id)===tab.dataset.tab);if(event.key==='Enter'||event.key===' '){event.preventDefault();invoke('activate-tab',{id:state.tabs[index].id});}else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();const next=state.tabs[(index+state.tabs.length+(event.key==='ArrowLeft'?-1:1))%state.tabs.length];invoke('activate-tab',{id:next.id});}};
}
let _identityFetched=false;
function render(next){
  if(!next||!Array.isArray(next.tabs))return;
  state={...state,...next,settings:{...state.settings,...next.settings},update:{...state.update,...next.update}};
  if(!_identityFetched && !state.private){ _identityFetched=true; invoke('neo-account').then(r=>{ if(r && (r.id||r.name)){ state.identity=r; renderProfileMenu(); const p=$('profile'); if(p){ const photo=(state.settings?.profilePhoto||'').trim(); const initial=(state.identity?.firstName||state.profile?.name||'Personal').slice(0,1).toUpperCase(); if(!photo){p.textContent=initial;} } } }).catch(()=>{}); }
  document.documentElement.dataset.theme=state.settings.theme||'system';
  applyAccent(state.settings.accentColor||'default');
  showWelcomeIfNeeded();
  document.body.classList.toggle('vertical',!!state.settings.verticalTabs);
  document.body.classList.toggle('private',!!state.private);
  const tab=active();
  document.title=`${tab?.title||'Astra'}${state.private?' · Private':''} — Astra`;
  renderTabLists();
  $('vertical-rail').hidden=!state.settings.verticalTabs;
  $('private-label').hidden=!state.private;
  $('window-label').textContent=state.private?'Astra · Private':'Astra';
  const photo = (state.settings?.profilePhoto||'').trim();
  const initial = (state.identity?.firstName || state.profile?.name || 'Personal').slice(0,1).toUpperCase();
  $('profile').textContent = photo ? '' : initial;
  $('profile').style.backgroundImage = photo ? `url("${photo}")` : '';
  $('profile').classList.toggle('has-photo', !!photo);
  $('profile').title = `${state.profile?.name||'Personal'} · Profile`;
  renderProfileMenu();
  $('back').disabled=!tab?.canGoBack;$('forward').disabled=!tab?.canGoForward;
  setIcon('reload',tab?.loading?'close':'reload');
  $('reload').title=tab?.loading?'Stop loading':'Reload (Ctrl+R)';
  $('reload').setAttribute('aria-label',tab?.loading?'Stop loading':'Reload');
  if(document.activeElement!==$('url'))$('url').value=tab?.kind==='web'?tab.url||'':tab?.kind&&tab.kind!=='home'?`astra://${tab.kind}`:'';
  $('bookmark').disabled=tab?.kind!=='web';
  $('bookmark').classList.toggle('saved',state.bookmarks.some(b=>b.url===tab?.url));
  $('ask').classList.toggle('active',!!state.sidebar);
  $('ask').hidden=tab?.kind==='home';
  $('split').hidden=tab?.kind!=='web';
  $('split').classList.toggle('active',!!state.splitId);
  $('update-action').hidden=!state.update.availableVersion||['disabled','unavailable','current'].includes(state.update.status);
  $('update-action').disabled=['downloading','installing'].includes(state.update.status);
  $('update-action').textContent=state.update.status==='downloading'?`${Math.round(state.update.percent||0)}%`:['ready','downloaded'].includes(state.update.status)?'Restart':state.update.status==='installing'?'Installing…':'Update';
  $('update-action').title=['ready','downloaded'].includes(state.update.status)?'Restart Astra and install the update':`Download and restart with Astra ${state.update.availableVersion||''}`;
  setIcon('maximize',state.maximized?'restore':'maximize',12);
  $('maximize').title=state.maximized?'Restore':'Maximize';
  $('maximize').setAttribute('aria-label',state.maximized?'Restore':'Maximize');
  renderBookmarks();renderPage(tab);queueLayout();
}
function renderBookmarks(){
  $('bookmarks-bar').hidden=!state.settings.showBookmarksBar;
  $('bookmarks-bar').innerHTML=state.bookmarks.length?state.bookmarks.slice(0,30).map(b=>`<button data-bookmark-url="${esc(b.url)}" title="${esc(b.url)}">${icon('globe',13)}<span>${esc(b.title||b.url)}</span></button>`).join(''):'<span class="bookmarks-hint">Save a page with the star to keep it here.</span>';
}
const pages={history:['History','history'],bookmarks:['Bookmarks','star'],downloads:['Downloads','download'],settings:['Settings','sliders']};
function renderPage(tab){
  if(!tab)return;
  const key=`${tab.id}:${tab.kind}`;
  if(tab.kind==='web'){
    if(pageKey!==key){$('content').replaceChildren();pageKey=key;pageSnapshot='';}
    return;
  }
  const snapshot=JSON.stringify(tab.kind==='settings'?[state.settings,state.profiles,state.profile,state.update,state.version,state.extensions]:tab.kind==='bookmarks'?state.bookmarks:tab.kind==='history'?state.history:tab.kind==='downloads'?state.downloads:[state.private,state.settings.searchEngine,state.neoModel,state.identity]);
  if(key===pageKey&&snapshot===pageSnapshot)return;
  const editing=$('content').contains(document.activeElement)&&document.activeElement?.id==='profile-name';
  if(editing&&key===pageKey&&tab.kind==='settings')return;
  if(key===pageKey&&tab.kind==='history'&&document.activeElement?.id==='history-filter'){
    pageSnapshot=snapshot;renderRecords('history');return;
  }
  pageKey=key;pageSnapshot=snapshot;
  if(tab.kind==='home'){renderHome();return;}
  const [title,graphic]=pages[tab.kind]||['Astra','globe'];
  const pageActions=tab.kind==='history'&&state.history.length?'<button class="text-button" data-action="clear-history">Clear history</button>':tab.kind==='bookmarks'?'<button class="text-button" data-action="import-bookmarks">Import JSON</button><button class="text-button" data-action="export-bookmarks">Export JSON</button>':'';
  $('content').innerHTML=`<section class="page page-${esc(tab.kind)}"><div class="page-heading">${icon(graphic,24)}<h1>${title}</h1>${pageActions}</div>${tab.kind==='history'?`<div class="history-search">${icon('search',17)}<input id="history-filter" type="search" placeholder="Search history" aria-label="Search history" value="${esc(historyQuery)}"></div>`:''}<div id="page-body"></div></section>`;
  if(tab.kind==='settings')renderSettings();else renderRecords(tab.kind);
}
function renderHome(){
  const focused=document.activeElement?.id==='home-query';
  const chat=neoChat(),draft=chat.draft||'',model=chatModel(),models=exoAllowed()?['io','exo']:['io'];
  const homeStart=homeArrivals.get(state.activeId);const homeElapsed=homeStart!==undefined?Date.now()-homeStart:0;
  const arriving=homeStart!==undefined&&homeElapsed<ARRIVAL_MS;
  if(homeStart!==undefined&&!arriving)homeArrivals.delete(state.activeId);
  const homeStyle=arriving?` style="--home-arrival-delay:-${Math.min(homeElapsed,ARRIVAL_MS-1)}ms"`:'';
  $('content').innerHTML=`<section class="home original-home${chat.messages.length?' has-thread':''}${arriving?' home-arrive':''}"${homeStyle}>
    <div class="home-nav"><button id="neo-history" class="drawer-toggle" title="Chat history" aria-label="Chat history">${icon('panel',21)}</button><button id="neo-model" class="model-pick" title="${exoAllowed()?'Choose model':'4.2 Io · ChatNeo Plus unlocks Exo'}" aria-label="Choose model">4.2 ${model==='exo'?'Exo':'Io'}${icon('down',14)}</button><div id="neo-model-menu" class="model-menu" hidden>${models.map(value=>`<button type="button" data-neo-model="${value}"><img src="../../assets/ChatNeo.png" alt="" width="17" height="17">4.2 ${value==='exo'?'Exo':'Io'}${value===model?icon('check',15):''}</button>`).join('')}</div></div>
    <div class="home-center"><div class="wordmark"><img src="../../assets/ChatNeo.png" alt="ChatNeo"><h1>${esc(neoGreeting())}</h1></div><div id="neo-thread" class="neo-thread" ${chat.messages.length?'':'hidden'}></div><div class="composer-slot"><form id="home-search" class="home-search original-composer"><div id="neo-extras" class="extras" hidden></div><div class="entry"><button id="neo-upload" class="plus" type="button" title="Upload files" aria-label="Upload files">${icon('plus',21)}</button><textarea id="home-query" rows="1" aria-label="Ask ChatNeo or search the web" placeholder="Ask ChatNeo or search the web" spellcheck="false"></textarea><button id="neo-send" class="submit" type="submit" title="Send" aria-label="Send">${icon('up',19)}</button><input id="neo-files" type="file" multiple hidden accept="image/*,text/*,.csv,.md,.json,.py,.js"></div></form></div></div>
    <div id="neo-drawer-shade" class="drawer-shade" hidden></div><section id="neo-drawer" class="history-drawer" hidden aria-label="Chat history"><div class="drawer-heading"><strong>Chat history</strong><span></span><button id="neo-new-chat" class="icon-button" title="New chat" aria-label="New chat">${icon('plus',18)}</button><button id="neo-drawer-close" class="icon-button" title="Close chat history" aria-label="Close chat history">${icon('close',18)}</button></div><div class="drawer-list" id="neo-history-list"></div><button class="drawer-foot" data-neo-open="chat"><img src="../../assets/ChatNeo.png" alt="" width="16" height="16">Open ChatNeo${icon('forward',15)}</button></section></section>`;
  $('home-query').value=draft;
  $('home-search').onsubmit=event=>{event.preventDefault();neoSubmit();};
  $('home-query').oninput=()=>{chat.draft=$('home-query').value;neoComposer(chat);};
  $('home-query').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();neoSubmit();}};
  $('neo-model').onclick=()=>{$('neo-model-menu').hidden=!$('neo-model-menu').hidden;};
  $('neo-model-menu').onclick=event=>{const button=event.target.closest('[data-neo-model]');if(!button)return;$('neo-model-menu').hidden=true;const model=button.dataset.neoModel==='exo'&&!exoAllowed()?'io':button.dataset.neoModel;invoke('neo-model',{model});};
  $('neo-history').onclick=neoHistory;
  $('neo-drawer-close').onclick=$('neo-drawer-shade').onclick=()=>{$('neo-drawer').hidden=true;$('neo-drawer-shade').hidden=true;};
  $('neo-new-chat').onclick=()=>{if(chat.busy)invoke('neo-cancel',{key:chat.key});neoChats.delete(state.activeId);renderHome();};
  $('neo-upload').onclick=()=>$('neo-files').click();
  $('neo-files').onchange=async()=>{await neoAddFiles($('neo-files').files);if($('neo-files'))$('neo-files').value='';};
  $('home-query').onpaste=event=>{if(event.clipboardData.files.length){event.preventDefault();neoAddFiles(event.clipboardData.files);}};
  $('home-search').ondragover=event=>event.preventDefault();
  $('home-search').ondrop=event=>{event.preventDefault();neoAddFiles(event.dataTransfer.files);};
  neoComposer(chat);neoThread(chat);
  if(focused)$('home-query').focus();
  const profileKey=String(state.profile?.id);
  if(!neoAccounts.has(profileKey)){neoAccounts.add(profileKey);invoke('neo-account');}
}
function neoChat(){if(!neoChats.has(state.activeId))neoChats.set(state.activeId,{messages:[],files:[],draft:'',busy:false,error:'',status:'',key:null});return neoChats.get(state.activeId);}
function neoGreeting(){
  const hour=new Date().getHours(),hello=hour<12?'Good morning':hour<18?'Good afternoon':'Good evening';
  const who=String(state.identity?.firstName||state.identity?.first_name||'').trim().split(/\s+/)[0];
  return who&&!who.includes('@')&&/^[\p{L}][\p{L}\p{M}'’-]*$/u.test(who)?`${hello}, ${who}`:hello;
}
function neoComposer(chat){
  if(!$('home-query'))return;
  const input=$('home-query'),send=$('neo-send');
  input.style.height='auto';input.style.height=`${Math.min(138,input.scrollHeight)}px`;
  const has=!!input.value.trim()||chat.files.length;
  send.innerHTML=icon(chat.busy?'stop':'up',chat.busy?17:19);send.disabled=!chat.busy&&!has;
  send.title=chat.busy?'Stop generating':'Send';send.setAttribute('aria-label',send.title);send.classList.toggle('has',!!has);
  $('neo-extras').innerHTML=chat.files.map((file,index)=>`<button type="button" class="tag" data-remove-file="${index}" title="Remove ${esc(file.name)}">${icon('doc',14)}${esc(file.name.slice(0,25))}${icon('close',13)}</button>`).join('');
  $('neo-extras').hidden=!chat.files.length;
}
function neoIntent(text,files,followup){
  const value=text.trim().toLowerCase();
  if(/^(?:please )?(?:draw|illustrate|paint)\b|^(?:please )?(?:create|make|generate|design)\b.{0,38}\b(image|photo|illustration|logo|picture|wallpaper|poster|artwork|portrait)\b/.test(value))return'image';
  if(files)return'chat';
  if(/\b(search (?:for|the web|online|google)|look up|browse the web|find sources|latest|news|weather|today|current price|this week|tonight|near me|online)\b/.test(value))return'search';
  if(followup||/^(?:hi|hello|hey|thanks|thank you|good (?:morning|afternoon|evening)|how are you|can you help|please help|i (?:need|want|am|have|think)|i['’]m|let['’]s|what can you do|who are you)\b/.test(value))return'chat';
  return /^(?:(?:can|could|would) you |please )?(?:write|reply|answer|respond|create|make|draft|generate|brainstorm|compose|edit|rewrite|proofread|shorten|summari[sz]e|translate|rephrase|code|debug|fix|solve|calculate|tell me|give me|plan|help me|explain|imagine|pretend)\b/.test(value)?'chat':'search';
}
async function neoAddFiles(files){
  const chat=neoChat();
  for(const file of files){
    if(chat.files.length>=4){toast('Attach up to four files at once.');break;}
    if(file.size>15*1024*1024){toast('Choose a file under 15 MB.');continue;}
    if(chat.files.reduce((total,item)=>total+(item.size||0),0)+file.size>20*1024*1024){toast('Attachments must total at most 20 MB.');continue;}
    if(!file.type.startsWith('image/')&&!file.type.startsWith('text/')&&!/\.(md|json|csv|js|py|txt)$/i.test(file.name)){toast('Open full ChatNeo for this file type.');continue;}
    try{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Could not open that file.'));reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file);});
      const text=file.type.startsWith('text/')||/\.(md|json|csv|js|py|txt)$/i.test(file.name)?(await file.text()).slice(0,30000):'';
      chat.files.push({name:file.name,type:file.type||'application/octet-stream',data,text,size:file.size});
    }catch(error){toast(error.message);}
  }
  if(active()?.kind==='home'&&neoChat()===chat){neoComposer(chat);$('home-query')?.focus();}
}
async function neoSubmit(){
  const chat=neoChat();if(chat.busy){invoke('neo-cancel',{key:chat.key});return;}
  const text=$('home-query')?.value.trim()||'';
  if(!text&&!chat.files.length)return;
  if(text.length>24000){toast('Keep each message under 24,000 characters.');return;}
  const files=chat.files.map(({size,...file})=>file),task=neoIntent(text,!!files.length,!!chat.messages.length);
  if(!chat.messages.length&&!files.length&&(task==='search'||/^(https?:\/\/|localhost[:/]|[\w-]+\.[a-z]{2,}(?:[/:]|$))/i.test(text))){chat.draft='';invoke('navigate',{value:text});return;}
  const key=crypto.randomUUID();chat.key=key;chat.busy=true;chat.error='';chat.status='';chat.draft='';chat.files=[];
  chat.messages.push({role:'user',content:text||'Describe the attached files.',fileNames:files.map(file=>file.name)});
  const messages=chat.messages.filter(message=>message.content).slice(-28).map(({role,content})=>({role,content}));
  chat.messages.push({role:'assistant',content:'',pending:true,refs:[]});neoJobs.set(key,chat);
  const payload={key,model:chatModel(),task,messages,files,...(chat.conversation?{conversation:chat.conversation}:{}),...(chat.accountId?{accountId:chat.accountId}:{})};
  renderHome();$('home-query')?.focus();
  const result=await invoke('neo-submit',payload);
  if(result?.ok===false||result===null){chat.busy=false;chat.messages.at(-1).pending=false;neoJobs.delete(key);chat.error=result?.error||'ChatNeo could not complete that request.';if(active()?.kind==='home'&&neoChat()===chat){neoThread(chat);neoComposer(chat);}}
}
function neoFormat(raw){
  return String(raw||'').split(/\x60\x60\x60/g).map((part,index)=>{
    if(index%2)return`<pre>${esc(part.replace(/^\w*\n/,''))}</pre>`;
    return part.split(/(\[[^\]\n]{1,300}\]\(https?:\/\/[^\s)]+\))/g).map((text,i)=>{
      if(i%2){const at=text.indexOf(']('),url=text.slice(at+2,-1);return`<a href="${esc(url)}" data-neo-link="${esc(url)}">${esc(text.slice(1,at))}</a>`;}
      return esc(text).replace(/^#{1,4} (.+)$/gm,'<strong class="heading">$1</strong>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/\x60([^\x60\n]+)\x60/g,'<code>$1</code>').replace(/^[-*] /gm,'• ').replace(/\n/g,'<br>');
    }).join('');
  }).join('');
}
function neoThread(chat){
  const thread=$('neo-thread');if(!thread)return;
  const stick=thread.scrollHeight-thread.scrollTop-thread.clientHeight<90;
  thread.innerHTML=chat.messages.map(message=>`<article class="neo-message ${message.role}">${message.role==='assistant'?'<div class="neo-signature"><img src="../../assets/ChatNeo.png" alt="" width="20" height="20">ChatNeo</div>':''}<div class="message-body">${neoFormat(message.content)}${message.image&&safeImage(message.image)?`<div class="neo-image"><img src="${esc(message.image)}" alt="Generated by ChatNeo"></div>`:''}${message.fileNames?.length?`<div class="message-files">${message.fileNames.map(name=>`<span>${esc(name)}</span>`).join('')}</div>`:''}${message.pending&&!message.content&&!message.image?`<span class="neo-status"><i class="loading"></i>${esc(chat.status||'Thinking…')}</span>`:''}${message.refs?.length?`<div class="neo-references">${message.refs.map(ref=>`<a href="${esc(ref.url)}" data-neo-link="${esc(ref.url)}">${esc(ref.title||host(ref.url))}</a>`).join('')}</div>`:''}</div></article>`).join('')+(chat.error?`<div class="neo-notice">${esc(chat.error)}${/sign in|401|account/i.test(chat.error)?'<button class="text-button" data-neo-open="login">Sign in to ChatNeo</button>':''}</div>`:'');
  if(stick)thread.scrollTop=thread.scrollHeight;
}
async function neoHistory(){
  $('neo-drawer').hidden=false;$('neo-drawer-shade').hidden=false;
  $('neo-history-list').innerHTML='<p class="drawer-note">Loading chats…</p>';
  const result=await invoke('neo-history');if(!$('neo-history-list'))return;
  const rows=Array.isArray(result)?result:result?.items||result?.value||[];
  $('neo-history-list').innerHTML=rows.length?rows.map(row=>`<button class="drawer-chat" data-conversation="${esc(row.id)}" title="${esc(row.title||'New chat')}">${icon('chat',16)}<span>${esc(row.title||'New chat')}</span></button>`).join(''):'<div class="drawer-note">Your conversations will appear here.<button class="text-button" data-neo-open="login">Sign in to ChatNeo</button></div>';
}
async function neoOpenConversation(id){
  const result=await invoke('neo-messages',{id});
  const messages=Array.isArray(result)?result:result?.messages||result?.value;
  if(!Array.isArray(messages))return;
  const chat=neoChat();if(chat.busy)invoke('neo-cancel',{key:chat.key});
  chat.messages=messages.filter(message=>['user','assistant'].includes(message.role)).map(message=>({role:message.role,content:String(message.content||''),image:message.image_url,refs:[]}));
  chat.conversation=id;chat.accountId=state.identity?.id;chat.busy=false;chat.error='';chat.files=[];chat.draft='';renderHome();
}
function neoPacket(command){
  const chat=neoJobs.get(command.key);if(!chat)return;
  const message=chat.messages.at(-1);
  if(command.delta&&message?.role==='assistant')message.content+=String(command.delta);
  if(command.image&&message?.role==='assistant')message.image=command.image;
  if(command.ref&&message?.role==='assistant'){message.refs||=[];if(/^https?:\/\//.test(command.ref.url||''))message.refs.push(command.ref);}
  if(command.status)chat.status=String(command.status);
  if(command.error)chat.error=String(command.error);
  if(command.conversation)chat.conversation=command.conversation;
  if(command.accountId)chat.accountId=command.accountId;
  if(command.finished||command.type==='neo-finished'){chat.busy=false;if(message)message.pending=false;neoJobs.delete(command.key);}
  if(active()?.kind==='home'&&neoChat()===chat){neoThread(chat);neoComposer(chat);}
}
function empty(graphic,title,detail){return `<div class="empty-state">${icon(graphic,38)}<strong>${esc(title)}</strong><p>${esc(detail)}</p></div>`;}
function host(url){try{return new URL(url).hostname.replace(/^www\./,'');}catch{return url;}}
function formatBytes(bytes){if(!bytes)return'0 B';const units=['B','KB','MB','GB'];let i=Math.min(3,Math.floor(Math.log(bytes)/Math.log(1024)));return`${(bytes/1024**i).toFixed(i>0?1:0)} ${units[i]}`;}
function downloadMarkup(record){
  const inProgress=['progressing','paused'].includes(record.state);
  const paused=record.paused||record.state==='paused';
  const complete=['completed','complete'].includes(record.state);
  const progress=record.total>0?Math.min(100,Math.max(0,record.received/record.total*100)):null;
  const progressbar=inProgress?`<progress class="download-progress" max="100" ${progress===null?'':`value="${progress}"`} aria-label="${esc(record.name||'Download')} progress"></progress>`:'';
  const controls=inProgress?`<button class="icon-button" data-download-action="${paused?'resume':'pause'}" data-download-id="${esc(record.id)}" title="${paused?'Resume':'Pause'} download" aria-label="${paused?'Resume':'Pause'} download">${icon(paused?'play':'pause',17)}</button><button class="icon-button" data-download-action="cancel" data-download-id="${esc(record.id)}" title="Cancel download" aria-label="Cancel download">${icon('close',17)}</button>`:`<button class="text-button" data-open-download="${esc(record.id)}" ${complete?'':'disabled'}>Open</button>`;
  return `<div class="list-row">${icon('download',21)}<div class="download-meta"><span class="record-title">${esc(record.name||'Download')}</span><span class="record-detail">${esc(paused?'Paused':record.state||'Starting')}</span><div class="download-size">${formatBytes(record.received)}${record.total?` of ${formatBytes(record.total)}`:''}</div>${progressbar}</div>${controls}<button class="icon-button" data-show-download="${esc(record.id)}" title="Show in folder" aria-label="Show in folder" ${record.path?'':'disabled'}>${icon('folder',17)}</button></div>`;
}
function renderRecords(kind){
  let records=state[kind]||[];
  if(kind==='history'&&historyQuery.trim()){
    const terms=historyQuery.trim().toLocaleLowerCase().split(/\s+/);
    records=records.filter(record=>{const haystack=`${record.title||''} ${record.url||''}`.toLocaleLowerCase();return terms.every(term=>haystack.includes(term));});
    if(!records.length){$('page-body').innerHTML=empty('search','No matching pages','Try another page title or website address.');return;}
  }
  if(!records.length){$('page-body').innerHTML=empty(kind==='bookmarks'?'star':kind==='history'?'history':'download',`No ${kind} yet`,kind==='bookmarks'?'Select the star in the address bar to save a page.':kind==='history'?'Pages you visit in regular windows will appear here.':'Files you download will appear here.');return;}
  $('page-body').innerHTML=`<div class="section">${records.slice(0,500).map(record=>{
    if(kind==='downloads')return downloadMarkup(record);
    return `<div class="list-row">${icon(kind==='bookmarks'?'star':'globe',18)}<button class="record-open" data-url="${esc(record.url)}"><span class="record-title">${esc(record.title||record.url)}</span><span class="record-detail">${esc(host(record.url))}${kind==='history'&&record.visitedAt?` · ${esc(new Date(record.visitedAt).toLocaleString())}`:''}</span></button>${kind==='bookmarks'?`<button class="icon-button" data-delete-bookmark="${esc(record.id)}" title="Remove bookmark" aria-label="Remove bookmark">${icon('trash',16)}</button>`:''}</div>`;
  }).join('')}</div>`;
}
function toggle(key,title,help){return `<label class="setting"><span><strong>${title}</strong><small>${help}</small></span><input class="switch" type="checkbox" role="switch" data-setting="${key}" ${state.settings[key]?'checked':''}></label>`;}
function renderSettings(){
  const update=state.update||{};
  const updateUnavailable=['unavailable','disabled','idle'].includes(update.status)&&!update.availableVersion;
  const updateLabel=update.status==='checking'?'Checking for updates…':update.status==='installing'?'Installing update…':update.status==='downloading'?'Downloading update…':update.status==='downloaded'||update.status==='ready'?'Ready to install':update.availableVersion?`Astra ${update.availableVersion} is available`:['current','up-to-date'].includes(update.status)?'Astra is up to date':'Astra preview';
  let updateButtons='<button class="text-button" data-action="update-check">Check for updates</button>';
  if(update.availableVersion&&!['downloading','downloaded','ready'].includes(update.status))updateButtons='<button class="text-button primary" data-action="update-download">Download and restart</button>';
  if(['ready','downloaded'].includes(update.status))updateButtons='<button class="text-button primary" data-action="update-install">Restart and install</button>';
  if(['checking','downloading','installing'].includes(update.status))updateButtons=`<button class="text-button" disabled>${update.status==='checking'?'Checking…':update.status==='installing'?'Installing…':`${Math.round(update.percent||0)}%`}</button>`;
  $('page-body').innerHTML=`<h2>Profiles</h2><div class="section"><div class="setting"><span><strong>Current profile</strong><small>Bookmarks, history, and site sign-ins stay with this profile.</small></span><select id="profile-select" aria-label="Current profile">${(state.profiles.length?state.profiles:[state.profile]).map(profile=>`<option value="${esc(profile.id)}" ${profile.id===state.profile.id?'selected':''}>${esc(profile.name)}</option>`).join('')}</select></div><form id="add-profile-form" class="setting"><span><strong>Add a profile</strong><small>Create a separate browsing space.</small></span><input id="profile-name" class="profile-name-input" placeholder="Profile name" maxlength="40" aria-label="New profile name" required><button class="text-button" type="submit">Add</button></form></div><h2>Appearance and startup</h2><div class="section"><label class="setting"><span><strong>Theme</strong><small>Choose how Astra looks.</small></span><select data-setting="theme" aria-label="Theme">${['system','light','dark'].map(value=>`<option value="${value}" ${state.settings.theme===value?'selected':''}>${value[0].toUpperCase()+value.slice(1)}</option>`).join('')}</select></label>${toggle('verticalTabs','Vertical tabs','Keep your tabs in a rail on the left.')}${toggle('showBookmarksBar','Bookmarks bar','Show saved pages below the address bar.')}${toggle('restoreSession','Continue where you left off','Restore regular tabs when Astra starts.')}</div><h2>Search</h2><div class="section"><label class="setting"><span><strong>Default search engine</strong><small>Used for searches from the address bar and new tab.</small></span><select data-setting="searchEngine" aria-label="Default search engine">${[['google','Google'],['duckduckgo','DuckDuckGo'],['bing','Bing']].map(([value,label])=>`<option value="${value}" ${state.settings.searchEngine===value?'selected':''}>${label}</option>`).join('')}</select></label></div><h2>Privacy</h2><div class="section">${toggle('blockTrackers','Block common trackers','Reduce requests to known tracking services.')}${toggle('doNotTrack','Send a Do Not Track request','Websites choose whether to honor this request.')}<div class="setting"><span><strong>Browsing data</strong><small>Clear data for this profile. Clearing site data signs you out of websites.</small></span><div class="setting-actions"><button class="text-button" data-clear="cache">Clear cache</button><button class="text-button danger" data-clear="cookies">Clear site data</button></div></div></div><h2>Extensions</h2><div class="section"><div class="setting"><span><strong>Manage extensions</strong><small>${state.extensions.length?`${state.extensions.length} extension${state.extensions.length===1?'':'s'} installed.`:'Load a trusted unpacked Chromium extension from your computer.'}</small></span><button class="text-button" data-action="install-extension">Load extension</button></div>${state.extensions.map(extension=>`<div class="setting"><span><strong>${esc(extension.name||'Extension')}</strong><small>${esc(extension.version||'')}</small></span></div>`).join('')}</div><h2>Updates and about</h2><div class="section"><div class="setting"><div><strong>${esc(updateLabel)}</strong><small>${esc(update.message||(updateUnavailable?'Preview updates are unavailable until a signed release is published.':'Updates include improvements to Astra and its Chromium engine.'))}</small>${update.status==='downloading'?`<progress value="${Math.min(100,Math.max(0,update.percent||0))}" max="100" aria-label="Update download progress"></progress>`:''}</div>${updateButtons}</div><div class="setting"><span><strong>Astra ${esc(state.version||'preview')}</strong><small>A browser by Amigo Intelligence.</small></span><button class="text-button" data-external="https://github.com/amigointelligence/Astra/releases">GitHub releases</button></div></div><p class="page-footer">Google website sign-in depends on Google’s browser policies. Chrome Sync is not provided by this preview.</p>`;
  const appearance=$('page-body').querySelector('[data-setting="restoreSession"]').closest('.section');
  appearance.insertAdjacentHTML('beforeend','<div class="setting"><span><strong>Default browser</strong><small>Choose Astra for web links in Windows Settings.</small></span><button class="text-button" data-action="default-browser">Make default</button></div>');
  const extensionHelp=$('page-body').querySelector('[data-action="install-extension"]').closest('.setting').querySelector('small');
  extensionHelp.append(document.createElement('br'),document.createTextNode('Only some Chromium extension APIs are supported. Chrome Web Store installation is not available in this preview.'));
  $('profile-select').onchange=event=>{const profile=state.profiles.find(p=>String(p.id)===event.target.value);if(profile)invoke('set-profile',{id:profile.id});};
  $('add-profile-form').onsubmit=event=>{event.preventDefault();const name=$('profile-name').value.trim();if(name){$('profile-name').value='';invoke('add-profile',{name});}};
}
function googleIcon(size=18){return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">${Array.from({length:9},(_,i)=>`<circle cx="${4+i%3*6}" cy="${4+Math.floor(i/3)*6}" r="1.65"/>`).join('')}</svg>`;}
function find(show=true){findVisible=show;$('findbar').hidden=!show;queueLayout();if(show){$('find-input').focus();$('find-input').select();}else{$('find-result').textContent='';invoke('stop-find');}}
function focusAddress(){requestAnimationFrame(()=>{$('url').focus();$('url').select();});}
function recordId(records,value){return records.find(record=>String(record.id)===value)?.id;}

[['vertical-toggle','panel'],['new-tab','plus'],['back','back'],['forward','forward'],['reload','reload'],['site-icon','sliders'],['bookmark','star'],['split','split'],['main-menu','more'],['minimize','minimize'],['maximize','maximize'],['close-window','close'],['find-previous','up'],['find-next','down'],['find-close','close']].forEach(([id,name])=>setIcon(id,name,['minimize','maximize','close-window'].includes(id)?12:18));
$('google').innerHTML=googleIcon();$('rail-new-tab').innerHTML=icon('plus',16)+'New tab';
bindTabs($('tabs'));bindTabs($('vertical-tabs'));
$('address').onsubmit=event=>{event.preventDefault();const value=$('url').value.trim();if(value){$('url').blur();invoke('navigate',{value});}};
$('url').onkeydown=event=>{if(event.key==='Escape'){$('url').blur();$('url').value=active()?.kind==='web'?active().url:'';}};
$('vertical-toggle').onclick=()=>invoke('settings',{changes:{verticalTabs:!state.settings.verticalTabs}});
$('new-tab').onclick=$('rail-new-tab').onclick=()=>invoke('new-tab');
$('back').onclick=()=>invoke('back');$('forward').onclick=()=>invoke('forward');$('reload').onclick=()=>invoke('reload');
$('bookmark').onclick=()=>invoke('bookmark');$('ask').onclick=()=>invoke('toggle-sidebar');$('split').onclick=()=>invoke('split');
$('google').onclick=()=>invoke('menu',{kind:'google'});$('main-menu').onclick=()=>invoke('menu',{kind:'main'});
$('update-action').onclick=()=>invoke(['ready','downloaded'].includes(state.update.status)?'update-install':'update-download',{install:true});
$('profile').onclick=(e)=>{e.stopPropagation();toggleProfileMenu();};
['minimize','maximize','close-window'].forEach(id=>$(id).onclick=()=>invoke('window',{action:id==='close-window'?'close':id}));
$('findbar').onsubmit=event=>{event.preventDefault();invoke('find',{text:$('find-input').value,forward:true,next:true});};
$('find-input').oninput=()=>{if(!$('find-input').value)$('find-result').textContent='';invoke('find',{text:$('find-input').value,forward:true});};
$('find-input').onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();find(false);}else if(event.key==='Enter'&&event.shiftKey){event.preventDefault();invoke('find',{text:$('find-input').value,forward:false,next:true});}};
$('find-previous').onclick=()=>invoke('find',{text:$('find-input').value,forward:false,next:true});$('find-close').onclick=()=>find(false);
$('bookmarks-bar').onclick=event=>{const item=event.target.closest('[data-bookmark-url]');if(item)invoke('navigate',{value:item.dataset.bookmarkUrl,newTab:event.ctrlKey||event.metaKey});};
$('content').onclick=event=>{
  const link=event.target.closest('[data-neo-link]');if(link){event.preventDefault();invoke('navigate',{value:link.dataset.neoLink,newTab:true});return;}
  const target=event.target.closest('button');if(!target)return;
  if(target.hasAttribute('data-remove-file')){const chat=neoChat();chat.files.splice(Number(target.dataset.removeFile),1);neoComposer(chat);}
  else if(target.dataset.conversation)neoOpenConversation(target.dataset.conversation);
  else if(target.dataset.neoOpen==='login')invoke('neo-login');
  else if(target.dataset.neoOpen)invoke('navigate',{value:'https://chatneoai.vercel.app/chat',newTab:true});
  else if(target.dataset.url)invoke('navigate',{value:target.dataset.url,newTab:event.ctrlKey||event.metaKey});
  else if(target.dataset.page)invoke('show-page',{kind:target.dataset.page});
  else if(target.dataset.external)invoke('open-external',{url:target.dataset.external});
  else if(target.dataset.clear)invoke('clear-data',{scope:target.dataset.clear});
  else if(target.dataset.deleteBookmark)invoke('delete-bookmark',{id:recordId(state.bookmarks,target.dataset.deleteBookmark)});
  else if(target.dataset.openDownload)invoke('open-download',{id:recordId(state.downloads,target.dataset.openDownload)});
  else if(target.dataset.showDownload)invoke('show-download',{id:recordId(state.downloads,target.dataset.showDownload)});
  else if(target.dataset.downloadAction)invoke('download-control',{id:recordId(state.downloads,target.dataset.downloadId),action:target.dataset.downloadAction});
  else if(target.dataset.action==='google-menu')invoke('menu',{kind:'google'});
  else if(target.dataset.action)invoke(target.dataset.action,target.dataset.action==='update-download'?{install:true}:{});
};
$('content').onchange=event=>{const key=event.target.dataset.setting;if(key)invoke('settings',{changes:{[key]:event.target.type==='checkbox'?event.target.checked:event.target.value}});};
$('content').oninput=event=>{if(event.target.id==='history-filter'){historyQuery=event.target.value;renderRecords('history');}};
document.addEventListener('click',event=>{
  const menu=$('profile-menu');
  if(menu && !menu.hidden && !event.target.closest('#profile-menu') && !event.target.closest('#profile')) closeProfileMenu();
  const accent=event.target.closest('#accent-swatches [data-accent]');
  if(accent){ invoke('settings',{changes:{accentColor:accent.dataset.accent}}); closeProfileMenu(); return; }
  if(event.target.closest('#profile-photo-change')){ const i=$('profile-photo-input'); if(i) i.click(); return; }
  if(event.target.closest('#profile-photo-remove')){ invoke('set-profile-photo',{data:''}); closeProfileMenu(); return; }
  if(event.target.closest('#profile-signin')){ closeProfileMenu(); invoke('neo-login'); return; }
  if(event.target.closest('#profile-open-settings')){ closeProfileMenu(); invoke('show-page',{kind:'settings'}); return; }
  if(event.target.closest('#welcome-signin')){ invoke('dismiss-welcome'); invoke('neo-login'); return; }
  if(event.target.closest('#welcome-later')){ invoke('dismiss-welcome'); return; }
});
const photoInput=document.getElementById('profile-photo-input');
if(photoInput) photoInput.addEventListener('change',e=>{ const f=e.target.files&&e.target.files[0]; e.target.value=''; handleProfilePhotoFile(f); });
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&$('neo-model-menu'))$('neo-model-menu').hidden=true;
  if(event.key==='Escape'&&$('neo-drawer')){$('neo-drawer').hidden=true;$('neo-drawer-shade').hidden=true;}
  if(event.key==='Escape'){ closeProfileMenu(); }
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='l'){event.preventDefault();focusAddress();}
  else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f'){event.preventDefault();find();}
  else if(event.key==='Escape'&&findVisible)find(false);
});
document.addEventListener('error',event=>{if(event.target instanceof HTMLImageElement&&event.target.closest('.favicon'))event.target.replaceWith(document.createTextNode(''));},true);
window.addEventListener('resize',queueLayout);
window.astra?.onCommand?.(command=>{const type=typeof command==='string'?command:command?.type;if(type==='neo-packet'||type==='neo-finished')neoPacket(command);else if(type==='focus-address')focusAddress();else if(['find','find-in-page','show-find'].includes(type))find();else if(type==='find-result')$('find-result').textContent=$('find-input').value?((command.activeMatchOrdinal||0)+' / '+(command.matches||0)):'';else if(type==='toast')toast(command.message);else if(type==='escape'){if(findVisible)find(false);closeProfileMenu();}});
window.astra?.onState?.(render);
invoke('ready');
queueLayout();

