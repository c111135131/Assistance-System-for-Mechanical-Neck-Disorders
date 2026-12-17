import {create} from 'zustand';
import {poseHub} from '../core/pose/PoseHub';
import {demoMode,getAppState,getRepo} from '../data';
import type {DeviceRecord} from '../data/types';
import {BleHeadbandSource} from '../devices/ble/BleHeadbandSource';

export const useBandSync=create<{message:string;retry:boolean}>(()=>({message:'',retry:false}));
const report=(message:string,retry=false)=>useBandSync.setState({message,retry});
let owner='', key='', readable=false;
let writes=Promise.resolve();
function valid(q: unknown): q is NonNullable<DeviceRecord['mount']>{
 return Array.isArray(q)&&q.length===4&&q.every(Number.isFinite)&&Math.abs(1-Math.hypot(...q))<.001;
}
function current(src:BleHeadbandSource,uid:string){
 return poseHub.source===src && getAppState().user?.uid===uid && !!uid;
}

// Only called before enabling notifications, never change calibration mid-trial.
export async function prepareBand(src:BleHeadbandSource){
 const uid=getAppState().user?.uid,id=src.device?.id;
 if(!uid||!id||!current(src,uid))return;
 owner=uid;
 key='neckrehab.mount.'+JSON.stringify([demoMode,uid,id]);
 readable=false;
 report('正在讀取頭帶設定…');
 let local:unknown;
 try{local=JSON.parse(localStorage.getItem(key)??'null')}catch{ /* optional cache */ }
 let mount:unknown;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const record=await Promise.race([
   writes.then(()=>getRepo().getDevice(uid,id)),
   new Promise<never>((_,reject)=>{timer=setTimeout(reject,3000)})
  ]);
  if(!current(src,uid))return;
  readable=true;
  mount=record?.mount;
  report('');
 }catch{
  if(!current(src,uid))return;
  report('無法讀取頭帶紀錄，請確認本機伺服器後重新連線。');
 }finally{clearTimeout(timer)}
 if(valid(local))mount=local;
 if(valid(mount))poseHub.restoreMount(mount);
}

export function persistBand(){
 const src=poseHub.source,uid=owner;
 if(!(src instanceof BleHeadbandSource)||!src.device||!current(src,uid)||!poseHub.isLive())return;
 const mount:DeviceRecord['mount']=poseHub.mountState==='preset'?null:[...poseHub.processor.mount];
 if(mount)try{localStorage.setItem(key,JSON.stringify(mount))}catch{ /* SQLite remains available */ }
 // Never overwrite a previously saved calibration after a failed lookup.
 if(!readable&&poseHub.mountState!=='calibrated')return;
 const record:DeviceRecord={
  id:src.device.id,name:src.device.name??'NeckBand',fw:src.info?.fw??null,
  imu:src.info?.imu?.includes('BNO')?'BNO085':src.info?.imu?.includes('MPU')?'MPU6050':'none',
  battery:src.battery??null,lastSeen:new Date().toISOString(),mount
 };
 report('正在同步頭帶設定…');
 const repo=getRepo(),cacheKey=key;
 writes=writes.then(async()=>{
  try{
   await repo.saveDevice(uid,record);
   if(mount&&!demoMode)try{
     if(localStorage.getItem(cacheKey)===JSON.stringify(mount))localStorage.removeItem(cacheKey);
   }catch{ /* optional cache */ }
   if(current(src,uid))report(demoMode?'展示模式 · 僅暫存頭帶設定':mount?'頭帶與裝戴校正已儲存至本機資料庫':'頭帶資訊已儲存，尚未做裝戴校正');
  }catch{
   if(current(src,uid))report('頭帶設定尚未寫入本機資料庫，請確認連線後重試。',true);
  }
 });
}
