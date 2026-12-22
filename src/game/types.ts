import type { LocalizationKey } from '../localization/locales';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type GameModeId = 'otuken_5v5' | 'raid_6v6' | 'steppe_br' | 'caravan_extraction';

export type MapId = 'silk_citadel' | 'caspian_rig' | 'orkhon_valley' | 'altai_vault';

export type OperatorId = 'borte' | 'tugrul' | 'almila' | 'kursad' | 'tomris' | 'bilge';

export type WeaponId =
  | 'mpt76x'
  | 'ak38'
  | 'kirgiz9'
  | 'bora338'
  | 'turan12'
  | 'sarsilmaz9x'
  | 'kama';

export type WeaponSlotCategory = 'primary' | 'secondary' | 'melee';

export type AttachmentSlot = 'muzzle' | 'optic' | 'stock' | 'magazine' | 'underbarrel';

export type SurfaceMaterial = 'stone' | 'metal' | 'wood' | 'snow' | 'sand' | 'water';

export type WallbangMaterial = 'wood' | 'metal' | 'glass' | 'stone';

export interface AttachmentConfig {
  id: string;
  slot: AttachmentSlot;
  nameKey: LocalizationKey;
  recoilMult: number;       // < 1 reduces recoil
  velocityMult: number;     // e.g., 0.92 for suppressor (-8%)
  adsTimeMult: number;      // < 1 faster ADS
  damageMult: number;
  magBonus: number;
  reloadTimeMult: number;
  hipfireSpreadMult: number;
  suppressed: boolean;
  zoomFov: number;          // 0 = no override, otherwise ADS FOV
  stealthBonus: number;     // UI display delta
}

export interface WeaponLoadout {
  muzzle: string;
  optic: string;
  stock: string;
  magazine: string;
  underbarrel: string;
}

export interface WeaponConfig {
  id: WeaponId;
  nameKey: LocalizationKey;
  classKey: LocalizationKey;
  slotCategory: WeaponSlotCategory;
  cost: number;
  damage: number;
  headshotMult: number;
  rpm: number;
  magSize: number;
  reserveMax: number;
  reloadTime: number;
  muzzleVelocity: number;    // m/s (for > 35m ballistic flight)
  adsTime: number;           // seconds
  moveSpeed: number;         // m/s
  recoilPattern: Array<{ pitch: number; yaw: number }>; // first 5 fixed shots
  randomSpread: number;
  pellets: number;
  automatic: boolean;
  isMelee?: boolean;
  accentColor: number;
}

export interface ComputedWeaponStats {
  damage: number;
  headshotMult: number;
  rpm: number;
  magSize: number;
  reloadTime: number;
  muzzleVelocity: number;
  adsTime: number;
  recoilControl: number;     // 0-100 display score
  recoilMult: number;
  hipfireSpread: number;
  stealth: number;           // 0-100 display score
  suppressed: boolean;
  zoomFov: number;
}

export interface OperatorConfig {
  id: OperatorId;
  nameKey: LocalizationKey;
  callsignKey: LocalizationKey;
  roleKey: LocalizationKey;
  activeKey: LocalizationKey;
  passiveKey: LocalizationKey;
  cooldownSec: number;
  durationSec: number;
  accentHex: string;
}

export type RoundPhase = 'buy' | 'active' | 'planted' | 'end';

export interface RoundEconomyState {
  credits: number;
  consecutiveLosses: number;
  playerRounds: number;
  enemyRounds: number;
  roundNumber: number;
  hasDefuseKit: boolean;
  armorTier: 0 | 1 | 2 | 3 | 4;
}

export type EnemyArchetype = 'breacher' | 'marksman' | 'heavy';

export interface RadarBlip {
  x: number;
  z: number;
  type: 'enemy' | 'ally' | 'turret' | 'objective' | 'extract' | 'loot' | 'ping';
  revealed?: boolean;
}

export interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weaponKey: LocalizationKey;
  headshot: boolean;
  isPlayerKiller: boolean;
  timestamp: number;
}

