import {useEffect,useRef,useState,createContext,useContext} from 'react';
import { Link } from 'react-router-dom';
import {motion} from 'motion/react';
import {useDevice} from '../state/device';
import {ConnectionBadge} from './components/common';
import type {Mode} from './scene';
export const Appearance=createContext({light:false,reduce:false});
export function DeviceStatus(){
 const {source,status}=useDevice();
 return <ConnectionBadge status={status} label={source?.label}/>;
}
export function FlowHead({mode}:{mode:Mode}){
 const {light,reduce}=useContext(Appearance);
 const canvas=useRef<HTMLCanvasElement>(null);
 const [focus,setFocus]=useState(false),[sync,setSync]=useState(false);
 const [state,ready]=useState('載入線條模型…');
 const {status,kind}=useDevice();
 const device=mode==='device',home=mode==='home',interactive=device||home;
 const signal=device&&status.state==='streaming';
 const live=sync&&signal;
 useEffect(()=>{if(!signal)setSync(false)},[signal]);
 useEffect(()=>{
  let disposed=false,stop:(()=>void)|undefined;
  const timer=setTimeout(()=>ready('模型仍在載入，可直接使用其他功能。'),6000);
  import('./scene').then(({mount})=>{
    if(disposed||!canvas.current)return;
    stop=mount(canvas.current,mode,reduce,light,focus,live);
    clearTimeout(timer);ready('');
  }).catch(()=>{clearTimeout(timer);if(!disposed)ready('無法載入模型，請重新整理或直接操作。')});
  return ()=>{disposed=true;clearTimeout(timer);stop?.()};
 },[mode,reduce,light,focus,live]);
 return <motion.div className={'sculpt '+mode} layoutId={!reduce&&(home||mode==='intro')?'silk':undefined} transition={{duration:.68,ease:[.22,1,.36,1]}}>
   <canvas ref={canvas} tabIndex={interactive&&!live?0:-1} aria-label="頭頸線條模型，左右鍵旋轉，加減鍵縮放，Home 回正"
     onClick={e=>{if(home&&!focus&&e.detail&&e.currentTarget.dataset.moved!=='yes')setFocus(true)}}/>
   {live&&<span className="invalid" role="status">等待有效的姿態資料</span>}
   {state&&<span role="status">{state}</span>}
   {home&&<div className="hardware">
    {focus&&<div><DeviceStatus/><p>頭帶環繞耳朵上方，後方感測盒箭頭朝上。</p><Link to="/device">裝置連線 ↗</Link></div>}
    <button onClick={()=>setFocus(!focus)} aria-expanded={focus}>{focus?'返回模型':'＋ 展示頭帶'}</button></div>}
   {device&&<div className="sync"><DeviceStatus/>
    {signal&&<button className="btn" onClick={()=>setSync(!sync)}>{live?'返回展示':kind==='ble'?'同步頭帶姿態':'同步目前來源'}</button>}
    <small>{live?(kind==='ble'?'即時頭帶同步':'即時來源同步・非實體頭帶'):'配戴展示'}</small></div>}
 </motion.div>
}
