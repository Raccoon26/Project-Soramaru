import {bindings} from '@cloudflare/config/public';
import {cloudflare} from '@cloudflare/vite-plugin';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import {localEnvironment} from '../../services/api/local-config.ts';
import memberConfig from '../../services/api/cloudflare.config.ts';

export default defineConfig(({command,isPreview})=>{
  const environment=localEnvironment(process.env.SORAMARU_RUNTIME);
  const serve=command==='serve'&&!isPreview;
  const key=process.env.SORAMARU_STAFF_KEY;
  const memberKey=process.env.SORAMARU_LOCAL_AUTH_KEY;
  if(!serve&&(key!==undefined||memberKey!==undefined)) throw new Error('Local auth keys are development only');
  if(serve&&(!key||!memberKey||![key,memberKey].every(value=>/^[a-f0-9]{64}$/.test(value)))) {
    throw new Error('Use the local staff launcher');
  }
  return {plugins:[cloudflare({remoteBindings:false,inspectorPort:false,types:{generate:false},
    persistState:{path:fileURLToPath(new URL('../../.local/backend/'+environment,import.meta.url))},
    ...(key&&memberKey?{auxiliaryWorkers:[{devOnly:true,config:()=>({...memberConfig.worker,
      name:'soramaru-local-member',entrypoint:'../../services/api/src/local-emulator.ts',
      env:{...memberConfig.worker.env,AUTH_SESSION_KEY:bindings.text(memberKey)}})}],config:loaded=>{
      const worker=loaded.worker;
      if(!worker||typeof worker!=='object') throw new Error('Missing admin Worker');
      return {...loaded,worker:{...worker,entrypoint:'./server/local.ts',assets:{runWorkerFirst:['/v1/*']},
        env:{...worker.env,STAFF_KEY:bindings.text(key),MEMBER_API:bindings.worker({worker:'soramaru-local-member',dev:{remote:false}})}}};
    }}:{}),
  })]};
});
