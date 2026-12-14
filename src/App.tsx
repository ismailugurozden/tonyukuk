import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocaleCode } from './localization/locales';
import { DEFAULT_LOADOUTS, PRIMARY_WEAPON_IDS } from './game/weapons';
import { OPERATORS } from './game/operators';
import { SentinelsEngine, type GraphicsSettings } from './game/engine';
import type {
  GameModeId,
  GamePhase,
  HudSnapshot,
  MatchStatsSnapshot,
  OperatorId,
  WeaponId,
  WeaponLoadout,
} from './game/types';
import { TitleOverlay } from './components/TitleOverlay';
import { TacticalHud } from './components/TacticalHud';
import { GunsmithModal } from './components/GunsmithModal';
import { BuyMenuModal } from './components/BuyMenuModal';
import { StatusModal } from './components/StatusModal';

const PREFS_STORAGE_KEY = 'sentinels_tonyukuk_prefs_v1';

interface SavedPrefs {
  locale: LocaleCode;
  operatorId: OperatorId;
  primaryWeapon: WeaponId;
  loadouts: Record<WeaponId, WeaponLoadout>;
  muted: boolean;
  graphicsSettings: GraphicsSettings;
}

const DEFAULT_GRAPHICS: GraphicsSettings = {
  quality: 'ultra',
  renderScale: 1.0,
  volumetrics: true,
};

function loadSavedPrefs(): SavedPrefs {
  const defaults: SavedPrefs = {
    locale: 'tr-TR',
    operatorId: 'borte',
    primaryWeapon: 'mpt76x',
    loadouts: structuredClone(DEFAULT_LOADOUTS),
    muted: false,
    graphicsSettings: { ...DEFAULT_GRAPHICS },
  };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const locale: LocaleCode =
      parsed.locale === 'en-US' || parsed.locale === 'tr-TR' ? parsed.locale : defaults.locale;
    const operatorId: OperatorId =
      parsed.operatorId && parsed.operatorId in OPERATORS
        ? parsed.operatorId
        : defaults.operatorId;
    const primaryWeapon: WeaponId =
      parsed.primaryWeapon && PRIMARY_WEAPON_IDS.includes(parsed.primaryWeapon)
        ? parsed.primaryWeapon
        : defaults.primaryWeapon;
    const mergedLoadouts = structuredClone(DEFAULT_LOADOUTS);
    if (parsed.loadouts && typeof parsed.loadouts === 'object') {
      for (const wId of Object.keys(mergedLoadouts) as WeaponId[]) {
        const saved = parsed.loadouts[wId];
        if (saved && typeof saved === 'object') {
          mergedLoadouts[wId] = { ...mergedLoadouts[wId], ...saved };
        }
      }
    }
    const gfx = parsed.graphicsSettings;
    const graphicsSettings: GraphicsSettings = {
      quality:
        gfx?.quality === 'ultra' || gfx?.quality === 'high' || gfx?.quality === 'balanced'
          ? gfx.quality
          : DEFAULT_GRAPHICS.quality,
      renderScale:
        typeof gfx?.renderScale === 'number' && gfx.renderScale >= 0.7 && gfx.renderScale <= 1.0
          ? gfx.renderScale
          : DEFAULT_GRAPHICS.renderScale,
      volumetrics:
        typeof gfx?.volumetrics === 'boolean' ? gfx.volumetrics : DEFAULT_GRAPHICS.volumetrics,
    };
    return {
      locale,
      operatorId,
      primaryWeapon,
      loadouts: mergedLoadouts,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
      graphicsSettings,
    };
  } catch {
    return defaults;
  }
}

const INITIAL_HUD: HudSnapshot = {
  hp: 100,
  maxHp: 100,
  armor: 50,
  maxArmor: 50,
  armorTier: 2,
  ammo: 30,
  magSize: 30,
  reserve: 120,
  reloading: false,
  reloadProgress: 0,
  weaponId: 'mpt76x',
  activeSlot: 1,
  isAds: false,
  isSilentWalk: false,
  isCrouching: false,
  isSliding: false,
  slideCooldown: 0,
  peekAngle: 0,
  crosshairSpread: 8,
  hitmarkerType: 'none',
  damageFlash: 0,
  damageDirRad: 0,
  damageDirAlpha: 0,
  flashBlind: 0,
  plantProgress: 0,
  plateProgress: 0,
  abilityState: 'ready',
  abilityTimer: 0,
  abilityDuration: 6,
  abilityCooldown: 22,
  smokes: 2,
  flashes: 1,
  plates: 2,
  credits: 3400,
  score: 0,
  scorestreakReady: null,
  playerScore: 0,
  enemyScore: 0,
  targetScore: 4,
  roundNumber: 1,
  roundPhase: 'buy',
  phaseTimer: 8,
  bombTimer: 40,
  bombPlanted: false,
  bombPlantedByPlayer: false,
  hasDefuseKit: false,
  empPhase: 1,
  empRadius: 1600,
  outsideEmp: false,
  damOpened: false,
  powerOut: false,
  powerTimer: 0,
  extractProgress: 0,
  cameraMode: 'fpp',
  pointerLocked: false,
  interactPrompt: null,
  calloutKey: 'MAP_SILK_CITADEL_NAME',
  bannerKey: null,
  playerX: 0,
  playerZ: 28,
  playerYaw: 0,
  radarBlips: [],
  killFeed: [],
  eliminations: 0,
  headshots: 0,
  aliveEnemies: 5,
  shieldHp: 0,
  thermalActive: false,
  uavActive: false,
  bilgeSenseActive: false,
  cloakActive: false,
  fireMode: 'auto',
  holdingBreath: false,
  breathStamina: 1,
  barrelHeat: 0,
  suppression: 0,
  pingHud: {
    active: false,
    kind: 'location',
    xPct: 50,
    yPct: 50,
    distanceMeters: 0,
    inFront: false,
  },
  flashlightOn: false,
  laserOn: false,
  elapsedSec: 0,
  multiKillTier: 'none',
  multiKillTimer: 0,
  pingBearingDeg: null,
};

