import {readFile,readdir,realpath} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {basename,join} from 'node:path'
import {languages} from '../src/languages.js'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'

const folder=fileURLToPath(new URL('../tracks',import.meta.url))
let files=new Map()

async function scan(){
  const found=new Map()
  let entries
  try{entries=await readdir(folder,{recursive:true,withFileTypes:true})}
  catch(error){if(error.code!=='ENOENT')throw error;entries=[]}
  for(const entry of entries){
    if(!entry.isFile()||!/\.(mp3|webm|wav|flac|m4a|aac|ogg|opus)$/i.test(entry.name))continue
    const path=join(entry.parentPath,entry.name)
    if(/\.webm$/i.test(path)&&await realpath(path.slice(0,-5)+'.mp3').catch(()=>null))continue
    try{
      if(await realpath(path)!==path)continue
      const hash=createHash('sha256')
      await pipeline(createReadStream(path),hash)
      const digest=hash.digest('hex')
      const language=languages.find(l=>l.toLowerCase()===basename(entry.parentPath).toLowerCase())
      if(!found.has(digest))found.set(digest,{name:entry.name,path,language})
    }catch(error){
      if(!['ENOENT','EACCES','EBUSY','EPERM'].includes(error.code))throw error
    }
  }
  files=found
  return Array.from(files,([digest,{name,language}])=>({digest,name,language})).sort((a,b)=>a.name.localeCompare(b.name))
}

// Only the host can enumerate tracks or read by digest. Guests get the live mix only.
export async function profiles(req,res,next){
  const match=/^\/phase-(map|analysis)\/([a-f0-9]{64})$/.exec(req.url)
  const riff=/^\/phase-riff\/([a-f0-9]{64})$/.exec(req.url)
  const clip=/^\/phase-clip\/(voice|backing|drums)\/([a-f0-9]{64})\/(\d{1,8})$/.exec(req.url)
  const list=req.url==='/phase-tracks'
  const song=/^\/phase-tracks\/([a-f0-9]{64})$/.exec(req.url)
  if(!match&&!list&&!song&&!riff&&!clip)return next()
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host)||
    (req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)||
    req.method!=='GET'||req.headers['x-phase']!==(match?'map':'tracks')){
    res.writeHead(403).end()
    return
  }
  res.setHeader('Cache-Control','no-store')
  if(clip){
    // Decode just the overlap, not four entire songs' worth of PCM.
    const parts=clip[1]==='backing'?['drums','bass','other']:[clip[1]==='voice'?'vocals':'drums']
    const inputs=[]
    for(const part of parts){
      const path=fileURLToPath(new URL(`../stems/${clip[2]}/${part}.flac`,import.meta.url))
      if(await realpath(path).catch(()=>null)!==path)return res.writeHead(404).end()
      inputs.push('-ss',String(Number(clip[3])/1000),'-i',path)
    }
    const mix=parts.length===1?[]:['-filter_complex','amix=inputs=3:normalize=0']
    execFile('ffmpeg',['-nostdin','-v','error',...inputs,...mix,'-t',clip[1]==='drums'?'1':'14','-f','wav','pipe:1'],
      {encoding:'buffer',maxBuffer:3*1024**2,timeout:6000,windowsHide:true},(error,data)=>{
        if(error)return res.writeHead(503).end()
        res.writeHead(200,{'Content-Type':'audio/wav'}).end(data)
      })
    return
  }
  if(list){
    try{
      const result=await scan()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
    }catch{res.writeHead(500).end()}
    return
  }
  if(song||riff){
    const path=riff?fileURLToPath(new URL(`../stems/${riff[1]}/other.flac`,import.meta.url)):files.get(song[1])?.path
    if(!path||await realpath(path).catch(()=>null)!==path)return res.writeHead(404).end()
    res.setHeader('Content-Type','application/octet-stream')
    await pipeline(createReadStream(path),res).catch(()=>res.destroy())
    return
  }
  try{
    const file=match[1]==='map'?`${match[2]}/vocals.json`:`analysis/${match[2]}.json`
    const data=await readFile(new URL(`../stems/${file}`,import.meta.url))
    res.writeHead(200,{'Content-Type':'application/json'}).end(data)
  }catch{
    res.writeHead(204).end()
  }
}
