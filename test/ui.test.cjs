'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/ui/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/ui/index.html'), 'utf8');

test('document clicks only treat profile-menu swatches as accent choices', () => {
  assert.match(app, /event\.target\.closest\('#accent-swatches \[data-accent\]'\)/);
  assert.doesNotMatch(app, /event\.target\.closest\('\[data-accent\]'\)/);
});

test('welcome sign-in dismisses the prompt and opens ChatNeo', () => {
  assert.match(app, /#welcome-signin'\)\)\{ invoke\('dismiss-welcome'\); invoke\('neo-login'\); return; \}/);
});

test('dynamic UI styles work while scripts stay locked to local files', () => {
  assert.match(html, /style-src 'self' 'unsafe-inline'/);
  assert.doesNotMatch(html, /script-src 'self' 'unsafe-inline'/);
});

test('new-tab favicon uses the supplied grey icon without the old grayscale treatment', () => {
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.match(app, /class="new-tab-icon" src="\.\.\/\.\.\/assets\/Astra-newtab\.png"/);
  assert.doesNotMatch(app, /class="internal-icon" src="\.\.\/\.\.\/assets\/Astra\.png"/);
  assert.match(style, /\.favicon img\.new-tab-icon\{filter:none;opacity:1\}/);
  assert.doesNotMatch(style, /\.favicon img\.internal-icon/);
  assert.ok(fs.existsSync(path.join(root, 'assets/Astra-newtab.png')));
});

test('ChatNeo identity is restored from the profile and saved when sign-in succeeds', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  assert.match(main, /cleanIdentity\(this\.data\.neoIdentity\)/);
  assert.match(main, /this\.data\.neoIdentity\s*=\s*identity;\s*this\.changed\(\)/);
  assert.match(main, /cookies\.flushStore\(\)/);
  assert.match(main, /originOf\(tab\.url\)\s*===\s*originOf\(CHATNEO\)/);
});

test('saved ChatNeo sign-in is encrypted, restored, and attached only to ChatNeo API calls', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  assert.match(main, /createTokenStore\(\{/);
  assert.match(main, /watchNeoLogin\(wc\)/);
  assert.match(main, /tokenFromAuthResponse\(response\.url, result\?\.body\)/);
  assert.match(main, /clearNeoSession\(\)/);
  assert.ok(main.includes('headers.Authorization = `Bearer ${this.tokens.value}`'));
  assert.doesNotMatch(main, /this\.data\.neoToken\s*=\s*token/);
});

test('4.2 Exo is limited to verified ChatNeo Plus accounts in both pickers and the client', () => {
  const sidebar = fs.readFileSync(path.join(root, 'src/ui/sidebar.js'), 'utf8');
  const sidebarHtml = fs.readFileSync(path.join(root, 'src/ui/sidebar.html'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  const client = fs.readFileSync(path.join(root, 'src/main/neo-client.cjs'), 'utf8');
  const model = fs.readFileSync(path.join(root, 'src/main/model.cjs'), 'utf8');
  assert.match(client, /const plus=user\.plan==='plus'\|\|subscription\.hasPlusAccess===true/);
  assert.match(client, /opts\.model==='exo'&&!account\.plus/);
  assert.match(model, /plus: input\.plus === true/);
  assert.match(main, /b\.identity\?\.plus&&payload\.model==='exo'/);
  assert.match(main, /this\.identity\?\.plus&&this\.data\.neoModel==='exo'/);
  assert.match(app, /const exoAllowed=\(\)=>!state\.private&&!!state\.identity\?\.plus/);
  assert.match(app, /const chatModel=\(\)=>exoAllowed\(\)&&state\.neoModel==='exo'\?'exo':'io'/);
  assert.match(app, /models=exoAllowed\(\)\?\['io','exo'\]:\['io'\]/);
  assert.match(app, /model:chatModel\(\)/);
  assert.match(sidebar, /const exoAllowed=\(\)=>!state\.private&&!!state\.identity\?\.plus/);
  assert.match(sidebar, /exoOption\.hidden=!exoAllowed\(\)/);
  assert.match(sidebar, /model:chatModel\(\)/);
  assert.match(sidebarHtml, /<option value="exo" hidden disabled>/);
});
