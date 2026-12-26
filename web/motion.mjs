// Spread each new orientation across the last input period without waiting
// for another camera frame. Limit the effect of jitter around 10 Hz.
export function createMotion(){
  let start,end,current,lastTime,duration,elapsed;
  function clear(){
    current=end=lastTime=undefined;
  }
  function set(face,time){
    start=current||{yaw:0,pitch:0,roll:0};
    end={};
    for(const key of ['yaw','pitch','roll'])
      end[key]=Math.max(-.85,Math.min(.85,face[key]||0));
    duration=lastTime===undefined?100:Math.min(125,Math.max(75,time-lastTime));
    lastTime=time;
    elapsed=0;
  }
  function step(ms){
    if(!end)return;
    elapsed+=ms;
    const ratio=Math.min(1,elapsed/duration);
    current={};
    for(const key of ['yaw','pitch','roll'])
      current[key]=start[key]+ratio*(end[key]-start[key]);
    return current;
  }
  return {set,step,clear};
}
