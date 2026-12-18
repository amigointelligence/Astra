'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),sharp=require('sharp');
test('all workspace icons are uniformly centered with transparent breathing room',async()=>{
  for(const name of ['binder','calendar','contacts','neo-sheets','neo-slides','neo-write','reminders']){
    const {data,info:{width,height,channels}}=await sharp(path.join(__dirname,'../assets/apps',name+'.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(width,128);assert.equal(height,128);
    let left=128,top=128,right=-1,bottom=-1;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      if(data[(y*width+x)*channels+channels-1]<15)continue;
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
    assert.ok(left>=8&&top>=8&&right<=119&&bottom<=119,name+' safe margin');
    const w=right-left+1,h=bottom-top+1;
    assert.ok(w>=108&&h>=108,name+' comparable artwork size '+w+'x'+h);
    assert.ok(Math.abs(left+right-127)<=2&&Math.abs(top+bottom-127)<=2,name+' properly centered');
  }
});