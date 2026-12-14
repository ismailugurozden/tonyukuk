/**
 * Pure Tactical AI Perception (Vision Cone + Acoustic Hearing) & Cover Selection Planner.
 * Zero Three.js dependencies so behavior trees and cover scoring can be unit-tested cleanly.
 */

export interface CoverBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  disabled?: boolean;
}

export interface VisionCheckInput {
  enemyX: number;
  enemyZ: number;
  enemyYaw: number;
  targetX: number;
  targetZ: number;
  maxRange: number;
  /** Half-angle of forward vision cone in radians (default ~65° => 130° FOV) */
  halfFovRad?: number;
  /** Proximity sixth-sense radius in meters where enemy detects target even from behind */
  proximityRadius?: number;
  isTargetCloaked?: boolean;
  isTargetInSmoke?: boolean;
  isTargetCrouching?: boolean;
  hasLineOfSight: boolean;
}

export interface SoundStimulusInput {
  soundX: number;
  soundZ: number;
  enemyX: number;
  enemyZ: number;
  kind: 'gunshot_loud' | 'gunshot_suppressed' | 'footstep_run' | 'explosion' | 'silent';
}

export interface CoverSearchInput {
  enemyX: number;
  enemyZ: number;
  threatX: number;
  threatZ: number;
  colliders: CoverBox[];
  arenaBound: number;
  /** Existing cover spots taken by squadmates so enemies fan out instead of stacking */
  occupiedSpots?: Array<{ x: number; z: number }>;
  preferredMinDist?: number;
  preferredMaxDist?: number;
}

export interface CoverSpot {
  x: number;
  z: number;
  peekX: number;
  peekZ: number;
  coverHeight: number;
  score: number;
}

/**
 * Checks if a 2D segment from (ax, az) to (bx, bz) intersects an axis-aligned rectangle (slab test).
 */
export function segmentIntersectsBox2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: CoverBox
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    let t1 = (box.minX - ax) / dx;
    let t2 = (box.maxX - ax) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    let t1 = (box.minZ - az) / dz;
    let t2 = (box.maxZ - az) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return tmax >= 0 && tmin <= 1;
}

/**
 * Vision cone + stealth + proximity awareness check.
 * Enemy forward vector matches Three.js root.rotation.y = Math.atan2(dx, dz) => forward = (sin(yaw), cos(yaw)).
 */
export function canEnemyPerceiveTarget(input: VisionCheckInput): boolean {
  if (input.isTargetCloaked || input.isTargetInSmoke || !input.hasLineOfSight) {
    return false;
  }
  const dx = input.targetX - input.enemyX;
  const dz = input.targetZ - input.enemyZ;
  const dist = Math.hypot(dx, dz);
  const effectiveRange = input.isTargetCrouching ? input.maxRange * 0.85 : input.maxRange;
  if (dist > effectiveRange) return false;

  const prox = input.proximityRadius ?? 6.2;
  if (dist <= prox) return true;

  const halfFov = input.halfFovRad ?? 1.15; // ~66 deg each side => 132 deg total FOV
  const fwdX = Math.sin(input.enemyYaw);
  const fwdZ = Math.cos(input.enemyYaw);
  const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.0001, dist);
  return dot >= Math.cos(halfFov);
}

/**
 * Evaluates whether an enemy hears a tactical sound event (respecting 0 dB stealth).
 */
export function evaluateSoundStimulus(input: SoundStimulusInput): { heard: boolean; urgency: number } {
  if (input.kind === 'silent') {
    return { heard: false, urgency: 0 };
  }
  const radiusByKind: Record<Exclude<SoundStimulusInput['kind'], 'silent'>, number> = {
    gunshot_loud: 44,
    gunshot_suppressed: 13,
    footstep_run: 13.5,
    explosion: 56,
  };
  const maxRadius = radiusByKind[input.kind];
  const dist = Math.hypot(input.soundX - input.enemyX, input.soundZ - input.enemyZ);
  if (dist > maxRadius) {
    return { heard: false, urgency: 0 };
  }
  const urgency = Math.max(0.15, 1 - dist / maxRadius);
  return { heard: true, urgency };
}

function pointInsideAnyCollider(
  x: number,
  z: number,
  radius: number,
  colliders: CoverBox[]
): boolean {
  for (const b of colliders) {
    if (b.disabled || b.maxY < 0.5 || b.minY > 1.6) continue;
    if (x + radius > b.minX && x - radius < b.maxX && z + radius > b.minZ && z - radius < b.maxZ) {
      return true;
    }
  }
  return false;
}

/**
 * Selects the highest-scoring tactical cover spot behind an arena collider that blocks
 * line of sight from the threat while maintaining a viable peek & engagement distance.
 */
