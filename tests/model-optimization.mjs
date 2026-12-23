import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const fixture=await readFile(process.argv[2]);
// Exercise two nodes that reference the same glTF mesh and a model without expressions.
function variant(edit){
  const end=20+fixture.readUInt32LE(12);
  const doc=JSON.parse(fixture.toString('utf8',20,end));
  edit(doc);
  const data=Buffer.from(JSON.stringify(doc));
  const header=Buffer.alloc(20+4*Math.ceil(data.length/4),32);
  fixture.copy(header,0,0,20);
  data.copy(header,20);
  header.writeUInt32LE(header.length-20,12);
  header.writeUInt32LE(header.length+fixture.length-end,8);
  return Buffer.concat([header,fixture.subarray(end)]);
}
const shared=variant(doc=>{doc.scenes[0].nodes.push(doc.nodes.push({mesh:0})-1)});
const empty=variant(doc=>{doc.extensions.VRM.blendShapeMaster.blendShapeGroups=[]});
const source=await readFile('web/main.js','utf8');
const js=await build({stdin:{contents:source+`
window.exercise=async()=>{
  // Match the first registered name even when a model supplies several aliases.
  for(const names of [['Joy','happy'],['happy','Joy'],['joy','Joy'],['JOY'],[]]){
    const expressions=names.map(expressionName=>({expressionName}));
    const refs=resolveExpressions({expressions});
    if(refs.get('Joy')!==expressions.find(e=>e.expressionName!=='JOY'))throw Error('alias order');
  }
  const original=VRMUtils.combineMorphs;
  let discarded, attempts=0;
  VRMUtils.combineMorphs=model=>{
    attempts++;
    original(model);
    discarded=model;
    model.scene.clear();
    throw Error('Interrupted after morph remapping');
  };
  await load('first.vrm');
  const recovered=vrm!==discarded && vrm.scene.children.length>0;
  const manager=vrm.expressionManager;
  manager.setValue('aa',1);
  vrm.update(1/30);
  const mouth=manager.getExpression('aa').binds.some(bind=>
    bind.primitives?.some(mesh=>mesh.morphTargetInfluences[bind.index]>0));
  VRMUtils.combineMorphs=original;
  // This fixture has no shoulder or finger bones.
  const select=pose=>window.dispatchEvent(new CustomEvent('vrmActor',{detail:{model:path,pose,resting:'Neutral',level:0}}));
  const joints=()=>['leftHand','rightHand','leftLowerArm','rightLowerArm'].flatMap(k=>
    bones[k].getWorldPosition(new T.Vector3()).toArray()).join(',');
  const initial=joints(), frame=camera.projectionMatrix.clone(), positions=new Set([initial]);
  for(const name of ['Elegant','Confident','Bold','Cute','Focused','Playful']){
    select(name);
    positions.add(joints());
    if(!frame.equals(camera.projectionMatrix)||vrm.expressionManager!==manager)throw Error('pose reloaded model');
  }
  if(positions.size!==7)throw Error('missing pose');
  const playing=joints();
  for(const name of ['unknown','Default']){
    select('Playful');
    select(name);
    if(joints()!==initial)throw Error('default pose not restored');
  }
  const parse=loader.parseAsync.bind(loader);
  let release, entered;
  const paused=new Promise(resolve=>{entered=resolve});
  const resume=new Promise(resolve=>{release=resolve});
  loader.parseAsync=async(...args)=>{
    loader.parseAsync=parse;
    const result=await parse(...args);
    entered();
    await resume;
    return result;
  };
  const stale=load('same.vrm');
  await paused;
  select('Playful');
  await load('');
  if(resolved || bones.head)throw Error('references retained after unload');
  await load('same.vrm');
  if(joints()!==playing||!frame.equals(camera.projectionMatrix))throw Error('pose lost on reload');
  const current=vrm, childCount=scene.children.length;
  release();
  await stale;
  const latest=vrm===current && scene.children.length===childCount &&
    resolved.get('Neutral')===vrm.expressionManager.getExpression('neutral');
  await load('shared.vrm');
  const shared=[];
  vrm.scene.traverse(o=>{if(o.isMesh)shared.push(o)});
  const intact=shared.length===2 && shared.every(o=>o.geometry.morphAttributes.position.length>0);
  // Both meshes use the same bone, but the inverse bind matrices differ.
  const skins=[];
  loader.parseAsync=async(...args)=>{
    const result=await parse(...args);
    const root=result.userData.vrm.scene;
    const bone=new T.Bone();
    root.add(bone);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0],3));
    geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute([0,0,0,0],4));
    geometry.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0],4));
    for(const x of [0,1]){
      const mesh=new T.SkinnedMesh(geometry,new T.MeshBasicMaterial());
      const inverse=new T.Matrix4().makeTranslation(x,0,0);
      mesh.bind(new T.Skeleton([bone],[inverse]),new T.Matrix4());
      root.add(mesh);
      skins.push(mesh);
    }
    return result;
  };
  await load('empty.vrm');
  vrm.update(1/30);
  return {attempts,recovered,mouth,latest,intact,offsets:skins.map(o=>o.getVertexPosition(0,new T.Vector3()).x),empty:vrm.expressionManager.expressions.length};
};
`,resolveDir:process.cwd()+'/web'},bundle:true,write:false});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage();
  const models=new Map([['/shared.vrm',shared],['/empty.vrm',empty]]);
  await page.route('**/*',route=>route.request().url().endsWith('.vrm')
    ?route.fulfill({body:models.get(new URL(route.request().url()).pathname)??fixture})
    :route.fulfill({contentType:'text/html',body:'<canvas></canvas>'}));
  await page.goto('http://absolute/');
  await page.addScriptTag({content:js.outputFiles[0].text});
  assert.deepEqual(await page.evaluate(()=>window.exercise()),
    {attempts:1,recovered:true,mouth:true,latest:true,intact:true,offsets:[0,1],empty:0});
}finally{await browser.close()}
