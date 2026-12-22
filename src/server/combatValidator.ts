import type { GameModeId, WallbangMaterial, WeaponId } from '../game/types';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ServerMapOccluder {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  wallbang: WallbangMaterial;
}

export interface AuthoritativeWeaponBallistics {
  baseDamage: number;
  hsMult: number;
  minIntervalMs: number;
  maxRangeMeters: number;
  falloffStartMeters: number;
  minFalloffMult: number;
  /** Maximum angular cone (radians) around server-tracked (yaw, pitch) allowed for spread + 50ms pose tick slack */
  maxAimConeRad: number;
  isMelee: boolean;
}

export const AUTHORITATIVE_WEAPON_BALLISTICS: Record<WeaponId, AuthoritativeWeaponBallistics> = {
  mpt76x: {
    baseDamage: 34,
    hsMult: 2.1,
    minIntervalMs: 75,
    maxRangeMeters: 150,
    falloffStartMeters: 42,
    minFalloffMult: 0.65,
    maxAimConeRad: 0.24,
    isMelee: false,
  },
  ak38: {
    baseDamage: 39,
    hsMult: 2.1,
    minIntervalMs: 85,
    maxRangeMeters: 150,
    falloffStartMeters: 40,
    minFalloffMult: 0.62,
    maxAimConeRad: 0.25,
    isMelee: false,
  },
  kirgiz9: {
    baseDamage: 24,
    hsMult: 1.9,
    minIntervalMs: 55,
    maxRangeMeters: 85,
    falloffStartMeters: 22,
    minFalloffMult: 0.5,
    maxAimConeRad: 0.26,
    isMelee: false,
  },
  bora338: {
    baseDamage: 92,
    hsMult: 2.2,
    minIntervalMs: 650,
    maxRangeMeters: 220,
    falloffStartMeters: 120,
    minFalloffMult: 0.85,
    maxAimConeRad: 0.18,
    isMelee: false,
  },
  turan12: {
    baseDamage: 72,
    hsMult: 1.5,
    minIntervalMs: 360,
    maxRangeMeters: 34,
    falloffStartMeters: 12,
    minFalloffMult: 0.35,
    maxAimConeRad: 0.32,
    isMelee: false,
  },
  sarsilmaz9x: {
    baseDamage: 28,
    hsMult: 2.0,
    minIntervalMs: 110,
    maxRangeMeters: 65,
    falloffStartMeters: 20,
    minFalloffMult: 0.55,
    maxAimConeRad: 0.24,
    isMelee: false,
  },
  kama: {
    baseDamage: 65,
    hsMult: 1.3,
    minIntervalMs: 320,
    maxRangeMeters: 3.0,
    falloffStartMeters: 3.0,
    minFalloffMult: 1.0,
    maxAimConeRad: 0.52,
    isMelee: true,
  },
};

function box(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  wallbang: WallbangMaterial = 'stone'
): ServerMapOccluder {
  return {
    minX: x - w * 0.5,
    maxX: x + w * 0.5,
    minY: y,
    maxY: y + h,
    minZ: z - d * 0.5,
    maxZ: z + d * 0.5,
    wallbang,
  };
}

/**
 * Exact static structural wall, monolith, container, bunker, and cover AABBs
 * synchronized with src/game/maps.ts for server-authoritative LOS & wallbang validation.
 */
