import React, { useState } from 'react';

/**
 * Full-screen hint asking phone users to turn the device sideways. Visibility is decided by
 * a CSS media query (portrait + narrow + touch screen, see .rotate-prompt in index.css), so
 * it disappears by itself as soon as the phone is rotated. Tablets and desktops never see it.
 */
export const RotatePrompt: React.FC<{ lang: 'he' | 'en' }> = ({ lang }) => {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const he = lang === 'he';

  return (
    <div
      className="rotate-prompt fixed inset-0 z-[90] flex-col items-center justify-center gap-6 p-8 text-center bg-[#050510]/95 backdrop-blur-md pointer-events-auto"
      dir={he ? 'rtl' : 'ltr'}
      role="dialog"
      aria-live="polite"
    >
      <svg className="rotate-phone-icon w-24 h-24 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.4} aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="2" />
        <path strokeLinecap="round" d="M11 18.5h2" />
      </svg>
      <div>
        <p className="text-2xl font-bold text-amber-400 mb-2">
          {he ? 'סובבו את הטלפון הצידה' : 'Turn your phone sideways'}
        </p>
        <p className="text-base text-gray-300">
          {he
            ? 'החנוכייה רחבה – במצב שוכב (לרוחב) רואים את כולה ונוח יותר לשחק.'
            : 'The menorah is wide - in landscape you can see all of it and it is easier to play.'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="text-sm text-gray-400 underline underline-offset-4 hover:text-white"
      >
        {he ? 'להמשיך בכל זאת במצב עומד' : 'Continue in portrait anyway'}
      </button>
    </div>
  );
};
