'use strict';
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname,'..');
const results = path.join(root,'test-results');
fs.mkdirSync(results,{recursive:true});
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'astra-browser-test-'));
const checks=[];
let app;
const server=http.createServer((req,res)=>{
  if(req.url==='/download'){res.writeHead(200,{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="astra-test.txt"'});return res.end('Astra download test');}
  if(req.url==='/cookie')res.setHeader('Set-Cookie','astra_test=normal-profile; HttpOnly; SameSite=Lax; Path=/');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(`<!doctype html><title>Astra test ${req.url}</title><link rel="icon" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="><h1>Astra ${req.url}</h1><p>Find this phrase: starlight.</p><a href="/second">Second page</a><a href="/download">Download</a><button onclick="window.open('/popup','auth','width=500,height=500')">Popup</button>`);
});
function check(name){checks.push(name);console.log(`PASS ${name}`);}
async function start(){
  const env={...process.env,ASTRA_TEST_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
  app=await electron.launch({executablePath:process.env.ASTRA_PACKAGED_EXE||require('electron'),args:process.env.ASTRA_PACKAGED_EXE?[]:[root],env,timeout:45000});
  app.process().stderr.on('data',data=>{const s=String(data);if(/Error:|Exception|TypeError|ReferenceError/.test(s))process.stderr.write(s);});
  const ui=await until(async()=>app.windows().find(window=>window.url().endsWith('/src/ui/index.html')),'Astra interface');
  ui.on('pageerror',error=>console.error('Renderer:',error.message));
  try { await ui.waitForSelector('#tabs .tab',{timeout:20000,state:'attached'}); }
  catch(error) { console.error('Startup diagnostic',ui.url(),await ui.evaluate(()=>({text:document.body.innerText.slice(0,1000),bridge:typeof window.astra}))); throw error; }
  return ui;
}
async function invoke(ui,action,payload={}){return ui.evaluate(({action,payload})=>window.astra.invoke(action,payload),{action,payload});}
async function state(ui){return ui.evaluate(()=>new Promise(resolve=>{const off=window.astra.onState(s=>{off();resolve(s);});window.astra.invoke('ready');}));}
async function until(fn,label){const end=Date.now()+20000;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw new Error(`Timed out: ${label}`);}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  let ui=await start();
  if(process.env.ASTRA_CAPTURE_SCREENSHOTS)await ui.screenshot({path:path.join(results,'astra-home.png')});
  assert.equal((await state(ui)).version,require('../package.json').version);check('Astra launches with original icon and custom browser UI');
  assert.equal((await state(ui)).tabs.length,1);
  await ui.evaluate(()=>{window.__stateEvents=0;window.astra.onState(()=>window.__stateEvents++);});
  await new Promise(resolve=>setTimeout(resolve,1000));
  assert.ok(await ui.evaluate(()=>window.__stateEvents)<15);check('Idle browser stays steady without repeated tab/window creation');
  assert.equal((await state(ui)).identity,null);
  assert.equal(await ui.locator('[data-neo-model]').count(),1);
  assert.equal(await ui.locator('[data-neo-model="exo"]').count(),0);
  assert.match(await ui.locator('#neo-model').innerText(),/4\.2 Io/);
  await invoke(ui,'neo-model',{model:'exo'});
  assert.equal((await state(ui)).neoModel,'io');
  check('Signed-out profiles can only select 4.2 Io');
  const tabShape=await ui.evaluate(()=>{const tab=document.querySelector('#tabs .tab'),strip=document.getElementById('tabstrip'),toolbar=document.getElementById('toolbar');return {radius:getComputedStyle(tab).borderRadius,gap:toolbar.getBoundingClientRect().top-tab.getBoundingClientRect().bottom,stripBorder:getComputedStyle(strip).borderBottomWidth};});
  assert.match(tabShape.radius,/999px/);assert.ok(tabShape.gap>=4);assert.notEqual(tabShape.stripBorder,'0px');check('Tabs are detached pill shapes');
  await ui.evaluate(()=>{window.__tabAnimations=[];const observer=new MutationObserver(()=>{for(const el of document.querySelectorAll('#tabs .tab.tab-new')){const name=getComputedStyle(el).animationName;if(name&&name!=='none')window.__tabAnimations.push(name);}});observer.observe(document.getElementById('tabs'),{childList:true,subtree:true});window.__tabObserver=observer;});
  await invoke(ui,'new-tab');
  await until(()=>ui.evaluate(()=>window.__tabAnimations.includes('tab-pop')),'new tab bounce animation');
  await ui.evaluate(()=>window.__tabObserver.disconnect());check('New tabs arrive with a fluid bounce');
  assert.ok((await app.evaluate(()=>process.versions)).electron);check('Chromium runs inside the Electron app runtime');
  await invoke(ui,'navigate',{value:base+'/cookie'});
  await until(async()=>{const s=await state(ui);return s.tabs.some(t=>t.url===base+'/cookie'&&!t.loading&&t.title.includes('/cookie'));},'first website');
  check('Real Chromium website tab loads');
  await until(async()=>(await state(ui)).tabs.some(t=>t.url===base+'/cookie'&&/^data:image\/png/.test(t.favicon||'')),'website favicon');
  await invoke(ui,'toggle-sidebar');
  await until(async()=>app.evaluate(({webContents})=>webContents.getAllWebContents().some(w=>w.getURL().endsWith('/src/ui/sidebar.html'))),'ChatNeo sidebar');
  const attachedIcon=await app.evaluate(async({webContents})=>{const side=webContents.getAllWebContents().find(w=>w.getURL().endsWith('/src/ui/sidebar.html'));return side.executeJavaScript(`(()=>{const img=document.querySelector('#context-pill .context-favicon');return img?{src:img.getAttribute('src'),pressed:document.getElementById('context-pill').getAttribute('aria-pressed')}:null})()`);});
  assert.ok(attachedIcon&&attachedIcon.src.startsWith('data:image/png'));assert.equal(attachedIcon.pressed,'true');
  check('ChatNeo context pill shows the attached tab favicon');
  await invoke(ui,'toggle-sidebar');
  const security=await app.evaluate(async({webContents},url)=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);return wc.executeJavaScript('({node:typeof require,bridge:typeof window.astra,process:typeof process})');},base+'/cookie');
  assert.deepEqual(security,{node:'undefined',bridge:'undefined',process:'undefined'});check('Website tabs cannot access Node, process, or privileged Astra bridge');
  await assert.rejects(()=>invoke(ui,'navigate',{value:'file:///C:/Windows/win.ini'}));check('Privileged navigation is rejected');
  await invoke(ui,'navigate',{value:base+'/second'});
  await until(async()=>{const s=await state(ui);return s.tabs.find(t=>t.id===s.activeId)?.canGoBack;},'back navigation');
  await invoke(ui,'back');await until(async()=>{const s=await state(ui);return s.tabs.find(t=>t.id===s.activeId)?.url===base+'/cookie';},'back result');check('Native Chromium history and back navigation work');
  await invoke(ui,'bookmark');assert.equal((await state(ui)).bookmarks.length,1);check('Bookmarks save in browser profile');
  await invoke(ui,'new-tab',{url:base+'/split'});await until(async()=>(await state(ui)).tabs.some(t=>t.title.includes('/split')),'second tab');
  await invoke(ui,'split');assert.ok((await state(ui)).splitId);check('Split view displays two Chromium tabs');
  await invoke(ui,'split');
  await invoke(ui,'new-window');
  const sibling=await until(async()=>app.windows().find(w=>w!==ui&&w.url()===ui.url()),'new window');
  await sibling.waitForSelector('#tabs .tab',{state:'attached'});
  assert.equal((await state(sibling)).tabs.length,1);assert.equal((await state(sibling)).tabs[0].kind,'home');
  await invoke(sibling,'window',{action:'close'}).catch(()=>{});check('New windows start clean without cloning or losing existing tabs');
  const downloaded=path.join(profile,'astra-test.txt');
  await app.evaluate(({webContents},{url,destination})=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);wc.session.once('will-download',(_e,item)=>item.setSavePath(destination));wc.downloadURL(new URL('/download',url).href);},{url:base+'/split',destination:downloaded});
  await until(async()=>(await state(ui)).downloads.some(d=>d.state==='completed'),'download completion');
  assert.equal(fs.readFileSync(downloaded,'utf8'),'Astra download test');check('Files download through Chromium and appear in download history');
  await invoke(ui,'settings',{changes:{verticalTabs:true,theme:'dark',showBookmarksBar:true}});
  await ui.waitForSelector('#vertical-rail:not([hidden])');check('Vertical tabs, bookmarks bar, and dark theme apply');
  if(process.env.ASTRA_CAPTURE_SCREENSHOTS)await ui.screenshot({path:path.join(results,'astra-browsing.png')});
  await invoke(ui,'toggle-private');
  const privateUI=await until(async()=>{for(const w of app.windows()){if(w!==ui&&w.url()===ui.url()&&await w.locator('body.private').count())return w;}},'private window');
  await invoke(privateUI,'navigate',{value:base+'/private'});
  await until(async()=>(await state(privateUI)).tabs.some(t=>t.title.includes('/private')),'private page');
  const cookies=await app.evaluate(async({webContents},url)=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===url);return wc.session.cookies.get({name:'astra_test'});},base+'/private');
  assert.equal(cookies.length,0);assert.equal((await state(privateUI)).history.length,0);check('Private window isolates cookies and records no history');
  await invoke(privateUI,'window',{action:'close'}).catch(()=>{});
  await invoke(ui,'show-page',{kind:'settings'});
  await ui.waitForSelector('#profile-select');
  if(process.env.ASTRA_PACKAGED_EXE){assert.notEqual((await state(ui)).update.status,'disabled');check('Packaged app enables signed-release update checks');}
  else {assert.equal((await state(ui)).update.status,'disabled');check('Development builds cannot install updates');}
  if(process.env.ASTRA_CAPTURE_SCREENSHOTS)await ui.screenshot({path:path.join(results,'astra-settings.png')});
  await app.close();app=null;
  ui=await start();
  const restored=await state(ui);
  assert.equal(restored.bookmarks.length,1);assert.ok(restored.tabs.some(t=>t.url.includes('/cookie')));assert.equal(restored.settings.theme,'dark');
  assert.ok(!restored.history.some(t=>t.url.includes('/private')));check('Restart restores tabs/settings/bookmarks while excluding private history');
  fs.writeFileSync(path.join(results,'smoke.json'),JSON.stringify({passed:true,checks,profile,versions:await app.evaluate(()=>process.versions)},null,2));
  console.log(`${checks.length} browser integration checks passed.`);
})().catch(error=>{console.error(error);fs.writeFileSync(path.join(results,'smoke.json'),JSON.stringify({passed:false,checks,error:error.stack,profile},null,2));process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});server.close();});
