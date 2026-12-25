import {demos,synth,autoGrid,nearestBeat,envelope,drawLane,waveform} from './audio'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import {rack,sampler,reversed,scratchSlice} from './performance'
import {recording,headphones} from './outputs'
import {analyze,keyLabel,planSet,setWindow,vocalBridge,transition,trainingTracks,middleCue,requestMix} from './dj'
import {party} from './party'
import {perform,performBridge,remixPlan,loopSwitch,pivotPlan,learnPattern,learnLevel} from './remix'
import {midi} from './midi'
import {arrange,pitchMatch,cueKeys} from './instruments'
import {languages,indian,languageOf,eligible} from './languages'
const $=s=>document.querySelector(s)
const all=s=>[...document.querySelectorAll(s)]
const tracks=[...demos]
function prepare(track){
  track.buffer??=synth(track)
  track.duration=track.buffer.duration
  if(!track.mids)Object.assign(track,analyze(track.buffer,track.bpm,track.root))
}
const audio=new AudioContext({sampleRate:48000})
const master=audio.createGain()
const output=master.connect(audio.createDynamicsCompressor())
output.connect(audio.destination)
const meter=output.connect(audio.createAnalyser())
const samples=new Float32Array(meter.fftSize)
function mixPower(){
  meter.getFloatTimeDomainData(samples)
  let power=0
  for(const x of samples)power+=x*x
  return power/samples.length
}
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
  let locked=false,processor,shift=0,autoLock=false
  async function preparePitch(){
    if(processor)return
    const {SoundTouchNode}=await import('@soundtouchjs/audio-worklet')
    processorReady??=SoundTouchNode.register(audio,processorUrl)
    await processorReady
    if(processor)return
    processor=new SoundTouchNode({context:audio})
    processor.connect(input)
  }
  function setShift(value,hold=false){
    autoLock=!!processor&&hold&&!locked
    shift=processor&&!locked?value:0
    if(processor)processor.pitchSemitones.value=shift
    keylock.textContent=shift?`Pitch ${shift>0?'+':''}${shift}`:autoLock?'Auto lock':'Key lock'
    keylock.title=shift?'Restore original pitch':autoLock?'Release automatic key lock':'Keep the original pitch when changing tempo'
    keylock.setAttribute('aria-pressed',String(locked||autoLock||!!shift))
  }
  keylock.onclick=async()=>{
    keylock.disabled=true
    try{
      await preparePitch()
      locked=shift?rate!==1:autoLock?false:!locked
      setShift(0)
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
    const t=offset+Math.max(0,audio.currentTime-started)*rate*(backward?-1:1)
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
  function start(align=true,when=audio.currentTime){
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
    source.connect(locked||shift||autoLock?processor:input)
    started=when
    source.onended=()=>{
      if(backward&&ghost)reverse.click()
      else stop(0)
    }
    source.start(when,backward?track.duration-offset:offset)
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
  let loadId=0
  async function load(next,valid=()=>true){
    const id=++loadId
    if(next.file&&!next.buffer){
      let buffer
      try{buffer=await decode(next.file)}
      catch{
        if(id===loadId&&valid())status(`Could not load ${next.title}. Refresh to rescan tracks.`)
        return false
      }
      if(id!==loadId||!valid())return false
      next.buffer=buffer
    }
    cancel()
    armSync()
    region=null
    backward=false
    reverse.setAttribute('aria-pressed','false')
    fx.reset()
    repeat=erasing=false
    mode=0
    stop(0)
    if(track?.file&&track!==next&&decks[1-index].track!==track){
      delete track.buffer
      delete track.reversed
      delete track.peaks
    }
    setShift(0)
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
    find('strong').title=track.stable===false?'Uncertain beat grid · avoid long blends':track.file?'Estimated tempo':''
    waveform(find('canvas'),track.buffer,color)
    return true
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
  return {load,draw,start,stop,fade,phase,renderPads,position,changeRate,resetFX:fx.reset,preparePitch,setShift,
    get shift(){return locked||autoLock||shift?shift:12*Math.log2(rate)},get canShift(){return !!processor&&!locked},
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
const options=$('#language-options'),shuffle=$('#shuffle-languages')
const checks=all('#language-options input[value]')
const languageButton=$('[aria-controls="languages"]')
let selected=[],tags={}
try{
  const prefs=JSON.parse(localStorage.getItem('phase.languages'))
  selected=languages.filter(l=>prefs?.selected?.includes(l))
  shuffle.checked=!!prefs?.shuffle
  tags=prefs?.tags??{}
}catch{}
function showLanguages(){
  for(const box of checks)box.checked=selected.includes(box.value)
  const label=selected.length===indian.length&&indian.every(l=>selected.includes(l))?'Indian mix':
    selected.length>2?`${selected.length} selected`:selected.join(' + ')||'All'
  languageButton.textContent=`Languages: ${label}`
  const count=tracks.filter(t=>t.file&&eligible(t,selected)).length
  $('#language-count').textContent=options.disabled?'Take over to change preferences.':`${count} matching local tracks${count<2?' · Auto DJ needs at least two.':''}`
}
function saveLanguages(){
  showLanguages()
  try{localStorage.setItem('phase.languages',JSON.stringify({selected,shuffle:shuffle.checked,tags}))}
  catch{status('Language preferences apply to this tab only.')}
}
options.onchange=()=>{selected=checks.filter(c=>c.checked).map(c=>c.value);saveLanguages()}
$('#all-languages').onclick=()=>{selected=[];saveLanguages()}
$('#indian').onclick=()=>{
  const rest=selected.filter(l=>!indian.includes(l))
  selected=indian.every(l=>selected.includes(l))?rest:[...rest,...indian]
  saveLanguages()
}
const requests=[]
function toggleRequest(track){
  const first=requests[0]
  const active=session&&!session.pair&&!session.duel&&session.played.size
  const index=requests.indexOf(track)
  if(index<0){
    if(active&&track===decks[session.blending?1-session.side:session.side].track)
      return status('That song is already playing or mixing in.')
    requests.push(track)
  }else{
    if(active&&session.blending&&index===0&&session.requested)return status('This transition has already started.')
    requests.splice(index,1)
  }
  library()
  if(active&&!session.blending&&requests[0]!==first){
    // Invalidate any pending deck/stem loads without stopping the playing deck.
    session={...session}
    queueNext(session.overlap,true)
  }
}
function library(){
  showLanguages()
  $('#dj-queue').replaceChildren(...requests.map((track,i)=>{
    const btn=document.createElement('button')
    btn.textContent=`${i+1}. ${track.title} ×`
    btn.setAttribute('aria-label',`Remove ${track.title} from Auto DJ queue`)
    btn.onclick=()=>toggleRequest(track)
    return btn
  }))
  const list=$('#list')
  list.replaceChildren()
  tracks.forEach((track,i)=>{
    if(!`${track.title} ${track.artist} ${track.language||''}`.toLowerCase().includes($('#search').value.toLowerCase().trim()))return
    const row=$('#track').content.firstElementChild.cloneNode(true)
    const cols=row.children
    cols[0].textContent=String(i+1).padStart(2,'0')
    row.style.setProperty('--cover',track.color)
    row.querySelector('strong').textContent=track.title
    if(track.vocals){
      cols[1].querySelector('i').textContent='VOX'
      cols[1].title='Demucs vocal activity map loaded'
    }
    const tag=cols[2].querySelector('select')
    tag.value=track.language||'Instrumental'
    tag.disabled=!track.file||options.disabled
    tag.setAttribute('aria-label',`Language or style for ${track.title}`)
    tag.onchange=()=>{
      track.language=tag.value
      if(track.digest)tags[track.digest]=tag.value
      saveLanguages()
    }
    cols[3].textContent=(track.file&&track.bpm?'~':'')+(track.bpm||'—')
    cols[4].textContent=keyLabel(track.key)
    cols[5].textContent=track.energy
    cols[6].textContent=clock(track.duration)
    const add=row.querySelector('.enqueue')
    const queued=requests.includes(track)
    add.setAttribute('aria-pressed',String(queued))
    add.title=`${queued?'Remove from':'Add to'} Auto DJ queue: ${track.title}`
    add.setAttribute('aria-label',add.title)
    add.textContent=queued?'−':'+'
    add.disabled=track.duration<16
    add.onclick=()=>toggleRequest(track)
    cols[7].querySelectorAll('button').forEach((btn,j)=>{
      btn.classList.toggle('selected',decks[j].track===track)
      btn.setAttribute('aria-label',`Load ${track.title} onto deck ${btn.textContent}`)
      btn.onclick=async()=>{takeOver();await decks[j].load(track,()=>!session&&!duel);library()}
    })
    list.append(row)
  })
  $('#count').textContent=list.childElementCount
  if(!list.childElementCount)list.textContent='No matching tracks.'
}
$('#search').oninput=library
library()

const auto=$('#auto'),advance=$('#advance'),preview=$('#preview'),pilot=$('#pilot')
const style=$('#style'),pair=$('#pair')
const lows=all('input[data-band="Low"]')
const filters=all('input[data-band="Filter"]')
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
function saveExample(example){
  if(!ratings.includes(example))ratings.push(example)
  $('#export').hidden=false
  try{
    localStorage.setItem('phase.ratings',JSON.stringify(ratings))
    return true
  }catch{status('Storage unavailable. Export ratings before closing this tab.')}
}
all('[data-rating]').forEach(btn=>btn.onclick=()=>{
  lastBlend.rating=btn.dataset.rating
  $('#feedback').hidden=true
  if(saveExample(lastBlend))status('Saved. Auto DJ will use this rating for future mixes.')
})
function bass(index,cut){
  const knob=lows[index]
  knob.value=session.levels[index]-cut
  knob.oninput()
}
function restoreSwitch(){
  if(!session.filters)return
  filters.forEach((knob,i)=>{
    knob.value=session.filters[i]
    knob.oninput()
    bass(i,0)
  })
  session.filters=null
}
function takeOver(){
  if(!session)return
  clearInterval(session.timer)
  restoreSwitch()
  if(session.cleanup){
    session.cleanup()
    mix(session.side*1000)
  }
  if(session.blending){bass(0,0);bass(1,0)}
  session=null
  pair.disabled=style.disabled=options.disabled=!!duel
  library()
  auto.setAttribute('aria-pressed','false')
  auto.querySelector('span').textContent='Auto DJ'
  pilot.hidden=true
}
// Return transport and mixer control immediately, without interrupting the music.
for(const event of ['click','input','pointerdown']){
  $('.console').addEventListener(event,e=>{
    if(event==='pointerdown'&&e.target.closest('button:not(.disc)'))return
    if(e.target.closest('button:not(.monitor),input,.disc'))takeOver()
  },true)
}
async function instrumental(track){
  if(!track.vocals)return
  try{
    const res=await fetch('/phase-riff/'+track.digest,{headers:{'X-Phase':'tracks'}})
    if(res.ok)return await audio.decodeAudioData(await res.arrayBuffer())
  }catch{
    // An unprocessed or unavailable stem falls back to sampling the stereo mix.
  }
}
function planMix(from,to,now=false){
  const args=[from.track,to.track,from.position(),from.rate,now]
  if(session?.pair||style.value==='remix'){
    const switchPlan=pivotPlan(...args)||loopSwitch(...args)
    if(switchPlan)return switchPlan
    const build=remixPlan(...args,session?.riff??duel?.riff)
    if(build)return build
  }
  return transition(...args)
}
async function clip(kind,track,at){
  const res=await fetch(`/phase-clip/${kind}/${track.digest}/${Math.round(at*1000)}`,{headers:{'X-Phase':'tracks'}})
  if(!res.ok)throw Error('Stem unavailable')
  const buffer=await audio.decodeAudioData(await res.arrayBuffer())
  const data=buffer.getChannelData(0)
  let power=0
  for(let i=0;i<data.length;i+=16)power+=data[i]**2
  if(power*16/data.length<.0001)throw Error('Quiet stem')
  return buffer
}
async function queueNext(overlap=0,replan=false){
  const run=session
  const {side,pool,played}=session
  const from=decks[side],to=decks[1-side]
  if(!replan){
    session.origin=from.position()
    session.overlap=overlap
    played.delete(from.track)
    played.add(from.track)
    if(!session.pair&&requests[0]===from.track)requests.shift()
  }
  session.blending=false
  session.requested=!session.pair&&requests[0]
  // Keep a recent-history window instead of forcing the last unrelated song.
  if(played.size>Math.min(20,pool.length-1))played.delete(played.values().next().value)
  const candidates=pool.filter(t=>!played.has(t)&&t!==from.track)
  const position=from.position()
  const elapsed=overlap+(position-session.origin)/from.rate
  const window=setWindow(from.track,position,from.rate,elapsed)
  const choice=!session.pair&&!session.requested&&planSet([...played],candidates,position,from.rate,style.value==='remix',ratings,shuffle.checked,elapsed)
  const next=session.requested||choice?.track||to.track
  session.plan=null
  preview.disabled=advance.disabled=true
  $('#next').textContent=`Analyzing ${next.title}`
  $('#plan').textContent=''
  $('#why').textContent=session.requested?'Your queue · comparing exits up to 90 seconds':choice?.reason?`Why: ${choice.reason}`:''
  if(!await to.load(next,()=>session===run)){
    if(session===run)takeOver()
    return
  }
  if(session!==run)return
  library()
  try{await to.preparePitch()}catch{processorReady=null}
  if(session!==run)return
  session.riff=null
  session.clips=null
  session.drums=null
  const requested=session.requested&&requestMix(from.track,next,position,from.rate,elapsed,style.value==='remix',ratings,from.shift)
  const selectedPlan=requested||choice?.plan
  let bridge=!from.shift&&from.rate===1&&(session.pair?vocalBridge(from.track,next,from.position(),from.rate,true):selectedPlan.bridge&&selectedPlan)
  if(bridge&&Math.abs(bridge.rate-1)>.005)bridge=null
  if(bridge){
    bridge=middleCue(from.track,next,bridge,from.rate)
    try{
      const clips=await Promise.all([clip('voice',from.track,bridge.start),clip('backing',next,bridge.entry)])
      if(session!==run)return
      if(bridge.start>from.position()+.18&&clips[0].duration>=bridge.seconds*from.rate&&clips[1].duration>=bridge.seconds*bridge.rate)session.clips=clips
    }catch{
      if(session!==run)return
    }
  }
  const preferHook=choice?.plan?.remix&&next.vocals&&session.lastTechnique!=='hook'
  const args=[session.pair?from.track:window,next,from.position(),from.rate,session.pair]
  const loop=requested?(requested.times&&requested):!session.clips&&(session.pair||style.value==='remix')&&!preferHook&&
    (pivotPlan(...args)||loopSwitch(...args))
  if(loop&&!loop.pivot&&from.track.vocals){
    const drums=await clip('drums',from.track,loop.loopAt).catch(()=>null)
    if(session!==run)return
    session.drums=drums
  }
  if(!session.clips&&!loop&&(session.pair||selectedPlan.remix)&&from.bpm&&next.bpm){
    const riff=await instrumental(next)
    if(session!==run)return
    session.riff=riff
  }
  session.plan=session.clips?bridge:loop||(session.pair?planMix(from,to,true):
    selectedPlan.bridge?transition(window,next,position,from.rate):selectedPlan)
  if(session.plan.start<from.position()){
    session.plan=transition(from.track,next,from.position(),from.rate,true)
  }
  if(requested)session.plan.requestContext=requested.requestContext
  session.levelCheck=null
  if(!session.plan.bridge)session.plan=middleCue(from.track,next,session.plan,from.rate)
  $('#next').textContent=`Up next on ${side?'A':'B'} · ${next.title}`
  session.summary=`Local model · ${trainingTracks} tracks · ${next.bpm||'—'} BPM · ${keyLabel(next.key)} · Energy ${next.energy}`
  if(from.track.vocals||next.vocals)session.summary+=' · Vocal map'
  if(choice)session.summary+=` · ${candidates.length} compared`
  if(next.language)session.summary+=` · ${next.language}`
  advance.disabled=preview.disabled=!!session.pair
}
preview.onclick=()=>{
  const from=decks[session.side]
  const cue=session.plan.start-5*from.rate
  if(cue>from.position()){
    from.stop(cue)
    from.start(false)
  }
  preview.disabled=true
}
advance.onclick=()=>{
  const {side}=session,from=decks[side]
  const to=decks[1-side]
  session.drums=null
  const args=[from.track,to.track,from.position(),from.rate,true]
  const plan=(style.value==='remix'&&(pivotPlan(...args)||loopSwitch(...args)))||
    (style.value==='remix'&&session.plan.remix&&remixPlan(from.track,to.track,from.position(),from.rate,true))||
    transition(from.track,to.track,from.position(),from.rate,true)
  if(session.requested)plan.requestContext=session.plan.requestContext
  session.levelCheck=null
  session.plan=middleCue(from.track,to.track,plan,from.rate)
  advance.disabled=preview.disabled=true
}
function conduct(){
  const {side,plan}=session
  if(!plan)return
  const from=decks[side],to=decks[1-side]
  if(plan.beats&&!plan.bridge&&!plan.keys){
    plan.keys=cueKeys(from.track,to.track,plan)
    if(plan.remix&&!plan.keys.incoming&&!plan.middle){
      const alternate=middleCue(from.track,to.track,plan,from.rate,()=>0)
      if(alternate.middle){
        const keys=cueKeys(from.track,to.track,alternate)
        if(keys.incoming)Object.assign(plan,alternate,{keys})
      }
    }
    plan.fromShift=from.shift
    plan.shift=to.canShift?pitchMatch(from.track,to.track,plan,from.shift):0
  }
  if(plan.remix&&!plan.pattern){
    learnPattern(plan,from,to.track,ratings,lastBlend)
    if(plan.shift||Math.abs(from.bpm/to.track.bpm-1)>.003)session.riff=null
    plan.music=arrange(from.track,to.track,plan)
    if(!plan.music){
      // Don't substitute an unrelated fixed-pitch beat for uncertain harmony.
      session.plan={start:plan.start,entry:plan.entry,rate:1,beats:0,seconds:Math.min(1.5,plan.seconds),
        requestContext:plan.requestContext,middle:plan.middle,unpitched:true}
      return
    }
    plan.trimDB=0
    try{
      const saved=Number(localStorage.getItem(`phase.trim.${plan.context}.${plan.pattern}`))
      if(Number.isFinite(saved)&&saved>=-5&&saved<=3)plan.trimDB=saved
    }catch{}
  }
  if(plan.remix||session.requested)session.levelCheck??={before:0,n:0,during:0,m:0,volume:$('#master').value}
  const technique=plan.pivot?`Tempo bridge · ${plan.pattern==='drive'?'driving beat':'breakbeat'} · ${Math.round(from.bpm)} → ${to.track.bpm} BPM`:
    plan.bridge?'16-beat mashup · outgoing vocal + incoming instrumental':
    plan.times?`${session.drums?'Drum loop '+clock(plan.loopAt):'Custom drums'} · ${+from.bpm.toFixed(1)} → ${to.track.bpm} BPM · filter roll → drop`:
    plan.remix?`8-beat build · ${session.riff?'instrumental lift':'percussion'} → drop`:
    plan.beats?`${plan.beats}-beat blend · bass swap`:
    plan.unpitched?'Clean fade · uncertain harmony':plan.crowded?'Quick fade · vocal overlap':
    from.track.stable===false||to.track.stable===false?'Short fade · uncertain grid':'Short fade · no tempo stretch'
  const description=`${plan.middle?'Mid-song cue':'Cue'} ${clock(plan.entry)} · ${technique}`+
    (plan.music?` · ${plan.music.instrument}`:'')+
    (plan.shift?` · Pitch ${plan.shift>0?'+':''}${plan.shift} st`:'')
  if(!session.blending){
    const until=(plan.start-from.position())/from.rate
    if(from.playing&&until>.15){
      if(session.levelCheck&&until<=2){
        session.levelCheck.before+=mixPower()
        session.levelCheck.n++
      }
      if(until<=5)preview.disabled=true
      const text=`${session.summary} · ${description} in ${clock(Math.ceil(until))}`
      if($('#plan').textContent!==text)$('#plan').textContent=text
      return
    }
    if(!from.playing){
      if(session.duel)return takeOver()
      mix((1-side)*1000)
      to.stop(plan.entry)
      to.start(false)
      if(session.pair)return takeOver()
      session.side=1-side
      return queueNext()
    }
    session.blending=true
    session.begin=audio.currentTime+Math.max(.01,until)
    advance.disabled=preview.disabled=true
    to.setShift(plan.shift||0,!plan.bridge&&plan.rate!==1)
    to.changeRate(plan.rate)
    if(plan.bridge){
      session.cleanup=performBridge(audio,master,from,to,plan,session.clips,session.begin)
    }else if(plan.remix){
      if(plan.times&&!plan.pivot)session.filters=filters.map(k=>k.valueAsNumber)
      session.cleanup=perform(audio,master,from,to,plan,session.riff,session.begin,session.drums)
    }else{
      if(plan.beats)bass(1-side,18)
      to.stop(plan.entry)
      to.start(false,session.begin)
    }
    $('#next').textContent=`${from.track.title} → ${to.track.title}`
  }
  const progress=Math.max(0,Math.min(1,(audio.currentTime-session.begin)/plan.seconds))
  if(session.levelCheck&&progress>.4&&progress<.8){
    session.levelCheck.during+=mixPower()
    session.levelCheck.m++
  }
  const value=1000*(side+(1-2*side)*progress)
  if(plan.bridge){
    cross.value=value
    $('#next').textContent=progress<.25?'Bringing in the new backing':progress<.75?'Vocal over new beat':'Handing off the vocal'
  }else if(plan.remix){
    cross.value=value
    bass(side,Math.min(18,progress*54))
    let stage=progress<.5?'Drum build':progress<.75?'Beat switch':'Drum roll'
    if(plan.pivot){
      stage=progress<.35?'Strip to drums':progress<.75?'Tempo shift':'Landing beat'
    }else if(plan.times){
      const elapsed=progress*plan.seconds
      const open=Math.max(0,Math.min(1,(elapsed-plan.times[4])/(plan.seconds-plan.times[4])))
      for(const i of [side,1-side]){
        const sweep=i===side?Math.min(1,elapsed/plan.times[2]):1-open
        const peak=i===side?9:12
        filters[i].value=session.filters[i]+sweep*(peak-session.filters[i])
        filters[i].oninput()
      }
      bass(1-side,15*(1-open))
      stage=elapsed<plan.times[2]?'Filter sweep':elapsed<plan.times[5]?'Drum fill':elapsed<plan.times[7]?'½-beat roll':'¼-beat roll'
    }
    if(session.duel)rules.textContent=`${stage} · Drop in ${Math.ceil((1-progress)*8)} beats`
    else $('#next').textContent=`${stage} → ${to.track.title}`
  }else mix(value)
  if(plan.beats&&!plan.remix&&!plan.bridge){
    const swap=Math.min(1,Math.max(0,(progress-.4)*5))
    bass(side,18*swap)
    bass(1-side,18*(1-swap))
  }
  $('#plan').textContent=`${session.summary} · ${description} · ${Math.round(progress*100)}%`
  if(progress<1)return
  if(session.levelCheck){
    const {before,n,during,m,volume}=session.levelCheck
    if(n>=10&&m>=10&&$('#master').value===volume&&before/n>.0001&&during/m>.0001){
      if(session.requested){
        plan.levelChangeDB=10*Math.log10((during/m)/(before/n))
        plan.levelReward=Math.max(-.25,.25-Math.abs(plan.levelChangeDB)/12)
      }
      if(plan.remix){
        const db=learnLevel(plan.trimDB,before/n,during/m)
        try{localStorage.setItem(`phase.trim.${plan.context}.${plan.pattern}`,String(db))}catch{}
      }
    }
  }
  if(plan.remix||plan.bridge){
    session.lastTechnique=plan.bridge?'bridge':plan.times?'loop':'hook'
    restoreSwitch()
    session.cleanup()
    session.cleanup=null
    mix((1-side)*1000)
    if(session.duel)rules.textContent=`Drop · ${to.track.title}`
  }
  if(session.duel){
    from.stop(0)
    takeOver()
    return
  }
  const features=t=>({title:t.title,digest:t.digest,bpm:t.bpm,key:keyLabel(t.key),energy:t.energy})
  lastBlend={from:features(from.track),to:features(to.track),fromRate:from.rate,...plan}
  if(session.requested)saveExample(lastBlend)
  $('#feedback strong').textContent=`Rate the blend: ${from.track.title} → ${to.track.title}`
  $('#feedback').hidden=false
  from.stop(0)
  bass(side,0)
  if(session.pair)return takeOver()
  session.side=1-side
  queueNext(plan.times&&!plan.pivot?plan.seconds-plan.times[4]:plan.remix?0:plan.seconds)
}
pair.onclick=()=>startSet(true)
auto.onclick=()=>startSet(false)
async function startSet(single){
  if(session)return takeOver()
  const local=tracks.some(t=>t.file)
  const pool=single?decks.map(d=>d.track):tracks.filter(t=>!!t.file===local&&eligible(t,selected))
  if(single&&(pool[0]===pool[1]||pool.some(t=>t.duration<16)||decks[1].playing)){
    return status('Load two different songs of at least 16 seconds and pause B.')
  }
  if(pool.length<2)return status('Auto DJ needs two matching tracks. Add a language or correct the library tags.')
  if(decks.every(d=>d.playing))return status('Pause one deck to give Auto DJ room to mix.')
  const side=!single&&(decks[1].playing||(!decks[0].playing&&cross.valueAsNumber>500))?1:0,from=decks[side]
  if(from.playing&&(!pool.includes(from.track)||from.looping)){
    return status('Pause the current deck or play a library track forward without loops.')
  }
  cancel()
  armSync()
  const run=session={side,pair:single,pool,played:new Set(),levels:lows.map(k=>k.valueAsNumber)}
  pair.disabled=style.disabled=options.disabled=true
  if(!from.playing&&(!pool.includes(from.track)||from.looping)){
    audio.resume()
    const first=shuffle.checked?pool[Math.floor(Math.random()*pool.length)]:pool[0]
    if(!await from.load(first,()=>session===run)){
      if(session===run)takeOver()
      return
    }
    if(session!==run)return
  }
  if(from.position()>=from.track.duration-.5)from.stop(0)
  from.resetFX()
  mix(side*1000)
  from.start(false)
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
async function vocalMap(digest,duration){
  if(!digest||!['localhost','127.0.0.1','[::1]'].includes(location.hostname))return
  try{
    const response=await fetch('/phase-map/'+digest,{headers:{'X-Phase':'map'}})
    if(response.status!==200||!response.headers.get('content-type')?.includes('application/json'))return
    const values=await response.json()
    if(Array.isArray(values)&&Math.abs(values.length-duration*2)<2&&
      values.every(v=>Number.isInteger(v)&&v>=0&&v<=100))return values
  }catch{
    // Static builds and offline playback can still use midrange estimates.
  }
}
async function hash(bytes){
  if(!crypto.subtle)return null
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
async function folderRequest(suffix=''){
  const res=await fetch('/phase-tracks'+suffix,{headers:{'X-Phase':'tracks'}})
  if(!res.ok)throw Error('Track unavailable')
  return res
}
async function decode(file){
  if(!file.digest)return audio.decodeAudioData(await file.arrayBuffer())
  const bytes=await (await folderRequest('/'+file.digest)).arrayBuffer()
  if(await hash(bytes)!==file.digest)throw Error('File changed')
  return audio.decodeAudioData(bytes)
}
// Cache only analysis data. Decoded PCM and reverse buffers belong to loaded decks.
async function addTrack(file,cache,keepBuffer=false){
  const bytes=file.digest?null:await file.arrayBuffer()
  const digest=file.digest||await hash(bytes)
  const find=()=>digest&&tracks.find(t=>t.digest===digest)
  const existing=find()
  if(existing)return existing
  const key='/phase-analysis/'+digest
  let stats,buffer
  if(cache){
    const saved=await cache.match(key).catch(()=>null)
    if(saved)stats=await saved.json()
  }
  if(!stats&&file.digest){
    const res=await fetch('/phase-analysis/'+digest,{headers:{'X-Phase':'map'}}).catch(()=>null)
    if(res?.status===200&&res.headers.get('content-type')?.includes('application/json'))stats=await res.json()
  }
  if(!stats){
    buffer=bytes?await audio.decodeAudioData(bytes):await decode(file)
    const grid=autoGrid(buffer)
    stats={duration:buffer.duration,...grid,...analyze(buffer,grid.bpm)}
    if(cache)await cache.put(key,Response.json(stats)).catch(()=>{})
  }
  const vocals=await vocalMap(digest,stats.duration)
  const duplicate=find()
  if(duplicate)return duplicate
  const track={file,digest,title:file.name.replace(/\.[^.]+$/,''),artist:'Local file',color:'#7940bd',...stats,vocals}
  track.language=tags[digest]||file.language||languageOf(track.title)
  if(keepBuffer)track.buffer=buffer
  if(file.digest)tracks.splice(tracks.findLastIndex(t=>t.file)+1,0,track)
  else tracks.unshift(track)
  if(!session?.pair&&session?.pool?.[0].file&&eligible(track,selected))session.pool.push(track)
  return track
}
files.onchange=async()=>{
  const selected=[...files.files],dest=targetDeck
  files.value=''
  $('#search').value=''
  for(const file of selected){
    try{
      const track=await addTrack(file,null,dest!==undefined)
      if(dest!==undefined&&!duel){
        takeOver()
        await decks[dest].load(track,()=>!session&&!duel)
      }
      library()
    }catch{status(`Could not decode ${file.name}. Try MP3 or WAV.`)}
  }
}
async function scanFolder(){
  if(!['localhost','127.0.0.1','[::1]'].includes(location.hostname))return
  const progress=$('#scan')
  progress.textContent='Checking tracks folder…'
  pair.disabled=auto.disabled=true
  let skipped=0,loaded=0
  try{
    const res=await folderRequest()
    if(!res.headers.get('content-type')?.includes('application/json')){
      progress.textContent=''
      return
    }
    const entries=await res.json()
    const cache=await window.caches?.open('phase-analysis-v2').catch(()=>null)
    for(const [i,file] of entries.entries()){
      progress.textContent=`Scanning ${i+1}/${entries.length}`
      try{
        const index=loaded,deck=decks[index]
        const idle=()=>deck&&!session&&!duel&&!deck.playing&&deck.track===demos[index]
        const track=await addTrack(file,cache,idle())
        if(idle())await deck.load(track,idle)
        else if(!decks.some(d=>d.track===track))delete track.buffer
        loaded++
        if(loaded===2&&decks.every(d=>d.track.file)){
          tracks.splice(tracks.indexOf(demos[0]),demos.length)
        }
        if(loaded===2&&!duel)pair.disabled=false
        if(loaded===20&&!duel)auto.disabled=false
        if(loaded<=2||loaded%20===0)library()
      }catch{skipped++}
    }
    library()
    progress.textContent=skipped?`${skipped} skipped`:''
  }catch{progress.textContent='Folder unavailable · use Import tracks'}
  finally{
    if(!duel){
      auto.disabled=false
      pair.disabled=!!session
    }
  }
}
$('#keys').onclick=()=>$('#help').showModal()
let duel,score=[0,0]
const compete=$('#compete'),abort=$('#abort'),rules=$('#rules')
const publish=party(audio,output,tracks,decks,async(i,track)=>{
  if(duel||decks[i].playing){status('End the battle or pause that deck first.');return false}
  takeOver()
  if(!await decks[i].load(track,()=>!duel&&!session&&!decks[i].playing))return false
  library()
  return true
},()=>({battle:duel?.id,round:duel?.round}),votes=>{score=votes;showScore()},status)
midi(status)
for(const tab of all('.studio button[aria-controls]')){
  tab.onclick=()=>{
    const panel=$('#'+tab.getAttribute('aria-controls')),open=panel.hidden
    for(const other of all('.studio button[aria-controls]'))other.setAttribute('aria-expanded','false')
    for(const section of all('.workshop'))section.hidden=true
    tab.setAttribute('aria-expanded',String(open))
    panel.hidden=!open
  }
}
function resetPair(){
  takeOver()
  cancel()
  decks.forEach(d=>d.load(d.track))
  for(const slider of all('.knob input,.channel input')){
    slider.value=slider.defaultValue
    slider.oninput()
  }
  library()
}
$('#drill').onclick=()=>{
  if(duel)return status('End the battle before practicing.')
  if(!decks.every(d=>d.bpm))return status('Load two tracks with detected BPM.')
  resetPair()
  mix(500)
  decks[1].stop(.13)
  decks.forEach(d=>d.start(false))
  $('#drill').textContent='Retry drill'
}
function coach(){
  if($('#practice').hidden)return
  const [a,b]=decks
  let text='Start with two tracks. The drill resets both decks and offsets B.'
  if(a.playing&&b.playing&&a.bpm&&b.bpm){
    const delta=b.phase()-a.phase()
    const ms=Math.round((delta-Math.round(delta))*60000/a.bpm)
    const diff=b.bpm-a.bpm
    if(Math.abs(diff)>.1)text=`${diff>0?'Slow down':'Speed up'} B by ${Math.abs(diff).toFixed(1)} BPM using Tempo.`
    else if(Math.abs(ms)>20)text=`B is ${Math.abs(ms)} ms ${ms>0?'ahead':'behind'}. Nudge B with ${ms>0?'−':'+'}.`
    else text=`Within ${Math.abs(ms)} ms on the beat grid. Try fading across to B.`
  }
  if($('#coach').textContent!==text)$('#coach').textContent=text
}
function showScore(){
  if(!['vote','done'].includes(duel?.round))return
  const result=score[0]===score[1]?'Tie':score[0]>score[1]?'DJ wins':'Auto DJ wins'
  rules.textContent=`DJ ${score[0]} · Auto DJ ${score[1]} · ${duel.round==='vote'?'Spectators can vote now':score[0]+score[1]?result:'No votes cast'}`
}
function battleStage(round){
  duel.round=round
  const playing=round==='human'||round==='bot'
  const titles={human:'Round 1 · Your mix',ready:'Round 1 complete',bot:'Round 2 · Auto DJ',vote:'Voting open',done:'Final score'}
  $('#round').textContent=titles[round]
  $('#live').textContent=titles[round]
  abort.hidden=false
  compete.hidden=playing
  compete.textContent=round==='ready'?'Start bot round':round==='vote'?'Close voting':'Rematch'
  $('.console').inert=round==='bot'
  $('.library').inert=auto.disabled=$('#import').disabled=$('#blend').disabled=true
  if(playing){
    resetPair()
    mix(0)
    decks[0].start(false)
    duel.start=audio.currentTime
    rules.textContent=round==='human'?'Start B and blend out of A. Finish on deck B.':'Same tracks, same time limit. Watch the crossfader and bass controls.'
  }else{
    takeOver()
    cancel()
    decks.forEach(d=>d.stop(0))
    if(round==='ready')rules.textContent='Let the bot mix the same two tracks, then open voting.'
    showScore()
  }
  publish()
}
compete.onclick=()=>{
  if(duel?.round==='ready')return battleStage('bot')
  if(duel?.round==='vote')return battleStage('done')
  if(decks[0].track===decks[1].track||decks.some(d=>d.track.duration<16))return status('Load two different tracks of at least 16 seconds.')
  pair.disabled=style.disabled=true
  const match=duel={id:crypto.randomUUID()}
  if(style.value==='remix'){
    decks[1].preparePitch().catch(()=>{processorReady=null})
    instrumental(decks[1].track).then(riff=>{
      if(duel===match)match.riff=riff
    })
  }
  score=[0,0]
  battleStage('human')
}
abort.onclick=()=>{
  takeOver()
  cancel()
  decks.forEach(d=>d.stop(0))
  duel=null
  pair.disabled=style.disabled=options.disabled=false
  library()
  abort.hidden=true
  compete.hidden=$('.console').inert=$('.library').inert=auto.disabled=$('#import').disabled=$('#blend').disabled=false
  compete.textContent='Start my round'
  $('#round').textContent='You vs Auto DJ'
  $('#live').textContent=''
  rules.textContent='Two 16-second rounds. Start a party for spectator votes.'
  publish()
}
setInterval(()=>{
  coach()
  if(!duel||!['human','bot'].includes(duel.round))return
  const elapsed=audio.currentTime-duel.start
  $('#live').textContent=`${$('#round').textContent} · ${Math.max(0,Math.ceil(16-elapsed))}s`
  if(elapsed>=16)return battleStage(duel.round==='human'?'ready':'vote')
  if(duel.round==='bot'&&elapsed>=(style.value==='remix'?3:5)&&!duel.mixed){
    duel.mixed=true
    const plan=middleCue(decks[0].track,decks[1].track,planMix(decks[0],decks[1],true),1)
    session={side:0,duel:true,plan,riff:duel.riff,levels:[0,0],summary:'Battle',timer:setInterval(conduct,25)}
  }
},100)
all('dialog').forEach(dialog=>dialog.querySelector('button').onclick=()=>dialog.close())
document.onkeydown=e=>{
  if(duel?.round==='bot'||$('dialog[open]')||e.target.matches('input,select')||e.ctrlKey||e.metaKey||e.altKey)return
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
scanFolder()
