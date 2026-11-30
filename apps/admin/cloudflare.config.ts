import {bindings,defineConfig} from '@cloudflare/config/public';
import {bindingNames,compatibilityDate,localEnvironment} from '../../services/api/local-config.ts';

const environment=localEnvironment(process.env.SORAMARU_RUNTIME);
const names=bindingNames(environment);

export default defineConfig({worker:{
  name:'soramaru-local-admin',entrypoint:'./server/worker.ts',compatibilityDate,
  workersDev:false,previewUrls:false,
  assets:{runWorkerFirst:true},
  env:{
    APP_ENV:bindings.text(environment),
    ASSETS:bindings.assets(),
    DB:bindings.d1({id:names.db,name:names.d1Name,dev:{remote:false}}),
    PRIVATE_MEDIA:bindings.r2({name:names.media,dev:{remote:false}}),
    QUARANTINE:bindings.r2({name:names.quarantine,dev:{remote:false}}),
  },
}});