export function findBestCoverSpot(input: CoverSearchInput): CoverSpot | null {
  const {
    enemyX,
    enemyZ,
    threatX,
    threatZ,
    colliders,
    arenaBound,
    occupiedSpots = [],
    preferredMinDist = 7.5,
    preferredMaxDist = 25,
  } = input;

  let best: CoverSpot | null = null;
  const clearance = 0.85;
  const bound = arenaBound - 1.5;

  for (const box of colliders) {
    if (box.disabled) continue;
    const height = box.maxY - box.minY;
    const widthX = box.maxX - box.minX;
    const widthZ = box.maxZ - box.minZ;
    // Eligible solid ground-level cover (waist-high sandbags/crates up to pillars/walls, not thin/huge boundary walls)
    if (box.minY > 0.35 || height < 1.05 || Math.max(widthX, widthZ) < 1.0) continue;
    if (widthX > 18 || widthZ > 18) continue;

    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;
    const enemyToBox = Math.hypot(cx - enemyX, cz - enemyZ);
    if (enemyToBox > 22) continue;

    // Evaluate 4 faces of this obstacle as cover candidates
    const candidates: Array<{ x: number; z: number; peekX: number; peekZ: number }> = [
      { x: cx, z: box.minZ - clearance, peekX: box.maxX + 0.9, peekZ: box.minZ - clearance },
      { x: cx, z: box.maxZ + clearance, peekX: box.minX - 0.9, peekZ: box.maxZ + clearance },
      { x: box.minX - clearance, z: cz, peekX: box.minX - clearance, peekZ: box.maxZ + 0.9 },
      { x: box.maxX + clearance, z: cz, peekX: box.maxX + clearance, peekZ: box.minZ - 0.9 },
    ];

    for (const cand of candidates) {
      if (Math.abs(cand.x) > bound || Math.abs(cand.z) > bound) continue;
      if (pointInsideAnyCollider(cand.x, cand.z, 0.52, colliders)) continue;

      // Must actually place THIS obstacle between the cover spot and the player!
      if (!segmentIntersectsBox2D(cand.x, cand.z, threatX, threatZ, box)) continue;

      const distToEnemy = Math.hypot(cand.x - enemyX, cand.z - enemyZ);
      const distToThreat = Math.hypot(cand.x - threatX, cand.z - threatZ);
      if (distToThreat < 4.0) continue;

      // Score: closer to enemy is faster to reach, optimal range to threat, penalize crowding
      let score = 40 - distToEnemy * 1.45;
      if (distToThreat >= preferredMinDist && distToThreat <= preferredMaxDist) {
        score += 18;
      } else {
        score -= Math.min(20, Math.abs(distToThreat - (preferredMinDist + preferredMaxDist) * 0.5) * 0.7);
      }
      // Bonus for full-height cover (>= 1.6m)
      if (height >= 1.6) score += 6;

      // Penalize spots already claimed by another squadmate
      for (const occ of occupiedSpots) {
        if (Math.hypot(cand.x - occ.x, cand.z - occ.z) < 2.6) {
          score -= 28;
        }
      }

      if (!best || score > best.score) {
        best = {
          x: cand.x,
          z: cand.z,
          peekX: Math.max(-bound, Math.min(bound, cand.peekX)),
          peekZ: Math.max(-bound, Math.min(bound, cand.peekZ)),
          coverHeight: height,
          score,
        };
      }
    }
  }

  return best;
}

export interface SquadAlertMember {
  id: string;
  x: number;
  z: number;
  alive: boolean;
  stunned: boolean;
  alertLevel: number;
}

/**
 * Returns IDs of nearby living, unstunned squadmates within radio callout range
 * who should transition from patrol into coordinated flanking/investigation.
 */
export function propagateSquadAlert(
  callerId: string,
  callerX: number,
  callerZ: number,
  squad: SquadAlertMember[],
  radioRange = 20
): string[] {
  const alertedIds: string[] = [];
  for (const m of squad) {
    if (!m.alive || m.stunned || m.id === callerId) continue;
    if (m.alertLevel >= 0.7) continue;
    if (Math.hypot(m.x - callerX, m.z - callerZ) <= radioRange) {
      alertedIds.push(m.id);
    }
  }
  return alertedIds;
}

/**
 * Distance-scaled hit chance for hostile fire.
 *
 * Inside `sweetSpot` metres the shooter keeps its full base accuracy. Beyond it the chance
 * decays linearly and bottoms out at `MIN_RANGE_ACCURACY` at `maxRange`. The floor is not
 * zero on purpose: a completely harmless long-range enemy reads as broken AI rather than as
 * being at a disadvantage.
 *
 * Keeping this pure and separate from the director lets the falloff be unit-tested without
 * stubbing the whole engine.
 */
export const MIN_RANGE_ACCURACY = 0.12;

export function computeHitChance(
  baseAccuracy: number,
  distance: number,
  maxRange: number,
  sweetSpot = 12
): number {
  if (!Number.isFinite(distance) || distance <= sweetSpot) return baseAccuracy;
  if (!Number.isFinite(maxRange) || maxRange <= sweetSpot) return MIN_RANGE_ACCURACY;
  const t = Math.min(1, (distance - sweetSpot) / (maxRange - sweetSpot));
  return Math.max(MIN_RANGE_ACCURACY, baseAccuracy * (1 - t) + MIN_RANGE_ACCURACY * t);
}
