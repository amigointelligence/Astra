'use strict';
const {isProtectedURL}=require('./context.cjs');
function siteOrigin(url){
  try{const u=new URL(url);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.origin:'';}catch{return '';}
}
function canChooseVisibility(tab,url,privateMode=false){
  return !privateMode&&!tab?.ghost&&tab?.kind==='web'&&!tab.sitePending&&!tab.error&&!!siteOrigin(url)&&!isProtectedURL(url);
}
function canShareTab(tab,url,privateMode=false){
  return canChooseVisibility(tab,url,privateMode)&&tab.neoVisibilityBlocked?.has(siteOrigin(url))!==true;
}
function connectionStatus(tab,url){
  if(tab?.kind!=='web')return {tone:'local',label:'No website connection'};
  if(tab.error)return {tone:'insecure',label:'Connection is not secure'};
  const origin=siteOrigin(url);
  if(origin.startsWith('http:'))return {tone:'insecure',label:'Connection is not secure'};
  const observed=origin.startsWith('https:')&&tab.siteTLS?.origin===origin&&(!tab.sitePending||tab.siteTLS.url===url.split('#')[0])?tab.siteTLS:null;
  if(observed?.state==='secure'&&observed.certificate)return {tone:'secure',label:'Connection is secure',certificate:observed.certificate};
  if(observed&&['insecure','insecure-broken','neutral'].includes(observed.state))return {tone:'insecure',label:'Connection is not secure'};
  return {tone:'unknown',label:tab.sitePending&&!tab.siteCheckTimedOut?'Checking connection…':'Connection not verified'};
}
module.exports={siteOrigin,canChooseVisibility,canShareTab,connectionStatus};
