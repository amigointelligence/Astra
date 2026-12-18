'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ACCENT_COLORS = Object.freeze({
  default: '',
  slate: '#6b7280',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  pink: '#ec4899',
  red: '#ef4444',
  orange: '#f97316',
  green: '#22c55e',
  teal: '#14b8a6'
});
const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  searchEngine: 'google',
  restoreSession: true,
  verticalTabs: false,
  blockTrackers: true,
  doNotTrack: true,
  showBookmarksBar: false,
  accentColor: 'default',
  profilePhoto: '',
  welcomeSeen: false,
});
const SEARCH_URLS = Object.freeze({
  google: 'https://www.google.com/search',
  duckduckgo: 'https://duckduckgo.com/',
  ddg: 'https://duckduckgo.com/',
  bing: 'https://www.bing.com/search',
});
const PROFILE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENCRYPTED = /^[A-Za-z0-9+/]+={0,2}$/;
const DOMAIN = /^(?:[a-z0-9\u0080-\uffff](?:[a-z0-9\u0080-\uffff-]*[a-z0-9\u0080-\uffff])?\.)+[a-z\u0080-\uffff][a-z0-9\u0080-\uffff-]*\.?$/i;
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const copy = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

// Strict for persisted URLs: never convert a stored invalid URL into a search.
function safeWebUrl(value) {
  if (typeof value !== 'string' || value.length > 32768 || CONTROL.test(value) || value.includes('\\')) return null;
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) return null;
  const authority = text.match(/^https?:\/\/([^/?#]*)/i)?.[1] || '';
  if (authority.includes('@')) return null;
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

function normalizeNavigation(value, searchEngine = 'google') {
  if (typeof value !== 'string' || value.length > 32768 || CONTROL.test(value) || value.includes('\\')) return null;
  const text = value.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return safeWebUrl(text);
  if (text.startsWith('//')) return safeWebUrl('https:' + text);

  // Identify host:port before treating a leading word followed by ':' as a scheme.
  const authority = text.split(/[/?#]/, 1)[0];
  const host = authority.replace(/:\d+$/, '');
  const local = host.toLowerCase() === 'localhost' || host.toLowerCase().endsWith('.localhost');
  const ipv4 = IPV4.test(host);
  const ipv6 = /^\[[0-9a-f:]+\]$/i.test(host);
  const hostLike = !/\s/.test(authority) && (local || ipv4 || ipv6 || DOMAIN.test(host));
  if (hostLike) return safeWebUrl((local || ipv4 || ipv6 ? 'http://' : 'https://') + text);

  // Do not disguise dangerous schemes or credential-bearing URLs as search queries.
  if (/^[a-z][a-z\d+.-]*:/i.test(text) || (!/\s/.test(authority) && authority.includes('@'))) return null;
  const url = new URL(SEARCH_URLS[searchEngine] || SEARCH_URLS.google);
  url.searchParams.set('q', text);
  return url.href;
}

function cleanIdentity(input) {
  if (!isRecord(input)) return null;
  const text = (key, limit) => {
    const value = input[key];
    return typeof value === 'string' && value.trim() && value.length <= limit && !CONTROL.test(value) ? value.trim() : '';
  };
  const id = text('id', 200);
  if (!id) return null;
  const avatar = typeof input.avatar === 'string' && input.avatar.length < 100000 && /^data:image\/png;base64,[a-z0-9+/=]+$/i.test(input.avatar) ? input.avatar : '';
  const email=text('email',254);const avatarSource=avatar?text('avatarSource',2500):'';
  return { id, firstName: text('firstName', 100), name: text('name', 200), plan: text('plan', 80), plus: input.plus === true, personal: input.personal === true, model: text('model', 80), ...(email?{email}:{}), ...(avatar?{avatar,avatarSource}:{}) };
}

function cleanEncryptedToken(input) {
  return typeof input === 'string' && input.length > 0 && input.length <= 16384 && ENCRYPTED.test(input) ? input : '';
}

function cleanSettings(input) {
  const source = isRecord(input) ? input : {};
  const settings = { ...DEFAULT_SETTINGS };
  if (['system', 'light', 'dark'].includes(source.theme)) settings.theme = source.theme;
  if (['google', 'duckduckgo', 'bing'].includes(source.searchEngine)) settings.searchEngine = source.searchEngine;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof DEFAULT_SETTINGS[key] === 'boolean' && typeof source[key] === 'boolean') settings[key] = source[key];
  }
  if (typeof source.accentColor === 'string' && Object.prototype.hasOwnProperty.call(ACCENT_COLORS, source.accentColor)) settings.accentColor = source.accentColor;
  if (typeof source.profilePhoto === 'string' && source.profilePhoto.length < 2000000 && /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(source.profilePhoto)) settings.profilePhoto = source.profilePhoto;
  if (typeof source.welcomeSeen === 'boolean') settings.welcomeSeen = source.welcomeSeen;
  return settings;
}

function preserveCorruptFile(file, bytes) {
  const digest = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const backup = file + '.corrupt-' + digest + '.bak';
  try { fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}

function readJson(file, fallback) {
  let bytes;
  try { bytes = fs.readFileSync(file); }
  catch (error) {
    if (error.code === 'ENOENT') return copy(fallback);
    throw error;
  }
  try { return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    preserveCorruptFile(file, bytes);
    return copy(fallback);
  }
}

function writeJsonAtomic(file, data) {
  const serialized = JSON.stringify(data, null, 2);
  if (serialized === undefined) throw new TypeError('JSON data must have a serializable value.');
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = path.join(path.dirname(target), '.' + path.basename(target) + '.' + crypto.randomUUID() + '.tmp');
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(descriptor, serialized + '\n', 'utf8');
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    // Antivirus/indexers can briefly hold the destination on Windows. Never unlink
    // the old file as a workaround: a failed replacement must leave it intact.
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(temporary, target); break; }
      catch (error) {
        if (attempt >= 4 || !['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (2 ** attempt));
      }
    }
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function requireProfileId(id) {
  if (typeof id !== 'string' || !PROFILE_ID.test(id)) throw new TypeError('Invalid profile ID.');
  return id;
}

function cleanConfig(input) {
  const source = isRecord(input) ? input : {};
  const seen = new Set();
  const profiles = (Array.isArray(source.profiles) ? source.profiles : []).filter((profile) => {
    if (!isRecord(profile) || typeof profile.id !== 'string' || !PROFILE_ID.test(profile.id) || seen.has(profile.id)) return false;
    seen.add(profile.id);
    return true;
  }).map((profile) => ({ id: profile.id, name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 80) : profile.id, ...(typeof profile.accountId==='string'&&profile.accountId.length<=200&&!CONTROL.test(profile.accountId)&&profile.accountId?{accountId:profile.accountId}:{}) }));
  if (!profiles.length) profiles.push({ id: 'default', name: 'Personal' });
  return { activeProfile: profiles.some((profile) => profile.id === source.activeProfile) ? source.activeProfile : profiles[0].id, profiles };
}

function cleanBookmarkFavicon(value) {
  if(typeof value!=='string'||value.length>32768)return '';
  if(/^data:image\/(?:png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value))return value;
  try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;}catch{}
  return '';
}

function cleanUrlItems(items) {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (typeof item === 'string') { const url = safeWebUrl(item); return url ? [url] : []; }
    if (!isRecord(item)) return [];
    const url = safeWebUrl(item.url);
    return url ? [{ ...item, url }] : [];
  });
}

function cleanSession(input) {
  if (Array.isArray(input)) return cleanUrlItems(input);
  const session = isRecord(input) ? { ...input } : {};
  session.tabs = cleanUrlItems(session.tabs);
  if ('urls' in session) session.urls = cleanUrlItems(session.urls);
  const ids = new Set(session.tabs.filter(isRecord).map((tab) => tab.id));
  if ('activeTabId' in session && !ids.has(session.activeTabId)) session.activeTabId = session.tabs[0]?.id ?? null;
  if ('activeId' in session && !ids.has(session.activeId)) session.activeId = session.tabs[0]?.id ?? null;
  if ('active' in session) {
    const length = Array.isArray(session.urls) ? session.urls.length : session.tabs.length;
    session.active = Number.isInteger(session.active) && session.active >= 0 && session.active < length ? session.active : 0;
  }
  if (!('activeTabId' in session)) session.activeTabId = session.tabs[0]?.id ?? null;
  return session;
}

function cleanProfile(input) {
  const source = isRecord(input) ? copy(input) : {};
  return {
    ...source,
    bookmarks: cleanUrlItems(source.bookmarks).map(item=>typeof item==='object'?{...item,favicon:cleanBookmarkFavicon(item.favicon)}:item),
    history: cleanUrlItems(source.history),
    downloads: Array.isArray(source.downloads) ? source.downloads.filter(isRecord) : [],
    settings: cleanSettings(source.settings),
    session: cleanSession(source.session),
    neoIdentity: cleanIdentity(source.neoIdentity),
    neoToken: cleanEncryptedToken(source.neoToken),
  };
}

function createProfileStore(userData) {
  if (typeof userData !== 'string' || !userData.trim()) throw new TypeError('A user data directory is required.');
  const root = path.resolve(userData);
  const configFile = path.join(root, 'appconfig.json');
  const profileFile = (id) => path.join(root, 'profiles', requireProfileId(id), 'browser.json');
  const store = {
    config: cleanConfig(readJson(configFile, null)),
    saveConfig() {
      store.config = cleanConfig(store.config);
      writeJsonAtomic(configFile, store.config);
      return store.config;
    },
    loadProfile(id) { return cleanProfile(readJson(profileFile(id), null)); },
    saveProfile(id, data) {
      const file = profileFile(id);
      const profile = cleanProfile(data);
      writeJsonAtomic(file, profile);
      return profile;
    },
  };
  return store;
}

module.exports = { cleanBookmarkFavicon, normalizeNavigation, cleanSettings, cleanIdentity, cleanEncryptedToken, DEFAULT_SETTINGS, ACCENT_COLORS, readJson, writeJsonAtomic, createProfileStore };
