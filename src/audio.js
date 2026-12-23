export const demos = [
  ['Night Drive','Kairo',124, 55,'#245eff'],
  ['Solar Flare','Nova Vale',126, 82.407,'#ff6126'],
  ['Deep Current','Sora',120, 73.416,'#009a90'],
  ['After Hours','Miro',124, 110,'#9f4cdc'],
  ['Heatwave','Analog Coast',128, 61.735,'#ffac13']
].map(([title,artist,bpm,root,color],index)=>({title,artist,bpm,root,color,index,duration:256*60/bpm}))

// Arrange the eight-bar loop into an intro, two builds and a breakdown.
export function synth(track) {
  const sampleRate=24000, beat=60/track.bpm
  const size=Math.round(sampleRate*beat*32)
  const buffer=new AudioBuffer({length:size*8,numberOfChannels:1,sampleRate})
  const samples=buffer.getChannelData(0)
  const notes=[0,7,12,15,10,7,3,12]
  const {sin,exp,PI}=Math
  for(let i=0;i<size;i++){
    const beats=i/(sampleRate*beat), n=Math.floor(beats), t=(beats-n)*beat
    const f=track.root*2**([0,-2,3,-5][n>>3]/12)
    const noise=2*Math.random()-1
    const kick=.68*exp(-13*t)*sin(2*PI*(49*t-1.55*exp(-95*t)))
    const hat=noise*.15*exp(-80*Math.abs(t-beat/2))
    const clap=n%2 ? noise*.21*exp(-26*t) : 0
    const bass=.3*sin(2*PI*f*t)*sin(PI*t/beat)**2
    const step=Math.floor(beats*2)
    const u=t%(beat/2)
    const phase=2*PI*f*2**(notes[(step+track.index*3)%8]/12)*2*u
    const lead=(step%3||n>23) ? .17*(sin(phase)+.28*sin(2*phase))*exp(-11*u)*Math.min(1,300*u):0
    samples[i]=(kick+hat+clap+bass+lead)*Math.min(1,(beat-t)*250)
  }
  for(let bar=1;bar<8;bar++){
    for(let i=0;i<size;i++){
      const t=i/size, beat=Math.floor(t*32)
      const build=bar===(track.index%2?2:3)||bar===5
      const breakdown=bar===(track.index%2?1:4)
      const gain=build ? .32+.68*t : breakdown ? .24+.2*t : bar===7 ? 1-.8*t : 1
      const accent=.87+.12*Math.cos((beat+track.index)*2.2)
      samples[bar*size+i]=samples[i]*gain*accent
    }
  }
  return buffer
}

// Fit a constant beat interval and offset to the first minute of transients.
export function beatGrid(buffer,start=0){
  const data=buffer.getChannelData(0).subarray(start*buffer.sampleRate), hop=Math.round(buffer.sampleRate/200)
  const hz=buffer.sampleRate/hop
  const onset=new Float32Array(Math.min(60*hz,Math.floor(data.length/hop)))
  let previous=0,previousPeak=0,total=0,strongest=0
  for(let i=0;i<onset.length;i++){
    let power=0,peak=0
    for(let j=i*hop;j<(i+1)*hop;j++){
      power+=data[j]**2
      peak=Math.max(peak,Math.abs(data[j]))
    }
    const rms=Math.sqrt(power/hop)
    onset[i]=Math.max(0,rms-previous*1.1)+Math.max(0,peak-previousPeak*1.1)
    total+=onset[i]
    strongest=Math.max(strongest,onset[i])
    previous=rms
    previousPeak=peak
  }
  if(total<3*strongest||!total)return {}
  let best=0,bpm,origin=0
  const bins=new Float64Array(Math.ceil(hz))
  for(let tenth=800;tenth<=1700;tenth++){
    const period=600*hz/tenth
    const count=Math.round(period)
    bins.fill(0)
    for(let i=0;i<onset.length;i++){
      if(onset[i])bins[Math.round(i/period*count)%count]+=onset[i]
    }
    for(let i=0;i<count;i++){
      const score=bins[i]+.7*(bins[(i+1)%count]+bins[(i+count-1)%count])-3*total/count
      if(score>best){
        best=score
        bpm=tenth/10
        origin=i/count*period/hz
      }
    }
  }
  return {bpm,origin}
}

