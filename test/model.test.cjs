'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { normalizeNavigation, cleanSettings, cleanIdentity, cleanEncryptedToken, DEFAULT_SETTINGS, readJson, writeJsonAtomic, createProfileStore } = require('../src/main/model.cjs');

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'astra-model-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('navigation accepts web URLs and recognizes domains and local hosts', () => {
  assert.equal(normalizeNavigation(' EXAMPLE.com/docs?q=hi '), 'https://example.com/docs?q=hi');
  assert.equal(normalizeNavigation('https://example.com/a b'), 'https://example.com/a%20b');
  assert.equal(normalizeNavigation('localhost:3000/app'), 'http://localhost:3000/app');
  assert.equal(normalizeNavigation('127.0.0.1:8080'), 'http://127.0.0.1:8080/');
  assert.equal(normalizeNavigation('192.168.1.1'), 'http://192.168.1.1/');
  assert.equal(normalizeNavigation('[::1]:3000'), 'http://[::1]:3000/');
  assert.equal(normalizeNavigation('//example.com/a'), 'https://example.com/a');
  assert.equal(normalizeNavigation('example.com:443'), 'https://example.com/');
  assert.equal(normalizeNavigation('999.1.1.1'), null);
});

test('navigation rejects privileged schemes, credentials, and parser ambiguities', () => {
  for (const input of [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,hello', 'file:///C:/secret',
    'electron:settings', 'about:blank', 'chrome://settings', 'ftp://example.com', 'mailto:a@b.com',
    'https://user:password@example.com', 'https://@example.com', '//user@example.com',
    'user:pass@example.com', 'user@example.com', 'https://example.com\\@evil.test',
    'https://example.com\n.evil.test', 'https:example.com', 'example.com:99999', '', '   ', null,
  ]) assert.equal(normalizeNavigation(input), null, String(input));
});

test('search queries remain a single encoded parameter across supported engines', () => {
  const query = 'a & b + c # query?';
  for (const [engine, hostname] of [['google', 'www.google.com'], ['duckduckgo', 'duckduckgo.com'], ['ddg', 'duckduckgo.com'], ['bing', 'www.bing.com']]) {
    const result = new URL(normalizeNavigation(query, engine));
    assert.equal(result.hostname, hostname);
    assert.equal(result.searchParams.get('q'), query);
    assert.equal([...result.searchParams].length, 1);
  }
});

test('settings accept only known enum values and actual booleans', () => {
  const defaults = cleanSettings({ theme: 'neon', searchEngine: 'javascript', restoreSession: 'false', unknown: true });
  assert.deepEqual(defaults, DEFAULT_SETTINGS);
  defaults.theme = 'light';
  assert.equal(DEFAULT_SETTINGS.theme, 'system');
  assert.deepEqual(cleanSettings({ theme: 'dark', searchEngine: 'duckduckgo', blockTrackers: false, verticalTabs: true }), {
    ...DEFAULT_SETTINGS, theme: 'dark', searchEngine: 'duckduckgo', blockTrackers: false, verticalTabs: true,
  });
});

test('ChatNeo identity is sanitized before it is saved with a profile', () => {
  assert.deepEqual(cleanIdentity({ id:'user-1', firstName:'Astra', name:'Astra User', plan:'pro', plus:true, personal:true, model:'exo', secret:'nope' }), {
    id:'user-1', firstName:'Astra', name:'Astra User', plan:'pro', plus:true, personal:true, model:'exo',
  });
  assert.deepEqual(cleanIdentity({ id:'user-2', plan:'free' }), {
    id:'user-2', firstName:'', name:'', plan:'free', plus:false, personal:false, model:'',
  });
  assert.equal(cleanIdentity(null), null);
  assert.equal(cleanIdentity({}), null);
  assert.equal(cleanIdentity({ id:'a\u0000b' }), null);
  assert.equal(cleanIdentity({ id:'x'.repeat(201) }), null);
});

test('profile store restores a saved ChatNeo identity after a restart', (t) => {
  const directory = temporary(t);
  const store = createProfileStore(directory);
  const identity = { id:'user-1', firstName:'Astra', name:'Astra User', personal:true, secret:'nope' };
  store.saveProfile('default', { neoIdentity:identity });
  assert.deepEqual(store.loadProfile('default').neoIdentity, {
    id:'user-1', firstName:'Astra', name:'Astra User', plan:'', plus:false, personal:true, model:'',
  });
});

