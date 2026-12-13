import assert from 'node:assert/strict';
import {blinkTargets} from '../web/blink.mjs';
const shut={blinkLeft:1,blinkRight:1};
const open={blinkLeft:0,blinkRight:0,blink:0};
for(const separate of [true,false]){
  for(const [candidate,active] of [['Joy','happy'],['Fun','relaxed']]){
    assert.deepEqual(blinkTargets(shut,'neutral',candidate,separate),open);
    assert.deepEqual(blinkTargets(shut,active,'',separate),open);
  }
  assert.deepEqual(blinkTargets(shut,'neutral','',separate),
    separate?{...shut,blink:0}:{...open,blink:1});
}
assert.equal(blinkTargets({blinkLeft:1},'sad','',true).blinkLeft,1);
