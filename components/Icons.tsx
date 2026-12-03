import React from 'react';
import { MenorahTheme } from './themes';

// Hand-drawn line icons in one consistent style (24x24 grid, 1.7 stroke, round caps), coloured
// by the surrounding text colour. Accent parts use a filled shape for a bit of depth.

type IconProps = { className?: string };

const Svg: React.FC<IconProps & { children: React.ReactNode }> = ({ className = 'w-6 h-6', children }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);

const dot = (cx: number, cy: number, r = 0.9) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;

/** Small flame */
const flame = (x: number, y: number, s = 1) => (
  <path
    key={`f${x}-${y}`}
    d={`M${x} ${y}c${0.9 * s} ${1.2 * s} ${1.2 * s} ${1.9 * s} ${1.2 * s} ${2.6 * s}a${1.2 * s} ${1.2 * s} 0 0 1 ${-2.4 * s} 0c0 ${-0.7 * s} ${0.3 * s} ${-1.4 * s} ${1.2 * s} ${-2.6 * s}z`}
    fill="currentColor"
    stroke="none"
  />
);

export const MenorahIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M8 21h8M12 21V8" />
    <path d="M3.5 8v2.5a8.5 8.5 0 0 0 17 0V8" />
    <path d="M6.5 8v2.5a5.5 5.5 0 0 0 11 0V8" />
    <path d="M9.5 8v2.5a2.5 2.5 0 0 0 5 0V8" />
    {[3.5, 6.5, 9.5, 14.5, 17.5, 20.5].map((x) => flame(x, 3.6, 0.75))}
    {flame(12, 2.2, 0.95)}
  </Svg>
);

export const DonutIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M2.8 13.5c0-4 4.1-7 9.2-7s9.2 3 9.2 7-4.1 6.3-9.2 6.3-9.2-2.3-9.2-6.3z" />
    <path d="M3.4 15.2c3.2 1.6 14 1.6 17.2 0" opacity={0.6} />
    <ellipse cx={12} cy={6.6} rx={2.6} ry={1.7} fill="currentColor" stroke="none" />
    {[[7.5, 10.2], [10, 11.3], [14.2, 11], [16.6, 9.9], [12, 9.6]].map(([x, y]) => dot(x, y, 0.55))}
  </Svg>
);

const RealisticIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M9.6 11h4.8v8.5H9.6z" />
    <path d="M7 21h10M12 11V9.4" />
    {flame(12, 3, 1.6)}
    <path d="M5 4.5v3M3.5 6h3M19 8.5v3M17.5 10h3" />
  </Svg>
);

const TechIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x={6.5} y={6.5} width={11} height={11} rx={1.8} />
    <rect x={9.7} y={9.7} width={4.6} height={4.6} rx={0.8} fill="currentColor" stroke="none" />
    <path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" />
  </Svg>
);

const DroneIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x={9.5} y={10} width={5} height={4} rx={1.2} fill="currentColor" stroke="none" />
    <path d="M9.8 10.6 6 7.5M14.2 10.6 18 7.5M9.8 13.4 6 16.5M14.2 13.4 18 16.5" />
    <ellipse cx={5.5} cy={6.8} rx={3} ry={1.1} />
    <ellipse cx={18.5} cy={6.8} rx={3} ry={1.1} />
    <ellipse cx={5.5} cy={17.2} rx={3} ry={1.1} />
    <ellipse cx={18.5} cy={17.2} rx={3} ry={1.1} />
  </Svg>
);

const CyberIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M12 2.8l7.5 2.8v5.6c0 4.9-3.1 8.2-7.5 10-4.4-1.8-7.5-5.1-7.5-10V5.600z" />
    <rect x={9} y={11} width={6} height={4.6} rx={1} fill="currentColor" stroke="none" />
    <path d="M10 11V9.600a2 2 0 0 1 4 0V11" />
  </Svg>
);

const HmdIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M4 15.500a8 8 0 0 1 16 0V18a1.5 1.5 0 0 1-1.5 1.500h-13A1.5 1.5 0 0 1 4 18z" />
    <path d="M6.5 13h11a1 1 0 0 1 1 1v1.200a2.3 2.3 0 0 1-2.3 2.300h-1.400l-1.6-1.600h-2.400L9.2 17.500H7.800a2.3 2.3 0 0 1-2.3-2.300V14a1 1 0 0 1 1-1z" fill="currentColor" stroke="none" />
    <path d="M12 7.500V4.5" />
  </Svg>
);

const TurretIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M2.5 20.500h19M4.5 20.500v-2.200a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v2.2" />
    <path d="M7 16.300h10l-1.2-3.300H8.200z" fill="currentColor" stroke="none" />
    <path d="M8.8 13V8M12 13V5.500M15.2 13V8" strokeWidth={2.2} />
    <path d="M12 2.200v1.300M9.9 2.900l.9 1M14.1 2.900l-.9 1" />
  </Svg>
);

const KidsIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M7.5 7h9v6.500L12 20.5 7.5 13.500z" />
    <path d="M12 7V3.2" />
    <path d="M10 10.200h4M12 10.200v3" />
    <path d="M4 5.500v2M3 6.500h2M20 14.500v2M19 15.500h2" />
  </Svg>
);

const THEME_ICON_COMPONENTS: Record<MenorahTheme, React.FC<IconProps>> = {
  realistic: RealisticIcon,
  classic: MenorahIcon,
  tech: TechIcon,
  drones: DroneIcon,
  cyber: CyberIcon,
  hmd: HmdIcon,
  turret: TurretIcon,
  kids: KidsIcon,
};

export const ThemeIcon: React.FC<IconProps & { theme: MenorahTheme }> = ({ theme, ...p }) => {
  const Icon = THEME_ICON_COMPONENTS[theme];
  return <Icon {...p} />;
};

export const QuestionIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={9} />
    <path d="M9.4 9.300a2.7 2.7 0 1 1 3.9 2.400c-.8.4-1.3 1-1.3 1.900v.4" />
    {dot(12, 17, 1)}
  </Svg>
);

export const PaletteIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M12 3a9 9 0 1 0 0 18c1.3 0 2-.9 2-1.9 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.800H17a4 4 0 0 0 4-4c0-4.3-4-7.7-9-7.700z" />
    {dot(7.5, 11.5, 1.1)}
    {dot(10.5, 7.5, 1.1)}
    {dot(15, 7.8, 1.1)}
  </Svg>
);

export const MenuIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <rect x={3.5} y={3.5} width={7} height={7} rx={1.6} />
    <rect x={13.5} y={3.5} width={7} height={7} rx={1.6} />
    <rect x={3.5} y={13.5} width={7} height={7} rx={1.6} />
    <rect x={13.5} y={13.5} width={7} height={7} rx={1.6} fill="currentColor" stroke="none" />
  </Svg>
);

export const ResetIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" />
    <path d="M4 4.500v4.200h4.2" />
  </Svg>
);

export const HandIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M7 11.500V14m0-2.500v-6a1.5 1.5 0 1 1 3 0m-3 6a1.5 1.5 0 0 0-3 0v2a7.5 7.5 0 0 0 15 0v-5a1.5 1.5 0 0 0-3 0m-6-3V11m0-5.500v-1a1.5 1.5 0 0 1 3 0v1m0 0V11m0-5.500a1.5 1.5 0 0 1 3 0v3m0 0V11" />
  </Svg>
);

export const FaceIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <circle cx={12} cy={12} r={9} />
    <path d="M8.5 14.500a4.5 4.5 0 0 0 7 0" />
    {dot(9, 10, 1)}
    {dot(15, 10, 1)}
  </Svg>
);

/** Settings gear (outline based on the Lucide "settings" icon, ISC licence). */
export const SettingsIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx={12} cy={12} r={3} />
  </Svg>
);

export const MusicOnIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </Svg>
);

export const MusicOffIcon: React.FC<IconProps> = (p) => (
  <Svg {...p}>
    <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
    <path d="m16 9 5 6M21 9l-5 6" />
  </Svg>
);
