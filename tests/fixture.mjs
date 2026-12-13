// Generate a tiny VRM 0.x fixture. No user files are read.
import {writeFile} from 'node:fs/promises';
const nodes=[], humanBones=[];
function bone(bone,parent,x,y,z=0){
  const node=nodes.length;
  nodes.push({name:bone,translation:[x,y,z],children:[]});
  humanBones.push({bone,node,useDefaultValues:true});
  if(parent!=null)nodes[parent].children.push(node);
  return node;
}
const hips=bone('hips',null,0,1);
const spine=bone('spine',hips,0,.2);
const chest=bone('chest',spine,0,.2);
const neck=bone('neck',chest,0,.15);
const head=bone('head',neck,0,.1);
for(const [side,s] of [['left',1],['right',-1]]){
  const arm=bone(side+'UpperArm',chest,.2*s,.1);
  const forearm=bone(side+'LowerArm',arm,.25*s,0);
  bone(side+'Hand',forearm,.25*s,0);
  const leg=bone(side+'UpperLeg',hips,.1*s,0);
  const calf=bone(side+'LowerLeg',leg,0,-.4);
  bone(side+'Foot',calf,0,-.4);
}
nodes[head].mesh=0;
const presets=['neutral','joy','fun','angry','sorrow','unknown','blink_l','blink_r','blink','a'];
const points=[-.16,-.15,0,.16,-.15,0,0,.16,0];
const floats=new Float32Array([ ...points,...presets.flatMap((_,i)=>[0,0,0,0,0,0,.01*(i+1),0,0]) ]);
const bin=Buffer.from(floats.buffer);
const doc={
 asset:{version:'2.0'},extensionsUsed:['VRM'],scene:0,scenes:[{nodes:[hips]}],nodes,
 extensions:{VRM:{specVersion:'0.0',meta:{title:'Test',author:'VRM Actor',licenseName:'CC0'},
 humanoid:{humanBones},firstPerson:{firstPersonBone:head,meshAnnotations:[]},
 blendShapeMaster:{blendShapeGroups:presets.map((presetName,index)=>({
 name:presetName==='unknown'?'Surprised':presetName,presetName,binds:[{mesh:0,index,weight:100}],materialValues:[],isBinary:false
 }))}}},
 buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteLength:bin.length}],
 accessors:Array.from({length:1+presets.length},(_,i)=>({bufferView:0,byteOffset:i*36,componentType:5126,count:3,type:'VEC3',
 min:i?[0,0,0]:[-.16,-.15,0],max:i?[.01*i,0,0]:[.16,.16,0]})),
 materials:[{doubleSided:true}],meshes:[{primitives:[{material:0,attributes:{POSITION:0},targets:presets.map((_,i)=>({POSITION:i+1}))}]}]
};
const json=Buffer.from(JSON.stringify(doc));
const padded=Buffer.alloc(Math.ceil(json.length/4)*4,32);
json.copy(padded);
const words=(...values)=>Buffer.from(new Uint32Array(values).buffer);
await writeFile(process.argv[2],Buffer.concat([words(0x46546c67,2,28+padded.length+bin.length,padded.length,0x4e4f534a),padded,words(bin.length,0x004e4942),bin]));
