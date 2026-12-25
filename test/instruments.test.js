import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange,noteBuffer,pitchMatch} from '../src/instruments.js'

const song={bpm:112,energy:64,key:{root:0,minor:true},sections:Array(120).fill([-14,-5,-4,-10])}
const plan={entry:10,start:24,pivot:true,pattern:'drive'}

test('pitch matching moves the instrument and kick with the deck and limits vocal shifts',()=>{
  const build={...plan,remix:true}
  const next={...song,key:{root:2,minor:true}}
  assert.equal(pitchMatch(song,next,build),-2)
  assert.equal(pitchMatch(song,{...next,vocals:Array(60).fill(70)},build),0)
  assert.equal(pitchMatch(song,{...song,key:{root:11,minor:true}},build),1)
  assert.equal(pitchMatch(song,{...song,key:{root:5,minor:true}},build),0)
  const shifted=arrange(song,next,{...build,shift:-2})
  const native=arrange(song,song,build)
  assert.deepEqual(shifted.notes,native.notes)
  assert.equal(shifted.kickRate,native.kickRate)
  assert.notDeepEqual(shifted.notes,arrange(song,song,{...build,variation:1}).notes)
})

test('instrument selection follows the incoming sound and leaves space for vocals',()=>{
  const guitar=arrange(song,song,plan)
  assert.equal(guitar.instrument,'Guitar')
  assert.ok(guitar.notes.every(([step,n,span])=>step+span<=8&&[0,3,7].includes(n%12)))
  const vocal=arrange(song,{...song,vocals:Array(120).fill(80)},plan)
  assert.equal(vocal.instrument,'Electric piano')
  assert.ok(vocal.notes.length<guitar.notes.length)
  assert.equal(arrange(song,{...song,bpm:135,energy:84},plan).instrument,'Synth pluck')
  assert.equal(arrange(song,{...song,sections:Array(120).fill([-14,-4,-6,-18])},plan).instrument,'Mallets')
  assert.equal(arrange(song,{...song,key:null},plan),undefined)
})

test('all four synthesized voices render distinct, finite audio',()=>{
  const audio={sampleRate:48000,createBuffer:(_,n)=>{
    const data=new Float32Array(n)
    return {getChannelData:()=>data}
  }}
  const voices=['Guitar','Electric piano','Mallets','Synth pluck'].map(name=>{
    const data=noteBuffer(audio,name,60).getChannelData(0)
    assert.ok(data.every(Number.isFinite)&&data.some(x=>x>.3))
    return data[320]
  })
  assert.equal(new Set(voices).size,4)
})
