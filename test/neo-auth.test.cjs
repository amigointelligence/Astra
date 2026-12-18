'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Neo } = require('../src/main/neo-client.cjs');

function session(response) {
  const ses = { fetch: async (_url, options) => { ses.last = options; return response; } };
  return ses;
}
const json = body => ({ ok: true, json: async () => body });

test('native sign-in uses the fixed ChatNeo origin and validates credentials', async () => {
  const ses = session(json({ access_token: 'native-login-token-1234567890' }));
  const neo = new Neo(ses);
  const result = await neo.auth('login', { email: ' user@example.com ', password: 'secret123' });
  assert.equal(result.access_token, 'native-login-token-1234567890');
  assert.equal(ses.last.method, 'POST');
  assert.equal(ses.last.credentials, 'omit');
  await neo.auth('login',{email:'user@example.com',password:'secret123'},true);
  assert.equal(ses.last.credentials,'include');
  assert.ok(ses.last.headers.Origin === 'https://chatneoai.vercel.app');
  assert.deepEqual(JSON.parse(ses.last.body), { email: 'user@example.com', password: 'secret123' });
  await assert.rejects(neo.auth('login', { email: 'bad', password: 'secret123' }), /valid email/);
  await assert.rejects(neo.auth('login', { email: 'user@example.com', password: 'short' }), /6 characters/);
});

test('native account creation sends the full name and verifies with an explicit bearer', async () => {
  const ses = session(json({ id: 'user-42', full_name: 'Astra User' }));
  ses.fetch = async (url, options) => {
    ses.last = { url, ...options };
    return json(url.endsWith('/api/auth/register') ? { access_token: 'native-register-token-1234567890' } : { id: 'user-42', full_name: 'Astra User', plan: 'plus' });
  };
  const neo = new Neo(ses);
  const auth = await neo.auth('register', { email: 'user@example.com', password: 'secret123', fullName: ' Astra User ' });
  assert.equal(auth.access_token, 'native-register-token-1234567890');
  assert.deepEqual(JSON.parse(ses.last.body), { email: 'user@example.com', password: 'secret123', full_name: 'Astra User' });
  const identity = await neo.account(auth.access_token);
  assert.equal(identity.id, 'user-42');
  assert.equal(identity.plus, true);
  assert.equal(ses.last.url, 'https://chatneoai.vercel.app/api/auth/me');
  assert.equal(ses.last.headers.Authorization, 'Bearer native-register-token-1234567890');
});

test('Astra reuses one native token for history, messages and model preferences', async () => {
  const requests=[]; let model='gemini_3_flash';
  const {createNeoController}=require('../src/main/neo-controller.cjs');
  const token='fake-account-session-0123456789';
  const controller=createNeoController({getToken:()=>token,send(){},session:{async fetch(url,o){
    requests.push({url,o});
    if(url.endsWith('/auth/me')){if(o.method==='PATCH')model=JSON.parse(o.body).model_preference;return json({id:'owner',plan:'plus',model_preference:model});}
    if(url.endsWith('/entities/Conversation/filter')){assert.equal(JSON.parse(o.body).query.created_by_id,'owner');return json([{id:'saved',title:'Saved chat'}]);}
    if(url.endsWith('/entities/Message/filter'))return json([{role:'user',content:'Existing message'}]);
    throw Error('Unexpected route');
  }}});
  assert.equal((await controller.account()).model,'gemini_3_flash');
  assert.equal((await controller.history())[0].title,'Saved chat');
  assert.equal((await controller.messages('saved'))[0].content,'Existing message');
  assert.equal((await controller.updateModel('exo')).model,'gemini_3_1_pro');
  assert.ok(requests.every(({o})=>o.headers.Authorization==='Bearer '+token&&o.credentials==='omit'&&o.redirect==='error'));
  assert.ok(requests.some(({o})=>o.method==='PATCH'));
});

test('web handoff applies only to first-party ChatNeo API requests in its own top frame',()=>{
  const {canUseWebSession,ORIGIN}=require('../src/main/neo-token.cjs');
  const req={url:ORIGIN+'/api/auth/me',initiatorOrigin:ORIGIN,frame:{url:ORIGIN+'/chat',parent:null},resourceType:'xhr'};
  assert.equal(canUseWebSession(req),true);
  assert.equal(canUseWebSession({...req,initiatorOrigin:undefined,requestHeaders:{'Sec-Fetch-Site':'same-origin'}}),true);
  assert.equal(canUseWebSession({...req,initiatorOrigin:'https://example.org',requestHeaders:{'Sec-Fetch-Site':'same-origin'}}),false);
  for(const facts of [{initiatorOrigin:'https://example.org'},{initiatorOrigin:undefined},{frame:{url:ORIGIN,parent:{}}},{frame:{url:'https://example.org'}},{url:ORIGIN+'/assets/index.js'},{url:'https://example.org/api/auth/me'},{url:ORIGIN+'/api/auth/login'},{resourceType:'mainFrame'}])assert.equal(canUseWebSession({...req,...facts}),false);
});

test('expired saved sessions report expiration instead of silently becoming guest sessions',async()=>{
  const {createNeoController}=require('../src/main/neo-controller.cjs');
  const expired=[];const controller=createNeoController({getToken:()=> 'fake-expired-token-1234',onExpired:t=>expired.push(t),send(){},session:{async fetch(){return {ok:false,status:401,json:async()=>({})};}}});
  assert.equal(await controller.account(),null);
  assert.deepEqual(expired,['fake-expired-token-1234']);
});
