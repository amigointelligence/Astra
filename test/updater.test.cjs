'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdateController, createWindowsSignatureVerifier, validateUpdateConfig } = require('../src/main/updater.cjs');

const config = () => ({ provider: 'github', owner: 'amigointelligence', repo: 'Astra', publisherName: ['Test Publisher'] });
class FakeUpdater extends EventEmitter {
  constructor() { super(); this.checks = 0; this.downloads = 0; this.installs = []; }
  async checkForUpdates() { this.checks += 1; this.emit('update-available', { version: '2.1.0' }); }
  async downloadUpdate() {
    this.downloads += 1;
    this.emit('download-progress', { percent: 52.6 });
    this.emit('update-downloaded', { version: '2.1.0' });
  }
  quitAndInstall(...args) { this.installs.push(args); }
}

function fixture(overrides = {}) {
  const updater = new FakeUpdater();
  const callbacks = new Map();
  const cleared = [];
  const states = [];
  let nextId = 0;
  const timers = {
    setTimeout(fn, delay) { callbacks.set(++nextId, { fn, delay, type: 'timeout' }); return nextId; },
    setInterval(fn, delay) { callbacks.set(++nextId, { fn, delay, type: 'interval' }); return nextId; },
    clearTimeout(id) { cleared.push(id); callbacks.delete(id); },
    clearInterval(id) { cleared.push(id); callbacks.delete(id); },
  };
  const controller = createUpdateController({
    autoUpdater: updater, isPackaged: true, releaseConfigured: true,
    publisherName: 'Test Publisher', currentVersion: '2.0.0', platform: 'win32',
    loadUpdateConfig: config, timers, onState: state => states.push(state),
    logger: { warn() {}, info() {}, error() {} }, ...overrides,
  });
  return { updater, controller, callbacks, cleared, states };
}

test('signed release checks first; download and restart require separate user actions', async () => {
  const { updater, controller, states } = fixture();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowPrerelease, false);
  assert.equal(updater.allowDowngrade, false);
  assert.equal(updater.disableWebInstaller, true);
  assert.equal(updater.checks, 0);
  await controller.check();
  assert.equal(controller.getState().status, 'available');
  assert.equal(updater.downloads, 0);
  assert.throws(() => controller.install(), /Download and verify/);
  await controller.download();
  assert.equal(controller.getState().status, 'ready');
  assert.equal(updater.installs.length, 0);
  assert.ok(states.some(state => state.status === 'downloading' && state.percent === 52.6));
  controller.install();
  assert.deepEqual(updater.installs, [[false, true]]);
  assert.equal(controller.getState().status, 'installing');
  controller.dispose();
});

test('preview/development/unsigned configuration cannot check, download or install', async () => {
  for (const override of [
    { isPackaged: false }, { releaseConfigured: false }, { publisherName: '' },
    { platform: 'linux' }, { loadUpdateConfig: () => { throw new Error('missing'); } },
    { loadUpdateConfig: () => ({ ...config(), publisherName: 'Other Publisher' }) },
    { loadUpdateConfig: () => ({ ...config(), verifyUpdateCodeSignature: false }) },
    { loadUpdateConfig: () => ({ ...config(), repo: 'Other' }) },
  ]) {
    const { updater, controller, callbacks } = fixture(override);
    assert.equal(controller.getState().status, 'disabled');
    await controller.check(); await controller.download(); controller.install();
    assert.equal(updater.checks, 0); assert.equal(updater.downloads, 0); assert.equal(updater.installs.length, 0);
    assert.equal(callbacks.size, 0);
    controller.dispose();
  }
});

test('only public HTTPS GitHub stable Astra feed with the expected signer is accepted', () => {
  assert.equal(validateUpdateConfig(config(), 'Test Publisher'), true);
  for (const patch of [
    { provider: 'generic' }, { owner: 'attacker' }, { protocol: 'http' }, { private: true },
    { host: 'github.attacker.invalid' }, { channel: 'beta' }, { publisherName: [] },
    { publisherName: ['Test Publisher', 'Attacker'] }, { verifyUpdateCodeSignature: false },
  ]) assert.equal(validateUpdateConfig({ ...config(), ...patch }, 'Test Publisher'), false);
});

test('checks are deduplicated and a failed synchronous check can be retried', async () => {
  const { updater, controller } = fixture();
  updater.checkForUpdates = () => { updater.checks += 1; throw new Error('offline'); };
  await Promise.all([controller.check(), controller.check()]);
  assert.equal(updater.checks, 1);
  assert.equal(controller.getState().status, 'error');
  await controller.check();
  assert.equal(updater.checks, 2);
  controller.dispose();
});

test('failed download supports retry but cannot install until verification succeeds', async () => {
  const { updater, controller } = fixture();
  await controller.check();
  updater.downloadUpdate = () => { throw new Error('Download signature rejected'); };
  await controller.download();
  assert.equal(controller.getState().status, 'error');
  assert.throws(() => controller.install(), /Download and verify/);
  updater.downloadUpdate = FakeUpdater.prototype.downloadUpdate;
  await controller.download();
  assert.equal(controller.getState().status, 'ready');
  controller.dispose();
});

