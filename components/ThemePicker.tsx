import React from 'react';
import { MENORAH_THEMES, MenorahTheme, THEME_LABELS } from './themes';
import { ThemeIcon } from './Icons';

interface ThemePickerProps {
  value: MenorahTheme;
  onChange: (theme: MenorahTheme) => void;
  lang: 'he' | 'en';
  /** Smaller buttons for the settings sidebar */
  compact?: boolean;
}

export const ThemePicker: React.FC<ThemePickerProps> = ({ value, onChange, lang, compact = false }) => (
  <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`} role="radiogroup">
    {MENORAH_THEMES.map((theme) => {
      const selected = theme === value;
      return (
        <button
          key={theme}
          type="button"
          role="radio"
          aria-checked={selected}
          data-theme={theme}
          onClick={() => onChange(theme)}
          className={`rounded-xl border-2 transition-all flex items-center gap-2 leading-tight
            ${compact ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-sm md:text-base flex-col md:flex-row justify-center'}
            ${selected
              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
              : 'bg-slate-800 border-slate-700 text-gray-400 hover:border-gray-500'}`}
        >
          <ThemeIcon theme={theme} className={compact ? 'w-5 h-5 shrink-0' : 'w-7 h-7 md:w-8 md:h-8 shrink-0'} />
          <span className="font-bold">{THEME_LABELS[lang][theme]}</span>
        </button>
      );
    })}
  </div>
);
