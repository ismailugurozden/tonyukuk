import type { LocalizationKey } from '../localization/locales';
import type { EnemyArchetype } from './types';

export type StyleMedalId =
  | 'SLIDE_KILL'
  | 'AIRBORNE_KILL'
  | 'ZIPLINE_KILL'
  | 'FINISHER_KILL'
  | 'SHIELD_BREAKER'
  | 'LONGSHOT_KILL'
  | 'CLUTCH_KILL';

export interface StyleMedalSpec {
  id: StyleMedalId;
  labelKey: LocalizationKey;
  bonusScore: number;
  momentumGain: number;
  accent: 'turquoise' | 'amber' | 'crimson';
}

export const STYLE_MEDALS: Record<StyleMedalId, StyleMedalSpec> = {
  FINISHER_KILL: {
    id: 'FINISHER_KILL',
    labelKey: 'MEDAL_FINISHER_KILL',
    bonusScore: 150,
    momentumGain: 45,
    accent: 'crimson',
  },
  SHIELD_BREAKER: {
    id: 'SHIELD_BREAKER',
    labelKey: 'MEDAL_SHIELD_BREAKER',
    bonusScore: 90,
    momentumGain: 28,
    accent: 'amber',
  },
  ZIPLINE_KILL: {
    id: 'ZIPLINE_KILL',
    labelKey: 'MEDAL_ZIPLINE_KILL',
    bonusScore: 120,
    momentumGain: 32,
    accent: 'turquoise',
  },
  CLUTCH_KILL: {
    id: 'CLUTCH_KILL',
    labelKey: 'MEDAL_CLUTCH_KILL',
    bonusScore: 100,
    momentumGain: 30,
    accent: 'crimson',
  },
  AIRBORNE_KILL: {
    id: 'AIRBORNE_KILL',
    labelKey: 'MEDAL_AIRBORNE_KILL',
    bonusScore: 95,
    momentumGain: 28,
    accent: 'turquoise',
  },
  SLIDE_KILL: {
    id: 'SLIDE_KILL',
    labelKey: 'MEDAL_SLIDE_KILL',
    bonusScore: 85,
    momentumGain: 26,
    accent: 'amber',
  },
  LONGSHOT_KILL: {
    id: 'LONGSHOT_KILL',
    labelKey: 'MEDAL_LONGSHOT_KILL',
    bonusScore: 80,
    momentumGain: 24,
    accent: 'turquoise',
  },
};

export interface StyleKillEvaluationInput {
  isFinisher?: boolean;
  isSliding: boolean;
  isAirborne: boolean;
  isZiplining: boolean;
  distanceMeters: number;
  playerHp: number;
  headshot: boolean;
}

export interface StyleKillEvaluationResult {
  medals: StyleMedalSpec[];
  primaryMedal: StyleMedalSpec | null;
  bonusScore: number;
  momentumGain: number;
}

export const BASE_KILL_MOMENTUM = 18;
export const HEADSHOT_BONUS_MOMENTUM = 7;
export const LONGSHOT_MIN_METERS = 28;
export const CLUTCH_MAX_HP = 30;

/**
 * Evaluates kinetic combat style medals for an elimination and returns the
 * highest-priority ribbon medal, combined bonus score, and Flow Momentum gain.
 */
export function evaluateStyleMedals(input: StyleKillEvaluationInput): StyleKillEvaluationResult {
  const medals: StyleMedalSpec[] = [];

  if (input.isFinisher) {
    medals.push(STYLE_MEDALS.FINISHER_KILL);
  }
  if (input.isZiplining) {
    medals.push(STYLE_MEDALS.ZIPLINE_KILL);
  }
  if (input.isAirborne && !input.isZiplining) {
    medals.push(STYLE_MEDALS.AIRBORNE_KILL);
  }
  if (input.isSliding) {
    medals.push(STYLE_MEDALS.SLIDE_KILL);
  }
  if (input.distanceMeters >= LONGSHOT_MIN_METERS) {
    medals.push(STYLE_MEDALS.LONGSHOT_KILL);
  }
  if (input.playerHp > 0 && input.playerHp <= CLUTCH_MAX_HP) {
    medals.push(STYLE_MEDALS.CLUTCH_KILL);
  }

  let bonusScore = 0;
  let styleMomentum = 0;
  for (const m of medals) {
    bonusScore += m.bonusScore;
    styleMomentum += m.momentumGain;
  }

  const baseMomentum = input.isFinisher
    ? 0
    : BASE_KILL_MOMENTUM + (input.headshot ? HEADSHOT_BONUS_MOMENTUM : 0);

  return {
    medals,
    primaryMedal: medals[0] ?? null,
    bonusScore,
    momentumGain: Math.min(60, baseMomentum + styleMomentum),
  };
}

