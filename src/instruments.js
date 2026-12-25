// Estimate a local chord from the pitch distribution, not the order of notes.
function chord(track,at){
  const bins=Array(12).fill(0),i=Math.floor(at)
  for(const frame of track.pitches?.slice(i,i+4)??[]){
    frame.forEach((v,k)=>bins[k]+=v)
  }
  const total=bins.reduce((a,b)=>a+b,0)
  let best=.38*total,result=track.key
  for(let root=0;root<12;root++){
    for(const third of [3,4]){
      const score=bins[root]+.88*bins[(root+third)%12]+.95*bins[(root+7)%12]
      if(score>best){best=score;result={root,minor:third===3}}
    }
  }
  return result
}

// Move only to a nearby tonic of the same mode. A fifth already fits.
export function pitchMatch(from,to,plan,offset=0){
  if(!plan.remix||plan.bridge)return 0
  const a=chord(from,plan.start)
  const b=chord(to,plan.entry+(plan.times&&!plan.pivot?4*plan.target:0))
  if(!a||!b||a.minor!==b.minor)return 0
  const shift=(a.root+Math.round(offset)-b.root+18)%12-6
  const voices=to.vocals?.slice(Math.floor(plan.entry*2),Math.floor(plan.entry*2)+8)
  return Math.abs(shift)<=(voices?.some(x=>x>=25)?1:2)?shift:0
}

export function arrange(from,to,plan){
  const landing=plan.entry+(plan.times&&!plan.pivot?4*plan.target:0)
  const key=chord(to,landing)
  if(!key)return
  const i=Math.floor(landing*2)
  const frames=to.sections?.slice(i,i+6)??[]
  const treble=frames.reduce((s,f)=>s+f[3],0)/(frames.length||1)
  const busy=to.vocals?.slice(i,i+4).some(v=>v>=30)
  const instrument=busy||to.bpm<100?'Electric piano':
    to.energy>=78&&to.bpm>=125?'Synth pluck':treble<-15?'Mallets':'Guitar'
  const tonic=(key.root+(plan.shift||0)+12)%12
  const root=tonic+(tonic>7?48:60)
  const tones=[root,root+(key.minor?3:4),root+7,root+12]
  const outgoing=chord(from,plan.start)
  const shared=outgoing&&tones.filter(note=>[0,outgoing.minor?3:4,7].includes((note-outgoing.root-(plan.fromShift||0)+12)%12))
  const start=plan.pivot?3:plan.times?2:4
  const notes=[]
  // Only use shared tones while the outgoing harmony is still audible.
  if(!plan.pivot&&shared?.length&&(from.vocals?.[Math.floor(plan.start*2+2)]??0)<25){
    notes.push([1.5,shared[0],.45,.09])
  }
  const motif=plan.variation===2?[[0,2],[1,1],[1.75,0],[2.5,2],[3.25,1]]:
    plan.variation===1?[[0,1],[.75,2],[1.25,3],[2.5,0],[3,2]]:
    plan.pattern==='broken'?[[0,0],[.75,2],[1.5,1],[2.75,3]]:[[0,0],[.5,1],[1.5,2],[2,3],[3,2]]
  for(const [step,n] of motif){
    const t=start+step
    if(busy&&t>=4&&n!==0&&n!==2)continue
    if(!plan.times&&!shared?.length&&t<6)continue
    const pitch=!plan.times&&t<6?shared[n%shared.length]:tones[n]
    notes.push([t,pitch,instrument==='Electric piano'?1.1:.8,busy ? .12 : .2])
  }
  if(plan.pivot)notes.push([7,root,.86,.19])
  if(!notes.length)notes.push([7,root,.8,.12])
  // The synthesized kick settles around 48 Hz; keep its fundamental in the low register.
  const kick=24+tonic
  return {instrument,notes,bass:root-24,kickRate:440*2**((kick-69)/12)/48}
}

// Render short dry one-shots. Each voice has its own attack and partial decay.
export function noteBuffer(audio,instrument,midi){
  const buffer=audio.createBuffer(1,audio.sampleRate,audio.sampleRate)
  const data=buffer.getChannelData(0),hz=440*2**((midi-69)/12)
  const {sin,exp,PI}=Math
  for(let i=0;i<data.length;i++){
    const t=i/audio.sampleRate,p=2*PI*hz*t
    let x
    if(instrument==='Guitar'){
      x=.59*sin(p)+.29*sin(2.002*p)*exp(-4*t)+.17*sin(3.007*p)*exp(-9*t)+.11*sin(5.018*p)*exp(-24*t)
    }else if(instrument==='Electric piano'){
      x=.64*sin(p+1.3*exp(-9*t)*sin(2*p))+.16*sin(1.003*p)
    }else if(instrument==='Mallets'){
      x=.76*sin(p)+.24*sin(3.98*p)*exp(-15*t)+.1*sin(9.1*p)*exp(-35*t)
    }else{
      x=.57*sin(p)+.27*sin(1.006*p)+.22*sin(2*p)*exp(-8*t)+.15*sin(4*p)*exp(-14*t)
    }
    data[i]=x*exp(-(instrument==='Mallets'?8:4)*t)
  }
  return buffer
}
