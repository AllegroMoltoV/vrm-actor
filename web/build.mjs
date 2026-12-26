import {build} from 'esbuild';
import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const dest='data/web/';
await mkdir(dest,{recursive:true});
const task=dest+'face.task';
const bytes=await readFile(task).catch(async e=>{
  if(e.code!=='ENOENT') throw e;
  const r=await fetch('https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task');
  if(!r.ok) throw Error(r.statusText);
  return Buffer.from(await r.arrayBuffer());
});
if(createHash('sha256').update(bytes).digest('hex')!=='64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff') throw Error('Face model hash mismatch');
await writeFile(task,bytes);
for(const ext of ['js','wasm']){
  const name='vision_wasm_internal.'+ext;
  await copyFile('node_modules/@mediapipe/tasks-vision/wasm/'+name,dest+name);
}
await copyFile('web/index.html',dest+'index.html');
const worker=await build({entryPoints:['web/worker.js'],bundle:true,minify:true,write:false});
await build({entryPoints:['web/main.js'],define:{FACE_WORKER:JSON.stringify(worker.outputFiles[0].text)},bundle:true,minify:true,outfile:dest+'app.js'});
