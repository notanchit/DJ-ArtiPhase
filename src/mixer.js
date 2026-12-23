import {demos,synth,beatGrid,nearestBeat,envelope,drawLane,waveform} from './audio'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import {rack,sampler,reversed,scratchSlice} from './performance'
import {recording,headphones} from './outputs'
import {analyze,keyLabel,chooseTrack,transition} from './dj'
const $=s=>document.querySelector(s)
const all=s=>[...document.querySelectorAll(s)]
const tracks=[...demos]
function prepare(track){
  track.buffer??=synth(track)
  track.duration=track.buffer.duration
  if(!track.mids)Object.assign(track,analyze(track.buffer,track.bpm,track.root))
}
const audio=new AudioContext()
const master=audio.createGain()
const output=master.connect(audio.createDynamicsCompressor())
output.connect(audio.destination)
const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
recording(audio,output,status,clock)
const monitor=headphones(audio,output)
const cross=$('#cross'), blend=$('#blend'), files=$('#files')
let timer, targetDeck, notice
let zoom=1, processorReady, follower
const zoomButtons=all('.zoom button')
function setZoom(value){
  zoom=value
  $('.zoom output').textContent=zoom+'×'
  zoomButtons[0].disabled=zoom===4
  zoomButtons[1].disabled=zoom===.5
}
zoomButtons[0].onclick=()=>setZoom(zoom*2)
zoomButtons[1].onclick=()=>setZoom(zoom/2)
setZoom(1)
function armSync(index){
  follower=index
  all('.sync').forEach((button,i)=>button.setAttribute('aria-pressed',String(index===i)))
}
function status(message){
  const box=$('[role=status]')
  box.textContent=message
  box.hidden=false
  clearTimeout(notice)
  notice=setTimeout(()=>box.hidden=true,3500)
}
function slider(el,update){
  el.oninput=()=>update(el.valueAsNumber)
  el.ondblclick=()=>{el.value=el.defaultValue;el.oninput()}
  el.oninput()
}
slider($('#master'),v=>{
  master.gain.setTargetAtTime(v/100,audio.currentTime,.01)
  $('#master').style.setProperty('--vol',v+'%')
})