export interface FlowState {
  momentum: number; // 0..100
  tier: 1 | 2 | 3 | 4;
  decayDelayTimer: number;
  overdriveReady: boolean;
  reflexFocusActive: boolean;
  reflexFocusTimer: number;
  reflexFocusDuration: number;
}

export const FLOW_DECAY_DELAY_SEC = 6.5;
export const FLOW_DECAY_RATE_PER_SEC = 8.5;
export const REFLEX_FOCUS_DURATION_SEC = 3.6;
export const REFLEX_FOCUS_WORLD_TIMESCALE = 0.46;
export const REFLEX_FOCUS_DAMAGE_MULT = 1.2;

export function createFlowState(): FlowState {
  return {
    momentum: 0,
    tier: 1,
    decayDelayTimer: 0,
    overdriveReady: false,
    reflexFocusActive: false,
    reflexFocusTimer: 0,
    reflexFocusDuration: REFLEX_FOCUS_DURATION_SEC,
  };
}

export function computeFlowTier(momentum: number): 1 | 2 | 3 | 4 {
  if (momentum >= 85) return 4;
  if (momentum >= 55) return 3;
  if (momentum >= 25) return 2;
  return 1;
}

/**
 * Adds momentum from combat actions. Returns true if Overdrive just became ready.
 */
export function addFlowMomentum(state: FlowState, amount: number): boolean {
  if (amount <= 0) return false;
  const wasReady = state.overdriveReady;
  // While Reflex Focus is active, kills extend focus slightly instead of refilling bar
  if (state.reflexFocusActive) {
    state.reflexFocusTimer = Math.min(
      state.reflexFocusDuration,
      state.reflexFocusTimer + Math.min(0.65, amount * 0.015)
    );
    return false;
  }
  state.momentum = Math.max(0, Math.min(100, state.momentum + amount));
  state.tier = computeFlowTier(state.momentum);
  state.decayDelayTimer = FLOW_DECAY_DELAY_SEC;
  state.overdriveReady = state.momentum >= 100;
  return !wasReady && state.overdriveReady;
}

export function canActivateReflexFocus(state: FlowState): boolean {
  return state.overdriveReady && !state.reflexFocusActive && state.momentum >= 100;
}

export function activateReflexFocus(state: FlowState): boolean {
  if (!canActivateReflexFocus(state)) return false;
  state.momentum = 0;
  state.tier = 4;
  state.overdriveReady = false;
  state.reflexFocusActive = true;
  state.reflexFocusTimer = state.reflexFocusDuration;
  state.decayDelayTimer = 0;
  return true;
}

/**
 * Advances Flow Momentum decay and Reflex Focus timer using real frame dt.
 * Returns { focusEnded } so engine can trigger exit audio cue.
 */
export function stepFlowState(state: FlowState, dt: number): { focusEnded: boolean } {
  let focusEnded = false;
  if (state.reflexFocusActive) {
    state.reflexFocusTimer = Math.max(0, state.reflexFocusTimer - dt);
    if (state.reflexFocusTimer <= 0) {
      state.reflexFocusActive = false;
      state.tier = computeFlowTier(state.momentum);
      focusEnded = true;
    }
    return { focusEnded };
  }

  if (state.decayDelayTimer > 0) {
    state.decayDelayTimer = Math.max(0, state.decayDelayTimer - dt);
  } else if (state.momentum > 0) {
    state.momentum = Math.max(0, state.momentum - FLOW_DECAY_RATE_PER_SEC * dt);
    state.tier = computeFlowTier(state.momentum);
    state.overdriveReady = state.momentum >= 100;
  }
  return { focusEnded };
}

