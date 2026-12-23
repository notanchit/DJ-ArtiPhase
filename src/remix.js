import {drum} from './performance.js'

// Find a strong bar after a lift, not just the loudest single transient.
export function dropCue(track,riff){
  const bar=240/track.bpm
  const data=riff?.getChannelData(0)
  let best=-Infinity,cue
  for(let t=(track.origin??0)+bar;t<=Math.min(60,track.duration-12);t+=bar){
    const i=Math.floor(t*2)
    const level=j=>track.sections[j]?.[0]??-60
    const body=(level(i)+level(i+1)+level(i+2)+level(i+3))/4
    if(body<-35||level(i)<-40)continue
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
    const score=body+.55*lift+.35*track.sections[i][1]-.03*t+.5*riffLevel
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
    const target=Math.max(first,position+24*rate,Math.min(65,from.duration*.42))
    if(target+2*bar>from.duration)return
    for(let t=nextBar(target);t<=Math.min(target+8*bar,from.duration-2*bar);t+=bar){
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
  if(!landing||landing.at<4*target)return
  let loop
  for(let i=-12;i<2;i++){
    const hit=attack(from.buffer,plan.start+i*sourceBeat)
    if(!hit||hit.at+sourceBeat>from.duration)continue
    const voice=from.vocals?.[Math.floor(hit.at*2)]??0
    if(voice>=50)continue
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

// Each hit is scheduled on the audio clock. The UI timer only displays progress.
export function perform(audio,master,from,to,plan,riff,begin){
  const {beat,entry,times}=plan,drop=begin+plan.seconds
  const bus=audio.createGain(),sources=[]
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
  const kit=[0,1,2,3].map(i=>drum(audio,i))
  const halfTime=from.bpm>135||from.bpm<105
  const kicks=times?[0,1,4,5,6,7]:halfTime?[0,1.5,3.25,4,5.5,6.75]:[0,1,2,2.75,3,4,5,6]
  for(const t of kicks)hit(kit[0],t,0,.34,times ? .55 : .81)
  for(const t of halfTime?[2,6]:[1,3,5])hit(kit[1],t,0,.22,.32)
  for(let t=.5;t<7;t+=.5)hit(kit[2],t,0,.1,t%1?.24:.11)
  for(let i=0;i<6;i++)hit(kit[3],6.5+i/4,0,(plan.target??beat)/4,.16+i*.045,1+i*.08)

  const out=from.fade.gain,incoming=to.fade.gain
  out.cancelScheduledValues(begin)
  out.setValueAtTime(1,begin)
  incoming.cancelScheduledValues(begin)
  if(times){
    const sweep=audio.createBiquadFilter()
    sweep.type='highpass'
    sweep.frequency.setValueAtTime(35,time(2))
    sweep.frequency.exponentialRampToValueAtTime(1500,drop)
    sweep.connect(bus)
    // Re-trigger with short envelopes instead of hard loop boundaries.
    for(let i=2;i<8;i++){
      const count=i<5?1:i<7?2:4
      const length=times[i+1]-times[i]
      for(let n=0;n<count;n++){
        hit(from.track.buffer,i+n/count,plan.loopAt,length/count,.94-(i-2)*.105,plan.sourceBeat/length,sweep)
      }
    }
    out.linearRampToValueAtTime(.85,time(2)-.045)
    out.linearRampToValueAtTime(0,time(2))
    incoming.setValueAtTime(0,time(4))
    incoming.linearRampToValueAtTime(.7,time(4)+.045)
    incoming.linearRampToValueAtTime(1,drop)
  }else{
    hooks(hit,to.track,riff,entry,beat,halfTime)
    out.linearRampToValueAtTime(.86,begin+beat)
    out.linearRampToValueAtTime(.62,begin+beat*6)
    out.linearRampToValueAtTime(0,drop-beat*.5)
    incoming.setValueAtTime(0,drop)
    incoming.linearRampToValueAtTime(1,drop+.008)
  }
  const launch=times?time(4):drop
  to.stop(entry)
  to.start(false,launch)
  return ()=>{
    for(const source of sources)source.stop()
    bus.disconnect()
    for(const gain of [out,incoming])gain.cancelScheduledValues(audio.currentTime)
    if(audio.currentTime<drop)to.stop(entry)
  }

}

function hooks(hit,track,riff,entry,beat,halfTime){
  // Reorder the incoming instrumental into a call, response and accelerating roll.
  const slice=60/track.bpm
  const motif=halfTime?[0,1,3,2]:[0,2,1,3]
  // Bring quiet stems forward without boosting silence or separation bleed.
  const data=riff?.getChannelData(0)
  let power=0,count=0
  if(data){
    for(let i=Math.floor(entry*riff.sampleRate);i<(entry+4*slice)*riff.sampleRate&&i<data.length;i+=8){
      power+=data[i]**2
      count++
    }
  }
  const rms=Math.sqrt(power/Math.max(1,count))
  const sample=rms>.008?riff:track.buffer
  const level=sample===riff?Math.min(2.5,.21/rms):.85
  const chop=(t,n,len,gain)=>hit(sample,t,entry+n*slice,Math.min(len*beat,slice),gain*level)
  chop(0,motif[0],.8,.4)
  chop(1.5,motif[1],.45,.48)
  chop(2,motif[2],.9,.55)
  chop(3.5,motif[1],.45,.55)
  for(let i=0;i<4;i++)chop(4+i*.5,motif[i],.46,.72)
  for(let i=0;i<6;i++)chop(6+i*.25,0,.23,.77)

}
