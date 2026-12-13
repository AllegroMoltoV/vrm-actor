import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const source=await readFile('web/main.js','utf8');
const js=await build({stdin:{contents:source+'\nwindow.pose=()=>[face.yaw,vrm.expressionManager.getValue("blinkLeft")]',resolveDir:process.cwd()+'/web'},bundle:true,write:false,plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/^@mediapipe\/tasks-vision$/},()=>({path:'vision',namespace:'test'}));
 b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const FaceLandmarker={createFromOptions:async()=>({detectForVideo(){
 const categories=Object.entries({mouthSmileLeft:window.score,mouthSmileRight:window.score,browInnerUp:0,eyeWideLeft:0,eyeWideRight:0,browDownLeft:0,browDownRight:0,mouthFrownLeft:0,mouthFrownRight:0,eyeBlinkLeft:1,eyeBlinkRight:1}).map(([categoryName,score])=>({categoryName,score}));
 const c=Math.cos(window.angle),s=Math.sin(window.angle);
 return {faceLandmarks:window.lost?[]:[[{}]],faceBlendshapes:[{categories}],facialTransformationMatrixes:[{data:[c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]}]};
 }})}`}));
}}]});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
try{
const page=await browser.newPage();
page.on('pageerror',e=>console.log(e.message));
await page.route('**/*',async route=>{
const u=new URL(route.request().url());
if(u.origin!=='http://absolute')return route.abort();
if(u.pathname==='/model.vrm')return route.fulfill({body:await readFile(process.argv[2])});
if(u.pathname==='/web/app.js')return route.fulfill({body:js.outputFiles[0].text,contentType:'application/javascript'});
return route.fulfill({path:'web/index.html'});
});
await page.goto('http://absolute/web/index.html');
await page.evaluate(()=>{window.angle=.4;window.score=0;setInterval(()=>window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting:'Neutral',level:0,width:1,height:1,frame:'AAAAAA=='}})),100)});
await page.waitForFunction(()=>document.querySelector('canvas').dataset.model==='ready');
for(const [score,expected] of [[0,'neutral'],[.5,'relaxed'],[.8,'happy'],[0,'neutral']]){
await page.evaluate(v=>window.score=v,score);
await page.waitForTimeout(800);
const value=await page.evaluate(()=>document.querySelector('canvas').dataset.expression);
console.log(score,value);assert.equal(value,expected);
const [,blink]=await page.evaluate(()=>window.pose());
assert(score?blink<.01:blink>.99);
}
const check=async expected=>{
 await page.waitForTimeout(350);
 const [yaw]=await page.evaluate(()=>window.pose());
 console.log('yaw',yaw);assert(Math.abs(yaw-expected)<.001);
};
const center=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting:'Neutral',level:0,center:true}})));
await check(-.4);await center();await check(0);
await page.evaluate(()=>window.angle=.6);await check(-.2);
await page.evaluate(()=>window.lost=true);await page.waitForTimeout(550);await center();
await page.evaluate(()=>window.lost=false);await check(-.2);
await center();await check(0);
}finally{await browser.close()}