// ---------------------------------------------------------------------------
// Close-Quarters Kama Finisher Evaluator
// ---------------------------------------------------------------------------

export interface FinisherPlayerInput {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface FinisherEnemyInput {
  id: string;
  callsign: string;
  archetype: EnemyArchetype;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  stunTimer: number;
  shieldBroken?: boolean;
}

export type FinisherReason = 'stunned' | 'low_hp' | 'flanked' | 'shield_broken';

export interface FinisherCandidate {
  enemyId: string;
  callsign: string;
  distance: number;
  reason: FinisherReason;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
}

export const FINISHER_MAX_RANGE = 3.6;
export const FINISHER_MAX_Y_DIFF = 1.6;
export const FINISHER_CONE_COS = Math.cos((68 * Math.PI) / 180);
export const FINISHER_DURATION_SEC = 0.52;
export const FINISHER_STRIKE_T = 0.58;
export const FINISHER_HP_SIPHON = 30;
export const FINISHER_ARMOR_SIPHON = 20;

/**
 * Finds the closest finishable enemy inside the player's frontal close-quarters cone.
 * Enemies qualify when stunned, <=55% HP, flanked from behind, or with a shattered shield.
 */
export function findFinisherCandidate(
  player: FinisherPlayerInput,
  enemies: ReadonlyArray<FinisherEnemyInput>
): FinisherCandidate | null {
  const playerFwdX = -Math.sin(player.yaw);
  const playerFwdZ = -Math.cos(player.yaw);

  let best: FinisherCandidate | null = null;

  for (const e of enemies) {
    if (!e.alive) continue;
    if (Math.abs(e.y - player.y) > FINISHER_MAX_Y_DIFF) continue;
    const dx = e.x - player.x;
    const dz = e.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist > FINISHER_MAX_RANGE || dist < 0.05) continue;

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const coneDot = dirX * playerFwdX + dirZ * playerFwdZ;
    if (coneDot < FINISHER_CONE_COS) continue;

    // Determine enemy forward vector (enemy yaw uses Math.atan2(dx, dz), so fwd = (sin, cos))
    const enemyFwdX = Math.sin(e.yaw);
    const enemyFwdZ = Math.cos(e.yaw);
    const toPlayerX = -dirX;
    const toPlayerZ = -dirZ;
    const behindDot = toPlayerX * enemyFwdX + toPlayerZ * enemyFwdZ;

    let reason: FinisherReason | null = null;
    if (e.stunTimer > 0) {
      reason = 'stunned';
    } else if (e.archetype === 'heavy' && e.shieldBroken) {
      reason = 'shield_broken';
    } else if (e.hp / Math.max(1, e.maxHp) <= 0.55) {
      reason = 'low_hp';
    } else if (behindDot < -0.25) {
      reason = 'flanked';
    }

    if (!reason) continue;

    if (!best || dist < best.distance) {
      best = {
        enemyId: e.id,
        callsign: e.callsign,
        distance: dist,
        reason,
        targetX: e.x,
        targetY: e.y,
        targetZ: e.z,
        targetYaw: e.yaw,
      };
    }
  }

  return best;
}

export interface FinisherCameraCurve {
  lungeT: number;
  rollRad: number;
  pitchOffset: number;
  fovBoost: number;
}

/**
 * Evaluates smooth camera choreography over normalized finisher progress [0..1].
 */
export function computeFinisherCameraCurve(progress: number): FinisherCameraCurve {
  const t = Math.max(0, Math.min(1, progress));
  const lungeT = 1 - Math.pow(1 - Math.min(1, t / FINISHER_STRIKE_T), 3);
  const pulse = Math.sin(t * Math.PI);
  return {
    lungeT,
    rollRad: pulse * 0.145,
    pitchOffset: -Math.sin(t * Math.PI * 1.15) * 0.06,
    fovBoost: pulse * 7.5,
  };
}

// ---------------------------------------------------------------------------
// Heavy Ballistic Shield Impact Math
// ---------------------------------------------------------------------------

