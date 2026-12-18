'use strict';
const ORIGIN='https://chatneoai.vercel.app';
const LIMIT=2_000_000;
function avatarAddress(value){
  if(typeof value!=='string'||!value||value.length>2500||/[\s\\\u0000-\u001f]/.test(value))return '';
  let u;try{u=new URL(value,ORIGIN);}catch{return '';}
  if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
  if(u.origin===ORIGIN&&/^\/(?:assets\/|api\/(?:files|uploads|assets|storage|media|profile-picture)(?:\/|$))/.test(u.pathname))return u.href;
  if(/^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i.test(u.hostname))return u.href;
  return '';
}
async function fetchProfileAvatar({session,nativeImage,url,token}){
  const address=avatarAddress(url);
  if(!address)return '';
  const target=new URL(address);
  const res=await session.fetch(address,{credentials:'omit',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(6500),headers:target.origin===ORIGIN&&target.pathname.startsWith('/api/')&&token?{Authorization:'Bearer '+token}:{}});
  if(!res.ok||!/^image\/(?:png|jpe?g|webp|gif)(?:;|$)/i.test(res.headers.get('content-type')||'')||Number(res.headers.get('content-length'))>LIMIT)return '';
  const chunks=[];let size=0;
  for await(const chunk of res.body||[]){size+=chunk.byteLength;if(size>LIMIT)return '';chunks.push(chunk);}
  const image=nativeImage.createFromBuffer(Buffer.concat(chunks,size));
  if(image.isEmpty())return '';
  const imageSize=image.getSize(),side=Math.min(imageSize.width,imageSize.height);
  if(side<1||imageSize.width>8192||imageSize.height>8192)return '';
  return image.crop({x:Math.floor((imageSize.width-side)/2),y:Math.floor((imageSize.height-side)/2),width:side,height:side}).resize({width:96,height:96,quality:'best'}).toDataURL();
}
function composeBadge(base,photo,nativeImage,tint=[224,160,82]){
  const S=64,D=25,X=39,Y=0;
  const bitmap=base.resize({width:S,height:S,quality:'best'}).toBitmap();
  const portrait=photo&&!photo.isEmpty()?photo.resize({width:D,height:D,quality:'best'}).toBitmap():null;
  for(let y=0;y<D;y++)for(let x=0;x<D;x++){
    const distance=Math.hypot(x-12,y-12);
    if(distance>12.5)continue;
    const to=((Y+y)*S+X+x)*4,from=(y*D+x)*4;
    for(let c=0;c<3;c++){
      const alpha=portrait?portrait[from+3]/255:0;
      bitmap[to+c]=distance>10.5?255:Math.round((portrait?portrait[from+c]:0)+(1-alpha)*tint[c]);
    }
    bitmap[to+3]=255;
  }
  return nativeImage.createFromBitmap(bitmap,{width:S,height:S,scaleFactor:1});
}
function iconFile(image){
  const png=image.toPNG();
  const buf=Buffer.alloc(22);
  buf.writeUInt16LE(1,2);buf.writeUInt16LE(1,4);buf[6]=64;buf[7]=64;
  buf.writeUInt16LE(1,10);buf.writeUInt16LE(32,12);buf.writeUInt32LE(png.length,14);buf.writeUInt32LE(22,18);
  return Buffer.concat([buf,png]);
}
module.exports={avatarAddress,fetchProfileAvatar,composeBadge,iconFile};
