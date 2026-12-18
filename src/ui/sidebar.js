'use strict';
const $=id=>document.getElementById(id);
const paths={history:'M3.5 11a8.5 8.5 0 1 1 2.3 7M3.5 5.5V11H9m3-4v5l3 2',plus:'M12 5v14M5 12h14',close:'m6 6 12 12M18 6 6 18',up:'M12 20V4m-7 7 7-7 7 7',stop:'M7 7h10v10H7Z',down:'m6 9 6 6 6-6',panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',screen:'M3 4h18v13H3ZM8 21h8m-4-4v4',globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z',chat:'M4 8a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5H9l-5 2V8ZM8 9h8m-8 4h5',file:'M8 3h6l5 5v11q0 2-2 2H8q-2 0-2-2V5q0-2 2-2ZM14 3v6h5',search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM16 16l5 5'};
const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.globe}"/></svg>`;
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeURL=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return'';}};
const safeImage=value=>/^https:\/\//i.test(value||'')||/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(value||'');
let state={private:false,tabs:[],activeId:null,identity:null,neoModel:'io',contextAttached:false,contextMode:'tab',contextTitle:'',contextReason:''};
let chat={messages:[],files:[],busy:false,key:null,error:'',status:''},historyRows=[],toastTimer;
const exoAllowed=()=>!state.private&&!!state.identity?.plus;
const chatModel=()=>exoAllowed()&&state.neoModel==='exo'?'exo':'io';
const jobs=new Map();
async function invoke(action,payload={}){try{const result=await window.astra.invoke(action,payload);if(result?.error)toast(result.error);return result;}catch(error){toast(error.message||'That action could not be completed.');return null;}}
function toast(message){clearTimeout(toastTimer);$('toast').textContent=String(message);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
function contextNotice(){
  if(state.private)return'Ghost window. Page sharing and chat history are off.';
  if(!state.contextAttached)return state.contextReason||'Ask a question, or attach a browser tab to discuss it.';
  if(state.contextMode==='screen')return'When you send, ChatNeo receives an image of the entire selected screen, including other apps. Nothing is captured in the background.';
  return'When you send, ChatNeo receives an image of the attached tab and its readable text. Sign-in pages stay private.';
}
let lastAccountId=null;
function render(next){
  if(!next)return;
  const account=lastAccountId;state={...state,...next};
  if(!state.private)lastAccountId=state.identity?.id||null;
  if(!state.private&&account!==lastAccountId){newChat();historyRows=[];$('history-drawer').hidden=true;}
  document.documentElement.dataset.theme=state.settings?.theme||state.theme||'system';
  const tabs=state.tabs.filter(tab=>tab.kind==='web');
  const chooseTab=state.contextMode==='screen'||!tabs.some(tab=>tab.id===state.activeId);
  $('context-tab').innerHTML=tabs.length?(chooseTab?'<option value="" disabled selected>Choose a browser tab</option>':'')+tabs.map(tab=>`<option value="${esc(tab.id)}" ${!chooseTab&&tab.id===state.activeId?'selected':''} ${tab.protected?'disabled':''}>${esc(tab.title||tab.url||'Untitled tab')}</option>`).join(''):'<option value="">No browser tab open</option>';
  $('context-tab').disabled=state.private||!tabs.length;
  $('share-screen').innerHTML=icon('screen',13)+(state.contextMode==='screen'&&state.contextAttached?'Change screen':'Share screen');
  $('share-screen').disabled=state.private||state.screenAllowed===false;
  $('share-screen').classList.toggle('active',state.contextMode==='screen'&&state.contextAttached);
  const tab=state.tabs.find(tab=>tab.id===state.activeId);
  const title=state.contextTitle||tab?.title||'Browser tab';
  const attachedTab=state.tabs.find(tab=>tab.id===state.activeId);
  const tabFavicon=safeImage(attachedTab?.favicon)?attachedTab.favicon:'';
  const contextIcon=state.contextAttached&&state.contextMode!=='screen'&&tabFavicon?`<img class="context-favicon" src="${esc(tabFavicon)}" alt="" referrerpolicy="no-referrer">`:icon(state.contextMode==='screen'?'screen':'globe',14);
  $('context-pill').innerHTML=contextIcon+`<span>${esc(state.contextAttached?title:`Attach ${title}`)}</span>`+icon(state.contextAttached?'close':'plus',13);
  $('context-pill').classList.toggle('detached',!state.contextAttached);
  $('context-pill').disabled=state.private||(!state.contextAttached&&!!state.contextReason);
  $('context-pill').title=state.contextAttached?`Detach ${title}. Captured only when you send.`:state.contextReason||`Share ${title} when you send`;
  $('context-pill').setAttribute('aria-label',state.contextAttached?`Remove attached ${state.contextMode==='screen'?'screen':'tab'}: ${title}`:`Attach ${title}`);
  $('context-pill').setAttribute('aria-pressed',String(!!state.contextAttached));
  const exoOption=$('model').querySelector('option[value="exo"]');
  if(exoOption){exoOption.hidden=!exoAllowed();exoOption.disabled=!exoAllowed();}
  if(!exoAllowed()&&state.neoModel==='exo')state.neoModel='io';
  $('model').value=chatModel();
  $('model').title=exoAllowed()?'Choose ChatNeo model':'4.2 Io · ChatNeo Plus unlocks Exo';
  $('privacy-note').textContent=contextNotice();
  if(!chat.messages.length)renderThread();
  $('history').disabled=state.private;
  connectorPicker.available();
}
function compose(){
  connectorPicker.available();
  $('prompt').style.height='auto';$('prompt').style.height=`${Math.min(138,$('prompt').scrollHeight)}px`;
  const has=!!$('prompt').value.trim()||chat.files.length;
  $('send').innerHTML=icon(chat.busy?'stop':'up',chat.busy?17:19);$('send').disabled=!chat.busy&&!has;
  $('send').classList.toggle('has',!!has);$('send').title=chat.busy?'Stop generating':'Send';$('send').setAttribute('aria-label',$('send').title);
  $('extras').innerHTML=chat.files.map((file,index)=>`<button class="tag" type="button" data-remove-file="${index}" title="Remove ${esc(file.name)}">${icon('file',13)}${esc(file.name.slice(0,25))}${icon('close',12)}</button>`).join('');$('extras').hidden=!chat.files.length;
}
function format(raw){return String(raw||'').split(/\x60\x60\x60/g).map((part,index)=>{
  if(index%2)return`<pre>${esc(part.replace(/^\w*\n/,''))}</pre>`;
  return part.split(/(\[[^\]\n]{1,300}\]\(https?:\/\/[^\s)]+\))/g).map((text,i)=>{if(i%2){const at=text.indexOf(']('),url=safeURL(text.slice(at+2,-1));return url?`<a href="${esc(url)}" data-link="${esc(url)}">${esc(text.slice(1,at))}</a>`:esc(text);}return esc(text).replace(/^#{1,4} (.+)$/gm,'<strong class="heading">$1</strong>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/\x60([^\x60\n]+)\x60/g,'<code>$1</code>').replace(/^[-*] /gm,'• ').replace(/\n/g,'<br>');}).join('');
}).join('');}
function renderThread(){
  const thread=$('thread'),stick=thread.scrollHeight-thread.scrollTop-thread.clientHeight<90;
  if(!chat.messages.length){thread.innerHTML=`<div class="intro"><h2>How can I help?</h2><p>${esc(contextNotice())}</p>${state.contextAttached?['Summarize this page','Explain the key ideas','What should I explore next?'].map(text=>`<button class="prompt" data-prompt="${text}">${text}${icon('up',15)}</button>`).join(''):''}</div>`;return;}
  thread.innerHTML=chat.messages.map(message=>`<article class="message ${message.role}">${message.role==='assistant'?'<div class="signature"><img src="../../assets/ChatNeo.png" alt="" width="20" height="20">ChatNeo</div>':''}<div class="message-body">${format(message.content)}${window.neoConnectors.render(message)}${message.image&&safeImage(message.image)?`<div class="photo"><img src="${esc(message.image)}" alt="Generated by ChatNeo"></div>`:''}${message.fileNames?.length?`<div class="message-files">${message.fileNames.map(name=>`<span>${esc(name)}</span>`).join('')}</div>`:''}${message.pending&&!message.content&&!message.image?`<span class="status"><i class="spinner"></i>${esc(chat.status||'Thinking…')}</span>`:''}${message.refs?.length?`<div class="references">${message.refs.map(ref=>`<a href="${esc(ref.url)}" data-link="${esc(ref.url)}">${esc(ref.title||ref.url)}</a>`).join('')}</div>`:''}</div></article>`).join('')+(chat.error?`<div class="notice">${esc(chat.error)}${/sign in|401|account/i.test(chat.error)?'<button data-login="true">Sign in to ChatNeo</button>':''}</div>`:'');
  if(stick)thread.scrollTop=thread.scrollHeight;
}
async function addFiles(files){
  const target=chat;
  for(const file of files){
    if(target.files.length>=4){toast('Attach up to four files at once.');break;}
    if(file.size>15*1024*1024){toast('Choose a file under 15 MB.');continue;}
    if(target.files.reduce((total,item)=>total+item.size,0)+file.size>20*1024*1024){toast('Attachments must total at most 20 MB.');continue;}
    if(!file.type.startsWith('image/')&&!file.type.startsWith('text/')&&!/\.(md|json|csv|js|py|txt)$/i.test(file.name)){toast('Open full ChatNeo for this file type.');continue;}
    try{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Could not open that file.'));reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(file);});const text=file.type.startsWith('text/')||/\.(md|json|csv|js|py|txt)$/i.test(file.name)?(await file.text()).slice(0,30000):'';target.files.push({name:file.name,type:file.type||'application/octet-stream',data,text,size:file.size});}catch(error){toast(error.message);}
  }
  if(chat===target){compose();$('prompt').focus();}
}
function intent(text,hasFiles){if(/^(?:please )?(?:draw|illustrate|paint)\b|^(?:please )?(?:create|make|generate|design)\b.{0,38}\b(image|photo|illustration|logo|picture|wallpaper|poster|artwork|portrait)\b/i.test(text))return'image';if(hasFiles)return'chat';return /\b(search (?:for|the web|online)|look up|latest|news|weather|today|current price|this week|near me)\b/i.test(text)?'search':'chat';}
async function submit(){
  if(chat.busy){invoke('neo-cancel',{key:chat.key});return;}
  const text=$('prompt').value.trim();if(!text&&!chat.files.length)return;
  if(text.length>24000){toast('Keep each message under 24,000 characters.');return;}
  const connector=!state.private&&(chat.connector||window.neoConnectors.detect(text));
  const person=connector==='contacts'?chat.contact:null;
  if(connector==='multiple'){toast('Choose one productivity connector per message.');return;}
  const target=chat,key=crypto.randomUUID(),files=target.files.map(({size,...file})=>file);
  target.connector='';target.contact=null;
  target.messages.push({role:'user',content:window.neoConnectors.tag(text||'Use the attached files.',connector,person),fileNames:files.map(file=>file.name)});
  const messages=target.messages.filter(message=>message.content).slice(-28).map(({role,content})=>({role,content}));
  target.messages.push({role:'assistant',content:'',pending:true,refs:[]});target.files=[];target.busy=true;target.error='';target.status='';target.key=key;jobs.set(key,target);
  $('prompt').value='';$('share-feedback').hidden=true;compose();renderThread();
  const result=await invoke('neo-submit',{key,model:chatModel(),task:connector?'chat':intent(text,!!files.length),messages,files,...(connector?{connector}:{}),...(person?{contactId:person.id}:{}),...(target.conversation?{conversation:target.conversation}:{}),...(target.accountId?{accountId:target.accountId}:{})});
  if(result?.ok===false||result===null){target.busy=false;target.messages.at(-1).pending=false;target.error=result?.error||'ChatNeo could not complete that request.';jobs.delete(key);if(chat===target){compose();renderThread();}}
}
function packet(command){
  const target=jobs.get(command.key);if(!target)return;
  const message=target.messages.at(-1);
  if(command.delta&&message?.role==='assistant')message.content+=String(command.delta);
  if(command.image&&message?.role==='assistant')message.image=command.image;
  if(command.ref&&message?.role==='assistant'&&safeURL(command.ref.url)){message.refs||=[];message.refs.push(command.ref);}
  if(command.status)target.status=String(command.status);
  if(command.error)target.error=String(command.error);
  if(command.conversation)target.conversation=command.conversation;
  if(command.accountId)target.accountId=command.accountId;
  if(command.shared&&chat===target){$('share-feedback').textContent=`Shared ${command.shared.title||'attached context'}${command.shared.visual?' · image':''}${command.shared.text?' · text':''}`;$('share-feedback').hidden=false;}
  if(command.finished||command.type==='neo-finished'){target.busy=false;if(message){message.pending=false;if(command.draft)message.connectorDraft=command.draft;}jobs.delete(command.key);}
  if(chat===target){renderThread();compose();}
}
function newChat(){if(chat.busy)invoke('neo-cancel',{key:chat.key});chat={messages:[],files:[],busy:false,key:null,error:'',status:''};$('prompt').value='';$('share-feedback').hidden=true;renderThread();compose();$('prompt').focus();}
function historyList(){const query=$('history-search').value.trim().toLowerCase(),rows=historyRows.filter(row=>String(row.title||'New chat').toLowerCase().includes(query));$('history-list').innerHTML=rows.length?rows.map(row=>`<button class="drawer-chat" data-conversation="${esc(row.id)}">${icon('chat',16)}<span>${esc(row.title||'New chat')}</span></button>`).join(''):`<p class="drawer-note">${query?'No matching chats.':'Your conversations will appear here.'}</p>`;}
async function showHistory(){if(state.private)return;$('history-drawer').hidden=false;$('history-list').innerHTML='<p class="drawer-note">Loading chats…</p>';$('history-search').value='';const account=state.identity?.id;if(!account){$('history-list').textContent='Sign in to ChatNeo to see your chats.';return;}const result=await invoke('neo-history');if(state.identity?.id!==account)return;if(!Array.isArray(result)){$('history-list').textContent='Could not load ChatNeo history. Close and reopen to retry.';return;}historyRows=result;historyList();}
async function openHistory(id){const account=state.identity?.id;const result=await invoke('neo-messages',{id});if(state.identity?.id!==account||!Array.isArray(result))return;newChat();chat.messages=result.filter(message=>['user','assistant'].includes(message.role)).map(message=>({role:message.role,content:String(message.content||''),image:message.image_url,artifact:message.artifact,refs:[]}));chat.conversation=id;chat.accountId=state.identity?.id;$('history-drawer').hidden=true;renderThread();}

[['history','history'],['new-chat','plus'],['close','close'],['upload','plus'],['send','up'],['model-down','down'],['tabs-icon','panel'],['close-history','close'],['history-search-icon','search']].forEach(([id,name])=>$(id).innerHTML=icon(name,id==='model-down'?14:18));
$('close').onclick=()=>invoke('toggle-sidebar');$('new-chat').onclick=newChat;$('history').onclick=showHistory;
$('context-pill').onclick=()=>invoke('neo-context-toggle');$('share-screen').onclick=()=>invoke('neo-select-screen');
$('context-tab').onchange=event=>{const tab=state.tabs.find(tab=>String(tab.id)===event.target.value);if(tab)invoke('activate-tab',{id:tab.id});};
$('model').onchange=event=>{const model=event.target.value==='exo'&&!exoAllowed()?'io':event.target.value;event.target.value=model;invoke('neo-model',{model});};
$('composer').onsubmit=event=>{event.preventDefault();submit();};$('prompt').oninput=compose;
$('prompt').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submit();}};
$('upload').onclick=()=>$('files').click();$('files').onchange=async()=>{await addFiles($('files').files);$('files').value='';};
$('prompt').onpaste=event=>{if(event.clipboardData.files.length){event.preventDefault();addFiles(event.clipboardData.files);}};
$('composer').ondragover=event=>event.preventDefault();$('composer').ondrop=event=>{event.preventDefault();addFiles(event.dataTransfer.files);};
$('extras').onclick=event=>{const button=event.target.closest('[data-remove-file]');if(button){chat.files.splice(Number(button.dataset.removeFile),1);compose();}};
$('thread').onclick=event=>{if(event.target.closest('[data-open-connector],[data-save-connector],[data-discard-connector],[data-connect-gmail],[data-recheck-gmail]')){const target=chat;window.neoConnectors.handle(event,target,invoke,()=>{if(chat===target)renderThread();});return;}const link=event.target.closest('[data-link]');if(link){event.preventDefault();invoke('navigate',{value:link.dataset.link,newTab:true});return;}const prompt=event.target.closest('[data-prompt]');if(prompt){$('prompt').value=prompt.dataset.prompt;submit();}if(event.target.closest('[data-login]'))invoke('neo-login');};
$('close-history').onclick=()=>$('history-drawer').hidden=true;$('history-search').oninput=historyList;
$('history-list').onclick=event=>{const row=event.target.closest('[data-conversation]');if(row)openHistory(row.dataset.conversation);};$('login').onclick=()=>invoke('neo-login');
document.addEventListener('keydown',event=>{if(event.key==='Escape')$('history-drawer').hidden=true;});
window.astra?.onState(render);
window.astra?.onCommand(command=>{if(['neo-packet','neo-finished'].includes(command?.type))packet(command);else if(command?.type==='focus-side')$('prompt').focus();else if(command?.type==='toast')toast(command.message);});
$('connector-slot').outerHTML=window.neoConnectors.composerMarkup;
const connectorPicker=window.neoConnectors.mount($('composer'),$('prompt'),()=>!state.private&&!chat.busy,()=>chat,invoke);
compose();render(state);invoke('sidebar-ready');
