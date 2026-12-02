import React, { useEffect, useRef, useState } from 'react';
import { handStore } from './tracking';

// First-time coach for the pinch gesture (menorah, hand mode). It watches the live tracking
// data and walks the player through it: show your hand -> bring thumb and index finger
// together (with a "how close" meter) -> hold it -> done.

type Lang = 'he' | 'en';
type Stage = 'noHand' | 'open' | 'close' | 'holding' | 'success';

const TEXT: Record<Lang, Record<Stage | 'title' | 'skip' | 'closer', string>> = {
  he: {
    title: 'איך מחזיקים את השמש?',
    noHand: 'הרימו יד מול המצלמה – כף היד פונה אל המסך',
    open: 'עכשיו "צבטו": קרבו את קצה האגודל לקצה האצבע המורה',
    close: 'כמעט! עוד קצת – עד שהאצבעות נוגעות',
    holding: 'מחזיקים... השאירו את האצבעות צמודות',
    success: 'מצוין! השמש בידיים שלכם – קרבו את הלהבה לפתיל',
    closer: 'כמה קרוב',
    skip: 'דלגו',
  },
  en: {
    title: 'How to hold the Shamash',
    noHand: 'Raise your hand in front of the camera, palm facing the screen',
    open: 'Now "pinch": bring the tip of your thumb to the tip of your index finger',
    close: 'Almost! A little more - until the fingertips touch',
    holding: 'Holding... keep your fingertips together',
    success: 'Great! The Shamash is in your hand - bring the flame to a wick',
    closer: 'How close',
    skip: 'Skip',
  },
};

const HOLD_SECONDS = 0.6;
// Pinch distance (normalized image units): far apart -> touching (see HandManager)
const FAR = 0.16;
const NEAR = 0.05;

/** Thumb and index finger closing in a loop, with a spark when they meet. */
const PinchAnimation: React.FC<{ stage: Stage }> = ({ stage }) => (
  <svg viewBox="0 0 120 90" className="w-28 h-20 shrink-0" aria-hidden="true">
    <style>{`
      @keyframes hx-thumb { 0%, 15% { transform: translate(0, 0); } 55%, 80% { transform: translate(14px, -10px); } 100% { transform: translate(0, 0); } }
      @keyframes hx-index { 0%, 15% { transform: translate(0, 0); } 55%, 80% { transform: translate(-10px, 14px); } 100% { transform: translate(0, 0); } }
      @keyframes hx-spark { 0%, 50% { opacity: 0; transform: scale(0.3); } 60% { opacity: 1; transform: scale(1.2); } 80% { opacity: 1; transform: scale(1); } 90%, 100% { opacity: 0; transform: scale(0.3); } }
      .hx-thumb { animation: hx-thumb 2.2s ease-in-out infinite; transform-box: fill-box; }
      .hx-index { animation: hx-index 2.2s ease-in-out infinite; transform-box: fill-box; }
      .hx-spark { animation: hx-spark 2.2s ease-in-out infinite; transform-origin: 62px 40px; }
      @media (prefers-reduced-motion: reduce) { .hx-thumb, .hx-index, .hx-spark { animation: none; } }
    `}</style>
    {/* palm */}
    <path d="M20 86 C 14 66, 18 52, 30 48 L 52 46 C 60 46, 64 52, 62 60 L 58 86 Z" fill="#e9b394" stroke="#7c4a2d" strokeWidth={2} />
    {/* other fingers, relaxed */}
    <path d="M56 50 C 70 46, 86 44, 98 46 C 104 47, 104 55, 98 56 L 62 60" fill="#e9b394" stroke="#7c4a2d" strokeWidth={2} />
    <path d="M58 58 C 72 58, 86 60, 96 63 C 102 65, 100 72, 94 71 L 60 68" fill="#e9b394" stroke="#7c4a2d" strokeWidth={2} />
    {/* thumb (moves up-right) */}
    <g className={stage === 'holding' || stage === 'success' ? '' : 'hx-thumb'} style={stage === 'holding' || stage === 'success' ? { transform: 'translate(14px,-10px)' } : undefined}>
      <path d="M26 52 C 26 40, 34 34, 44 40 C 50 44, 50 50, 46 52" fill="#efbd9f" stroke="#7c4a2d" strokeWidth={2} />
      <circle cx={45} cy={46} r={3.2} fill="#fbbf24" />
    </g>
    {/* index finger (moves down-left) */}
    <g className={stage === 'holding' || stage === 'success' ? '' : 'hx-index'} style={stage === 'holding' || stage === 'success' ? { transform: 'translate(-10px,14px)' } : undefined}>
      <path d="M50 46 C 56 30, 64 20, 74 20 C 80 20, 82 26, 78 30 C 72 36, 64 40, 58 48" fill="#efbd9f" stroke="#7c4a2d" strokeWidth={2} />
      <circle cx={76} cy={25} r={3.2} fill="#fbbf24" />
    </g>
    {/* spark where they meet */}
    <g className={stage === 'holding' || stage === 'success' ? '' : 'hx-spark'} style={stage === 'holding' || stage === 'success' ? { opacity: 1 } : undefined}>
      <path d="M62 30 l2 7 7 1 -6 4 2 7 -5 -4 -6 4 2 -7 -6 -4 7 -1 z" fill="#fde047" stroke="#f59e0b" strokeWidth={1} />
    </g>
  </svg>
);

