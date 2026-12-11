/**
 * Pure tactical firearm control systems (zero Three.js / DOM dependencies):
 * - Selective fire modes (AUTO / BURST / SEMI) with recoil & spread modifiers
 * - ADS Breath-Hold lung stabilization & exhale recovery state machine
 * - Physical barrel thermal heat accumulation & convective cooling
 */

import type { FireMode, WeaponId } from './types';

export interface FireModeModifiers {
  recoilMult: number;
  spreadMult: number;
  burstCount: number;
  cadenceMult: number;
}

export interface BreathHoldState {
  stamina: number; // 0..1
  holding: boolean;
  exhausted: boolean;
  swayScale: number; // 0.15 when holding, 1.0 normal, 1.35 when gasping
}

export function getSupportedFireModes(weaponId: WeaponId): FireMode[] {
  switch (weaponId) {
    case 'mpt76x':
    case 'ak38':
    case 'kirgiz9':
      return ['auto', 'burst', 'semi'];
    default:
      return ['semi'];
  }
}

export function cycleFireMode(weaponId: WeaponId, current: FireMode): FireMode {
  const modes = getSupportedFireModes(weaponId);
  const idx = modes.indexOf(current);
  if (idx === -1) return modes[0];
  return modes[(idx + 1) % modes.length];
}

export function getFireModeModifiers(mode: FireMode): FireModeModifiers {
  if (mode === 'burst') {
    return { recoilMult: 0.78, spreadMult: 0.82, burstCount: 3, cadenceMult: 1.15 };
  }
  if (mode === 'semi') {
    return { recoilMult: 0.62, spreadMult: 0.68, burstCount: 1, cadenceMult: 1.0 };
  }
  return { recoilMult: 1.0, spreadMult: 1.0, burstCount: 1, cadenceMult: 1.0 };
}

export function createBreathHoldState(): BreathHoldState {
  return {
    stamina: 1,
    holding: false,
    exhausted: false,
    swayScale: 1,
  };
}

/**
 * Advances lung stabilization state. Returns audio cue transition ('inhale' | 'exhale' | null).
 */
export function stepBreathHold(
  state: BreathHoldState,
  dt: number,
  wantsHold: boolean,
  isAds: boolean
): 'inhale' | 'exhale' | null {
  const wasHolding = state.holding;
  const canHold = isAds && wantsHold && !state.exhausted && state.stamina > 0.02;

  if (canHold) {
    state.holding = true;
    state.stamina = Math.max(0, state.stamina - dt / 3.2);
    if (state.stamina <= 0.001) {
      state.holding = false;
      state.exhausted = true;
    }
  } else {
    state.holding = false;
    state.stamina = Math.min(1, state.stamina + dt / 4.0);
    if (state.exhausted && state.stamina >= 0.42) {
      state.exhausted = false;
    }
  }

  state.swayScale = state.holding ? 0.15 : state.exhausted ? 1.32 : 1.0;

  if (!wasHolding && state.holding) return 'inhale';
  if (wasHolding && !state.holding) return 'exhale';
  return null;
}

export function getShotHeatDelta(weaponId: WeaponId): number {
  switch (weaponId) {
    case 'bora338':
      return 0.2;
    case 'turan12':
      return 0.15;
    case 'ak38':
      return 0.1;
    case 'mpt76x':
      return 0.095;
    case 'kirgiz9':
      return 0.075;
    case 'sarsilmaz9x':
      return 0.08;
    default:
      return 0;
  }
}

export function stepBarrelHeat(currentHeat: number, dt: number): number {
  // Faster initial radiative cooling at high temperatures + baseline convective cooling
  const coolingRate = 0.22 + currentHeat * 0.28;
  return Math.max(0, Math.min(1, currentHeat - coolingRate * dt));
}
