'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { createReleaseUpdater, canonicalPayload, verifyEnvelope, isNewer } = require('../src/main/release-updater.cjs');
const { signUpdate } = require('../scripts/sign-update.cjs');
const API = 'https://api.github.com/repos/amigointelligence/Astra/releases/latest';
const base = version => `https://github.com/amigointelligence/Astra/releases/download/v${version}/`;
const keys = crypto.generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
const bytes = Buffer.from('Astra installer test bytes — not executable');
function payload(patch = {}) {
  return { schema: 1, version: '2.1.0', platform: 'win32', arch: 'x64', file: 'Astra-Setup.exe', sha512: crypto.createHash('sha512').update(bytes).digest('base64'), size: bytes.length, ...patch };
}
function envelope(value = payload(), privateKey = keys.privateKey) {
  const content = canonicalPayload(value);
  return { payload: content.toString('base64'), signature: crypto.sign(null, content, privateKey).toString('base64') };
}
function release(version = '2.1.0') {
  return { tag_name: `v${version}`, draft: false, prerelease: false, assets: [
    { name: 'astra-update.json', browser_download_url: base(version) + 'astra-update.json' },
    { name: 'Astra-Setup.exe', browser_download_url: base(version) + 'Astra-Setup.exe' },
  ] };
}
function json(value) { return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }); }

async function fixture(t, options = {}) {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'astra-release-test-'));
  const calls = [], spawned = [], states = [], notices = [];
  let quits = 0;
  const fetchImpl = options.fetch || (async (url, request) => {
    calls.push({ url, request });
    if (url === API) return json(options.release || release());
    if (url === base('2.1.0') + 'astra-update.json') return json(options.envelope || envelope());
    if (url === base('2.1.0') + 'Astra-Setup.exe') return new Response(options.bytes || bytes);
    throw new Error('Unexpected URL ' + url);
  });
  const app = { getPath: () => root, quit() { quits += 1; } };
  const updater = createReleaseUpdater({
    app, currentVersion: '2.0.0', publicKey, isPackaged: true, platform: 'win32', arch: 'x64',
    onState: state => states.push(state), onAvailable: state => notices.push(state.availableVersion),
    fetch: fetchImpl,
    spawn(file, args, settings) {
      const child = new EventEmitter(); child.unref = () => {};
      spawned.push({ file, args, settings });
      queueMicrotask(() => child.emit(options.spawnError ? 'error' : 'spawn', options.spawnError));
      return child;
    }, ...options.controller,
  });
  t.after(async () => {
    await updater.dispose();
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('astra-release-test-'));
    await fs.promises.rm(root, { recursive: true, force: true });
  });
  return { root, updater, calls, spawned, states, notices, get quits() { return quits; } };
}

test('signed stable release requires explicit download and restart; installer arguments are fixed', async t => {
  const f = await fixture(t);
  assert.equal((await f.updater.check()).status, 'available');
  assert.equal(f.spawned.length, 0); assert.equal(f.quits, 0);
  await assert.rejects(f.updater.install(), /Download and verify/);
  assert.equal((await f.updater.download()).status, 'ready');
  assert.equal(f.spawned.length, 0); assert.equal(f.quits, 0);
  assert.deepEqual(await fs.promises.readFile(path.join(f.root, (await fs.promises.readdir(f.root))[0], 'Astra-Setup.exe')), bytes);
  assert.equal((await f.updater.install()).status, 'installing');
  assert.equal(f.quits, 1);
  assert.deepEqual(f.spawned[0].args, ['/S', '--force-run']);
  assert.equal(f.spawned[0].settings.shell, false);
  assert.equal(f.spawned[0].settings.windowsHide, true);
  assert.equal(f.spawned[0].settings.detached, true);
});

test('forged signature and wrong signing key cannot select an update', async t => {
  const forged = envelope(); forged.signature = Buffer.alloc(64).toString('base64');
  const other = crypto.generateKeyPairSync('ed25519');
  for (const bad of [forged, envelope(payload(), other.privateKey)]) {
    const f = await fixture(t, { envelope: bad });
    assert.equal((await f.updater.check()).status, 'error');
    await assert.rejects(f.updater.download(), /signed update/);
    assert.equal(f.spawned.length, 0);
  }
});

