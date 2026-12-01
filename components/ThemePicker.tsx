import React from 'react';
import { MENORAH_THEMES, MenorahTheme, THEME_ICONS, THEME_LABELS } from './themes';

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
          <span className={compact ? 'text-base' : 'text-xl md:text-2xl'} aria-hidden="true">{THEME_ICONS[theme]}</span>
          <span className="font-bold">{THEME_LABELS[lang][theme]}</span>
        </button>
      );
    })}
  </div>
);
