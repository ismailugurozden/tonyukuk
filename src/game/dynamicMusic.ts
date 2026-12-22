import type { GamePhase, RoundPhase } from './types';

export type MusicTier = 'silent' | 'stealth' | 'skirmish' | 'climax';

export interface MusicIntensityInput {
  phase: GamePhase;
  roundPhase: RoundPhase;
  alertedEnemies: number;
  suppression: number;
  hp: number;
  maxHp: number;
  bombPlanted: boolean;
  bombTimer: number;
  adrenalineTimer: number;
  multiKillTimer: number;
  grenadeThreat: boolean;
}

export interface MusicState {
  intensity: number; // 0..1
  tier: MusicTier;
  tempoBpm: number;
}

/**
 * Pure tactical music director evaluator.
 * Translates live combat signals into a bounded intensity [0..1], discrete layer tier,
 * and adaptive tempo BPM so procedural percussion and kopuz/synth layers swell naturally.
 */
export function evaluateMusicIntensity(input: MusicIntensityInput): MusicState {
  if (input.phase !== 'playing') {
    return { intensity: 0, tier: 'silent', tempoBpm: 92 };
  }

  if (input.roundPhase === 'buy') {
    return { intensity: 0.14, tier: 'stealth', tempoBpm: 94 };
  }

  let intensity = 0.18;

  // Alerted hostile presence raises baseline tension
  if (input.alertedEnemies > 0) {
    intensity += Math.min(0.32, 0.14 + input.alertedEnemies * 0.06);
  }

  // Active gunfire suppression & grenade danger push straight into skirmish/climax
  intensity += Math.max(0, Math.min(1, input.suppression)) * 0.34;
  if (input.grenadeThreat) {
    intensity += 0.2;
  }

  // Critical vitality urgency
  const hpRatio = input.maxHp > 0 ? Math.max(0, Math.min(1, input.hp / input.maxHp)) : 1;
  if (hpRatio <= 0.35 && input.hp > 0) {
    intensity += (1 - hpRatio / 0.35) * 0.22;
  }

  // Armed Data Core countdown escalates urgency as fuse runs low
  if (input.bombPlanted) {
    const fuseUrgency = input.bombTimer <= 12 ? 0.36 : 0.22;
    intensity += fuseUrgency;
  }

  // Kill-chain adrenaline & multi-kill momentum reward aggressive action
  if (input.adrenalineTimer > 0) {
    intensity += 0.18;
  }
  if (input.multiKillTimer > 0) {
    intensity += 0.16;
  }

  intensity = Math.max(0, Math.min(1, intensity));

  const tier: MusicTier =
    intensity >= 0.66 ? 'climax' : intensity >= 0.34 ? 'skirmish' : 'stealth';
  const tempoBpm = Math.round(96 + intensity * 38);

  return { intensity, tier, tempoBpm };
}
