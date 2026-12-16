#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { canonicalPayload, validatePayload } = require('../src/main/release-updater.cjs');

async function signUpdate({ key: keyPath, installer, version, out }) {
  if (![keyPath, installer, version, out].every(value => typeof value === 'string' && value.length)) throw new Error('Usage: node scripts/sign-update.cjs --key <private.pem> --installer <Astra-Setup.exe> --version <x.y.z> --out <astra-update.json>');
  const key = crypto.createPrivateKey(fs.readFileSync(keyPath));
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519') throw new Error('An Ed25519 private signing key is required.');
  const info = await fs.promises.stat(installer);
  if (!info.isFile()) throw new Error('The installer must be a regular file.');
  const hash = crypto.createHash('sha512');
  let size = 0;
  for await (const chunk of fs.createReadStream(installer)) { size += chunk.length; hash.update(chunk); }
  if (size !== info.size) throw new Error('The installer changed while its checksum was calculated.');
  const payload = validatePayload({ schema: 1, version, platform: 'win32', arch: 'x64', file: 'Astra-Setup.exe', sha512: hash.digest('base64'), size });
  const bytes = canonicalPayload(payload);
  const envelope = { payload: bytes.toString('base64'), signature: crypto.sign(null, bytes, key).toString('base64') };
  const destination = path.resolve(out);
  await fs.promises.writeFile(destination, JSON.stringify(envelope, null, 2) + '\n', { flag: 'wx', mode: 0o644 });
  return destination;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = {};
  try {
    for (let index = 0; index < args.length; index += 2) {
      const flag = args[index];
      if (!['--key', '--installer', '--version', '--out'].includes(flag) || !args[index + 1] || Object.hasOwn(options, flag.slice(2))) throw new Error('Expected --key, --installer, --version and --out exactly once.');
      options[flag.slice(2)] = args[index + 1];
    }
    signUpdate(options).then(destination => console.log(`Created signed release manifest: ${destination}`)).catch(error => { console.error(error.message); process.exitCode = 1; });
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { signUpdate };
