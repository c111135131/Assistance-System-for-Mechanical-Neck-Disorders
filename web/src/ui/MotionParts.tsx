import { animate, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import {useContext} from 'react';
import {Appearance} from './FlowHead';

export const glide = [.22, 1, .36, 1] as const;

export function Count({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const {reduce:manual}=useContext(Appearance);
  const reduce = useReducedMotion() || manual;
  useEffect(() => {
    if (reduce) return;
    const controls = animate(0, value, { duration: .85, ease: glide, onUpdate: n => {
      if (ref.current) ref.current.textContent = String(Math.round(n));
    } });
    return () => controls.stop();
  }, [value, reduce]);
  return <span ref={ref} aria-label={String(value)}>{value}</span>;
}

export function Ring({ percent }: { percent: number }) {
  const {reduce:manual}=useContext(Appearance);
  const reduce = useReducedMotion() || manual;
  return <div className="nm-ring">
    <svg viewBox="0 0 110 110" aria-hidden="true">
      <defs><linearGradient id="tide" x2="1" y2="1"><stop stopColor="#307cef"/><stop offset="1" stopColor="#1ad1a3"/></linearGradient></defs>
      <circle cx="55" cy="55" r="48" stroke="var(--track)" />
      <motion.circle cx="55" cy="55" r="48" stroke="url(#tide)" strokeLinecap="round" transform="rotate(-90 55 55)"
        initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: percent / 100, opacity: percent ? 1 : 0 }}
        transition={{ duration: reduce ? 0 : 1, ease: glide }} />
    </svg>
    <strong><Count value={percent}/><small>%</small></strong>
  </div>;
}
