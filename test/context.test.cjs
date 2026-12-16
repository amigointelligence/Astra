'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {isProtectedURL,contextURL}=require('../src/main/context.cjs');
test('context excludes sign-in, authorization and checkout pages',()=>{
  for(const url of ['https://accounts.google.com/v3/signin/identifier','https://login.microsoftonline.com/common','https://company.okta.com/','https://example.com/oauth/callback','https://example.com/checkout','file:///C:/Users/me/private.txt','javascript:alert(1)'])assert.equal(isProtectedURL(url),true,url);
  for(const url of ['https://docs.google.com/document/d/123/edit','https://en.wikipedia.org/wiki/Space','https://example.com/article'])assert.equal(isProtectedURL(url),false,url);
});
test('attached page addresses omit credential-like parameters and fragments',()=>{
  assert.equal(contextURL('https://example.com/article?topic=space&token=secret&code=abc#private'),'https://example.com/article?topic=space');
  assert.equal(contextURL('https://user:password@example.com/'),'');
  assert.equal(contextURL('file:///private'),'');
});
