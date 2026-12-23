import test from 'node:test'
import assert from 'node:assert/strict'
import {autoGrid,beatGrid,nearestBeat} from '../src/audio.js'

test('Auto DJ rejects a half-beat shift even when both sections are 120 BPM',()=>{
  const sampleRate=8000,duration=120
  const samples=new Float32Array(sampleRate*duration)
  const buffer={sampleRate,duration,getChannelData:()=>samples}
  for(let i=0;i<samples.length;i+=4000)samples[i]=1
  assert.equal(autoGrid(buffer).stable,true)
  samples.fill(0,samples.length/2)
  for(let i=samples.length/2+2000;i<samples.length;i+=4000)samples[i]=1
  assert.equal(autoGrid(buffer).bpm,120)
  assert.equal(autoGrid(buffer).stable,false)
})

test('finds a steady grid with an offset over a sustained note',()=>{
  const sampleRate=8000
  const samples=Float32Array.from({length:sampleRate*30},(_,i)=>.24*Math.sin(2*Math.PI*440*i/sampleRate))
  const buffer={sampleRate,getChannelData:()=>samples}
  assert.equal(beatGrid(buffer).bpm,undefined)
  for(const bpm of [120,124,127.5]){
    for(let t=.125;t<30;t+=60/bpm)samples[Math.round(t*sampleRate)]+=.55
    const grid=beatGrid(buffer)
    assert.equal(grid.bpm,bpm)
    assert.ok(Math.abs(grid.origin-.125)<.006)
    samples.fill(0)
  }
})

test('quantize respects the beat offset and track boundaries',()=>{
  const track={origin:.125,bpm:120,duration:2}
  assert.equal(nearestBeat(track,0),.125)
  assert.equal(nearestBeat(track,.5),.625)
  assert.equal(nearestBeat(track,2),1.625)
})
