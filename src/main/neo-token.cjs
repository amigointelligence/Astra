'use strict';

const ORIGIN = 'https://chatneoai.vercel.app';
const TOKEN = /^[A-Za-z0-9._~+/=-]+$/;
const ENCRYPTED = /^[A-Za-z0-9+/]+={0,2}$/;

function validToken(value) {
  return typeof value === 'string' && value.length >= 20 && value.length <= 8192 && TOKEN.test(value);
}

function validEncrypted(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 16384 && ENCRYPTED.test(value);
}

function authAction(url) {
  let target;
  try { target = new URL(url); } catch { return ''; }
  if (target.origin !== ORIGIN || target.username || target.password) return '';
  const match = /^\/api\/auth\/(login|register|logout)$/.exec(target.pathname);
  return match ? match[1] : '';
}

function tokenFromAuthResponse(url, body) {
  if (!['login', 'register'].includes(authAction(url))) return '';
  let data;
  try { data = typeof body === 'string' ? JSON.parse(body) : body; } catch { return ''; }
  return validToken(data?.access_token) ? data.access_token : '';
}

function isLogoutResponse(url) {
  return authAction(url) === 'logout';
}

// The token never leaves this user profile in readable form. If the OS-backed
// encryptor is unavailable, it is kept only for the current process.
function createTokenStore({ safeStorage, read, write } = {}) {
  const canEncrypt = typeof safeStorage?.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
  const readValue = typeof read === 'function' ? read : () => '';
  const writeValue = typeof write === 'function' ? write : () => {};
  let token = '';
  if (canEncrypt && validEncrypted(readValue())) {
    try { token = safeStorage.decryptString(Buffer.from(readValue(), 'base64')); } catch { token = ''; }
    if (!validToken(token)) token = '';
  }
  return {
    get value() { return token; },
    set(value) {
      if (!validToken(value)) return false;
      token = value;
      if (canEncrypt) {
        try { writeValue(safeStorage.encryptString(value).toString('base64')); }
        catch { /* In-memory sign-in still works; nothing unencrypted is written. */ }
      }
      return true;
    },
    clear() { token = ''; writeValue(''); },
  };
}

module.exports = { ORIGIN, validToken, validEncrypted, authAction, tokenFromAuthResponse, isLogoutResponse, createTokenStore };
