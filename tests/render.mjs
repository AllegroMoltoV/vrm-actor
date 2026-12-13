import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1080,height:1080}});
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
 const capture=async()=>{
  await page.waitForTimeout(600);
  return page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
   const c=document.querySelector('canvas'),gl=c.getContext('webgl2');
   const p=new Uint8Array(1080*1080*4);
   gl.readPixels(0,0,1080,1080,gl.RGBA,gl.UNSIGNED_BYTE,p);
   let visible=0;
   for(let i=3;i<p.length;i+=4)if(p[i])visible++;
   resolve({visible,...c.dataset});
  })));
 };
 for(const [name,expected] of Object.entries({Default:'Default',Neutral:'neutral',Joy:'happy',Fun:'relaxed',Surprised:'Surprised'})){
  await send(name);
  const r=await capture();
  console.log(name,r);
  assert(r.visible>10000&&r.visible<1080*1080);
  assert.equal(r.expression,expected);
  if(process.argv[3])await page.screenshot({path:process.argv[3]+name+'.png',omitBackground:true});
 }
 await page.waitForFunction(()=>document.querySelector('canvas').dataset.tracker==='ready');
}finally{await browser.close()}
