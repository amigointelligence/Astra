'use strict';
const {isProtectedURL}=require('./context.cjs');

function historyUrl(value){
  if(typeof value!=='string'||value.length>12000)return '';
  try{
    const u=new URL(value);
    if(isProtectedURL(u.href)||/\/(?:oauth|callback)/i.test(u.pathname))return '';
    if([...u.searchParams.keys()].some(key=>/^(?:token|access_token|id_token|code|password|session|sid|auth|key)$/i.test(key)))return '';
    return u.href;
  }catch{return '';}
}

function prefixMatch(display,query){
  // Ignore case for scheme and host, never for the path or query.
  const protocol=display.match(/^https?:\/\//)?.[0].length||0;
  const tail=display.slice(protocol).search(/[/?#]/);
  const boundary=protocol+(tail<0?display.length-protocol:tail);
  return display.length>=query.length &&
    display.slice(0,Math.min(boundary,query.length)).toLowerCase()===query.slice(0,boundary).toLowerCase() &&
    display.slice(boundary,query.length)===query.slice(boundary);
}

function findHistoryMatches(history,input){
  if(typeof input!=='string'||input.length>2048)return [];
  const query=input.trim();
  if(!query||/^https?:\/{0,2}$/i.test(query))return [];
  const lower=query.toLowerCase();
  const explicit=/^https?:\/\//i.test(query);
  if(/^[a-z][a-z\d+.-]*:\/\//i.test(query)&&!explicit)return [];
  const terms=lower.split(/\s+/);
  const rows=[],seen=new Set();
  for(const entry of history){
    const url=historyUrl(typeof entry==='string'?entry:entry?.url);
    if(!url||seen.has(url))continue;
    seen.add(url);
    const bare=url.replace(/^https?:\/\//,'');
    const variants=explicit?[url]:/^www\./i.test(query)?[bare]:[bare, bare.replace(/^www\./,'')];
    const display=variants.find(s=>prefixMatch(s,query));
    const title=String(entry?.title||bare).slice(0,300);
    const haystack=bare.toLowerCase()+' '+title.toLowerCase();
    const rank=display?(display.length===query.length||display.slice(query.length)==='/'?0:1):bare.toLowerCase().includes(lower)?2:terms.every(term=>haystack.includes(term))?3:4;
    if(rank<4)rows.push({url,title,display:display||'',rank,at:Number(entry?.visitedAt)||0});
  }
  return rows.sort((a,b)=>a.rank-b.rank||b.at-a.at).slice(0,6).map(({url,title,display})=>({url,title,display}));
}

module.exports={historyUrl,findHistoryMatches};
