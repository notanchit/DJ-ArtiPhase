import test from 'node:test'
import assert from 'node:assert/strict'
import {dropCue,remixPlan} from '../src/remix.js'

const song={bpm:120,origin:.1,duration:120,sections:Array.from({length:240},()=>[-16,-3])}

test('remix builds eight beats on A and drops at native tempo on a loud bar of B',()=>{
  const to={...song,bpm:96,sections:song.sections.slice()}
  to.sections[19]=[-44,-12]
  const plan=remixPlan(song,to,0,1.05)
  assert.equal(plan.entry,10.1)
  assert.equal(plan.rate,1)
  assert.equal(plan.seconds,4/1.05)
  assert.equal((plan.start-song.origin)%2,0)
  assert.ok(plan.start>=24&&plan.start+plan.seconds*1.05<=song.duration)
})

test('battle builds fit in the round and leave time to hear the drop',()=>{
  for(const bpm of [80,93,128,170]){
    const plan=remixPlan({...song,bpm},song,3.1,1,true)
    assert.ok(plan.start>3.1&&plan.start+plan.seconds<13)
  }
})

test('rejects silence, missing tempo and a build that would run past the end',()=>{
  assert.equal(dropCue({...song,sections:Array(240).fill([-60,0])}),undefined)
  assert.equal(remixPlan({...song,bpm:0},song,0,1),undefined)
  assert.equal(remixPlan(song,song,118,1,true),undefined)
})
