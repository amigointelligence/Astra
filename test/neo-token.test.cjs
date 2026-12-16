'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validToken, tokenFromAuthResponse, isLogoutResponse, createTokenStore,
} = require('../src/main/neo-token.cjs');

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.signature-value';

test('ChatNeo tokens are only accepted from login and register responses', () => {
  const login = 'https://chatneoai.vercel.app/api/auth/login';
  const register = 'https://chatneoai.vercel.app/api/auth/register';
  assert.equal(tokenFromAuthResponse(login, JSON.stringify({ access_token: TOKEN })), TOKEN);
  assert.equal(tokenFromAuthResponse(register, { access_token: TOKEN }), TOKEN);
  assert.equal(tokenFromAuthResponse(login, JSON.stringify({ access_token: 'short' })), '');
  assert.equal(tokenFromAuthResponse(login, 'not json'), '');
  assert.equal(tokenFromAuthResponse(login, JSON.stringify({ access_token: 'token\nwith control' })), '');
  assert.equal(tokenFromAuthResponse('https://chatneoai.vercel.app/api/auth/me', JSON.stringify({ access_token: TOKEN })), '');
  assert.equal(tokenFromAuthResponse('https://example.com/api/auth/login', JSON.stringify({ access_token: TOKEN })), '');
  assert.equal(tokenFromAuthResponse('https://chatneoai.vercel.app.evil.test/api/auth/login', JSON.stringify({ access_token: TOKEN })), '');
});

test('logout responses are recognized without exposing their contents', () => {
  assert.equal(isLogoutResponse('https://chatneoai.vercel.app/api/auth/logout'), true);
  assert.equal(isLogoutResponse('https://chatneoai.vercel.app/api/auth/login'), false);
  assert.equal(isLogoutResponse('https://evil.test/api/auth/logout'), false);
  assert.equal(validToken(TOKEN), true);
  assert.equal(validToken('a'.repeat(9000)), false);
});

test('the saved token is encrypted before it reaches profile storage', () => {
  let saved = '';
  const calls = [];
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString(value) { calls.push(['encrypt', value]); return Buffer.from('encrypted:' + value); },
    decryptString(bytes) { calls.push(['decrypt', bytes.toString()]); return bytes.toString().replace(/^encrypted:/, ''); },
  };
  const store = createTokenStore({ safeStorage, read: () => saved, write: value => { saved = value; } });
  assert.equal(store.value, '');
  assert.equal(store.set(TOKEN), true);
  assert.equal(store.value, TOKEN);
  assert.notEqual(saved, TOKEN);
  assert.equal(Buffer.from(saved, 'base64').toString().startsWith('encrypted:'), true);
  assert.deepEqual(calls[0], ['encrypt', TOKEN]);

  const restored = createTokenStore({ safeStorage, read: () => saved, write: value => { saved = value; } });
  assert.equal(restored.value, TOKEN);
  restored.clear();
  assert.equal(restored.value, '');
  assert.equal(saved, '');
  assert.equal(store.set('too-short'), false);
});

test('a missing encryptor never writes a readable token to disk', () => {
  let saved = '';
  const store = createTokenStore({ safeStorage: { isEncryptionAvailable: () => false }, read: () => saved, write: value => { saved = value; } });
  assert.equal(store.set(TOKEN), true);
  assert.equal(store.value, TOKEN);
  assert.equal(saved, '');
  const restored = createTokenStore({ safeStorage: { isEncryptionAvailable: () => true }, read: () => saved, write: () => {} });
  assert.equal(restored.value, '');
});
