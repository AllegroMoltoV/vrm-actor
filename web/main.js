import {applyPose} from './poses.mjs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin, VRMUtils, VRMExpressionMorphTargetBind} from '@pixiv/three-vrm';
import {blinkTargets} from './blink.mjs';
import {FaceLandmarker} from '@mediapipe/tasks-vision';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
renderer.setSize(1080,1080);
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,100);
scene.add(new T.HemisphereLight(0xffffff,0xffe4dc,1.65));
const light=new T.DirectionalLight(0xfff9f5,2);
light.position.set(-1,2,3);
scene.add(light);
const loader=new GLTFLoader().register(parser=>new VRMLoaderPlugin(parser));
let vrm, path='', resting='Neutral', level=0, lastAudio=0, lastFace=0, face={}, tracker;
let expression='', candidate='', since=0;
const aliases={Joy:'happy',Fun:'relaxed',Angry:'angry',Sorrow:'sad',Surprised:'surprised',Neutral:'neutral'};
let bones={}, pose='Default';
// Keep the mild smile open-eyed. Joy uses the complete authored expression.
function separateFunEyes(model){
  const exp=model.expressionManager.getExpression(aliases.Fun);
  if(!exp)return;
  for(const bind of [...exp.binds]){
    if(!(bind instanceof VRMExpressionMorphTargetBind))continue;
    const {primitives,index,weight}=bind;
    const names=primitives[0]?.morphTargetDictionary;
    if(names?.Fcl_ALL_Fun!==index)continue;
    const parts=[names.Fcl_BRW_Fun,names.Fcl_MTH_Fun];
    if(!parts.every(Number.isInteger))continue;
    exp.deleteBind(bind);
    for(const part of parts)
      exp.addBind(new VRMExpressionMorphTargetBind({primitives,index:part,weight}));
  }
}
// Preserve registration order when multiple names match the same expression.
const expressionKeys=Object.keys(aliases);
let resolved;
function resolveExpressions(manager){
  const list=manager.expressions;
  const refs=new Map();
  for(const key of [...expressionKeys,'','Default']){
    const names=[aliases[key],key,key.toLowerCase()];
    refs.set(key,list.find(e=>names.includes(e.expressionName)));
  }
  return refs;
}
let loadId=0;
async function load(file){
  const request=++loadId;
  path=file;
  if(vrm){
    scene.remove(vrm.scene);
    VRMUtils.deepDispose(vrm.scene);
    vrm=null;
    resolved=undefined;
    bones={};
  }
  canvas.dataset.model='empty';
  if(!file)return;
  const name=file.replaceAll('\\','/').split('/').map((s,i)=>i===0&&/^[a-z]:$/i.test(s)?s:encodeURIComponent(s)).join('/');
  const response=await fetch(location.origin+'/'+name);
  if(!response.ok)throw Error('Model unavailable');
  const bytes=await response.arrayBuffer();
  const header=new DataView(bytes);
  if(header.getUint32(0,true)!==0x46546c67)throw Error('Invalid GLB');
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,header.getUint32(12,true))));
  if(!doc.extensions?.VRM || [...doc.buffers,...(doc.images||[])].some(x=>x.uri&&!x.uri.startsWith('data:')))
    throw Error('Expected embedded VRM 0.x');
  const parse=async()=>{
    const model=(await loader.parseAsync(bytes,'')).userData.vrm;
    if(request!==loadId){VRMUtils.deepDispose(model.scene);return}
    VRMUtils.rotateVRM0(model);
    separateFunEyes(model);
    return model;
  };
  let model=await parse();
  if(!model)return;
  try{
    VRMUtils.combineSkeletons(model.scene);
    // combineMorphs rewrites the original geometry before cloning it.
    const seen=new Set();
    let canCombine=true;
    model.scene.traverse(o=>{
      if(!o.isMesh||!o.morphTargetInfluences?.length)return;
      if(seen.has(o.geometry)||o.morphTargetInfluences.some(w=>w!==0))canCombine=false;
      seen.add(o.geometry);
    });
    if(canCombine&&seen.size)VRMUtils.combineMorphs(model);
  }catch(error){
    console.warn('VRM optimization failed, reloading original model',error);
    VRMUtils.deepDispose(model.scene);
    model=await parse();
    if(!model)return;
  }
  const nextBones={};
  for(const key of ['head','neck','chest','spine','leftUpperArm','rightUpperArm',
                    'leftShoulder','rightShoulder','leftLowerArm','rightLowerArm','leftHand','rightHand'])
    nextBones[key]=model.humanoid.getNormalizedBoneNode(key);
  nextBones.trackedNeck=new T.Euler();
  nextBones.inverseLean=new T.Quaternion();
  for(const side of ['left','right']){
    nextBones[side+'ThumbMetacarpal']=model.humanoid.getNormalizedBoneNode(side+'ThumbMetacarpal');
    for(const finger of ['Index','Middle','Ring','Little']){
      for(const joint of ['Proximal','Intermediate','Distal']){
        const key=side+finger+joint;
        nextBones[key]=model.humanoid.getNormalizedBoneNode(key);
      }
    }
  }
  const head=nextBones.head.getWorldPosition(new T.Vector3());
  const size=Math.max(.22,(head.y-nextBones.spine.getWorldPosition(new T.Vector3()).y)*.92);
  camera.left=camera.bottom=-size;
  camera.right=camera.top=size;
  camera.position.set(head.x,head.y-size*.06,head.z+3);
  camera.updateProjectionMatrix();
  resolved=resolveExpressions(model.expressionManager);
  bones=nextBones;
  applyPose(bones,pose);
  scene.add(model.scene);
  vrm=model;
  canvas.dataset.model='ready';
}
async function initTracker(){
  const url=n=>new URL(n,location.href).href;
  return FaceLandmarker.createFromOptions({
    wasmLoaderPath:url('vision_wasm_internal.js'),wasmBinaryPath:url('vision_wasm_internal.wasm')
  },{baseOptions:{modelAssetPath:url('face.task'),delegate:'CPU'},runningMode:'VIDEO',
    outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true,numFaces:1});
}
const input=document.createElement('canvas'),ctx=input.getContext('2d');
const referenceInverse=new T.Quaternion();
const measured=new T.Quaternion();
const orientation=new T.Euler(0,0,0,'YXZ');
function updateOrientation(){
  orientation.setFromQuaternion(measured.clone().premultiply(referenceInverse));
  face.pitch=-orientation.x;
  // Mirror the unflipped camera view so a turn toward the right shoulder points screen right.
  face.yaw=-orientation.y;
  face.roll=orientation.z;
}
let frameImage,frameBytes;
function track(p,now){
  if(typeof p.frame!=='string'||!Number.isInteger(p.width)||!Number.isInteger(p.height)||
     p.width<1||p.height<1||p.width>320||p.height>320)return;
  const len=p.width*p.height*4;
  if(p.frame.length!==4*Math.ceil(len/3))return;
  if(!frameImage||frameImage.width!==p.width||frameImage.height!==p.height){
    input.width=p.width;input.height=p.height;
    frameImage=ctx.createImageData(p.width,p.height);
    const data=frameImage.data;
    // Share the ImageData storage. A failed decode must never reach the canvas.
    frameBytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
  }
  try{
    if(frameBytes.setFromBase64){
      const {read,written}=frameBytes.setFromBase64(p.frame,{lastChunkHandling:'strict'});
      if(read!==p.frame.length||written!==len)return;
    }else{
      const bytes=atob(p.frame);
      if(bytes.length!==len)return;
      for(let i=0;i<len;i++)frameBytes[i]=bytes.charCodeAt(i);
    }
  }catch{return}
  ctx.putImageData(frameImage,0,0);
  const result=tracker.detectForVideo(input,now);
  const marks=result.faceLandmarks[0];
  canvas.dataset.tracking=marks?'active':'idle';
  if(!marks)return;
  const b=Object.fromEntries(result.faceBlendshapes[0].categories.map(c=>[c.categoryName,c.score]));
  measured.setFromRotationMatrix(new T.Matrix4().fromArray(result.facialTransformationMatrixes[0].data)).normalize();
  const smile=(b.mouthSmileLeft+b.mouthSmileRight)/2;
  const scores={Surprised:(b.browInnerUp+b.eyeWideLeft+b.eyeWideRight)/3,
    Angry:(b.browDownLeft+b.browDownRight)/2,Sorrow:(b.mouthFrownLeft+b.mouthFrownRight+b.browInnerUp)/3,
    Joy:smile>.65?smile:0,Fun:smile<=.65?smile:0};
  const [key,score]=Object.entries(scores).sort((a,b)=>b[1]-a[1])[0];
  const next=score>.36?key:'';
  if(next!==candidate){candidate=next;since=now}
  if(now-since>140)expression=next;
  lastFace=now;
  face={blinkLeft:b.eyeBlinkLeft,blinkRight:b.eyeBlinkRight};
  updateOrientation();
}
window.addEventListener('vrmActor',e=>{
  const p=e.detail;
  if(p.model!==path){
    const loading=load(p.model);
    const request=loadId;
    loading.catch(err=>{if(request===loadId){canvas.dataset.model='error';console.error(err.message)}});
  }
  if(p.pose!==pose){
    pose=p.pose;
    if(vrm)applyPose(bones,pose);
  }
  resting=p.resting;
  level=p.level;
  lastAudio=performance.now();
  if(p.center && canvas.dataset.tracking==='active' && lastAudio-lastFace<=350){
    referenceInverse.copy(measured).invert();
    updateOrientation();
  }
  if(!p.frame)return;
  if(!tracker){
    tracker='starting';
    initTracker().then(t=>{tracker=t;canvas.dataset.tracker='ready'}).catch(err=>{canvas.dataset.tracker='error';console.error(err)});
  }else if(typeof tracker!=='string')track(p,lastAudio);
});
let previous=0;
function render(now){
  requestAnimationFrame(render);
  const dt=Math.min(.1,(now-previous)/1000),t=now/1000;
  previous=now;
  if(vrm){
    if(now-lastFace>350){face={};expression=candidate='';canvas.dataset.tracking='idle'}
    const damp=(a,b,s=12)=>T.MathUtils.damp(a,b,s,dt);
    const angle=k=>T.MathUtils.clamp(face[k]||0,-.85,.85);
    const breath=Math.sin(t*1.55);
    // Keep the avatar anchored. Only the upper chest follows a small fraction of the turn.
    for(const [bone,scale] of [[bones.head,.78],[bones.neck,.18],[bones.chest,.04]]){
      if(!bone)continue;
      // Keep tracking history independent of the standing pose.
      const base=bone===(bones.neck||bones.head);
      const r=base?bones.trackedNeck:bone.rotation;
      const chest=bone===bones.chest;
      const speed=chest?5:12;
      r.x=damp(r.x,angle('pitch')*scale+(chest?.006*breath:0),speed);
      r.y=damp(r.y,angle('yaw')*scale,speed);
      r.z=damp(r.z,angle('roll')*scale,speed);
      if(base)bone.quaternion.setFromEuler(r).premultiply(bones.inverseLean);
    }
    const m=vrm.expressionManager;
    const active=resolved.get(expression)||resolved.get(resting);
    for(const k of expressionKeys){
      const exp=resolved.get(k);
      if(exp)m.setValue(exp.expressionName,damp(exp.weight,exp===active?1:0));
    }
    const eyes=blinkTargets(face,active?.expressionName,candidate,!!m.getExpression('blinkLeft'));
    for(const k of ['blinkLeft','blinkRight','blink','aa']){
      const exp=m.getExpression(k);
      if(!exp)continue;
      const value=k==='aa'?(now-lastAudio<200?level:0):eyes[k];
      m.setValue(k,damp(exp.weight,value,28));
    }
    vrm.update(dt);
    canvas.dataset.mouth=(m.getValue('aa')||0).toFixed(2);
    canvas.dataset.expression=active?.expressionName||'Default';
  }
  renderer.render(scene,camera);
}
requestAnimationFrame(render);