test('prerelease, equal, lower and invalid release versions cannot be selected', async () => {
  const { updater, controller } = fixture();
  for (const version of ['2.1.0-beta.1', '2.0.0', '1.9.9', '2.0', '01.0.0', '<script>']) {
    updater.emit('update-available', { version });
    assert.equal(controller.getState().status, 'error');
    await assert.rejects(controller.download(), /Check for an available update/);
  }
  updater.emit('update-available', { version: '10.0.0' });
  assert.equal(controller.getState().availableVersion, '10.0.0');
  controller.dispose();
});

test('unsolicited or mismatched download events never enable restart', async () => {
  const { updater, controller } = fixture();
  updater.emit('update-downloaded', { version: '2.1.0' });
  assert.equal(controller.getState().status, 'idle');
  await controller.check();
  updater.downloadUpdate = async () => updater.emit('update-downloaded', { version: '3.0.0' });
  await controller.download();
  assert.equal(controller.getState().status, 'error');
  assert.throws(() => controller.install(), /Download and verify/);
  controller.dispose();
});

test('startup and four-hour checks stop when controller is disposed', () => {
  const { updater, controller, callbacks, cleared } = fixture();
  assert.deepEqual([...callbacks.values()].map(item => item.delay), [5_000, 4 * 60 * 60 * 1000]);
  assert.ok(updater.listenerCount('update-available') > 0);
  controller.dispose(); controller.dispose();
  assert.equal(callbacks.size, 0);
  assert.equal(cleared.length, 2);
  assert.equal(updater.listenerCount('update-available'), 0);
});

test('state snapshots cannot mutate updater state; callback exceptions cannot break updates', async () => {
  const { controller } = fixture({ onState() { throw new Error('UI destroyed'); } });
  const copy = controller.getState(); copy.status = 'ready';
  assert.equal(controller.getState().status, 'idle');
  await controller.check();
  assert.equal(controller.getState().status, 'available');
  controller.dispose();
});

test('update notification is shown once per version per running session', async () => {
  const notifications = [];
  const { updater, controller } = fixture({ onAvailable: state => notifications.push(state.availableVersion) });
  await controller.check(); await controller.check();
  updater.emit('update-available', { version: '2.2.0' });
  assert.deepEqual(notifications, ['2.1.0', '2.2.0']);
  controller.dispose();
});

const updateFile = "C:\\Users\\lucas\\Temp\\update '; calc; '.exe";
function validSignature() {
  return { Status: 0, SignatureType: 'Authenticode', Path: updateFile, Subject: 'CN=Test Publisher, O=Test', SimpleName: 'Test Publisher' };
}

test('signature check uses a static command and environment path, with no command shell', async () => {
  let call;
  const verifier = createWindowsSignatureVerifier({
    run(executable, args, options, callback) {
      call = { executable, args, options };
      callback(null, JSON.stringify(validSignature()), '');
    },
  });
  assert.equal(await verifier(['Test Publisher'], updateFile), null);
  assert.equal(call.options.shell, false);
  assert.equal(call.options.windowsHide, true);
  assert.equal(call.options.env.ASTRA_UPDATE_FILE, updateFile);
  assert.equal(call.args.some(arg => arg.includes(updateFile)), false);
  assert.match(call.executable, /WindowsPowerShell\\v1\.0\\powershell\.exe$/);
});

test('unsigned, untrusted, wrong publisher, wrong file and catalog signatures fail closed', async () => {
  for (const patch of [
    { Status: 2 }, { Status: 1 }, { SimpleName: 'Attacker' },
    { Path: 'C:\\other.exe' }, { SignatureType: 'Catalog' }, { Path: null },
  ]) {
    const verifier = createWindowsSignatureVerifier({ run(_exe, _args, _opts, callback) { callback(null, JSON.stringify({ ...validSignature(), ...patch }), ''); } });
    assert.equal(typeof await verifier(['Test Publisher'], updateFile), 'string');
  }
});

test('missing verifier, PowerShell error, stderr, malformed output and missing signer fail closed', async () => {
  for (const response of [[new Error('blocked'), '', ''], [null, '{}', 'warning'], [null, 'not JSON', '']]) {
    const verifier = createWindowsSignatureVerifier({ run(_exe, _args, _opts, callback) { callback(...response); } });
    assert.equal(typeof await verifier(['Test Publisher'], updateFile), 'string');
  }
  const verifier = createWindowsSignatureVerifier({ run() { assert.fail('No process should run without expected signer'); } });
  assert.equal(typeof await verifier([], updateFile), 'string');
});

test('strict signature hook ignores a feed-supplied alternate publisher', async () => {
  let received;
  const { updater, controller } = fixture({ verifySignature: async (publishers, file) => { received = { publishers, file }; return null; } });
  await updater.verifyUpdateCodeSignature(['Attacker'], updateFile);
  assert.deepEqual(received, { publishers: ['Test Publisher'], file: updateFile });
  controller.dispose();
});