const ARENA_OCCLUDERS_BY_MODE: Record<GameModeId, readonly ServerMapOccluder[]> = {
  // Silk Citadel (otuken_5v5)
  otuken_5v5: [
    box(0, 0, -38, 76, 5.8, 2.2, 'stone'),
    box(0, 0, 38, 76, 5.8, 2.2, 'stone'),
    box(-38, 0, 0, 2.2, 5.8, 78, 'stone'),
    box(38, 0, 0, 2.2, 5.8, 78, 'stone'),
    box(-13, 0, -6, 2.2, 4.5, 22, 'stone'),
    box(-13, 0, 17, 2.2, 4.5, 14, 'stone'),
    box(13, 0, -6, 2.2, 4.5, 22, 'stone'),
    box(13, 0, 17, 2.2, 4.5, 14, 'stone'),
    { minX: -1.45, maxX: 1.45, minY: 0, maxY: 8.6, minZ: -3.2, maxZ: -0.8, wallbang: 'stone' },
    box(-4.8, 0, -14, 2.1, 1.25, 1.55, 'wood'),
    box(4.8, 0, -14, 2.1, 1.25, 1.55, 'wood'),
    box(-24, 0, -11, 2.1, 1.38, 2.1, 'wood'),
    box(-21, 0, -26, 1.8, 2.8, 1.8, 'stone'),
    box(23, 0, -10, 2.1, 1.32, 1.5, 'wood'),
  ],

  // Caspian Rig (raid_6v6)
  raid_6v6: [
    box(0, 0, -33.5, 67, 1.25, 0.7, 'metal'),
    box(0, 0, 33.5, 67, 1.25, 0.7, 'metal'),
    box(-33.5, 0, 0, 0.7, 1.25, 67, 'metal'),
    box(33.5, 0, 0, 0.7, 1.25, 67, 'metal'),
    box(0, 0, 0, 6.4, 3.6, 6.4, 'stone'), // Heavy reinforced derrick core (solid steel bulkhead)
    box(-16, 0, 12, 6.5, 2.7, 2.6, 'metal'),
    box(16, 0, -12, 6.5, 2.7, 2.6, 'metal'),
    box(-18, 0, -14, 2.6, 2.7, 6.5, 'metal'),
    box(18, 0, 14, 2.6, 2.7, 6.5, 'metal'),
    box(-7, 0, 16, 2.2, 1.25, 1.5, 'wood'),
    box(7, 0, -16, 2.2, 1.25, 1.5, 'wood'),
  ],

  // Orkhon Valley (steppe_br)
  steppe_br: [
    box(-18, 0, -44, 22, 9.5, 4.6, 'stone'),
    box(18, 0, -44, 22, 9.5, 4.6, 'stone'),
    { minX: -7, maxX: 7, minY: 0, maxY: 7.6, minZ: -45.1, maxZ: -42.9, wallbang: 'metal' },
    box(-28, 0, -10, 7.2, 4.6, 7.2, 'stone'),
    { minX: -1.5, maxX: 1.5, minY: 0, maxY: 9.5, minZ: -7.2, maxZ: -4.8, wallbang: 'stone' },
    { minX: 14.3, maxX: 17.7, minY: 0, maxY: 1.8, minZ: 9.8, maxZ: 14.2, wallbang: 'metal' },
    { minX: -19.7, maxX: -16.3, minY: 0, maxY: 1.8, minZ: 13.8, maxZ: 18.2, wallbang: 'metal' },
    box(-10, 0, 8, 1.6, 1.15, 1.6, 'wood'),
    box(11, 0, -14, 1.6, 1.15, 1.6, 'wood'),
    box(-20, 0, -24, 1.6, 1.15, 1.6, 'wood'),
    box(24, 0, -4, 1.6, 1.15, 1.6, 'wood'),
    box(0, 0, 18, 1.6, 1.15, 1.6, 'wood'),
  ],

  // Altai Vault (caravan_extraction)
  caravan_extraction: [
    box(0, 0, -34, 70, 8.4, 2, 'stone'),
    box(0, 0, 34, 70, 8.4, 2, 'stone'),
    box(-34, 0, 0, 2, 8.4, 70, 'stone'),
    box(34, 0, 0, 2, 8.4, 70, 'stone'),
    box(-12, 0, -6, 2.2, 8.4, 2.2, 'stone'),
    box(12, 0, -6, 2.2, 8.4, 2.2, 'stone'),
    box(-12, 0, 10, 2.2, 8.4, 2.2, 'stone'),
    box(12, 0, 10, 2.2, 8.4, 2.2, 'stone'),
    { minX: -1.45, maxX: 1.45, minY: 0, maxY: 6.2, minZ: -3.2, maxZ: -0.8, wallbang: 'metal' },
    box(-6, 0, 14, 2.2, 1.25, 1.5, 'wood'),
    box(6, 0, 14, 2.2, 1.25, 1.5, 'wood'),
    box(-24, 0, -8, 1.8, 2.4, 1.2, 'metal'),
  ],
};

export function getArenaLosOccluders(mode: GameModeId): readonly ServerMapOccluder[] {
  return ARENA_OCCLUDERS_BY_MODE[mode] ?? ARENA_OCCLUDERS_BY_MODE.raid_6v6;
}

/**
 * Unit forward vector matching Three.js camera Euler order 'YXZ' (rotation.set(pitch, yaw, roll)).
 */
