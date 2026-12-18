'use strict';
const {randomBytes,randomUUID,scrypt,createCipheriv,createDecipheriv}=require('node:crypto');
const {promisify}=require('node:util');
const fs=require('node:fs');
const {writeJsonAtomic}=require('./model.cjs');
const derive=promisify(scrypt);
const LIMIT=500;
const TIMEOUT=10*60*1000;
const enc=b=>b.toString('base64');
const dec=s=>Buffer.from(s,'base64');
function loginOrigin(raw,allowLoopback=false){
  if(typeof raw!=='string'||raw.length>4096||/[\r\n\\]/.test(raw))return '';
  let u;try{u=new URL(raw);}catch{return '';}
  if(u.username||u.password)return '';
  if(u.protocol==='https:'||allowLoopback&&u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))return u.origin;
  return '';
}
function createVault({file,safeStorage,profileId,allowLoopback=false,now=Date.now}){
  let envelope=null,list=[],key=null,until=0,stamp=0,lockedGeneration=0,busy=false,attempt=0;
  const aad=Buffer.from('astra-vault:v1:'+profileId);
  function lock(){if(key)key.fill(0);key=null;list=[];until=0;lockedGeneration++;stamp++;}
  function isUnlocked(){if(key&&now()>=until)lock();return !!key;}
  function status(){return {configured:fs.existsSync(file),unlocked:isUnlocked(),stamp};}
  function requireKey(){if(!isUnlocked())throw Error('Unlock your Astra vault first.');until=now()+TIMEOUT;}
  function commit(next){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
    const data=Buffer.concat([cipher.update(JSON.stringify(next),'utf8'),cipher.final()]);
    const record={...envelope,iv:enc(iv),tag:enc(cipher.getAuthTag()),data:enc(data)};
    writeJsonAtomic(file,record);envelope=record;list=next;stamp++;
  }
  async function unlock(pass,setup){
    if(busy)throw Error('Vault unlock is already running.');
    if(typeof pass!=='string'||pass.length<(setup?12:1)||pass.length>256)throw Error('Use a vault passphrase of at least 12 characters.');
    if(!safeStorage.isEncryptionAvailable())throw Error('Windows encryption is not available. No passwords were saved.');
    if(now()-attempt<750)throw Error('Wait a moment before trying again.');
    if(setup&&fs.existsSync(file))throw Error('This vault already exists.');
    if(!setup&&!fs.existsSync(file))throw Error('Set up the vault first.');
    attempt=now();busy=true;
    const generation=lockedGeneration;
    let candidate,secret,input;
    try{
      let record,rows=[];
      if(setup)record={version:1,salt:enc(randomBytes(16)),device:enc(safeStorage.encryptString(enc(randomBytes(32))))};
      else {
        const raw=fs.readFileSync(file,'utf8');if(raw.length>3_000_000)throw Error();
        record=JSON.parse(raw);
        if(record.version!==1||dec(record.salt).length!==16||dec(record.iv).length!==12||dec(record.tag).length!==16)throw Error();
      }
      secret=dec(safeStorage.decryptString(dec(record.device)));
      if(secret.length!==32)throw Error();
      input=Buffer.concat([secret,Buffer.from(pass)]);
      candidate=await derive(input,dec(record.salt),32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
      if(!setup){
        const decrypt=createDecipheriv('aes-256-gcm',candidate,dec(record.iv));
        decrypt.setAAD(aad);decrypt.setAuthTag(dec(record.tag));
        rows=JSON.parse(Buffer.concat([decrypt.update(dec(record.data)),decrypt.final()]).toString());
        if(!Array.isArray(rows)||rows.length>LIMIT)throw Error();
      }
      if(lockedGeneration!==generation)throw Error();
      if(key)key.fill(0);
      key=candidate;candidate=null;envelope=record;list=rows;until=now()+TIMEOUT;stamp++;
      if(setup)commit([]);
      return status();
    }catch{
      lock();
      throw Error(setup?'Could not set up encrypted storage.':'Could not unlock this vault with that passphrase on this Windows account.');
    }finally{busy=false;secret?.fill(0);input?.fill(0);candidate?.fill(0);}
  }
  const publicRow=({id,origin,username})=>({id,origin,username});
  function save(origin,username,password,id){
    requireKey();
    origin=loginOrigin(origin,allowLoopback);
    if(!origin||typeof username!=='string'||username.length>320||/[\u0000-\u001f\u007f]/.test(username)||typeof password!=='string'||!password||password.length>1024)throw Error('Enter a valid site and login.');
    const old=id?list.find(row=>row.id===id):list.find(row=>row.origin===origin&&row.username===username);
    if(id&&!old)throw Error('This login no longer exists.');
    if(!old&&list.length>=LIMIT)throw Error('The local preview vault is full.');
    const row={id:old?.id||randomUUID(),origin,username,password};
    commit([...list.filter(item=>item.id!==row.id),row]);return publicRow(row);
  }
  function get(id,origin){requireKey();const row=list.find(item=>item.id===id);if(!row||origin&&row.origin!==origin)throw Error('No matching login for this site.');return {...row};}
  return {status,isUnlocked,unlock,lock,save,get,
    entries(){requireKey();return list.map(publicRow).sort((a,b)=>a.origin.localeCompare(b.origin)||a.username.localeCompare(b.username));},
    matches(origin){return isUnlocked()?list.filter(row=>row.origin===origin).map(publicRow):[];},
    remove(id){requireKey();get(id);commit(list.filter(row=>row.id!==id));}
  };
}
module.exports={createVault,loginOrigin};
