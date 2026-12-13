const smiles=new Set(['Joy','Fun','happy','relaxed']);

export function blinkTargets(face,active,candidate,independent){
  // Include the pending expression so squinting cannot trigger a blink
  // during the expression classifier's hold time.
  const smiling=smiles.has(active)||smiles.has(candidate);
  const left=smiling?0:face.blinkLeft||0;
  const right=smiling?0:face.blinkRight||0;
  return independent
    ? {blinkLeft:left,blinkRight:right,blink:0}
    : {blinkLeft:0,blinkRight:0,blink:(left+right)/2};
}
