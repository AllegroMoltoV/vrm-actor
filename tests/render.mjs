import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1080,height:1080}});
 await page.addInitScript(()=>{
   window.Worker=class extends Worker{
     constructor(...args){
       super(...args);
       this.addEventListener('message',({data})=>{
         if(data.result===null)window.noFaceReceived=true;
       });
     }
   };
 });
 page.on('pageerror',e=>console.error(e.message));
 page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!=='http://absolute')return route.abort();
  if(u.pathname==='/model.vrm')return route.fulfill({body:await fs.readFile(process.argv[2])});
  if(!/^\/web\/[\w.]+$/.test(u.pathname))return route.abort();
  return route.fulfill({path:'data'+u.pathname});
 });
 await page.goto('http://absolute/web/index.html');
 const send=(resting,level=0)=>page.evaluate(({resting,level})=>{
  window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting,level,width:160,height:120,frame:btoa('\0'.repeat(160*120*4))}}));
 },{resting,level});
 await send('Default');
 await page.waitForFunction(()=>document.querySelector('canvas').dataset.model==='ready',null,{timeout:45000});
 const capture=async expected=>{
  await page.waitForFunction(e=>document.querySelector('canvas').dataset.expression===e,expected);
  const png=await page.screenshot({omitBackground:true});
  const result=await page.evaluate(async data=>{
   const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}));
   const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d');
   ctx.drawImage(image,0,0);
   const p=ctx.getImageData(0,0,image.width,image.height).data;
   let visible=0;
   for(let i=3;i<p.length;i+=4)if(p[i])visible++;
   return {visible,...document.querySelector('canvas').dataset};
  },png.toString('base64'));
  return {result,png};
 };
 for(const [name,expected] of Object.entries({Default:'Default',Neutral:'neutral',Joy:'happy',Fun:'relaxed',Surprised:'Surprised'})){
  await send(name);
  const deadline=Date.now()+15000;
  let {result:r,png}=await capture(expected);
  while(!r.visible && Date.now()<deadline){
    console.log('Waiting for first nonempty frame',name);
    ({result:r,png}=await capture(expected));
  }
  console.log(name,r);
  assert(r.visible>10000&&r.visible<1080*1080);
  assert.equal(r.expression,expected);
  if(process.argv[3])await fs.writeFile(process.argv[3]+name+'.png',png);
 }
 await page.waitForFunction(()=>document.querySelector('canvas').dataset.tracker==='ready');
 assert.equal(await page.evaluate(()=>document.querySelector('canvas').dataset.backend),'worker');
 await page.evaluate(()=>window.noFaceReceived=false);
 await send('Neutral');
 await page.waitForFunction(()=>window.noFaceReceived);
}finally{await browser.close()}
