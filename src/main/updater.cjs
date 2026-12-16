'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const FOUR_HOURS = 4 * 60 * 60 * 1000;
const RELEASES_URL = 'https://github.com/amigointelligence/Astra/releases';
const SIGNATURE_COMMAND = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  '$sig = Get-AuthenticodeSignature -LiteralPath $env:ASTRA_UPDATE_FILE -ErrorAction Stop',
  "$name = if ($sig.SignerCertificate) { $sig.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) } else { '' }",
  '[pscustomobject]@{Status=[int]$sig.Status; Path=$sig.Path; SignatureType=[string]$sig.SignatureType; Subject=$sig.SignerCertificate.Subject; SimpleName=$name} | ConvertTo-Json -Compress',
].join('; ');

function names(value) {
  return (Array.isArray(value) ? value : [value])
    .filter(v => typeof v === 'string' && v.trim())
    .map(v => v.trim());
}

function validateUpdateConfig(config, expectedPublisher) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
  const expected = names(expectedPublisher);
  const configured = names(config.publisherName);
  return config.provider === 'github'
    && config.owner === 'amigointelligence'
    && config.repo === 'Astra'
    && (!config.host || config.host === 'github.com')
    && (!config.channel || config.channel === 'latest')
    && config.protocol !== 'http'
    && config.private !== true
    && config.verifyUpdateCodeSignature !== false
    && expected.length > 0
    && configured.length === expected.length
    && configured.every(publisher => expected.includes(publisher));
}

function loadPackagedUpdateConfig(resourcesPath) {
  // A direct js-yaml dependency is intentional: the updater's private APIs are not used.
  const { load } = require('js-yaml');
  const raw = fs.readFileSync(path.join(resourcesPath, 'app-update.yml'), 'utf8');
  if (Buffer.byteLength(raw, 'utf8') > 64 * 1024) throw new Error('Update configuration is too large.');
  return load(raw);
}

function sameWindowsPath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  return path.win32.resolve(left).toLowerCase() === path.win32.resolve(right).toLowerCase();
}

function newerStableVersion(candidate, current) {
  const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z.-]+)?$/;
  if (typeof candidate !== 'string' || candidate.length > 64 || !stable.test(candidate)) return false;
  const next = candidate.split('+')[0].split('.').map(BigInt);
  const present = String(current).split(/[+-]/)[0].split('.');
  if (present.length !== 3 || present.some(part => !/^\d+$/.test(part))) return false;
  const old = present.map(BigInt);
  for (let index = 0; index < 3; index += 1) {
    if (next[index] !== old[index]) return next[index] > old[index];
  }
  return false;
}

/** Fail closed when Windows cannot verify an embedded installer signature. */
function createWindowsSignatureVerifier({ run = execFile, systemRoot = process.env.SystemRoot || 'C:\\Windows' } = {}) {
  return (publishers, updateFile) => new Promise(resolve => {
    const expected = names(publishers);
    if (!expected.length || typeof updateFile !== 'string' || !/\.exe$/i.test(updateFile)) {
      resolve('A signed Windows installer and a configured publisher are required.');
      return;
    }
    // The command is constant. The file path is passed as an environment value, never shell text.
    const executable = path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const options = {
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 128 * 1024,
      encoding: 'utf8',
      shell: false,
      env: { ...process.env, ASTRA_UPDATE_FILE: updateFile },
    };
    run(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SIGNATURE_COMMAND], options, (error, stdout, stderr) => {
      if (error || String(stderr || '').trim()) {
        resolve('Windows could not verify the update signature. Installation was blocked.');
        return;
      }
      try {
        const result = JSON.parse(String(stdout).replace(/^\uFEFF/, '').trim());
        if (result.Status !== 0 || result.SignatureType !== 'Authenticode' || !sameWindowsPath(result.Path, updateFile)) {
          resolve('The update has no valid embedded signature for this installer.');
          return;
        }
        const matches = expected.some(publisher => publisher.includes('=')
          ? publisher === result.Subject
          : publisher === result.SimpleName);
        resolve(matches ? null : 'The update publisher does not match Astra’s configured publisher.');
      } catch {
        resolve('Windows returned an unreadable signature result. Installation was blocked.');
      }
    });
  });
}

/**
 * Explicitly controlled NSIS updater. Import this file in the trusted Electron main process only.
 * In production, releaseConfigured must come from the signed release build configuration.
 */
