'use strict';
const $ = id => document.getElementById(id);
const root = () => document.getElementById('overlay-root');
const paths = {
  close:'m6 6 12 12M18 6 6 18',trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',book:'M12 6.3C9.8 4.9 7.1 4.4 3.4 4.9v13.1c3.7-.5 6.4 0 8.6 1.4 2.2-1.4 4.9-1.9 8.6-1.4V4.9C16.9 4.4 14.2 4.9 12 6.3Zm0 0v12.9'
};
function icon(name,size=18){return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.book}"/></svg>`;}
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function host(url){try{return new URL(url).hostname.replace(/^www\./,'');}catch{return url;}}
async function invoke(action,payload={}){try{const r=await window.astra.invoke(action,payload);if(r?.error)throw Error(String(r.error));return r;}catch(e){console.error('Astra overlay action failed:',action,e.message);return null;}}
let data={show:false,kind:'',state:null};
const ACCENTS=[{id:'default',label:'Default',color:''},{id:'slate',label:'Slate',color:'#6b7280'},{id:'blue',label:'Blue',color:'#4a90e2'},{id:'violet',label:'Violet',color:'#8b5cf6'},{id:'pink',label:'Pink',color:'#ec4899'},{id:'orange',label:'Orange',color:'#f59e0b'},{id:'green',label:'Green',color:'#22a06a'},{id:'teal',label:'Teal',color:'#14b8a6'}];
function applyAccent(id){const found=ACCENTS.find(a=>a.id===id)||ACCENTS[0];const r=document.documentElement;if(!found.color){r.style.removeProperty('--strip');r.style.removeProperty('--accent');r.dataset.accent='default';return;}r.style.setProperty('--accent',found.color);r.style.setProperty('--strip',"color-mix(in srgb, "+found.color+" 18%, var(--bg))");r.dataset.accent=found.id;}
function closeOverlay(){invoke('overlay',{show:false,kind:''});}
function renderBookmarks(state){
  const tab=state.tabs?.find(t=>t.id===state.activeId);
  const saved=tab&&state.bookmarks?.some(item=>item.url===tab.url);
  const save=tab?.kind==='web'&&!state.private ? '<button type="button" class="bookmarks-save" id="overlay-bookmark-page">'+(saved?'Remove current bookmark':'Bookmark this page')+'</button>' : '';
  const groups=new Map();
  for(const b of (state.bookmarks||[])){const key=host(b.url);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(b);}
  const sections=[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([domain,items])=>`<section class="bookmark-group"><h3>${esc(domain)}</h3>${items.map(b=>`<div class="bookmark-overlay-row"><span class="bookmark-glyph">${icon('book',17)}</span><button data-bookmark-url="${esc(b.url)}" title="${esc(b.url)}"><strong>${esc(b.title||b.url)}</strong><small>${esc(b.url)}</small></button><button class="icon-button" data-delete-bookmark="${esc(b.id)}" title="Remove bookmark" aria-label="Remove bookmark">${icon('trash',16)}</button></div>`).join('')}</section>`).join('');
  return `<div class="bookmarks-overlay-panel"><div class="bookmarks-overlay-head"><div class="bookmarks-overlay-title"><span class="bookmarks-title-icon" aria-hidden="true">${icon('book',20)}</span><strong>All bookmarks</strong></div><button id="overlay-close" class="icon-button" title="Close bookmarks" aria-label="Close bookmarks">${icon('close',18)}</button></div>${save}<div class="bookmarks-overlay-list">${sections||`<div class="bookmarks-overlay-empty">${icon('book',30)}<p>No bookmarks yet. Open a page and choose Bookmark this page to save it.</p></div>`}</div></div>`;
}
function renderMenu(state){
  const disabled=!state.closedTabs;
  return `<div class="astra-menu" aria-label="Astra menu"><div class="astra-menu-list"><button type="button" data-astra-menu="new-tab"><span class="astra-menu-icon icon-new-tab" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span><span class="menu-label">New Tab</span></button><button type="button" data-astra-menu="ghost"><span class="astra-menu-icon icon-ghost-tab" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M7 7.2a5 5 0 0 1 10 0v7.2c0 .7-.8 1.1-1.4.7l-1.1-.8-1.5 1.1c-.6.4-1.4.4-2 0L9.5 14.3l-1.1.8c-.6.4-1.4 0-1.4-.7V7.2Z" fill="currentColor"/><circle cx="9.8" cy="9.7" r="1" fill="currentColor"/><circle cx="14.2" cy="9.7" r="1" fill="currentColor"/></svg></span><span class="menu-label">Ghost Tab</span></button>
    <button type="button" data-astra-menu="home"><span class="astra-menu-icon icon-home" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M4 10.5 12 4l8 6.5V20h-5v-4.5h-6V20H4v-9.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></span><span class="menu-label">Home</span></button>
    <button type="button" data-astra-menu="reopen" ${disabled?'disabled':''}><span class="astra-menu-icon icon-reopen" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M7 7H4V4m0 3 3-3m-3 3a8 8 0 1 0 2-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="menu-label">Reopen Tab</span></button>
    <button type="button" data-astra-menu="history"><span class="astra-menu-icon icon-history" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v4l2.7 1.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="menu-label">History</span></button>
    <button type="button" data-astra-menu="downloads"><span class="astra-menu-icon icon-download" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 18h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="menu-label">Downloads</span></button>
    <button type="button" data-astra-menu="bookmarks"><span class="astra-menu-icon icon-bookmarks" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M7 5.5h7.5A2.5 2.5 0 0 1 17 8v10.5l-2.2-1.5L12.5 19 10.2 17 8 18.5V8A2.5 2.5 0 0 0 5.5 5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="menu-label">Bookmarks</span></button>
    <button type="button" data-astra-menu="passwords"><span class="astra-menu-icon icon-passwords" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="4"/><path d="m11 12 8 8m-3-3 2-2m0 4 2-2"/></svg></span><span class="menu-label">Passwords</span></button>
    <button type="button" data-astra-menu="settings"><span class="astra-menu-icon icon-settings" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm7 3.8-.1-1 1.7-1.4-1.7-2.9-2.1.7a7.7 7.7 0 0 0-1.7-1l-.3-2.2h-3.4l-.3 2.2c-.6.2-1.2.6-1.7 1l-2.1-.7-1.7 2.9L4.9 11l-.1 1 .1 1-1.7 1.4 1.7 2.9 2.1-.7c.5.4 1.1.8 1.7 1l.3 2.2h3.4l.3-2.2c.6-.2 1.2-.6 1.7-1l2.1.7 1.7-2.9L18.9 13l.1-1Z" stroke="currentColor" stroke-width="1.4"/></svg></span><span class="menu-label">Settings</span></button>
  </div></div>`;
}
function renderProfile(state){
  const photo=(state.identity?.avatar||state.settings?.profilePhoto||'').trim();
  const initial=(state.identity?.firstName || state.profile?.name || 'Personal').slice(0,1).toUpperCase();
  const name=state.profile?.name || state.identity?.name || 'Personal';
  const acct = state.identity ? (state.identity.email || state.identity.name || 'ChatNeo account') : 'Not signed in to ChatNeo';
  const current=state.settings?.accentColor||'default';
  const people=(state.profiles||[]).filter(p=>p.id!==state.profile?.id);
  const rows=people.map(p=>'<button class="menu-row profile-choice" type="button" data-switch-profile="'+esc(p.id)+'">'+(p.avatar?'<img class="profile-choice-avatar" alt="" src="'+esc(p.avatar)+'">':'<span class="profile-choice-avatar">'+esc(String(p.name||'A').slice(0,1).toUpperCase())+'</span>')+'<span>'+esc(p.name)+'</span></button>').join('');
  return `<div class="profile-menu" aria-label="Profile menu"><div class="profile-menu-head"><div class="profile-menu-avatar${photo?' has-photo':''}" style="${photo?`background-image:url('${esc(photo)}')`:''}">${photo?'':esc(initial)}</div><div class="profile-menu-meta"><strong>${esc(name)}</strong><small>${esc(acct)}</small></div></div>
  <div class="profile-menu-actions"><button id="profile-photo-change" class="menu-row" type="button">Change profile photo</button><button id="profile-photo-remove" class="menu-row subtle" type="button" ${state.settings?.profilePhoto?'':'hidden'}>Remove photo</button><input id="profile-photo-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>
  <div class="profile-menu-section"><div class="profile-menu-label">Tab bar color</div><div id="accent-swatches" class="accent-swatches">${ACCENTS.map(a=>`<button type="button" class="accent-swatch ${a.id===current?'selected':''}" data-accent="${a.id}" title="${a.label}" aria-label="${a.label}" aria-pressed="${a.id===current}" style="--swatch:${a.color||'var(--soft)'}">${a.id===current?'<span class="swatch-dot"></span>':''}</button>`).join('')}</div></div>
  <div class="profile-menu-actions"><button id="profile-signin" class="menu-row" type="button">${state.identity?'Open ChatNeo account':'Sign in with Astra'}</button>${state.private?'':'<section class="profile-other-profiles" aria-label="Other profiles"><div class="profile-menu-label">Other profiles</div>'+(rows?'<div class="profile-switch-list">'+rows+'</div>':'')+'<button id="profile-add-account" class="menu-row profile-add-button" type="button">+ Add Account</button></section>'}<button id="profile-open-settings" class="menu-row subtle" type="button">Settings and profiles</button></div></div>`;
}
function renderAddress(rows,selected){
  return '<div class="address-results" role="listbox" aria-label="Browsing history suggestions">'+rows.map((row,i)=>'<button type="button" tabindex="-1" role="option" data-address-index="'+i+'" aria-selected="'+(i===selected)+'" title="'+esc(row.url)+'"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3.5 11a8.5 8.5 0 1 1 2.3 7M3.5 5.5V11H9m3-4v5l3 2"/></svg><span><strong>'+esc(row.title)+'</strong><small>'+esc(row.url)+'</small></span></button>').join('')+'</div>';
}
function renderSiteInfo(site,opened){
  if(!site)return '';
  const glyph=path=>'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  const lock=glyph('M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2m6 4v3');
  const warning=glyph('M10.3 4.6a2 2 0 0 1 3.4 0l8.1 13.9A1.7 1.7 0 0 1 20.3 21H3.7a1.7 1.7 0 0 1-1.5-2.5zM12 9v4m0 4h.01');
  const globe=glyph('M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20m-10-10a16 16 0 0 1 0 20 16 16 0 0 1 0-20');
  const check=glyph('m5 12 5 5 9-10');
  const cert=site.status.certificate;
  const row=(label,allowed)=>'<button type="button" data-site-visibility="'+allowed+'" role="menuitemradio" aria-checked="'+(site.allowed===allowed)+'" '+(allowed&&!site.available?'disabled':'')+'><span>'+label+'</span>'+(site.allowed===allowed?'<span class="site-check">'+check+'</span>':'')+'</button>';
  return '<div class="site-info-wrap"> <section class="site-info-card" role="dialog" aria-label="Site information"><div class="site-connection" data-tone="'+esc(site.status.tone)+'">'+(site.status.tone==='secure'?lock:site.status.tone==='insecure'?warning:globe)+'<span><strong>'+esc(site.status.label)+'</strong><small>'+esc(site.origin||site.title)+'</small></span>'+(site.status.tone==='secure'?check:'')+'</div><div class="site-visibility-row"><button type="button" id="site-visibility-toggle" aria-haspopup="menu" aria-expanded="'+opened+'"><img src="../../assets/ChatNeo.png" width="18" height="18" alt=""><span>ChatNeo page visibility</span>'+glyph('m9 6 6 6-6 6')+'</button></div><div class="site-detail">'+(cert?glyph('M6 4h12v13H6zm3 4h6m-6 3h4m-4 6v4l3-2 3 2v-4')+'<span><strong>Certificate is valid</strong><small>'+esc([cert.protocol,cert.issuer].filter(Boolean).join(' · '))+'</small></span>':globe+'<span><strong>This tab</strong><small>'+esc(site.title)+'</small></span>')+'</div></section>'+(opened?'<section class="site-visibility-menu" aria-label="ChatNeo page visibility"><div role="menu" aria-label="Choose page visibility">'+row('Allowed',true)+row('Not Allowed',false)+'</div><p>'+esc(site.reason||'Allowed by default. Choose Not Allowed to block this website in this tab. ChatNeo only reads an attached tab when you send a message.')+'</p></section>':'')+'</div>';
}
let lastMarkup='';
function render(){
  const state=data.state||{};
  document.documentElement.dataset.theme=state.settings?.theme||'system';
  applyAccent(state.settings?.accentColor||'default');
  document.body.classList.toggle('private',!!state.private);
  document.body.classList.toggle('ghost',!!state.ghost);
  const markup=!data.show?'':data.kind==='bookmarks'?renderBookmarks(state):data.kind==='menu'?renderMenu(state):data.kind==='profile'?renderProfile(state):data.kind==='address'?renderAddress(data.rows||[],data.selected):data.kind==='site-info'?renderSiteInfo(data.site,!!data.flyout):'';
  if(markup!==lastMarkup){
    const hadSite=!!root().querySelector('.site-info-card'),hadFlyout=!!root().querySelector('.site-visibility-menu');
    const focused=document.activeElement?.dataset.siteVisibility;
    lastMarkup=markup;root().innerHTML=markup;
    root().querySelector('[data-address-index][aria-selected=true]')?.scrollIntoView({block:'nearest'});
    if(data.show&&data.kind==='site-info'){
      if(data.flyout&&(!hadFlyout||focused!==undefined))root().querySelector('[data-site-visibility][aria-checked=true]:not([disabled])')?.focus();
      else if(!hadSite||hadFlyout&&!data.flyout)$('site-visibility-toggle')?.focus();
    }
  }
}
async function handlePhoto(file){
  if(!file||!/^image\/(png|jpeg|webp|gif)$/.test(file.type))return;
  const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject();reader.onload=()=>{const img=new Image();img.onerror=()=>reject();img.onload=()=>{const size=128,canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;const ctx=canvas.getContext('2d');const scale=Math.max(size/img.width,size/img.height);const w=img.width*scale,h=img.height*scale;ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);resolve(canvas.toDataURL('image/jpeg',0.88));};img.src=String(reader.result||'');};reader.readAsDataURL(file);});
  await invoke('set-profile-photo',{data:dataUrl}); closeOverlay();
}
document.addEventListener('click',async event=>{
  const state=data.state||{};
  if(event.target.closest('#site-visibility-toggle'))return invoke('site-flyout');
  const choice=event.target.closest('[data-site-visibility]');
  if(choice&&!choice.disabled&&data.site)return invoke('site-visibility',{id:data.site.id,origin:data.site.origin,allowed:choice.dataset.siteVisibility==='true'});
  if(event.target.matches('.site-info-wrap'))return closeOverlay();
  const address=event.target.closest('[data-address-index]');
  if(address)return invoke('address-pick',{index:Number(address.dataset.addressIndex),newTab:event.ctrlKey||event.metaKey});
  if(event.target.closest('#overlay-close')||event.target===root())return closeOverlay();
  if(event.target.closest('#overlay-bookmark-page')){await invoke('bookmark');return;}
  const bm=event.target.closest('[data-bookmark-url]'); if(bm){ await invoke('navigate',{value:bm.dataset.bookmarkUrl,newTab:event.ctrlKey||event.metaKey}); closeOverlay(); return; }
  const del=event.target.closest('[data-delete-bookmark]'); if(del){ await invoke('delete-bookmark',{id:del.dataset.deleteBookmark}); return; }
  const menu=event.target.closest('[data-astra-menu]'); if(menu&&!menu.disabled){
    const action=menu.dataset.astraMenu; closeOverlay();
    if(action==='new-tab')return invoke('new-tab');
    if(action==='ghost')return invoke('toggle-private');
    if(action==='home')return invoke('show-page',{kind:'home'});
    if(action==='reopen')return invoke('reopen-tab');
    if(action==='history'||action==='downloads'||action==='passwords'||action==='settings')return invoke('show-page',{kind:action});
    if(action==='bookmarks')return invoke('show-page',{kind:'bookmarks'});
  }
  const accent=event.target.closest('#accent-swatches [data-accent]'); if(accent){ await invoke('settings',{changes:{accentColor:accent.dataset.accent}}); closeOverlay(); return; }
  if(event.target.closest('#profile-photo-change')){ const i=$('profile-photo-input'); if(i) i.click(); return; }
  if(event.target.closest('#profile-photo-remove')){ await invoke('set-profile-photo',{data:''}); closeOverlay(); return; }
  if(event.target.closest('#profile-signin')){ if(state.identity) return invoke('navigate',{value:'https://chatneoai.vercel.app/chat',newTab:true}); return invoke('ui-auth',{mode:'login'}); }
  if(event.target.closest('#profile-add-account'))return invoke('ui-auth',{mode:'login',add:true});
  const profile=event.target.closest('[data-switch-profile]');if(profile){closeOverlay();return invoke('set-profile',{id:profile.dataset.switchProfile});}
  if(event.target.closest('#profile-open-settings')){ closeOverlay(); invoke('show-page',{kind:'settings'}); return; }
});
document.addEventListener('change',event=>{ if(event.target.id==='profile-photo-input'){ const f=event.target.files&&event.target.files[0]; event.target.value=''; handlePhoto(f).catch(()=>{}); } });
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){closeOverlay();return;}
  if(data.kind!=='site-info')return;
  if(event.key==='ArrowRight'&&document.activeElement?.id==='site-visibility-toggle'&&!data.flyout){event.preventDefault();invoke('site-flyout');}
  const choices=[...root().querySelectorAll('[data-site-visibility]:not([disabled])')], index=choices.indexOf(document.activeElement);
  if(index<0)return;
  if(event.key==='ArrowLeft'){event.preventDefault();invoke('site-flyout');}
  if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();choices[(index+choices.length+(event.key==='ArrowDown'?1:-1))%choices.length]?.focus();}
});
window.astra?.onOverlay?.(next=>{ data=next||data; render(); });
invoke('ready');
