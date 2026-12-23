// Self-supervised task: distinguish adjacent four-second windows from shuffled ones.
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {analyze} from '../src/dj.js'
import {autoGrid} from '../src/audio.js'
import {distance,predict,section} from '../src/continuity.js'

const files=new Map()
for(const name of readdirSync('tracks',{recursive:true}).filter(n=>/\.(mp3|webm|wav|flac|m4a|aac|ogg|opus)$/i.test(n))){
  const path=resolve('tracks',name)
  if(/\.webm$/i.test(name)&&existsSync(path.slice(0,-5)+'.mp3'))continue
  try{files.set(createHash('sha256').update(readFileSync(path)).digest('hex'),path)}
  catch(error){if(error.code!=='ENOENT')throw error}
}
const songs=[]
mkdirSync('stems/analysis',{recursive:true})
function profile(digest,path){
  const cache=`stems/analysis/${digest}.json`
  if(existsSync(cache))return JSON.parse(readFileSync(cache))
  const raw=execFileSync('ffmpeg',['-nostdin','-v','error','-i',path,'-vn','-af','pan=mono|c0=c0','-ar','48000','-f','f32le','pipe:1'],{maxBuffer:512*1024**2})
  const data=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4)
  const buffer={sampleRate:48000,duration:data.length/48000,getChannelData:()=>data}
  const grid=autoGrid(buffer)
  const stats={duration:buffer.duration,...grid,...analyze(buffer,grid.bpm)}
  writeFileSync(cache,JSON.stringify(stats))
  return stats
}
for(const [digest,path] of [...files].sort(([a],[b])=>a.localeCompare(b))){
  let stats
  try{stats=profile(digest,path)}
  catch(error){console.warn('Skipping',path,error.message);continue}
  const {sections}=stats
  const windows=[]
  for(let i=0;i+8<=sections.length;i+=2)windows.push(section(sections,i/2))
  if(windows.length>=24)songs.push(windows)
}

function examples(group){
  const pairs=[]
  for(const [n,song] of group.entries()){
    for(let i=0;i+4<song.length;i++){
      const a=song[i],b=song[i+4]
      const other=group[(n+1)%group.length]
      const shuffled=i%2?song[(i+Math.floor(song.length/2))%song.length]:other[(i*17+n)%other.length]
      if(Math.min(a[0],b[0],shuffled[0])<-45)continue
      pairs.push([distance(a,b),distance(a,shuffled)])
    }
  }
  return pairs
}

function fit(pairs){
  const size=pairs.length*2
  const scale=Array(10).fill(0)
  for(const pair of pairs)for(const row of pair)row.forEach((x,i)=>scale[i]+=x*x/size)
  const norm=scale.map(x=>Math.sqrt(x)||1)
  const rows=pairs.flat().map(row=>row.map((v,i)=>v/norm[i]))
  const model={weights:Array(10).fill(0),bias:0}
  for(let epoch=0;epoch<250;epoch++){
    const grad=Array(10).fill(0)
    let bias=0
    for(let n=0;n<size;n++){
      const row=rows[n],err=predict(row,model)-(1-n%2)
      for(let i=0;i<10;i++)grad[i]+=row[i]*err
      bias+=err
    }
    model.bias-=.5*bias/size
    model.weights=model.weights.map((v,i)=>v-.5*(grad[i]/size+.002*v))
  }
  model.weights=model.weights.map((v,i)=>v/norm[i])
  return model
}

if(songs.length<6)throw Error('Need at least six usable tracks for a separate holdout')
const split=Math.floor(songs.length*.8)
const held=examples(songs.slice(split))
const trial=fit(examples(songs.slice(0,split)))
const wins=held.filter(([a,b])=>predict(a,trial)>predict(b,trial)).length
const accuracy=wins/held.length
console.log({unique:files.size,songs:songs.length,heldOutSongs:songs.length-split,heldPairs:held.length,accuracy})
if(!(accuracy>.5))throw Error('Failed held-out check; not replacing model')
const all=examples(songs)
const model={...fit(all),tracks:songs.length,examples:2*all.length}
console.log(model)
writeFileSync(new URL('../src/continuity.json',import.meta.url),JSON.stringify(model,null,2)+'\n')
