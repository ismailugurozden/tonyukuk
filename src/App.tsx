import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { LocaleCode } from './localization/locales';
import { DEFAULT_LOADOUTS, PRIMARY_WEAPON_IDS } from './game/weapons';
import { OPERATORS } from './game/operators';
import { SentinelsEngine, type GraphicsSettings } from './game/engine';
import {
  DEFAULT_COMBAT_SETTINGS,
  sanitizeCombatSettings,
  type PlayerCombatSettings,
} from './game/playerSettings';
import {
  applyMatchToCareer,
  createEmptyCareerProfile,
  loadCareerProfile,
  saveCareerProfile,
  type CareerProfile,
  type MatchXpBreakdown,
} from './game/careerStats';
import {
  loadWeaponSkins,
  saveWeaponSkins,
  type WeaponSkinId,
} from './game/weaponSkins';
import type {
  GameModeId,
  GamePhase,
  HudSnapshot,
  MatchStatsSnapshot,
  OperatorId,
  WeaponId,
  WeaponLoadout,
} from './game/types';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { TitleOverlay } from './components/TitleOverlay';
import { TacticalHud } from './components/TacticalHud';
import { OfflineIndicator } from './components/OfflineIndicator';

const GunsmithModal = lazy(() =>
  import('./components/GunsmithModal').then((m) => ({ default: m.GunsmithModal }))
);
const BuyMenuModal = lazy(() =>
  import('./components/BuyMenuModal').then((m) => ({ default: m.BuyMenuModal }))
);
const StatusModal = lazy(() =>
  import('./components/StatusModal').then((m) => ({ default: m.StatusModal }))
);
const PublicLobbyModal = lazy(() =>
  import('./components/PublicLobbyModal').then((m) => ({ default: m.PublicLobbyModal }))
);
const LeaderboardModal = lazy(() =>
  import('./components/LeaderboardModal').then((m) => ({ default: m.LeaderboardModal }))
);
const MobilePlanModal = lazy(() =>
  import('./components/MobilePlanModal').then((m) => ({ default: m.MobilePlanModal }))
);
const MobileTouchHud = lazy(() =>
  import('./components/MobileTouchHud').then((m) => ({ default: m.MobileTouchHud }))
);
import {
  loadMobileControlPrefs,
  saveMobileControlPrefs,
  sanitizeMobileControlPrefs,
  type MobileControlPrefs,
  type MobileTouchAction,
} from './game/mobileControls';
import {
  computeGamepadLookDelta,
  evaluateStandardGamepadFrame,
  pulseGamepadRumble,
} from './game/gamepadController';
import { auth } from './services/firebase';
import {
  deleteCloudAccountAndData,
  fetchCloudPlayerProfile,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  syncCloudProfileAndLeaderboard,
} from './services/cloudProfile';
import { MultiplayerClient } from './services/multiplayerClient';
import { mergeGuestAndCloudCareer } from './game/rankedLeague';
import {
  sanitizeCallsign,
  type LobbyStatePayload,
  type MatchSettledPayload,
} from './game/multiplayerProtocol';

const CALLSIGN_STORAGE_KEY = 'sentinels_tonyukuk_callsign_v1';

function loadSavedCallsign(): string {
  try {
    if (typeof window === 'undefined') return 'FEDAI-01';
    const raw = window.localStorage.getItem(CALLSIGN_STORAGE_KEY);
    return sanitizeCallsign(raw, 'FEDAI-01');
  } catch {
    return 'FEDAI-01';
  }
}

const PREFS_STORAGE_KEY = 'sentinels_tonyukuk_prefs_v1';

interface SavedPrefs {
  locale: LocaleCode;
  operatorId: OperatorId;
  primaryWeapon: WeaponId;
  loadouts: Record<WeaponId, WeaponLoadout>;
  muted: boolean;
  graphicsSettings: GraphicsSettings;
  combatSettings: PlayerCombatSettings;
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
    combatSettings: { ...DEFAULT_COMBAT_SETTINGS },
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
      combatSettings: sanitizeCombatSettings(parsed.combatSettings),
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
  const modeRef = useRef<GameModeId>(mode);
  const [operatorId, setOperatorId] = useState<OperatorId>(
    () => initialPrefsRef.current!.operatorId
  );
  const [primaryWeapon, setPrimaryWeapon] = useState<WeaponId>(
    () => initialPrefsRef.current!.primaryWeapon
  );
  const primaryWeaponRef = useRef<WeaponId>(primaryWeapon);
  const [matchPrimaryWeapon, setMatchPrimaryWeapon] = useState<WeaponId>(
    () => initialPrefsRef.current!.primaryWeapon
  );
  const [loadouts, setLoadouts] = useState<Record<WeaponId, WeaponLoadout>>(
    () => initialPrefsRef.current!.loadouts
  );
  const [weaponSkins, setWeaponSkins] = useState<Record<WeaponId, WeaponSkinId>>(() =>
    loadWeaponSkins()
  );
  const weaponSkinsRef = useRef<Record<WeaponId, WeaponSkinId>>(weaponSkins);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [matchStats, setMatchStats] = useState<MatchStatsSnapshot | null>(null);
  const [gunsmithOpen, setGunsmithOpen] = useState(false);
  const gunsmithAutoPausedRef = useRef(false);
  const [buyMenuOpen, setBuyMenuOpen] = useState(false);
  const [deviceLostNotice, setDeviceLostNotice] = useState(false);
  const [muted, setMuted] = useState(() => initialPrefsRef.current!.muted);
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(
    () => initialPrefsRef.current!.graphicsSettings
  );
  const [combatSettings, setCombatSettings] = useState<PlayerCombatSettings>(
    () => initialPrefsRef.current!.combatSettings
  );
  const [careerProfile, setCareerProfile] = useState<CareerProfile>(() => loadCareerProfile());
  const careerProfileRef = useRef<CareerProfile>(careerProfile);
  const [lastMatchXp, setLastMatchXp] = useState<MatchXpBreakdown | null>(null);

