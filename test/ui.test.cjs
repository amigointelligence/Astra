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

test('welcome opens native sign-in without dismissing setup before success', () => {
  assert.match(app, /#welcome-signin'\)\)\{ openAuth\('login'\); return; \}/);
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
  assert.match(main, /this\.data\.neoIdentity\s*=\s*identity;/);
  assert.match(main, /cookies\.flushStore\(\)/);
  assert.match(main, /originOf\(tab\.url\)\s*===\s*originOf\(CHATNEO\)/);
});

test('saved ChatNeo sign-in is encrypted, restored, and attached only to ChatNeo API calls', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  assert.match(main, /createTokenStore\(\{/);
  assert.match(main, /watchNeoLogin\(wc\)/);
  assert.match(main, /tokenFromAuthResponse\(response\.url, result\?\.body\)/);
  assert.match(main, /clearNeoSession\(\)/);
  assert.match(main, /applyWebSessionHeaders\(details,headers,this\.tokens\?\.value\)/);
  assert.match(main, /getToken:\(\)=>this\.tokens\?\.value/);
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
  assert.match(main, /b\.identity\.plus&&payload\.model==='exo'/);
  assert.match(main, /this\.identity\?\.plus&&\['exo'/);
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
  assert.match(main, /icons\.map\(cleanBookmarkFavicon\)/);
  const {cleanBookmarkFavicon}=require('../src/main/model.cjs');
  assert.equal(cleanBookmarkFavicon('data:image/png;base64,AAAA'),'data:image/png;base64,AAAA');
  assert.equal(cleanBookmarkFavicon('https://example.org/favicon.ico'),'https://example.org/favicon.ico');
  for(const unsafe of ['file:///private','data:image/svg+xml;base64,AAAA','https://user:pw@example.org/favicon.ico'])assert.equal(cleanBookmarkFavicon(unsafe),'');
  assert.match(sidebar, /const tabFavicon=safeImage\(attachedTab\?\.favicon\)\?attachedTab\.favicon:''/);
  assert.match(sidebar, /state\.contextAttached&&state\.contextMode!=='screen'&&tabFavicon/);
  assert.ok(sidebar.includes('class="context-favicon" src="${esc(tabFavicon)}"'));
  assert.match(sidebarCss, /\.context-favicon\{width:15px;height:15px/);
});

test('Google apps launcher and split view are removed from the browser', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.cjs'), 'utf8');
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.doesNotMatch(html, /id="google"|id="split"/);
  assert.doesNotMatch(app, /googleIcon|data-action==='google-menu'|invoke\('split'\)/);
  assert.doesNotMatch(main, /GOOGLE_APPS|kind==='google'|Split view|splitId/);
  assert.doesNotMatch(preload, /'split'/);
  assert.doesNotMatch(style, /#split/);
});

test('new-tab launcher opens standalone ChatNeo apps with /ex URLs', () => {
  for (const [name, slug, icon] of [
    ['NeoWrite','neowrite','neo-write.png'],['NeoSlides','neoslides','neo-slides.png'],['NeoSheets','neosheets','neo-sheets.png'],
    ['Binder','binder','binder.png'],['Calendar','calendar','calendar.png'],['Reminders','reminders','reminders.png'],['Contacts','contacts','contacts.png'],
  ]) {
    assert.ok(app.includes(`{name:'${name}',icon:'${icon}',url:'https://chatneoai.vercel.app/${slug}/ex'}`));
    assert.ok(fs.existsSync(path.join(root, 'assets/apps', icon)));
  }
  assert.match(app, /id="app-launcher-button"/);
  assert.match(app, /data-app-url/);
});

test('rounded Astra menu shows the requested colored rows first', () => {
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.match(html, /class="astra-menu"/);
  assert.match(html, /astra-menu-list">[\s\S]*?data-astra-menu="new-tab"[\s\S]*?data-astra-menu="ghost"[\s\S]*?data-astra-menu="home"/);
  assert.match(html, /main-menu-glyph" aria-hidden="true"/);
  for (const action of ['home','reopen','history','downloads','bookmarks','settings']) assert.ok(html.includes(`data-astra-menu="${action}"`));
  assert.match(style, /border-radius:22px/);
  const overlay = fs.readFileSync(path.join(root, 'src/ui/overlay.js'), 'utf8');
  assert.match(overlay, /data-astra-menu="passwords"/);
  assert.doesNotMatch(overlay, /stroke="#[a-f0-9]{6}"/i);
  assert.match(style, /icon-new-tab\{background:transparent;border-radius:50%/);
  assert.match(style, /icon-ghost-tab\{background:transparent;border-radius:50%/);
  assert.doesNotMatch(overlay, /astra-menu-tiles/);
  assert.match(style, /@keyframes icon-jiggle/);
  assert.doesNotMatch(style, /#main-menu \.main-menu-glyph span:nth-child\(1\)\{background:#1773ef\}/);
});

test('Ghost mode is a per-tab current-window mode with dark UI and no history', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.match(app, /\$\('private-label'\)\.textContent='Ghost'/);
  assert.match(app, /placeholder="\$\{state\.ghost\?'Search Privately':'Ask ChatNeo or search the web'\}"/);
  assert.match(app, /document\.body\.classList\.toggle\('ghost',!!state\.ghost\)/);
  assert.match(style, /\.ghost\{--bg:#101113/);
  assert.match(style, /\.ghost \.tab\{/);
  assert.match(main, /case 'toggle-private': return b\.newTab\('',\{ghost:true\}\);/);
  assert.match(main, /get ghostActive\(\) \{ return !!this\.active\?\.ghost; \}/);
  assert.match(main, /this\.win\.setBackgroundColor\(this\.isGhost\(tab\) \? '#000000' : backgroundColor\(this\.data\)\);/);
  assert.ok(main.match(/if \(!this\.private && !ghost && webURL\(tab\.url\)[\s\S]*?this\.data\.history\.unshift[\s\S]*?this\.data\.history=this\.data\.history\.slice\(0,3000\); this\.changed\(\);/));
});

test('bookmarks use a book icon and a rounded overlay panel', () => {
  const style = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  assert.doesNotMatch(html, /id="(?:bookmark|bookmarks-toggle)"/);
  assert.match(html, /id="bookmarks-overlay" class="bookmarks-overlay"/);
  assert.match(html, /bookmarks-overlay-panel/);
  assert.match(app, /book:'M12 6\.3C9\.8 4\.9 7\.1 4\.4 3\.4 4\.9v13\.1/);
  assert.match(fs.readFileSync(path.join(root,'src/ui/overlay.js'),'utf8'), /groups=new Map\(\)/);
  assert.match(fs.readFileSync(path.join(root,'src/ui/overlay.js'),'utf8'), /bookmark-group/);
  assert.match(app, /Save a page from Bookmarks in the three-dot menu/);
  assert.match(app, /toggleBookmarksOverlay\(true\)/);
  assert.match(style, /\.bookmarks-overlay-panel\{[\s\S]*border-radius:24px/);
  assert.match(style, /\.bookmark-glyph/);
});

test('native Astra authentication stays in main process and saves encrypted sessions', () => {
  const main = fs.readFileSync(path.join(root, 'src/main/main.cjs'), 'utf8');
  const client = fs.readFileSync(path.join(root, 'src/main/neo-client.cjs'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.cjs'), 'utf8');
  assert.match(html, /id="auth-modal"/);
  assert.match(html, /id="auth-create-tab"/);
  assert.match(preload, /'neo-native-auth'/);
  assert.match(client, /async auth\(mode,fields,useProfileCookies=false\)/);
  assert.match(client, /auth\/register|auth\/login/);
  assert.match(main, /tokenFromAuthResponse\(CHATNEO\s*\+\s*'api\/auth\/'\s*\+\s*mode,\s*JSON\.stringify\(result\)\)/);
  assert.match(main, /saveNativeAccount\(/);
  assert.match(main, /createTokenStore\(\{ safeStorage/);
  assert.doesNotMatch(main, /neoToken\s*=\s*result\.access_token/);
});
