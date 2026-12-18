
'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {applyWebSessionHeaders,ORIGIN}=require('../src/main/neo-token.cjs');
const token='astra-fixture-token-123456789';
const req=(path,other={})=>({resourceType:'xhr',url:ORIGIN+path,initiatorOrigin:ORIGIN,frame:{url:ORIGIN+'/chat',parent:null},...other});
test('Gmail uses the distinct ChatNeo header and preserves the Google credential',()=>{
 const stored={};applyWebSessionHeaders(req('/api/gmail/send'),stored,token);assert.deepEqual(stored,{'X-ChatNeo-Token':token});
 const supplied={Authorization:'Bearer google-fixture'};applyWebSessionHeaders(req('/api/gmail/session'),supplied,token);assert.deepEqual(supplied,{Authorization:'Bearer google-fixture','X-ChatNeo-Token':token});
 const other={'x-chatneo-token':'already-set'};applyWebSessionHeaders(req('/api/gmail/send'),other,token);assert.deepEqual(other,{'x-chatneo-token':'already-set'});
});
test('website requests never receive ChatNeo credentials across origins',()=>{
 const headers={};applyWebSessionHeaders(req('/api/gmail/send',{initiatorOrigin:'https://elsewhere.example'}),headers,token);assert.deepEqual(headers,{});
 applyWebSessionHeaders(req('/api/chat'),headers,token);assert.deepEqual(headers,{Authorization:'Bearer '+token});
});
