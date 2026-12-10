'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import './arrival-ritual.css';

export interface ArrivalRitualProps {
  /** Real loading progress supplied by the host, clamped to the 0..1 range. */
  progress: number;
  /** True when the host has finished loading and the experience can be entered. */
  ready: boolean;
  /** A locale such as zh-CN or en-US. */
  locale: string;
  /** Called synchronously from the first activation, suitable for audio unlock. */
  onEnter: () => void;
  /** Parent-controlled visibility; set false for returning visitors. */
  visible?: boolean;
}

const TICK_ANGLES = Array.from({ length: 16 }, (_, index) => index * 22.5);

const clamp = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
};

export default function ArrivalRitual({
  progress,
  ready,
  locale,
  onEnter,
  visible = true,
}: ArrivalRitualProps) {
  const normalized = clamp(progress);
  const isChinese = locale.toLowerCase().startsWith('zh');
  const [entered, setEntered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
  }, []);

  const copy = useMemo(() => (isChinese
    ? {
        loading: '校准中',
        ready: '已校准',
        prompt: '触碰，开启图册',
        hint: '按回车或空格',
        aria: '触碰校准盘，开启图册',
      }
    : {
        loading: 'ALIGNING',
        ready: 'ALIGNED',
        prompt: 'TOUCH TO OPEN THE ATLAS',
        hint: 'PRESS ENTER OR SPACE',
        aria: 'Touch the calibration plate to open the atlas',
      }), [isChinese]);

  const handleEnter = () => {
    if (!ready || entered) return;
    setEntered(true);
    // Keep this call in the trusted click/key event, so the host can unlock audio.
    onEnter();
    setLeaving(true);
    dismissTimer.current = setTimeout(() => setDismissed(true), 700);
  };

  if (!visible || dismissed) return null;

  const style = { '--arrival-progress': normalized } as CSSProperties;

  return (
    <section
      className={`arrival-ritual${ready ? ' is-ready' : ''}${leaving ? ' is-leaving' : ''}`}
      style={style}
      aria-busy={!ready}
      aria-live="polite"
    >
      <button type="button" className="arrival-ritual__trigger" onClick={handleEnter} disabled={!ready || leaving} aria-label={copy.aria}>
      <div className="arrival-ritual__instrument" aria-hidden="true">
        <svg className="arrival-ritual__dial" viewBox="0 0 240 240" focusable="false">
          <circle className="arrival-ritual__orbit arrival-ritual__orbit--outer" cx="120" cy="120" r="105" />
          <circle className="arrival-ritual__orbit arrival-ritual__orbit--inner" cx="120" cy="120" r="87" />
          <circle className="arrival-ritual__charge" cx="120" cy="120" r="96" />
          <g className="arrival-ritual__ticks">
            {TICK_ANGLES.map((angle, index) => (
              <line
                key={angle}
                x1="120"
                y1={index % 4 === 0 ? '11' : '16'}
                x2="120"
                y2="21"
                transform={`rotate(${angle} 120 120)`}
              />
            ))}
          </g>
          <path className="arrival-ritual__crosshair" d="M120 30v180M30 120h180" />
          <circle className="arrival-ritual__center" cx="120" cy="120" r="3" />
        </svg>
      </div>

      <span className="arrival-ritual__eyebrow">{ready ? copy.ready : copy.loading}</span>
      <span className="arrival-ritual__prompt">{copy.prompt}</span>
      <span className="arrival-ritual__hint">{copy.hint}</span>
      </button>
    </section>
  );
}
