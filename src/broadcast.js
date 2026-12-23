// Stereo signed PCM, 20 ms per packet at 48 kHz. No microphone access.
class MasterTap extends AudioWorkletProcessor{
  samples=new Int16Array(1920)
  index=0
  process([input]){
    if(!input.length)return true
    for(let i=0;i<input[0].length;i++){
      for(let ch=0;ch<2;ch++){
        const value=(input[ch]||input[0])[i]
        this.samples[this.index++]=Math.round(32767*Math.max(-1,Math.min(1,value)))
      }
      if(this.index===1920){
        this.port.postMessage(this.samples.buffer)
        this.index=0
      }
    }
    return true
  }
}
registerProcessor('master-tap',MasterTap)
