import type { LocalizationKey } from '../localization/locales';
import type {
  GameModeId,
  MapId,
  RoundEconomyState,
  WallbangMaterial,
  WeaponConfig,
} from './types';

// --- Wallbang Material Penetration Table ---
export const WALLBANG_PENETRATION: Record<WallbangMaterial, number> = {
  glass: 0.85,
  wood: 0.55,
  metal: 0.35,
  stone: 0.0,
};

// --- Hybrid Ballistics Constants ---
export const HITSCAN_THRESHOLD_METERS = 35;
export const GRAVITY_MPS2 = 9.81;

export interface BallisticEvaluation {
  mode: 'hitscan' | 'projectile';
  flightTimeSec: number;
  bulletDropMeters: number;
  effectiveDamage: number;
}

/**
 * Evaluates hybrid ballistics:
 * 0-35m => instant hitscan feel (0 drop, 0 flight delay)
 * 35-300m => realistic projectile travel time and gravity bullet drop
 */
export function evaluateHybridBallistics(params: {
  distanceMeters: number;
  baseDamage: number;
  headshot: boolean;
  headshotMult: number;
  muzzleVelocity: number;
  wallbangThrough?: WallbangMaterial;
}): BallisticEvaluation {
  const {
    distanceMeters,
    baseDamage,
    headshot,
    headshotMult,
    muzzleVelocity,
    wallbangThrough,
  } = params;

  const isHitscan = distanceMeters <= HITSCAN_THRESHOLD_METERS;
  const speed = Math.max(120, muzzleVelocity);
  const flightTimeSec = isHitscan ? 0 : (distanceMeters - HITSCAN_THRESHOLD_METERS) / speed;
  const bulletDropMeters = isHitscan ? 0 : 0.5 * GRAVITY_MPS2 * flightTimeSec * flightTimeSec;

  // Mild realistic range falloff past 45m
  const rangeFactor =
    distanceMeters <= 45 ? 1.0 : Math.max(0.68, 1 - (distanceMeters - 45) * 0.0022);
  const wallFactor = wallbangThrough ? WALLBANG_PENETRATION[wallbangThrough] : 1.0;
  const hsFactor = headshot ? headshotMult : 1.0;
  const effectiveDamage = Math.round(baseDamage * rangeFactor * wallFactor * hsFactor);

  return {
    mode: isHitscan ? 'hitscan' : 'projectile',
    flightTimeSec,
    bulletDropMeters,
    effectiveDamage,
  };
}

/**
 * Learnable Recoil Controller:
 * First 5 shots follow the weapon's deterministic pattern; subsequent shots add controlled sway.
 * Moving or jumping imposes an accuracy spread penalty.
 */
export function computeShotRecoil(params: {
  weapon: WeaponConfig;
  shotIndex: number; // 0-based within spray
  recoilMult: number;
  isAds: boolean;
  isCrouching: boolean;
  moveSpeedRatio: number; // 0 = still, 1 = full run
  isAirborne: boolean;
  rngSeed?: number; // deterministic hook for tests (0..1)
}): { pitchKick: number; yawKick: number; spreadRad: number } {
  const {
    weapon,
    shotIndex,
    recoilMult,
    isAds,
    isCrouching,
    moveSpeedRatio,
    isAirborne,
    rngSeed,
  } = params;

  const stanceFactor = isCrouching ? 0.78 : 1.0;
  const adsFactor = isAds ? 0.72 : 1.0;
  const combinedRecoil = recoilMult * stanceFactor * adsFactor;

  let pitchKick: number;
  let yawKick: number;

  if (shotIndex < weapon.recoilPattern.length) {
    const step = weapon.recoilPattern[shotIndex];
    pitchKick = step.pitch * combinedRecoil;
    yawKick = step.yaw * combinedRecoil;
  } else {
    const last = weapon.recoilPattern[weapon.recoilPattern.length - 1];
    const r = rngSeed !== undefined ? rngSeed : Math.random();
    const sway = (r - 0.5) * 2;
    pitchKick = last.pitch * 0.9 * combinedRecoil;
    yawKick = sway * Math.max(0.006, Math.abs(last.yaw) * 2.2) * combinedRecoil;
  }

  let spreadRad = weapon.randomSpread * (isAds ? 0.25 : 1.0);
  if (isCrouching) spreadRad *= 0.75;
  spreadRad += moveSpeedRatio * (isAds ? 0.012 : 0.032);
  if (isAirborne) spreadRad += 0.055;

  return { pitchKick, yawKick, spreadRad };
}

