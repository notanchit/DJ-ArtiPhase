import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,keyLabel,chooseTrack,transition} from '../src/dj.js'

const track={bpm:120,origin:.125,duration:64.125,energy:60,mids:[],key:{root:0,minor:false}}

test('analysis distinguishes a C major chord from silence',()=>{
  const sampleRate=8000
  const data=new Float32Array(sampleRate*2)
  const buffer={sampleRate,getChannelData:()=>data}
  assert.equal(analyze(buffer).key,null)
  for(let i=0;i<data.length;i++){
    for(const note of [60,64,67])data[i]+=.15*Math.sin(2*Math.PI*440*2**((note-69)/12)*i/sampleRate)
  }
  const result=analyze(buffer)
  assert.equal(keyLabel(result.key),'C')
  assert.ok(result.energy>0&&result.energy<=100)
})

test('compatible keys break close ties without forcing a large tempo change',()=>{
  const relative={...track,bpm:122,key:{root:9,minor:true}}
  const pool=[{...track,bpm:165},{...track,key:{root:1,minor:false}},relative]
  assert.equal(chooseTrack(track,120,pool),relative)
})

test('plans a grid-aligned overlap and shortens it for busy midranges',()=>{
  const next={...track,bpm:125}
  const plan=transition(track,next,0,1)
  assert.equal(plan.start,56.125)
  assert.equal(plan.start+plan.seconds,track.duration)
  assert.equal(plan.rate*next.bpm,120)
  const busy={...track,mids:Array(130).fill(.15)}
  assert.equal(transition(busy,busy,0,1).beats,4)
  assert.equal(transition(track,next,13,1,true).start,14.125)
})

test('unknown or distant tempo uses a fade within the remaining audio',()=>{
  for(const bpm of [undefined,165]){
    const plan=transition(track,{...track,bpm},63,1)
    assert.equal(plan.beats,0)
    assert.equal(plan.rate,1)
    assert.ok(plan.start>=63&&plan.start+plan.seconds<=track.duration)
  }
})