interface PinchCoachProps {
  lang: Lang;
  onDone: () => void;
}

export const PinchCoach: React.FC<PinchCoachProps> = ({ lang, onDone }) => {
  const t = TEXT[lang];
  const [stage, setStage] = useState<Stage>('noHand');
  const [closeness, setCloseness] = useState(0);
  const holdStart = useRef<number | null>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    let lastCloseness = -1;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (doneRef.current) return;
      const hand = handStore.current;
      let next: Stage;
      if (!hand.present) {
        next = 'noHand';
        holdStart.current = null;
      } else if (hand.isPinching) {
        const now = performance.now();
        holdStart.current ??= now;
        next = (now - holdStart.current) / 1000 >= HOLD_SECONDS ? 'success' : 'holding';
      } else {
        holdStart.current = null;
        next = hand.pinchDistance < 0.09 ? 'close' : 'open';
      }
      setStage((prev) => (prev === next ? prev : next));
      const c = !hand.present ? 0 : hand.isPinching ? 1 : Math.min(1, Math.max(0, (FAR - hand.pinchDistance) / (FAR - NEAR)));
      const rounded = Math.round(c * 20) / 20;
      if (rounded !== lastCloseness) {
        lastCloseness = rounded;
        setCloseness(rounded);
      }
      if (next === 'success') {
        doneRef.current = true;
        window.setTimeout(onDone, 2200);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  const success = stage === 'success';
  return (
    <div
      data-coach="pinch"
      data-stage={stage}
      className={`fixed z-[55] left-1/2 -translate-x-1/2 bottom-6 short:bottom-2 max-md:portrait:top-28 max-md:portrait:bottom-auto
        w-[min(92vw,30rem)] short:w-[min(48vw,26rem)] pointer-events-auto
        rounded-2xl border-2 ${success ? 'border-green-400 bg-green-950/90' : 'border-amber-400 bg-slate-900/95'} shadow-2xl p-3 md:p-4 text-start`}
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        <PinchAnimation stage={stage} />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-amber-300 text-sm md:text-base">{t.title}</p>
          <p className={`text-sm md:text-lg leading-snug ${success ? 'text-green-200 font-bold' : 'text-white'}`}>{t[stage]}</p>
          {stage !== 'noHand' && !success && (
            <div className="mt-2">
              <div className="flex justify-between text-[11px] text-gray-400"><span>{t.closer}</span></div>
              <div className="h-2.5 rounded-full bg-slate-700 overflow-hidden" dir="ltr">
                <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-green-400 transition-[width] duration-100" style={{ width: `${closeness * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
      {!success && (
        <button type="button" onClick={onDone} className="absolute top-1.5 end-2 text-xs text-gray-400 hover:text-white underline underline-offset-2">
          {t.skip}
        </button>
      )}
    </div>
  );
};
