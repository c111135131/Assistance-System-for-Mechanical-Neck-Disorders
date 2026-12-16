// 疼痛（NPRS）與 NDI 問卷。疼痛 0 分時可以略過 NDI（無痛者的快速流程）。
import { useEffect, useRef, useState } from 'react';
import { NDI_BAND_LABEL, scoreNdi, type NdiResult } from '../../screening/ndi';
import { NDI_ITEMS } from '../../screening/ndiItems';
import { useSettings } from '../../state/settings';
import { PainScale, ProgressBar } from '../components/common';
import { speak } from '../feedback';

export interface PainNdiResult {
  nprs: number;
  ndi: NdiResult | null;
}

const SCORE_TONES = ['green', 'green', 'yellow', 'yellow', 'red', 'red'] as const;
const NOT_APPLICABLE = '不適用：我平常沒有開車或騎車的習慣';

const optionLabel = (text: string) => text.slice(0, text.indexOf('：'));

function AnswerText({ text }: { text: string }) {
  const separator = text.indexOf('：');
  return (
    <span className="ndi-answer-text">
      <strong>{optionLabel(text)}</strong>
      <span>{text.slice(separator + 1)}</span>
    </span>
  );
}

export function PainNdiStep({ onDone }: { onDone: (r: PainNdiResult) => void }) {
  const [nprs, setNprs] = useState<number | null>(null);
  const [stage, setStage] = useState<'pain' | 'ndi'>('pain');
  const [answers, setAnswers] = useState<(number | null | undefined)[]>(Array(NDI_ITEMS.length).fill(undefined));
  const [index, setIndex] = useState(0);
  const question = useRef<HTMLHeadingElement>(null);
  const rangeChanged = useRef(false);
  const voice = useSettings((s) => s.voice);
  const setSettings = useSettings((s) => s.set);

  useEffect(() => {
    if (stage !== 'ndi') return;
    question.current?.focus();
    rangeChanged.current = false;
    return () => window.speechSynthesis?.cancel();
  }, [stage, index]);

  if (stage === 'pain') {
    return (
      <div className="card">
        <h2>目前頸部疼痛</h2>
        <PainScale value={nprs} onChange={setNprs} label="現在頸部的疼痛程度是幾分？" />
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn primary big" disabled={nprs === null} onClick={() => setStage('ndi')}>
            下一步：頸部失能問卷
          </button>
          {nprs === 0 && (
            <button className="btn big" onClick={() => onDone({ nprs: 0, ndi: null })}>
              沒有疼痛，略過問卷
            </button>
          )}
        </div>
      </div>
    );
  }

  const item = NDI_ITEMS[index];
  const answer = answers[index];
  const optionText = (value: number | null | undefined) => value === undefined ? undefined : value === null ? NOT_APPLICABLE : item.options[value];
  const selectedText = optionText(answer);
  const tone = item.control === 'slider' ? SCORE_TONES[answer ?? 0] : undefined;
  const choose = (v: number | null) => {
    setAnswers((previous) => previous.map((value, questionIndex) => questionIndex === index ? v : value));
    speak(v === null ? NOT_APPLICABLE : item.options[v], { rate: 1.05, useDefaultVoice: true });
  };
  const answeredCount = answers.filter((a) => a !== undefined).length;
  const result = scoreNdi(answers);
  const finished = answeredCount === NDI_ITEMS.length;

  return (
    <div className="card ndi-card">
      <div className="row ndi-header">
        <h2 style={{ margin: 0 }}>頸部失能指數（NDI）</h2>
        <button
          className="btn ndi-voice"
          type="button"
          aria-label="語音朗讀"
          aria-pressed={voice}
          onClick={() => {
            if (voice) window.speechSynthesis?.cancel();
            setSettings({ voice: !voice });
          }}
        >
          <span aria-hidden="true">{voice ? '🔊' : '🔇'}</span> 語音朗讀：{voice ? '開' : '關'}
        </button>
      </div>
      <div className="ndi-progress-label muted small">第 {index + 1} / {NDI_ITEMS.length} 題</div>
      <ProgressBar value={answeredCount / NDI_ITEMS.length} />
      <p className="muted small" style={{ marginTop: 8 }}>請選出最符合你「今天」情況的一項。</p>
      <h3 id="ndi-question" ref={question} tabIndex={-1}>{item.title}</h3>
      {index === 0 && (
        <svg className="ndi-neck-figure" viewBox="0 0 100 76" role="img" aria-label="頸部位置示意圖">
          <path d="M15 68c2-13 12-16 25-19l1-7c-4-5-5-12-3-20 2-9 10-15 20-14 10 0 16 7 16 16l6 9-6 3-1 9q-1 5-11 3l1 7c9 2 16 6 22 13" fill="none" stroke="var(--text-2)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="m41 46-1 6c-2 2-7 3-11 4" fill="none" stroke="var(--ndi-teal)" strokeWidth="6" strokeLinecap="round" />
        </svg>
      )}
      {item.control === 'slider' ? (
        <div key={index} className="ndi-scale">
          <div className="ndi-scale-anchors" aria-hidden="true">
            <span>{item.anchors?.[0]}</span>
            <span>{item.anchors?.[1]}</span>
          </div>
          <input
            className={`ndi-range ${answer === undefined ? 'unanswered' : ''}`}
            type="range"
            min={0}
            max={5}
            step={1}
            value={answer ?? 0}
            aria-labelledby="ndi-question"
            aria-valuetext={typeof answer === 'number' ? `${answer} 分，${item.options[answer]}` : '尚未作答'}
            data-tone={tone}
            onChange={(e) => {
              rangeChanged.current = true;
              choose(e.currentTarget.valueAsNumber);
            }}
            onClick={(e) => {
              // 點在尚未作答的 0 分位置時，原生滑桿不會觸發 change。
              if (answer === undefined && !rangeChanged.current) choose(e.currentTarget.valueAsNumber);
            }}
            onKeyDown={(e) => {
              if (answer === undefined && [' ', 'Enter', 'Home', 'ArrowLeft', 'ArrowDown'].includes(e.key)) {
                e.preventDefault();
                choose(0);
              }
            }}
          />
          <div className="ndi-nodes">
            {SCORE_TONES.map((scoreTone, score) => (
              <button
                key={score}
                type="button"
                data-tone={scoreTone}
                aria-label={`${score} 分`}
                aria-pressed={answer === score}
                onClick={() => choose(score)}
              >
                {score}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="ndi-options" role="radiogroup" aria-labelledby="ndi-question">
          {item.allowNotApplicable && (
            <label className="ndi-option ndi-not-applicable">
              <input
                type="radio"
                name={`ndi-${index}`}
                checked={answer === null}
                onChange={() => choose(null)}
                onClick={() => { if (answer === null) choose(null); }}
              />
              <span>不適用（平常無駕駛習慣）</span>
            </label>
          )}
          {item.options.map((text, score) => (
            <label key={score} className="ndi-option">
              <input
                type="radio"
                name={`ndi-${index}`}
                checked={answer === score}
                onChange={() => choose(score)}
                onClick={() => { if (answer === score) choose(score); }}
              />
              <span>{optionLabel(text)}</span>
            </label>
          ))}
        </div>
      )}
      <div
        className="ndi-selection"
        aria-live="polite"
        data-tone={tone}
      >
        {selectedText && <div className="ndi-answer-status">已選答案</div>}
        {selectedText ? <AnswerText text={selectedText} /> : item.control === 'slider' ? '拖曳滑桿或點選分數' : '點選一個選項查看說明'}
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          上一題
        </button>
        {index < NDI_ITEMS.length - 1 && (
          <button className="btn primary" disabled={answer === undefined} onClick={() => setIndex(index + 1)}>
            下一題
          </button>
        )}
        {finished && (
          <button className="btn primary big" disabled={!result.valid} onClick={() => onDone({ nprs: nprs ?? 0, ndi: result })}>
            完成問卷
          </button>
        )}
      </div>
      {finished && result.valid && result.band && (
        <p className="muted" style={{ marginTop: 12 }}>
          NDI {result.pct?.toFixed(0)}%（{NDI_BAND_LABEL[result.band]}）
        </p>
      )}
      {finished && !result.valid && <div className="alert warn">有兩題以上沒有作答，問卷無法計分，請補答。</div>}
    </div>
  );
}
