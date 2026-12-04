import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { GameScene } from './components/GameScene';
import { UIOverlay } from './components/UIOverlay';
import { AudioContext as ThreeAudioContext } from 'three';
import { Activity, GameStep } from './types';
import { MenorahTheme, DEFAULT_THEME, isMenorahTheme } from './components/themes';
import { isWebGLAvailable } from './components/quality';
import { gameToday, hanukkahCandleTonight } from './components/hanukkah';
import { DonutRecipe, DonutStyle, loadCustomRecipe, loadDonutStyle, recipeFor, saveDonutChoice } from './components/donutStyles';

const THEME_STORAGE_KEY = 'hanukkah-xr-theme';

const loadSavedTheme = (): MenorahTheme => {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isMenorahTheme(saved)) return saved;
  } catch {
    // storage unavailable (private mode etc.) - fall through to the default
  }
  return DEFAULT_THEME;
};

export default function App() {
  const [step, setStep] = useState<GameStep>(GameStep.LOADING);
  const [permissionGranted, setPermissionGranted] = useState(false);
  // Debug mode enabled by default
  const [debugMode, setDebugMode] = useState(true);
  const [gameResetKey, setGameResetKey] = useState(0);
  // Tonight's real Hanukkah candle (null outside Hanukkah) - the default number of candles;
  // outside Hanukkah all 8. Players can still pick any night.
  const [tonightCandle] = useState(() => hanukkahCandleTonight(gameToday()));
  const [targetCandleCount, setTargetCandleCount] = useState(() => tonightCandle ?? 8);
  
  // Tracking Mode: 'hand' or 'face'
  const [trackingMode, setTrackingMode] = useState<'hand' | 'face'>('hand');
  // Face Sensitivity State (Y-Axis only as X is "great")
  const [faceSensitivityY, setFaceSensitivityY] = useState(1.0);

  // Hand detection status
  const [isHandDetected, setIsHandDetected] = useState(false);
  
  // Language State
  const [lang, setLang] = useState<'he' | 'en'>('he');

  // Menorah style (remembered between visits)
  const [menorahTheme, setMenorahTheme] = useState<MenorahTheme>(loadSavedTheme);
  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, menorahTheme);
    } catch {
      // ignore
    }
  }, [menorahTheme]);

  const [webglSupported] = useState(isWebGLAvailable);

  // Win music on/off; remembered between visits
  const [musicOn, setMusicOn] = useState(() => {
    try {
      return window.localStorage.getItem('hanukkah-xr-music') !== 'off';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('hanukkah-xr-music', musicOn ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [musicOn]);

  // Show the 3D hand that mirrors the player's hand (hand mode); remembered between visits
  const [showHand, setShowHand] = useState(() => {
    try {
      return window.localStorage.getItem('hanukkah-xr-show-hand') !== 'off';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('hanukkah-xr-show-hand', showHand ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [showHand]);

  // First choice: what to do - light the menorah or eat a sufganiyah (null = not chosen yet)
  const [activity, setActivity] = useState<Activity | null>(null);
  const [bites, setBites] = useState(0);
  // Sufganiyah style: a ready-made one, or the player's own recipe
  const [donutStyle, setDonutStyle] = useState<DonutStyle>(loadDonutStyle);
  const [customRecipe, setCustomRecipe] = useState<DonutRecipe>(loadCustomRecipe);
  const donutRecipe = useMemo(() => recipeFor(donutStyle, customRecipe), [donutStyle, customRecipe]);
  useEffect(() => saveDonutChoice(donutStyle, customRecipe), [donutStyle, customRecipe]);

  // Dwell Duration Settings (in seconds)
  // `?dwell=<seconds>` / `?shamash=<seconds>` set the starting hold times (handy for testing)
  const initialSeconds = (name: string, fallback: number) => {
    const v = Number(new URLSearchParams(window.location.search).get(name));
    return v >= 0.5 && v <= 60 ? v : fallback;
  };
  const [lightingDuration, setLightingDuration] = useState(() => initialSeconds('dwell', 1));
  // Default Shamash duration changed from 3 to 2 seconds
  const [shamashDuration, setShamashDuration] = useState(() => initialSeconds('shamash', 2));

  // Calibration Settings
  const [showHitAreas, setShowHitAreas] = useState(false);
  const [hitAreaOpacity, setHitAreaOpacity] = useState(0.5); // Increased visibility for debug
  const [hitAreaRadius, setHitAreaRadius] = useState(0.25); // Updated default to 0.25
  const [shamashHitY, setShamashHitY] = useState(2.3); // Updated to 2.3 per user request
  const [candleHitHeight, setCandleHitHeight] = useState(2.1); 
  const [dwellHeight, setDwellHeight] = useState(3.8); 
  
  // New State for Timer and Win Condition
  const [gameStartTime, setGameStartTime] = useState<number | null>(null);
  const [isWon, setIsWon] = useState(false);
  const [showTimer, setShowTimer] = useState(true);

  // Initialize checks
  useEffect(() => {
    // Check if browser supports getUserMedia
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      setStep(GameStep.PERMISSION);
    } else {
      alert("Browser does not support camera access. Please try another browser.");
    }
  }, []);

  // Update HTML direction based on language
  useEffect(() => {
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  // Keyboard listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
        // Leave browser shortcuts (Ctrl+R etc.) alone
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key.toLowerCase();
        
        // Number keys 1-8 for candle count
        const num = parseInt(key, 10);
        if (!isNaN(num) && num >= 1 && num <= 8) {
             setTargetCandleCount(num);
             return;
        }

        if (key === 's') {
            setShowTimer(prev => !prev);
        }
        if (key === 'r') {
             handleReset();
        }
        if (key === 'h') {
             setShowHitAreas(prev => !prev);
        }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleStart = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      // Stop the stream immediately, we just wanted permission. 
      // The actual tracker component will start its own stream.
      stream.getTracks().forEach(track => track.stop());

      // Unlock audio while we are still inside the click handler (required on iOS Safari),
      // so the music can start later when the game is won without another tap.
      try {
        const ctx = ThreeAudioContext.getContext() as unknown as globalThis.AudioContext;
        if (ctx.state === 'suspended') void ctx.resume();
      } catch {
        // no Web Audio - the game works without sound
      }

      setPermissionGranted(true);
      setStep(GameStep.PLAYING);
      
      // Start Timer
      setGameStartTime(Date.now());
      setIsWon(false);
    } catch (err) {
      console.error("Camera permission denied:", err);
      alert(lang === 'he' ? "נדרשת גישה למצלמה" : "Camera access required");
    }
  };

  const handleReset = () => {
    setBites(0);
    setGameResetKey(prev => prev + 1);
    setGameStartTime(Date.now());
    setIsWon(false);
    setIsHandDetected(false); // Reset detection status visually until updated by tracker
  };

  // Another menorah style during a game starts a new game (and stops the win music)
  const changeTheme = (theme: MenorahTheme) => {
    setMenorahTheme(theme);
    if (permissionGranted) handleReset();
  };

  // Another sufganiyah: a fresh one if this one was already bitten (or finished)
  const changeDonut = (style: DonutStyle, custom: DonutRecipe) => {
    setDonutStyle(style);
    setCustomRecipe(custom);
  };
  // The look changes at once (so it can be seen), but a sufganiyah that has been bitten is
  // only replaced by a fresh one when the player confirms
  const confirmDonut = () => {
    if (permissionGranted && (bites > 0 || isWon)) handleReset();
  };

  /** Back to the first screen to pick another activity (stops the win music). */
  const handleMenu = () => {
    setPermissionGranted(false); // unmounts the trackers, which releases the camera
    setStep(GameStep.PERMISSION);
    setActivity(null);
    setIsWon(false);
    setIsHandDetected(false);
    setBites(0);
    setGameResetKey(prev => prev + 1);
  };

  const handleWin = useCallback(() => {
    setIsWon(true);
  }, []);

  const toggleDebug = () => {
    setDebugMode(prev => !prev);
  };

  const updateCandleCount = (delta: number) => {
    setTargetCandleCount(prev => {
      const newVal = prev + delta;
      if (newVal < 1) return 1;
      if (newVal > 8) return 8;
      return newVal;
    });
  };

  const updateLightingDuration = (delta: number) => {
    setLightingDuration(prev => Math.max(0.5, Math.min(5, prev + delta)));
  };

  const updateShamashDuration = (delta: number) => {
    setShamashDuration(prev => Math.max(1, Math.min(10, prev + delta)));
  };

  const handleDwellUpdate = useCallback((status: string | null) => {
      // Logic moved to GameLogic (3D text), this is kept for compatibility if needed
  }, []);
  
  const handleHandStatusChange = useCallback((detected: boolean) => {
      setIsHandDetected(detected);
  }, []);

  return (
    <div className={`relative w-full h-full bg-slate-900 overflow-hidden font-sans ${lang === 'he' ? 'rtl' : 'ltr'}`}>
      {/* 3D Scene Layer - Always rendered now so Menorah is visible during loading */}
      <div className="absolute inset-0 z-0">
        {!webglSupported && (
          <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-amber-300 text-lg" dir={lang === 'he' ? 'rtl' : 'ltr'}>
            {lang === 'he'
              ? 'הדפדפן או המכשיר הזה אינו תומך בגרפיקה תלת־ממדית (WebGL). נסו דפדפן עדכני אחר.'
              : 'This browser or device does not support 3D graphics (WebGL). Please try another up-to-date browser.'}
          </div>
        )}
        {webglSupported && <GameScene 
          permissionGranted={permissionGranted} 
          resetKey={gameResetKey} 
          debugMode={debugMode}
          targetCandleCount={targetCandleCount}
          onWin={handleWin}
          lightingDuration={lightingDuration}
          shamashDuration={shamashDuration}
          onDwellUpdate={handleDwellUpdate}
          onHandStatusChange={handleHandStatusChange}
          trackingMode={trackingMode}
          faceSensitivityY={faceSensitivityY}
          theme={menorahTheme}
          activity={activity}
          lang={lang}
          showHand={showHand}
          musicMuted={!musicOn}
          onBiteProgress={setBites}
          donutRecipe={donutRecipe}
          // Calibration Props
          showHitAreas={showHitAreas}
          hitAreaOpacity={hitAreaOpacity}
          hitAreaRadius={hitAreaRadius}
          shamashHitY={shamashHitY}
          candleHitHeight={candleHitHeight}
          dwellHeight={dwellHeight}
        />}
      </div>

      {/* UI Overlay Layer */}
      <div className="absolute inset-0 z-10 pointer-events-none">
        <UIOverlay 
            step={step} 
            onStart={handleStart} 
            onReset={handleReset}
            onToggleDebug={toggleDebug}
            isDebug={debugMode}
            targetCandleCount={targetCandleCount}
            onUpdateCandleCount={updateCandleCount}
            gameStartTime={gameStartTime}
            isWon={isWon}
            lightingDuration={lightingDuration}
            shamashDuration={shamashDuration}
            onUpdateLightingDuration={updateLightingDuration}
            onUpdateShamashDuration={updateShamashDuration}
            showTimer={showTimer}
            dwellStatus={null}
            isHandDetected={isHandDetected}
            lang={lang}
            setLang={setLang}
            trackingMode={trackingMode}
            setTrackingMode={setTrackingMode}
            faceSensitivityY={faceSensitivityY}
            setFaceSensitivityY={setFaceSensitivityY}
            menorahTheme={menorahTheme}
            setMenorahTheme={changeTheme}
            musicOn={musicOn}
            setMusicOn={setMusicOn}
            activity={activity}
            setActivity={setActivity}
            showHand={showHand}
            setShowHand={setShowHand}
            tonightCandle={tonightCandle}
            onMenu={handleMenu}
            bites={bites}
            donutStyle={donutStyle}
            customRecipe={customRecipe}
            onChangeDonut={changeDonut}
            onConfirmDonut={confirmDonut}
            // Calibration Props
            showHitAreas={showHitAreas}
            setShowHitAreas={setShowHitAreas}
            hitAreaOpacity={hitAreaOpacity}
            setHitAreaOpacity={setHitAreaOpacity}
            hitAreaRadius={hitAreaRadius}
            setHitAreaRadius={setHitAreaRadius}
            shamashHitY={shamashHitY}
            setShamashHitY={setShamashHitY}
            candleHitHeight={candleHitHeight}
            setCandleHitHeight={setCandleHitHeight}
            dwellHeight={dwellHeight}
            setDwellHeight={setDwellHeight}
        />
      </div>

    </div>
  );
}