'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {avatarAddress,fetchProfileAvatar,iconFile}=require('../src/main/profile-avatar.cjs');
test('account pictures only use first-party files or authenticated public blob hosts',()=>{
  assert.equal(avatarAddress('/api/files/avatar.png'),'https://chatneoai.vercel.app/api/files/avatar.png');
  assert.equal(avatarAddress('https://fixture.public.blob.vercel-storage.com/avatar.png'),'https://fixture.public.blob.vercel-storage.com/avatar.png');
  for(const u of ['http://localhost/image','https://127.0.0.1/image','https://random.test/image','https://fake.public.blob.vercel-storage.com.random.test/image','https://user@chatneoai.vercel.app/assets/avatar.png','/api/auth/me','/api/files/../auth/me','data:image/svg+xml,foo'])assert.equal(avatarAddress(u),'');
});
test('avatar downloads omit cookies and never send the account credential to the storage host',async()=>{
  let sent=[];
  const session={fetch:async(url,options)=>{sent.push({url,options});return new Response('x',{status:200,headers:{'Content-Type':'text/plain'}});}};
  assert.equal(await fetchProfileAvatar({session,url:'/api/files/avatar.png',token:'only-for-first-party'}),'');
  assert.equal(await fetchProfileAvatar({session,url:'https://fixture.public.blob.vercel-storage.com/avatar.png',token:'only-for-first-party'}),'');
  assert.equal(sent[0].options.headers.Authorization,'Bearer only-for-first-party');
  assert.deepEqual(sent[1].options.headers,{});
  assert.ok(sent.every(x=>x.options.redirect==='error'&&x.options.credentials==='omit'));
});
test('the Windows relaunch icon wraps the generated PNG correctly',()=>{
  const png=Buffer.from('png bytes');const icon=iconFile({toPNG:()=>png});
  assert.equal(icon.readUInt16LE(2),1);assert.equal(icon[6],64);assert.equal(icon.readUInt32LE(14),png.length);
  assert.deepEqual(icon.subarray(icon.readUInt32LE(18)),png);
});
