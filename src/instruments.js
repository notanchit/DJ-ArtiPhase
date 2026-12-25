// Only scan the two decoded cues. The library's one-second chroma cache
// cannot distinguish a detuned recording from concert pitch.
export function cueChord(buffer,at){
  const data=buffer.getChannelData(0),stride=Math.max(1,Math.floor(buffer.sampleRate/4000))
  const hz=buffer.sampleRate/stride,frame=new Float32Array(Math.round(.4*hz))
  const bins=Array(12).fill(0)
  let x=0,y=0
  for(const offset of [.08,.55,1.02]){
    const start=Math.round((at+offset)*buffer.sampleRate)
    if(start+frame.length*stride>data.length)break
    for(let j=0;j<frame.length;j++){
      let sum=0
      for(let k=0;k<stride;k++)sum+=data[start+j*stride+k]
      frame[j]=sum/stride*(1-Math.cos(2*Math.PI*j/frame.length))
    }
    const peaks=[]
    let a=0,b=0
    for(let step=47*8;step<=84*8;step++){
      const factor=2*Math.cos(2*Math.PI*440*2**((step/8-69)/12)/hz)
      let u=0,v=0
      for(let j=0;j<frame.length;j++){
        const next=frame[j]+factor*u-v
        v=u
        u=next
      }
      const power=u*u+v*v-factor*u*v
      if(b>a&&b>=power){
        const correction=.5*(power-a)/(2*b-a-power)
        peaks.push({note:(step-1+correction)/8,power:b})
      }
      a=b;b=power
    }
    peaks.sort((a,b)=>b.power-a.power)
    for(const {note,power} of peaks.slice(0,6)){
      if(power<1||power<peaks[0].power*.05)break
      const weight=Math.sqrt(power)
      bins[Math.round(note)%12]+=weight
      x+=weight*Math.cos(2*Math.PI*note)
      y+=weight*Math.sin(2*Math.PI*note)
    }
  }
  const total=bins.reduce((a,b)=>a+b,0)
  if(!total||Math.hypot(x,y)<.5*total)return
  const key=chord({pitches:[bins]},0)
  if(!key)return
  const {root,minor}=key
  const third=bins[(root+(minor?3:4))%12],fifth=bins[(root+7)%12]
  if(bins[root]<total*.15||third+fifth<total*.18||bins[root]+third+fifth<total*.65)return
  return {...key,tuning:Math.round(100*Math.atan2(y,x)/(2*Math.PI))/100,third:third>total*.1}
}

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

export function cueKeys(from,to,plan){
  const detect=(track,at)=>track.buffer?cueChord(track.buffer,at):chord(track,at)
  return {outgoing:detect(from,plan.start),incoming:detect(to,plan.entry)}
}

// Prefer a common tonic, but also allow relative major/minor and fine
// tuning of an existing fifth. Never transpose an already compatible pair.
export function pitchMatch(from,to,plan,offset=0){
  if((!plan.remix&&!plan.beats)||plan.bridge)return 0
  const {outgoing:a,incoming:b}=plan.keys??cueKeys(from,to,plan)
  if(!a||!b)return 0
  const relative=a.minor===b.minor?0:a.minor?3:-3
  if(relative&&(a.third===false||b.third===false))return 0
  let shift=(a.root+relative+(a.tuning??0)+offset-b.root-(b.tuning??0)+18)%12-6
  if(!relative&&Math.abs(Math.abs(shift)-5)<.4)shift-=5*Math.sign(shift)
  const voices=to.vocals?.slice(Math.floor(plan.entry*2),Math.floor(plan.entry*2)+8)
  if(Math.abs(shift)<.05||Math.abs(shift)>(voices?.some(x=>x>=25)?1:2))return 0
  return Math.round(shift*100)/100
}

export function arrange(from,to,plan){
  const {incoming:key,outgoing}=plan.keys??cueKeys(from,to,plan)
  if(!key)return
  const i=Math.floor(plan.entry*2)
  const frames=to.sections?.slice(i,i+6)??[]
  const treble=frames.reduce((s,f)=>s+f[3],0)/(frames.length||1)
  const busy=to.vocals?.slice(i,i+4).some(v=>v>=30)
  const instrument=busy||to.bpm<100?'Electric piano':
    to.energy>=78&&to.bpm>=125?'Synth pluck':treble<-15?'Mallets':'Guitar'
  const tonic=(key.root+(key.tuning??0)+(plan.shift||0)+12)%12
  const root=tonic+(tonic>7?48:60)
  const tones=[root,root+(key.third===false?7:key.minor?3:4),root+7,root+12]
  const shared=outgoing&&tones.filter(note=>[0,outgoing.minor?3:4,7].some(interval=>{
    const delta=note-outgoing.root-(outgoing.tuning??0)-(plan.fromShift||0)-interval
    return Math.abs(delta-12*Math.round(delta/12))<.12
  }))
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
    const overlap=!plan.pivot&&t<(plan.times?4:8)
    if(overlap&&!shared?.length)continue
    const pitch=overlap?shared[n%shared.length]:tones[n]
    notes.push([t,pitch,instrument==='Electric piano'?1.1:.8,busy ? .12 : .2])
  }
  if(plan.pivot)notes.push([7,root,.86,.19])
  if(!notes.length)return
  // The synthesized kick settles around 48 Hz; keep its fundamental in the low register.
  const kickRateFor=n=>440*2**((24+(n+12)%12-69)/12)/48
  const outRate=outgoing&&kickRateFor(outgoing.root+(outgoing.tuning??0)+(plan.fromShift||0))
  return {instrument,notes,bass:root-24,kickRate:kickRateFor(tonic),outRate}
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