export const HEAVY_SHIELD_MAX_HP = 110;
export const HEAVY_SHIELD_ARC_COS = Math.cos((55 * Math.PI) / 180);

export interface HeavyShieldImpactInput {
  archetype: EnemyArchetype;
  shieldHp: number;
  enemyX: number;
  enemyZ: number;
  enemyYaw: number;
  attackerX: number;
  attackerZ: number;
  incomingDamage: number;
  isHeadshot: boolean;
  isExplosive?: boolean;
  isStunned: boolean;
  isFinisher?: boolean;
}

export interface HeavyShieldImpactResult {
  shieldAbsorbed: number;
  hpDamage: number;
  remainingShieldHp: number;
  shieldBroken: boolean;
  ricochet: boolean;
}

/**
 * Resolves frontal ballistic shield absorption for Heavy Vanguard enemies.
 * Headshots, explosives, flanking shots (>55° off-front), finishers, and stunned targets bypass the shield.
 */
export function evaluateHeavyShieldImpact(
  input: HeavyShieldImpactInput
): HeavyShieldImpactResult {
  const dmg = Math.max(0, input.incomingDamage);
  if (
    input.archetype !== 'heavy' ||
    input.shieldHp <= 0 ||
    dmg <= 0 ||
    input.isHeadshot ||
    input.isExplosive ||
    input.isStunned ||
    input.isFinisher
  ) {
    return {
      shieldAbsorbed: 0,
      hpDamage: dmg,
      remainingShieldHp: Math.max(0, input.shieldHp),
      shieldBroken: false,
      ricochet: false,
    };
  }

  const dx = input.attackerX - input.enemyX;
  const dz = input.attackerZ - input.enemyZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) {
    return {
      shieldAbsorbed: 0,
      hpDamage: dmg,
      remainingShieldHp: input.shieldHp,
      shieldBroken: false,
      ricochet: false,
    };
  }

  // Enemy facing forward is (sin(yaw), cos(yaw))
  const fwdX = Math.sin(input.enemyYaw);
  const fwdZ = Math.cos(input.enemyYaw);
  const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;

  if (dot < HEAVY_SHIELD_ARC_COS) {
    // Flanked from side or rear: full damage bypasses shield!
    return {
      shieldAbsorbed: 0,
      hpDamage: dmg,
      remainingShieldHp: input.shieldHp,
      shieldBroken: false,
      ricochet: false,
    };
  }

  const shieldDamageAttempt = Math.max(1, Math.round(dmg * 0.92));
  if (shieldDamageAttempt >= input.shieldHp) {
    const absorbed = input.shieldHp;
    const overflow = Math.max(Math.round(dmg * 0.2), dmg - absorbed);
    return {
      shieldAbsorbed: absorbed,
      hpDamage: overflow,
      remainingShieldHp: 0,
      shieldBroken: true,
      ricochet: true,
    };
  }

  const chipDamage = Math.max(1, Math.round(dmg * 0.12));
  return {
    shieldAbsorbed: shieldDamageAttempt,
    hpDamage: chipDamage,
    remainingShieldHp: input.shieldHp - shieldDamageAttempt,
    shieldBroken: false,
    ricochet: true,
  };
}

// ---------------------------------------------------------------------------
// Final-Kill Slow-Motion Envelope
// ---------------------------------------------------------------------------

export const FINAL_KILL_SLOWMO_SEC = 1.45;

/**
 * Returns simulation time scale in [0.22..1.0] during a match/round-clinching final kill.
 */
export function computeFinalKillTimeScale(
  remainingSec: number,
  totalSec = FINAL_KILL_SLOWMO_SEC
): number {
  if (remainingSec <= 0 || totalSec <= 0) return 1.0;
  const elapsedT = Math.max(0, Math.min(1, 1 - remainingSec / totalSec));
  if (elapsedT < 0.72) {
    return 0.22;
  }
  const rampT = (elapsedT - 0.72) / 0.28;
  return 0.22 + rampT * 0.42;
}

// ---------------------------------------------------------------------------
// Dynamic Tactical Radio Comms Director
// ---------------------------------------------------------------------------

