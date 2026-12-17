import {useEffect,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {BADGES,taipeiDate,currentStreak} from '../../training/gamification';
import {dailyMissions,missionProgress} from '../../training/missions';
import {GAME_IDS} from '../../games/types';
import {GAME_INFO} from '../../games/gameInfo';
import {gamesToEmphasis} from '../records';
import {getRepo,useAppState} from '../../data';
import type {CoachNote} from '../../data/types';
import {Disclaimer} from '../components/common';
import {CoachCard} from '../components/CoachCard';
import {useUserData,type UserData} from '../useUserData';
import {Ring} from '../MotionParts';

export function Help(){
 return <section className="guide"><h1>操作說明</h1>
 {[
 ['裝置連線','選擇頭帶、鏡頭或模擬來源。頭帶後殼箭頭朝上，依畫面完成裝戴校正。鍵盤方向鍵控制旋轉與抬低頭，Q、E 控制側彎。','/device'],
 ['頸部篩檢','完整篩檢先做安全問卷，快速檢查只做側拍。需要中止時使用畫面上的停止鍵。','/screening'],
 ['復健訓練','選擇遊戲後查看示範，完成安全確認及疼痛評估。結束後填寫疼痛程度以完成紀錄。','/train'],
 ['資料與隱私','正式紀錄保存在本機伺服器，選擇名字即可存取，沒有密碼保護。可從設定管理個人資料及 AI 偏好。展示資料只存在分頁記憶體。','/settings']
 ].map(([title,text,url],i)=><article key={url}><small>0{i+1}</small><div><h2><Link to={url}>{title} ↗</Link></h2><p>{text}</p></div></article>)}
 <Disclaimer/></section>
}

export function Extra(){
 const {pathname}=useLocation();
 const {data,error,reload}=useUserData(60);
 if(error)return <div role="alert">{error}<button className="btn" onClick={reload}>重試</button></div>;
 if(!data)return <div role="status" className="pending">載入中…</div>;
 if(pathname==='/coach')return <Coach data={data}/>;
 if(pathname==='/plan')return <Week data={data}/>;
 const owned=data.profile.progress.badges;
 return <section><h1>成就與徽章</h1><p>已取得 {owned.length} / {BADGES.length}　 ·　Lv {data.profile.progress.level}</p>
 <div className="medals">{BADGES.map((badge,i)=>{
  const unlocked=owned.includes(badge.id);
  return <article key={badge.id} data-earned={unlocked}>
   <svg viewBox="-50 -50 100 100" aria-hidden>{Array.from({length:18},(_,j)=><ellipse key={j} rx={35+i} ry={12+i} transform={'rotate('+j*(10+i)+')'} stroke="currentColor" strokeWidth=".85" fill="none"/>)}</svg>
   <small>{unlocked?'已取得':'未解鎖'}</small><h2>{badge.name}</h2>{badge.description}</article>
 })}</div></section>
}
function Week({data}:{data:UserData}){
 const {uid,profile,sessions}=data;
 const today=taipeiDate(new Date());
 const [day,choose]=useState(today);
 const [week,setWeek]=useState(0);
 const monday=new Date(today+'T12:00:00+08:00');
 const date=(index:number,w=week)=>taipeiDate(new Date(+monday+(index-(monday.getUTCDay()+6)%7+w*7)*86400000));
 const records=sessions.filter(s=>taipeiDate(new Date(s.createdAt))===day);
 const tasks=dailyMissions(uid,today,gamesToEmphasis(profile.latestScreening?.emphasis),GAME_IDS);
 const done=tasks.map(m=>missionProgress(m,records.map(s=>({...s,metrics:{}}))).done);
 const move=(w:number)=>{setWeek(w);choose(w?date(0,w):today)};
 const [time,setTime]=useState('');
 const [notice,notify]=useState('');
 useEffect(()=>{
  if(!time)return;
  const id=setInterval(()=>{
   const now=new Date();
   if(now.toTimeString().slice(0,5)===time)notify('已到你設定的練習時間。');
  },1000);
  return ()=>clearInterval(id)
 },[time]);
 return <section><h1>訓練計畫</h1>
 <div className="row"><button className="btn" onClick={()=>move(week-1)}>← 上週</button><button className="btn" onClick={()=>move(0)}>今天</button><button className="btn" disabled={!week} onClick={()=>move(week+1)}>下週 →</button>連續 {currentStreak(profile.progress,today)} 天</div>
 <div className="week" key={week}>{Array.from('一二三四五六日',(s,i)=><button key={s} disabled={date(i)>today} aria-pressed={day===date(i)} onClick={()=>choose(date(i))}>{s}<strong>{date(i).slice(-2)}</strong>{sessions.some(r=>taipeiDate(new Date(r.createdAt))===date(i))?'•':'·'}</button>)}</div>
 <div className="day" key={day}><h2>{day}　{day===today?'今日任務':'練習紀錄'}</h2>
 {day===today&&<><Ring percent={Math.round(done.filter(Boolean).length*100/tasks.length)}/>{tasks.map((m,i)=><p key={m.id}>{done[i]?'✓ 已完成':'○ 未完成'}　{m.title}</p>)}<Link className="btn primary" to="/train">前往訓練 ↗</Link></>}
 {records.map(r=><p key={r.id}>{GAME_INFO[r.game].name}　{r.durationSec} 秒　{r.stoppedEarly?'提前結束':'已完成'}</p>)}
 {!records.length&&<p>已載入的紀錄中沒有當日訓練。</p>}<small>依最近 60 筆訓練顯示，過往日期不推算任務。</small></div>
 <label>本頁提醒　<input type="time" value={time} onChange={e=>{setTime(e.target.value);notify('')}}/></label> <small>僅本頁開啟時提示，離開即取消。</small><p role="status">{notice}</p></section>
}
function Coach({data}:{data:UserData}){
 const {ai}=useAppState();
 const [notes,setNotes]=useState<CoachNote[]>([]);
 const [version,refresh]=useState(0);
 const [failure,fail]=useState(false);
 useEffect(()=>{getRepo().listCoachNotes(data.uid,10).then(setNotes).catch(()=>fail(true))},[data.uid,version]);
 return <section><h1>AI 復健教練</h1><p>{ai.enabled?'伺服器已設定 AI，實際模式依回覆標籤為準':'離線模式 · 僅產生規則摘要'}</p>
 <CoachCard uid={data.uid} onSaved={()=>refresh(v=>v+1)}/>
 <div className="row"><Link className="btn" to="/plan">今天還有什麼任務？</Link><Link className="btn" to="/progress">查看近期趨勢</Link></div>
 <h2>近期摘要</h2>{failure?'無法讀取摘要':!notes.length?'尚無摘要':notes.map(n=><details key={n.id}><summary>{new Date(n.createdAt).toLocaleString('zh-TW')}　{n.label}</summary>{n.summary}</details>)}</section>
}