// --- MR12 Economy & Bomb Rules (Otuken Guard 5v5) ---
export const MIN_CREDITS = 800;
export const MAX_CREDITS = 16000;
export const BOMB_FUSE_SEC = 40;
export const BOMB_PLANT_SEC = 3.5;
export const BOMB_DEFUSE_BASE_SEC = 7.0;
export const BOMB_DEFUSE_KIT_SEC = 3.5;

export function getDefuseDuration(hasDefuseKit: boolean): number {
  return hasDefuseKit ? BOMB_DEFUSE_KIT_SEC : BOMB_DEFUSE_BASE_SEC;
}

/**
 * Advances a hold-to-interact progress meter (0..1) cleanly without overshoot.
 */
export function advanceHoldProgress(
  currentProgress: number,
  dt: number,
  durationSec: number,
  isHolding: boolean
): number {
  if (!isHolding || durationSec <= 0) return 0;
  return Math.min(1, Math.max(0, currentProgress + dt / durationSec));
}

/**
 * In 5v5 Otuken Guard, sides alternate per round: odd rounds the player attacks (plants
 * the Data Core), even rounds the hostiles attack and the player defends.
 *
 * Deriving the side from `roundNumber` instead of storing a separate flag keeps it in
 * lockstep with the economy: `resolveRoundEconomy` is the single place that advances the
 * round counter, so there is no way for the side to desync from the round it belongs to.
 */
export function isPlayerAttackingRound(roundNumber: number): boolean {
  return roundNumber % 2 === 1;
}

/**
 * Planting is an attacker-only action and only legal during the active phase.
 *
 * The round-phase gate matters: allowing it during 'buy' skipped the 8s buy timer, and
 * allowing a defender to plant would hand the defending side the attacker's win condition.
 */
export function canPlayerPlantBomb(
  isAttacking: boolean,
  bombPlanted: boolean,
  roundPhase: string
): boolean {
  return isAttacking && !bombPlanted && roundPhase === 'active';
}

/**
 * Outcome when the `active` phase timer expires with no plant.
 *
 * Attackers must plant, so a clock run-out is a defender win. Before sides alternated the
 * player was always the attacker, which made this a flat loss; now it depends on the side.
 */
export function resolveActiveTimeoutWinner(isAttacking: boolean): boolean {
  return !isAttacking;
}

/**
 * Whether hostiles should run the plant objective this frame: they attack only on their
 * own rounds, and only while the round is live with no core already down.
 */
export function shouldEnemiesAttack(isAttacking: boolean, bombPlanted: boolean, roundPhase: string): boolean {
  return !isAttacking && !bombPlanted && roundPhase === 'active';
}

/**
 * In 5v5 Otuken Guard, an attacker cannot defuse their own planted Data Core.
 *
 * Live since Faz F: hostiles plant on their attacking rounds (`bombPlantedByPlayer`
 * false), so the defuse kit and hold-to-defuse are reachable content rather than the
 * unreachable branch this used to be.
 */
export function canPlayerDefuseBomb(bombPlanted: boolean, plantedByPlayer: boolean): boolean {
  return bombPlanted && !plantedByPlayer;
}

/**
 * Computes non-headshot base damage for >35m physical projectiles so headshotMult
 * is applied exactly once on projectile impact (never double-multiplied).
 */
export function computeProjectileBaseDamage(
  baseDamage: number,
  wallbangThrough?: WallbangMaterial
): number {
  const wallFactor = wallbangThrough ? WALLBANG_PENETRATION[wallbangThrough] : 1.0;
  return Math.round(baseDamage * wallFactor);
}

