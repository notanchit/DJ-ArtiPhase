import {distance,predict,section} from './continuity.js'
import {remixPlan} from './remix.js'
import model from './continuity.json' with {type:'json'}

export const trainingTracks=model.tracks

// Keep local pitch profiles: a song's breakdown and chorus can be in different keys.
function harmony(data,rate){
  const chroma=new Float64Array(12)
  const pitches=[]
  const stride=Math.max(1,Math.floor(rate/4000))
  const length=Math.min(1024,Math.floor(data.length/stride))
  if(length<512)return {key:null,pitches}
  const frame=new Float32Array(length)
  for(let i=0;i<data.length;i+=rate){
    const local=new Float64Array(12)
    const start=Math.min(data.length-length*stride,i+Math.floor(rate*.25))
    for(let j=0;j<length;j++){
      let sum=0
      for(let k=0;k<stride;k++)sum+=data[start+j*stride+k]
      frame[j]=sum/stride*(1-Math.cos(2*Math.PI*j/length))
    }
    for(let note=36;note<84;note++){
      const freq=440*2**((note-69)/12)
      const factor=2*Math.cos(2*Math.PI*freq*stride/rate)
      let a=0,b=0
      for(let j=0;j<length;j++){
        const next=frame[j]+factor*a-b
        b=a
        a=next
      }
      local[note%12]+=Math.sqrt(Math.max(0,a*a+b*b-factor*a*b))
    }
    const mean=local.reduce((a,b)=>a+b,0)/12
    pitches.push(Array.from(local,(x,k)=>{
      chroma[k]+=x
      return Math.round(100*Math.max(0,x-mean)/(mean||1))
    }))
  }
  const total=chroma.reduce((a,b)=>a+b,0)
  let best=.38,key=null
  for(let root=0;root<12;root++){
    for(const third of [3,4]){
      const score=(chroma[root]+.9*chroma[(root+third)%12]+.9*chroma[(root+7)%12])/total
      if(score>best){
        best=score
        key={root,minor:third===3}
      }
    }
  }
  return {key,pitches}
}

export function analyze(buffer,bpm,root){
  const data=buffer.getChannelData(0),rate=buffer.sampleRate
  // Half-second midrange levels flag busy overlaps, not individual vocal stems.
  const mids=[],sections=[]
  let power=0,low=0,high=0
  const slow=1-Math.exp(-2*Math.PI*250/rate),fast=1-Math.exp(-2*Math.PI*3200/rate)
  const step=Math.round(rate/2)
  for(let i=0;i<data.length;i+=step){
    let mid=0,bass=0,treble=0,sum=0,peak=0
    const end=Math.min(data.length,i+step)
    for(let j=i;j<end;j++){
      const x=data[j]
      low+=slow*(x-low)
      high+=fast*(x-high)
      sum+=x*x
      peak=Math.max(peak,Math.abs(x))
      bass+=low*low
      treble+=(x-high)**2
      mid+=(high-low)**2
    }
    power+=sum
    const level=Math.sqrt(sum/(end-i))
    const db=x=>Math.max(-60,20*Math.log10(x))
    sections.push([db(level),db(Math.sqrt(bass/(end-i)))-db(level),
      db(Math.sqrt(mid/(end-i)))-db(level),db(Math.sqrt(treble/(end-i)))-db(level),db(peak)-db(level)])
    mids.push(Math.sqrt(mid/(end-i)))
  }
  const rms=Math.sqrt(power/data.length)
  const energy=Math.max(0,Math.min(100,Math.round(100+50*Math.log10(rms)+((bpm||120)-120)*.6)))
  // Demo sequences use a minor pattern and supply their tonic in Hz.
  const {key,pitches}=harmony(data,rate)
  return {key:root?{root:Math.round(69+12*Math.log2(root/440))%12,minor:true}:key,energy,mids,sections,pitches}
}

