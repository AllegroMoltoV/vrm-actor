import {createDetector} from './detector.mjs';

export const faceTimeout=350;

export function createTracking(apply,status){
  let worker,detector,busy,pending,timer;
  let generation=0,applied=-Infinity,closed=false;

  function stopWorker(){
    clearTimeout(timer);
    worker?.terminate();
    worker=busy=pending=null;
  }
  async function fallback(){
    stopWorker();
    try{
      const local=await createDetector(location.href);
      if(closed){local.close();return}
      detector=local;
      status('ready','main');
    }catch{if(!closed)status('error','main')}
  }
  function valid(job){
    return job.generation===generation&&job.time>applied&&performance.now()-job.time<=faceTimeout;
  }
  function send(job){
    if(!valid(job))return;
    busy=job;
    worker.postMessage({frame:job.frame,width:job.width,height:job.height,time:job.time});
  }
  function start(){
    let url;
    try{
      if(typeof FACE_WORKER==='undefined'||typeof Worker==='undefined')return fallback();
      url=URL.createObjectURL(new Blob([FACE_WORKER],{type:'text/javascript'}));
      const instance=worker=new Worker(url);
      const fail=()=>{if(instance===worker)fallback()};
      instance.onerror=instance.onmessageerror=fail;
      timer=setTimeout(fail,15000);
      instance.onmessage=({data})=>{
        if(instance!==worker)return;
        if(data.failed){fail();return}
        if(data.ready){
          clearTimeout(timer);
          status('ready','worker');
          return;
        }
        const job=busy;
        busy=null;
        if(valid(job)&&data.result!==undefined){
          applied=job.time;
          apply(data.result,job.time);
        }
        if(pending){
          const next=pending;
          pending=null;
          send(next);
        }
      };
      instance.postMessage({base:location.href});
    }catch{fallback()}
    finally{if(url)URL.revokeObjectURL(url)}
  }
  start();
  return {
    submit({frame,width,height},time){
      if(detector){
        const result=detector.detect({frame,width,height},time);
        if(result!==undefined)apply(result,time);
      }else if(worker){
        // One inference in flight. Retain just the newest waiting image.
        const job={frame,width,height,time,generation};
        if(busy)pending=job;
        else send(job);
      }
    },
    reset(){generation++;pending=null},
    close(){closed=true;stopWorker();detector?.close();detector=null}
  };
}
