import {drum} from './performance.js'
import {noteBuffer} from './instruments.js'

// Check the audible entry, including the bar BEFORE a loop drop. A loud
// syllable alone is not a musical start. Profiles use half-second bins.
export function entryRisk(track,at){
  const i=Math.floor(at*2),frames=track.sections
  if(!frames)return 0
  const db=j=>frames[j]?.[0]??-60
  if(db(i)<-36||Math.min(db(i+1),db(i+2))<-40)return 3
  const voice=track.vocals
  if(voice){
    if(voice[i]>=25&&(voice[i-1]>=25||voice[i-2]>=25))return 2
    if(voice[i]>=85&&voice[i+1]>=85)return 2
    return voice[i]>=25||voice[i+1]>=25?1:0
  }
  // Without isolated vocals, favor the first musical onset over a loud
  // section already in progress. Don't mistake quiet dialogue for a beat.
  if(db(i)<-28&&frames[i][1]<-12)return 2
  return i===0||db(i)-db(i-1)>5||db(i-1)<-36?0:1
}

// Find a strong bar after a lift, not just the loudest single transient.
export function dropCue(track,riff){
  const bar=240/track.bpm
  const data=riff?.getChannelData(0)
  let best=-Infinity,cue
  for(let t=(track.origin??0)+bar;t<=Math.min(60,track.duration-12);t+=bar){
    const i=Math.floor(t*2)
    const level=j=>track.sections[j]?.[0]??-60
    const body=(level(i)+level(i+1)+level(i+2)+level(i+3))/4
    const risk=entryRisk(track,t)
    if(body<-35||risk>=2)continue
    const lift=Math.min(9,body-level(i-1))
    let riffLevel=0
    if(data){
      // Prefer a clearly audible instrumental pickup on the first beat.
      const first=Math.floor(t*riff.sampleRate)
      let power=0,count=0
      for(let j=first;j<first+riff.sampleRate*bar/4&&j<data.length;j+=16){
        power+=data[j]**2
        count++
      }
      riffLevel=10*Math.log10(1e-6+power/Math.max(1,count))
      if(riffLevel<-42)continue
    }
    const score=body+.55*lift+.35*track.sections[i][1]-.03*t+.5*riffLevel-7*risk
    if(score>best){best=score;cue=t}
  }
  return cue
}

export function remixPlan(from,to,position,rate,now=false,riff){
  if(!from.bpm||!to.bpm||!to.sections)return
  const entry=dropCue(to,riff)??(riff?dropCue(to):undefined)
  if(entry===undefined)return
  const bar=240/from.bpm,origin=from.origin??0
  const nextBar=t=>origin+Math.ceil((t-origin)/bar)*bar
  // Reach the next hook during the song, not after a long quiet outro.
  const first=nextBar(position+rate*.35)
  let start=first
  if(!now){
    let best=-Infinity
    const target=Math.max(first,position+Math.min(38*rate,(from.duration-position)*.65))
    if(target+2*bar>from.duration)return
    for(let t=nextBar(target);t<=Math.min(position+54*rate-2*bar,from.duration-2*bar);t+=bar){
      const i=Math.floor(t*2),end=Math.floor((t+2*bar)*2)
      const level=from.sections[i]?.[0]??-60
      const voice=from.vocals?.slice(end-4,end).filter(v=>v>=25).length??0
      const score=level-voice*3-(t-target)*.25
      if(score>best){best=score;start=t}
    }
  }
  if(start+2*bar>from.duration)return
  const beat=bar/4/rate
  return {remix:true,start,entry,rate:1,beats:8,seconds:8*beat,beat}
}

// A percussion-only pivot keeps the two melodies apart. First and last
// two beats lock to the respective decks; the middle four change tempo.
export function pivotPlan(from,to,position,rate,now=false){
  if(!from.bpm||!to.bpm)return
  const beat=60/(from.bpm*rate),target=60/to.bpm
  if(Math.abs(beat/target-1)<.06)return
  const plan=remixPlan(from,to,position,rate,now)
  if(!plan)return
  const times=[0]
  for(let i=0;i<8;i++){
    const weight=Math.max(0,Math.min(1,(i-1)/5))
    times.push(times[i]+beat+(target-beat)*weight)
  }
  if(plan.start+times[8]*rate>from.duration)return
  return {...plan,pivot:true,times,target,seconds:times[8]}
}

// Similar tempo changes and energy directions share feedback, even for new songs.
export function learnPattern(plan,from,to,ratings,previous){
  if(!plan.remix)return
  const context=[plan.pivot?'pivot':plan.times?'roll':'build',
    to.bpm>from.bpm?'up':'down',to.energy>=from.track.energy?'lift':'ease'].join(':')
  const scores={drive:0,broken:0},counts={drive:2,broken:2}
  for(const r of ratings){
    if(r?.context!==context||!Object.hasOwn(scores,r.pattern))continue
    if(r.rating!=='good'&&r.rating!=='bad')continue
    scores[r.pattern]+=r.rating==='good'?1:-1
    counts[r.pattern]++
  }
  plan.context=context
  const delta=scores.drive/counts.drive-scores.broken/counts.broken
  plan.pattern=delta===0?(previous?.pattern==='drive'?'broken':'drive'):delta>0?'drive':'broken'
  const last=previous?.variation??ratings.findLast(r=>r?.context===context)?.variation
  plan.variation=last===undefined?Math.floor(Math.random()*3):(last+1+Math.floor(Math.random()*2))%3
}