export function keyLabel(key){
  return key?['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][key.root]+(key.minor?'m':''):'—'
}

function compatible(a,b){
  if(!a||!b)return false
  const major=k=>k.root+(k.minor?3:0)
  return [0,5,7].includes((major(a)-major(b)+12)%12)
}

function canMatch(from,to,ratio){
  return from.stable!==false&&to.stable!==false&&ratio>=.88&&ratio<=1.12
}

export function chooseTrack(current,bpm,pool,position=0,rate=1){
  return chooseMix(current,bpm,pool,position,rate)?.track??null
}

// Cosine similarity of the prominent notes around the actual handoff, not a global key guess.
function notes(track,at){
  if(!track.pitches)return
  const result=Array(12).fill(0)
  const i=Math.max(0,Math.floor(at))
  for(const frame of track.pitches.slice(i,i+4))frame.forEach((x,k)=>result[k]+=x)
  const norm=Math.hypot(...result)
  if(norm)return result.map(x=>x/norm)
}

function fit(from,to,plan,rate){
  if(!from.sections||!to.sections)return {cost:0}
  const exit=plan.start+plan.seconds*rate/2-2
  const a=section(from.sections,exit),b=section(to.sections,plan.entry)
  const level=Math.abs(a[0]-b[0])
  const x=notes(from,exit),y=notes(to,plan.entry)
  const harmony=x&&y?x.reduce((sum,n,k)=>sum+n*y[k],0):.5
  const continuity=predict(distance(a,b),model)
  const clash=plan.remix&&!to.vocals&&overlap(from,to,plan.start,plan.entry,Math.min(4,plan.seconds),rate,1)>8
  const cost=level*.85+Math.abs(a[2]-b[2])*.5+9*(1-harmony)+10*(1-continuity)+(clash?6:0)
  return {cost,level,harmony,continuity,clash}
}

function rankMixes(current,bpm,pool,position,rate,remix,now){
  const choices=[]
  for(const t of pool){
    const ratio=bpm/t.bpm
    const gap=ratio>0&&Number.isFinite(ratio)?Math.abs(Math.log2(ratio)):1
    const steady=canMatch(current,t,ratio)
    let plan=remix&&steady&&Math.abs(ratio-1)<=.055&&remixPlan(current,t,position,rate,now)
    let match=plan&&fit(current,t,plan,rate)
    if(!plan||match.level>5||match.harmony<.25||match.continuity<.25||match.clash){
      plan=transition(current,t,position,rate,now)
      match=fit(current,t,plan,rate)
      if(plan.beats>4&&(match.harmony<.25||match.level>5||match.continuity<.25)){
        plan.seconds*=4/plan.beats
        plan.beats=4
      }
    }
    const cost=gap*110+(gap>.1?12:0)+(steady?0:6)+(t.stable===false?3:0)+Math.abs(t.energy-current.energy)*.2
      -(compatible(current.key,t.key)?4:0)+match.cost+(plan.crowded?4:0)-(plan.remix?5:0)
    choices.push({track:t,plan,cost,match})
  }
  return choices.sort((a,b)=>a.cost-b.cost)
}

export function chooseMix(current,bpm,pool,position=0,rate=1,remix=false,now=false){
  return rankMixes(current,bpm,pool,position,rate,remix,now)[0]
}

// Look ahead only among competitive handoffs. A good follow-up can't rescue a bad first mix.
export function planSet(history,pool,position,rate,remix,ratings=[],shuffle=false){
  const current=history.at(-1),bpm=current.bpm*rate
  const recent=history.slice(-3)
  const trend=(current.energy-recent[0].energy)/Math.max(1,recent.length-1)
  const target=current.energy+Math.max(-6,Math.min(6,trend))
  const choices=rankMixes(current,bpm,pool,position,rate,remix,false)
  const same=(saved,track)=>saved?.digest?saved.digest===track.digest:
    saved?.title&&saved.title===track.title&&saved.bpm===track.bpm
  for(const c of choices){
    c.rating=ratings.findLast(r=>same(r?.from,current)&&same(r.to,c.track))?.rating
    c.cost+=c.rating==='bad'?15:c.rating==='good'?-3:0
    c.cost+=Math.abs(c.track.energy-target)*.18
  }
  choices.sort((a,b)=>a.cost-b.cost)
  let shortlist=choices
  if(shuffle){
    const close=choices.filter(c=>c.cost<=choices[0].cost+6&&c.track.language!==current.language)
    const groups=[...new Set(close.map(c=>c.track.language))]
    if(groups.length){
      const pick=groups[Math.floor(Math.random()*groups.length)]
      shortlist=close.filter(c=>c.track.language===pick)
    }
  }
  const limit=shortlist[0].cost+4
  let best,score=Infinity
  for(const c of shortlist.slice(0,4)){
    if(c.cost>limit)break
    const {track,plan,match}=c
    const after=plan.entry+plan.seconds*plan.rate
    const nextBpm=track.bpm*plan.rate
    const options=pool.filter(t=>t!==track)
    const proximity=t=>Math.abs(t.bpm-nextBpm)+.25*Math.abs(t.energy-track.energy)
    options.sort((a,b)=>proximity(a)-proximity(b))
    const follow=chooseMix(track,nextBpm,options.slice(0,10),after,plan.rate,remix)
    const total=c.cost+.22*Math.min(24,follow?.cost??0)
    if(total>=score)continue
    score=total
    const reasons=[]
    if(c.rating==='good')reasons.push('You rated this pair Smooth')
    if(bpm&&track.bpm)reasons.push(`${+bpm.toFixed(1)} → ${track.bpm} BPM`)
    if(match.harmony>=.65)reasons.push('similar notes')
    if(match.level<=2)reasons.push('even loudness')
    if(Math.abs(track.energy-target)<=5)reasons.push('fits the energy trend')
    if(follow)reasons.push(`possible follow-up: ${follow.track.title}`)
    best={track,plan,reason:reasons.join(' · ')}
  }
  return best
}

function busy(track,at){
  const i=Math.floor(at*2)
  return track.vocals?track.vocals[i]>=25:track.mids[i]>.085
}

function overlap(from,to,start,entry,seconds,rate,ratio){
  let clashes=0
  for(let t=0;t<seconds;t+=.125){
    if(busy(from,start+t*rate)&&busy(to,entry+t*ratio))clashes++
  }
  return clashes
}

// Compare nearby exit/entry points. Silence and competing vocals override similarity.
function windowFor(from,to,position,rate,now,start,entry,seconds,ratio,step){
  const trained=from.sections&&to.sections
  const mapped=from.vocals||to.vocals
  let best,cost=Infinity
  for(let i=0;i<=(now||(!trained&&!mapped)?0:3);i++){
    const exit=start-i*step
    if(exit<position)break
    const a=trained&&section(from.sections,exit+seconds*rate/2-4)
    for(let j=0;j<=(trained?2:0);j++){
      const cue=entry+j*step*ratio/rate
      if(j&&cue+seconds*ratio+4>to.duration)break
      const b=trained&&section(to.sections,cue+seconds*ratio/2)
      const continuity=trained?predict(distance(a,b),model):0
      const clashes=overlap(from,to,exit,cue,seconds,rate,ratio)
      const quiet=trained&&Math.min(a[0],b[0],to.sections[Math.floor(cue*2)]?.[0]??-60)<-40
      const penalty=(quiet?2:0)+(clashes?1+clashes*.05:0)+.04*(i+j)-continuity
      if(penalty<cost){
        cost=penalty
        best={start:exit,entry:cue,continuity,crowded:clashes>0}
      }
    }
  }
  return best
}

export function transition(from,to,position,rate,now=false){
  const ratio=rate*from.bpm/to.bpm
  const matched=canMatch(from,to,ratio)
  const beat=60/from.bpm,origin=from.origin??0
  const entry=matched?(to.origin??0):0
  const atBar=t=>origin+Math.ceil((t-origin)/beat/4)*4*beat
  const bars=Math.floor((from.duration-origin+.01)/beat/4)
  const start=matched?(now?atBar(position+.05):origin+(bars-4)*4*beat):0
  if(matched&&start>=position&&start+beat*4<=from.duration+.01&&to.duration-entry>8*60/to.bpm){
    const maxBeats=now||to.duration-entry<32*60/to.bpm?4:16
    const span=beat*maxBeats/rate
    const window=windowFor(from,to,position,rate,now,start,entry,span,ratio,4*beat)
    const beats=window.crowded?4:maxBeats
    return {...window,rate:ratio,beats,seconds:beats*beat/rate}
  }
  let seconds=Math.min(3,(from.duration-position)/rate*.8,to.duration/3)
  const window=windowFor(from,to,position,rate,now,now?position:from.duration-seconds*rate,0,seconds,1,rate)
  if(window.crowded)seconds=Math.min(.75,seconds)
  return {...window,rate:1,beats:0,seconds}
}
