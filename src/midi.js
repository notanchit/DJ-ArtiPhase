export function midi(status){
  const connect=document.querySelector('#connect'),learn=document.querySelector('#learn')
  const clear=document.querySelector('#unmap'),info=document.querySelector('#midi-info')
  const controls=[...document.querySelectorAll('.console button:not(.load,.monitor),.console input[type=range]')]
  let access,target,learning=false,maps={}
  try{maps=JSON.parse(localStorage.getItem('phase.midi')||'{}')||{}}catch{}
  function save(){
    try{localStorage.setItem('phase.midi',JSON.stringify(maps))}
    catch{status('MIDI maps only available in this tab.')}
  }
  function finish(){
    target=null
    learning=false
    learn.textContent='Map control'
    info.textContent=`${access.inputs.size} inputs · ${Object.keys(maps).length} mappings`
  }
  function message({data:[code,note,value],target:device}){
    const cc=(code&240)===176
    if(!cc&&((code&240)!==144||!value))return
    const key=JSON.stringify([device.id,code,note])
    if(learning){
      if(!target)return
      if(cc!==(target.type==='range'))return status(cc?'Press a MIDI note button.':'Move a MIDI CC fader or knob.')
      maps[key]=controls.indexOf(target)
      save()
      finish()
      return
    }
    const el=controls[maps[key]]
    if(!el||el.disabled||el.closest('[inert],[hidden]'))return
    if(cc){
      el.value=Number(el.min||0)+value/127*(Number(el.max||100)-Number(el.min||0))
      el.dispatchEvent(new Event('input',{bubbles:true}))
    }else el.click()
  }
  connect.onclick=async()=>{
    if(access){
      access.onstatechange=null
      for(const input of access.inputs.values())input.onmidimessage=null
      access=null
      learning=false
      learn.hidden=clear.hidden=true
      connect.textContent='Connect MIDI'
      info.textContent='Disconnected'
      return
    }
    if(!navigator.requestMIDIAccess)return status('Web MIDI needs a compatible browser on localhost or HTTPS.')
    try{
      access=await navigator.requestMIDIAccess()
      access.onstatechange=()=>{
        for(const input of access.inputs.values())input.onmidimessage=message
        finish()
      }
      access.onstatechange()
      connect.textContent='Disconnect'
      learn.hidden=clear.hidden=false
    }catch{status('MIDI unavailable. Check browser permissions.')}
  }
  learn.onclick=()=>{
    if(learning)return finish()
    learning=true
    learn.textContent='Cancel'
    info.textContent='Click the deck button, knob or fader you want to map.'
  }
  clear.onclick=()=>{maps={};save();finish()}
  document.querySelector('.console').addEventListener('click',e=>{
    if(!learning)return
    const el=e.target.closest('button,input')
    if(!controls.includes(el))return
    e.stopImmediatePropagation()
    e.preventDefault()
    target=el
    info.textContent=el.type==='range'?'Move a MIDI CC control.':'Press a MIDI note button.'
  },true)
}
