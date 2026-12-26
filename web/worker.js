import {createDetector} from './detector.mjs';

let detector;
self.onmessage=async({data})=>{
  try{
    if(data.base){
      detector=await createDetector(data.base);
      postMessage({ready:true});
    }else{
      postMessage({result:detector.detect(data,data.time)});
    }
  }catch{
    postMessage({failed:true});
  }
};
