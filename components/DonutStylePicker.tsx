import React from 'react';
import {
  COATINGS,
  Coating,
  DONUT_LABELS,
  DONUT_STYLES,
  DRIZZLES,
  DRIZZLE_COLOR,
  DonutRecipe,
  DonutStyle,
  Drizzle,
  FILLINGS,
  FILLING_LOOK,
  Filling,
  GLAZE_COLOR,
  MAX_TOPPINGS,
  TOPPINGS,
  TOPPING_SWATCH,
  Topping,
  recipeFor,
} from './donutStyles';

const coatingColor = (c: Coating) => (c === 'sugar' ? '#fbfaf6' : GLAZE_COLOR[c]);

/** A small sufganiyah seen from above, drawn from its recipe. */
export const DonutSwatch: React.FC<{ recipe: DonutRecipe; className?: string }> = ({ recipe, className }) => {
  const glazed = recipe.coating !== 'sugar';
  const drizzle = glazed && recipe.drizzle !== 'none' ? DRIZZLE_COLOR[recipe.drizzle] : null;
  // decorations: a fixed ring of dots, coloured in turn by each kind
  const dots: { x: number; y: number; color: string }[] = [];
  recipe.toppings.forEach((kind, k) => {
    const colors = TOPPING_SWATCH[kind];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + k * 0.35;
      const rr = 5.2 + ((i * 7 + k * 3) % 4);
      dots.push({ x: 16 + Math.cos(a) * rr, y: 16 + Math.sin(a) * rr, color: colors[i % colors.length] });
    }
  });
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx={16} cy={16} r={14} fill="#c97c31" />
      <circle cx={16} cy={16} r={14} fill="none" stroke="#f1d9a4" strokeWidth={2.2} />
      <circle cx={16} cy={16} r={11.4} fill={coatingColor(recipe.coating)} opacity={glazed ? 1 : 0.92} />
      {drizzle && [9, 13, 19, 23].map((y) => <path key={y} d={`M5.5 ${y} Q 16 ${y - 3.2} 26.5 ${y}`} fill="none" stroke={drizzle} strokeWidth={1.1} strokeLinecap="round" />)}
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={1.05} fill={d.color} stroke="rgba(0,0,0,0.25)" strokeWidth={0.25} />
      ))}
      <circle cx={16} cy={16} r={3.4} fill={FILLING_LOOK[recipe.filling].color} stroke="rgba(0,0,0,0.25)" strokeWidth={0.4} />
      <circle cx={14.9} cy={14.9} r={0.9} fill="#fff" opacity={0.55} />
    </svg>
  );
};

interface Props {
  style: DonutStyle;
  custom: DonutRecipe;
  onChange: (style: DonutStyle, custom: DonutRecipe) => void;
  lang: 'he' | 'en';
  /** Smaller buttons for the settings sidebar and the in-game popover */
  compact?: boolean;
  /** 'styles': only the list of styles; 'builder': only the builder; default: both */
  part?: 'all' | 'styles' | 'builder';
  /** Where the builder opens as a screen of its own (first screen); called when "build your own" is chosen or edited */
  onEdit?: () => void;
}

const chip = (selected: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-bold transition ${
    selected ? 'bg-amber-500/20 border-amber-500 text-amber-200' : 'bg-slate-800 border-slate-700 text-gray-300 hover:border-gray-500'
  }`;
const Dot: React.FC<{ colors: string[] }> = ({ colors }) => (
  <span
    className="w-3.5 h-3.5 rounded-full border border-black/30 shrink-0"
    style={{ background: colors.length > 1 ? `conic-gradient(${colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(', ')})` : colors[0] }}
  />
);

/** Ready-made sufganiyah styles, and the builder for "build your own". */
export const DonutStylePicker: React.FC<Props> = ({ style, custom, onChange, lang, compact = false, part = 'all', onEdit }) => {
  const t = DONUT_LABELS[lang];
  const set = (patch: Partial<DonutRecipe>) => onChange('custom', { ...custom, ...patch });
  const toggleTopping = (kind: Topping) => {
    const has = custom.toppings.includes(kind);
    const next = has ? custom.toppings.filter((k) => k !== kind) : [...custom.toppings, kind].slice(-MAX_TOPPINGS);
    set({ toppings: next });
  };
  const row = (label: string, hint: string | null, children: React.ReactNode) => (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-gray-400 font-bold text-start">
        {label}
        {hint && <span className="font-normal"> ({hint})</span>}
      </span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      {part !== 'builder' && <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`} role="radiogroup" aria-label={t.title}>
        {DONUT_STYLES.map((s) => {
          const selected = s === style;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={selected}
              data-donut-style={s}
              onClick={() => { onChange(s, custom); if (s === 'custom' && onEdit) onEdit(); }}
              className={`rounded-xl border-2 transition-all flex items-center gap-2 leading-tight text-start
                ${compact ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-sm md:text-base'}
                ${selected ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-slate-800 border-slate-700 text-gray-400 hover:border-gray-500'}`}
            >
              <DonutSwatch recipe={recipeFor(s, custom)} className={compact ? 'w-6 h-6 shrink-0' : 'w-8 h-8 shrink-0'} />
              <span className="font-bold">{t.styles[s]}</span>
            </button>
          );
        })}
      </div>}

      {part === 'styles' && style === 'custom' && onEdit && (
        <button type="button" data-donut-edit onClick={onEdit} className="self-center rounded-full border border-amber-500/60 bg-amber-500/10 px-4 py-1.5 text-sm font-bold text-amber-300 hover:bg-amber-500/20">
          ✎ {t.edit}
        </button>
      )}

      {part !== 'styles' && style === 'custom' && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-black/30 border border-white/10 p-2.5" data-donut-builder>
          {row(t.coating, null, COATINGS.map((c: Coating) => (
            <button key={c} type="button" data-coating={c} aria-pressed={custom.coating === c} onClick={() => set({ coating: c })} className={chip(custom.coating === c)}>
              <Dot colors={[coatingColor(c)]} /> {t.coatings[c]}
            </button>
          )))}
          {row(t.filling, null, FILLINGS.map((f: Filling) => (
            <button key={f} type="button" data-filling={f} aria-pressed={custom.filling === f} onClick={() => set({ filling: f })} className={chip(custom.filling === f)}>
              <Dot colors={[FILLING_LOOK[f].color]} /> {t.fillings[f]}
            </button>
          )))}
          {row(t.toppings, t.toppingsHint, TOPPINGS.map((k: Topping) => (
            <button key={k} type="button" data-topping={k} aria-pressed={custom.toppings.includes(k)} onClick={() => toggleTopping(k)} className={chip(custom.toppings.includes(k))}>
              <Dot colors={TOPPING_SWATCH[k]} /> {t.toppingNames[k]}
            </button>
          )))}
          {/* a drizzle needs a glaze to sit on */}
          {custom.coating !== 'sugar' &&
            row(t.drizzle, null, DRIZZLES.map((d: Drizzle) => (
              <button key={d} type="button" data-drizzle={d} aria-pressed={custom.drizzle === d} onClick={() => set({ drizzle: d })} className={chip(custom.drizzle === d)}>
                {d !== 'none' && <Dot colors={[DRIZZLE_COLOR[d]]} />} {t.drizzles[d]}
              </button>
            )))}
        </div>
      )}
    </div>
  );
};
