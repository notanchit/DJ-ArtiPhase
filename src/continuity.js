// Four seconds of half-second measurements: average and variation in each band.
export function section(frames,at){
  const first=Math.max(0,Math.min(frames.length-8,Math.round(at*2)))
  const part=frames.slice(first,first+8)
  const result=[]
  for(let k=0;k<5;k++){
    const mean=part.reduce((s,row)=>s+row[k],0)/part.length
    result.push(mean,Math.sqrt(part.reduce((s,row)=>s+(row[k]-mean)**2,0)/part.length))
  }
  return result
}

export function distance(a,b){
  return a.map((x,i)=>Math.abs(x-b[i]))
}

export function predict(features,model){
  const score=features.reduce((s,x,i)=>s+x*model.weights[i],model.bias)
  return 1/(1+Math.exp(-score))
}
