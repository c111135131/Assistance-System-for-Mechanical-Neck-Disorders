// 紅旗問卷：每題都要回答；任一題「是」就結束篩檢並建議就醫。
import { useState } from 'react';
import { RED_FLAG_QUESTIONS, allAnswered, evaluateRedFlags, type RedFlagAnswers, type RedFlagQuestion, type RedFlagResult } from '../../screening/redFlags';

export function YesNoList({
  questions,
  answers,
  onChange,
}: {
  questions: RedFlagQuestion[];
  answers: RedFlagAnswers;
  onChange: (a: RedFlagAnswers) => void;
}) {
  return (
    <div className="stack">
      {questions.map((q, i) => (
        <div key={q.id} className="card" style={{ marginBottom: 0, padding: 16 }}>
          <div style={{ marginBottom: 8 }}>
            {i + 1}. {q.text}
          </div>
          <div className="choice-row" role="radiogroup" aria-label={q.text}>
            {[
              { v: false, label: '否' },
              { v: true, label: '是' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={answers[q.id] === o.v}
                className={`choice ${answers[q.id] === o.v ? 'selected' : ''}`}
                onClick={() => onChange({ ...answers, [q.id]: o.v })}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function RedFlagsStep({ onDone }: { onDone: (r: RedFlagResult) => void }) {
  const [answers, setAnswers] = useState<RedFlagAnswers>({});
  const ready = allAnswered(answers);
  return (
    <div>
      <h2>安全檢查</h2>
      <p className="muted">開始量測前，先確認你沒有需要先看醫生的狀況。請依最近的情形回答。</p>
      <YesNoList questions={RED_FLAG_QUESTIONS} answers={answers} onChange={setAnswers} />
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn primary big" disabled={!ready} onClick={() => onDone(evaluateRedFlags(answers))}>
          下一步
        </button>
        {!ready && <span className="muted small">每一題都要選「是」或「否」</span>}
      </div>
    </div>
  );
}

export function RedFlagStop({ result }: { result: RedFlagResult }) {
  return (
    <div className="card">
      <h2>建議先就醫</h2>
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
