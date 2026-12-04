import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, GameStep } from '../types';
import { DonutIcon, FaceIcon, HandIcon, MenorahIcon, MenuIcon, MusicOffIcon, MusicOnIcon, PaletteIcon, QuestionIcon, ResetIcon, SettingsIcon } from './Icons';
import { MenorahTheme } from './themes';
import { ThemePicker } from './ThemePicker';
import { DonutStylePicker } from './DonutStylePicker';
import { DONUT_LABELS, DonutRecipe, DonutStyle } from './donutStyles';
import { HowItWorks, howItWorksLabel } from './HowItWorks';
import { PinchCoach } from './PinchCoach';
import { useDonutCoachStep } from './dwellStore';
import { DwellHud } from './DwellHud';

interface UIOverlayProps {
  step: GameStep;
  onStart: () => void;
  onReset?: () => void;
  onToggleDebug?: () => void;
  isDebug?: boolean;
  targetCandleCount?: number;
  onUpdateCandleCount?: (delta: number) => void;
  gameStartTime?: number | null;
  isWon?: boolean;
  lightingDuration?: number;
  shamashDuration?: number;
  onUpdateLightingDuration?: (delta: number) => void;
  onUpdateShamashDuration?: (delta: number) => void;
  showTimer?: boolean;
  dwellStatus?: string | null;
  isHandDetected?: boolean;
  lang: 'he' | 'en';
  setLang: (lang: 'he' | 'en') => void;
  trackingMode: 'hand' | 'face';
  setTrackingMode: (mode: 'hand' | 'face') => void;
  faceSensitivityY?: number;
  setFaceSensitivityY?: (v: number) => void;
  menorahTheme: MenorahTheme;
  setMenorahTheme: (theme: MenorahTheme) => void;
  /** null = the player has not chosen what to do yet */
  activity: Activity | null;
  setActivity: (activity: Activity | null) => void;
  onMenu: () => void;
  showHand: boolean;
  /** Win music on/off */
  musicOn: boolean;
  setMusicOn: (v: boolean) => void;
  /** Tonight's real Hanukkah candle (1-8), or null outside Hanukkah */
  tonightCandle?: number | null;
  setShowHand: (v: boolean) => void;
  bites?: number;
  donutStyle: DonutStyle;
  customRecipe: DonutRecipe;
  onChangeDonut: (style: DonutStyle, custom: DonutRecipe) => void;
  /** The player confirmed the new look: start a fresh sufganiyah if one was bitten */
  onConfirmDonut: () => void;
  
  // Calibration
  showHitAreas?: boolean;
  setShowHitAreas?: (v: boolean) => void;
  hitAreaOpacity?: number;
  setHitAreaOpacity?: (v: number) => void;
  hitAreaRadius?: number;
  setHitAreaRadius?: (v: number) => void;
  shamashHitY?: number;
  setShamashHitY?: (v: number) => void;
  candleHitHeight?: number;
  setCandleHitHeight?: (v: number) => void;
  dwellHeight?: number;
  setDwellHeight?: (v: number) => void;
}

interface TranslationStrings {
  title: string;
  welcome: string;
  welcomeSubHand: string;
  welcomeSubFace: string;
  stepsHand: string[];
  stepsFace: string[];
  startButton: string;
  holdSteady: string;
  winMessage: string;
  candleCount: string;
  lightingTime: string;
  shamashTime: string;
  resetBtn: string;
  debugOn: string;
  debugOff: string;
  instructionsTitle: string;
  instructionsBodyHand: [string, (n: number) => string, (n: number) => string, (n: number) => string];
  instructionsBodyFace: [string, (n: number) => string, (n: number) => string, (n: number) => string];
  hideHint: string;
  cameraLabel: string;
  credits: string;
  sec: string;
  s: string;
  showCam: string;
  calibration: string;
  hitAreas: string;
  opacity: string;
  hitRadius: string;
  shamashY: string;
  candleHitY: string;
  dwellY: string;
  settings: string;
  handLost: string;
  trackingMode: string;
  modeHand: string;
  modeFace: string;
  faceSensY: string;
  chooseMode: string;
  chooseMenorah: string;
  menorahStyle: string;
  whichCandle: string;
  showHandLabel: string;
  musicLabel: string;
  musicHint: string;
  muteMusic: string;
  unmuteMusic: string;
  playAgain: string;
  tonight: string;
  coachAimTitle: string;
  coachAimBody: string;
  coachBiteTitle: string;
  coachBiteBody: string;
  showHandHint: string;
  ordinals: string[];
  chooseActivity: string;
  actDonut: string;
  actDonutSub: string;
  actMenorah: string;
  actMenorahSub: string;
  donutTitle: string;
  donutIntro: string;
  donutSteps: string[];
  donutWin: string;
  donutLost: string;
  bitesLabel: string;
  menu: string;
  backToMenu: string;
}

