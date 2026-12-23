import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import WebSocket from 'ws'
import {attachRoom} from '../server/room.js'

test('only a host can publish, guests request and vote once, closing expires the link',{timeout:5000},async t=>{
  const server=createServer()
  attachRoom(server)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address=`127.0.0.1:${server.address().port}`
  function connect(path,origin=`http://${address}`){
    const socket=new WebSocket(`ws://${address}/phase/${path}`,{origin})
    t.after(()=>socket.terminate())
    return socket
  }
  const receive=async socket=>JSON.parse((await once(socket,'message'))[0])
  t.after(()=>server.close())
  await once(connect('host','http://wrong.example'),'error')
  const host=connect('host')
  const token=new URL((await receive(host)).urls[0]).hash.slice(1)
  await once(connect('host'),'error')
  const guest=connect(token)
  assert.equal((await receive(host)).listeners,1)
  const update={type:'set',battle:'match',round:'vote',tracks:['Night Drive']}
  const received=new Promise(resolve=>guest.on('message',data=>{
    if(JSON.parse(data).type==='set')resolve(JSON.parse(data))
  }))
  host.send(JSON.stringify(update))
  await receive(host)
  assert.deepEqual(await received,update)
  guest.send(JSON.stringify({type:'set',tracks:['Fake']}))
  guest.send(JSON.stringify({type:'vote',choice:0}))
  assert.deepEqual((await receive(host)).votes,[1,0])
  guest.send(JSON.stringify({type:'vote',choice:1}))
  guest.send(JSON.stringify({type:'request',index:0}))
  assert.deepEqual(await receive(host),{type:'request',index:0,title:'Night Drive'})
  host.close()
  await once(guest,'close')
  await once(connect(token),'error')
})