export function resolveRoundEconomy(
  state: RoundEconomyState,
  wonRound: boolean,
  eliminationsThisRound: number,
  plantedOrDefused: boolean
): RoundEconomyState {
  // Kills already pay out 300 credits the moment they land (combatDamage). Adding a
  // per-elimination bonus here again made every Otuken kill worth 600. The immediate
  // reward is the one that must stay: raid/BR/caravan never call this function, so it is
  // their only kill income. `eliminationsThisRound` is kept for the round stat sheet.
  void eliminationsThisRound;
  const objBonus = plantedOrDefused ? 500 : 0;

  let nextLosses = state.consecutiveLosses;
  let roundReward: number;

  if (wonRound) {
    roundReward = 3250;
    nextLosses = 0;
  } else {
    nextLosses = Math.min(4, state.consecutiveLosses + 1);
    roundReward = 1400 + (nextLosses - 1) * 500; // 1400 -> 1900 -> 2400 -> 2900
  }

  const nextCredits = Math.min(
    MAX_CREDITS,
    Math.max(MIN_CREDITS, state.credits + roundReward + objBonus)
  );

  return {
    ...state,
    credits: nextCredits,
    consecutiveLosses: nextLosses,
    playerRounds: state.playerRounds + (wonRound ? 1 : 0),
    enemyRounds: state.enemyRounds + (wonRound ? 0 : 1),
    roundNumber: state.roundNumber + 1,
  };
}

// --- 6-Phase EMP Circle (Steppe Siege BR) ---
export interface EmpPhaseConfig {
  phase: number;
  specRadiusMeters: number; // Canonical 4x4 km spec (1600 -> 0)
  arenaRadius: number;      // Scaled playable 3D basin radius
  damagePerSec: number;     // 1..16 HP/s
  durationSec: number;
  opensDam: boolean;
}

export const EMP_PHASES: EmpPhaseConfig[] = [
  { phase: 1, specRadiusMeters: 1600, arenaRadius: 56, damagePerSec: 1, durationSec: 28, opensDam: false },
  { phase: 2, specRadiusMeters: 950, arenaRadius: 40, damagePerSec: 2, durationSec: 24, opensDam: false },
  { phase: 3, specRadiusMeters: 520, arenaRadius: 27, damagePerSec: 4, durationSec: 22, opensDam: true },
  { phase: 4, specRadiusMeters: 260, arenaRadius: 16, damagePerSec: 7, durationSec: 18, opensDam: false },
  { phase: 5, specRadiusMeters: 110, arenaRadius: 8, damagePerSec: 11, durationSec: 15, opensDam: false },
  { phase: 6, specRadiusMeters: 0, arenaRadius: 1.5, damagePerSec: 16, durationSec: 12, opensDam: false },
];

export function evaluateEmpRing(elapsedSec: number): {
  phase: number;
  specRadius: number;
  arenaRadius: number;
  damagePerSec: number;
  damOpened: boolean;
} {
  let acc = 0;
  for (let i = 0; i < EMP_PHASES.length; i++) {
    const p = EMP_PHASES[i];
    const next = EMP_PHASES[Math.min(EMP_PHASES.length - 1, i + 1)];
    if (elapsedSec < acc + p.durationSec || i === EMP_PHASES.length - 1) {
      const localT = Math.min(1, Math.max(0, (elapsedSec - acc) / p.durationSec));
      const arenaRadius = p.arenaRadius + (next.arenaRadius - p.arenaRadius) * localT;
      const specRadius = Math.round(
        p.specRadiusMeters + (next.specRadiusMeters - p.specRadiusMeters) * localT
      );
      return {
        phase: p.phase,
        specRadius,
        arenaRadius,
        damagePerSec: p.damagePerSec,
        damOpened: p.phase >= 3,
      };
    }
    acc += p.durationSec;
  }
  const last = EMP_PHASES[EMP_PHASES.length - 1];
  return {
    phase: last.phase,
    specRadius: 0,
    arenaRadius: last.arenaRadius,
    damagePerSec: last.damagePerSec,
    damOpened: true,
  };
}

