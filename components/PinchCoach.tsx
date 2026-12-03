import React, { useEffect, useRef, useState } from 'react';
import { handStore } from './tracking';
import { PINCH_START } from './HandManager';
import { PinchDemo3D } from './PinchDemo3D';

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
      className={`fixed z-[55] left-1/2 -translate-x-1/2 bottom-6 short:bottom-2 phoneportrait:top-36 phoneportrait:bottom-auto
        w-[min(92vw,30rem)] short:w-[min(48vw,26rem)] pointer-events-auto
        rounded-2xl border-2 ${success ? 'border-green-400 bg-green-950/90' : 'border-amber-400 bg-slate-900/95'} shadow-2xl p-3 md:p-4 text-start`}
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        {/* The game's 3D hand showing the pinch on the Shamash (closed while the player holds it) */}
        <PinchDemo3D
          closed={stage === 'holding' || stage === 'success'}
          className="w-28 h-36 md:w-32 md:h-40 shrink-0 rounded-xl bg-gradient-to-b from-slate-800 to-slate-950 overflow-hidden"
        />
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