export function learnLevel(previous,reference,fill){
  if(!(reference>.0001&&fill>.0001))return previous
  const error=10*Math.log10(reference/fill)
  return Math.max(-5,Math.min(3,previous+Math.max(-1,Math.min(1,error*.3))))
}

// Locate an actual attack near a grid line. Compare the 25 ms on either side
// so a sustained loud note doesn't win over a quieter, clean kick.
function attack(buffer,time){
  const data=buffer.getChannelData(0),hz=buffer.sampleRate
  let best=0,at
  for(let i=Math.round((time-.075)*hz);i<(time+.075)*hz;i+=Math.round(hz*.005)){
    const width=Math.round(hz*.025)
    if(i<width||i+width>=data.length)continue
    let before=0,after=0
    for(let j=0;j<width;j+=4){
      before+=data[i-width+j]**2
      after+=data[i+j]**2
    }
    const score=(Math.sqrt(after*4/width)-Math.sqrt(before*4/width))*(1-5*Math.abs(i/hz-time))
    if(score>best){best=score;at=i/hz}
  }
  if(best>.025)return {at,score:best}
}

// Run once on the selected, decoded pair, before scheduling any audio.
export function loopSwitch(from,to,position,rate,now=false){
  if(!from.buffer||!to.buffer||!from.bpm||!to.bpm)return
  const sourceBeat=60/from.bpm,beat=sourceBeat/rate,target=60/to.bpm
  if(Math.abs(beat/target-1)>.14)return
  const plan=remixPlan(from,to,position,rate,now)
  if(!plan)return
  const landing=attack(to.buffer,plan.entry)
  if(!landing||landing.at<4*target||entryRisk(to,landing.at-4*target)>=2)return
  let loop
  for(let i=-12;i<2;i++){
    const hit=attack(from.buffer,plan.start+i*sourceBeat)
    if(!hit||hit.at+sourceBeat>from.duration)continue
    const voice=Math.max(...(from.vocals?.slice(Math.floor(hit.at*2),Math.ceil((hit.at+sourceBeat)*2))??[0]))
    if(voice>=20)continue
    const score=hit.score/(1+voice/25)
    if(!loop||score>loop.score)loop={at:hit.at,score}
  }
  if(!loop)return
  // Two beats at deck A's tempo, two bridging, then one full bar at B's tempo.
  const lengths=[beat,beat,(2*beat+target)/3,(beat+2*target)/3,target,target,target,target]
  const times=[0]
  for(const length of lengths)times.push(times.at(-1)+length)
  if(plan.start+times[8]*rate>from.duration)return
  return {...plan,entry:landing.at-4*target,seconds:times[8],loopAt:loop.at,times,sourceBeat,target}
}

// Replace A's backing first, then replace its vocal. Match each stem to its own
// full mix with complementary gains so the same sound isn't doubled.
export function performBridge(audio,master,from,to,plan,clips,begin){
  const bar=plan.seconds/4
  const sources=[]
  function envelope(gain,values){
    gain.cancelScheduledValues(begin)
    gain.setValueAtTime(values[0],begin)
    for(let i=1;i<values.length;i++)gain.linearRampToValueAtTime(values[i],begin+i*bar)
  }
  function layer(buffer,rate,values){
    const source=audio.createBufferSource(),gain=audio.createGain()
    source.buffer=buffer
    source.playbackRate.value=rate
    envelope(gain.gain,values)
    source.connect(gain).connect(master)
    source.start(begin)
    source.stop(begin+plan.seconds)
    sources.push(source)
  }
  envelope(from.fade.gain,[1,0,0,0,0])
  envelope(to.fade.gain,[0,0,0,0,1])
  layer(clips[0],from.rate,[0,.94,.94,.88,0])
  layer(clips[1],plan.rate,[0,.86,.9,.94,0])
  to.stop(plan.entry)
  to.start(false,begin)
  return ()=>{
    for(const source of sources)source.stop()
    for(const deck of [from,to])deck.fade.gain.cancelScheduledValues(audio.currentTime)
    if(audio.currentTime<begin+plan.seconds)to.stop(plan.entry)
  }
}