export interface MatchStatsSnapshot {
  victory: boolean;
  eliminations: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  damageDealt: number;
  playerRounds: number;
  enemyRounds: number;
  score: number;
  elapsedSec: number;
  mode: GameModeId;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  armorTier: number;
  ammo: number;
  magSize: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  weaponId: WeaponId;
  activeSlot: 1 | 2 | 3;
  isAds: boolean;
  isSilentWalk: boolean;
  isSliding: boolean;
  slideCooldown: number;
  peekAngle: number;
  crosshairSpread: number;
  hitmarkerType: 'none' | 'body' | 'head' | 'kill';
  damageFlash: number;
  damageDirRad: number;
  damageDirAlpha: number;
  flashBlind: number;
  abilityState: 'ready' | 'active' | 'cooldown';
  abilityTimer: number;
  abilityDuration: number;
  abilityCooldown: number;
  smokes: number;
  flashes: number;
  plates: number;
  credits: number;
  score: number;
  scorestreakReady: LocalizationKey | null;
  playerScore: number;
  enemyScore: number;
  targetScore: number;
  roundNumber: number;
  roundPhase: RoundPhase;
  phaseTimer: number;
  bombTimer: number;
  bombPlanted: boolean;
  hasDefuseKit: boolean;
  empPhase: number;
  empRadius: number;
  outsideEmp: boolean;
  damOpened: boolean;
  powerOut: boolean;
  powerTimer: number;
  extractProgress: number;
  cameraMode: 'fpp' | 'tpp';
  pointerLocked: boolean;
  interactPrompt: LocalizationKey | null;
  calloutKey: LocalizationKey;
  bannerKey: LocalizationKey | null;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  radarBlips: RadarBlip[];
  killFeed: KillFeedEntry[];
  eliminations: number;
  headshots: number;
  aliveEnemies: number;
  shieldHp: number;
  thermalActive: boolean;
  cloakActive: boolean;
  isCrouching: boolean;
  plantProgress: number;     // 0..100
  plateProgress: number;     // 0..100
  bombPlantedByPlayer: boolean;
  uavActive: boolean;
  bilgeSenseActive: boolean;
  fireMode: FireMode;
  holdingBreath: boolean;
  breathStamina: number;
  barrelHeat: number;
  suppression: number;
  pingHud: {
    active: boolean;
    kind: 'location' | 'hostile';
    xPct: number;
    yPct: number;
    distanceMeters: number;
    inFront: boolean;
  };
  flashlightOn: boolean;
  laserOn: boolean;
  elapsedSec: number;
  multiKillTier: 'none' | 'double' | 'triple' | 'quad' | 'ace';
  multiKillTimer: number;
  pingBearingDeg: number | null;
  adrenalineActive?: boolean;
  adrenalineTimer?: number;
  grenadeDanger?: {
    inDanger: boolean;
    distanceMeters: number;
    fuseRemaining: number;
    directionRad: number;
  };
  allies?: Array<{
    id: string;
    callsign: string;
    hp: number;
    maxHp: number;
    alive: boolean;
  }>;
  botDifficulty?: 'recruit' | 'veteran' | 'elite';
  flowMomentum?: number;
  flowTier?: 1 | 2 | 3 | 4;
  reflexFocusReady?: boolean;
  reflexFocusActive?: boolean;
  reflexFocusTimer?: number;
  reflexFocusDuration?: number;
  finisherTarget?: {
    callsign: string;
    distance: number;
    reason: 'stunned' | 'low_hp' | 'flanked' | 'shield_broken';
  } | null;
  activeStyleMedal?: {
    labelKey: LocalizationKey;
    bonusScore: number;
    accent: 'turquoise' | 'amber' | 'crimson';
  } | null;
  finalKillSlowMo?: boolean;
  radioComms?: {
    speakerKey: LocalizationKey;
    lineKey: LocalizationKey;
    priority: 'normal' | 'urgent';
  } | null;
}

export type FireMode = 'auto' | 'burst' | 'semi';