export function forwardFromYawPitch(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

export function normalizeVec3(v: Vec3): Vec3 | null {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) return null;
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * 3D segment vs AABB slab intersection. Returns hit t in [0, 1] or null.
 */
export function segmentIntersectsAabb(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxRef: ServerMapOccluder
): number | null {
  let tmin = 0;
  let tmax = 1;

  const checkAxis = (a: number, b: number, lo: number, hi: number): boolean => {
    const d = b - a;
    if (Math.abs(d) < 1e-8) {
      return a >= lo && a <= hi;
    }
    let t1 = (lo - a) / d;
    let t2 = (hi - a) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(ax, bx, boxRef.minX, boxRef.maxX)) return null;
  if (!checkAxis(ay, by, boxRef.minY, boxRef.maxY)) return null;
  if (!checkAxis(az, bz, boxRef.minZ, boxRef.maxZ)) return null;
  if (tmax < 0 || tmin > 1) return null;
  return Math.max(0, tmin);
}

/**
 * Ray-sphere intersection (for authoritative head hitbox). Returns nearest distance t >= 0 or null.
 */
export function rayIntersectsSphere(
  origin: Vec3,
  dir: Vec3,
  center: Vec3,
  radius: number,
  maxDist: number
): number | null {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = -b - sq;
  if (t1 >= 0 && t1 <= maxDist) return t1;
  const t2 = -b + sq;
  if (t2 >= 0 && t2 <= maxDist) return t2;
  return null;
}

/**
 * Ray vs finite vertical cylinder intersection (for authoritative torso/body hitbox).
 * Returns nearest distance t in [0, maxDist] or null.
 */
export function rayIntersectsVerticalCylinder(
  origin: Vec3,
  dir: Vec3,
  cx: number,
  cz: number,
  yMin: number,
  yMax: number,
  radius: number,
  maxDist: number
): number | null {
  const ox = origin.x - cx;
  const oz = origin.z - cz;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;

  let bestT: number | null = null;
  const consider = (t: number) => {
    if (t < 0 || t > maxDist) return;
    const hitY = origin.y + dir.y * t;
    if (hitY >= yMin && hitY <= yMax) {
      if (bestT === null || t < bestT) bestT = t;
    }
  };

  if (a > 1e-8) {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      consider((-b - sq) / (2 * a));
      consider((-b + sq) / (2 * a));
    }
  } else if (c <= 0) {
    // Ray travels vertically inside cylinder footprint
    if (origin.y >= yMin && origin.y <= yMax) return 0;
  }

  // Check top and bottom caps for steep downward/upward shots
  if (Math.abs(dir.y) > 1e-8) {
    for (const capY of [yMin, yMax]) {
      const t = (capY - origin.y) / dir.y;
      if (t >= 0 && t <= maxDist) {
        const hx = origin.x + dir.x * t - cx;
        const hz = origin.z + dir.z * t - cz;
        if (hx * hx + hz * hz <= radius * radius) {
          if (bestT === null || t < bestT) bestT = t;
        }
      }
    }
  }

  return bestT;
}

export type ShotRejectReason =
  | 'INVALID_AIM_DIR'
  | 'AIM_CONE_MISMATCH'
  | 'OUT_OF_RANGE'
  | 'RAY_MISS'
  | 'OCCLUDED_BY_WALL';

export interface AuthoritativeShotInput {
  mode: GameModeId;
  weaponId: WeaponId;
  attacker: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    crouchBlend: number;
  };
  target: {
    x: number;
    y: number;
    z: number;
    crouchBlend: number;
  };
  /** Optional client-reported shot ray direction; must remain strictly inside weapon spread cone of attacker's server yaw/pitch */
  claimedAimDir?: Vec3;
  /** Optional override occluders (defaults to arena geometry for mode) */
  occluders?: readonly ServerMapOccluder[];
}

export type AuthoritativeShotValidation =
  | {
      hit: false;
      rejectReason: ShotRejectReason;
    }
  | {
      hit: true;
      isHeadshot: boolean;
      distanceMeters: number;
      wallbanged: boolean;
      damage: number;
    };

/**
 * Pure server-authoritative PvP hit verifier:
 * 1. Derives shooter eye position and checks claimed aim ray stays within weapon spread cone of server (yaw, pitch).
 * 2. Intersects ray against lag-compensated target head sphere & torso cylinder within weapon max range.
 * 3. Determines headshot vs body strictly on the server (never trusts client isHeadshot claims).
 * 4. Casts 3D segment against arena AABB occluders to block solid walls and apply wallbang damage attenuation.
 * 5. Computes authoritative range falloff and final damage.
 */
