import {useEffect} from 'react';
import {speak,stopVoice,useVoice} from '../../voice/manager';
export function CountCue({value,fraction}:{value:number;fraction:number}){
 useEffect(()=>{
  const word=['','一','二','三'][value]??String(value);
  const timer=setTimeout(()=>speak(word,{kind:'countdown'}),0);
  return ()=>{clearTimeout(timer);if(useVoice.getState().text===word)stopVoice()};
 },[value]);
 return <span className="count-cue"><svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="46" strokeOpacity=".15"/><circle cx="50" cy="50" r="46" pathLength="100" strokeDasharray="100" strokeDashoffset={100*(1-fraction)}/></svg><strong key={value}>{value}</strong></span>
}
