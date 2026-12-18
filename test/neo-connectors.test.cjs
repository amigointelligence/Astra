'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parse,create,savedArtifact}=require('../src/main/neo-connectors.cjs');
const {createNeoController}=require('../src/main/neo-controller.cjs');
const fixtures=[
  ['neowrite','Document',{title:'Trips',markdown:'# Picks\n\n- Montreal\n- Quebec City\n<img src="https://other.example" onerror="run()">'}],
  ['neoslides','Presentation',{title:'Trips',slides:[{heading:'Montreal',bullets:['Day one'],image_url:'https://other.example'}]}],
  ['neosheets','Sheet',{title:'Prices',rows:[['Name','Cost'],['Montreal',123],['=HYPERLINK(...)',-15]]}],
  ['calendar','CalendarEvent',{title:'Rehearsal',start_date:'2026-12-18T18:30:00-05:00',location:'Theatre',attendees:['example@example.com']}],
  ['reminders','Reminder',{title:'Pack',due_date:'2026-12-18T17:00:00-05:00',priority:'high'}],
  ['contacts','Contact',{full_name:'Sample Friend',email:'sample@example.com',phone:'5550100',share:true}]
];
for(const [id,entity,sample] of fixtures)test(id+' writes only a validated record to '+entity,async()=>{
  const draft=parse(id,JSON.stringify(sample)).draft;
  let sent,uploaded;
  const {item,ref}=await create({call:async(path,body)=>{if(path==='uploads'){uploaded=Buffer.from(body.dataBase64,'base64').toString();return {file_url:'/api/files/123'};}sent=body;assert.equal(path,'entities/'+entity);return {id:'sample-id'};}},draft);
  assert.ok(item.url.startsWith('https://chatneoai.vercel.app/'+id));
  if(id==='neowrite'){assert.equal(sent.content_url,'/api/files/123');assert.match(uploaded,/<h1>Picks<\/h1>/);assert.match(uploaded,/&lt;img/);assert.doesNotMatch(uploaded,/<img/);}
  if(id==='neoslides'){assert.equal(sent.slides[0].elements.length,2);assert.equal(sent.slides[0].elements[0].content,'Montreal');}
  if(id==='neosheets'){assert.equal(sent.cells['2-0'].v,"'=HYPERLINK(...)");assert.equal(sent.cells['2-1'].v,'-15');}
  if(id==='calendar'){assert.equal(sent.source,'local');assert.ok(!('attendees' in sent));}
  if(id==='reminders'){assert.equal(sent.priority,'high');assert.equal(sent.completed,false);}
  if(id==='contacts'){assert.equal(sent.full_name,'Sample Friend');assert.ok(!('share' in sent));}
  if(['neowrite','neoslides','neosheets'].includes(id))assert.deepEqual(savedArtifact(ref),item);
});
test('batch requests preview all items and use the allowlisted bulk endpoint',async()=>{
  const draft=parse('reminders',JSON.stringify({items:[fixtures[4][2],{...fixtures[4][2],title:'Bring tickets'}]})).draft;
  assert.match(draft.preview,/Pack/);assert.match(draft.preview,/Bring tickets/);
  const result=await create({call:async(path,payload)=>{assert.equal(path,'entities/Reminder/bulk');assert.equal(payload.items.length,2);return [{id:'first'},{id:'second'}];}},draft);
  assert.equal(result.items.length,2);assert.equal(result.items[1].title,'Bring tickets');
});
test('invalid responses, unsafe target ids, and ambiguous or impossible dates do not create records',async()=>{
  assert.throws(()=>parse('binder','{}'),/Unknown/);
  assert.throws(()=>parse('calendar','{"title":"Test","start_date":"2026-02-30","all_day":true}'),/date/);
  assert.throws(()=>parse('calendar','{"title":"Test","start_date":"2026-12-18T18:30:00"}'),/date/);
  assert.throws(()=>parse('reminders','{"title":"Test","due_date":"2026-12-18"}'),/date/);
  assert.ok(parse('calendar','{"title":"Test","start_date":"2026-12-18","all_day":true}').draft);
  assert.deepEqual(parse('calendar','{"question":"Which day?"}'),{content:'Which day?'});
  assert.equal(savedArtifact({document:{id:'../auth',title:'bad'}}),null);
});
test('drafts cannot write before approval, transfer contexts, switch accounts or save twice',async()=>{
  let token='first',writes=0,account='one';
  const draft=parse('neowrite',JSON.stringify(fixtures[0][2])).draft;
  const controller=createNeoController({getToken:()=>token,send:()=>{},neoClient:{
    answer:async()=>({draft,accountId:account,content:'Review',conversation:'conv'}),
    account:async()=>({id:account}),call:async(path)=>{if(path==='uploads')return {file_url:'/api/files/mock'};if(path==='entities/Document')writes++;return {id:'new-doc'};}
  }});
  const msg={connector:'neowrite',messages:[{role:'user',content:'Create a doc'}]};
  const first=await controller.submit({...msg,key:'first'},undefined,42);
  assert.equal(writes,0);assert.equal(first.draft.data,undefined);
  await assert.rejects(controller.resolveDraft(first.draft.draftId,43,true),/expired/);
  await assert.rejects(controller.resolveDraft(first.draft.draftId,42,true,()=>false),/expired/);
  const saved=await controller.resolveDraft(first.draft.draftId,42,true);
  assert.match(saved.item.url,/new-doc/);assert.equal(writes,1);
  await assert.rejects(controller.resolveDraft(first.draft.draftId,42,true),/expired/);
  const second=await controller.submit({...msg,key:'second'},undefined,42);
  account='two';
  await assert.rejects(controller.resolveDraft(second.draft.draftId,42,true),/changed/);
  const third=await controller.submit({...msg,key:'third'},undefined,42);
  token='other';
  await assert.rejects(controller.resolveDraft(third.draft.draftId,42,true),/expired/);
  assert.equal(writes,1);
  const ghost=createNeoController({send:()=>{},isPrivate:true,neoClient:{answer(){assert.fail();}}});
  assert.equal((await ghost.submit({...msg,key:'ghost'},undefined,42)).ok,false);
  ghost.dispose();controller.dispose();
});