export function validateAuthoritativeShot(input: AuthoritativeShotInput): AuthoritativeShotValidation {
  const spec = AUTHORITATIVE_WEAPON_BALLISTICS[input.weaponId];
  const eyeH = input.attacker.crouchBlend > 0.5 ? 1.18 : 1.62;
  const eye: Vec3 = {
    x: input.attacker.x,
    y: input.attacker.y + eyeH,
    z: input.attacker.z,
  };

  const serverForward = forwardFromYawPitch(input.attacker.yaw, input.attacker.pitch);
  let dir = serverForward;

  if (input.claimedAimDir) {
    const norm = normalizeVec3(input.claimedAimDir);
    if (!norm) {
      return { hit: false, rejectReason: 'INVALID_AIM_DIR' };
    }
    const dot = Math.max(-1, Math.min(1, norm.x * serverForward.x + norm.y * serverForward.y + norm.z * serverForward.z));
    const angle = Math.acos(dot);
    if (angle > spec.maxAimConeRad) {
      return { hit: false, rejectReason: 'AIM_CONE_MISMATCH' };
    }
    dir = norm;
  }

  // Target articulated hitbox dimensions synchronized with models.ts & remotePlayerDirector.ts
  const crouchClamped = Math.max(0, Math.min(1, input.target.crouchBlend));
  const scaleY = 1 - crouchClamped * 0.1;
  const headCenter: Vec3 = {
    x: input.target.x,
    y: input.target.y + 1.56 * scaleY,
    z: input.target.z,
  };
  const headRadius = 0.24;
  const bodyYMin = input.target.y;
  const bodyYMax = input.target.y + 1.44 * scaleY;
  const bodyRadius = 0.42;

  const approxDist = Math.hypot(
    input.target.x - eye.x,
    input.target.y + 1.1 * scaleY - eye.y,
    input.target.z - eye.z
  );
  if (approxDist - bodyRadius > spec.maxRangeMeters) {
    return { hit: false, rejectReason: 'OUT_OF_RANGE' };
  }

  const headT = rayIntersectsSphere(eye, dir, headCenter, headRadius, spec.maxRangeMeters);
  const bodyT = rayIntersectsVerticalCylinder(
    eye,
    dir,
    input.target.x,
    input.target.z,
    bodyYMin,
    bodyYMax,
    bodyRadius,
    spec.maxRangeMeters
  );

  if (headT === null && bodyT === null) {
    return { hit: false, rejectReason: 'RAY_MISS' };
  }

  // Authoritative headshot determination (never trusts client claim)
  const isHeadshot = headT !== null && (bodyT === null || headT <= bodyT + 0.12);
  const hitDist = isHeadshot ? headT! : bodyT!;

  const hitPoint: Vec3 = {
    x: eye.x + dir.x * hitDist,
    y: eye.y + dir.y * hitDist,
    z: eye.z + dir.z * hitDist,
  };

  // Authoritative Line-of-Sight & Wallbang occlusion check against arena geometry
  const occluders = input.occluders ?? getArenaLosOccluders(input.mode);
  let wallbangMult = 1.0;
  let penetrations = 0;

  for (let i = 0; i < occluders.length; i++) {
    const occ = occluders[i];
    const t = segmentIntersectsAabb(eye.x, eye.y, eye.z, hitPoint.x, hitPoint.y, hitPoint.z, occ);
    if (t === null || t <= 0.002 || t >= 0.995) continue;

    if (spec.isMelee || occ.wallbang === 'stone') {
      return { hit: false, rejectReason: 'OCCLUDED_BY_WALL' };
    }
    penetrations += 1;
    if (penetrations > 1) {
      return { hit: false, rejectReason: 'OCCLUDED_BY_WALL' };
    }
    wallbangMult = occ.wallbang === 'wood' ? 0.65 : 0.45;
  }

  // Authoritative distance falloff
  let rangeMult = 1.0;
  if (hitDist > spec.falloffStartMeters && spec.maxRangeMeters > spec.falloffStartMeters) {
    const frac = Math.min(
      1,
      (hitDist - spec.falloffStartMeters) / (spec.maxRangeMeters - spec.falloffStartMeters)
    );
    rangeMult = 1 - frac * (1 - spec.minFalloffMult);
  }

  const rawDamage = spec.baseDamage * (isHeadshot ? spec.hsMult : 1) * rangeMult * wallbangMult;
  const damage = Math.max(1, Math.round(rawDamage));

  return {
    hit: true,
    isHeadshot,
    distanceMeters: Number(hitDist.toFixed(2)),
    wallbanged: penetrations > 0,
    damage,
  };
}
