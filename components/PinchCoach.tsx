import React, { useEffect, useRef, useState } from 'react';
import { handStore } from './tracking';
import { PINCH_START } from './HandManager';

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
// Pinch distance relative to the palm (see HandManager): far apart -> touching
const FAR = 0.95;
const NEAR = PINCH_START;
const ALMOST = 0.5;

/**
 * Side view of a hand doing the pinch: the index finger and the thumb swing at their joints
 * until the fingertips meet (with a glow), hold, and open again. Shown closed while the player
 * is holding the pinch.
 */
const PinchAnimation: React.FC<{ stage: Stage }> = ({ stage }) => {
  const closed = stage === 'holding' || stage === 'success';
  const skin = 'url(#hx-skin)';
  const line = '#9a5f36';
  return (
    <svg viewBox="0 0 170 120" className="w-32 h-24 md:w-36 md:h-[6.5rem] shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="hx-skin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6cfaf" />
          <stop offset="1" stopColor="#e2a780" />
        </linearGradient>
        <radialGradient id="hx-glow">
          <stop offset="0" stopColor="#fff7c2" stopOpacity="1" />
          <stop offset="0.45" stopColor="#fbbf24" stopOpacity="0.85" />
          <stop offset="1" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
      </defs>
      <style>{`
        @keyframes hx-index { 0%, 12% { transform: rotate(-24deg); } 45%, 78% { transform: rotate(13deg); } 100% { transform: rotate(-24deg); } }
        @keyframes hx-thumb { 0%, 12% { transform: rotate(20deg); } 45%, 78% { transform: rotate(-10deg); } 100% { transform: rotate(20deg); } }
        @keyframes hx-glow { 0%, 40% { opacity: 0; transform: scale(0.4); } 50% { opacity: 1; transform: scale(1.15); } 78% { opacity: 0.9; transform: scale(1); } 88%, 100% { opacity: 0; transform: scale(0.4); } }
        .hx-index { transform-box: view-box; transform-origin: 92px 56px; animation: hx-index 2.4s ease-in-out infinite; }
        .hx-thumb { transform-box: view-box; transform-origin: 72px 84px; animation: hx-thumb 2.4s ease-in-out infinite; }
        .hx-glow { transform-box: view-box; transform-origin: 135px 69px; animation: hx-glow 2.4s ease-in-out infinite; }
        .hx-closed .hx-index { animation: none; transform: rotate(13deg); }
        .hx-closed .hx-thumb { animation: none; transform: rotate(-10deg); }
        .hx-closed .hx-glow { animation: none; opacity: 1; transform: scale(1); }
        @media (prefers-reduced-motion: reduce) {
          .hx-index { animation: none; transform: rotate(13deg); }
          .hx-thumb { animation: none; transform: rotate(-10deg); }
          .hx-glow { animation: none; opacity: 1; }
        }
      `}</style>
      <g className={closed ? 'hx-closed' : ''} strokeLinejoin="round" strokeLinecap="round">
        {/* wrist + back of the hand */}
        <path d="M4 70 C 22 64, 46 52, 74 49 C 84 48, 92 49, 98 52 L 102 64 C 104 80, 98 96, 82 102 C 60 108, 30 106, 4 104 Z" fill={skin} stroke={line} strokeWidth={1.6} />
        {/* middle, ring and little finger curled into the palm */}
        <path d="M96 60 C 110 60, 116 66, 114 74 C 112 80, 104 80, 98 78" fill={skin} stroke={line} strokeWidth={1.4} />
        <path d="M95 74 C 108 75, 112 82, 108 89 C 105 94, 98 93, 93 90" fill={skin} stroke={line} strokeWidth={1.4} />
        <path d="M90 87 C 101 89, 103 96, 98 101 C 94 104, 88 102, 84 99" fill={skin} stroke={line} strokeWidth={1.4} />
        {/* thumb */}
        <g className="hx-thumb">
          <path d="M60 76 C 66 72, 74 72, 80 74 L 124 78 C 132 79, 134 89, 126 91 L 82 94 C 72 95, 62 90, 60 84 Z" fill={skin} stroke={line} strokeWidth={1.6} />
          <path d="M116 80.5 C 121 80, 126 81, 127.5 84" fill="none" stroke="#f9e3d3" strokeWidth={3} />
          <path d="M104 79 C 104 84, 104 88, 103 92" fill="none" stroke={line} strokeWidth={0.9} opacity={0.6} />
        </g>
        {/* index finger */}
        <g className="hx-index">
          <path d="M86 50 L 128 47.5 C 137 47, 139 59, 130 60.5 L 90 64 C 84 64, 82 52, 86 50 Z" fill={skin} stroke={line} strokeWidth={1.6} />
          <path d="M121 49.5 C 126 49, 131 50, 133 53" fill="none" stroke="#f9e3d3" strokeWidth={3} />
          <path d="M108 48.8 C 109 53, 109 58, 108 62" fill="none" stroke={line} strokeWidth={0.9} opacity={0.6} />
        </g>
        {/* where the fingertips meet */}
        <circle className="hx-glow" cx={135} cy={69} r={11} fill="url(#hx-glow)" />
      </g>
    </svg>
  );
};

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
        next = hand.pinchDistance < ALMOST ? 'close' : 'open';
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
