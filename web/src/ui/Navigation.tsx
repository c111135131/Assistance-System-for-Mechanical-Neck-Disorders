import {useEffect,useRef,useState} from 'react';
import {NavLink,useLocation} from 'react-router-dom';
import {useSettings} from '../state/settings';
import {demoMode} from '../data';
import {DeviceStatus} from './FlowHead';
const links=[['/','首頁'],['/train','復健訓練'],['/screening','頸部篩檢'],['/device','裝置連線'],['/plan','訓練計畫'],['/progress','紀錄與分析'],['/coach','AI 復健教練'],['/awards','成就與徽章'],['/settings','設定與使用者'],['/help','操作說明']];
const labels={auto:'自動',light:'淺色',dark:'深色'};
export function MusicControls(){
 const {music,musicVolume,set}=useSettings();
 return <>
 <label><input type="checkbox" checked={music} onChange={e=>set({music:e.target.checked})}/> 背景音樂</label>
 <label>音量 {musicVolume}% <input aria-label="BGM 音量" type="range" min="0" max="100" step="5" value={musicVolume} onChange={e=>set({musicVolume:e.target.valueAsNumber})}/></label></>
}
export function Preferences(){
 const {theme,reduce,set}=useSettings();
 return <div className="row"><label>主題　<select className="btn" value={theme} onChange={e=>set({theme:e.target.value as typeof theme})}>{Object.entries(labels).map(([key,v])=><option key={key} value={key}>{v}</option>)}</select></label>
 <label><input type="checkbox" checked={reduce} onChange={e=>set({reduce:e.target.checked})}/> 減少動畫</label>
 <MusicControls/></div>
}
export function Navigation({active}:{active:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const {theme,set}=useSettings();
 const {pathname}=useLocation();
 useEffect(()=>dialog.current?.close(),[pathname]);
 const open=()=>dialog.current?.showModal();
 const paths=['M3 10L12 3L21 10V21H15V14H9V21H3Z','M3 12H7L10 4L14 20L17 12H21','M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M6 12H18','M3 7H21M3 16H21'];
 const icon=(i:number)=><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d={paths[i]}/></svg>;
 return <header className="bar no-print">
  <NavLink className="mark" to="/" aria-label="頸動復健首頁"><svg width="56" height="42" viewBox="0 0 56 42" aria-hidden>{Array.from({length:7},(_,i)=><path key={i} d={`M2 ${34-i*2}Q14 -4 26 ${20+i*2}T54 ${7+i*2}`} fill="none" stroke="currentColor"/>)}</svg>Motion</NavLink>
  {demoMode?<small>模擬資料</small>:active&&<small>本機資料庫</small>}
  {active&&<nav aria-label="主要功能">{links.slice(0,3).map(([to,l])=><NavLink key={to} to={to}>{l}</NavLink>)}</nav>}
  <button className="theme" aria-label={'主題：'+labels[theme]} onClick={()=>set({theme:theme==='auto'?'light':theme==='light'?'dark':'auto'})}>◐ <small>{labels[theme]}</small></button>
  {active&&<><button className="menuBtn" onClick={open}>Menu {icon(3)}</button>
  <nav className="dock" aria-label="手機導覽">{links.slice(0,3).map(([to],i)=><NavLink key={to} to={to}>{icon(i)}{['首頁','訓練','篩檢'][i]}</NavLink>)}<button onClick={open}>{icon(3)}選單</button></nav>
  <dialog ref={dialog} aria-label="網站選單" onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
   <section><div className="row"><DeviceStatus/><button onClick={()=>dialog.current?.close()}>關閉　×</button></div>
    {links.map(([to,l],i)=><NavLink key={to} to={to} onClick={()=>dialog.current?.close()} style={{animationDelay:i*32+'ms'}}><small>{String(i+1).padStart(2,'0')}</small>{l}</NavLink>)}
    <Preferences/>
   </section>
  </dialog></>}
 </header>
}
let played=false;
export function Opening({reduce}:{reduce:boolean}){
 const [show,change]=useState(!played&&!reduce);
 useEffect(()=>{played=true;const t=setTimeout(()=>change(false),1900);return()=>clearTimeout(t)},[]);
 if(!show||reduce)return null;
 return <div className="opening" aria-hidden={false}><i aria-hidden>Motion</i><svg viewBox="0 0 600 160" aria-hidden>{Array.from({length:44},(_,n)=><path key={n} d={`M0 80 Q180 ${-80+n*7} 300 80 T600 80`} stroke="currentColor" fill="none"/>)}</svg><button onClick={()=>change(false)}>略過動畫</button></div>
}
