import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,keyLabel,chooseTrack,chooseMix,planSet,transition,vocalBridge,middleCue,requestMix,technique} from '../src/dj.js'

const track={bpm:120,origin:.125,duration:64.125,energy:60,mids:[],key:{root:0,minor:false}}

test('requests explore later exits without resetting elapsed time on replan',()=>{
  const a={...track,duration:180,sections:Array(360).fill([-14,-3,-6,-10,9])}
  for(const remix of [true,false]){
    const p=requestMix(a,{...a,bpm:150},30,1,8,remix,[])
    assert.ok(p.start>80&&p.start-30+p.seconds+8<=90)
    assert.equal(technique(p),remix?'pivot':'fade')
    const late=requestMix(a,a,100,1.02,75,remix,[])
    assert.ok(late.start>=100&&(late.start-100)/1.02+late.seconds<=15.01)
  }
})

test('request feedback changes technique only in matching contexts',()=>{
  const a={...track,duration:180,sections:Array(360).fill([-14,-3,-6,-10,9])}
  const choose=ratings=>requestMix(a,a,0,1,0,true,ratings)
  const plan=choose([])
  assert.equal(technique(plan),'build')
  const rough={...plan,levelReward:.25,rating:'bad'}
  assert.equal(technique(choose(Array(6).fill(rough))),'blend')
  assert.equal(technique(choose(Array(6).fill({...rough,requestContext:'down:ease'}))),'build')
})

test('middle cues vary among clean phrases, preserve the exit and reject vocals and silence',()=>{
  const a={...track,duration:180,sections:Array(360).fill([-14,-3,-6,-10,9]),vocals:Array(360).fill(0)}
  const plan={start:42,seconds:4,rate:1,entry:.125,remix:true}
  const first=middleCue(a,a,plan,1,()=>0)
  const second=middleCue(a,a,plan,1,()=>.5)
  assert.ok(first.middle&&second.middle&&first.entry!==second.entry)
  assert.equal((first.entry-a.origin)%8,0)
  assert.equal(first.start,plan.start)
  assert.ok(first.entry>=39.6&&second.entry<a.duration-32)
  assert.equal(middleCue(a,a,plan,1,()=>.99),plan)
  assert.equal(middleCue(a,{...a,vocals:Array(360).fill(80)},plan,1,()=>0),plan)
  assert.equal(middleCue(a,{...a,sections:Array(360).fill([-60,0,0,0,0])},plan,1,()=>0),plan)
})

test('set timing includes the incoming overlap even on long songs and fallback fades',()=>{
  for(const stable of [true,false]){
    const a={...track,stable,duration:1800}
    const {plan}=planSet([a],[{...a}],71,1.02,false,[],false,9)
    assert.ok(plan.start>71&&(plan.start-71)/1.02+plan.seconds+9<=58.01)
  }
})

test('a vocal bridge needs a sustained vocal, compatible tempo and two maps',()=>{
  const a={...track,sections:Array(129).fill([-15,-4,-6,-9,10]),vocals:Array(129).fill(60)}
  const backing={...a,vocals:Array(129).fill(0)}
  assert.equal(vocalBridge(a,backing,0,1).beats,16)
  assert.equal(vocalBridge(a,a,0,1),undefined)
  assert.equal(vocalBridge(backing,backing,0,1),undefined)
  assert.equal(vocalBridge(a,{...backing,bpm:135},0,1),undefined)
  assert.equal(vocalBridge(a,track,0,1),undefined)
})

test('both blends and fallback fades skip a long silent lead-in and a vocal already underway',()=>{
  const sections=Array(129).fill([-15,-4,-6,-9,10])
  const source={...track,sections}
  const intro={...source,sections:[...Array(23).fill([-60,0,0,0,0]),...sections.slice(23)],
    vocals:Array(129).fill(0).fill(70,23,32)}
  for(const stable of [true,false]){
    const plan=transition(source,{...intro,stable},0,1)
    assert.ok(plan.entry>=16&&plan.entry<21)
  }
})

