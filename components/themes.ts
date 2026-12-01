import { SHAMASH_ID } from './layout';

export const MENORAH_THEMES = ['realistic', 'classic', 'tech', 'drones', 'cyber', 'hmd', 'turret', 'kids'] as const;
export type MenorahTheme = (typeof MENORAH_THEMES)[number];
export const DEFAULT_THEME: MenorahTheme = 'realistic';

export const isMenorahTheme = (v: unknown): v is MenorahTheme =>
  typeof v === 'string' && (MENORAH_THEMES as readonly string[]).includes(v);

export const THEME_ICONS: Record<MenorahTheme, string> = {
  realistic: '✨',
  classic: '🕎',
  tech: '💻',
  drones: '🚁',
  cyber: '🛡️',
  hmd: '🥽',
  turret: '💥',
  kids: '🧸',
};

export interface CandleStyle {
  /** Detailed wax candle with a shader flame (used by the realistic menorah). */
  realistic: boolean;
  wax: string;
  litWax: string;
  wick: string;
  flame: string;
  flameEmissive: string;
  flameCore: string;
  light: string;
}

const WARM_FLAME = { flame: '#ff5500', flameEmissive: '#ff9900', flameCore: '#ffff00', light: '#ff6600' };

export const KIDS_COLORS = ['#ef5350', '#ffa726', '#ffee58', '#66bb6a', '#26c6da', '#42a5f5', '#7e57c2', '#ec407a'];

/** Candle look for a given style. `slotId` 8 is the Shamash (also the candle held by the player). */
export const candleStyleFor = (theme: MenorahTheme, slotId: number): CandleStyle => {
  switch (theme) {
    case 'realistic':
      return { realistic: true, wax: '#f2e6cf', litWax: '#f2e6cf', wick: '#1a1208', ...WARM_FLAME, light: '#ffb060' };
    case 'tech':
      return {
        realistic: false, wax: '#dff6ff', litWax: '#b3ecff', wick: '#0b2530',
        flame: '#29b6f6', flameEmissive: '#00b0ff', flameCore: '#e1f5fe', light: '#40c4ff',
      };
    case 'cyber':
      return {
        realistic: false, wax: '#3a3f5c', litWax: '#1f6b52', wick: '#05060c',
        flame: '#00ff88', flameEmissive: '#00ff66', flameCore: '#eafff5', light: '#00ff88',
      };
    case 'hmd':
      return {
        realistic: false, wax: '#d7dfd0', litWax: '#e8ffd8', wick: '#10140e',
        flame: '#7cff4d', flameEmissive: '#39ff14', flameCore: '#f4ffe8', light: '#5dff3a',
      };
    case 'turret':
      // The "candles" are gun barrels
      return { realistic: false, wax: '#737d57', litWax: '#7d875f', wick: '#111', ...WARM_FLAME };
    case 'kids': {
      const color = slotId === SHAMASH_ID ? '#ffffff' : KIDS_COLORS[slotId % KIDS_COLORS.length];
      return { realistic: false, wax: color, litWax: color, wick: '#111', ...WARM_FLAME };
    }
    case 'drones':
      return { realistic: false, wax: '#f5f5f5', litWax: '#fff3c4', wick: '#111', ...WARM_FLAME };
    case 'classic':
    default:
      return { realistic: false, wax: '#fdf5e6', litWax: '#ffeb3b', wick: '#111', ...WARM_FLAME };
  }
};

export const THEME_LABELS: Record<'he' | 'en', Record<MenorahTheme, string>> = {
  he: {
    realistic: 'ריאליסטית',
    classic: 'רגילה',
    tech: 'טכנולוגית',
    drones: 'רחפנים',
    cyber: 'סייבר',
    hmd: 'מערכות ראש ו-HMD',
    turret: 'צריח תותחים',
    kids: 'לילדים',
  },
  en: {
    realistic: 'Realistic',
    classic: 'Classic',
    tech: 'Tech',
    drones: 'Drones',
    cyber: 'Cyber',
    hmd: 'Head Systems & HMD',
    turret: 'Cannon Turret',
    kids: 'Kids',
  },
};