test('payload mutation, noncanonical payload, unknown schema and foreign platform are rejected', () => {
  const mutated = envelope(); mutated.payload = canonicalPayload(payload({ size: bytes.length + 1 })).toString('base64');
  assert.throws(() => verifyEnvelope(mutated, keys.publicKey), /signature/);
  const noncanonical = Buffer.from(JSON.stringify(payload()));
  assert.throws(() => verifyEnvelope({ payload: noncanonical.toString('base64'), signature: crypto.sign(null, noncanonical, keys.privateKey).toString('base64') }, keys.publicKey), /canonical/);
  for (const patch of [{ schema: 2 }, { platform: 'darwin' }, { arch: 'arm64' }, { file: 'other.exe' }, { extra: true }, { size: -1 }, { size: 3 * 1024 ** 3 }, { sha512: 'bad' }]) {
    assert.throws(() => verifyEnvelope(envelope(payload(patch)), keys.publicKey));
  }
});

test('release tag, asset filename and installer URL are bound to the signed version', async t => {
  const wrongURL = release(); wrongURL.assets[1].browser_download_url = 'https://attacker.invalid/Astra-Setup.exe';
  const duplicate = release(); duplicate.assets.push({ ...duplicate.assets[1] });
  for (const options of [{ release: wrongURL }, { release: duplicate }, { envelope: envelope(payload({ version: '2.2.0' })) }]) {
    const f = await fixture(t, options);
    assert.equal((await f.updater.check()).status, 'error');
    await assert.rejects(f.updater.download(), /signed update/);
  }
});

test('prerelease and draft GitHub entries are not accepted', async t => {
  for (const patch of [{ prerelease: true }, { draft: true }, { tag_name: 'v2.1.0-beta.1' }, { tag_name: '2.1.0' }]) {
    const f = await fixture(t, { release: { ...release(), ...patch } });
    assert.equal((await f.updater.check()).status, 'error');
  }
});

test('version comparison rejects downgrade and permits stable upgrade from same-base beta', () => {
  assert.equal(isNewer('2.0.0', '2.0.0-beta.1'), true);
  assert.equal(isNewer('2.0.0', '2.0.0'), false);
  assert.equal(isNewer('1.9.9', '2.0.0-beta.1'), false);
  assert.equal(isNewer('10.0.0', '9.9.9'), true);
  assert.equal(isNewer('2.1.0-beta.1', '2.0.0'), false);
});

test('current stable version does not download a manifest or installer', async t => {
  const f = await fixture(t, { controller: { currentVersion: '2.1.0' } });
  assert.equal((await f.updater.check()).status, 'current');
  assert.equal(f.calls.length, 1);
  assert.deepEqual(await fs.promises.readdir(f.root), []);
});

test('download hash or size mismatch removes the partial download and cannot install', async t => {
  for (const badBytes of [Buffer.from('wrong bytes'), Buffer.alloc(bytes.length), Buffer.alloc(bytes.length + 1)]) {
    const f = await fixture(t, { bytes: badBytes });
    await f.updater.check();
    assert.equal((await f.updater.download()).status, 'error');
    assert.deepEqual(await fs.promises.readdir(f.root), []);
    await assert.rejects(f.updater.install(), /Download and verify/);
    assert.equal(f.quits, 0);
  }
});

test('tampering after ready is caught by the pre-install checksum', async t => {
  const f = await fixture(t);
  await f.updater.check(); await f.updater.download();
  const directory = path.join(f.root, (await fs.promises.readdir(f.root))[0]);
  await fs.promises.writeFile(path.join(directory, 'Astra-Setup.exe'), Buffer.alloc(bytes.length));
  assert.equal((await f.updater.install()).status, 'error');
  assert.equal(f.spawned.length, 0); assert.equal(f.quits, 0);
  assert.deepEqual(await fs.promises.readdir(f.root), []);
});

test('failed installer spawn leaves Astra running', async t => {
  const f = await fixture(t, { spawnError: new Error('Access denied') });
  await f.updater.check(); await f.updater.download();
  assert.equal((await f.updater.install()).status, 'error');
  assert.equal(f.quits, 0);
  assert.deepEqual(await fs.promises.readdir(f.root), []);
});

