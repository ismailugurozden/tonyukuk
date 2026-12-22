export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface AabbLike {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  vaultable?: boolean;
  disabled?: boolean;
}

export interface SunGlareTarget {
  glare: number;
  exposureScale: number;
  alignment: number;
  occluded: boolean;
}

export interface SunGlareInput {
  useSky: boolean;
  cameraPos: Vec3Like;
  cameraForward: Vec3Like;
  sunDir: Vec3Like;
  colliders?: readonly AabbLike[];
  isAds?: boolean;
  isTitleFlyover?: boolean;
  quality?: 'ultra' | 'high' | 'balanced';
}

export interface SunResponseState {
  glare: number;
  exposureScale: number;
  occluded: boolean;
}

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure slab ray-AABB intersection test.
 * Returns true if any solid, non-vaultable, non-disabled box blocks the ray toward the sun.
 */
export function isSunOccludedByAabbs(
  origin: Vec3Like,
  sunDir: Vec3Like,
  colliders?: readonly AabbLike[],
  maxDist = 140
): boolean {
  if (!colliders || colliders.length === 0) return false;
  const lenSq = sunDir.x * sunDir.x + sunDir.y * sunDir.y + sunDir.z * sunDir.z;
  if (lenSq < 1e-8) return false;
  const invLen = 1 / Math.sqrt(lenSq);
  const dx = sunDir.x * invLen;
  const dy = sunDir.y * invLen;
  const dz = sunDir.z * invLen;

  const minHitT = 0.25;

  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    if (box.disabled || box.vaultable) continue;
    // Ignore ground slabs whose top is below eye level unless camera is directly under them
    if (box.maxY <= origin.y - 0.1) continue;

    let tMin = minHitT;
    let tMax = maxDist;

    // X slab
    if (Math.abs(dx) < 1e-7) {
      if (origin.x < box.minX || origin.x > box.maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (box.minX - origin.x) * inv;
      let t2 = (box.maxX - origin.x) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    // Y slab
    if (Math.abs(dy) < 1e-7) {
      if (origin.y < box.minY || origin.y > box.maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (box.minY - origin.y) * inv;
      let t2 = (box.maxY - origin.y) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-7) {
      if (origin.z < box.minZ || origin.z > box.maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (box.minZ - origin.z) * inv;
      let t2 = (box.maxZ - origin.z) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMax >= minHitT && tMin <= maxDist) {
      return true;
    }
  }

  return false;
}

/**
 * Computes physically motivated solar glare intensity and eye-adaptation exposure scale.
 * Keeps HDR cinema flare alive when glancing at an unobstructed sun while protecting
 * sightlines behind cover, inside interiors, and during ADS precision aiming.
 */
export function computeSunGlareTarget(input: SunGlareInput): SunGlareTarget {
  if (!input.useSky) {
    return { glare: 0, exposureScale: 1.0, alignment: 0, occluded: true };
  }

  const fwdLen = Math.hypot(input.cameraForward.x, input.cameraForward.y, input.cameraForward.z);
  const sunLen = Math.hypot(input.sunDir.x, input.sunDir.y, input.sunDir.z);
  if (fwdLen < 1e-6 || sunLen < 1e-6) {
    return { glare: 0, exposureScale: 1.0, alignment: 0, occluded: false };
  }

  const dot =
    (input.cameraForward.x * input.sunDir.x +
      input.cameraForward.y * input.sunDir.y +
      input.cameraForward.z * input.sunDir.z) /
    (fwdLen * sunLen);

  // Active only inside ~52 deg cone around sun, ramping cleanly toward ~14 deg center
  const alignment = smoothstep(0.615, 0.97, dot);

  // Check cover/arch/wall occlusion whenever the sun is anywhere near the front hemisphere
  const occluded =
    dot > 0.35 && isSunOccludedByAabbs(input.cameraPos, input.sunDir, input.colliders);

  // Restrained glare ceiling preserves golden-hour craft without whiteout wash
  const baseCeiling = input.isTitleFlyover ? 0.4 : 0.55;
  const qualityScale = input.quality === 'ultra' || !input.quality ? 1.0 : 0.0;
  const occlusionScale = occluded ? 0.0 : 1.0;
  const adsScale = input.isAds ? 0.25 : 1.0;

  const glare = clamp01(alignment * baseCeiling * occlusionScale * adsScale * qualityScale);

  // Keep exposure rock-steady at 1.0 so moving past pillars or turning never dims/pumps the scene
  const exposureScale = 1.0;

  return {
    glare,
    exposureScale,
    alignment,
    occluded,
  };
}

export function createSunResponseState(): SunResponseState {
  return {
    glare: 0,
    exposureScale: 1.0,
    occluded: false,
  };
}

/**
 * Asymmetric exponential smoothing so flare responds crisply entering direct sun
 * and relaxes naturally when turning away or ducking behind cover.
 */
export function stepSunResponseState(
  prev: SunResponseState,
  target: SunGlareTarget,
  dt: number
): SunResponseState {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const glareRate = target.glare > prev.glare ? 7.5 : 3.2;
  const expRate = target.exposureScale < prev.exposureScale ? 2.6 : 1.5;

  const gAlpha = 1 - Math.exp(-glareRate * safeDt);
  const eAlpha = 1 - Math.exp(-expRate * safeDt);

  return {
    glare: clamp01(prev.glare + (target.glare - prev.glare) * gAlpha),
    exposureScale: Math.max(
      0.82,
      Math.min(1.06, prev.exposureScale + (target.exposureScale - prev.exposureScale) * eAlpha)
    ),
    occluded: target.occluded,
  };
}
