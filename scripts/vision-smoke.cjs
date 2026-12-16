'use strict';
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const env={...process.env,ASTRA_TEST_PROFILE:fs.mkdtempSync(path.join(os.tmpdir(),'astra-vision-test-'))};delete env.ELECTRON_RUN_AS_NODE;
let app;
const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Astra vision test</title><h1>Attached page test</h1><p>The codename is Nebula-7428.</p><canvas id="picture" width="620" height="380"></canvas><script>const c=document.getElementById("picture").getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,620,380);c.beginPath();c.arc(300,180,140,0,Math.PI*2);c.fillStyle="#d920b7";c.fill();</script>');});
async function until(fn,label){const end=Date.now()+25000;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+label);}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}/`;
  app=await electron.launch({args:[root],env,timeout:45000});
  const ui=await app.firstWindow();await ui.waitForSelector('#tabs .tab',{state:'attached'});
  await ui.evaluate(url=>window.astra.invoke('navigate',{value:url}),url);
  await until(()=>app.evaluate(({webContents},url)=>webContents.getAllWebContents().some(w=>w.getURL()===url&&!w.isLoadingMainFrame()),url),'test page');
  await ui.evaluate(()=>window.astra.invoke('toggle-sidebar'));
  const side=await until(async()=>app.windows().find(w=>w.url().endsWith('/src/ui/sidebar.html')),'local sidebar');
  await side.waitForSelector('#prompt',{state:'attached'});
  await assert.rejects(()=>side.evaluate(()=>window.astra.invoke('clear-data',{scope:'cookies'})));
  await side.locator('#prompt').fill('Read the attached page. What is its codename and what color is the large circle? Answer briefly with both.');
  await side.locator('#prompt').press('Enter');
  const reply=await until(()=>side.evaluate(()=>{
    const content=document.querySelector('#thread .message.assistant .message-body')?.textContent||'';
    const error=document.querySelector('#thread .notice')?.textContent||'';
    return document.querySelector('#send')?.title==='Send'&&(content||error)?{ok:!error,content,error:error||null}:null;
  }),'streamed sidebar answer');
  const report={passed:reply.ok===true&&/Nebula.?7428/i.test(reply.content||'')&&/magenta|pink|purple|fuchsia/i.test(reply.content||''),reply:reply.content||'',error:reply.error||null,scope:'Only a generated local test page was captured. No desktop or personal pages were sent.'};
  fs.writeFileSync(path.join(root,'test-results','vision.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
  if(!report.passed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  if(app){const processHandle=app.process();await Promise.race([app.close().catch(()=>{}),new Promise(resolve=>{const timer=setTimeout(()=>{processHandle.kill();resolve();},8000);timer.unref();})]);}
  server.close();
});
