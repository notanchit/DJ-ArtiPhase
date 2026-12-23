import {randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {WebSocketServer} from 'ws'

const loopback=ip=>['::1','127.0.0.1','::ffff:127.0.0.1'].includes(ip)
const privateIP=ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
const send=(socket,data)=>{if(socket?.readyState===1)socket.send(JSON.stringify(data))}

// One host per process. Guests have a random, session-only invitation, never host rights.
export function attachRoom(server,lan=false){
  const sockets=new WebSocketServer({noServer:true,maxPayload:65536})
  const guests=new Set()
  let host,invite,latest,battle,votes,voice,connecting=false
  const config=process.env
  const configured=!!(config.DISCORD_BOT_TOKEN&&config.DISCORD_VOICE_CHANNEL)
  function broadcast(data){
    send(host,data)
    for(const guest of guests)send(guest,data)
  }
  function totals(){
    broadcast({type:'counts',listeners:guests.size,votes})
  }
  function disconnectVoice(){
    voice?.close()
    voice=null
    send(host,{type:'voice',state:'off'})
  }
  async function connectVoice(socket){
    if(!configured||connecting||voice)return
    connecting=true
    send(socket,{type:'voice',state:'connecting'})
    try{
      const {join}=await import('./voice.js')
      const connection=await join(config.DISCORD_BOT_TOKEN,config.DISCORD_VOICE_CHANNEL,()=>{
        if(host===socket)disconnectVoice()
      })
      if(socket!==host)return connection.close()
      voice=connection
      send(socket,{type:'voice',state:'live'})
    }catch{
      send(socket,{type:'voice',state:'failed'})
    }finally{connecting=false}
  }
  server.on('upgrade',(req,socket,head)=>{
    const path=req.url
    if(!path?.startsWith('/phase/'))return
    const local=loopback(req.socket.remoteAddress)
    const name=req.headers.host
    const start=path==='/phase/host'
    const allowedHost=/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(name)
    if(req.headers.origin!==`http://${name}`||
       (start?(!local||!allowedHost||host):(!host||(!local&&!lan)||path!==`/phase/${invite}`||guests.size>=20))){
      socket.destroy()
      return
    }
    sockets.handleUpgrade(req,socket,head,ws=>{
      ws.on('error',()=>ws.terminate())
      if(start){
        host=ws
        invite=randomBytes(16).toString('hex')
        latest=null
        battle=null
        votes=[0,0]
        const ips=lan?Object.values(networkInterfaces()).flat().filter(d=>d.family==='IPv4'&&privateIP(d.address)).map(d=>d.address):[]
        const urls=[...ips,'127.0.0.1'].map(ip=>`http://${ip}:${server.address().port}/room/#${invite}`)
        send(ws,{type:'hosting',urls,configured})
        ws.on('close',()=>{
          host=null
          invite=null
          disconnectVoice()
          for(const guest of guests)guest.close(1000,'Party ended')
          guests.clear()
        })
      }else{
        guests.add(ws)
        if(latest)send(ws,latest)
        totals()
        ws.on('close',()=>{if(guests.delete(ws))totals()})
      }
      let lastRequest=0,voted
      ws.on('message',(data,binary)=>{
        if(binary){
          if(ws!==host||data.length!==3840)return
          for(const guest of guests){
            if(guest.listening&&guest.readyState===1&&guest.bufferedAmount<96000)guest.send(data)
          }
          voice?.write(data)
          return
        }
        let msg
        try{msg=JSON.parse(data)}catch{return}
        if(!msg||typeof msg!=='object')return
        if(ws===host){
          if(msg.type==='discord')return msg.enabled?connectVoice(ws):disconnectVoice()
          if(msg.type!=='set'||!Array.isArray(msg.tracks))return
          latest=msg
          if(battle!==msg.battle){
            battle=msg.battle
            votes=[0,0]
            totals()
          }
          for(const guest of guests)send(guest,msg)
          return
        }
        if(!guests.has(ws))return
        if(msg.type==='listen')ws.listening=msg.enabled===true
        if(msg.type==='request'&&Number.isInteger(msg.index)&&latest?.tracks[msg.index]&&Date.now()-lastRequest>3000){
          lastRequest=Date.now()
          send(host,{type:'request',index:msg.index,title:latest.tracks[msg.index]})
          send(ws,{type:'requested'})
        }
        if(msg.type==='vote'&&battle&&latest?.round==='vote'&&voted!==battle&&[0,1].includes(msg.choice)){
          voted=battle
          votes[msg.choice]++
          send(ws,{type:'voted'})
          totals()
        }
      })
    })
  })
}