export type RadioCommsEvent =
  | 'contact'
  | 'flank_alert'
  | 'heavy_shield'
  | 'shield_broken'
  | 'finisher'
  | 'style_kill'
  | 'focus_ready'
  | 'focus_active'
  | 'low_hp_clutch'
  | 'grenade_warning'
  | 'final_kill';

export interface RadioCommsState {
  activeKey: LocalizationKey | null;
  speakerKey: LocalizationKey;
  priority: 'normal' | 'urgent';
  timer: number;
  lastTriggerSec: number;
  lastEvent: RadioCommsEvent | null;
}

interface RadioEventSpec {
  lineKey: LocalizationKey;
  speakerKey: LocalizationKey;
  priority: 'normal' | 'urgent';
  durationSec: number;
}

const RADIO_EVENT_SPECS: Record<RadioCommsEvent, RadioEventSpec> = {
  contact: {
    lineKey: 'RADIO_CONTACT',
    speakerKey: 'RADIO_SPEAKER_SQUAD',
    priority: 'normal',
    durationSec: 2.6,
  },
  flank_alert: {
    lineKey: 'RADIO_FLANK_ALERT',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'urgent',
    durationSec: 2.8,
  },
  heavy_shield: {
    lineKey: 'RADIO_HEAVY_SHIELD',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'normal',
    durationSec: 2.9,
  },
  shield_broken: {
    lineKey: 'RADIO_SHIELD_BROKEN',
    speakerKey: 'RADIO_SPEAKER_SQUAD',
    priority: 'urgent',
    durationSec: 2.6,
  },
  finisher: {
    lineKey: 'RADIO_FINISHER',
    speakerKey: 'RADIO_SPEAKER_SQUAD',
    priority: 'urgent',
    durationSec: 2.6,
  },
  style_kill: {
    lineKey: 'RADIO_STYLE_KILL',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'normal',
    durationSec: 2.4,
  },
  focus_ready: {
    lineKey: 'RADIO_FOCUS_READY',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'urgent',
    durationSec: 3.1,
  },
  focus_active: {
    lineKey: 'RADIO_FOCUS_ACTIVE',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'urgent',
    durationSec: 2.5,
  },
  low_hp_clutch: {
    lineKey: 'RADIO_LOW_HP_CLUTCH',
    speakerKey: 'RADIO_SPEAKER_SQUAD',
    priority: 'urgent',
    durationSec: 2.7,
  },
  grenade_warning: {
    lineKey: 'RADIO_GRENADE_WARNING',
    speakerKey: 'RADIO_SPEAKER_SQUAD',
    priority: 'urgent',
    durationSec: 2.5,
  },
  final_kill: {
    lineKey: 'RADIO_FINAL_KILL',
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'urgent',
    durationSec: 2.6,
  },
};

export function createRadioCommsState(): RadioCommsState {
  return {
    activeKey: null,
    speakerKey: 'RADIO_SPEAKER_HQ',
    priority: 'normal',
    timer: 0,
    lastTriggerSec: -99,
    lastEvent: null,
  };
}

/**
 * Triggers a cooldown-gated battlefield radio callout.
 * Returns true if the callout was accepted and displayed.
 */
export function triggerRadioComms(
  state: RadioCommsState,
  event: RadioCommsEvent,
  nowSec: number
): boolean {
  const spec = RADIO_EVENT_SPECS[event];
  const minCooldown = spec.priority === 'urgent' ? 1.4 : 4.2;
  const elapsed = nowSec - state.lastTriggerSec;

  if (state.lastEvent === event && elapsed < 5.5) {
    return false;
  }
  if (elapsed < minCooldown && !(spec.priority === 'urgent' && state.priority === 'normal')) {
    return false;
  }

  state.activeKey = spec.lineKey;
  state.speakerKey = spec.speakerKey;
  state.priority = spec.priority;
  state.timer = spec.durationSec;
  state.lastTriggerSec = nowSec;
  state.lastEvent = event;
  return true;
}

export function stepRadioComms(state: RadioCommsState, dt: number): void {
  if (state.timer > 0) {
    state.timer = Math.max(0, state.timer - dt);
    if (state.timer <= 0) {
      state.activeKey = null;
    }
  }
}