const TRANSLATIONS: Record<'he' | 'en', TranslationStrings> = {
  he: {
    title: "חנוכה XR",
    welcome: "ברוכים הבאים לחווית הדלקת נרות אינטראקטיבית.",
    welcomeSubHand: "המשחק משתמש במצלמה כדי לזהות את תנועות הידיים שלכם.",
    welcomeSubFace: "המשחק משתמש במצלמה כדי לזהות את תנועות הפנים והראש שלכם.",
    stepsHand: [
      "1. עשו תנועת \"צביטה\" (Pinch) כדי להחזיק נר.",
      "2. הצמידו את הלהבה לפתיל הנר כדי להדליק.",
      "3. השמש נמצא אצלכם ביד – לסיום, הניחו אותו במקומו במרכז החנוכייה."
    ],
    stepsFace: [
      "1. הזיזו את הראש כדי לשלוט בסמן (הנר אחוז תמיד).",
      "2. עמדו מעל פתיל הנר והמתינו כדי להדליק.",
      "3. השמש נמצא אצלכם – לסיום, עמדו מעל מקומו במרכז החנוכייה כדי להניח אותו."
    ],
    startButton: "תנו גישה למצלמה כדי להתחיל",
    holdSteady: "להחזיק יציב",
    winMessage: "חג חנוכה שמח!",
    candleCount: "מספר נרות",
    lightingTime: "זמן הדלקה",
    shamashTime: "זמן שמש",
    resetBtn: "איתחול (R)",
    debugOn: "DEBUG: ON",
    debugOff: "DEBUG: OFF",
    instructionsTitle: "הוראות:",
    instructionsBodyHand: [
      "\"צביטה\" להחזקת השמש",
      (l: number) => `הצמד להבה לפתיל (${l} שניות)`,
      (c: number) => `הדלק ${c} נרות`,
      (s: number) => `החזק שמש במרכז (${s} שניות)`
    ],
    instructionsBodyFace: [
      "הזזת ראש לשליטה",
      (l: number) => `השהייה על פתיל (${l} שניות)`,
      (c: number) => `הדלק ${c} נרות`,
      (s: number) => `השהייה במרכז (${s} שניות)`
    ],
    hideHint: "",
    cameraLabel: "מצלמה",
    credits: "נוצר על ידי דימה לייקין, 2025 - מי היה מאמין מה אפשר לעשות עם AI",
    sec: "שניות",
    s: "s",
    showCam: "הצג מצלמה",
    calibration: "כיול",
    hitAreas: "אזורי פגיעה",
    opacity: "שקיפות",
    hitRadius: "רדיוס פגיעה",
    shamashY: "גובה שמש",
    candleHitY: "גובה פגיעה נרות",
    dwellY: "גובה טיימר",
    settings: "הגדרות",
    handLost: "אנחנו לא מזהים אותך - יש לשפר עמדה",
    trackingMode: "שיטת שליטה",
    modeHand: "ידיים",
    modeFace: "פנים",
    faceSensY: "רגישות גובה (פנים)",
    chooseMode: "בחר שיטת שליטה:",
    chooseMenorah: "בחרו חנוכייה:",
    menorahStyle: "סגנון חנוכייה",
    whichCandle: "איזה נר של חנוכה מדליקים?",
    showHandLabel: "הצגת יד תלת־ממדית",
    musicLabel: "מוזיקה בניצחון",
    musicHint: "מתנגנת כשמסיימים משחק",
    muteMusic: "השתקת מוזיקה",
    unmuteMusic: "הפעלת מוזיקה",
    playAgain: "שחקו שוב",
    tonight: "הערב",
    coachAimTitle: "הטבעת הוורודה היא הפה שלכם",
    coachAimBody: "הזיזו את הראש כדי להביא אותה על הסופגנייה – היא תהפוך לירוקה",
    coachBiteTitle: "מעולה! עכשיו נגסו",
    coachBiteBody: "פתחו את הפה וסגרו. פה פתוח יותר = ביס גדול יותר",
    showHandHint: "יד שמחקה את היד שלכם (במצב ידיים)",
    ordinals: ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שביעי", "שמיני"],
    chooseActivity: "מה רוצים לעשות?",
    actDonut: "לאכול סופגנייה",
    actDonutSub: "נוגסים עם הפה – בלי קלוריות",
    actMenorah: "להדליק חנוכייה",
    actMenorahSub: "מדליקים נרות עם היד או עם הראש",
    donutTitle: "סופגנייה XR",
    donutIntro: "המשחק משתמש במצלמה כדי לזהות את הפה שלכם.",
    donutSteps: [
      "1. הסופגנייה מחכה לכם – לא צריך להחזיק אותה.",
      "2. הזיזו את הראש כדי לכוון את הטבעת לאזור בסופגנייה.",
      "3. פתחו את הפה וסגרו כדי לנגוס שם – פה פתוח יותר = ביס גדול יותר. אפשר לסובב אותה עם העכבר או האצבע.",
    ],
    donutWin: "מדהים! חסכתם 2000 קלוריות",
    donutLost: "אנחנו לא מזהים את הפנים – הביטו למצלמה, התקרבו מעט וודאו שיש מספיק אור",
    bitesLabel: "נאכל",
    menu: "תפריט",
    backToMenu: "חזרה לתפריט",
  },
  en: {
    title: "Hanukkah XR - Virtual Hand-Tracking Menorah (VHTM)",
    welcome: "Welcome to an interactive lighting experience.",
    welcomeSubHand: "This game uses the camera to track your HAND movements.",
    welcomeSubFace: "This game uses the camera to track your FACE/HEAD movements.",
    stepsHand: [
      "1. Use a \"Pinch\" gesture to hold the candle.",
      "2. Touch the flame to the wick to light it.",
      "3. You are holding the Shamash - finally, place it in its holder at the center."
    ],
    stepsFace: [
      "1. Move your head to control the cursor (always held).",
      "2. Hover over the wick to light it.",
      "3. You are holding the Shamash - finally, hover over its holder at the center to place it."
    ],
    startButton: "Enable Camera Access to Start",
    holdSteady: "Hold Steady",
    winMessage: "Happy Hanukkah!",
    candleCount: "Candle Count",
    lightingTime: "Light Time",
    shamashTime: "Shamash Time",
    resetBtn: "Reset (R)",
    debugOn: "DEBUG: ON",
    debugOff: "DEBUG: OFF",
    instructionsTitle: "Instructions:",
    instructionsBodyHand: [
      "\"Pinch\" to hold the Shamash",
      (l: number) => `Touch flame to wick (${l}s)`,
      (c: number) => `Light ${c} candles`,
      (s: number) => `Hold Shamash in center (${s}s)`
    ],
    instructionsBodyFace: [
      "Move head to control",
      (l: number) => `Hover flame on wick (${l}s)`,
      (c: number) => `Light ${c} candles`,
      (s: number) => `Hover Shamash in center (${s}s)`
    ],
    hideHint: "",
    cameraLabel: "Camera",
    credits: "Created by Dima Leikin, 2025 - Who knew AI could do this?",
    sec: "Seconds",
    s: "s",
    showCam: "Show Camera",
    calibration: "Calibration",
    hitAreas: "Hit Areas",
    opacity: "Opacity",
    hitRadius: "Hit Radius",
    shamashY: "Shamash Y",
    candleHitY: "Candle Hit Height",
    dwellY: "Dwell Y",
    settings: "Settings",
    handLost: "We cannot detect you - please adjust your position",
    trackingMode: "Control Mode",
    modeHand: "Hands",
    modeFace: "Face",
    faceSensY: "Vertical Sensitivity (Face)",
    chooseMode: "Choose Control Mode:",
    chooseMenorah: "Choose a menorah:",
    menorahStyle: "Menorah Style",
    whichCandle: "Which Hanukkah candle are you lighting?",
    showHandLabel: "Show 3D hand",
    musicLabel: "Victory music",
    musicHint: "Plays when you finish a game",
    muteMusic: "Mute music",
    unmuteMusic: "Play music",
    playAgain: "Play again",
    tonight: "Tonight",
    coachAimTitle: "The pink ring is your mouth",
    coachAimBody: "Move your head to bring it onto the sufganiyah - it turns green",
    coachBiteTitle: "Great! Now take a bite",
    coachBiteBody: "Open your mouth and close it. Wider open = bigger bite",
    showHandHint: "A hand that mirrors yours (hand mode)",
    ordinals: ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"],
    chooseActivity: "What would you like to do?",
    actDonut: "Eat a sufganiyah",
    actDonutSub: "Bite with your mouth - zero calories",
    actMenorah: "Light the menorah",
    actMenorahSub: "Light candles with your hand or head",
    donutTitle: "Sufganiyah XR",
    donutIntro: "This game uses the camera to track your mouth.",
    donutSteps: [
      "1. The sufganiyah is waiting for you - no need to hold it.",
      "2. Move your head to aim the ring at a part of the sufganiyah.",
      "3. Open and close your mouth to bite there - wider open = bigger bite. Turn it with the mouse or a finger.",
    ],
    donutWin: "Amazing! You saved 2000 calories",
    donutLost: "We cannot see your face - look at the camera, come a little closer and make sure there is enough light",
    bitesLabel: "Eaten",
    menu: "Menu",
    backToMenu: "Back to menu",
  }
};

