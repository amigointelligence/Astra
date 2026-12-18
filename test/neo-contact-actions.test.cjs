
'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {list,lookup,prepare,perform}=require('../src/main/neo-contact-actions.cjs');
const row={id:'person-a',full_name:'Robin',kind:'person',email:'robin@example.test',username:'robin'};
const session={connected:true,email:'sender@example.test'};
const makeClient=()=>{const writes=[]; const client={token:'fixture',writes,
 account:async()=>({id:'owner'}),
 call:async (path,body)=>{if(path.startsWith('entities/Contact?'))return [row,{...row,id:'list-a',full_name:'Group',kind:'list',members:[row,row,{full_name:'Missing'}]}];
 if(path==='entities/Contact/person-a')return row;
 if(path==='entities/Document/filter')return [{id:'doc',title:'Notes',created_by_id:'owner'},{id:'not-mine',title:'Notes',created_by_id:'someone-else'}];
 if(path==='sharing/resolve')return {matches:[{id:'linked-robin',name:'Robin',email:'robin@example.test',username:'robin'}]};
 if(path.startsWith('sharing/')){writes.push({path,body});return {};}
 throw Error('Unexpected '+path);},
 gmail:async(route,body)=>{if(route==='session')return session;writes.push({route,body});return {id:'sent'};}};
 return client;};
const signal=()=>new AbortController().signal;
test('loads saved names without returning contact notes or list member data',async()=>{const c=makeClient(); const rows=await list(c); assert.deepEqual(rows,[{id:'list-a',name:'Group',group:true,detail:'3 contacts'},{id:'person-a',name:'Robin',group:false,detail:'@robin'}]);});
test('email review pins the saved recipient and Gmail account; blocked actions do not send',async()=>{const c=makeClient();const r=await lookup(c,'person-a');const {draft}=await prepare(c,r,JSON.stringify({action:'email',subject:'Hello',body:'Hi Robin',to:'fake@example.test'}));assert.equal(c.writes.length,0);assert.deepEqual(draft.data.to,['robin@example.test']);await assert.rejects(()=>perform(c,draft,signal(),()=>false),/profile changed/);assert.equal(c.writes.length,0);c.gmail=async()=>({connected:true,email:'other-sender@example.test'});await assert.rejects(()=>perform(c,draft,signal(),()=>true),/Gmail account changed/);});
test('sharing previews exact owned file and never uses a model-supplied recipient',async()=>{const c=makeClient();const r=await lookup(c,'person-a');const {draft}=await prepare(c,r,JSON.stringify({action:'share',app:'neowrite',title:'Notes',email:'wrong@example.test'}));assert.match(draft.preview,/viewer/);assert.equal(c.writes.length,0);await perform(c,draft,signal(),()=>true);assert.deepEqual(c.writes,[{path:'sharing/Document/doc',body:{action:'upsert',targetUserId:'linked-robin',role:'viewer'}}]);});
