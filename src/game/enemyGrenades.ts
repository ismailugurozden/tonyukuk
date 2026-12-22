export const ENEMY_GRENADE_FUSE_SEC = 2.15;
export const ENEMY_GRENADE_BLAST_RADIUS = 6.8;
export const ENEMY_GRENADE_MAX_DAMAGE = 58;
export const ENEMY_GRENADE_SQUAD_COOLDOWN_SEC = 13.5;

export interface GrenadeThrowCheckInput {
  archetype: 'breacher' | 'marksman' | 'heavy';
  distanceToPlayer: number;
  hasLineOfSight: boolean;
  alertLevel: number;
  squadCooldown: number;
  activeEnemyGrenades: number;
  playerAlive: boolean;
}

/**
 * Determines whether a hostile should flush the player with a tactical frag grenade.
 * Marksmen stay at range with precision rifles; breachers and heavies lob grenades
 * when an alerted player is within throwing range (7–24m) and the squad cooldown allows.
 */
export function shouldThrowFlushGrenade(input: GrenadeThrowCheckInput): boolean {
  if (!input.playerAlive) return false;
  if (input.archetype === 'marksman') return false;
  if (input.squadCooldown > 0 || input.activeEnemyGrenades >= 1) return false;
  if (input.alertLevel < 0.75) return false;
  if (input.distanceToPlayer < 7 || input.distanceToPlayer > 24) return false;
  // Prefer flushing players behind cover (!hasLineOfSight), but allow mid-range pressure
  return !input.hasLineOfSight || input.distanceToPlayer >= 11;
}

/**
 * Computes a physically plausible ballistic arc launch velocity so the grenade lands near
 * (targetX, targetY, targetZ) with an overhead lob that clears waist-high cover.
 */
export function computeGrenadeLaunchVelocity(
  fromX: number,
  fromY: number,
  fromZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  gravity = 16.5
): { vx: number; vy: number; vz: number; flightTime: number } {
  const dx = targetX - fromX;
  const dz = targetZ - fromZ;
  const dy = targetY - fromY;
  const horizDist = Math.max(0.5, Math.hypot(dx, dz));
  // Flight time scales smoothly with distance (~0.75s to ~1.45s)
  const flightTime = Math.max(0.72, Math.min(1.45, 0.55 + horizDist * 0.042));
  const vx = dx / flightTime;
  const vz = dz / flightTime;
  const vy = (dy + 0.5 * gravity * flightTime * flightTime) / flightTime;
  return { vx, vy, vz, flightTime };
}

export interface GrenadeDangerResult {
  inDanger: boolean;
  distanceMeters: number;
  fuseRemaining: number;
  directionRad: number;
}

/**
 * Evaluates closest live enemy grenade threat relative to the player for HUD warning display.
 */
export function evaluateGrenadeDanger(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  grenades: ReadonlyArray<{ active: boolean; x: number; z: number; fuse: number }>,
  warningRadius = 8.0
): GrenadeDangerResult {
  let closestDist = Infinity;
  let closestFuse = 0;
  let closestX = 0;
  let closestZ = 0;

  for (const g of grenades) {
    if (!g.active) continue;
    const d = Math.hypot(g.x - playerX, g.z - playerZ);
    if (d <= warningRadius && d < closestDist) {
      closestDist = d;
      closestFuse = Math.max(0, g.fuse);
      closestX = g.x;
      closestZ = g.z;
    }
  }

  if (!Number.isFinite(closestDist)) {
    return { inDanger: false, distanceMeters: 0, fuseRemaining: 0, directionRad: 0 };
  }

  const dx = closestX - playerX;
  const dz = closestZ - playerZ;
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);
  const forwardDot = dx * fwdX + dz * fwdZ;
  const rightDot = dx * rightX + dz * rightZ;
  const directionRad = Math.atan2(rightDot, forwardDot);

  return {
    inDanger: true,
    distanceMeters: Math.round(closestDist * 10) / 10,
    fuseRemaining: Number(closestFuse.toFixed(1)),
    directionRad,
  };
}

/**
 * Linear-quadratic blast falloff for enemy frag detonation damage.
 */
export function computeGrenadeBlastDamage(
  distanceMeters: number,
  radius = ENEMY_GRENADE_BLAST_RADIUS,
  maxDamage = ENEMY_GRENADE_MAX_DAMAGE
): number {
  if (distanceMeters >= radius) return 0;
  const norm = Math.max(0, 1 - distanceMeters / radius);
  return Math.round(maxDamage * (0.25 + 0.75 * norm * norm));
}