const TimerDisplay: React.FC<{ startTime: number | null, isWon: boolean }> = ({ startTime, isWon }) => {
    // Use a ref for direct DOM manipulation to avoid Re-renders on every frame (performance optimization)
    const spanRef = useRef<HTMLSpanElement>(null);
    const reqRef = useRef<number>(0);
    
    useEffect(() => {
        if (!startTime) {
            if (spanRef.current) spanRef.current.innerText = "00:00";
            return;
        }

        const update = () => {
            if (!startTime) return;
            const now = Date.now();
            const diff = now - startTime;
            const seconds = Math.floor(diff / 1000);
            const ms = Math.floor((diff % 1000) / 10);
            
            // Direct DOM update
            if (spanRef.current) {
                spanRef.current.innerText = `${seconds.toString().padStart(2, '0')}:${ms.toString().padStart(2, '0')}`;
            }

            if (!isWon) {
                reqRef.current = requestAnimationFrame(update);
            }
        };

        reqRef.current = requestAnimationFrame(update);

        return () => {
            if (reqRef.current) cancelAnimationFrame(reqRef.current);
        };
    }, [startTime, isWon]);

    return (
        <div className="bg-black/80 border border-amber-500/50 rounded-lg px-4 py-2 text-center shadow-[0_0_15px_rgba(245,158,11,0.3)]">
            <span ref={spanRef} className="text-3xl md:text-4xl font-mono font-bold text-amber-500 tracking-wider">
                00:00
            </span>
        </div>
    );
};