function makeDeck(side,index){
  const find=s=>$('.deck.'+side+' '+s)
  const play=find('.play'), loop=find('.loop'), pitch=find('.tempo input'), seek=find('.screen input')
  const meter=$('.channel.'+side+' .meter div'),disc=find('.disc')
  const lane=$('.lane.'+side+' canvas'),color=getComputedStyle(play).getPropertyValue('--wave').trim()
  const quantize=find('.quantize'),keylock=find('.keylock')
  const volume=audio.createGain(), fade=audio.createGain(), analyser=audio.createAnalyser()
  analyser.fftSize=512
  const levels=new Float32Array(analyser.fftSize)
  volume.connect(analyser).connect(fade).connect(master)
  slider($('.channel.'+side+' input'),v=>volume.gain.setTargetAtTime(v/100,audio.currentTime,.01))
  const input=audio.createGain()
  let tail=input
  all('.knob.'+side+' input').forEach(knob=>{
    const band=knob.dataset.band
    let filter
    if(band!=='Trim'){
      filter=audio.createBiquadFilter()
      filter.type={High:'highshelf',Mid:'peaking',Low:'lowshelf',Filter:'allpass'}[band]
      filter.frequency.value={High:4500,Mid:1000,Low:220,Filter:20000}[band]
      tail=tail.connect(filter)
    }
    slider(knob,v=>{
      if(band==='Trim')input.gain.setTargetAtTime(10**(v/20),audio.currentTime,.01)
      else if(band==='Filter'){
        filter.type=v>0?'highpass':'lowpass'
        filter.frequency.setTargetAtTime(v>0?20*500**(v/24):audio.sampleRate/2*250**(v/24),audio.currentTime,.01)
      }else filter.gain.setTargetAtTime(v,audio.currentTime,.01)
      knob.setAttribute('aria-valuetext',band==='Filter'?(v?`${v>0?'High':'Low'} pass ${Math.round(Math.abs(v)/24*100)}%`:'Off'):`${v} dB`)
      const style=knob.parentElement.style
      const angle=v/knob.max*135
      style.setProperty('--angle',angle+'deg')
      style.setProperty('--lo',Math.min(135,135+angle)+'deg')
      style.setProperty('--hi',Math.max(135,135+angle)+'deg')
    })
  })
  const fx=rack(audio,tail,find)
  fx.output.connect(volume)
  monitor(find('.monitor'),fx.output)
  sampler(audio,input,find,status)
  let track, source, offset=0, started=0, rate=1, repeat=false
  let locked=false,processor
  keylock.onclick=async()=>{
    keylock.disabled=true
    try{
      if(!processor){
        const {SoundTouchNode}=await import('@soundtouchjs/audio-worklet')
        processorReady??=SoundTouchNode.register(audio,processorUrl)
        await processorReady
        processor=new SoundTouchNode({context:audio})
        processor.connect(input)
      }
      locked=!locked
      keylock.setAttribute('aria-pressed',String(locked))
      processor.playbackRate.value=rate
      if(source){
        source.disconnect()
        source.connect(locked?processor:input)
      }
    }catch{
      processorReady=null
      status('Key lock needs AudioWorklet. Use a current browser on localhost or HTTPS.')
    }finally{keylock.disabled=false}
  }
  quantize.onclick=()=>quantize.setAttribute('aria-pressed',String(quantize.getAttribute('aria-pressed')!=='true'))
  find('.anchor').onclick=()=>{
    track.origin=position()%(60/track.bpm)
    armSync()
    status(`Beat grid set for ${track.title}`)
  }
  const modes=all(`.deck.${side} .modes button`),clear=modes.pop()
  const pads=all(`.deck.${side} .pads:not(.rack,.samples) button`)
  const banks=all(`.deck.${side} .pads`)
  const reverse=find('.reverse'),slip=find('.slip'),vinyl=find('.scratch'),roll=find('.roll')
  let backward=false,ghost=null
  const pressed=button=>button.getAttribute('aria-pressed')==='true'
  const toggle=button=>button.setAttribute('aria-pressed',String(!pressed(button)))
  vinyl.onclick=()=>toggle(vinyl)
  slip.onclick=()=>{
    toggle(slip)
    if(!pressed(slip)&&!region?.roll)ghost=null
  }
  function remember(force=false){
    if(source&&!ghost&&(force||pressed(slip)))ghost={at:position(),time:audio.currentTime}
  }
  function resumeAt(t){
    if(!ghost)return t
    const at=ghost.at+(audio.currentTime-ghost.time)*rate
    ghost=null
    return repeat?at%track.duration:at
  }
  reverse.onclick=()=>{
    armSync()
    if(region)setRegion(null)
    const t=position()
    if(!backward)remember()
    backward=!backward
    reverse.setAttribute('aria-pressed',String(backward))
    jump(backward?t:resumeAt(t))
  }
  const lengths=[.25,.5,1,2,4,8,16,32], jumps=[-16,-8,-4,-1,1,4,8,16]
  let mode=0,erasing=false,region=null
  function renderPads(){
    modes.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(mode===i)))
    banks.forEach((bank,i)=>bank.hidden=i!==Math.max(0,mode-2))
    clear.textContent=mode===4?'Load':mode===3?'Off':region?'Exit loop':'Clear'
    clear.title=mode===4?'Choose a pad to replace':mode===3?'Turn off effects':region?'Exit loop':'Select a saved pad to erase'
    clear.disabled=!region&&(mode===1||mode===2)
    roll.disabled=!track.bpm
    roll.setAttribute('aria-pressed',String(!!region?.roll))
    clear.setAttribute('aria-pressed',String(erasing))
    loop.setAttribute('aria-pressed',String(repeat))
    const markers=find('.markers')
    markers.replaceChildren()
    function mark(t,label,width=0){
      const marker=document.createElement('b')
      marker.textContent=label
      marker.style.left=100*t/track.duration+'%'
      if(width){
        marker.className='region'
        marker.style.width=100*width/track.duration+'%'
      }
      markers.append(marker)
    }
    if(region)mark(region.start,'',region.end-region.start)
    pads.forEach((btn,i)=>{
      const cue=track.cues[i],saved=cue!==undefined
      if(saved)mark(cue,i+1)
      btn.textContent=mode===0?i+1:mode===1?['¼','½'][i]??lengths[i]:jumps[i]>0?'+'+jumps[i]:jumps[i]
      btn.disabled=mode!==0?!track.bpm:erasing&&!saved
      btn.classList.toggle('active',mode===0?saved:mode===1&&region?.pad===i)
      btn.title=mode===0?`${erasing?'Clear':saved?'Recall':'Set'} cue ${i+1}${saved?' at '+clock(cue):''}`:
        !track.bpm?'No tempo detected':mode===1?`Loop ${lengths[i]} beats`:`Jump ${jumps[i]} beats`
      btn.setAttribute('aria-label',btn.title)
    })
  }
  modes.forEach((btn,i)=>btn.onclick=()=>{mode=i;erasing=false;renderPads()})
  clear.onclick=()=>{
    if(mode===3){
      fx.reset()
      if(region?.roll)setRegion(null)
      return
    }
    if(mode===4){erasing=!erasing;renderPads();return}
    if(region)return setRegion(null)
    erasing=!erasing
    renderPads()
  }
  function setRegion(next){
    if(next)remember(next.roll)
    const t=next?.start??resumeAt(position())
    region=next
    repeat=false
    jump(t)
    renderPads()
  }
  roll.onclick=()=>{
    if(region?.roll)return setRegion(null)
    if(backward)return status('Turn off reverse before rolling.')
    const start=position(),end=start+30/track.bpm
    if(end>track.duration)return status('Not enough audio left to roll.')
    setRegion({start,end,roll:true})
  }
  pads.forEach((btn,i)=>btn.onclick=()=>{
    const now=position(),beat=60/track.bpm
    if(mode===2)return jump(now+jumps[i]*beat)
    const t=quantize.getAttribute('aria-pressed')==='true'?nearestBeat(track,now):now
    if(mode===1){
      if(backward)return status('Turn off reverse before looping.')
      if(region?.pad===i)return setRegion(null)
      const end=t+beat*lengths[i]
      if(end>track.duration)return status('Not enough audio left. Choose a shorter loop.')
      return setRegion({start:t,end,pad:i})
    }
    if(erasing){
      delete track.cues[i]
      erasing=false
    }else if(track.cues[i]!==undefined)return jump(track.cues[i])
    else track.cues[i]=t
    decks.forEach(d=>{if(d.track===track)d.renderPads()})
  })
  function position(){
    if(!source)return offset
    const t=offset+(audio.currentTime-started)*rate*(backward?-1:1)
    if(region)return region.start+(t-region.start)%(region.end-region.start)
    return repeat?(t%track.duration+track.duration)%track.duration:Math.max(0,Math.min(t,track.duration))
  }
  function stop(at=position(),seeking=false){
    if(!seeking)ghost=null
    if(region&&(at<region.start||at>=region.end)){
      region=null
      ghost=null
      renderPads()
    }
    if(source){
      source.onended=null
      source.stop()
      source.disconnect()
      source=null
    }
    offset=at
    play.setAttribute('aria-pressed','false')
  }
  function start(align=true){
    audio.resume()
    if(source)return
    if(backward&&offset<=0)offset=track.duration
    if(!backward&&offset>=track.duration)offset=0
    if(align&&follower===index&&!region)offset=alignedPosition()
    source=audio.createBufferSource()
    source.buffer=backward?reversed(track):track.buffer
    source.playbackRate.value=rate
    source.loop=repeat||!!region
    if(region){
      source.loopStart=region.start
      source.loopEnd=region.end
    }
    source.connect(locked?processor:input)
    started=audio.currentTime
    source.onended=()=>{
      if(backward&&ghost)reverse.click()
      else stop(0)
    }
    source.start(0,backward?track.duration-offset:offset)
    if(region||backward)remember(region?.roll)
    play.setAttribute('aria-pressed','true')
  }
  function jump(t){
    const playing=!!source
    stop(Math.max(0,Math.min(t,track.duration)),true)
    if(playing)start(false)
  }
  function changeRate(next){
    offset=position()
    if(ghost){
      ghost.at+=(audio.currentTime-ghost.time)*rate
      ghost.time=audio.currentTime
    }
    started=audio.currentTime
    rate=next
    fx.tempo(track.bpm*rate)
    if(source)source.playbackRate.value=rate
    if(processor)processor.playbackRate.value=rate
    const percent=(rate-1)*100
    pitch.value=percent
    find('output').textContent=(percent>0?'+':'')+percent.toFixed(1)+'%'
    find('strong').textContent=track.bpm?(track.bpm*rate).toFixed(1):'—'
  }
  pitch.oninput=()=>{
    armSync()
    changeRate(1+pitch.valueAsNumber/100)
  }
  function load(next){
    cancel()
    armSync()
    region=null
    backward=false
    reverse.setAttribute('aria-pressed','false')
    fx.reset()
    repeat=erasing=false
    mode=0
    stop(0)
    track=next
    last=-1
    prepare(track)
    track.peaks??=envelope(track.buffer)
    track.cues??=[]
    renderPads()
    find('h2').textContent=track.title
    find('small').textContent=track.artist
    quantize.disabled=find('.anchor').disabled=!track.bpm
    if(!track.bpm)quantize.setAttribute('aria-pressed','false')
    changeRate(1)
    find('strong').title=track.file?'Estimated tempo':''
    waveform(find('canvas'),track.buffer,color)
  }
  play.onclick=()=>{cancel();source?stop():start()}
  find('.cue').onclick=()=>{cancel();region=null;backward=false;reverse.setAttribute('aria-pressed','false');stop(0);renderPads()}
  find('.load').onclick=()=>pick(index)
  pitch.ondblclick=()=>{pitch.value=0;pitch.oninput()}
  loop.onclick=()=>{
    if(region)setRegion(null)
    offset=position()
    started=audio.currentTime
    repeat=!repeat
    if(source)source.loop=repeat
    loop.setAttribute('aria-pressed',String(repeat))
  }
  function phase(){
    const beats=(position()-(track.origin??0))*track.bpm/60
    return beats-Math.floor(beats)
  }
  function alignedPosition(){
    const beat=60/track.bpm
    const delta=decks[1-index].phase()-phase()
    let t=position()+(delta-Math.round(delta))*beat
    if(t<0)t+=beat
    if(t>=track.duration)t-=beat
    return Math.max(0,t)
  }
  find('.sync').onclick=()=>{
    if(backward)return status('Turn off reverse before syncing.')
    if(follower===index)return armSync()
    const ratio=decks[1-index].bpm/track.bpm
    if(!Number.isFinite(ratio)||ratio<.84||ratio>1.16)return status('No matching tempo within ±16%.')
    armSync(index)
    changeRate(ratio)
    jump(alignedPosition())
    status(`Deck ${side} tempo and beats aligned`)
  }
  find('.back').onclick=()=>{armSync();jump(position()-.01)}
  find('.forward').onclick=()=>{armSync();jump(position()+.01)}
  seek.oninput=()=>jump(track.duration*seek.valueAsNumber/1000)
  disc.onpointerdown=e=>{
    if(!e.isPrimary)return
    disc.setPointerCapture(e.pointerId)
    const from=position()
    if(pressed(vinyl)){
      if(backward||region)return status('Exit reverse or loop before scratching.')
      armSync()
      cancel()
      audio.resume()
      const wasPlaying=!!source
      remember()
      stop(from,true)
      let time=e.timeStamp
      disc.onpointermove=event=>{
        const next=Math.max(0,Math.min(track.duration,from+(event.clientX-e.clientX)*.007))
        if(next!==offset)scratchSlice(audio,input,track,offset,(next-offset)*1000/Math.max(1,event.timeStamp-time))
        time=event.timeStamp
        offset=next
      }
      disc.onlostpointercapture=()=>{
        disc.onpointermove=null
        disc.onlostpointercapture=null
        offset=resumeAt(offset)
        if(wasPlaying)start(false)
      }
      return
    }
    disc.onlostpointercapture=()=>disc.onpointermove=null
    const scale=source ? .001 : .04
    disc.onpointermove=event=>{
      armSync()
      if(source)jump(position()+event.movementX*scale)
      else jump(from+(event.clientX-e.clientX)*scale)
    }
  }
  let last=-1,lastZoom,lastOrigin,lastRate
  function draw(){
    const t=position(), progress=t/track.duration
    if(last===t&&!source&&lastZoom===zoom&&lastOrigin===track.origin&&lastRate===rate){
      drawMeter()
      return
    }
    lastZoom=zoom
    lastOrigin=track.origin
    lastRate=rate
    drawLane(lane,track,t,8*rate/zoom,color)
    last=source?-1:t
    find('time').textContent=clock(t)
    find('.screen span').textContent='−'+clock(track.duration-t)
    seek.value=progress*1000
    find('.screen i').style.left=progress*100+'%'
    disc.style.transform=`rotate(${t*90}deg)`
    drawMeter()
  }
  function drawMeter(){
    analyser.getFloatTimeDomainData(levels)
    let peak=0
    for(const sample of levels)peak=Math.max(peak,Math.abs(sample))
    meter.style.height=Math.min(100,peak*125)+'%'
  }
  return {load,draw,start,stop,fade,phase,renderPads,position,changeRate,
    get rate(){return rate},get looping(){return repeat||region||backward},
    get playing(){return !!source},get track(){return track},get bpm(){return track.bpm*rate}}
}
const decks=['A','B'].map(makeDeck)
decks.forEach((deck,i)=>deck.load(tracks[i]))
for(const demo of demos)prepare(demo)
function mix(v){
  cross.value=v
  const angle=v/1000*Math.PI/2
  decks[0].fade.gain.setTargetAtTime(Math.cos(angle),audio.currentTime,.012)
  decks[1].fade.gain.setTargetAtTime(Math.sin(angle),audio.currentTime,.012)
}
function cancel(){
  clearInterval(timer)
  timer=null
  blend.querySelector('span').textContent='Auto Blend'
}
slider(cross,v=>{cancel();mix(v)})
blend.onclick=()=>{
  takeOver()
  if(timer)return cancel()
  const from=decks[0].playing!==decks[1].playing?Number(decks[1].playing):Number(cross.valueAsNumber>500)
  if(!decks[1-from].playing)mix(from*1000)
  decks.forEach(d=>d.start())
  const initial=cross.valueAsNumber,begin=audio.currentTime
  blend.querySelector('span').textContent='Cancel blend'
  timer=setInterval(()=>{
    const fraction=Math.min(1,(audio.currentTime-begin)/8)
    mix(initial+((1-from)*1000-initial)*fraction)
    if(fraction===1){cancel();decks[from].stop(0)}
  },25)
}
function library(){
  const list=$('#list')
  list.replaceChildren()
  tracks.forEach((track,i)=>{
    if(!`${track.title} ${track.artist}`.toLowerCase().includes($('#search').value.toLowerCase().trim()))return
    const row=$('#track').content.firstElementChild.cloneNode(true)
    const cols=row.children
    cols[0].textContent=String(i+1).padStart(2,'0')
    row.style.setProperty('--cover',track.color)
    row.querySelector('strong').textContent=track.title
    cols[2].textContent=track.artist
    cols[3].textContent=(track.file&&track.bpm?'~':'')+(track.bpm||'—')
    cols[4].textContent=keyLabel(track.key)
    cols[5].textContent=track.energy
    cols[6].textContent=clock(track.duration)
    row.querySelectorAll('button').forEach((btn,j)=>{
      btn.classList.toggle('selected',decks[j].track===track)
      btn.setAttribute('aria-label',`Load ${track.title} onto deck ${btn.textContent}`)
      btn.onclick=()=>{takeOver();decks[j].load(track);library()}
    })
    list.append(row)
  })
  $('#count').textContent=list.childElementCount
  if(!list.childElementCount)list.textContent='No matching tracks.'
}
$('#search').oninput=library
library()

