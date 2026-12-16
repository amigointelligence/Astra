'use strict';
function isProtectedURL(value) {
  try {
    const u=new URL(value),h=u.hostname.toLowerCase();
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return true;
    if(['accounts.google.com','accounts.youtube.com','login.microsoftonline.com','login.live.com','login.microsoft.com','appleid.apple.com','account.apple.com'].includes(h)||h.endsWith('.okta.com'))return true;
    return /(?:^|\/)(?:oauth2?|saml2?|signin|sign-in|login|log-in|authorize|reset-password|signup|checkout|payment)(?:[.\/_-]|$)/i.test(u.pathname);
  }catch{return true;}
}
function contextURL(value) {
  try {
    const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return '';
    for(const key of [...u.searchParams.keys()])if(/^(?:token|access_token|id_token|code|password|session|sid|auth|key)$/i.test(key))u.searchParams.delete(key);
    u.hash='';return u.href;
  }catch{return '';}
}
// Executed in an isolated world. Form values and editable text are never read.
function inspectAttachedPage() {
  if(!document.body)return {text:'',sensitive:false};
  const sensitive='input[type=password],input[autocomplete^="cc-"],input[autocomplete="one-time-code"],input[autocomplete="current-password"],input[autocomplete="new-password"]';
  for(const el of document.querySelectorAll(sensitive)){
    const r=el.getBoundingClientRect();
    if(r.width&&r.height&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth)return {text:'',sensitive:true};
  }
  const visible=[],around=[],roots=[document.body];let local=0,other=0,visited=0;
  for(const root of roots){
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);let n;
    while((n=walker.nextNode())&&visited++<35000&&local<14500){
      if(n.nodeType===1){if(n.shadowRoot&&roots.length<30)roots.push(n.shadowRoot);continue;}
      const p=n.parentElement,s=n.textContent.trim();
      if(!s||!p||p.closest('script,style,noscript,textarea,select,input,[contenteditable],[aria-hidden=true],[hidden],[role=textbox],[data-private]'))continue;
      if(p.checkVisibility&&!p.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
      const r=p.getBoundingClientRect();if(!r.width||!r.height)continue;
      if(r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth){visible.push(s);local+=s.length;}
      else if(other<2500&&p.closest('main,article,[role=main]')){around.push(s);other+=s.length;}
    }
  }
  return {sensitive:false,text:[visible.join(' ').slice(0,14500),around.length?'Other page text: '+around.join(' ').slice(0,2500):''].join(' ').replace(/\s+/g,' ').trim()};
}
module.exports={isProtectedURL,contextURL,inspectAttachedPage};
