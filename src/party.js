import tapUrl from './broadcast.js?url&no-inline'

const $=s=>document.querySelector(s)
export function party(audio,output,tracks,decks,load,round,counts,status){
  let ws,tap,interval,registered,previous,library
  const info=$('#room-info'),invite=$('#invite'),host=$('#host'),discord=$('#discord')
  const requests=new Set()
  const send=msg=>{if(ws?.readyState===1)ws.send(JSON.stringify(msg))}
  function publish(){
    if(!ws)return
    const now=decks.filter(d=>d.playing).map(d=>d.track.title).join(' + ')
    const list=tracks.slice(0,200)
    const data=JSON.stringify({type:'set',...round(),now:now.slice(0,300),tracks:list.map(t=>t.title.slice(0,80))})
    if(data!==previous&&ws.readyState===1){
      previous=data
      library=list
      ws.send(data)
    }
  }
  function drawRequests(){
    const box=$('#requests')
    box.hidden=!requests.size
    box.replaceChildren()
    for(const track of requests){
      const row=document.createElement('div')
      const title=document.createElement('span')
      title.textContent=`Requested · ${track.title}`
      row.append(title)
      for(const [i,label] of ['Load A','Load B','Dismiss'].entries()){
        const btn=document.createElement('button')
        btn.textContent=label
        btn.onclick=async()=>{
          if(i<2&&!await load(i,track))return
          requests.delete(track)
          drawRequests()
        }
        row.append(btn)
      }
      box.append(row)
    }
  }
  function closed(){
    clearInterval(interval)
    if(tap){
      output.disconnect(tap)
      tap.port.close()
      tap=null
    }
    previous=ws=null
    host.disabled=false
    host.textContent='Start party'
    invite.hidden=$('#copy').hidden=discord.hidden=true
    $('#audience').textContent=''
    requests.clear()
    drawRequests()
  }
  host.onclick=async()=>{
    if(ws){ws.close();return}
    host.disabled=true
    try{
      await audio.resume()
      if(!registered){
        await audio.audioWorklet.addModule(tapUrl)
        registered=true
      }
      ws=new WebSocket('/phase/host')
      ws.onclose=()=>{
        info.textContent=invite.hidden?'Could not open room. Use localhost and check that no other tab is hosting.':'Party ended. Old links no longer work.'
        closed()
      }
      ws.onmessage=({data})=>{
        const msg=JSON.parse(data)
        if(msg.type==='hosting'){
          host.textContent='End party'
          host.disabled=false
          invite.hidden=$('#copy').hidden=false
          invite.replaceChildren(...msg.urls.map(url=>new Option(url,url)))
          info.textContent=msg.urls.length>1?'Share the link on trusted Wi-Fi. Keep this tab open.':'Local test only. Run npm run party for a Wi-Fi link.'
          discord.hidden=!msg.configured
          discord.disabled=false
          discord.textContent='Join Discord'
          if(!msg.configured)info.textContent+=' Discord setup: see README.'
          $('#audience').textContent='· 0'
          tap=new AudioWorkletNode(audio,'master-tap',{numberOfOutputs:0})
          tap.port.onmessage=({data})=>{
            if(ws?.readyState===1&&ws.bufferedAmount<96000)ws.send(data)
          }
          output.connect(tap)
          publish()
          interval=setInterval(publish,300)
        }
        if(msg.type==='counts'){
          $('#audience').textContent=`· ${msg.listeners}`
          counts(msg.votes)
        }
        if(msg.type==='request'&&library?.[msg.index]?.title.slice(0,80)===msg.title){
          const track=library[msg.index]
          requests.add(track)
          drawRequests()
          status(`Request: ${track.title} · Open Party`)
        }
        if(msg.type==='voice'){
          discord.disabled=msg.state==='connecting'
          discord.textContent=({live:'Leave Discord',connecting:'Connecting…',off:'Join Discord',failed:'Retry Discord'})[msg.state]
          if(msg.state==='failed')status('Discord unavailable. Check server credentials and voice permissions.')
        }
      }
    }catch{
      closed()
      info.textContent='Hosting needs AudioWorklet on localhost. Run npm run party and open the printed address.'
    }
  }
  discord.onclick=()=>send({type:'discord',enabled:discord.textContent!=='Leave Discord'})
  $('#copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(invite.value);status('Invite copied')}
    catch{prompt('Copy this invitation:',invite.value)}
  }
  return publish
}
