import {FaceLandmarker} from '@mediapipe/tasks-vision';

export async function createDetector(base){
  const url=n=>new URL(n,base).href;
  const tracker=await FaceLandmarker.createFromOptions({
    wasmLoaderPath:url('vision_wasm_internal.js'),wasmBinaryPath:url('vision_wasm_internal.wasm')
  },{baseOptions:{modelAssetPath:url('face.task'),delegate:'CPU'},runningMode:'VIDEO',
    outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true,numFaces:1});
  const input=typeof document==='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas');
  const ctx=input.getContext('2d');
  let frameImage,frameBytes;
  function detect(p,now){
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
    if(!result.faceLandmarks.length)return null;
    return {
      scores:Object.fromEntries(result.faceBlendshapes[0].categories.map(c=>[c.categoryName,c.score])),
      matrix:result.facialTransformationMatrixes[0].data
    };
  }
  return {detect,close:()=>tracker.close()};
}
