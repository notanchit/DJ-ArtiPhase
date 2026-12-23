export function recording(audio,master,status,clock){
  const button=document.querySelector('#record'),label=button.querySelector('span')
  let recorder,interval
  if(!window.MediaRecorder){
    button.disabled=true
    button.title='Recording unavailable in this browser'
    return
  }
  button.onclick=async()=>{
    if(recorder){
      button.disabled=true
      recorder.stop()
      return
    }
    button.disabled=true
    const stream=audio.createMediaStreamDestination(),chunks=[]
    function cleanup(){
      clearInterval(interval)
      master.disconnect(stream)
      stream.stream.getTracks().forEach(t=>t.stop())
      recorder=null
      button.disabled=false
      button.setAttribute('aria-pressed','false')
      label.textContent='REC'
    }
    master.connect(stream)
    try{
      await audio.resume()
      recorder=new MediaRecorder(stream.stream)
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      recorder.onerror=()=>status('Recording interrupted. Saving available audio.')
      recorder.onstop=()=>{
        cleanup()
        if(!chunks.length)return status('No recorded audio. Try a longer take.')
        const type=chunks[0].type
        const link=document.createElement('a')
        link.href=URL.createObjectURL(new Blob(chunks,{type}))
        link.download=`Phase-${Date.now()}.${type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm'}`
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),60000)
      }
      recorder.start(1000)
      const start=audio.currentTime
      label.textContent='00:00'
      interval=setInterval(()=>label.textContent=clock(audio.currentTime-start),250)
      button.setAttribute('aria-pressed','true')
      button.disabled=false
    }catch{
      cleanup()
      status('Recording could not start. Try a current browser.')
    }
  }
  window.addEventListener('beforeunload',e=>{
    if(recorder){e.preventDefault();e.returnValue=true}
  })
}

export function headphones(audio,master){
  const dialog=document.querySelector('#phones'),select=dialog.querySelector('select')
  const choose=dialog.querySelector('.choose'),hint=dialog.querySelector('small')
  const player=new Audio(),devices=navigator.mediaDevices
  const bus=audio.createGain(),stream=audio.createMediaStreamDestination()
  player.srcObject=stream.stream
  const split=audio.createChannelMerger(2)
  const level=dialog.querySelector('input')
  level.oninput=()=>bus.gain.setTargetAtTime(level.valueAsNumber/100,audio.currentTime,.01)
  level.oninput()
  const enabled=new Map()
  let ready=''
  function reset(){
    player.pause()
    bus.disconnect()
    if(ready==='split'){
      master.disconnect(split)
      split.disconnect()
      master.connect(audio.destination)
    }
    ready=''
    for(const [button,node] of enabled){
      node.disconnect(bus)
      button.setAttribute('aria-pressed','false')
    }
    enabled.clear()
  }
  async function list(){
    select.replaceChildren(new Option('Off · stereo master',''),new Option('Split · master left / cue right','split'))
    select.value=ready
    choose.hidden=!devices?.selectAudioOutput||!player.setSinkId
    if(!player.setSinkId||!devices){
      hint.textContent='Only split mode is available here. Separate devices require a supported browser on localhost or HTTPS.'
      return
    }
    try{
      const outputs=(await devices.enumerateDevices()).filter(d=>d.kind==='audiooutput'&&d.deviceId&&d.deviceId!=='default')
      for(const device of outputs)select.add(new Option(device.label||'Audio output',device.deviceId))
      if(ready&&ready!=='split'&&!outputs.some(d=>d.deviceId===ready))reset()
      select.value=ready
      hint.textContent=outputs.length?'Select a deck’s headphone button to monitor it.':'No separate device visible. Split mode works with a stereo output.'
    }catch{hint.textContent='Cannot list audio outputs. Check browser permissions.'}
  }
  async function route(id){
    reset()
    if(!id)return
    if(id==='split'){
      master.disconnect(audio.destination)
      master.connect(split,0,0)
      bus.connect(split,0,1)
      split.connect(audio.destination)
      ready=id
      dialog.close()
      return
    }
    try{
      await player.setSinkId(id)
      await player.play()
      bus.connect(stream)
      ready=id
      dialog.close()
    }catch{hint.textContent='Cannot open that output. Try another device.'}
  }
  select.onchange=()=>route(select.value)
  choose.onclick=async()=>{
    try{await route((await devices.selectAudioOutput()).deviceId)}
    catch{hint.textContent='No device selected.'}
  }
  devices?.addEventListener('devicechange',list)
  const open=()=>{dialog.showModal();list()}
  document.querySelector('#outputs').onclick=open
  return (button,node)=>{
    button.onclick=()=>{
      if(!ready)return open()
      if(enabled.has(button)){
        node.disconnect(bus)
        enabled.delete(button)
      }else{
        node.connect(bus)
        enabled.set(button,node)
      }
      button.setAttribute('aria-pressed',String(enabled.has(button)))
    }
  }
}