test('profile storage keeps only encrypted token material', (t) => {
  const directory = temporary(t);
  const store = createProfileStore(directory);
  assert.equal(cleanEncryptedToken('ZW5jcnlwdGVkLXRva2Vu'), 'ZW5jcnlwdGVkLXRva2Vu');
  assert.equal(cleanEncryptedToken('plain-token'), '');
  assert.equal(cleanEncryptedToken('a'.repeat(17000)), '');
  store.saveProfile('default', { neoToken:'ZW5jcnlwdGVkLXRva2Vu' });
  const saved = JSON.parse(fs.readFileSync(path.join(directory, 'profiles', 'default', 'browser.json'), 'utf8'));
  assert.equal(saved.neoToken, 'ZW5jcnlwdGVkLXRva2Vu');
  store.saveProfile('default', { neoToken:'plain-token' });
  assert.equal(store.loadProfile('default').neoToken, '');
});

test('atomic JSON replacement round trips and leaves no temporary files', (t) => {
  const directory = temporary(t);
  const file = path.join(directory, 'nested', 'state.json');
  writeJsonAtomic(file, { version: 1, title: 'é Astra' });
  writeJsonAtomic(file, { version: 2 });
  assert.deepEqual(readJson(file, null), { version: 2 });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
  const circular = {}; circular.self = circular;
  assert.throws(() => writeJsonAtomic(file, circular), TypeError);
  assert.deepEqual(readJson(file, null), { version: 2 });
});

test('corrupt JSON is backed up without overwriting its original bytes on read', (t) => {
  const directory = temporary(t);
  const file = path.join(directory, 'broken.json');
  const bytes = Buffer.from('{"tabs":oops\n');
  fs.writeFileSync(file, bytes);
  const fallback = { tabs: [] };
  const value = readJson(file, fallback);
  value.tabs.push('changed');
  assert.deepEqual(fallback, { tabs: [] });
  assert.deepEqual(fs.readFileSync(file), bytes);
  const backups = fs.readdirSync(directory).filter((name) => name.endsWith('.bak'));
  assert.equal(backups.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(directory, backups[0])), bytes);
  readJson(file, fallback);
  assert.equal(fs.readdirSync(directory).filter((name) => name.endsWith('.bak')).length, 1);
  writeJsonAtomic(file, fallback);
  assert.deepEqual(fs.readFileSync(path.join(directory, backups[0])), bytes);
});

test('profiles persist independently and never restore unsafe website tabs', (t) => {
  const directory = temporary(t);
  const store = createProfileStore(directory);
  assert.deepEqual(store.config, { activeProfile: 'default', profiles: [{ id: 'default', name: 'Personal' }] });
  store.config.profiles.push({ id: 'work', name: 'Work' });
  store.config.activeProfile = 'work';
  store.saveConfig();
  const saved = store.saveProfile('work', {
    bookmarks: [{ id: 'b1', title: 'Mail', url: 'https://mail.google.com' }, { url: 'javascript:bad' }],
    history: [{ title: 'Docs', url: 'https://docs.google.com/' }],
    downloads: [{ id: 'd1', filename: 'report.pdf', path: 'C:\\Downloads\\report.pdf' }],
    settings: { theme: 'dark' },
    session: { activeTabId: 'bad', tabs: [
      { id: 'good', title: 'Mail', url: 'https://mail.google.com' },
      { id: 'bad', url: 'file:///C:/secret' }, { id: 'credentials', url: 'https://a:b@example.com' },
      { id: 'search', url: 'an untrusted search query' },
    ] },
  });
  assert.equal(saved.session.tabs.length, 1);
  assert.equal(saved.session.activeTabId, 'good');
  assert.equal(saved.bookmarks.length, 1);
  assert.deepEqual(createProfileStore(directory).loadProfile('work'), saved);
  assert.equal(createProfileStore(directory).config.activeProfile, 'work');
  assert.equal(store.loadProfile('default').bookmarks.length, 0);
  assert.equal(store.loadProfile('default').settings.theme, 'system');
  const file = path.join(directory, 'profiles', 'work', 'browser.json');
  assert.equal(fs.existsSync(file), true);
});

test('unsafe IDs cannot read or write outside profile directories', (t) => {
  const store = createProfileStore(temporary(t));
  for (const id of ['../outside', '..', '.', 'a/b', 'a\\b', 'C:evil', '/absolute', '', null, 'a'.repeat(65)]) {
    assert.throws(() => store.loadProfile(id), /Invalid profile ID/);
    assert.throws(() => store.saveProfile(id, {}), /Invalid profile ID/);
  }
});

test('externally edited profile sessions are filtered on read, with legacy URL arrays supported', (t) => {
  const directory = temporary(t);
  const file = path.join(directory, 'profiles', 'default', 'browser.json');
  writeJsonAtomic(file, { session: { urls: ['https://example.com', 'data:bad', 'https://user@example.com'], active: 100 } });
  const session = createProfileStore(directory).loadProfile('default').session;
  assert.deepEqual(session.urls, ['https://example.com/']);
  assert.equal(session.active, 0);
});
