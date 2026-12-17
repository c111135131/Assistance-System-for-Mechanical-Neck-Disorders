import {useContext,useEffect,useRef} from 'react';
import {GAME_IDS,type GameId} from '../../games/types';
import {GAME_INFO} from '../../games/gameInfo';
import {Appearance} from '../FlowHead';
import './silk.css';

export function SilkCover({game,intro=false}:{game:GameId;intro?:boolean}){
 const {light,reduce}=useContext(Appearance);
 const ref=useRef<HTMLCanvasElement>(null);
 const info=GAME_INFO[game];
 useEffect(()=>{
  const canvas=ref.current!;
  let disposed=false,clean:(()=>void)|undefined;
  import('./silk').then(({mountCover})=>{
   if(!disposed)clean=mountCover(canvas,game,light,reduce);
  });
  return ()=>{disposed=true;clean?.()};
 },[game,light,reduce]);
 return <div className={'silk-art'+(intro?' game-intro-art':'')} tabIndex={intro?0:undefined} role="img" aria-label={info.name+" 動態封面"}>
  <span className="silk-number">0{GAME_IDS.indexOf(game)+1}</span>
  <i>{info.coverWord}</i>
  <canvas ref={ref}/>
  {intro&&<strong>{info.name}</strong>}
 </div>
}
