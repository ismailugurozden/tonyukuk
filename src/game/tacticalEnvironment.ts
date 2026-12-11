export interface HazardBarrelState {
  id: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  leaking: boolean;
  detonated: boolean;
  fuseTimer: number;
}

export interface BarrelDamageOutcome {
  leakingStarted: boolean;
  detonatedNow: boolean;
  hpRemaining: number;
}

export interface BlastFalloffResult {
  inRadius: boolean;
  damage: number;
  trauma: number;
  suppression: number;
  triggersChain: boolean;
}

/**
 * Weapon-mounted tactical laser tightens hipfire dispersion significantly (28%)
 * and offers a subtle 6% tightening while ADS without eliminating recoil skill.
 */
export function computeLaserSpreadMultiplier(laserOn: boolean, isAds: boolean): number {
  if (!laserOn) return 1.0;
  return isAds ? 0.94 : 0.72;
}

/**
 * Evaluates ballistic damage against an interactive hazard fuel barrel.
 * Below 42% HP the canister punctures and hisses with an unstable 2.4s burn-down fuse;
 * reaching 0 HP triggers an immediate radial detonation.
 */
export function evaluateBarrelDamage(
  barrel: HazardBarrelState,
  damage: number
): BarrelDamageOutcome {
  if (barrel.detonated || damage <= 0) {
    return {
      leakingStarted: false,
      detonatedNow: false,
      hpRemaining: Math.max(0, barrel.hp),
    };
  }
  const wasLeaking = barrel.leaking;
  barrel.hp = Math.max(0, barrel.hp - damage);
  if (barrel.hp <= 0) {
    barrel.detonated = true;
    barrel.leaking = false;
    barrel.fuseTimer = 0;
    return {
      leakingStarted: false,
      detonatedNow: true,
      hpRemaining: 0,
    };
  }
  let leakingStarted = false;
  if (!wasLeaking && barrel.hp <= barrel.maxHp * 0.45) {
    barrel.leaking = true;
    barrel.fuseTimer = 2.4;
    leakingStarted = true;
  }
  return {
    leakingStarted,
    detonatedNow: false,
    hpRemaining: barrel.hp,
  };
}

/**
 * Computes smooth quadratic radial blast damage, camera trauma, and suppression
 * from an exploding hazard canister.
 */
export function computeBlastFalloff(
  distanceMeters: number,
  maxRadius = 8.5,
  maxDamage = 135
): BlastFalloffResult {
  const dist = Math.max(0, distanceMeters);
  if (dist >= maxRadius) {
    return {
      inRadius: false,
      damage: 0,
      trauma: 0,
      suppression: 0,
      triggersChain: false,
    };
  }
  const t = 1 - dist / maxRadius;
  const quad = t * t;
  return {
    inRadius: true,
    damage: Math.round(maxDamage * (0.25 * t + 0.75 * quad)),
    trauma: Number((0.85 * quad + 0.15 * t).toFixed(3)),
    suppression: Number((0.65 * t).toFixed(3)),
    triggersChain: dist <= maxRadius * 0.85,
  };
}

/**
 * Formats match elapsed seconds as a compact bodycam REC timecode (MM:SS).
 */
export function formatBodycamTimecode(elapsedSec: number): string {
  const total = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
