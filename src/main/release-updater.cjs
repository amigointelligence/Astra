'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const childProcess = require('node:child_process');

const API = 'https://api.github.com/repos/amigointelligence/Astra/releases/latest';
const RELEASES_URL = 'https://github.com/amigointelligence/Astra/releases';
const MANIFEST_NAME = 'astra-update.json';
const INSTALLER_NAME = 'Astra-Setup.exe';
const MAX_INSTALLER = 2 * 1024 * 1024 * 1024;
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const CDN_HOSTS = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);

function canonicalPayload(value) {
  return Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))), 'utf8');
}
function stableVersion(value) { return typeof value === 'string' && value.length <= 64 && STABLE.test(value); }
function isNewer(candidate, current) {
  if (!stableVersion(candidate) || typeof current !== 'string' || current.length > 128) return false;
  const currentMatch = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(current);
  if (!currentMatch) return false;
  const next = candidate.split('.').map(BigInt), old = currentMatch.slice(1, 4).map(BigInt);
  for (let i = 0; i < 3; i += 1) if (next[i] !== old[i]) return next[i] > old[i];
  return Boolean(currentMatch[4]);
}
function decodeBase64(value, expectedLength) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) throw new Error('Invalid signed release encoding.');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value || expectedLength !== undefined && bytes.length !== expectedLength) throw new Error('Invalid signed release encoding.');
  return bytes;
}
function validatePayload(value) {
  const keys = ['arch', 'file', 'platform', 'schema', 'sha512', 'size', 'version'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== keys.join(',')) throw new Error('Unsupported update manifest.');
  if (value.schema !== 1 || value.platform !== 'win32' || value.arch !== 'x64' || value.file !== INSTALLER_NAME || !stableVersion(value.version)) throw new Error('The update is not a stable Windows x64 Astra installer.');
  if (!Number.isSafeInteger(value.size) || value.size <= 0 || value.size > MAX_INSTALLER) throw new Error('Invalid update installer size.');
  decodeBase64(value.sha512, 64);
  return value;
}
function verifyEnvelope(envelope, publicKey) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || Object.keys(envelope).sort().join(',') !== 'payload,signature') throw new Error('Invalid signed update envelope.');
  const payloadBytes = decodeBase64(envelope.payload);
  if (!payloadBytes.length || payloadBytes.length > 48 * 1024) throw new Error('Invalid signed update payload size.');
  const signature = decodeBase64(envelope.signature, 64);
  if (!crypto.verify(null, payloadBytes, publicKey, signature)) throw new Error('The release signature is invalid. The update was blocked.');
  let payload;
  try { payload = JSON.parse(payloadBytes.toString('utf8')); } catch { throw new Error('Invalid signed update payload.'); }
  validatePayload(payload);
  if (!canonicalPayload(payload).equals(payloadBytes)) throw new Error('The signed update payload is not canonical.');
  return Object.freeze({ ...payload });
}
function releaseAssetURL(version, file) { return `${RELEASES_URL}/download/v${version}/${file}`; }