// Check the predicted beat positions against a second fit near the mix-out.
// Keep the original grid available for manual use even if Auto DJ declines it.
export function autoGrid(buffer){
  const grid=beatGrid(buffer)
  const start=Math.floor(Math.max(buffer.duration/2,buffer.duration-60))
  if(!grid.bpm||start<8)return {...grid,stable:false}
  const tail=beatGrid(buffer,start)
  if(!tail.bpm)return {...grid,stable:false}
  const beat=60/grid.bpm
  const elapsed=start+tail.origin-grid.origin
  const drift=Math.abs(elapsed-Math.round(elapsed/beat)*beat)
  return {...grid,stable:Math.abs(tail.bpm-grid.bpm)<.2&&drift<=.04}
}

export function nearestBeat(track,t){
  const beat=60/track.bpm
  const origin=track.origin??0
  const n=Math.round((t-origin)/beat)
  return origin+Math.max(0,Math.min(n,Math.ceil((track.duration-origin)/beat)-1))*beat
}

// A 2 ms peak envelope keeps scrolling independent of the track length.
export function envelope(buffer){
  const data=buffer.getChannelData(0)
  const peaks=new Float32Array(Math.ceil(buffer.duration*500))
  for(let i=0;i<peaks.length;i++){
    const end=Math.min(data.length,Math.floor((i+1)*buffer.sampleRate/500))
    for(let j=Math.floor(i*buffer.sampleRate/500);j<end;j++)peaks[i]=Math.max(peaks[i],Math.abs(data[j]))
  }
  return peaks
}

export function drawLane(canvas,track,time,span,color){
  const ctx=canvas.getContext('2d'),{width:w,height:h}=canvas
  const left=time-span/2
  ctx.clearRect(0,0,w,h)
  ctx.fillStyle=color
  for(let x=0;x<w;x+=3){
    const start=Math.floor((left+x*span/w)*500)
    const end=Math.ceil((left+(x+3)*span/w)*500)
    let peak=0
    for(let j=Math.max(0,start);j<Math.min(end,track.peaks.length);j++)peak=Math.max(peak,track.peaks[j])
    const size=Math.min(1,peak)*h*.94
    ctx.fillRect(x,(h-size)/2,2.5,size)
  }
  if(!track.bpm)return
  const origin=track.origin??0, beat=60/track.bpm
  for(let i=Math.max(0,Math.ceil((left-origin)/beat));;i++){
    const t=origin+i*beat
    if(t>=track.duration||t>=left+span)break
    const x=Math.round((t-left)*w/span)
    ctx.fillStyle=i%4?'#ffffff60':'#ffffffbb'
    ctx.fillRect(x,0,i%4?1:2,h)
    ctx.fillRect(x-3,0,7,5)
  }
}

export function waveform(canvas,buffer,color){
  const ctx=canvas.getContext('2d'), {width:w,height:h}=canvas
  const data=buffer.getChannelData(0)
  ctx.clearRect(0,0,w,h)
  for(let x=0;x<w;x+=5){
    const start=Math.floor(x/w*data.length), end=Math.floor((x+5)/w*data.length)
    let sum=0,peak=0
    for(let i=start;i<end;i++){
      peak=Math.max(peak,Math.abs(data[i]))
      sum+=data[i]**2
    }
    const height=Math.min(h*.49,Math.sqrt(sum/Math.max(1,end-start))*h*1.6)
    ctx.fillStyle=color+'88'
    ctx.fillRect(x,(1-peak)*h/2,3,peak*h)
    ctx.fillStyle=color
    ctx.fillRect(x,h/2-height,3,2*height+1)
  }
}