const auto=$('#auto'),advance=$('#advance'),pilot=$('#pilot')
const lows=all('input[data-band="Low"]')
let session,lastBlend,ratings=[]
try{
  const stored=JSON.parse(localStorage.getItem('phase.ratings')||'[]')
  if(Array.isArray(stored))ratings=stored
}catch{}
$('#export').hidden=!ratings.length
$('#export').onclick=()=>{
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(ratings,null,2)],{type:'application/json'}))
  link.download='phase-ratings.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
all('[data-rating]').forEach(btn=>btn.onclick=()=>{
  ratings.push({...lastBlend,rating:btn.dataset.rating})
  $('#feedback').hidden=true
  $('#export').hidden=false
  try{
    localStorage.setItem('phase.ratings',JSON.stringify(ratings))
    status('Rating saved on this device.')
  }catch{status('Storage unavailable. Export ratings before closing this tab.')}
})
function bass(index,cut){
  const knob=lows[index]
  knob.value=session.levels[index]-cut
  knob.oninput()
}
function takeOver(){
  if(!session)return
  clearInterval(session.timer)
  if(session.blending){bass(0,0);bass(1,0)}
  session=null
  auto.setAttribute('aria-pressed','false')
  auto.querySelector('span').textContent='Auto DJ'
  pilot.hidden=true
}
// Return transport and mixer control immediately, without interrupting the music.
for(const event of ['click','input','pointerdown']){
  $('.console').addEventListener(event,e=>{
    if(e.target.closest('button:not(.monitor),input,.disc'))takeOver()
  },true)
}
function queueNext(){
  const {side,pool,played}=session
  const from=decks[side],to=decks[1-side]
  played.add(from.track)
  if(pool.every(t=>played.has(t))){
    played.clear()
    played.add(from.track)
  }
  const next=chooseTrack(from.track,from.bpm,pool.filter(t=>!played.has(t)))
  to.load(next)
  library()
  session.blending=false
  session.plan=transition(from.track,next,from.position(),from.rate)
  $('#next').textContent=`Up next on ${side?'A':'B'} · ${next.title}`
  session.summary=`${next.bpm||'—'} BPM · ${keyLabel(next.key)} · Energy ${next.energy}`
  advance.disabled=false
}
advance.onclick=()=>{
  const {side}=session,from=decks[side]
  session.plan=transition(from.track,decks[1-side].track,from.position(),from.rate,true)
  advance.disabled=true
}
function conduct(){
  const {side,plan}=session
  const from=decks[side],to=decks[1-side]
  const description=plan.beats?`${plan.beats}-beat blend · bass swap`:'Short fade · no tempo stretch'
  if(!session.blending){
    const until=(plan.start-from.position())/from.rate
    if(from.playing&&until>0){
      const text=`${session.summary} · ${description} in ${clock(Math.ceil(until))}`
      if($('#plan').textContent!==text)$('#plan').textContent=text
      return
    }
    if(!from.playing){
      mix((1-side)*1000)
      to.start(false)
      session.side=1-side
      return queueNext()
    }
    session.blending=true
    session.begin=audio.currentTime+until
    advance.disabled=true
    if(plan.beats)bass(1-side,18)
    to.changeRate(plan.rate)
    to.stop(plan.entry-until*plan.rate)
    to.start(false)
    $('#next').textContent=`${from.track.title} → ${to.track.title}`
  }
  const progress=Math.min(1,(audio.currentTime-session.begin)/plan.seconds)
  mix(1000*(side+(1-2*side)*progress))
  if(plan.beats){
    const swap=Math.min(1,Math.max(0,(progress-.4)*5))
    bass(side,18*swap)
    bass(1-side,18*(1-swap))
  }
  $('#plan').textContent=`${description} · ${Math.round(progress*100)}%`
  if(progress<1)return
  const features=t=>({title:t.title,bpm:t.bpm,key:keyLabel(t.key),energy:t.energy})
  lastBlend={from:features(from.track),to:features(to.track),fromRate:from.rate,...plan}
  $('#feedback strong').textContent=`Rate the blend: ${from.track.title} → ${to.track.title}`
  $('#feedback').hidden=false
  from.stop(0)
  bass(side,0)
  session.side=1-side
  queueNext()
}
auto.onclick=()=>{
  if(session)return takeOver()
  const local=tracks.some(t=>t.file)
  const pool=tracks.filter(t=>!!t.file===local&&t.duration>=8)
  if(pool.length<2)return status('Auto DJ needs two tracks at least 8 seconds long.')
  if(decks.every(d=>d.playing))return status('Pause one deck to give Auto DJ room to mix.')
  const side=decks[1].playing||(!decks[0].playing&&cross.valueAsNumber>500)?1:0,from=decks[side]
  if(from.playing&&(!pool.includes(from.track)||from.looping)){
    return status('Pause the current deck or play a library track forward without loops.')
  }
  cancel()
  armSync()
  if(!from.playing&&(!pool.includes(from.track)||from.looping))from.load(pool[0])
  if(from.position()>=from.track.duration-.5)from.stop(0)
  mix(side*1000)
  from.start(false)
  session={side,pool,played:new Set(),levels:lows.map(k=>k.valueAsNumber)}
  auto.setAttribute('aria-pressed','true')
  auto.querySelector('span').textContent='Take over'
  pilot.hidden=false
  queueNext()
  session.timer=setInterval(conduct,25)
}
function pick(index){
  targetDeck=index
  files.multiple=index===undefined
  files.click()
}
$('#import').onclick=()=>pick()
files.onchange=async()=>{
  const selected=[...files.files],dest=targetDeck
  files.value=''
  $('#search').value=''
  for(const file of selected){
    try{
      const buffer=await audio.decodeAudioData(await file.arrayBuffer())
      const track={file:true,title:file.name.replace(/\.[^.]+$/,''),artist:'Local file',duration:buffer.duration,...beatGrid(buffer),color:'#7940bd',buffer}
      prepare(track)
      tracks.unshift(track)
      if(dest!==undefined){takeOver();decks[dest].load(track)}
      library()
    }catch{status(`Could not decode ${file.name}. Try MP3 or WAV.`)}
  }
}
$('#keys').onclick=()=>$('#help').showModal()
all('dialog').forEach(dialog=>dialog.querySelector('button').onclick=()=>dialog.close())
document.onkeydown=e=>{
  if($('dialog[open]')||e.target.matches('input')||e.ctrlKey||e.metaKey||e.altKey)return
  const action={q:'.A .play',a:'.A .cue',p:'.B .play',l:'.B .cue',' ':'#blend'}[e.key.toLowerCase()]
  if(action){
    if(e.key===' '&&e.target.matches('button'))return
    e.preventDefault()
    if(!e.repeat)$(action).click()
  }
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    takeOver()
    cancel()
    mix(Math.min(1000,Math.max(0,cross.valueAsNumber+(e.key==='ArrowLeft'?-50:50))))
  }
}
function frame(){
  decks.forEach(d=>d.draw())
  requestAnimationFrame(frame)
}
frame()
