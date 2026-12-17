import { useEffect } from 'react';
import {useSettings} from '../state/settings';
import {localSpeaker,useVoice,speak,stopVoice,pauseVoice,resumeVoice,replay,preload,type Kind} from './manager';
import {copy} from './catalog';

export function VoiceControls({text,kind='guide',auto=false,preview=false}:{text?:string;kind?:Kind;auto?:boolean;preview?:boolean}){
 const enabled=useSettings(s=>s.voice);
 const set=useSettings(s=>s.set);
 const {phase,error,source}=useVoice();
 useEffect(()=>{
  if(!text||!enabled)return;
  preload(text);
  const timer=auto?setTimeout(()=>speak(text,{kind}),kind==='safety'?0:100):undefined;
  return ()=>{clearTimeout(timer);if(useVoice.getState().text===text)stopVoice()};
 },[text,enabled,auto,kind]);
 const play=()=>text?speak(text,{kind,manual:true}):replay();
 return <div className="reader no-print" data-phase={phase}>
 <button type="button" className="read-toggle" title={enabled?"關閉語音":"開啟語音"} aria-label="語音引導" aria-pressed={enabled} onClick={()=>{set({voice:!enabled});if(!enabled)play()}}>
 <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" fill="none" strokeWidth="1.8" aria-hidden><path d="M3 9h4l5-4v14l-5-4H3Z"/><path d={enabled?'M16 8q4 4 0 8m3-11q7 7 0 14':'M16 9l6 6m0-6-6 6'}/></svg>{enabled?'語音開':'語音關'}</button>
 {enabled&&<><button type="button" aria-label={preview?"試聽":"重播語音"} title={preview?"試聽":"重播語音"} onClick={play}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 5v6h6M4 11a8 8 0 1 1 2 7"/></svg>{preview?'試聽':'重播語音'}</button>
 {(phase==='playing'||phase==='paused')&&<button type="button" title={phase==="paused"?"繼續朗讀":"暫停朗讀"} aria-label={phase==="paused"?"繼續朗讀":"暫停朗讀"} onClick={phase==='paused'?resumeVoice:pauseVoice}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="currentColor"><path d={phase==='paused'?'M6 4v16l14-8Z':'M5 4h5v16H5zM14 4h5v16h-5z'}/></svg><span className="wave" aria-hidden>{[0,1,2,3,4].map(i=><i key={i} style={{animationDelay:-.13*i+'s'}}/>)}</span>{phase==='paused'?'繼續朗讀':'暫停朗讀'}</button>}
 {phase!=='idle'&&<button type="button" aria-label="停止朗讀" title="停止朗讀" onClick={stopVoice}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>停止朗讀</button>}
 {error&&<small role="status">{error}</small>}{source&&<small className="voice-name">{source}</small>}</>}
 </div>
}

export function VoiceSettings(){
 const s=useSettings(),voices=useVoice(v=>v.voices);
 const switches={readQuestions:'問卷自動朗讀',actions:'動作引導語音',countdown:'倒數語音',completion:'完成提示語音',sound:'提示音效',reduce:'減少動畫',largeText:'大字模式'};
 return <section className="card stack voice-settings">
 <h2>語音與引導</h2>
 <label>啟用語音引導<input type="checkbox" checked={s.voice} onChange={e=>s.set({voice:e.target.checked})}/></label>
 <label>語音選擇<select className="btn" value={voices.some(v=>v.voiceURI===s.speaker)?s.speaker:''} onChange={e=>s.set({speaker:e.target.value})}>
 <option value="">本機音檔 · {localSpeaker}</option>
 {voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name}（{v.localService?'裝置':'線上，限固定文案'}）</option>)}</select></label>
 <small>音檔缺失時優先使用 {voices.find(v=>v.localService)?.name??'畫面文字'}。{s.speaker&&!voices.some(v=>v.voiceURI===s.speaker)&&'上次選擇的聲音目前無法使用。'}</small>
 <label>語速<select className="btn" value={s.rate} onChange={e=>s.set({rate:+e.target.value})}>{[.75,.85,.9,1,1.1,1.25].map(r=><option key={r} value={r}>{r.toFixed(2)}×</option>)}</select></label>
 <label>語音音量 {s.volume}%<input type="range" min="0" max="100" step="5" value={s.volume} onChange={e=>s.set({volume:e.target.valueAsNumber})}/></label>
 <p>{copy.preview}</p><VoiceControls preview text={copy.preview}/>
 {Object.entries(switches).map(([key,label])=><label key={key}>{label}<input type="checkbox" checked={s[key as keyof typeof switches]} onChange={e=>s.set({[key]:e.target.checked})}/></label>)}
 </section>
}
