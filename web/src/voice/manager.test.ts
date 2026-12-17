import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {catalog,copy} from './catalog';
import manifest from './manifest.json';
import {useSettings} from '../state/settings';
import {pauseVoice,rank,resumeVoice,speak,stopVoice,useVoice} from './manager';

class Clip {
 static all:Clip[]=[];
 onplaying?:()=>void;
 onended?:()=>void;
 duration=2;
 pause=vi.fn();
 playbackRate=1;
 volume=1;
 constructor(){Clip.all.push(this)}
 play(){this.onplaying?.();return Promise.resolve()}
}
beforeEach(()=>{vi.stubGlobal('Audio',Clip);Clip.all=[];useSettings.setState({voice:true,readQuestions:true,countdown:true})});
afterEach(()=>{stopVoice();vi.unstubAllGlobals()});
describe('Voice dispatch',()=>{
 it('keeps all fixed prompts synchronized with generated metadata',()=>{
  expect(Object.fromEntries(manifest.map(x=>[x.id,x.text]))).toEqual(catalog);
 });
 it('prefers installed Taiwan women to generic voices',()=>{
  const score=(name:string)=>rank({name,lang:'zh-TW',localService:true} as SpeechSynthesisVoice);
  expect(score('Microsoft Yating')).toBeGreaterThan(score('Microsoft Zhiwei'));
  expect(score('Microsoft Hanhan')).toBeGreaterThan(score('Generic'));
 });
 it('deduplicates, pauses, resumes and stops on mute',()=>{
  speak(copy.preview);speak(copy.preview);
  expect(Clip.all).toHaveLength(1);pauseVoice();expect(useVoice.getState().phase).toBe('paused');
  resumeVoice();expect(useVoice.getState().phase).toBe('playing');
  useSettings.setState({voice:false});expect(useVoice.getState().phase).toBe('idle');
 });
 it('ignores a stale callback after safety preemption',()=>{
  speak(copy.preview,{kind:'question'});const old=Clip.all[0].onended;
  speak(copy.stop,{kind:'safety'});old?.();speak('三',{kind:'countdown'});
  expect(Clip.all).toHaveLength(2);expect(useVoice.getState().text).toBe(copy.stop);
  expect(Clip.all[0].pause).toHaveBeenCalledOnce();
 });
 it('keeps manual reading available with auto reading off',()=>{
  useSettings.setState({readQuestions:false});
  speak(copy.preview,{kind:'question'});expect(Clip.all).toHaveLength(0);
  speak(copy.preview,{kind:'question',manual:true});expect(Clip.all).toHaveLength(1);
 });
 it('does not block the UI without speech support',()=>{
  speak('未收錄的提示');expect(useVoice.getState().phase).toBe('idle');expect(useVoice.getState().error).toBeTruthy();
 });
});