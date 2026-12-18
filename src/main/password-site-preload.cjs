'use strict';
// No API is exposed to websites. Only Astra's main process can turn this on.
const {ipcRenderer}=require('electron');
if(process.isMainFrame){
  let activeOrigin='',scanTimer=null,observer=null,reported=null;
  const interacted=new WeakSet();
  const visible=el=>el&&!el.disabled&&!el.readOnly&&el.isConnected&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
  function login(form){
    if(!activeOrigin||location.origin!==activeOrigin||!(form instanceof HTMLFormElement)||!form.isConnected)return null;
    let action;try{action=new URL(form.action,location.href);}catch{return null;}
    if(action.origin!==activeOrigin||String(form.method||'').toLowerCase()!=='post'||form.target&&!['_self',''].includes(form.target))return null;
    const all=Array.from(form.querySelectorAll('input[type="password"]')).filter(visible);
    if(all.length!==1||/new-password/i.test(all[0].autocomplete||''))return null;
    const fields=Array.from(form.querySelectorAll('input')).filter(el=>el!==all[0]&&visible(el)&&['text','email','tel'].includes(el.type));
    const username=fields.find(el=>/(?:^|\s)username(?:\s|$)/i.test(el.autocomplete))||fields.find(el=>el.type==='email')||(fields.length===1?fields[0]:null);
    return {password:all[0],username};
  }
  function candidate(){
    const forms=Array.from(document.forms).map(login).filter(Boolean);
    return forms.length===1?forms[0]:null;
  }
  function scan(){
    clearTimeout(scanTimer);scanTimer=null;
    if(!activeOrigin)return;
    const present=!!candidate();
    if(reported!==present){
      reported=present;ipcRenderer.send('astra:vault-form',{present});
    }
  }
  function queueScan(){if(activeOrigin&&!scanTimer)scanTimer=setTimeout(scan,120);}
  ipcRenderer.on('astra:vault-config',(_e,{origin}={})=>{
    if(typeof origin!=='string'||origin!==location.origin)origin='';
    if(origin===activeOrigin)return;
    activeOrigin=origin;reported=null;
    if(!origin){observer?.disconnect();observer=null;clearTimeout(scanTimer);scanTimer=null;return;}
    if(!observer&&document.documentElement){
      observer=new MutationObserver(queueScan);
      observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['type','hidden','action','method','style','class','disabled','autocomplete']});
    }
    scan();
  });
  document.addEventListener('input',e=>{if(activeOrigin&&e.isTrusted&&e.target?.type==='password')interacted.add(e.target);},true);
  document.addEventListener('submit',e=>{
    if(!activeOrigin||!e.isTrusted||e.defaultPrevented||!navigator.userActivation.isActive)return;
    const found=login(e.target);
    if(!found||!interacted.has(found.password)||!found.password.value||found.password.value.length>1024)return;
    const submitter=e.submitter;
    if(submitter?.hasAttribute('formaction')||submitter?.hasAttribute('formmethod')||submitter?.hasAttribute('formtarget'))return;
    ipcRenderer.send('astra:vault-submit',{username:(found.username?.value||'').slice(0,320),password:found.password.value});
  },true);
  ipcRenderer.on('astra:vault-fill',(_e,{origin,username,password}={})=>{
    if(!activeOrigin||origin!==activeOrigin||location.origin!==activeOrigin||typeof password!=='string'||typeof username!=='string')return;
    const found=candidate();if(!found)return;
    if(found.username?.value&&found.username.value!==username||found.password.value)return;
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    for(const [input,value] of [[found.username,username],[found.password,password]])if(input){
      setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
}