// --- Scorestreaks (Raid 6v6) ---
export interface ScorestreakConfig {
  id: 'uav' | 'jammer' | 'mortar' | 'supply';
  threshold: number;
  nameKey: LocalizationKey;
}

export const SCORESTREAKS: ScorestreakConfig[] = [
  { id: 'uav', threshold: 450, nameKey: 'STREAK_UAV' },
  { id: 'jammer', threshold: 600, nameKey: 'STREAK_JAMMER' },
  { id: 'mortar', threshold: 850, nameKey: 'STREAK_MORTAR' },
  { id: 'supply', threshold: 1100, nameKey: 'STREAK_SUPPLY' },
];

export function getUnlockedScorestreak(
  score: number,
  usedIds: Set<string>
): ScorestreakConfig | null {
  for (let i = SCORESTREAKS.length - 1; i >= 0; i--) {
    const s = SCORESTREAKS[i];
    if (score >= s.threshold && !usedIds.has(s.id)) {
      return s;
    }
  }
  return null;
}

// --- Dynamic Spawn-Flip Algorithm (Min 22m safe distance) ---
export interface Point2D {
  x: number;
  z: number;
}

export const MIN_SAFE_SPAWN_DIST = 22;

export function selectSafeSpawn(
  candidates: Point2D[],
  hostiles: Point2D[],
  hasLineOfSight?: (a: Point2D, b: Point2D) => boolean
): Point2D {
  if (candidates.length === 0) return { x: 0, z: 0 };
  if (hostiles.length === 0) return candidates[0];

  let best = candidates[0];
  let bestScore = -Infinity;

  for (const c of candidates) {
    let minDist = Infinity;
    let visibleCount = 0;

    for (const h of hostiles) {
      const dist = Math.hypot(c.x - h.x, c.z - h.z);
      if (dist < minDist) minDist = dist;
      if (hasLineOfSight && hasLineOfSight(c, h)) {
        visibleCount++;
      }
    }

    const meetsMinDist = minDist >= MIN_SAFE_SPAWN_DIST ? 100 : 0;
    const score = meetsMinDist + minDist - visibleCount * 60;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best;
}

// --- Game Mode Metadata ---
export interface ModeMeta {
  id: GameModeId;
  mapId: MapId;
  nameKey: LocalizationKey;
  descKey: LocalizationKey;
  mapNameKey: LocalizationKey;
  targetScore: number;
  allowTpp: boolean;
}

export const GAME_MODES: Record<GameModeId, ModeMeta> = {
  otuken_5v5: {
    id: 'otuken_5v5',
    mapId: 'silk_citadel',
    nameKey: 'MODE_OTUKEN_NAME',
    descKey: 'MODE_OTUKEN_DESC',
    mapNameKey: 'MAP_SILK_CITADEL_NAME',
    targetScore: 4, // Fast playable match of MR rounds (4 wins to clinch)
    allowTpp: false,
  },
  raid_6v6: {
    id: 'raid_6v6',
    mapId: 'caspian_rig',
    nameKey: 'MODE_RAID_NAME',
    descKey: 'MODE_RAID_DESC',
    mapNameKey: 'MAP_CASPIAN_RIG_NAME',
    targetScore: 15,
    allowTpp: false,
  },
  steppe_br: {
    id: 'steppe_br',
    mapId: 'orkhon_valley',
    nameKey: 'MODE_BR_NAME',
    descKey: 'MODE_BR_DESC',
    mapNameKey: 'MAP_ORKHON_VALLEY_NAME',
    targetScore: 12,
    allowTpp: true,
  },
  caravan_extraction: {
    id: 'caravan_extraction',
    mapId: 'altai_vault',
    nameKey: 'MODE_EXTRACTION_NAME',
    descKey: 'MODE_EXTRACTION_DESC',
    mapNameKey: 'MAP_ALTAI_VAULT_NAME',
    targetScore: 1,
    allowTpp: false,
  },
};

export const GAME_MODE_LIST: ModeMeta[] = [
  GAME_MODES.otuken_5v5,
  GAME_MODES.raid_6v6,
  GAME_MODES.steppe_br,
  GAME_MODES.caravan_extraction,
];
