import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {attachRoom} from './room.js'
import {profiles} from './profiles.js'

const lan=process.argv.includes('--lan')
const server=createServer((req,res)=>profiles(req,res,async()=>{
  // Serve only the compiled pages and assets, never source files or local tracks.
  const path=req.url.split('?')[0]
  const file=path==='/'?'index.html':path==='/room/'?'room/index.html':
    /^\/_astro\/[\w.-]+\.(css|js)$/.test(path)?path.slice(1):null
  if(!file)return res.writeHead(404).end()
  try{
    const contents=await readFile(new URL('../dist/'+file,import.meta.url))
    const type={html:'text/html',css:'text/css',js:'text/javascript'}[file.split('.').pop()]
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff'}).end(contents)
  }catch{res.writeHead(404).end()}
}))
attachRoom(server,lan)
server.listen(4322,lan?'0.0.0.0':'127.0.0.1',()=>console.log('Host: http://127.0.0.1:4322'))
