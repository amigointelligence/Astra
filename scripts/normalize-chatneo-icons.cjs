'use strict';
// Pass a directory holding the original files from ChatNeo's live app registry.
// Export contained square canvases locally so menus never fetch remote icons.
const path=require('node:path');
const fs=require('node:fs/promises');
const sharp=require('sharp');
const icons=['binder','calendar','contacts','neo-sheets','neo-slides','neo-write','reminders'];
const size=128, artSize=112;
async function run(){
  if(!process.argv[2])throw Error('Pass a directory containing the original ChatNeo PNGs.');
  const originals=path.resolve(process.argv[2]);
  const output=path.resolve(__dirname,'../assets/apps');
  if(originals===output)throw Error('Use a different directory for the originals.');
  const prepared=await Promise.all(icons.map(async name=>{
    const filename=name+'.png';
    const image=sharp(path.join(originals,filename));
    const {format,hasAlpha}=await image.metadata();
    if(format!=='png'||!hasAlpha)throw Error(filename+' is not a transparent PNG.');
    const {data,info:{width,height,channels}}=await image.clone().ensureAlpha().raw().toBuffer({resolveWithObject:true});
    let left=width,top=height,right=-1,bottom=-1;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      if(data[(y*width+x)*channels+channels-1]===0)continue;
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
    if(right<left||bottom<top)throw Error(filename+' has no visible artwork.');
    const buffer=await image.extract({left,top,width:right-left+1,height:bottom-top+1})
      .resize(artSize,artSize,{fit:'contain',position:'centre',background:'#00000000'})
      .extend({left:(size-artSize)/2,right:(size-artSize)/2,top:(size-artSize)/2,bottom:(size-artSize)/2,background:'#00000000'})
      .png().toBuffer();
    return [filename,buffer];
  }));
  await Promise.all(prepared.map(([filename,buffer])=>fs.writeFile(path.join(output,filename),buffer)));
  console.log('Normalized all '+prepared.length+' official ChatNeo icons.');
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
