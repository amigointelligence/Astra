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

test('tabs are detached pills with a bouncy new-tab arrival', () => {
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.match(style, /#tabstrip\{height:52px;[^}]*border-bottom:1px solid var\(--edge\)/);
  assert.doesNotMatch(style, /border-radius:12px 12px 0 0/);
  assert.match(style, /\.tab\{[^}]*border-radius:999px/);
  assert.match(style, /@keyframes tab-pop/);
  assert.match(style, /\.tab\.tab-new\{animation:tab-pop/);
  assert.match(style, /@keyframes home-center-arrive/);
  assert.match(style, /\.home\.home-arrive \.home-center\{animation:home-center-arrive/);
  assert.match(style, /prefers-reduced-motion:reduce/);
  assert.match(app, /seenTabs=new Set\(\),arrivingTabs=new Map\(\),homeArrivals=new Map\(\)/);
  assert.match(app, /const ARRIVAL_MS=500/);
  assert.match(app, /if\(!seenTabs\.has\(tab\.id\)\)\{/);
  assert.match(app, /arrivingTabs\.set\(tab\.id,now\)/);
  assert.ok(app.includes('animation-delay:-${Math.max(0,Math.min(delay,ARRIVAL_MS-1))}ms'));
  assert.match(app, /entering\?' tab-new':''/);
  assert.match(app, /homeArrivals\.get\(state\.activeId\)/);
  assert.ok(app.includes('--home-arrival-delay:-${Math.min(homeElapsed,ARRIVAL_MS-1)}ms'));
  assert.match(app, /home-arrive/);
});

test('ChatNeo context pill shows the attached tab favicon instead of a globe', () => {
  const sidebar = fs.readFileSync(path.join(root, 'src/ui/sidebar.js'), 'utf8');
  const sidebarCss = fs.readFileSync(path.join(root, 'src/ui/sidebar.css'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  assert.match(main, /protected:isProtectedURL\(t\.url\),favicon:t\.favicon/);
  assert.ok(main.includes(String.raw`data:image\/(?:png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);base64,`));
  assert.match(sidebar, /const tabFavicon=safeImage\(attachedTab\?\.favicon\)\?attachedTab\.favicon:''/);
  assert.match(sidebar, /state\.contextAttached&&state\.contextMode!=='screen'&&tabFavicon/);
  assert.ok(sidebar.includes('class="context-favicon" src="${esc(tabFavicon)}"'));
  assert.match(sidebarCss, /\.context-favicon\{width:15px;height:15px/);
});
