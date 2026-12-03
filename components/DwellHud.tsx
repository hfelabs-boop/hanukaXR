import React, { useEffect, useRef } from 'react';
import { useDwellProgress } from './dwellStore';

// Lighting / Shamash feedback: a radial progress ring at the TOP CENTRE of the screen - in the
// player's line of sight, above the candles, never covering them. It fills smoothly while the
// flame is held on a wick (or the Shamash over its holder) and shows the seconds left.

const SIZE = 84; // px (CSS scales it down on small screens)
const STROKE = 8;
const R = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

const LABELS = {
  he: { candle: 'מדליקים נר…', shamash: 'מניחים את השמש…' },
  en: { candle: 'Lighting…', shamash: 'Placing the Shamash…' },
};

export const DwellHud: React.FC<{ lang: 'he' | 'en' }> = ({ lang }) => {
  const dwell = useDwellProgress();
  const ringRef = useRef<SVGCircleElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  // Animate straight from the start time: no React re-render per frame
  useEffect(() => {
    if (!dwell) return;
    let raf = 0;
    const tick = () => {
      const elapsed = (Date.now() - dwell.start) / 1000;
      const progress = Math.min(1, Math.max(0, elapsed / dwell.duration));
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(CIRC * (1 - progress));
      if (textRef.current) {
        const left = Math.max(0, dwell.duration - elapsed);
        textRef.current.textContent = dwell.duration > 3 ? String(Math.ceil(left)) : left.toFixed(1);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [dwell]);

  if (!dwell) return null;
  const shamash = dwell.kind === 'shamash';

  return (
    <div
      data-dwell-hud={dwell.kind}
      className="fixed z-[45] top-3 left-1/2 -translate-x-1/2 pointer-events-none flex flex-col items-center gap-1 scale-90 md:scale-100 short:scale-75 origin-top"
      role="status"
      aria-live="polite"
    >
      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90 drop-shadow-[0_0_10px_rgba(251,191,36,0.55)]">
          <defs>
            <linearGradient id="dwell-ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={shamash ? '#fde68a' : '#fcd34d'} />
              <stop offset="1" stopColor={shamash ? '#f59e0b' : '#f97316'} />
            </linearGradient>
          </defs>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R + STROKE / 2} fill="rgba(12,16,52,0.82)" />
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth={STROKE} />
          <circle
            ref={ringRef}
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={R}
            fill="none"
            stroke="url(#dwell-ring)"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          {/* small flame */}
          <svg viewBox="0 0 24 24" className="w-4 h-4 mb-0.5" aria-hidden="true">
            <path d="M12 2c3 4 5 6.5 5 10a5 5 0 0 1-10 0c0-2.2 1-4 2.4-5.6.2 1.8 1 2.9 2.1 3.4C11 7.2 11.3 4.6 12 2z" fill="#fbbf24" />
          </svg>
          <span data-dwell-text ref={textRef} dir="ltr" className="text-amber-300 font-bold text-2xl font-mono tabular-nums">
            {dwell.duration > 3 ? dwell.duration : dwell.duration.toFixed(1)}
          </span>
        </div>
      </div>
      <span className="px-2.5 py-0.5 rounded-full bg-slate-900/85 border border-amber-500/50 text-amber-200 text-xs md:text-sm font-bold whitespace-nowrap">
        {LABELS[lang][dwell.kind]}
      </span>
    </div>
  );
};
