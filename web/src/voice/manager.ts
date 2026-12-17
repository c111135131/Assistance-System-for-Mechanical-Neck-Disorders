import {create} from 'zustand';
import {useSettings} from '../state/settings';
import manifest from './manifest.json';

export const priority={completion:1,guide:2,question:3,countdown:4,action:5,device:6,safety:7};
export type Kind=keyof typeof priority;
type Phase='idle'|'loading'|'playing'|'paused';
interface State {phase:Phase; voices:SpeechSynthesisVoice[]; source:string; error:string; text:string}
export const useVoice=create<State>(()=>({phase:'idle',voices:[],source:'',error:'',text:''}));
const update=useVoice.setState;
const files=new Map<string,string>(manifest.map(x=>[x.text,'/audio/zh-TW/'+x.file]));
const synth=typeof window==='undefined'?undefined:window.speechSynthesis;
export function rank(v:SpeechSynthesisVoice){
 return (/TW/i.test(v.lang)?10:0)+(/HsiaoChen|HsiaoYu|Hanhan|Yating|Mei-Jia|曉臻|曉雨|涵涵|雅婷/i.test(v.name)?20:0)+(v.localService?2:0);
}
function refresh(){
 const voices=(synth?.getVoices()??[]).filter(v=>/^(zh|cmn)([-_]Hant)?[-_]TW$|^zh-Hant$/i.test(v.lang)).sort((a,b)=>rank(b)-rank(a));
 update({voices});
}
refresh();
synth?.addEventListener?.('voiceschanged',refresh);
export const localSpeaker='Microsoft Hanhan Desktop';
let serial=0, kind:Kind='guide', last=0;
let player:HTMLAudioElement|undefined;
let timer:ReturnType<typeof setTimeout>|undefined;
let resumePart:(()=>void)|undefined;
let lastRequest:{text:string;kind:Kind}|undefined;
const cache=new Map<string,HTMLAudioElement>();
export function preload(text:string){
 const path=files.get(text);
 if(!path||cache.has(path)||!useSettings.getState().voice||useSettings.getState().speaker)return;
 if(cache.size>=4) cache.delete([...cache.keys()][0]);
 const a=new Audio(path);a.preload='auto';cache.set(path,a);
}
export function stopVoice(){
 serial++; clearTimeout(timer);resumePart=undefined;
 if(player){player.onended=player.onerror=player.onplaying=null;player.pause();player=undefined}
 try{synth?.cancel()}catch{/* text remains available */}
 lastRequest=undefined;
 update({phase:'idle',text:'',error:'',source:''});
}
export function pauseVoice(){
 if(useVoice.getState().phase!=='playing')return;
 clearTimeout(timer);
 if(player)player.pause();else synth?.pause();
 update({phase:'paused'});
}
export function resumeVoice(){
 if(useVoice.getState().phase!=='paused')return;
 const token=serial;
 update({phase:'playing'});
 if(resumePart){const resume=resumePart;resumePart=undefined;resume();return}
 if(player)void player.play().catch(()=>{if(serial===token)fail()});else synth?.resume();
 timer=setTimeout(()=>{if(serial===token)fail()},Math.max(60000,useVoice.getState().text.length*800));
}
function fail(){
 stopVoice();update({error:'語音無法播放，請按重播或在設定切換聲音。仍可依畫面操作。'});
}
export function speak(text:string,opts:{kind?:Kind; manual?:boolean; useDefaultVoice?:boolean;duckMusic?:boolean;rate?:number}={}){
 const s=useSettings.getState(),state=useVoice.getState();
 const k=opts.kind??'action';
 if(!text||!s.voice||(typeof document!=="undefined"&&document.hidden)||(!opts.manual&&((k==='question'&&!s.readQuestions)||(k==='action'&&!s.actions)||(k==='completion'&&!s.completion)||(k==='countdown'&&!s.countdown))))return;
 if(state.phase!=='idle'&&priority[k]<priority[kind]&&!(k==='countdown'&&state.text==='準備'))return;
 if(state.text===text&&Date.now()-last<400)return;
 if(state.phase==='paused'&&priority[k]<=3&&!opts.manual)return;
 stopVoice();kind=k;last=Date.now();lastRequest={text,kind:k};
 const token=serial;
 const rate=k==='countdown'?1:k==='action'||k==='device'||k==='safety'?Math.max(.9,Math.min(1,s.rate)):s.rate;
 const volume=s.volume/100;
 const path=files.get(text);
 update({text,phase:'loading'});
 const finish=()=>{if(token===serial){clearTimeout(timer);player=undefined;update({phase:'idle',text:''})}};
 const expired=()=>{if(serial===token)fail()};
 function browser(){
  if(token!==serial)return;
  clearTimeout(timer);
  const voices=useVoice.getState().voices;
  // Only fixed public scripts may use a network voice.
  const allowed=voices.filter(v=>v.localService||(path&&s.speaker===v.voiceURI));
  const voice=allowed.find(v=>v.voiceURI===s.speaker)??allowed[0];
  if(!voice||!synth||typeof SpeechSynthesisUtterance==='undefined'){fail();return}
  update({source:voice.name});
  const parts=priority[k]>=4?[text]:text.split(/(?<=[。！？])|\n/).filter(Boolean);
  const next=()=>{
   if(token!==serial)return;
   const part=parts.shift();
   if(!part){finish();return}
   const u=new SpeechSynthesisUtterance(part);
   u.voice=voice;u.lang=voice.lang;u.volume=volume;u.rate=rate;u.pitch=1;
   u.onstart=()=>{if(token===serial)update({phase:'playing'})};
   u.onerror=expired;
   u.onend=()=>{
    if(token!==serial)return;
    clearTimeout(timer);
    if(!parts.length){finish();return}
    resumePart=next;timer=setTimeout(()=>{resumePart=undefined;next()},450);
   };
   timer=setTimeout(expired,4500+part.length*600/rate);
   try{synth.resume();synth.speak(u)}catch{expired()}
  };
  next();
 }
 if(!path||s.speaker&&state.voices.some(v=>v.voiceURI===s.speaker)){browser();return}
 const a=cache.get(path)??new Audio(path);cache.delete(path);
 player=a;a.volume=volume;a.playbackRate=rate;
 update({source:'本機音檔 · '+localSpeaker});
 const fallback=()=>{
  if(token!==serial||player!==a)return;
  a.onplaying=a.onerror=a.onended=null;a.pause();player=undefined;browser();
 };
 a.onplaying=()=>{if(token!==serial)return;clearTimeout(timer);timer=setTimeout(expired,4000+a.duration*1000/rate);update({phase:'playing'})};
 a.onended=finish;a.onerror=fallback;
 timer=setTimeout(fallback,k==='countdown'?280:1800);
 void a.play().catch(fallback);
}
export function replay(){
 if(lastRequest)speak(lastRequest.text,{kind:lastRequest.kind,manual:true});
}
useSettings.subscribe((s,p)=>{
 if(!s.voice||s.speaker!==p.speaker||s.rate!==p.rate||s.volume!==p.volume||
 (kind==='question'&&!s.readQuestions)||(kind==='action'&&!s.actions)||(kind==='countdown'&&!s.countdown)||(kind==='completion'&&!s.completion))stopVoice();
});
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice()});