function createUpdateController({
  autoUpdater,
  isPackaged = false,
  releaseConfigured = false,
  publisherName,
  currentVersion = '0.0.0',
  resourcesPath = process.resourcesPath,
  platform = process.platform,
  onState = () => {},
  onAvailable = () => {},
  logger = console,
  timers = globalThis,
  loadUpdateConfig = () => loadPackagedUpdateConfig(resourcesPath),
  verifySignature = createWindowsSignatureVerifier(),
} = {}) {
  let disposed = false;
  let inFlightCheck = null;
  let inFlightDownload = null;
  let downloadRequested = false;
  let startupTimer;
  let pollTimer;
  const listeners = [];
  const notifiedVersions = new Set();
  let configValid = false;

  if (isPackaged && releaseConfigured && platform === 'win32' && names(publisherName).length) {
    try { configValid = validateUpdateConfig(loadUpdateConfig(), publisherName); } catch { /* preview stays disabled */ }
  }
  const enabled = Boolean(configValid && autoUpdater);
  let state = {
    status: enabled ? 'idle' : 'disabled',
    version: currentVersion,
    message: enabled ? 'Updates are checked automatically while Astra is open.'
      : 'Automatic updates are unavailable in this preview. A signed release build is required.',
    releasesUrl: RELEASES_URL,
  };

  const getState = () => ({ ...state });
  const publish = patch => {
    if (disposed) return getState();
    state = { ...state, ...patch };
    try { onState(getState()); } catch (error) { logger.warn?.('Update state listener failed.', error?.message); }
    return getState();
  };
  const failed = error => publish({
    status: 'error',
    message: String(error?.message || 'The update could not be completed. Please try again.').slice(0, 1000),
  });
  const listen = (event, handler) => {
    autoUpdater.on(event, handler);
    listeners.push([event, handler]);
  };

  if (enabled) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.disableWebInstaller = true;
    autoUpdater.logger = logger;
    // v6's hook is verifyUpdateCodeSignature; v7 renames it. Neither may fail open.
    const strictVerify = (_providerPublishers, file) => verifySignature(names(publisherName), file);
    if ('verifyUpdateFileAuthenticodeSignature' in autoUpdater) autoUpdater.verifyUpdateFileAuthenticodeSignature = strictVerify;
    else autoUpdater.verifyUpdateCodeSignature = strictVerify;
    if ('crossOriginHeaders' in autoUpdater) autoUpdater.crossOriginHeaders = () => [];

    listen('checking-for-update', () => {
      if (!downloadRequested && state.status !== 'ready') publish({ status: 'checking', message: 'Checking for updates…' });
    });
    listen('update-available', info => {
      if (downloadRequested || state.status === 'ready') return;
      if (!newerStableVersion(info?.version, currentVersion)) {
        publish({ availableVersion: undefined });
        failed(new Error('The release must be a newer stable version of Astra.'));
        return;
      }
      publish({ status: 'available', availableVersion: info.version, percent: 0, message: `Astra ${info.version} is available.` });
      if (!notifiedVersions.has(info.version)) {
        notifiedVersions.add(info.version);
        try { onAvailable(getState()); } catch (error) { logger.warn?.('Update notification failed.', error?.message); }
      }
    });
    listen('update-not-available', () => {
      if (!downloadRequested && state.status !== 'ready') publish({ status: 'current', availableVersion: undefined, message: 'Astra is up to date.' });
    });
    listen('download-progress', progress => {
      if (!downloadRequested) return;
      const percent = Math.min(100, Math.max(0, Number(progress?.percent) || 0));
      publish({ status: 'downloading', percent, message: `Downloading update… ${Math.floor(percent)}%` });
    });
    listen('update-downloaded', info => {
      if (!downloadRequested || info?.version !== state.availableVersion) {
        if (downloadRequested) failed(new Error('The downloaded update does not match the selected release.'));
        return;
      }
      publish({ status: 'ready', percent: 100, message: 'Update downloaded. Restart Astra to install it.' });
    });
    listen('error', failed);
  }

  async function check() {
    if (disposed || !enabled) return getState();
    if (inFlightCheck) return inFlightCheck;
    if (downloadRequested || state.status === 'ready' || state.status === 'installing') return getState();
    publish({ status: 'checking', message: 'Checking for updates…' });
    inFlightCheck = Promise.resolve().then(async () => {
      try { await autoUpdater.checkForUpdates(); } catch (error) { failed(error); }
      finally { inFlightCheck = null; }
      return getState();
    });
    return inFlightCheck;
  }

  async function download() {
    if (disposed || !enabled) return getState();
    if (inFlightDownload) return inFlightDownload;
    if (!state.availableVersion || !['available', 'error'].includes(state.status)) {
      throw new Error('Check for an available update before downloading.');
    }
    downloadRequested = true;
    publish({ status: 'downloading', percent: 0, message: 'Downloading update…' });
    inFlightDownload = Promise.resolve().then(async () => {
      try { await autoUpdater.downloadUpdate(); } catch (error) { failed(error); }
      finally { inFlightDownload = null; downloadRequested = false; }
      return getState();
    });
    return inFlightDownload;
  }

  function install() {
    if (disposed || !enabled) return getState();
    if (state.status !== 'ready') throw new Error('Download and verify the update before restarting.');
    publish({ status: 'installing', message: 'Closing Astra to install the update…' });
    try { autoUpdater.quitAndInstall(false, true); } catch (error) { failed(error); }
    return getState();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (startupTimer !== undefined) timers.clearTimeout(startupTimer);
    if (pollTimer !== undefined) timers.clearInterval(pollTimer);
    for (const [event, handler] of listeners) autoUpdater.removeListener(event, handler);
  }

  if (enabled) {
    startupTimer = timers.setTimeout(() => void check(), 5_000);
    pollTimer = timers.setInterval(() => void check(), FOUR_HOURS);
    startupTimer?.unref?.();
    pollTimer?.unref?.();
  }
  return Object.freeze({ getState, check, download, install, dispose });
}

module.exports = { createUpdateController, createWindowsSignatureVerifier, validateUpdateConfig };