async function fetchFollowing(fetchImpl, initialURL, signal, accept) {
  let target = initialURL;
  const isAPI = initialURL === API;
  for (let redirect = 0; redirect <= 5; redirect += 1) {
    const url = new URL(target);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw new Error('An insecure update URL was blocked.');
    const allowed = isAPI ? target === API : target === initialURL || CDN_HOSTS.has(url.hostname);
    if (!allowed) throw new Error('An unexpected update download host was blocked.');
    const response = await fetchImpl(target, { redirect: 'manual', signal, headers: { Accept: accept, 'User-Agent': 'Astra-Windows-Updater', 'Accept-Encoding': 'identity' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel?.().catch(() => {});
      if (!location || redirect === 5) throw new Error('The update download redirected too many times.');
      target = new URL(location, target).href;
      continue;
    }
    if (response.status !== 200) { await response.body?.cancel?.().catch(() => {}); throw new Error(`The update service returned HTTP ${response.status}.`); }
    return response;
  }
  throw new Error('The update download redirected too many times.');
}
async function boundedJSON(response, maximum, signal) {
  const headerLength = response.headers.get('content-length');
  if (headerLength && (!/^\d+$/.test(headerLength) || Number(headerLength) > maximum)) throw new Error('The update response is too large.');
  let count = 0;
  const chunks = [];
  if (!response.body) throw new Error('The update service returned an empty response.');
  for await (const chunk of response.body) {
    if (signal.aborted) throw new Error('The update request was cancelled.');
    count += chunk.byteLength;
    if (count > maximum) throw new Error('The update response is too large.');
    chunks.push(Buffer.from(chunk));
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('The update service returned invalid JSON.'); }
}

function createReleaseUpdater({
  app, currentVersion = '0.0.0', publicKey, isPackaged = false,
  onState = () => {}, onAvailable = () => {},
  fetch: fetchImpl = globalThis.fetch, spawn = childProcess.spawn, timers = globalThis,
  downloadRoot, platform = process.platform, arch = process.arch,
} = {}) {
  let key;
  try {
    if (publicKey?.type === 'public') key = publicKey;
    else {
      if (typeof publicKey !== 'string' && !Buffer.isBuffer(publicKey)) throw new Error('A public PEM key is required.');
      const pem = publicKey.toString();
      if (!pem.includes('-----BEGIN PUBLIC KEY-----') || pem.includes('PRIVATE KEY')) throw new Error('A public PEM key is required.');
      key = crypto.createPublicKey(publicKey);
    }
    if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') key = undefined;
  } catch { key = undefined; }
  const enabled = Boolean(isPackaged && key && platform === 'win32' && arch === 'x64' && app && typeof fetchImpl === 'function');
  let disposed = false, selected, downloaded, checking, downloading, installing, startupTimer, pollTimer;
  const operations = new Set(), directories = new Map(), announced = new Set();
  let state = { status: enabled ? 'idle' : 'disabled', version: currentVersion, releasesUrl: RELEASES_URL,
    message: enabled ? 'Astra checks for signed updates while it is open.' : 'Automatic updates are unavailable in this development build.' };
  const getState = () => ({ ...state });
  const publish = patch => {
    if (!disposed) {
      state = { ...state, ...patch };
      try { onState(getState()); } catch { /* UI lifecycle does not affect update validation. */ }
    }
    return getState();
  };
  const fail = error => publish({ status: 'error', message: String(error?.message || 'The update failed. Please try again.').slice(0, 1000) });
  function operation(milliseconds) {
    const controller = new AbortController();
    const timeout = timers.setTimeout(() => controller.abort(), milliseconds);
    timeout?.unref?.();
    const op = { controller, stop() { controller.abort(); timers.clearTimeout(timeout); operations.delete(op); } };
    operations.add(op);
    return op;
  }
  async function ownedDirectory(directory) {
    const record = directories.get(directory);
    if (!record) throw new Error('The update directory is not owned by this updater.');
    const info = await fsp.lstat(directory);
    const real = await fsp.realpath(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || real !== record.real || info.ino !== record.ino || info.dev !== record.dev || path.dirname(directory) !== record.root || !path.basename(directory).startsWith('astra-update-')) throw new Error('The update directory changed unexpectedly.');
    return record;
  }
  async function removeDirectory(directory) {
    const record = directories.get(directory);
    if (!record || record.preserve) return;
    try { await ownedDirectory(directory); await fsp.rm(directory, { recursive: true, force: true }); } catch { /* Never delete a changed directory or an installer in use. */ }
    directories.delete(directory);
  }
  async function hashInstaller(file, payload, directory) {
    await ownedDirectory(directory);
    if (file !== path.join(directory, INSTALLER_NAME)) throw new Error('The update installer path changed.');
    const info = await fsp.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size !== payload.size || path.dirname(await fsp.realpath(file)) !== (await fsp.realpath(directory))) throw new Error('The update installer changed unexpectedly.');
    const hash = crypto.createHash('sha512');
    let size = 0;
    for await (const chunk of fs.createReadStream(file)) {
      if (disposed) throw new Error('The update was cancelled.');
      size += chunk.length;
      if (size > payload.size) throw new Error('The update installer size does not match its signature.');
      hash.update(chunk);
    }
    if (size !== payload.size || !crypto.timingSafeEqual(hash.digest(), decodeBase64(payload.sha512, 64))) throw new Error('The update installer checksum does not match its signed manifest.');
    const after = await fsp.lstat(file);
    if (!after.isFile() || after.isSymbolicLink() || after.nlink !== 1 || after.ino !== info.ino || after.dev !== info.dev || after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs) throw new Error('The installer changed during verification.');
    await ownedDirectory(directory);
  }
  async function check() {
    if (!enabled || disposed) return getState();
    if (checking) return checking;
    if (downloading || installing || state.status === 'ready') return getState();
    selected = undefined;
    publish({ status: 'checking', availableVersion: undefined, message: 'Checking for updates…' });
    checking = Promise.resolve().then(async () => {
      if (disposed) { checking = undefined; return getState(); }
      const op = operation(30_000);
      try {
        const response = await fetchFollowing(fetchImpl, API, op.controller.signal, 'application/vnd.github+json');
        const release = await boundedJSON(response, 512 * 1024, op.controller.signal);
        if (release?.draft !== false || release.prerelease !== false || typeof release.tag_name !== 'string' || !/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(release.tag_name) || release.tag_name.length > 65 || !Array.isArray(release.assets)) throw new Error('GitHub did not return a stable Astra release.');
        const version = release.tag_name.slice(1);
        if (!isNewer(version, currentVersion)) return publish({ status: 'current', message: 'Astra is up to date.' });
        const manifestURL = releaseAssetURL(version, MANIFEST_NAME), installerURL = releaseAssetURL(version, INSTALLER_NAME);
        for (const [name, url] of [[MANIFEST_NAME, manifestURL], [INSTALLER_NAME, installerURL]]) {
          const matches = release.assets.filter(asset => asset.name === name);
          if (matches.length !== 1 || matches[0].browser_download_url !== url) throw new Error('The release is missing the expected Windows update files.');
        }
        const manifestResponse = await fetchFollowing(fetchImpl, manifestURL, op.controller.signal, 'application/octet-stream');
        const envelope = await boundedJSON(manifestResponse, 64 * 1024, op.controller.signal);
        const payload = verifyEnvelope(envelope, key);
        if (payload.version !== version || !isNewer(payload.version, currentVersion)) throw new Error('The signed release version does not match the GitHub release.');
        if (disposed || op.controller.signal.aborted) throw new Error('The update request was cancelled.');
        selected = Object.freeze({ payload, installerURL });
        publish({ status: 'available', availableVersion: version, percent: 0, message: `Astra ${version} is available.` });
        if (!announced.has(version)) { announced.add(version); try { onAvailable(getState()); } catch {} }
      } catch (error) { selected = undefined; fail(error); }
      finally { op.stop(); checking = undefined; }
      return getState();
    });
    return checking;
  }
  async function download() {
    if (!enabled || disposed) return getState();
    if (downloading) return downloading;
    if (!selected || !['available', 'error'].includes(state.status)) throw new Error('Check for a signed update before downloading.');
    const release = selected;
    publish({ status: 'downloading', percent: 0, message: 'Downloading update…' });
    downloading = Promise.resolve().then(async () => {
      if (disposed) { downloading = undefined; return getState(); }
      const op = operation(15 * 60 * 1000);
      let directory, handle;
      try {
        const root = path.resolve(downloadRoot || app.getPath('temp'));
        const rootInfo = await fsp.stat(root);
        if (!rootInfo.isDirectory()) throw new Error('The update download folder is unavailable.');
        directory = await fsp.mkdtemp(path.join(root, 'astra-update-'));
        const info = await fsp.lstat(directory);
        directories.set(directory, { real: await fsp.realpath(directory), root, ino: info.ino, dev: info.dev, preserve: false });
        const partial = path.join(directory, INSTALLER_NAME + '.part'), file = path.join(directory, INSTALLER_NAME);
        handle = await fsp.open(partial, 'wx', 0o600);
        const response = await fetchFollowing(fetchImpl, release.installerURL, op.controller.signal, 'application/octet-stream');
        const contentLength = response.headers.get('content-length');
        if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) !== release.payload.size)) throw new Error('The installer download size differs from its signed manifest.');
        if (!response.body) throw new Error('The installer download was empty.');
        let size = 0;
        const hash = crypto.createHash('sha512');
        for await (const chunk of response.body) {
          if (disposed || op.controller.signal.aborted) throw new Error('The update download was cancelled.');
          size += chunk.byteLength;
          if (size > release.payload.size) throw new Error('The installer download exceeds its signed size.');
          hash.update(chunk);
          await handle.writeFile(chunk);
          const percent = Math.min(99, size / release.payload.size * 100);
          publish({ status: 'downloading', percent, message: `Downloading update… ${Math.floor(percent)}%` });
        }
        if (size !== release.payload.size || !crypto.timingSafeEqual(hash.digest(), decodeBase64(release.payload.sha512, 64))) throw new Error('The installer download does not match its signed checksum.');
        await handle.sync(); await handle.close(); handle = undefined;
        await ownedDirectory(directory);
        if (disposed || op.controller.signal.aborted) throw new Error('The update download was cancelled.');
        await fsp.rename(partial, file);
        await hashInstaller(file, release.payload, directory);
        if (disposed || op.controller.signal.aborted) throw new Error('The update download was cancelled.');
        downloaded = { file, directory, payload: release.payload };
        publish({ status: 'ready', percent: 100, message: 'Update verified. Restart Astra to install it.' });
      } catch (error) {
        try { await handle?.close(); } catch {}
        if (directory) await removeDirectory(directory);
        downloaded = undefined;
        fail(error);
      } finally { op.stop(); downloading = undefined; }
      return getState();
    });
    return downloading;
  }
  async function install() {
    if (!enabled || disposed) return getState();
    if (installing) return installing;
    if (state.status !== 'ready' || !downloaded) throw new Error('Download and verify the update before restarting.');
    const update = downloaded;
    publish({ status: 'installing', message: 'Verifying the update before restarting…' });
    installing = Promise.resolve().then(async () => {
      if (disposed) { installing = undefined; return getState(); }
      try {
        await hashInstaller(update.file, update.payload, update.directory);
        if (disposed) throw new Error('The update was cancelled.');
        const child = spawn(update.file, ['/S', '--force-run'], { detached: true, windowsHide: true, stdio: 'ignore', shell: false, cwd: update.directory });
        await new Promise((resolve, reject) => {
          const spawned = () => { child.removeListener('error', errored); resolve(); };
          const errored = error => { child.removeListener('spawn', spawned); reject(error); };
          child.once('spawn', spawned); child.once('error', errored);
        });
        const record = directories.get(update.directory);
        if (record) record.preserve = true;
        child.unref?.();
        publish({ status: 'installing', message: 'Installing the update. Astra will reopen shortly.' });
        if (!disposed) app.quit();
      } catch (error) {
        downloaded = undefined;
        await removeDirectory(update.directory);
        fail(error);
      } finally { installing = undefined; }
      return getState();
    });
    return installing;
  }
  async function dispose() {
    if (disposed) return;
    disposed = true;
    if (startupTimer !== undefined) timers.clearTimeout(startupTimer);
    if (pollTimer !== undefined) timers.clearInterval(pollTimer);
    for (const op of operations) { op.controller.abort(); op.stop(); }
    await Promise.allSettled([checking, downloading, installing].filter(Boolean));
    await Promise.all([...directories.keys()].map(removeDirectory));
  }
  if (enabled) {
    startupTimer = timers.setTimeout(() => void check(), 5_000);
    pollTimer = timers.setInterval(() => void check(), 4 * 60 * 60 * 1000);
    startupTimer?.unref?.(); pollTimer?.unref?.();
  }
  return Object.freeze({ getState, check, download, install, dispose });
}

module.exports = { createReleaseUpdater, canonicalPayload, validatePayload, verifyEnvelope, isNewer };