test('HTTPS downgrade or foreign redirect host is rejected', async t => {
  for (const redirect of ['http://release-assets.githubusercontent.com/file', 'https://attacker.invalid/file', 'https://github.com/attacker/repo/file']) {
    const f = await fixture(t, { fetch: async url => url === API ? json(release()) : new Response('', { status: 302, headers: { location: redirect } }) });
    assert.equal((await f.updater.check()).status, 'error');
  }
});

test('expected GitHub CDN redirect is followed but still requires the signed manifest', async t => {
  const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/test?token=opaque';
  const f = await fixture(t, { fetch: async (url, options) => {
    assert.equal(options.redirect, 'manual');
    if (url === API) return json(release());
    if (url.endsWith('astra-update.json')) return new Response('', { status: 302, headers: { location: cdn } });
    if (url === cdn) return json(envelope());
    throw new Error('Unexpected request');
  } });
  assert.equal((await f.updater.check()).status, 'available');
});

test('oversized or invalid manifest responses fail before download', async t => {
  for (const content of ['x'.repeat(64 * 1024 + 1), '{broken']) {
    const f = await fixture(t, { fetch: async url => url === API ? json(release()) : new Response(content) });
    assert.equal((await f.updater.check()).status, 'error');
    assert.deepEqual(await fs.promises.readdir(f.root), []);
  }
});

test('chunked download is streamed correctly and notifications are deduplicated', async t => {
  const f = await fixture(t, { fetch: async url => {
    if (url === API) return json(release());
    if (url.endsWith('astra-update.json')) return json(envelope());
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(bytes.subarray(0, 5)); controller.enqueue(bytes.subarray(5, 17)); controller.enqueue(bytes.subarray(17)); controller.close(); } }));
  } });
  await Promise.all([f.updater.check(), f.updater.check()]);
  await f.updater.check();
  assert.deepEqual(f.notices, ['2.1.0']);
  await Promise.all([f.updater.download(), f.updater.download()]);
  assert.equal(f.updater.getState().status, 'ready');
  assert.ok(f.states.some(state => state.status === 'downloading' && state.percent > 0));
});

test('dispose aborts an active download and removes its partial file', async t => {
  let began;
  const started = new Promise(resolve => { began = resolve; });
  const f = await fixture(t, { fetch: async (url, options) => {
    if (url === API) return json(release());
    if (url.endsWith('astra-update.json')) return json(envelope());
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 5));
        options.signal.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true });
        began();
      },
    }));
  } });
  await f.updater.check();
  const pending = f.updater.download();
  await started;
  await f.updater.dispose(); await pending;
  assert.deepEqual(await fs.promises.readdir(f.root), []);
  assert.equal(f.quits, 0);
});

test('development or missing/foreign public key disables all network and installation', async t => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  for (const controller of [{ isPackaged: false }, { publicKey: '' }, { publicKey: rsa.publicKey }, { publicKey: keys.privateKey }]) {
    const f = await fixture(t, { controller });
    assert.equal(f.updater.getState().status, 'disabled');
    await f.updater.check(); await f.updater.download(); await f.updater.install();
    assert.equal(f.calls.length, 0); assert.equal(f.spawned.length, 0);
  }
});

test('signing helper creates a verifiable envelope without overwriting existing output', async t => {
  const f = await fixture(t);
  const keyFile = path.join(f.root, 'private.pem'), installer = path.join(f.root, 'Astra-Setup.exe'), out = path.join(f.root, 'astra-update.json');
  await fs.promises.writeFile(keyFile, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  await fs.promises.writeFile(installer, bytes);
  await signUpdate({ key: keyFile, installer, version: '2.1.0', out });
  const verified = verifyEnvelope(JSON.parse(await fs.promises.readFile(out, 'utf8')), keys.publicKey);
  assert.equal(verified.size, bytes.length); assert.equal(verified.version, '2.1.0');
  await assert.rejects(signUpdate({ key: keyFile, installer, version: '2.1.0', out }), { code: 'EEXIST' });
  await assert.rejects(signUpdate({ key: keyFile, installer, version: '2.1.0-beta.1', out: path.join(f.root, 'invalid.json') }));
});
