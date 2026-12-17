import {VoiceControls} from '../../voice/Controls';
import {copy} from '../../voice/catalog';
import {ProgressBar} from '../components/common';
// 紅旗問卷：每題都要回答；任一題「是」就結束篩檢並建議就醫。
import { useState,useRef } from 'react';
import { RED_FLAG_QUESTIONS, allAnswered, evaluateRedFlags, type RedFlagAnswers, type RedFlagQuestion, type RedFlagResult } from '../../screening/redFlags';

export function YesNoList({questions,answers,onChange,onDone}:{
 questions:RedFlagQuestion[];answers:RedFlagAnswers;onChange:(a:RedFlagAnswers)=>void;onDone:()=>void
}){
 const [index,go]=useState(0);
 const [back,setBack]=useState(false);
 const title=useRef<HTMLHeadingElement>(null);
 const q=questions[index],last=index===questions.length-1;
 function select(i:number){
  setBack(i<index);go(i);
  requestAnimationFrame(()=>title.current?.focus({preventScroll:true}));
 }
 return <div className="stack question">
  <div className="row"><span aria-live="polite">第 {index+1} / {questions.length} 題</span>
   <VoiceControls text={q.text} kind="question" auto/>
  </div>
  <ProgressBar value={(index+1)/questions.length}/>
  <div key={q.id} className={back?'turn back':'turn'}>
   <h3 tabIndex={-1} ref={title}>{q.text}</h3>
   <div className="choice-row" role="radiogroup" aria-label={q.text}>
   {[false,true].map(v=><button key={String(v)} type="button" role="radio" aria-label={v?"是":"否"} aria-checked={answers[q.id]===v}
    className={'choice '+(answers[q.id]===v?'selected':'')}
    onKeyDown={e=>{if(e.key.startsWith('Arrow')){e.preventDefault();(e.currentTarget.parentElement?.children[v?0:1] as HTMLElement).focus();onChange({...answers,[q.id]:!v})}}}
    onClick={()=>onChange({...answers,[q.id]:v})}>{v?'是':'否'}</button>)}
   </div>
  </div>
  <div className="row"><button className="btn" disabled={!index} onClick={()=>select(index-1)}>上一題</button>
  <button className="btn primary" disabled={last?!allAnswered(answers,questions):answers[q.id]===undefined} onClick={()=>last?onDone():select(index+1)}>{last?'下一步':'下一題'}</button></div>
 </div>
}

export function RedFlagsStep({ onDone }: { onDone: (r: RedFlagResult) => void }) {
  const [answers, setAnswers] = useState<RedFlagAnswers>({});

  return (
    <div className="card">
      <h2>安全檢查</h2>
      <p className="muted">開始量測前，先確認你沒有需要先看醫生的狀況。請依最近的情形回答。</p>
      <YesNoList questions={RED_FLAG_QUESTIONS} answers={answers} onChange={setAnswers} onDone={()=>onDone(evaluateRedFlags(answers))} />
    </div>
  );
}

export function RedFlagStop({ result }: { result: RedFlagResult }) {
  return (
    <div className="card">
      <h2>建議先就醫</h2><VoiceControls text={copy.stop} kind="safety" auto/>
      <div className="alert danger">你有以下狀況，這類症狀需要醫師先評估，系統已暫停所有運動訓練：</div>
      <ul>
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p>請先到復健科、骨科或神經科就診。醫師確認可以運動後，再重新做一次篩檢；安全檢查都回答「否」就會恢復訓練。</p>
      <p className="muted small">若出現走路不穩、手腳無力快速惡化、大小便失禁、劇烈頭痛或說話困難，請立即就醫或撥打 119。</p>
    </div>
  );
}
