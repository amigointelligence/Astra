'use strict';
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const env={...process.env,ASTRA_TEST_PROFILE:fs.mkdtempSync(path.join(os.tmpdir(),'astra-neo-test-'))};delete env.ELECTRON_RUN_AS_NODE;
let app;
(async()=>{
  app=await electron.launch({args:[root],env,timeout:45000});
  const ui=await app.firstWindow();await ui.waitForSelector('#tabs .tab',{state:'attached'});
  const reply=await ui.evaluate(()=>window.astra.invoke('neo-submit',{key:'release-guest-check',model:'io',task:'chat',messages:[{role:'user',content:'Reply with only the word Astra.'}],files:[]}));
  const report={passed:reply.ok===true,replyLength:String(reply.content||'').length,error:reply.error||null,test:'Guest ChatNeo completion through the original Astra API client and Electron session'};
  fs.writeFileSync(path.join(root,'test-results','neo.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
  if(!report.passed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});});
