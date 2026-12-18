'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path'),fs=require('node:fs');
const {createVault,loginOrigin}=require('../src/main/password-vault.cjs');
const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
test('vault accepts exact HTTPS origins, not cleartext or userinfo',()=>{
  assert.equal(loginOrigin('https://example.com/sign-in'),'https://example.com');
  assert.equal(loginOrigin('https://example.com:443/'),'https://example.com');
  assert.equal(loginOrigin('https://example.com:444/'),'https://example.com:444');
  for(const url of ['http://example.com','file:///foo','https://u@example.com','https://example.com\\foo','http://localhost:4000'])assert.equal(loginOrigin(url),'');
});
test('local vault encrypts login fields, rejects other origins and profiles, locks and restores',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'astra-vault-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const file=path.join(folder,'vault.json'),phrase='dummy vault passphrase';let clock=10000;
  const opts={file,profileId:'one',safeStorage,now:()=>clock};
  const vault=createVault(opts);assert.throws(()=>vault.entries(),/Unlock/);
  await vault.unlock(phrase,true);
  const row=vault.save('https://example.com','dummy@example.com','fake secret');
  assert.equal(vault.get(row.id,row.origin).password,'fake secret');
  assert.deepEqual(vault.entries(),[row]);
  assert.throws(()=>vault.get(row.id,'https://x.example.com'),/No matching/);
  assert.equal(vault.matches('https://x.example.com').length,0);
  const disk=fs.readFileSync(file,'utf8');
  for(const value of [phrase,'dummy@example.com','fake secret','https://example.com'])assert.ok(!disk.includes(value));
  clock+=11*60*1000;assert.equal(vault.isUnlocked(),false);
  const different=createVault({...opts,profileId:'two'});await assert.rejects(different.unlock(phrase,false),/Could not unlock/);
  const restoration=createVault(opts);await assert.rejects(restoration.unlock('wrong phrase',false),/Could not unlock/);
  clock+=1000;await restoration.unlock(phrase,false);assert.equal(restoration.get(row.id).password,'fake secret');
  restoration.remove(row.id);assert.deepEqual(restoration.entries(),[]);
});
