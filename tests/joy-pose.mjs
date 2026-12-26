import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createMotion} from '../web/motion.mjs';

// With 10 Hz input and 30 Hz rendering the head should advance evenly,
// stop at the target and not carry momentum into a reversal.
const motion=createMotion();
motion.set({yaw:.3},0);
for(const yaw of [.1,.2,.3,.3])assert(Math.abs(motion.step(100/3).yaw-yaw)<1e-6);
motion.set({yaw:0},100);
assert(Math.abs(motion.step(50).yaw-.15)<1e-6);
motion.clear();
assert.equal(motion.step(50),undefined);

const source=await readFile('web/main.js','utf8');
const js=await build({stdin:{contents:source+`
window.blinkWeight=()=>vrm.expressionManager.getValue("blinkLeft");
window.headRotation=()=>vrm.humanoid.getRawBoneNode("head").getWorldQuaternion(new T.Quaternion());
window.headDirection=()=>new T.Vector3(0,0,1).applyQuaternion(window.headRotation().multiply(window.restInverse)).toArray();
window.headUpX=()=>new T.Vector3(0,1,0).applyQuaternion(window.headRotation().multiply(window.restInverse)).x;
window.cameraPose=()=>new T.Matrix4().makeRotationFromEuler(new T.Euler(window.pitch||0,window.angle,window.roll||0,'YXZ')).toArray();
`,resolveDir:process.cwd()+'/web'},bundle:true,write:false,plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/^@mediapipe\/tasks-vision$/},()=>({path:'vision',namespace:'test'}));
 b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const FaceLandmarker={createFromOptions:async()=>({detectForVideo(input){
 if(window.inspectFrame)window.pixel=[...input.getContext('2d').getImageData(input.width-1,input.height-1,1,1).data];
 const categories=Object.entries({mouthSmileLeft:window.score,mouthSmileRight:window.score,browInnerUp:0,eyeWideLeft:0,eyeWideRight:0,browDownLeft:0,browDownRight:0,mouthFrownLeft:0,mouthFrownRight:0,eyeBlinkLeft:1,eyeBlinkRight:1}).map(([categoryName,score])=>({categoryName,score}));
 return {faceLandmarks:window.lost?[]:[[{}]],faceBlendshapes:[{categories}],facialTransformationMatrixes:[{data:window.cameraPose()}]};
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
await page.waitForFunction(()=>document.querySelector('canvas').dataset.tracker==='ready');
const frames=await page.evaluate(()=>{
 window.inspectFrame=true;
 const send=(width,bytes)=>{
  window.pixel=null;
  window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting:'Neutral',level:0,width,height:1,frame:btoa(String.fromCharCode(...bytes))}}));
  return window.pixel;
 };
 const results=[send(2,[0,0,0,255,255,128,0,255]),send(2,[0,0,0,255,1,2,3,255]),send(2,[1,2,3,255]),send(1,[4,5,6,255])];
 // The decoder can partially write pixels before rejecting a corrupt suffix.
 const sendFrame=frame=>{
  window.pixel=null;
  window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting:'Neutral',level:0,width:2,height:1,frame}}));
  return window.pixel;
 };
 const decoder=Uint8Array.prototype.setFromBase64;
 try{
  for(const method of [decoder,undefined]){
   Uint8Array.prototype.setFromBase64=method;
   results.push(sendFrame('AAAA/wAA!!!!'),send(2,[0,0,0,255,7,8,9,255]));
  }
 }finally{Uint8Array.prototype.setFromBase64=decoder}
 window.inspectFrame=false;
 return results;
});
assert.deepEqual(frames,[[255,128,0,255],[1,2,3,255],null,[4,5,6,255],null,[7,8,9,255],null,[7,8,9,255]]);
for(const [score,expected] of [[0,'neutral'],[.5,'relaxed'],[.8,'happy'],[0,'neutral']]){
await page.evaluate(v=>window.score=v,score);
await page.waitForTimeout(800);
const value=await page.evaluate(()=>document.querySelector('canvas').dataset.expression);
console.log(score,value);assert.equal(value,expected);
const blink=await page.evaluate(()=>window.blinkWeight());
assert(score?blink<.01:blink>.99);
}
const center=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:'model.vrm',resting:'Neutral',level:0,center:true}})));
// Positive camera yaw points to the left shoulder of a person facing the camera.
const check=async (cameraYaw,pitch=0)=>{
 await page.waitForTimeout(650);
 const [x,y]=await page.evaluate(()=>window.headDirection());
 console.log({cameraYaw,pitch,x,y});
 assert(Math.abs(x+Math.sin(cameraYaw)*Math.cos(pitch))<.05);
 assert(Math.abs(y+Math.sin(pitch))<.05);
 return x;
};
await center();
await page.waitForTimeout(650);
await page.evaluate(()=>{window.restInverse=window.headRotation().invert()});
await page.evaluate(()=>window.angle=.6);
assert(await check(.2)<0,'Left shoulder must turn the avatar toward screen left');
await page.evaluate(()=>window.lost=true);await page.waitForTimeout(550);await center();
await page.evaluate(()=>window.lost=false);await check(.2);
await page.evaluate(()=>window.angle=.2);
assert(await check(-.2)>0,'Right shoulder must turn the avatar toward screen right');
await center();await check(0);
for(const pitch of [-.35,.35]){
 await page.evaluate(v=>{window.pitch=v},pitch);
 await check(0,pitch);
}
await page.evaluate(()=>window.angle=.5);await check(.3,.35);
await center();await check(0);
// Right-ear-down appears on the left of the unmirrored camera frame.
for(const roll of [.3,-.3]){
 await page.evaluate(v=>{window.roll=v},roll);
 await check(0);
 const upX=await page.evaluate(()=>window.headUpX());
 console.log({roll,upX});
 assert(Math.abs(upX-Math.sin(roll))<.05,'Top of head must lean toward the same shoulder in the mirror');
}
await center();await check(0);
assert(Math.abs(await page.evaluate(()=>window.headUpX()))<.05);
}finally{await browser.close()}