  // Guest-first Callsign + Optional Firebase Cloud Account + Ranked Leaderboard state
  const [callsign, setCallsign] = useState<string>(() => loadSavedCallsign());
  const callsignRef = useRef<string>(callsign);
  const [cloudUser, setCloudUser] = useState<{ uid: string; displayName: string | null } | null>(null);
  const cloudUserRef = useRef<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [mobilePlanOpen, setMobilePlanOpen] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('mobileplan') === '1';
    } catch {
      return false;
    }
  });
  const [gamepadConnected, setGamepadConnected] = useState(false);
  const [mobileControlPrefs, setMobileControlPrefs] = useState<MobileControlPrefs>(() => {
    const loaded = loadMobileControlPrefs();
    try {
      const touchParam = new URLSearchParams(window.location.search).get('touch');
      if (touchParam === '1') return { ...loaded, touchHudEnabled: true };
      if (touchParam === '0') return { ...loaded, touchHudEnabled: false };
    } catch {
      // Ignore query parsing error
    }
    return loaded;
  });

  // Real-time Public Online Matchmaking & Live Multiplayer state
  const [lobbyModalOpen, setLobbyModalOpen] = useState(false);
  const [mpConnected, setMpConnected] = useState(false);
  const [mpRttMs, setMpRttMs] = useState<number | null>(null);
  const [mpClientId, setMpClientId] = useState<string | null>(null);
  const mpClientIdRef = useRef<string | null>(null);
  const [activeLobby, setActiveLobby] = useState<LobbyStatePayload | null>(null);
  const activeLobbyRef = useRef<LobbyStatePayload | null>(null);
  const [inOnlineMatch, setInOnlineMatch] = useState(false);
  const inOnlineMatchRef = useRef(false);
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const settledMatchIdsRef = useRef<Set<string>>(new Set());
  const cloudSyncTimerRef = useRef<number | null>(null);
  const operatorIdRef = useRef<OperatorId>(operatorId);

  // Sync refs for keyboard shortcuts and engine callbacks
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    primaryWeaponRef.current = primaryWeapon;
  }, [primaryWeapon]);

  useEffect(() => {
    careerProfileRef.current = careerProfile;
  }, [careerProfile]);

  useEffect(() => {
    operatorIdRef.current = operatorId;
  }, [operatorId]);

  useEffect(() => {
    callsignRef.current = callsign;
    try {
      window.localStorage.setItem(CALLSIGN_STORAGE_KEY, sanitizeCallsign(callsign, 'FEDAI-01'));
    } catch {
      // Ignore storage quota errors
    }
  }, [callsign]);

  useEffect(() => {
    activeLobbyRef.current = activeLobby;
  }, [activeLobby]);

  useEffect(() => {
    inOnlineMatchRef.current = inOnlineMatch;
  }, [inOnlineMatch]);

  useEffect(() => {
    weaponSkinsRef.current = weaponSkins;
    saveWeaponSkins(weaponSkins);
  }, [weaponSkins]);

  useEffect(() => {
    engineRef.current?.setAdaptiveMobileDrs(mobileControlPrefs.touchHudEnabled);
  }, [mobileControlPrefs.touchHudEnabled]);

  // Debounced optional cloud profile & ranked leaderboard sync (never writes on ticks/keystrokes)
  const scheduleCloudSync = useCallback(() => {
    const user = cloudUserRef.current;
    if (!user || !user.emailVerified) return;
    if (cloudSyncTimerRef.current !== null) {
      window.clearTimeout(cloudSyncTimerRef.current);
    }
    cloudSyncTimerRef.current = window.setTimeout(() => {
      cloudSyncTimerRef.current = null;
      const u = cloudUserRef.current;
      if (!u || !u.emailVerified) return;
      void syncCloudProfileAndLeaderboard({
        uid: u.uid,
        callsign: sanitizeCallsign(callsignRef.current, sanitizeCallsign(u.displayName, 'FEDAI-01')),
        career: careerProfileRef.current,
        preferredOperator: operatorIdRef.current,
        preferredWeapon: primaryWeaponRef.current,
        weaponSkins: weaponSkinsRef.current,
      }).catch(() => {
        // Error already logged by handleFirestoreError
      });
    }, 1500);
  }, []);

  // Optional Firebase Auth readiness gate + lossless Guest -> Cloud merge
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      cloudUserRef.current = user;
      setAuthReady(true);
      if (!user) {
        setCloudUser(null);
        return;
      }
      setCloudUser({ uid: user.uid, displayName: user.displayName });

      try {
        const cloudDoc = await fetchCloudPlayerProfile(user.uid);
        if (cloudDoc) {
          const mergedCareer = mergeGuestAndCloudCareer(careerProfileRef.current, {
            xp: cloudDoc.xp,
            rankedPoints: cloudDoc.rankedPoints,
            matchesPlayed: cloudDoc.matchesPlayed,
            matchesWon: cloudDoc.matchesWon,
            totalElims: cloudDoc.totalElims,
            totalHeadshots: cloudDoc.totalHeadshots,
          });
          careerProfileRef.current = mergedCareer;
          setCareerProfile(mergedCareer);
          saveCareerProfile(mergedCareer);

          const safeName = sanitizeCallsign(cloudDoc.callsign, callsignRef.current);
          setCallsign(safeName);

          // Apply cloud skins without losing locally chosen overrides
          setWeaponSkins((prev) => {
            const next = { ...cloudDoc.weaponSkins, ...prev };
            for (const wId of Object.keys(next) as WeaponId[]) {
              engineRef.current?.setWeaponSkin(wId, next[wId]);
            }
            return next;
          });
        } else if (user.displayName) {
          setCallsign(sanitizeCallsign(user.displayName, callsignRef.current));
        }

        if (user.emailVerified) {
          scheduleCloudSync();
        }
      } catch {
        // Keep local guest state smoothly if Firestore is temporarily unreachable
      }
    });
    return () => {
      unsub();
      if (cloudSyncTimerRef.current !== null) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
    };
  }, [scheduleCloudSync]);

  // Debounced cloud sync whenever skins, operator, or primary weapon change while signed in
  useEffect(() => {
    if (!authReady || !cloudUser) return;
    scheduleCloudSync();
  }, [authReady, cloudUser, weaponSkins, operatorId, primaryWeapon, scheduleCloudSync]);

  // Real-time WebSocket Multiplayer client lifecycle
  useEffect(() => {
    const client = new MultiplayerClient({
      onConnectionChange: (connected, rtt) => {
        setMpConnected(connected);
        setMpRttMs(rtt);
      },
      onWelcome: (id) => {
        mpClientIdRef.current = id;
        setMpClientId(id);
      },
      onLobbyState: (lobby) => {
        setActiveLobby(lobby);
        if (!lobby) {
          setInOnlineMatch(false);
          engineRef.current?.clearRemotePlayers();
          return;
        }
        const local = lobby.players.find((p) => p.id === mpClientIdRef.current);
        if (local && lobby.status === 'in_match') {
          engineRef.current?.syncRemotePlayers(mpClientIdRef.current, local.team, lobby.players);
        }
      },
      onSnapshot: (players) => {
        const localId = mpClientIdRef.current;
        const local = players.find((p) => p.id === localId);
        if (local && inOnlineMatchRef.current) {
          engineRef.current?.syncRemotePlayers(localId, local.team, players);
        }
      },
      onMatchSettled: (settled: MatchSettledPayload) => {
        if (!settled.matchId || settledMatchIdsRef.current.has(settled.matchId)) return;
        settledMatchIdsRef.current.add(settled.matchId);
        const cur = careerProfileRef.current;
        const nextProfile = {
          ...cur,
          xp: Math.max(0, Math.min(10_000_000, cur.xp + Math.max(0, settled.xpAward))),
          rankedPoints: Math.max(0, Math.min(9999, Math.round((cur.rankedPoints ?? 1000) + settled.rpDelta))),
          matchesPlayed: cur.matchesPlayed + 1,
          matchesWon: cur.matchesWon + (settled.victory ? 1 : 0),
          totalElims: cur.totalElims + Math.max(0, settled.kills),
          totalHeadshots: cur.totalHeadshots + Math.max(0, Math.min(settled.kills, settled.headshots)),
        };
        careerProfileRef.current = nextProfile;
        setCareerProfile(nextProfile);
        setLastMatchXp({
          totalXp: settled.xpAward,
          elimXp: settled.kills * 65,
          headshotXp: settled.headshots * 40,
          victoryXp: settled.victory ? 250 : 75,
          newBestScore: false,
        });
        saveCareerProfile(nextProfile);
        scheduleCloudSync();
      },
      onCombatFire: (shooterId) => {
        if (inOnlineMatchRef.current) {
          engineRef.current?.triggerRemotePlayerFire(shooterId);
        }
      },
      onCombatHit: (hit) => {
        if (!inOnlineMatchRef.current) return;
        if (hit.targetId === mpClientIdRef.current) {
          engineRef.current?.applyMultiplayerServerHit(
            hit.remainingHp,
            hit.remainingArmor,
            hit.isHeadshot
          );
        } else if (hit.attackerId === mpClientIdRef.current) {
          engineRef.current?.confirmMultiplayerHit(hit.isHeadshot);
        }
      },
      onCombatElim: (ev) => {
        if (inOnlineMatchRef.current) {
          engineRef.current?.pushMultiplayerElim({
            killer: ev.attackerCallsign,
            victim: ev.targetCallsign,
            weaponId: ev.weaponId,
            headshot: ev.isHeadshot,
            isPlayerKiller: ev.attackerId === mpClientIdRef.current,
          });
        }
      },
      onCombatRespawn: (ev) => {
        if (inOnlineMatchRef.current && ev.playerId === mpClientIdRef.current) {
          engineRef.current?.applyMultiplayerRespawn(ev.x, ev.y, ev.z, ev.hp, ev.armor);
        }
      },
      onChat: (entry) => {
        setActiveLobby((prev) => {
          if (!prev) return prev;
          if (prev.chat.some((c) => c.id === entry.id)) return prev;
          return { ...prev, chat: [...prev.chat.slice(-24), entry] };
        });
      },
    });
    mpClientRef.current = client;
    return () => {
      client.dispose();
      mpClientRef.current = null;
    };
  }, [scheduleCloudSync]);

  // Push local player pose at 20Hz while playing inside an active public online match
  useEffect(() => {
    if (!inOnlineMatch || phase !== 'playing') {
      engineRef.current?.setMultiplayerCallbacks(null);
      return;
    }

    engineRef.current?.setMultiplayerCallbacks({
      onFire: (wId) => {
        mpClientRef.current?.sendFire(wId);
      },
      onHitClaim: (targetId, wId, isHeadshot, aimDir) => {
        mpClientRef.current?.sendHitClaim(targetId, wId, isHeadshot, aimDir);
      },
    });

    const poseTimer = window.setInterval(() => {
      const eng = engineRef.current;
      const client = mpClientRef.current;
      if (!eng || !client || !client.isConnected()) return;
      client.sendPose(eng.getLocalMultiplayerPose());
    }, 50);

    return () => {
      window.clearInterval(poseTimer);
      engineRef.current?.setMultiplayerCallbacks(null);
    };
  }, [inOnlineMatch, phase]);

  // Hardware Gamepad (Backbone One / DualSense / Xbox) connection detection & live 60/120Hz polling
  useEffect(() => {
    const refreshGamepadState = () => {
      const pads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? Array.from(navigator.getGamepads()).filter(Boolean)
        : [];
      setGamepadConnected(pads.length > 0);
    };
    refreshGamepadState();
    window.addEventListener('gamepadconnected', refreshGamepadState);
    window.addEventListener('gamepaddisconnected', refreshGamepadState);
    return () => {
      window.removeEventListener('gamepadconnected', refreshGamepadState);
      window.removeEventListener('gamepaddisconnected', refreshGamepadState);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'playing' || !gamepadConnected || buyMenuOpen || gunsmithOpen) return;
    let rafId = 0;
    let prevPressed: boolean[] = [];
    let lastTime = performance.now();
    let wasFiring = false;
    let wasAds = false;

    const tickGamepad = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      const activePad = Array.from(pads).find((p) => p && p.connected);
      const eng = engineRef.current;

      if (activePad && eng) {
        const { state, nextPressed } = evaluateStandardGamepadFrame(
          activePad.axes,
          activePad.buttons,
          prevPressed
        );
        prevPressed = nextPressed;

        eng.setTouchMove(state.moveRight, state.moveForward);
        if (state.ads !== wasAds) {
          wasAds = state.ads;
          eng.setTouchAds(state.ads);
        }
        if (state.firing !== wasFiring) {
          wasFiring = state.firing;
          eng.setTouchFire(state.firing);
          if (state.firing && mobileControlPrefs.hapticsEnabled) {
            pulseGamepadRumble(0.55, 0.35, 45);
          }
        }
        for (const action of state.triggeredActions) {
          eng.triggerTouchAction(action);
        }

        const look = computeGamepadLookDelta(
          { x: activePad.axes[2] ?? 0, y: activePad.axes[3] ?? 0 },
          {
            curve: 'dynamic_s_curve',
            isAds: state.ads,
            sensitivity: mobileControlPrefs.touchSensitivity,
            dtSec,
          }
        );
        if (look.dYaw !== 0 || look.dPitch !== 0) {
          eng.applyGyroDelta(look.dYaw, look.dPitch);
        }
      }
      rafId = window.requestAnimationFrame(tickGamepad);
    };

    rafId = window.requestAnimationFrame(tickGamepad);
    return () => {
      window.cancelAnimationFrame(rafId);
      engineRef.current?.setTouchMove(0, 0);
      engineRef.current?.setTouchFire(false);
      engineRef.current?.setTouchAds(false);
    };
  }, [
    phase,
    gamepadConnected,
    buyMenuOpen,
    gunsmithOpen,
    mobileControlPrefs.touchSensitivity,
    mobileControlPrefs.hapticsEnabled,
  ]);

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
        combatSettings,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }, [locale, operatorId, primaryWeapon, loadouts, muted, graphicsSettings, combatSettings]);

  // Mount Three.js engine ONCE in isolated ref container so React HUD never resets WebGL
  useEffect(() => {
    const el = canvasMountRef.current;
    if (!el) return;

    document.body.dataset.state = 'title';
    const initialMode = parseInitialMode();
    const prefs = initialPrefsRef.current!;

    const engine = new SentinelsEngine(el, {
      onHudUpdate: (snap) => {
        setHud(snap);
        if (snap.activeSlot === 1 && PRIMARY_WEAPON_IDS.includes(snap.weaponId)) {
          setMatchPrimaryWeapon((prev) => (prev === snap.weaponId ? prev : snap.weaponId));
          if (modeRef.current !== 'otuken_5v5') {
            setPrimaryWeapon((prev) => (prev === snap.weaponId ? prev : snap.weaponId));
          }
        }
      },
      onPhaseChange: (nextPhase) => {
        setPhase(nextPhase);
        if (nextPhase === 'playing' || nextPhase === 'title' || nextPhase === 'gameover') {
          gunsmithAutoPausedRef.current = false;
          setGunsmithOpen(false);
        }
      },
      onMatchEnd: (stats) => {
        setMatchStats(stats);
        if (inOnlineMatchRef.current) {
          // Competitive online XP & Ranked Points must come strictly from a server-signed receipt
          void mpClientRef.current
            ?.claimOnlineMatchProgression(cloudUserRef.current?.uid)
            .then((settled) => {
              if (!settled || settledMatchIdsRef.current.has(settled.matchId)) return;
              settledMatchIdsRef.current.add(settled.matchId);
              const cur = careerProfileRef.current;
              const nextProfile = {
                ...cur,
                xp: Math.max(0, Math.min(10_000_000, cur.xp + Math.max(0, settled.xpAward))),
                rankedPoints: Math.max(
                  0,
                  Math.min(9999, Math.round((cur.rankedPoints ?? 1000) + settled.rpDelta))
                ),
                matchesPlayed: cur.matchesPlayed + 1,
                matchesWon: cur.matchesWon + (settled.victory ? 1 : 0),
                totalElims: cur.totalElims + Math.max(0, settled.kills),
                totalHeadshots:
                  cur.totalHeadshots + Math.max(0, Math.min(settled.kills, settled.headshots)),
              };
              careerProfileRef.current = nextProfile;
              setCareerProfile(nextProfile);
              setLastMatchXp({
                totalXp: settled.xpAward,
                elimXp: settled.kills * 65,
                headshotXp: settled.headshots * 40,
                victoryXp: settled.victory ? 250 : 75,
                newBestScore: false,
              });
              saveCareerProfile(nextProfile);
              scheduleCloudSync();
            });
          return;
        }
        // Offline solo bot drills grant practice XP only (never competitive Ranked Points)
        const { nextProfile, breakdown } = applyMatchToCareer(
          careerProfileRef.current,
          stats,
          0
        );
        careerProfileRef.current = nextProfile;
        setCareerProfile(nextProfile);
        setLastMatchXp(breakdown);
        saveCareerProfile(nextProfile);
        scheduleCloudSync();
      },
      onBuyMenuToggle: (open) => setBuyMenuOpen(open),
      // The canvas freezes silently when the GPU backend cannot be rebuilt. Without a
      // reload prompt the only symptom is a dead picture, which reads as a hard crash.
      onDeviceLost: (recovered) => {
        if (!recovered) {
          setDeviceLostNotice(true);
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
    const initialSkins = weaponSkinsRef.current;
    for (const wId of Object.keys(initialSkins) as WeaponId[]) {
      engine.setWeaponSkin(wId, initialSkins[wId]);
    }
    engine.setPrimaryWeapon(prefs.primaryWeapon);
    engine.setGraphicsSettings(prefs.graphicsSettings);
    engine.setCombatSettings(prefs.combatSettings);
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
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'KeyM') {
        setMuted((prev) => {
          const next = !prev;
          engineRef.current?.setMuted(next);
          return next;
        });
      } else if (e.code === 'KeyU') {
        if (phaseRef.current === 'gameover') return;
        setGunsmithOpen((prev) => {
          if (!prev && document.querySelector('[data-modal="true"]') !== null) {
            return prev;
          }
          const next = !prev;
          if (next && phaseRef.current === 'playing') {
            gunsmithAutoPausedRef.current = true;
            engineRef.current?.pauseGame();
          } else if (!next && gunsmithAutoPausedRef.current && phaseRef.current === 'paused') {
            gunsmithAutoPausedRef.current = false;
            engineRef.current?.resumeGame();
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
    if (phaseRef.current !== 'title' && mode === 'otuken_5v5') {
      return;
    }
    engineRef.current?.playUiClick();
    setPrimaryWeapon(nextWeapon);
    setMatchPrimaryWeapon(nextWeapon);
    engineRef.current?.setPrimaryWeapon(nextWeapon);
  }, [mode]);

  const handleUpdateLoadout = useCallback((wId: WeaponId, next: WeaponLoadout) => {
    engineRef.current?.playUiClick();
    setLoadouts((prev) => ({ ...prev, [wId]: next }));
    engineRef.current?.setLoadout(wId, next);
  }, []);

  const handleSelectSkin = useCallback((wId: WeaponId, skinId: WeaponSkinId) => {
    engineRef.current?.playUiClick();
    setWeaponSkins((prev) => ({ ...prev, [wId]: skinId }));
    engineRef.current?.setWeaponSkin(wId, skinId);
  }, []);

  const handleDeploy = useCallback(() => {
    setGunsmithOpen(false);
    setBuyMenuOpen(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (modeRef.current === 'otuken_5v5') {
      setMatchPrimaryWeapon('mpt76x');
    } else {
      setMatchPrimaryWeapon(primaryWeaponRef.current);
      engineRef.current?.setPrimaryWeapon(primaryWeaponRef.current);
    }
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
    setInOnlineMatch(false);
    mpClientRef.current?.leaveLobby();
    engineRef.current?.clearRemotePlayers();
    setMatchPrimaryWeapon(primaryWeaponRef.current);
    engineRef.current?.setPrimaryWeapon(primaryWeaponRef.current);
    engineRef.current?.returnToTitle();
  }, []);

  const handleSignInCloud = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogleCloud();
    } catch {
      // User closed popup or cancelled sign-in — keep guest session active
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutGoogleCloud();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleDeleteCloudAccount = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return { ok: false };
    setAuthBusy(true);
    try {
      const res = await deleteCloudAccountAndData(uid);
      if (res.ok) {
        const empty = createEmptyCareerProfile();
        careerProfileRef.current = empty;
        setCareerProfile(empty);
        saveCareerProfile(empty);
        setCallsign('FEDAI-01');
      }
      return res;
    } catch {
      return { ok: false };
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleOpenQuickMatch = useCallback(() => {
    engineRef.current?.playUiClick();
    mpClientRef.current?.connect();
    setLobbyModalOpen(true);
  }, []);

  const handleQuickMatch = useCallback((targetMode: GameModeId) => {
    engineRef.current?.playUiClick();
    setMode(targetMode);
    engineRef.current?.setMode(targetMode);
    const activeWpn = primaryWeaponRef.current;
    mpClientRef.current?.quickMatch({
      mode: targetMode,
      callsign: sanitizeCallsign(callsignRef.current, 'FEDAI-01'),
      operatorId: operatorIdRef.current,
      weaponId: activeWpn,
      skinId: weaponSkinsRef.current[activeWpn] ?? 'otuken_steel',
      rankedPoints: careerProfileRef.current.rankedPoints ?? 1000,
    });
  }, []);

  const handleJoinPublicLobby = useCallback((lobbyId: string) => {
    engineRef.current?.playUiClick();
    const activeWpn = primaryWeaponRef.current;
    mpClientRef.current?.joinLobby(lobbyId, {
      mode: modeRef.current,
      callsign: sanitizeCallsign(callsignRef.current, 'FEDAI-01'),
      operatorId: operatorIdRef.current,
      weaponId: activeWpn,
      skinId: weaponSkinsRef.current[activeWpn] ?? 'otuken_steel',
      rankedPoints: careerProfileRef.current.rankedPoints ?? 1000,
    });
  }, []);

  const handleDeployOnline = useCallback(() => {
    const lobby = activeLobbyRef.current;
    if (!lobby) return;
    setLobbyModalOpen(false);
    setMode(lobby.mode);
    engineRef.current?.setMode(lobby.mode);
    mpClientRef.current?.startMatch();
    setInOnlineMatch(true);
    const local = lobby.players.find((p) => p.id === mpClientIdRef.current);
    if (local) {
      engineRef.current?.syncRemotePlayers(mpClientIdRef.current, local.team, lobby.players);
    }
    handleDeploy();
    if (local) {
      engineRef.current?.applyMultiplayerRespawn(local.x, local.y, local.z, local.hp, local.armor);
    }
  }, [handleDeploy]);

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
    if (ok && PRIMARY_WEAPON_IDS.includes(itemId as WeaponId)) {
      setMatchPrimaryWeapon(itemId as WeaponId);
    }
  }, []);

  const handleUpdateGraphics = useCallback((partial: Partial<GraphicsSettings>) => {
    setGraphicsSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.setGraphicsSettings(next);
      return next;
    });
  }, []);

  const handleUpdateCombatSettings = useCallback((partial: Partial<PlayerCombatSettings>) => {
    engineRef.current?.playUiClick();
    setCombatSettings((prev) => {
      const next = sanitizeCombatSettings({ ...prev, ...partial });
      engineRef.current?.setCombatSettings(next);
      return next;
    });
  }, []);

  const handleUpdateMobileControlPrefs = useCallback((partial: Partial<MobileControlPrefs>) => {
    setMobileControlPrefs((prev) => {
      const next = sanitizeMobileControlPrefs({ ...prev, ...partial });
      saveMobileControlPrefs(next);
      return next;
    });
  }, []);

  const handleToggleTouchHud = useCallback(() => {
    engineRef.current?.playUiClick();
    setMobileControlPrefs((prev) => {
      const next = sanitizeMobileControlPrefs({ ...prev, touchHudEnabled: !prev.touchHudEnabled });
      saveMobileControlPrefs(next);
      return next;
    });
  }, []);

  const handleTouchMove = useCallback((right: number, forward: number) => {
    engineRef.current?.setTouchMove(right, forward);
  }, []);

  const handleTouchLookDelta = useCallback(
    (dxPx: number, dyPx: number) => {
      engineRef.current?.applyTouchLook(dxPx, dyPx, mobileControlPrefs.touchSensitivity);
    },
    [mobileControlPrefs.touchSensitivity]
  );

  const handleGyroDelta = useCallback((dYawRad: number, dPitchRad: number) => {
    engineRef.current?.applyGyroDelta(dYawRad, dPitchRad);
  }, []);

  const handleTouchFireChange = useCallback((active: boolean) => {
    engineRef.current?.setTouchFire(active);
  }, []);

  const handleTouchAdsChange = useCallback((active: boolean) => {
    engineRef.current?.setTouchAds(active);
  }, []);

  const handleTouchAction = useCallback((action: MobileTouchAction) => {
    engineRef.current?.triggerTouchAction(action);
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
          onDeploy={() => {
            setInOnlineMatch(false);
            engineRef.current?.clearRemotePlayers();
            handleDeploy();
          }}
          onOpenGunsmith={() => setGunsmithOpen(true)}
          onOpenQuickMatch={handleOpenQuickMatch}
          onOpenLeaderboard={() => {
            engineRef.current?.playUiClick();
            setLeaderboardOpen(true);
          }}
          onOpenMobilePlan={() => {
            engineRef.current?.playUiClick();
            setMobilePlanOpen(true);
          }}
          touchHudEnabled={mobileControlPrefs.touchHudEnabled}
          onToggleTouchHud={handleToggleTouchHud}
          cloudUser={cloudUser}
          authBusy={authBusy}
          onSignInCloud={() => void handleSignInCloud()}
          muted={muted}
          onToggleMute={handleToggleMute}
          careerProfile={careerProfile}
          combatSettings={combatSettings}
          onUpdateCombatSettings={handleUpdateCombatSettings}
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
          touchHudEnabled={mobileControlPrefs.touchHudEnabled}
          onToggleTouchHud={handleToggleTouchHud}
          combatSettings={combatSettings}
          onToggleMute={handleToggleMute}
          onTogglePause={handlePause}
          onOpenGunsmith={() => {
            gunsmithAutoPausedRef.current = true;
            engineRef.current?.pauseGame();
            setGunsmithOpen(true);
          }}
          onOpenBuyMenu={handleOpenBuyMenu}
          onToggleLocale={handleToggleLocale}
        />
      )}

      {/* Playable Mobile Touch, 4-Finger Claw & Gyroscope Combat Overlay (auto-hidden when hardware controller connects) */}
      {phase === 'playing' &&
        mobileControlPrefs.touchHudEnabled &&
        !gamepadConnected &&
        !buyMenuOpen &&
        !gunsmithOpen && (
          <Suspense fallback={null}>
            <MobileTouchHud
              locale={locale}
              mode={mode}
              hud={hud}
              prefs={mobileControlPrefs}
              onUpdatePrefs={handleUpdateMobileControlPrefs}
              onMove={handleTouchMove}
              onLookDelta={handleTouchLookDelta}
              onGyroDelta={handleGyroDelta}
              onFireChange={handleTouchFireChange}
              onAdsChange={handleTouchAdsChange}
              onAction={handleTouchAction}
              onOpenBuyMenu={handleOpenBuyMenu}
            />
          </Suspense>
        )}

      {/* 5v5 Tactical Buy Menu Modal (List & Mobile Radial Buy Wheel) */}
      {phase === 'playing' && buyMenuOpen && (
        <Suspense fallback={null}>
          <BuyMenuModal
            locale={locale}
            mode={mode}
            roundPhase={hud.roundPhase}
            credits={hud.credits}
            activePrimary={mode === 'otuken_5v5' ? matchPrimaryWeapon : primaryWeapon}
            armorTier={hud.armorTier}
            armor={hud.armor}
            hasDefuseKit={hud.hasDefuseKit}
            smokes={hud.smokes}
            flashes={hud.flashes}
            defaultViewMode={
              mobileControlPrefs.touchHudEnabled ? 'radial' : mobileControlPrefs.buyMenuMode
            }
            hapticsEnabled={mobileControlPrefs.hapticsEnabled}
            onChangeViewMode={(nextMode) =>
              handleUpdateMobileControlPrefs({ buyMenuMode: nextMode })
            }
            onBuy={handlePurchase}
            onClose={handleCloseBuyMenu}
          />
        </Suspense>
      )}

      {/* Pause / Victory / Defeat Modal */}
      {(phase === 'paused' || phase === 'gameover') && (
        <Suspense fallback={null}>
          <StatusModal
            phase={phase}
            locale={locale}
            stats={matchStats}
            graphicsSettings={graphicsSettings}
            onUpdateGraphics={handleUpdateGraphics}
            combatSettings={combatSettings}
            onUpdateCombatSettings={handleUpdateCombatSettings}
            careerProfile={careerProfile}
            lastMatchXp={lastMatchXp}
            onResume={handleResume}
            onRestart={handleDeploy}
            onOpenGunsmith={() => {
              gunsmithAutoPausedRef.current = false;
              setGunsmithOpen(true);
            }}
            onReturnTitle={handleReturnTitle}
          />
        </Suspense>
      )}

      {/* 5-Slot Gunsmith Workbench Modal */}
      {gunsmithOpen && (
        <Suspense fallback={null}>
          <GunsmithModal
            locale={locale}
            weaponId={phase !== 'title' && mode === 'otuken_5v5' ? matchPrimaryWeapon : primaryWeapon}
            loadouts={loadouts}
            weaponSkins={weaponSkins}
            lockWeaponSwitch={phase !== 'title' && mode === 'otuken_5v5'}
            onSelectWeapon={handleSelectWeapon}
            onUpdateLoadout={handleUpdateLoadout}
            onSelectSkin={handleSelectSkin}
            onClose={() => {
              setGunsmithOpen(false);
              if (gunsmithAutoPausedRef.current && phaseRef.current === 'paused') {
                gunsmithAutoPausedRef.current = false;
                engineRef.current?.resumeGame();
              }
            }}
          />
        </Suspense>
      )}

      {/* Public Online Quick-Match & Lobby Modal */}
      {lobbyModalOpen && (
        <Suspense fallback={null}>
          <PublicLobbyModal
            locale={locale}
            selectedMode={mode}
            callsign={callsign}
            onChangeCallsign={(next) => setCallsign(next.slice(0, 24))}
            connected={mpConnected}
            rttMs={mpRttMs}
            clientId={mpClientId}
            activeLobby={activeLobby}
            onQuickMatch={handleQuickMatch}
            onJoinLobby={handleJoinPublicLobby}
            onLeaveLobby={() => mpClientRef.current?.leaveLobby()}
            onToggleReady={(ready) => mpClientRef.current?.setReady(ready)}
            onDeployOnline={handleDeployOnline}
            onSendChat={(text) => mpClientRef.current?.sendChat(text)}
            onClose={() => setLobbyModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Ranked League & Global Leaderboard Modal */}
      {leaderboardOpen && (
        <Suspense fallback={null}>
          <LeaderboardModal
            locale={locale}
            careerProfile={careerProfile}
            callsign={sanitizeCallsign(callsign, 'FEDAI-01')}
            cloudUser={cloudUser}
            authBusy={authBusy}
            onSignInCloud={() => void handleSignInCloud()}
            onSignOutCloud={() => void handleSignOutCloud()}
            onDeleteCloudAccount={handleDeleteCloudAccount}
            onClose={() => setLeaderboardOpen(false)}
          />
        </Suspense>
      )}

      {/* Mobile App Engineering Plan (7 Android + 7 iOS Agents) Modal */}
      {mobilePlanOpen && (
        <Suspense fallback={null}>
          <MobilePlanModal
            locale={locale}
            onClose={() => setMobilePlanOpen(false)}
          />
        </Suspense>
      )}

      {/* In-App GPU Device Loss Recovery Overlay (iFrame-safe, zero window.alert) */}
      {deviceLostNotice && (
        <div
          data-modal="true"
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <div className="tactical-cut w-full max-w-[460px] bg-[#0c1219] border border-[#ef4444]/60 p-6 space-y-4 text-center">
            <h2
              className="text-lg font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {locale === 'tr-TR' ? 'GPU BAĞLANTISI KAYBEDİLDİ' : 'GPU DEVICE LOST'}
            </h2>
            <p className="text-xs text-[#cbd5e1] leading-relaxed">
              {locale === 'tr-TR'
                ? 'Grafik aygıtı sıfırlandı ve otomatik kurtarılamadı. Devam etmek için sayfayı yenileyin.'
                : 'The graphics device was lost and could not recover automatically. Reload the page to continue.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#ef4444] hover:bg-[#dc2626] text-xs font-mono font-bold text-white cursor-pointer"
            >
              {locale === 'tr-TR' ? 'SAYFAYI YENİLE' : 'RELOAD PAGE'}
            </button>
          </div>
        </div>
      )}
      {/* Offline / Low-Connectivity Status Toast */}
      <OfflineIndicator locale={locale} />
    </main>
  );
}
