export function reversed(track){
  if(!track.reversed){
    const {numberOfChannels,length,sampleRate}=track.buffer
    track.reversed=new AudioBuffer({numberOfChannels,length,sampleRate})
    for(let ch=0;ch<numberOfChannels;ch++){
      track.reversed.getChannelData(ch).set(track.buffer.getChannelData(ch))
      track.reversed.getChannelData(ch).reverse()
    }
  }
  return track.reversed
}

// Short overlapping, tapered slices follow the hand in either direction.
export function scratchSlice(audio,input,track,t,speed){
  const slice=audio.createBufferSource(),gain=audio.createGain(),now=audio.currentTime
  slice.buffer=speed<0?reversed(track):track.buffer
  slice.playbackRate.value=Math.max(.15,Math.min(4,Math.abs(speed)))
  gain.gain.setValueAtTime(0,now)
  gain.gain.linearRampToValueAtTime(.55,now+.004)
  gain.gain.linearRampToValueAtTime(0,now+.042)
  slice.connect(gain).connect(input)
  slice.start(now,speed<0?track.duration-t:t)
  slice.stop(now+.043)
}

export function rack(audio,tail,find){
  const dry=audio.createGain(),wet=audio.createGain(),output=audio.createGain()
  tail.connect(dry).connect(output)
  wet.connect(output)
  const mix=find('.rack input')
  const buttons=find('.rack').querySelectorAll('button:not(.roll)')
  let active,node,lfo,feedback,impulse,bpm
  function balance(){
    const amount=active?mix.valueAsNumber/100:0
    dry.gain.setTargetAtTime(1-amount,audio.currentTime,.01)
    wet.gain.setTargetAtTime(amount,audio.currentTime,.01)
  }
  function tempo(value){
    bpm=value||120
    if(node&&feedback)node.delayTime.setTargetAtTime((active.textContent==='Echo'?45:30)/bpm,audio.currentTime,.02)
  }
  function reset(){
    if(node){
      tail.disconnect(node)
      node.disconnect()
      feedback?.disconnect()
      lfo?.stop()
      active.setAttribute('aria-pressed','false')
      node=feedback=lfo=active=null
    }
    balance()
  }
  buttons.forEach(button=>button.onclick=()=>{
    const previous=active
    reset()
    if(previous===button)return
    active=button
    const effect=button.textContent
    if(effect==='Reverb'){
      if(!impulse){
        impulse=audio.createBuffer(2,audio.sampleRate*2,audio.sampleRate)
        for(let ch=0;ch<2;ch++){
          const data=impulse.getChannelData(ch)
          for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(1-i/data.length)**3
        }
      }
      node=audio.createConvolver()
      node.buffer=impulse
    }else{
      node=audio.createDelay(2)
      if(effect==='Flanger'){
        node.delayTime.value=.004
        lfo=audio.createOscillator()
        lfo.frequency.value=.28
        const depth=audio.createGain()
        depth.gain.value=.0035
        lfo.connect(depth).connect(node.delayTime)
        lfo.start()
      }else{
        feedback=audio.createGain()
        feedback.gain.value=effect==='Echo'?.52:0
        node.connect(feedback).connect(node)
        node.delayTime.value=(effect==='Echo'?45:30)/bpm
      }
    }
    tail.connect(node).connect(wet)
    button.setAttribute('aria-pressed','true')
    balance()
  })
  mix.oninput=balance
  return {output,reset,tempo}
}

export function drum(audio,i){
  const length=[.4,.26,.12,.3,.13,.55,.65,1.6][i]
  const sample=audio.createBuffer(1,Math.round(audio.sampleRate*length),audio.sampleRate)
  const data=sample.getChannelData(0)
  let previous=0
  for(let j=0;j<data.length;j++){
    const t=j/audio.sampleRate,x=t/length,noise=2*Math.random()-1
    const tone=f=>Math.sin(2*Math.PI*f*t)
    let value
    switch(i){
      // Integrate the frequency sweep so the kick never dips below its tonic.
      case 0:value=Math.sin(2*Math.PI*(48*t+100/65*(1-Math.exp(-65*t))));break
      case 1:value=noise*(t<.07?Math.abs(tone(24)):1);break
      case 2:value=(noise-previous)*.45;break
      case 3:value=.7*noise;break
      case 4:value=.45*(tone(840)+tone(1270));break
      case 5:value=tone(1100-525*x);break
      case 6:value=.7*tone(55)+.3*tone(110);break
      case 7:value=(.5*noise+.5*tone(130+460*x))*x;break
    }
    data[j]=value*.78*(i===7?Math.min(1,(1-x)*40):Math.exp(-6*x))
    previous=noise
  }
  return sample
}

export function sampler(audio,input,find,status){
  const picker=find('.sample-file')
  const pads=find('.samples').querySelectorAll('button')
  let target
  pads.forEach((pad,i)=>{
    let sound
    pad.onclick=()=>{
      if(find('.clear').getAttribute('aria-pressed')==='true'){
        find('.clear').click()
        target=pad
        picker.click()
        return
      }
      audio.resume()
      if(sound){
        sound.stop()
        sound.onended=null
      }
      sound=audio.createBufferSource()
      sound.buffer=pad.sample??=drum(audio,i)
      sound.connect(input)
      sound.onended=()=>{pad.classList.remove('sounding');sound=null}
      pad.classList.add('sounding')
      sound.start()
    }
  })
  picker.onchange=async()=>{
    const pad=target,file=picker.files[0]
    picker.value=''
    if(!file)return
    try{
      const sample=await audio.decodeAudioData(await file.arrayBuffer())
      if(sample.duration>30)return status('Choose a sample under 30 seconds.')
      pad.sample=sample
      pad.textContent=file.name.replace(/\.[^.]+$/,'').slice(0,9)
      pad.title=file.name
    }catch{status('Cannot decode sample. Try MP3 or WAV.')}
  }
}
