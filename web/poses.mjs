// Joint angles in degrees: spread, reach, twist, elbow, wrist, forearm roll.
const loose=[12,-5,18,20,5];
const hip=[43,-5,61,94,6];
const back=[8,-23,62,34,8];
const desk=[16,13,18,84,-6,-70];
const grip=[15,4,17,80,-5,-8];
const poses=new Map([
  ['Default',[[0,0],loose,loose]],
  ['Elegant',[[-2,0],[12,25,57,64,5],[12,21,58,62,5]]],
  ['Confident',[[0,-5],hip,loose]],
  ['Bold',[[0,0],hip,hip]],
  ['Cute',[[-8,0],back,back]],
  ['Focused',[[-5,0],desk,desk]],
  ['Playful',[[-2,0],grip,grip]]
]);
const rad=Math.PI/180;
export function applyPose(bones,name){
  const pose=poses.get(name)??poses.get('Default');
  const [pitch,yaw]=pose[0];
  bones.spine.rotation.set(pitch*rad,yaw*rad,0);
  bones.inverseLean.copy(bones.spine.quaternion).invert();
  for(const [side,s,index] of [['left',1,1],['right',-1,2]]){
    const shoulder=bones[side+'Shoulder'];
    if(shoulder)shoulder.rotation.y=name==='Cute'?s*7*rad:0;
    const upper=bones[side+'UpperArm'];
    const [spread,reach,twist,elbow,wrist,roll=0]=pose[index];
    upper.rotation.set(reach*rad,0,s*(90-spread)*rad);
    upper.rotateX(-twist*rad);
    const lower=bones[side+'LowerArm'];
    lower.rotation.set(0,-s*elbow*rad,0);
    lower.rotateX(roll*rad);
    bones[side+'Hand'].rotation.set(0,-s*wrist*rad,0);
    const gripping=name==='Playful';
    for(const finger of ['Index','Middle','Ring','Little']){
      for(const [joint,angle] of [['Proximal',finger==='Index'?24:48],['Intermediate',64],['Distal',32]]){
        const node=bones[side+finger+joint];
        if(node)node.rotation.z=gripping?s*angle*rad:0;
      }
    }
    const thumb=bones[side+'ThumbMetacarpal'];
    if(thumb)thumb.rotation.z=gripping?s*20*rad:0;
  }
}