test('set planning considers a follow-up and recent energy, not just a single pair',()=>{
  const left={...track,bpm:117,title:'Left'},right={...track,bpm:123.1,title:'Right'}
  const pool=[left,right,{...track,bpm:124,title:'Next'}]
  // A fade leaves the incoming deck at its native tempo.
  const source={...track,stable:false}
  assert.equal(chooseTrack(source,120,pool),left)
  const choice=planSet([source],pool,0,1,false)
  assert.equal(choice.track,right)
  assert.match(choice.reason,/possible follow-up: Next/)
  const down={...track,energy:55},up={...track,energy:65}
  assert.equal(planSet([{...track,energy:50},track],[down,up],0,1,false).track,up)
})

test('latest directional rating affects future sets but cannot block the only option',()=>{
  const from={...track,digest:'a'},to={...track,digest:'b'},alt={...track,digest:'c'}
  const ratings=[{from,to,rating:'bad'}]
  assert.equal(planSet([from],[to,alt],0,1,false,ratings).track,alt)
  assert.equal(planSet([from],[to],0,1,false,ratings).track,to)
  ratings.push({from,to,rating:'good'})
  assert.equal(planSet([from],[alt,to],0,1,false,ratings).track,to)
})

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

test('score the actual drop, not the intro, and avoid a clashing remix',()=>{
  const notes=n=>Array.from({length:12},(_,i)=>i===n?100:0)
  const source={...track,sections:Array(129).fill([-14,-4,-6,-10,9]),pitches:Array(65).fill(notes(0))}
  const clash={...source,pitches:[notes(0),notes(0),...Array(63).fill(notes(1))]}
  const match={...source,pitches:[notes(1),notes(1),...Array(63).fill(notes(0))]}
  const choice=chooseMix(source,120,[clash,match],0,1,true)
  assert.equal(choice.track,match)
  assert.equal(choice.plan.remix,true)
  assert.ok(choice.plan.entry>=2)
  assert.ok(!chooseMix(source,120,[clash],0,1,true).plan.remix)
  assert.ok(!chooseMix(source,120,[{...match,bpm:131}],0,1,true).plan.remix)
  assert.ok(!chooseMix(source,120,[{...match,stable:false}],0,1,true).plan.remix)
})

test('uncertain grids still prefer nearby tempos and avoid sudden level jumps',()=>{
  const source={...track,stable:false,sections:Array(129).fill([-14,-4,-6,-10,9])}
  const close={...source,bpm:122}
  const loud={...source,sections:Array(129).fill([-4,-4,-6,-10,9])}
  const choice=chooseMix(source,120,[{...source,bpm:166},loud,close],0,1,true)
  assert.equal(choice.track,close)
  assert.equal(choice.plan.beats,0)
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

test('a suspect grid loses to a steady match and forces a fade in either direction',()=>{
  const shifted={...track,stable:false}
  const steady={...track,bpm:124,stable:true}
  assert.equal(chooseTrack(track,120,[shifted,steady]),steady)
  assert.equal(transition(shifted,track,0,1).beats,0)
  assert.equal(transition(track,shifted,0,1,true).beats,0)
})

test('vocal maps move a clash earlier without moving a manual mix or using a past bar',()=>{
  const from={...track,vocals:Array(129).fill(0)}
  from.vocals[126]=70
  const to={...track,vocals:Array(129).fill(60)}
  assert.equal(transition(from,to,0,1).start,54.125)
  assert.equal(transition(from,to,55,1).beats,4)
  assert.equal(transition(from,to,55,1,true).start,56.125)
  const unsure=transition({...from,stable:false},to,0,1)
  assert.ok(unsure.start+unsure.seconds<=63)
  assert.equal(unsure.seconds,3)
  assert.equal(unsure.beats,0)
  assert.equal(transition({...from,stable:false,vocals:to.vocals},to,0,1).seconds,.75)
  to.vocals.fill(0)
  assert.equal(transition(from,to,0,1).start,56.125)
})

test('learned continuity breaks tempo ties and bypasses a silent intro',()=>{
  const frames=db=>Array.from({length:129},()=>[db,-3,-6,-10,9])
  const source={...track,sections:frames(-14)}
  const quiet={...track,sections:frames(-35)}
  const close={...track,sections:frames(-15)}
  assert.equal(chooseTrack(source,120,[quiet,close]),close)
  const intro={...track,sections:[...frames(-60).slice(0,8),...close.sections]}
  const plan=transition(source,intro,0,1)
  assert.equal(plan.entry,4.125)
  assert.ok(plan.continuity>transition(source,quiet,0,1).continuity)
})