function parseInitialMode(): GameModeId {
  const params = new URLSearchParams(window.location.search);
  const m = params.get('mode');
  if (m === 'br' || m === 'steppe_br') return 'steppe_br';
  if (m === 'raid' || m === 'raid_6v6') return 'raid_6v6';
  if (m === 'extraction' || m === 'caravan_extraction') return 'caravan_extraction';
  return 'otuken_5v5';
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SentinelsEngine | null>(null);
  const initialPrefsRef = useRef<SavedPrefs | null>(null);
  if (!initialPrefsRef.current) {
    initialPrefsRef.current = loadSavedPrefs();
  }

  const [locale, setLocale] = useState<LocaleCode>(() => initialPrefsRef.current!.locale);
  const [phase, setPhase] = useState<GamePhase>('title');
  const phaseRef = useRef<GamePhase>('title');
  const [mode, setMode] = useState<GameModeId>(() => parseInitialMode());
  const [operatorId, setOperatorId] = useState<OperatorId>(
    () => initialPrefsRef.current!.operatorId
  );
  const [primaryWeapon, setPrimaryWeapon] = useState<WeaponId>(
    () => initialPrefsRef.current!.primaryWeapon
  );
  const [loadouts, setLoadouts] = useState<Record<WeaponId, WeaponLoadout>>(
    () => initialPrefsRef.current!.loadouts
  );
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [matchStats, setMatchStats] = useState<MatchStatsSnapshot | null>(null);
  const [gunsmithOpen, setGunsmithOpen] = useState(false);
  const [buyMenuOpen, setBuyMenuOpen] = useState(false);
  const [muted, setMuted] = useState(() => initialPrefsRef.current!.muted);
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(
    () => initialPrefsRef.current!.graphicsSettings
  );

  // Sync phaseRef for keyboard shortcuts
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Persist user preferences in localStorage
  useEffect(() => {
    try {
      const payload: SavedPrefs = {
        locale,
        operatorId,
        primaryWeapon,
        loadouts,
        muted,
        graphicsSettings,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }, [locale, operatorId, primaryWeapon, loadouts, muted, graphicsSettings]);

  // Mount Three.js engine ONCE in isolated ref container so React HUD never resets WebGL
  useEffect(() => {
    const el = canvasMountRef.current;
    if (!el) return;

    document.body.dataset.state = 'title';
    const initialMode = parseInitialMode();
    const prefs = initialPrefsRef.current!;

    const engine = new SentinelsEngine(el, {
      onHudUpdate: (snap) => setHud(snap),
      onPhaseChange: (nextPhase) => setPhase(nextPhase),
      onMatchEnd: (stats) => setMatchStats(stats),
      onBuyMenuToggle: (open) => setBuyMenuOpen(open),
      // The canvas freezes silently when the GPU backend cannot be rebuilt. Without a
      // reload prompt the only symptom is a dead picture, which reads as a hard crash.
      onDeviceLost: (recovered) => {
        if (!recovered) {
          window.alert(
            'GPU aygiti kaybedildi ve geri yuklenemedi. Sayfayi yenilemeniz gerekiyor.\n\n' +
              'The GPU device was lost and could not be recovered. Please reload the page.'
          );
        }
      },
    });
    engineRef.current = engine;

    // Apply persisted preferences before entering arena
    engine.setMuted(prefs.muted);
    engine.setOperator(prefs.operatorId);
    for (const wId of Object.keys(prefs.loadouts) as WeaponId[]) {
      engine.setLoadout(wId, prefs.loadouts[wId]);
    }
    engine.setPrimaryWeapon(prefs.primaryWeapon);
    engine.setGraphicsSettings(prefs.graphicsSettings);
    engine.setMode(initialMode);

    // Support ?autostart=1 to boot directly into playing state
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startMatch();
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Global keyboard shortcuts for Mute [M] and Gunsmith [U] (safely pauses active combat)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        setMuted((prev) => {
          const next = !prev;
          engineRef.current?.setMuted(next);
          return next;
        });
      } else if (e.code === 'KeyU') {
        setGunsmithOpen((prev) => {
          const next = !prev;
          if (next && phaseRef.current === 'playing') {
            engineRef.current?.pauseGame();
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleToggleLocale = useCallback(() => {
    engineRef.current?.playUiClick();
    setLocale((prev) => (prev === 'tr-TR' ? 'en-US' : 'tr-TR'));
  }, []);

  const handleSelectMode = useCallback((nextMode: GameModeId) => {
    engineRef.current?.playUiClick();
    setMode(nextMode);
    engineRef.current?.setMode(nextMode);
  }, []);

  const handleSelectOperator = useCallback((nextOp: OperatorId) => {
    engineRef.current?.playUiClick();
    setOperatorId(nextOp);
    engineRef.current?.setOperator(nextOp);
  }, []);

  const handleSelectWeapon = useCallback((nextWeapon: WeaponId) => {
    engineRef.current?.playUiClick();
    setPrimaryWeapon(nextWeapon);
    engineRef.current?.setPrimaryWeapon(nextWeapon);
  }, []);

  const handleUpdateLoadout = useCallback((wId: WeaponId, next: WeaponLoadout) => {
    engineRef.current?.playUiClick();
    setLoadouts((prev) => ({ ...prev, [wId]: next }));
    engineRef.current?.setLoadout(wId, next);
  }, []);

  const handleDeploy = useCallback(() => {
    setGunsmithOpen(false);
    setBuyMenuOpen(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.startMatch();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleResume = useCallback(() => {
    setGunsmithOpen(false);
    engineRef.current?.resumeGame();
  }, []);

  const handleReturnTitle = useCallback(() => {
    setGunsmithOpen(false);
    setBuyMenuOpen(false);
    engineRef.current?.returnToTitle();
  }, []);

  const handleOpenBuyMenu = useCallback(() => {
    setBuyMenuOpen(true);
    engineRef.current?.setBuyMenuOpen(true);
  }, []);

  const handleCloseBuyMenu = useCallback(() => {
    setBuyMenuOpen(false);
    engineRef.current?.setBuyMenuOpen(false);
  }, []);

  const handlePurchase = useCallback((itemId: string) => {
    const ok = engineRef.current?.purchaseItem(itemId);
    if (ok && ['mpt76x', 'ak38', 'kirgiz9', 'bora338', 'turan12'].includes(itemId)) {
      setPrimaryWeapon(itemId as WeaponId);
    }
  }, []);

  const handleUpdateGraphics = useCallback((partial: Partial<GraphicsSettings>) => {
    setGraphicsSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.setGraphicsSettings(next);
      return next;
    });
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#080b0f]">
      {/* Isolated WebGL Viewport Container */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-viewport"
        className="w-full h-full"
      />

      {/* Title Screen Shell */}
      {phase === 'title' && (
        <TitleOverlay
          locale={locale}
          onToggleLocale={handleToggleLocale}
          selectedMode={mode}
          onSelectMode={handleSelectMode}
          selectedOperator={operatorId}
          onSelectOperator={handleSelectOperator}
          selectedWeapon={primaryWeapon}
          onSelectWeapon={handleSelectWeapon}
          onDeploy={handleDeploy}
          onOpenGunsmith={() => setGunsmithOpen(true)}
          muted={muted}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Active Gameplay HUD */}
      {phase === 'playing' && (
        <TacticalHud
          hud={hud}
          locale={locale}
          mode={mode}
          operatorId={operatorId}
          muted={muted}
          onToggleMute={handleToggleMute}
          onTogglePause={handlePause}
          onOpenGunsmith={() => {
            engineRef.current?.pauseGame();
            setGunsmithOpen(true);
          }}
          onOpenBuyMenu={handleOpenBuyMenu}
          onToggleLocale={handleToggleLocale}
        />
      )}

      {/* 5v5 Tactical Buy Menu Modal */}
      {phase === 'playing' && buyMenuOpen && (
        <BuyMenuModal
          locale={locale}
          credits={hud.credits}
          activePrimary={primaryWeapon}
          armorTier={hud.armorTier}
          hasDefuseKit={hud.hasDefuseKit}
          smokes={hud.smokes}
          flashes={hud.flashes}
          onBuy={handlePurchase}
          onClose={handleCloseBuyMenu}
        />
      )}

      {/* Pause / Victory / Defeat Modal */}
      <StatusModal
        phase={phase}
        locale={locale}
        stats={matchStats}
        graphicsSettings={graphicsSettings}
        onUpdateGraphics={handleUpdateGraphics}
        onResume={handleResume}
        onRestart={handleDeploy}
        onOpenGunsmith={() => setGunsmithOpen(true)}
        onReturnTitle={handleReturnTitle}
      />

      {/* 5-Slot Gunsmith Workbench Modal */}
      {gunsmithOpen && (
        <GunsmithModal
          locale={locale}
          weaponId={primaryWeapon}
          loadouts={loadouts}
          onSelectWeapon={handleSelectWeapon}
          onUpdateLoadout={handleUpdateLoadout}
          onClose={() => setGunsmithOpen(false)}
        />
      )}
    </main>
  );
}
