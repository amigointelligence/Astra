'use strict';
const { _electron: electron } = require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(__dirname,'..');
const env={...process.env,ASTRA_TEST_PROFILE:fs.mkdtempSync(path.join(os.tmpdir(),'astra-google-test-'))};delete env.ELECTRON_RUN_AS_NODE;
let app;
(async()=>{
  app=await electron.launch({args:[root],env,timeout:45000});
  const ui=await app.firstWindow();await ui.waitForSelector('#tabs .tab',{state:'attached'});
  const reports=[];
  for(const [name,url] of [['Google sign-in','https://accounts.google.com/ServiceLogin'],['Gmail','https://mail.google.com/mail/u/0/'],['Drive','https://drive.google.com/drive/u/0/my-drive'],['Docs','https://docs.google.com/document/u/0/'],['Calendar','https://calendar.google.com/calendar/u/0/r'],['ChatNeo','https://chatneoai.vercel.app/']]){
    const id=await ui.evaluate(url=>window.astra.invoke('new-tab',{url}),url);
    let result={name,url,loaded:false};
    const end=Date.now()+25000;
    while(Date.now()<end){
      const status=await app.evaluate(async({webContents},name)=>{
        const w=webContents.getAllWebContents().find(w=>/^https?:/.test(w.getURL()));
        const list=webContents.getAllWebContents().filter(w=>/^https?:/.test(w.getURL()));
        const latest=list.at(-1)||w;if(!latest||latest.isLoadingMainFrame())return null;
        const content=await latest.executeJavaScript('({title:document.title,text:document.body?.innerText?.slice(0,5000)||""})').catch(()=>null);
        if(!content)return null;
        return {currentURL:latest.getURL(),title:content.title,blocked:/This browser or app may not be secure|browser.*not supported|couldn.t sign you in/i.test(content.text),hasSignInField:/email or phone|identifierId/i.test(content.text),hasPageContent:content.text.length>30};
      },name);
      if(status?.hasPageContent){result={...result,...status,loaded:true};break;}
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    reports.push(result);console.log(JSON.stringify(result));
    await ui.evaluate(id=>window.astra.invoke('close-tab',{id}),id);
  }
  fs.writeFileSync(path.join(root,'test-results','compatibility.json'),JSON.stringify({testedAt:new Date().toISOString(),accountSignInVerified:false,note:'Fresh isolated profile; no account details entered. Page loading is not proof of completed Google sign-in.',reports},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});});
