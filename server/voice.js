import {Client,GatewayIntentBits} from 'discord.js'
import {createAudioPlayer,createAudioResource,entersState,joinVoiceChannel,StreamType,VoiceConnectionStatus} from '@discordjs/voice'
import {PassThrough} from 'node:stream'

export async function join(token,channelId,onFailure){
  const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildVoiceStates]})
  const player=createAudioPlayer()
  const pcm=new PassThrough({highWaterMark:38400})
  let connection
  function close(){
    player.stop(true)
    pcm.destroy()
    if(connection&&connection.state.status!==VoiceConnectionStatus.Destroyed)connection.destroy()
    client.destroy()
  }
  try{
    await client.login(token)
    const channel=await client.channels.fetch(channelId)
    if(!channel?.guild||!channel.isVoiceBased())throw new Error('Expected a guild voice channel')
    connection=joinVoiceChannel({channelId,guildId:channel.guild.id,adapterCreator:channel.guild.voiceAdapterCreator,selfDeaf:true})
    connection.on('error',onFailure)
    player.on('error',onFailure)
    await entersState(connection,VoiceConnectionStatus.Ready,20000)
    connection.on(VoiceConnectionStatus.Disconnected,onFailure)
    connection.subscribe(player)
    player.play(createAudioResource(pcm,{inputType:StreamType.Raw}))
    return {close,write:chunk=>{if(!pcm.writableNeedDrain)pcm.write(chunk)}}
  }catch(error){
    close()
    throw error
  }
}
