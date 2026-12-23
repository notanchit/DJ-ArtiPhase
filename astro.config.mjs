import { defineConfig } from 'astro/config'
import { attachRoom } from './server/room.js'
import { profiles } from './server/profiles.js'

export default defineConfig({
  devToolbar:{enabled:false},
  vite:{server:{fs:{deny:['.env','.env.*','*.{crt,pem,key,p12,pfx,cer,der}','.npmrc','.yarnrc.yml','**/.git/**','**/tracks/**','**/stems/**','**/.venv/**']}},
  plugins:[{name:'phase-room',configureServer({httpServer,middlewares}){
    if(httpServer)attachRoom(httpServer)
    middlewares.use(profiles)
  }}]}
})
