import {catalog} from '../src/voice/catalog';
import {copyFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
mkdirSync('public/audio/zh-TW',{recursive:true});
writeFileSync('public/audio/zh-TW/manifest.json',JSON.stringify(Object.entries(catalog).map(([id,text])=>({id,text,file:id.replaceAll('.','/')+'-'+createHash('sha256').update(text).digest('hex').slice(0,10)+'.wav'})),null,2)+'\n');
copyFileSync('public/audio/zh-TW/manifest.json','src/voice/manifest.json');