// Each hit is scheduled on the audio clock. The UI timer only displays progress.
export function perform(audio,master,from,to,plan,riff,begin,drums){
  const {beat,entry,times}=plan,drop=begin+plan.seconds
  const bus=audio.createGain(),sources=[]
  bus.gain.value=10**((plan.trimDB??0)/20)
  bus.connect(master)
  function time(step){
    if(!times)return begin+step*beat
    const i=Math.min(7,Math.floor(step))
    return begin+times[i]+(step-i)*(times[i+1]-times[i])
  }
  function hit(buffer,step,offset,length,gain,speed=1,dest=bus){
    const at=time(step),end=at+length
    const source=audio.createBufferSource(),amp=audio.createGain()
    source.buffer=buffer
    source.playbackRate.value=speed
    amp.gain.setValueAtTime(0,at)
    amp.gain.linearRampToValueAtTime(gain,at+.004)
    amp.gain.setValueAtTime(gain,end-.025)
    amp.gain.linearRampToValueAtTime(0,end)
    source.connect(amp).connect(dest)
    source.start(at,offset)
    source.stop(end)
    sources.push(source)
  }
  if(plan.music){
    const {instrument,notes}=plan.music
    const samples=new Map()
    for(const [step,midi,span,volume] of notes){
      if(!samples.has(midi))samples.set(midi,noteBuffer(audio,instrument,midi))
      const duration=time(Math.min(8,step+span))-time(step)
      hit(samples.get(midi),step,0,duration,volume*(riff&&!times ? .7 : 1))
    }
  }
  const kit=[0,1,2,3].map(i=>drum(audio,i))
  const halfTime=plan.pattern?plan.pattern==='broken':from.bpm>135||from.bpm<105
  const variation=plan.variation??0
  const kicks=halfTime?[[0,1.5,3.25,4,5.5,6.75],[0,.75,2.5,4,4.75,6.5],[0,1.75,3,4,5.25,7]]:
    [[0,1,2,3,4,5,6,7],[0,1,2.5,3,4,5,6.5],[0,1.5,2,3.75,4,5.5,6,7]]
  for(const t of kicks[variation]){
    if(drums&&t>=2&&t<5)continue
    const overSong=t<(plan.pivot?3:times?4:8)
    const speed=overSong?plan.music?.outRate:plan.music?.kickRate
    if(speed)hit(kit[0],t,0,.34,overSong ? .28 : .48,speed)
  }
  const accent=2**((variation-1)/12)
  for(const t of halfTime?[2,6]:[1,3,5])hit(kit[1],t,0,.22,.32,accent)
  for(let t=.5;t<7;t+=.5)hit(kit[2],t,0,.1,t%1?.24:.11,t%1?accent:accent*.9)
  const roll=[6,3,4][variation]
  for(let i=0;i<roll;i++){
    const step=8-(roll-i)*1.5/roll
    hit(kit[3],step,0,time(step+1.5/roll)-time(step),.16+i*.24/roll,accent*2**(i/12))
  }

  const out=from.fade.gain,incoming=to.fade.gain
  out.cancelScheduledValues(begin)
  out.setValueAtTime(1,begin)
  incoming.cancelScheduledValues(begin)
  if(plan.pivot){
    out.linearRampToValueAtTime(.78,time(1))
    out.linearRampToValueAtTime(0,time(3))
    const sub=drum(audio,6)
    const speed=plan.music?2**((plan.music.bass-33)/12):1
    for(const step of halfTime?[3,4.5,6]:[3,4,5,6])hit(sub,step,0,.32,.44,speed)
    incoming.setValueAtTime(0,drop)
    incoming.linearRampToValueAtTime(1,drop+.008)
  }else if(times){
    const sweep=audio.createBiquadFilter()
    sweep.type='highpass'
    sweep.frequency.setValueAtTime(35,time(2))
    sweep.frequency.exponentialRampToValueAtTime(1500,drop)
    sweep.connect(bus)
    // Never repeat a slice of the stereo song: it may contain a sung syllable.
    for(let i=2;i<8;i++){
      const count=i<5?1:i<7?2:4
      const length=times[i+1]-times[i]
      for(let n=0;n<count;n++){
        hit(drums||kit[3],i+n/count,0,length/count,drums ? .94-(i-2)*.105 : .2,plan.sourceBeat/length,sweep)
      }
    }
    out.linearRampToValueAtTime(.85,time(1))
    out.linearRampToValueAtTime(0,time(drums?3:4))
    incoming.setValueAtTime(0,time(4))
    incoming.linearRampToValueAtTime(.7,time(4)+.045)
    incoming.linearRampToValueAtTime(1,drop)
  }else{
    if(riff&&entry>=4*60/to.track.bpm){
      const speed=60/to.track.bpm/beat
      hit(riff,4,entry-4*beat*speed,4*beat,.7,speed)
    }
    out.linearRampToValueAtTime(.86,begin+beat)
    out.linearRampToValueAtTime(.62,begin+beat*6)
    out.linearRampToValueAtTime(0,drop)
    incoming.setValueAtTime(0,drop)
    incoming.linearRampToValueAtTime(1,drop+.008)
  }
  const launch=times&&!plan.pivot?time(4):drop
  to.stop(entry)
  to.start(false,launch)
  return ()=>{
    for(const source of sources)source.stop()
    bus.disconnect()
    for(const gain of [out,incoming])gain.cancelScheduledValues(audio.currentTime)
    if(audio.currentTime<drop)to.stop(entry)
  }

}