export const UIOverlay: React.FC<UIOverlayProps> = ({ 
    step, 
    onStart, 
    onReset, 
    onToggleDebug, 
    isDebug,
    targetCandleCount = 8,
    onUpdateCandleCount,
    gameStartTime = null,
    isWon = false,
    lightingDuration = 1,
    shamashDuration = 3,
    onUpdateLightingDuration,
    onUpdateShamashDuration,
    showTimer = true,
    dwellStatus = null,
    isHandDetected = false,
    lang,
    setLang,
    trackingMode,
    setTrackingMode,
    faceSensitivityY,
    setFaceSensitivityY,
    menorahTheme,
    setMenorahTheme,
    activity,
    setActivity,
    onMenu,
    showHand,
    setShowHand,
    musicOn,
    setMusicOn,
    tonightCandle = null,
    bites = 0,
    donutStyle,
    customRecipe,
    onChangeDonut,
    onConfirmDonut,
    showHitAreas, setShowHitAreas,
    hitAreaOpacity, setHitAreaOpacity,
    hitAreaRadius, setHitAreaRadius,
    shamashHitY, setShamashHitY,
    candleHitHeight, setCandleHitHeight,
    dwellHeight, setDwellHeight,
}) => {
  const t = TRANSLATIONS[lang];
  const isRTL = lang === 'he';
  const isDonut = activity === 'donut';
  const btn = 'inline-flex items-center gap-1 text-xs px-2 py-1 2xl:text-sm 2xl:px-4 2xl:py-2 rounded-lg shadow transition font-bold';
  const stepsToUse = trackingMode === 'hand' ? t.stepsHand : t.stepsFace;
  const welcomeSubToUse = trackingMode === 'hand' ? t.welcomeSubHand : t.welcomeSubFace;
  const instructionsBodyToUse = trackingMode === 'hand' ? t.instructionsBodyHand : t.instructionsBodyFace;

  // --- Camera Window State ---
  const [camHidden, setCamHidden] = useState(false);
  const [camPos, setCamPos] = useState({ x: 20, y: 80 }); 
  const [camSize, setCamSize] = useState({ w: 260, h: 200 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isResizing, setIsResizing] = useState(false);
  
  // --- Settings Menu State ---
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // --- "How does it work?" dialog ---
  const [isHowOpen, setIsHowOpen] = useState(false);
  const closeHow = useCallback(() => setIsHowOpen(false), []);

  // --- Pinch tutorial (menorah, hand mode): until the player has pinched once this session ---
  const [pinchCoachDone, setPinchCoachDone] = useState(false);
  const finishPinchCoach = useCallback(() => setPinchCoachDone(true), []);
  const showPinchCoach = step === GameStep.PLAYING && !isDonut && trackingMode === 'hand' && !isWon && !pinchCoachDone;

  // --- Countdown on phones: bottom-left corner instead of next to the target ---
  const donutCoach = useDonutCoachStep();

  // --- Quick menorah-style popover (in-game) ---
  const [isStyleOpen, setIsStyleOpen] = useState(false);
  // The look when the in-game style panel was opened (Cancel goes back to it)
  const styleBefore = useRef<{ style: DonutStyle; custom: DonutRecipe } | null>(null);
  const openStyle = () => {
    if (!isStyleOpen) styleBefore.current = { style: donutStyle, custom: customRecipe };
    setIsStyleOpen((v) => !v);
  };
  // "Build your own" on the first screen: the builder is a panel of its own, so that the
  // sufganiyah being built stays in view
  const [isBuilding, setIsBuilding] = useState(false);
  const building = isBuilding && activity === 'donut' && step === GameStep.PERMISSION;
  useEffect(() => { if (activity !== 'donut') setIsBuilding(false); }, [activity]);

  // Default camera-window placement for the current screen. Re-applied when the game starts,
  // the screen is resized / rotated or the language (layout direction) changes - until the
  // user moves or resizes the window themselves.
  const camCustomized = useRef(false);
  useEffect(() => {
    if (step !== GameStep.PLAYING) return;

    const place = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (camCustomized.current) {
        // Keep a user-positioned window reachable after a resize / rotation
        setCamPos((pos) => ({
          x: Math.min(Math.max(pos.x, 0), Math.max(0, W - 60)),
          y: Math.min(Math.max(pos.y, 0), Math.max(0, H - 30)),
        }));
        return;
      }
      if (H <= 500) {
        // Phone, landscape: small, bottom right (the timer lives bottom left)
        const w = 150, h = 112;
        setCamSize({ w, h });
        setCamPos({ x: W - w - 10, y: H - h - 10 });
      } else if (W > 768) {
        // Desktop / tablet: bottom right, with some padding
        const w = 350, h = 250;
        setCamSize({ w, h });
        setCamPos({ x: W - w - 30, y: H - h - 30 });
      } else {
        // Phone, portrait: top corner opposite the settings button
        const w = 120, h = 90;
        setCamSize({ w, h });
        setCamPos({ x: isRTL ? W - w - 10 : 10, y: 10 });
      }
    };

    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [step, isRTL]);

  // --- Dragging / Resizing Logic (pointer events: works for mouse, touch and pen) ---
  const handleDragStart = (e: React.PointerEvent) => {
    if (camHidden) return;
    e.preventDefault();
    camCustomized.current = true;
    setIsDragging(true);
    setDragOffset({
        x: e.clientX - camPos.x,
        y: e.clientY - camPos.y
    });
  };

  const handleResizeStart = (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      camCustomized.current = true;
      setIsResizing(true);
  };

  useEffect(() => {
      if (!isDragging && !isResizing) return;

      const handlePointerMove = (e: PointerEvent) => {
          if (isDragging) {
              // Keep at least part of the header on screen so the window can always be grabbed again
              setCamPos({
                  x: Math.min(Math.max(e.clientX - dragOffset.x, 40 - camSize.w), window.innerWidth - 40),
                  y: Math.min(Math.max(e.clientY - dragOffset.y, 0), window.innerHeight - 24)
              });
          }
          if (isResizing) {
              setCamSize({
                  w: Math.max(100, e.clientX - camPos.x),
                  h: Math.max(75, e.clientY - camPos.y)
              });
          }
      };
      const handlePointerUp = () => {
          setIsDragging(false);
          setIsResizing(false);
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
      return () => {
          window.removeEventListener('pointermove', handlePointerMove);
          window.removeEventListener('pointerup', handlePointerUp);
          window.removeEventListener('pointercancel', handlePointerUp);
      };
  }, [isDragging, isResizing, dragOffset, camPos, camSize.w]);


  return (
    <div className={`w-full h-full flex flex-col items-center justify-center p-4 text-center pointer-events-none font-sans ${isRTL ? 'rtl' : 'ltr'}`} dir={isRTL ? 'rtl' : 'ltr'}>
      {building && (
        <div
          data-donut-build-panel
          className="fixed z-[60] inset-x-0 bottom-0 md:inset-x-auto md:bottom-auto md:top-6 md:end-6 md:w-[26rem] max-h-[52dvh] md:max-h-[calc(100dvh-3rem)] flex flex-col bg-slate-900/95 border border-slate-600 rounded-t-2xl md:rounded-2xl shadow-2xl pointer-events-auto"
          dir={isRTL ? 'rtl' : 'ltr'}
        >
          <div className="px-4 pt-3 pb-2 font-bold text-pink-300 text-start">{DONUT_LABELS[lang].buildTitle}</div>
          <div className="px-3 pb-2 overflow-y-auto min-h-0">
            <DonutStylePicker style="custom" custom={customRecipe} onChange={onChangeDonut} lang={lang} part="builder" />
          </div>
          <div className="flex gap-2 p-3 pt-2 border-t border-white/10">
            <button type="button" data-action="build-done" onClick={() => setIsBuilding(false)} className="flex-1 rounded-xl border-2 border-slate-500 py-2.5 font-bold text-gray-200 hover:bg-slate-700">
              {DONUT_LABELS[lang].done}
            </button>
            <button type="button" data-action="build-eat" onClick={() => { setIsBuilding(false); onStart(); }} className="flex-[1.6] rounded-xl bg-pink-500 py-2.5 font-bold text-white hover:bg-pink-600 shadow-[0_0_20px_rgba(236,72,153,0.4)]">
              {DONUT_LABELS[lang].eat}
            </button>
          </div>
        </div>
      )}
      {step === GameStep.PERMISSION && !building && (
        <div className="bg-slate-800/95 p-6 md:p-10 rounded-2xl shadow-2xl border border-slate-600 w-full max-w-2xl pointer-events-auto relative mx-4 max-h-[90vh] overflow-y-auto">
          
          {/* How does it work? */}
          <button
            type="button"
            onClick={() => setIsHowOpen(true)}
            className="absolute top-4 left-4 px-3 py-1 rounded border text-sm bg-blue-900/50 text-blue-100 border-blue-400/40 hover:bg-blue-800/60 font-bold"
          >
            <QuestionIcon className="w-4 h-4 inline -mt-0.5" /> {howItWorksLabel(lang)}
          </button>

          {/* Language Selector */}
          <div className="absolute top-4 right-4 flex gap-2">
            <button 
                onClick={() => setLang('he')} 
                className={`px-3 py-1 rounded border text-sm ${lang === 'he' ? 'bg-amber-500 text-white border-amber-400' : 'bg-slate-700 text-gray-300 border-slate-600'}`}
            >
                🇮🇱 HE
            </button>
            <button 
                onClick={() => setLang('en')} 
                className={`px-3 py-1 rounded border text-sm ${lang === 'en' ? 'bg-amber-500 text-white border-amber-400' : 'bg-slate-700 text-gray-300 border-slate-600'}`}
            >
                🇺🇸 EN
            </button>
          </div>

          {/* ---------- Step 1: what do you want to do? ---------- */}
          {activity === null && (
            <>
              <img
                src={`${import.meta.env.BASE_URL}logo.svg`}
                alt=""
                className="w-20 h-20 md:w-24 md:h-24 mx-auto mt-10 mb-2 drop-shadow-[0_8px_18px_rgba(0,0,0,0.45)]"
              />
              <h1 className="text-3xl md:text-5xl font-bold mb-2 text-amber-400 font-sans tracking-tight">{t.title}</h1>
              <p className="text-xl md:text-3xl mb-6 text-gray-100 font-bold">{t.chooseActivity}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  data-activity="donut"
                  onClick={() => setActivity('donut')}
                  className="group rounded-2xl border-2 border-pink-400/50 bg-gradient-to-b from-pink-500/20 to-slate-800 hover:border-pink-300 hover:from-pink-500/30 transition-all p-5 flex flex-col items-center gap-2"
                >
                  <DonutIcon className="w-20 h-20 text-pink-300 group-hover:scale-110 transition-transform" />
                  <span className="text-xl md:text-2xl font-bold text-pink-200">{t.actDonut}</span>
                  <span className="text-sm text-gray-300">{t.actDonutSub}</span>
                </button>
                <button
                  type="button"
                  data-activity="menorah"
                  onClick={() => setActivity('menorah')}
                  className="group rounded-2xl border-2 border-amber-400/50 bg-gradient-to-b from-amber-500/20 to-slate-800 hover:border-amber-300 hover:from-amber-500/30 transition-all p-5 flex flex-col items-center gap-2"
                >
                  <MenorahIcon className="w-20 h-20 text-amber-300 group-hover:scale-110 transition-transform" />
                  <span className="text-xl md:text-2xl font-bold text-amber-200">{t.actMenorah}</span>
                  <span className="text-sm text-gray-300">{t.actMenorahSub}</span>
                </button>
              </div>
            </>
          )}

          {/* ---------- Sufganiyah: short briefing ---------- */}
          {activity === 'donut' && (
            <>
              <DonutIcon className="w-16 h-16 text-pink-300 mx-auto mt-10" />
              <h1 className="text-3xl md:text-5xl font-bold mb-4 text-pink-300 font-sans tracking-tight">{t.donutTitle}</h1>
              <p className="text-sm md:text-xl mb-4 font-semibold text-blue-200 bg-blue-900/30 p-2 rounded-lg inline-block">{t.donutIntro}</p>
              <div className={`flex flex-col gap-2 md:gap-4 text-base md:text-lg text-gray-300 mb-6 md:mb-8 ${isRTL ? 'text-right' : 'text-left'} bg-black/20 p-4 rounded-lg`}>
                {t.donutSteps.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              <div className="mb-6 bg-slate-700/50 p-4 rounded-xl border border-slate-600">
                <p className="text-sm text-gray-400 mb-3 uppercase tracking-wider font-bold">{DONUT_LABELS[lang].title}</p>
                <DonutStylePicker style={donutStyle} custom={customRecipe} onChange={onChangeDonut} lang={lang} part="styles" onEdit={() => setIsBuilding(true)} />
              </div>
              <button
                onClick={onStart}
                className="w-full py-3 md:py-4 text-lg md:text-xl bg-pink-500 hover:bg-pink-600 text-white font-bold rounded-xl transition-all transform hover:scale-105 shadow-[0_0_20px_rgba(236,72,153,0.4)]"
              >
                {t.startButton}
              </button>
          <button type="button" onClick={() => setActivity(null)} className="mt-4 text-sm text-gray-400 underline underline-offset-4 hover:text-white">
            {t.backToMenu}
          </button>
            </>
          )}

          {/* ---------- Menorah: settings before lighting ---------- */}
          {activity === 'menorah' && (
            <>
          <h1 className="text-3xl md:text-5xl font-bold mb-4 mt-10 text-amber-400 font-sans tracking-tight">{t.title}</h1>
          <p className="text-lg md:text-2xl mb-2 text-gray-200">
            {t.welcome}
          </p>

          {/* Which night is it? Sets how many candles are lit in this game */}
          <div className="mt-4 bg-slate-700/50 p-4 rounded-xl border border-slate-600">
              <p className="text-base md:text-lg text-amber-300 mb-3 font-bold">{t.whichCandle}</p>
              <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t.whichCandle}>
                  {t.ordinals.map((label, i) => {
                      const n = i + 1;
                      const selected = targetCandleCount === n;
                      return (
                          <button
                              key={n}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              data-night={n}
                              onClick={() => onUpdateCandleCount && onUpdateCandleCount(n - targetCandleCount)}
                              data-tonight={tonightCandle === n ? 'true' : undefined}
                              className={`relative py-2 px-1 rounded-xl border-2 text-sm md:text-base font-bold transition-all ${selected ? 'bg-amber-500/20 border-amber-500 text-amber-300' : 'bg-slate-800 border-slate-700 text-gray-400 hover:border-gray-500'}`}
                          >
                              {label} ({n})
                              {tonightCandle === n && (
                                  <span className="absolute -top-2.5 start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500 text-slate-900 text-[10px] md:text-xs font-bold px-1.5 leading-4">
                                      {t.tonight}
                                  </span>
                              )}
                          </button>
                      );
                  })}
              </div>
          </div>

          {/* Mode Selector in Welcome Screen */}
          <div className="my-6 bg-slate-700/50 p-4 rounded-xl border border-slate-600">
              <p className="text-sm text-gray-400 mb-3 uppercase tracking-wider font-bold">{t.chooseMode}</p>
              <div className="flex gap-4 justify-center">
                  <button 
                    onClick={() => setTrackingMode('hand')}
                    className={`flex-1 py-3 px-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${trackingMode === 'hand' ? 'bg-amber-500/20 border-amber-500 text-amber-400' : 'bg-slate-800 border-slate-700 text-gray-500 hover:border-gray-500'}`}
                  >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11" />
                      </svg>
                      <span className="font-bold">{t.modeHand}</span>
                  </button>
                  <button 
                    onClick={() => setTrackingMode('face')}
                    className={`flex-1 py-3 px-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${trackingMode === 'face' ? 'bg-amber-500/20 border-amber-500 text-amber-400' : 'bg-slate-800 border-slate-700 text-gray-500 hover:border-gray-500'}`}
                  >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <span className="font-bold">{t.modeFace}</span>
                  </button>
              </div>
          </div>

          {/* Menorah style */}
          <div className="mb-6 bg-slate-700/50 p-4 rounded-xl border border-slate-600">
              <p className="text-sm text-gray-400 mb-3 uppercase tracking-wider font-bold">{t.chooseMenorah}</p>
              <ThemePicker value={menorahTheme} onChange={setMenorahTheme} lang={lang} />
          </div>

          <p className="text-sm md:text-xl mb-4 font-semibold text-blue-200 bg-blue-900/30 p-2 rounded-lg inline-block">
            {welcomeSubToUse}
          </p>

          <div className={`flex flex-col gap-2 md:gap-4 text-base md:text-lg text-gray-300 mb-6 md:mb-8 ${isRTL ? 'text-right' : 'text-left'} bg-black/20 p-4 rounded-lg`}>
            {stepsToUse.map((step, i) => (
                <p key={i}>{step}</p>
            ))}
          </div>
          <button
            onClick={onStart}
            className="w-full py-3 md:py-4 text-lg md:text-xl bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl transition-all transform hover:scale-105 shadow-[0_0_20px_rgba(245,158,11,0.4)]"
          >
            {t.startButton}
          </button>
          <button type="button" onClick={() => setActivity(null)} className="mt-4 text-sm text-gray-400 underline underline-offset-4 hover:text-white">
            {t.backToMenu}
          </button>
            </>
          )}
        </div>
      )}

      {step === GameStep.PLAYING && (
        <>
            {/* Tracking lost: a compact strip that does not cover the play area
                (top on phones held upright and on desktop, bottom on phones held sideways) */}
            {!isHandDetected && !isWon && !showPinchCoach && (
                <div
                    data-warning="lost"
                    className="fixed z-50 pointer-events-none left-1/2 -translate-x-1/2 top-6 phoneportrait:top-36 short:top-auto short:bottom-3 w-max max-w-[min(92vw,34rem)]"
                >
                    <div className="flex items-center gap-2 bg-orange-600/95 text-white rounded-xl shadow-2xl border border-orange-300 px-3 py-2">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-6 h-6 shrink-0 animate-pulse">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                        </svg>
                        <span className="text-sm md:text-base font-bold leading-snug">{isDonut ? t.donutLost : t.handLost}</span>
                    </div>
                </div>
            )}

            {/* Sufganiyah first-time guide: same safe spot, never covering the sufganiyah or
                running off the sides of the screen */}
            {isDonut && !isWon && donutCoach && (
                <div
                    data-coach="donut"
                    data-step={donutCoach}
                    className="fixed z-50 pointer-events-none left-1/2 -translate-x-1/2 top-6 phoneportrait:top-36 short:top-auto short:bottom-3 w-[min(92vw,28rem)]"
                >
                    <div className={`rounded-2xl border-2 px-4 py-2.5 text-center shadow-2xl ${donutCoach === 'bite' ? 'border-green-400 bg-green-950/90' : 'border-pink-400 bg-slate-900/90'}`}>
                        <p className={`font-bold text-sm md:text-base ${donutCoach === 'bite' ? 'text-green-200' : 'text-pink-200'}`}>
                            {donutCoach === 'aim' ? t.coachAimTitle : t.coachBiteTitle}
                        </p>
                        <p className="text-white text-xs md:text-sm leading-snug">{donutCoach === 'aim' ? t.coachAimBody : t.coachBiteBody}</p>
                    </div>
                </div>
            )}

            {/* Bottom Left (Desktop) / Top Left (Mobile): Game Timer */}
            {/* Added landscape optimization to ensure it doesn't float too high */}
            {/* Lighting / Shamash progress: top centre, above the candles */}
            {!isDonut && <DwellHud lang={lang} />}

            {/* Bottom-left corner: game timer */}
            <div className="absolute bottom-28 md:bottom-4 landscape:bottom-4 left-4 z-40 flex flex-col items-start gap-2 pointer-events-none">
                {showTimer && (
                    <div className="pointer-events-auto">
                        <TimerDisplay startTime={gameStartTime} isWon={isWon} />
                    </div>
                )}
            </div>

            {showPinchCoach && <PinchCoach lang={lang} onDone={finishPinchCoach} />}

            {/* Camera Feed - Draggable & Resizable.
                Always mounted (only visually hidden when minimized): the trackers stream into
                #input_video, so unmounting it would leave a blank preview when restored. */}
            <div
                className={`absolute pointer-events-auto flex flex-col bg-black/80 rounded-lg border border-white/20 shadow-2xl overflow-hidden z-50 ${camHidden ? 'opacity-0 pointer-events-none' : ''}`}
                // Minimized = invisible and tiny, but still rendering: hiding it with display:none
                // can pause video decoding on some mobile browsers, which stops hand tracking
                style={camHidden ? { left: 0, top: 0, width: 2, height: 2 } : {
                    left: camPos.x,
                    top: camPos.y,
                    width: camSize.w,
                    height: camSize.h
                }}
            >
                {/* Header Bar */}
                <div
                    className="h-6 md:h-8 bg-slate-800/90 cursor-move flex items-center justify-between px-2 touch-none"
                    onPointerDown={handleDragStart}
                >
                     <span className="text-[10px] md:text-xs text-gray-300 select-none">{t.cameraLabel}{isDonut ? '' : ` (${trackingMode === 'hand' ? t.modeHand : t.modeFace})`}</span>
                     <button
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => setCamHidden(true)}
                        className="text-gray-400 hover:text-white px-2 font-bold"
                        aria-label="Minimize camera"
                     >-</button>
                </div>

                {/* Video Content (mirrored so it behaves like a mirror) */}
                <div className="relative flex-1 w-full bg-black overflow-hidden">
                    <video
                        id="input_video"
                        className="absolute inset-0 w-full h-full object-cover opacity-60 transform scale-x-[-1]"
                        playsInline
                        muted
                        autoPlay
                    />
                    <canvas
                        id="output_canvas"
                        className="absolute inset-0 w-full h-full object-cover transform scale-x-[-1]"
                    />
                </div>

                {/* Resize Handle */}
                <div
                    className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize bg-amber-500/50 rounded-tl-lg hover:bg-amber-500 touch-none"
                    onPointerDown={handleResizeStart}
                />
            </div>
            {camHidden && (
                // Minimized Camera Button
                <button
                    onClick={() => setCamHidden(false)}
                    className={`absolute bottom-24 landscape:bottom-4 md:bottom-4 right-4 pointer-events-auto bg-slate-800/80 text-amber-400 p-2 rounded-lg border border-amber-500/30 shadow-lg text-xs hover:bg-slate-700 transition z-40`}
                >
                    {t.showCam}
                </button>
            )}

            {/* Win Banner - Centered properly */}
            {isWon && (
            <div className="fixed inset-0 flex flex-col items-center justify-center gap-6 pointer-events-none z-[60] px-4">
                <div className="animate-bounce will-change-transform">
                    <div className="bg-amber-500/90 px-8 md:px-10 py-5 md:py-6 rounded-full border-4 border-amber-200 text-white font-bold text-3xl md:text-6xl shadow-[0_0_80px_rgba(245,158,11,1.0)] text-center max-w-[92vw] mx-auto">
                        {isDonut ? t.donutWin : t.winMessage}
                    </div>
                </div>
                {/* Always a way on: mute the music, play again, or back to the menu */}
                <div data-win-actions className="flex flex-wrap justify-center gap-2 pointer-events-auto">
                    <button
                        type="button"
                        data-action="music"
                        aria-pressed={!musicOn}
                        onClick={() => setMusicOn(!musicOn)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900/90 border border-amber-400/60 text-amber-200 font-bold text-sm md:text-base shadow-lg hover:bg-slate-800"
                    >
                        {musicOn ? <MusicOffIcon className="w-5 h-5" /> : <MusicOnIcon className="w-5 h-5" />}
                        {musicOn ? t.muteMusic : t.unmuteMusic}
                    </button>
                    <button
                        type="button"
                        data-action="again"
                        onClick={onReset}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-amber-500 text-slate-900 font-bold text-sm md:text-base shadow-lg hover:bg-amber-400"
                    >
                        <ResetIcon className="w-5 h-5" /> {t.playAgain}
                    </button>
                    <button
                        type="button"
                        data-action="menu"
                        onClick={onMenu}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900/90 border border-white/30 text-white font-bold text-sm md:text-base shadow-lg hover:bg-slate-800"
                    >
                        <MenuIcon className="w-5 h-5" /> {t.backToMenu}
                    </button>
                </div>
            </div>
            )}

            {/* Bite counter (sufganiyah) */}
            {isDonut && !isWon && (
                <div className={`absolute top-4 ${isRTL ? 'left-4' : 'right-4'} pointer-events-none z-40 flex items-center gap-2 bg-black/70 border border-pink-400/50 rounded-full px-4 py-2 text-pink-200 font-bold text-lg`}>
                    <DonutIcon className="w-6 h-6" />
                    <span>{t.bitesLabel}: <span dir="ltr">{bites}%</span></span>
                </div>
            )}

            {/* SETTINGS BUTTON & QUICK TOGGLES */}
            <div className={`absolute top-4 ${isRTL ? 'left-4' : 'right-4'} pointer-events-auto z-50 flex flex-col gap-2 items-center ${isDonut ? 'hidden' : ''}`}>
                 {/* Main Settings Button */}
                 <button 
                    onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                    className="w-10 h-10 md:w-12 md:h-12 bg-slate-800/90 text-amber-400 rounded-full border border-amber-500/30 shadow-lg flex items-center justify-center hover:bg-slate-700 transition"
                    title={t.settings}
                 >
                    <SettingsIcon className="w-6 h-6 md:w-7 md:h-7" />
                 </button>
                 
                 {/* Quick Toggle Hand */}
                 <button
                    onClick={() => setTrackingMode('hand')}
                    className={`w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center shadow-lg border transition-all ${trackingMode === 'hand' ? 'bg-amber-500 text-white border-amber-300 scale-110' : 'bg-slate-800/80 text-gray-400 border-slate-600 hover:bg-slate-700'}`}
                    title={t.modeHand}
                 >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11" />
                    </svg>
                 </button>

                 {/* Quick Toggle Face */}
                 <button
                    onClick={() => setTrackingMode('face')}
                    className={`w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center shadow-lg border transition-all ${trackingMode === 'face' ? 'bg-amber-500 text-white border-amber-300 scale-110' : 'bg-slate-800/80 text-gray-400 border-slate-600 hover:bg-slate-700'}`}
                    title={t.modeFace}
                 >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                 </button>
            </div>

            {/* Sidebar Container */}
            <div 
                className={`fixed top-0 bottom-0 ${isRTL ? 'left-0' : 'right-0'} w-72 bg-slate-900/95 border-l border-r border-white/10 shadow-2xl transform transition-transform duration-300 z-50 pointer-events-auto flex flex-col p-4 overflow-y-auto ${isSettingsOpen ? 'translate-x-0' : (isRTL ? '-translate-x-full' : 'translate-x-full')}`}
            >
                <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-2">
                    <h2 className="text-xl font-bold text-amber-400">{t.settings}</h2>
                    <button onClick={() => setIsSettingsOpen(false)} className="text-gray-400 hover:text-white">✕</button>
                </div>

                <div className="flex flex-col gap-6">
                    {/* Row 0: Tracking Mode */}
                    <div className="flex flex-col gap-2 p-2 rounded-lg bg-blue-900/20 border border-blue-500/20">
                         <span className="text-sm text-blue-300 font-bold text-start">{t.trackingMode}</span>
                         <div className="flex gap-2">
                            <button 
                                onClick={() => setTrackingMode('hand')} 
                                className={`flex-1 py-2 rounded text-sm font-bold transition-all ${trackingMode === 'hand' ? 'bg-blue-500 text-white shadow-lg' : 'bg-slate-700 text-gray-400'}`}
                            >
                                <HandIcon className="w-4 h-4 inline" /> {t.modeHand}
                            </button>
                            <button 
                                onClick={() => setTrackingMode('face')} 
                                className={`flex-1 py-2 rounded text-sm font-bold transition-all ${trackingMode === 'face' ? 'bg-blue-500 text-white shadow-lg' : 'bg-slate-700 text-gray-400'}`}
                            >
                                <FaceIcon className="w-4 h-4 inline" /> {t.modeFace}
                            </button>
                         </div>
                    </div>

                    {/* Victory music */}
                    <label className="flex items-center justify-between gap-3 p-2 rounded-lg bg-black/30 cursor-pointer">
                        <span className="flex flex-col text-start">
                            <span className="text-sm text-gray-200 font-bold">{t.musicLabel}</span>
                            <span className="text-xs text-gray-400">{t.musicHint}</span>
                        </span>
                        <span className="relative inline-flex shrink-0">
                            <input
                                type="checkbox"
                                role="switch"
                                data-setting="music"
                                checked={musicOn}
                                onChange={(e) => setMusicOn(e.target.checked)}
                                className="peer sr-only"
                            />
                            <span className="w-11 h-6 rounded-full bg-slate-600 peer-checked:bg-amber-500 transition-colors" />
                            <span className="absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
                        </span>
                    </label>

                    {/* Show the 3D hand */}
                    <label className="flex items-center justify-between gap-3 p-2 rounded-lg bg-black/30 cursor-pointer">
                        <span className="flex flex-col text-start">
                            <span className="text-sm text-gray-200 font-bold">{t.showHandLabel}</span>
                            <span className="text-xs text-gray-400">{t.showHandHint}</span>
                        </span>
                        <span className="relative inline-flex shrink-0">
                            <input
                                type="checkbox"
                                role="switch"
                                data-setting="show-hand"
                                checked={showHand}
                                onChange={(e) => setShowHand(e.target.checked)}
                                className="peer sr-only"
                            />
                            <span className="w-11 h-6 rounded-full bg-slate-600 peer-checked:bg-amber-500 transition-colors" />
                            <span className="absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
                        </span>
                    </label>

                    {/* Menorah style */}
                    <div className="flex flex-col gap-2">
                         <span className="text-sm text-gray-300 font-bold text-start">{isDonut ? DONUT_LABELS[lang].title : t.menorahStyle}</span>
                         {isDonut
                           ? <DonutStylePicker style={donutStyle} custom={customRecipe} onChange={onChangeDonut} lang={lang} compact />
                           : <ThemePicker value={menorahTheme} onChange={setMenorahTheme} lang={lang} compact />}
                    </div>

                    {/* Row 1: Candle Count */}
                    <div className="flex flex-col gap-2">
                         <span className="text-sm text-gray-300 font-bold text-start">{t.candleCount}</span>
                         <div className="flex items-center justify-between bg-black/40 p-2 rounded-lg">
                            <button onClick={() => onUpdateCandleCount && onUpdateCandleCount(-1)} className="w-8 h-8 rounded-full bg-slate-700 text-white font-bold disabled:opacity-50" disabled={targetCandleCount! <= 1}>-</button>
                            <span className="text-xl font-bold text-amber-400">{targetCandleCount}</span>
                            <button onClick={() => onUpdateCandleCount && onUpdateCandleCount(1)} className="w-8 h-8 rounded-full bg-slate-700 text-white font-bold disabled:opacity-50" disabled={targetCandleCount! >= 8}>+</button>
                         </div>
                    </div>

                    {/* Row 2: Timers */}
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-1">
                            <span className="text-xs text-gray-400 text-start">{t.lightingTime}</span>
                            <div className="flex items-center justify-between bg-black/40 p-2 rounded-lg">
                                <button onClick={() => onUpdateLightingDuration && onUpdateLightingDuration(-0.5)} className="px-2 bg-slate-800 rounded text-xs">-</button>
                                <span className="text-sm font-bold text-yellow-300">{lightingDuration}s</span>
                                <button onClick={() => onUpdateLightingDuration && onUpdateLightingDuration(0.5)} className="px-2 bg-slate-800 rounded text-xs">+</button>
                            </div>
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-xs text-gray-400 text-start">{t.shamashTime}</span>
                            <div className="flex items-center justify-between bg-black/40 p-2 rounded-lg">
                                <button onClick={() => onUpdateShamashDuration && onUpdateShamashDuration(-1)} className="px-2 bg-slate-800 rounded text-xs">-</button>
                                <span className="text-sm font-bold text-yellow-300">{shamashDuration}s</span>
                                <button onClick={() => onUpdateShamashDuration && onUpdateShamashDuration(1)} className="px-2 bg-slate-800 rounded text-xs">+</button>
                            </div>
                        </div>
                    </div>

                    {/* Row 3: Calibration */}
                    {isDebug && (
                        <div className="flex flex-col gap-3 border-t border-white/10 pt-4 mt-2 p-3 rounded-lg bg-gradient-to-r from-yellow-500/10 via-green-500/5 to-transparent">
                            <span className="text-xs text-amber-500 font-bold uppercase tracking-wider text-start">{t.calibration}</span>
                            
                            {/* Toggle Hit Areas */}
                            <div className="flex items-center justify-between">
                                <span className="text-sm text-gray-300">{t.hitAreas}</span>
                                <input 
                                    type="checkbox" 
                                    checked={showHitAreas} 
                                    onChange={(e) => setShowHitAreas && setShowHitAreas(e.target.checked)}
                                    className="cursor-pointer w-4 h-4"
                                />
                            </div>
                            
                            {/* Face Height Sensitivity */}
                             <div className="flex flex-col gap-1">
                                <div className="flex justify-between text-xs text-gray-400">
                                    <span>{t.faceSensY}</span>
                                    <span>{faceSensitivityY?.toFixed(1)}x</span>
                                </div>
                                <input 
                                    type="range" 
                                    min="0.5" max="3.0" step="0.1"
                                    value={faceSensitivityY || 1.0}
                                    onChange={(e) => setFaceSensitivityY && setFaceSensitivityY(parseFloat(e.target.value))}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                />
                            </div>
                            
                            {/* Opacity Control */}
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between text-xs text-gray-400">
                                    <span>{t.opacity}</span>
                                    <span>{hitAreaOpacity?.toFixed(1)}</span>
                                </div>
                                <input 
                                    type="range" 
                                    min="0" max="1" step="0.1"
                                    value={hitAreaOpacity}
                                    onChange={(e) => setHitAreaOpacity && setHitAreaOpacity(parseFloat(e.target.value))}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                />
                            </div>
                            
                            {/* Hit Radius Control */}
                             <div className="flex flex-col gap-1">
                                <div className="flex justify-between text-xs text-gray-400">
                                    <span>{t.hitRadius}</span>
                                    <span>{(hitAreaRadius || 0.4).toFixed(2)}</span>
                                </div>
                                <input 
                                    type="range" 
                                    min="0.1" max="1.0" step="0.05"
                                    value={hitAreaRadius}
                                    onChange={(e) => setHitAreaRadius && setHitAreaRadius(parseFloat(e.target.value))}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                />
                            </div>

                            {/* Shamash Y Control */}
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between text-xs text-gray-400">
                                    <span>{t.shamashY}</span>
                                    <span>{(shamashHitY || 1.8).toFixed(1)}</span>
                                </div>
                                <input 
                                    type="range" 
                                    min="1.0" max="4.0" step="0.1"
                                    value={shamashHitY}
                                    onChange={(e) => setShamashHitY && setShamashHitY(parseFloat(e.target.value))}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                />
                            </div>

                             {/* Candle Hit Height Control */}
                             <div className="flex flex-col gap-1">
                                <div className="flex justify-between text-xs text-gray-400">
                                    <span>{t.candleHitY}</span>
                                    <span>{(candleHitHeight || 0.9).toFixed(1)}</span>
                                </div>
                                <input 
                                    type="range" 
                                    min="0.5" max="3.0" step="0.1"
                                    value={candleHitHeight}
                                    onChange={(e) => setCandleHitHeight && setCandleHitHeight(parseFloat(e.target.value))}
                                    className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer"
                                />
                            </div>
                            

                        </div>
                    )}
                </div>
            </div>

            {/* Instructions Container */}
            <div className={`
                absolute pointer-events-auto flex flex-col gap-2 md:gap-3 z-30
                
                /* Mobile Portrait: Bottom aligned, centered */
                bottom-10 left-4 right-4 items-center w-[90%] mx-auto max-w-none
                
                /* Mobile Landscape: Bottom Right */
                landscape:bottom-4 landscape:right-4 landscape:left-auto landscape:items-end landscape:w-auto landscape:max-w-[220px]
                
                /* Desktop: Top aligned, side specific. Kept narrow below 2xl so it does not
                   cover the outer candles of the menorah */
                md:bottom-auto md:top-6 md:w-auto md:max-w-[15rem] 2xl:max-w-sm md:mx-0
                md:landscape:bottom-auto md:landscape:top-6 md:landscape:w-auto md:landscape:max-w-[15rem] 2xl:landscape:max-w-sm

                /* Phone landscape (very little height): just the buttons, in the top corner */
                short:top-3 short:bottom-auto short:max-w-[60vw]
                
                ${isRTL
                    ? 'md:right-6 md:left-auto md:items-end md:landscape:right-6 md:landscape:left-auto md:landscape:items-end'
                    : 'md:left-6 md:right-auto md:items-start md:landscape:left-6 md:landscape:right-auto md:landscape:items-start'}
            `}>
                <div className="flex flex-wrap gap-2 mb-1 w-full md:w-auto justify-center md:justify-start landscape:justify-end md:landscape:justify-start">
                    <button onClick={onMenu} className={`${btn} bg-slate-700/90 hover:bg-slate-600 text-amber-300 border border-amber-500/40`}><MenuIcon className="w-4 h-4" /> {t.menu}</button>
                    <button onClick={onReset} className={`${btn} bg-red-500/80 hover:bg-red-600 text-white`}><ResetIcon className="w-4 h-4" /> {t.resetBtn}</button>
                    <button onClick={onToggleDebug} className={`${btn} ${isDebug ? 'bg-green-500/80 text-white' : 'bg-gray-700/80 text-gray-300'}`}>{isDebug ? t.debugOn : t.debugOff}</button>
                    <button onClick={() => setIsHowOpen(true)} className={`${btn} bg-blue-600/80 hover:bg-blue-600 text-white`}><QuestionIcon className="w-4 h-4" /> {howItWorksLabel(lang)}</button>
                    <button data-action="style" onClick={openStyle} aria-expanded={isStyleOpen} className={`${btn} bg-purple-600/80 hover:bg-purple-600 text-white`}><PaletteIcon className="w-4 h-4" /> {isDonut ? DONUT_LABELS[lang].title : t.menorahStyle}</button>
                </div>
                {/* Instruction text: only where there is room for it (hidden on phones, where the
                    same steps are shown on the welcome screen) */}
                <div className={`
                    hidden md:block short:hidden
                    bg-black/75 p-3 rounded-xl text-white border border-white/20 shadow-lg w-full
                    text-sm 2xl:text-lg 2xl:p-5
                    ${isRTL ? 'text-right' : 'text-left'}
                `}>
                    <p className="font-bold text-amber-400 mb-1 2xl:mb-2 text-base 2xl:text-xl underline decoration-amber-500/50">{t.instructionsTitle}</p>
                    {isDonut ? (
                        t.donutSteps.map((line, i) => <p key={i}>{line}</p>)
                    ) : (
                        <>
                            <p>1. {instructionsBodyToUse[0]}</p>
                            <p>2. {instructionsBodyToUse[1](lightingDuration)}</p>
                            <p>3. {instructionsBodyToUse[2](targetCandleCount)}</p>
                            <p>4. {instructionsBodyToUse[3](shamashDuration)}</p>
                        </>
                    )}
                </div>
            </div>
            
            {/* Quick menorah-style switcher */}
            {isStyleOpen && !isDonut && (
                <div className="fixed inset-0 z-[70] pointer-events-auto" onClick={() => setIsStyleOpen(false)}>
                    <div
                        className="absolute left-1/2 top-16 -translate-x-1/2 w-[92vw] max-w-md max-h-[calc(100dvh-5rem)] overflow-y-auto bg-slate-900/95 border border-slate-600 rounded-2xl shadow-2xl p-4"
                        onClick={(e) => e.stopPropagation()}
                        dir={isRTL ? 'rtl' : 'ltr'}
                    >
                        <div className="flex justify-between items-center mb-3">
                            <span className="font-bold text-amber-400">{t.menorahStyle}</span>
                            <button onClick={() => setIsStyleOpen(false)} aria-label="Close" className="text-gray-400 hover:text-white">✕</button>
                        </div>
                        <ThemePicker value={menorahTheme} onChange={(th) => { setMenorahTheme(th); setIsStyleOpen(false); }} lang={lang} compact />
                    </div>
                </div>
            )}

            {/* Sufganiyah style, during the game: a sheet at the bottom (a side panel on large
                screens) that leaves the sufganiyah in view; the look changes at once, Confirm
                keeps it (and starts a fresh sufganiyah if this one was bitten), Cancel goes back */}
            {isStyleOpen && isDonut && (
                <div
                    data-donut-style-panel
                    className="fixed z-[70] inset-x-0 bottom-0 md:inset-x-auto md:bottom-auto md:top-6 md:end-6 md:w-[26rem] max-h-[52dvh] md:max-h-[calc(100dvh-3rem)] flex flex-col bg-slate-900/95 border border-slate-600 rounded-t-2xl md:rounded-2xl shadow-2xl pointer-events-auto"
                    dir={isRTL ? 'rtl' : 'ltr'}
                >
                    <div className="px-4 pt-3 pb-2 font-bold text-amber-400 text-start">{DONUT_LABELS[lang].title}</div>
                    <div className="px-3 pb-2 overflow-y-auto min-h-0">
                        <DonutStylePicker style={donutStyle} custom={customRecipe} onChange={onChangeDonut} lang={lang} compact />
                    </div>
                    <div className="flex gap-2 p-3 pt-2 border-t border-white/10">
                        <button
                            type="button"
                            data-action="style-cancel"
                            onClick={() => { const b = styleBefore.current; if (b) onChangeDonut(b.style, b.custom); setIsStyleOpen(false); }}
                            className="flex-1 rounded-xl border-2 border-slate-500 py-2.5 font-bold text-gray-200 hover:bg-slate-700"
                        >
                            {DONUT_LABELS[lang].cancel}
                        </button>
                        <button
                            type="button"
                            data-action="style-confirm"
                            onClick={() => { setIsStyleOpen(false); onConfirmDonut(); }}
                            className="flex-[1.6] rounded-xl bg-pink-500 py-2.5 font-bold text-white hover:bg-pink-600 shadow-[0_0_20px_rgba(236,72,153,0.4)]"
                        >
                            {bites > 0 || isWon ? DONUT_LABELS[lang].restart : DONUT_LABELS[lang].done}
                        </button>
                    </div>
                </div>
            )}

            {/* Credits Footer */}
            <div className="absolute bottom-1 w-full text-center pointer-events-none pb-1 z-20">
                 <p className="text-[10px] md:text-xs text-gray-500/50 font-light" dir="ltr">
                 {t.credits}
                 </p>
            </div>
        </>
      )}
      {isHowOpen && <HowItWorks lang={lang} onClose={closeHow} initialTopic={isDonut ? 'donut' : 'menorah'} />}
    </div>
  );
};
