import {readFile} from 'node:fs/promises'

// Only the local console may look up an exact file's activity map. No audio or names.
export async function profiles(req,res,next){
  const match=/^\/phase-map\/([a-f0-9]{64})$/.exec(req.url)
  if(!match)return next()
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host)||
    req.method!=='GET'||req.headers['x-phase']!=='map'){
    res.writeHead(403).end()
    return
  }
  res.setHeader('Cache-Control','no-store')
  try{
    const data=await readFile(new URL(`../stems/${match[1]}/vocals.json`,import.meta.url))
    res.writeHead(200,{'Content-Type':'application/json'}).end(data)
  }catch{
    res.writeHead(204).end()
  }
}
