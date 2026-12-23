// Sample pitch-class energy across the song, then compare major/minor triads.
function estimateKey(data,rate){
  const chroma=new Float64Array(12)
  const stride=Math.max(1,Math.floor(rate/4000))
  const length=Math.min(1024,Math.floor(data.length/stride))
  if(length<512)return null
  const frame=new Float32Array(length)
  for(let i=0;i<20;i++){
    const start=Math.floor((data.length-length*stride)*(i+.5)/20)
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
      chroma[note%12]+=Math.sqrt(Math.max(0,a*a+b*b-factor*a*b))
    }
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
  return key
}

export function analyze(buffer,bpm,root){
  const data=buffer.getChannelData(0),rate=buffer.sampleRate
  // Half-second midrange levels flag busy overlaps, not individual vocal stems.
  const mids=[]
  let power=0,low=0,high=0
  const slow=1-Math.exp(-2*Math.PI*250/rate),fast=1-Math.exp(-2*Math.PI*3200/rate)
  const step=Math.round(rate/2)
  for(let i=0;i<data.length;i+=step){
    let mid=0
    const end=Math.min(data.length,i+step)
    for(let j=i;j<end;j++){
      const x=data[j]
      low+=slow*(x-low)
      high+=fast*(x-high)
      power+=x*x
      mid+=(high-low)**2
    }
    mids.push(Math.sqrt(mid/(end-i)))
  }
  const rms=Math.sqrt(power/data.length)
  const energy=Math.max(0,Math.min(100,Math.round(100+50*Math.log10(rms)+((bpm||120)-120)*.6)))
  // Demo sequences use a minor pattern and supply their tonic in Hz.
  const key=root?{root:Math.round(69+12*Math.log2(root/440))%12,minor:true}:estimateKey(data,rate)
  return {key,energy,mids}
}

export function keyLabel(key){
  return key?['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][key.root]+(key.minor?'m':''):'—'
}

function compatible(a,b){
  if(!a||!b)return false
  const major=k=>k.root+(k.minor?3:0)
  return [0,5,7].includes((major(a)-major(b)+12)%12)
}

export function chooseTrack(current,bpm,pool){
  const cost=t=>{
    const delta=Math.abs(bpm/t.bpm-1)
    const tempo=delta<=.12?delta*100:25
    return tempo+Math.abs(t.energy-current.energy)*.2-(compatible(current.key,t.key)?4:0)
  }
  return pool.reduce((best,t)=>!best||cost(t)<cost(best)?t:best,null)
}

function busy(track,at){
  const levels=track.mids.slice(Math.floor(at*2),Math.floor(at*2)+6)
  return levels.some(x=>x>.085)
}

export function transition(from,to,position,rate,now=false){
  const ratio=rate*from.bpm/to.bpm
  const matched=ratio>=.88&&ratio<=1.12
  const beat=60/from.bpm,origin=from.origin??0
  const entry=matched?(to.origin??0):0
  const atBar=t=>origin+Math.ceil((t-origin)/beat/4)*4*beat
  const bars=Math.floor((from.duration-origin+.01)/beat/4)
  const start=matched?(now?atBar(position+.05):origin+(bars-4)*4*beat):0
  if(matched&&start>=position&&start+beat*4<=from.duration+.01&&to.duration-entry>8*60/to.bpm){
    const crowded=busy(from,start)&&busy(to,entry)
    const beats=crowded||now||to.duration-entry<32*60/to.bpm?4:16
    const count=Math.min(beats,Math.floor((from.duration-start+.01)/beat/4)*4)
    return {start,entry,rate:ratio,beats:count,seconds:count*beat/rate,crowded}
  }
  const seconds=Math.min(3,(from.duration-position)/rate*.8,to.duration/3)
  return {start:now?position:from.duration-seconds*rate,entry:0,rate:1,beats:0,seconds,crowded:false}
}
