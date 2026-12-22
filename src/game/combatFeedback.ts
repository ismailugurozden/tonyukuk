/**
 * Pure combat feedback math:
 * - Relative bearing angle for directional incoming damage indicators
 * - Supersonic bullet near-miss intensity & stereo pan
 * - Smooth tactical weapon inspect pose curve
 */

export interface InspectPose {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes the screen-space clockwise rotation angle (in radians, 0 = straight ahead / top of screen,
 * +PI/2 = right, -PI/2 = left, PI = behind) from player position & yaw to an attacker position.
 * Matches Three.js FPS camera convention: forward = (-sin(yaw), -cos(yaw)), right = (cos(yaw), -sin(yaw)).
 */
export function computeDamageIndicatorAngle(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  attackerX: number,
  attackerZ: number
): number {
  const dx = attackerX - playerX;
  const dz = attackerZ - playerZ;
  if (Math.hypot(dx, dz) < 0.001) return 0;

  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  const forwardDot = dx * fwdX + dz * fwdZ;
  const rightDot = dx * rightX + dz * rightZ;

  // atan2(right, forward): 0 = top (front), +PI/2 = right, -PI/2 = left, ±PI = behind
  return Math.atan2(rightDot, forwardDot);
}

/**
 * Computes supersonic bullet near-miss intensity (0..1) and stereo pan (-1..+1)
 * for a missed shot passing near the player's camera position.
 */
export function computeNearMissFactor(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  passX: number,
  passZ: number,
  maxRadius = 2.2
): { intensity: number; pan: number } {
  const dx = passX - playerX;
  const dz = passZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist > maxRadius) {
    return { intensity: 0, pan: 0 };
  }
  const intensity = clamp(1 - dist / maxRadius, 0.15, 1);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);
  const pan = dist > 0.001 ? clamp((dx * rightX + dz * rightZ) / dist, -1, 1) : 0;
  return { intensity, pan };
}

/**
 * Smooth 3-stage tactical firearm inspect pose (lift & tilt left -> roll showcase -> return to ready).
 */
export function computeInspectPose(progress: number): InspectPose {
  const t = clamp(progress, 0, 1);
  if (t <= 0 || t >= 1) {
    return { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };
  }
  const env = Math.sin(t * Math.PI);
  const slowRoll = Math.sin(t * Math.PI * 2) * 0.22;
  return {
    posX: -0.095 * env,
    posY: 0.048 * env,
    posZ: 0.085 * env,
    rotX: 0.16 * env,
    rotY: 0.62 * env + slowRoll * 0.4,
    rotZ: 0.42 * env - slowRoll,
  };
}

export interface CombatShockGrading {
  /** Rec.709 luminance desaturation factor in [0, 0.42] for TSL post-processing. */
  desaturation: number;
  /** Animated TSL sensor ISO grain amplitude (0 when baseGrain <= 0). */
  grainStrength: number;
}

/**
 * Pure Bodycam / Unrecord combat shock curve driven by gunfire suppression (0..1)
 * and critical vitality (<35% HP). Respects graphics quality by returning zero
 * when the quality preset disables post-grain (`baseGrain <= 0`).
 */
export function computeCombatShockGrading(
  suppression: number,
  hp: number,
  maxHp: number,
  baseGrain: number
): CombatShockGrading {
  const safeBase = Math.max(0, baseGrain);
  if (safeBase <= 0) {
    return { desaturation: 0, grainStrength: 0 };
  }
  const sup = clamp(Number.isFinite(suppression) ? suppression : 0, 0, 1);
  const hpRatio = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 1;
  const lowHpFactor = hpRatio < 0.35 ? clamp((0.35 - hpRatio) / 0.35, 0, 1) : 0;

  const desaturation = clamp(sup * 0.24 + lowHpFactor * 0.28, 0, 0.42);
  const grainStrength = clamp(safeBase + sup * 0.022 + lowHpFactor * 0.018, safeBase, 0.068);
  return { desaturation, grainStrength };
}

