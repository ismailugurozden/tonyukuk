/**
 * Pure, Three.js-free math helpers driving layered 3D explosion VFX curves.
 *
 * Kept dependency-free so the exact flash, fireball, shockwave, dome, plume, and
 * billowing smoke timelines can be verified directly via `node:test`.
 */

export type ExplosionKind = 'barrel' | 'grenade' | 'bomb' | 'turret' | 'mortar' | 'emp';

export interface ExplosionPhaseSample {
  /** Normalized overall lifetime progress in [0, 1]. */
  progress: number;
  /** Incandescent white-hot core sphere scale (0 when finished). */
  flashScale: number;
  /** Incandescent flash opacity [0, 1]. */
  flashOpacity: number;
  /** Inner turbulent plasma fireball scale. */
  innerFireScale: number;
  /** Inner fireball normalized progress [0, 1] for color ramp & dissolve. */
  innerFireProgress: number;
  /** Inner fireball opacity [0, 1]. */
  innerFireOpacity: number;
  /** Outer rolling amber-to-crimson fireball shell scale. */
  outerFireScale: number;
  /** Outer fireball normalized progress [0, 1]. */
  outerFireProgress: number;
  /** Outer fireball opacity [0, 1]. */
  outerFireOpacity: number;
  /** Outer fireball vertical rise offset in meters (pre-scale). */
  outerFireRise: number;
  /** Flat ground shockwave ring scale. */
  shockRingScale: number;
  /** Ground shockwave ring opacity [0, 1]. */
  shockRingOpacity: number;
  /** Expanding translucent pressure hemisphere dome scale. */
  domeScale: number;
  /** Pressure dome opacity [0, 1]. */
  domeOpacity: number;
  /** Jagged vertical flame-tongue plume scale Y. */
  plumeScaleY: number;
  /** Jagged flame-tongue plume scale XZ. */
  plumeScaleXZ: number;
  /** Flame-tongue plume opacity [0, 1]. */
  plumeOpacity: number;
  /** Warm orange under-lighting intensity illuminating rising smoke [0, 1]. */
  smokeHeatGlow: number;
  /** Master billowing smoke envelope [0, 1] (rises early, lingers, fades smoothly). */
  smokeEnvelope: number;
  /** True once every visual layer has finished and the pooled slot can be recycled. */
  done: boolean;
}

export interface ExplosionKindConfig {
  durationSec: number;
  scorchRadius: number;
  lightIntensity: number;
  lightColor: number;
  flashColor: number;
  fireCoreColor: number;
  fireMidColor: number;
  fireEdgeColor: number;
  ringColor: number;
  smokeBaseColor: number;
  sparkPrimaryColor: number;
  sparkSecondaryColor: number;
  debrisColor: number;
  sparkCount: number;
  emberCount: number;
  debrisCount: number;
  cameraTraumaBoost: number;
}

const DEFAULT_EXPLOSION_CONFIG: ExplosionKindConfig = {
  durationSec: 3.4,
  scorchRadius: 3.6,
  lightIntensity: 145,
  lightColor: 0xff7b29,
  flashColor: 0xfff7d1,
  fireCoreColor: 0xffea8a,
  fireMidColor: 0xff5a0c,
  fireEdgeColor: 0x7c1505,
  ringColor: 0xffbd59,
  smokeBaseColor: 0x26211d,
  sparkPrimaryColor: 0xfff08a,
  sparkSecondaryColor: 0xff6b1a,
  debrisColor: 0x1e1a17,
  sparkCount: 30,
  emberCount: 24,
  debrisCount: 16,
  cameraTraumaBoost: 0.25,
};

export const EXPLOSION_CONFIGS: Record<ExplosionKind, ExplosionKindConfig> = {
  barrel: DEFAULT_EXPLOSION_CONFIG,
  grenade: {
    ...DEFAULT_EXPLOSION_CONFIG,
    durationSec: 3.0,
    scorchRadius: 2.9,
    lightIntensity: 125,
    sparkCount: 28,
    emberCount: 20,
    debrisCount: 14,
    cameraTraumaBoost: 0.18,
  },
  bomb: {
    ...DEFAULT_EXPLOSION_CONFIG,
    durationSec: 4.8,
    scorchRadius: 5.8,
    lightIntensity: 240,
    sparkCount: 44,
    emberCount: 36,
    debrisCount: 22,
    cameraTraumaBoost: 0.72,
  },
  mortar: {
    ...DEFAULT_EXPLOSION_CONFIG,
    durationSec: 3.8,
    scorchRadius: 4.4,
    lightIntensity: 165,
    sparkCount: 34,
    emberCount: 26,
    debrisCount: 18,
    cameraTraumaBoost: 0.38,
  },
  turret: {
    durationSec: 2.2,
    scorchRadius: 1.9,
    lightIntensity: 95,
    lightColor: 0x38bdf8,
    flashColor: 0xe0f2fe,
    fireCoreColor: 0xbae6fd,
    fireMidColor: 0x0ea5e9,
    fireEdgeColor: 0x1e3a5f,
    ringColor: 0x38bdf8,
    smokeBaseColor: 0x1e242b,
    sparkPrimaryColor: 0x7dd3fc,
    sparkSecondaryColor: 0xfbbf24,
    debrisColor: 0x1f2937,
    sparkCount: 24,
    emberCount: 16,
    debrisCount: 12,
    cameraTraumaBoost: 0.12,
  },
  emp: {
    durationSec: 1.5,
    scorchRadius: 1.2,
    lightIntensity: 85,
    lightColor: 0x38bdf8,
    flashColor: 0xe0f2fe,
    fireCoreColor: 0x7dd3fc,
    fireMidColor: 0x0284c7,
    fireEdgeColor: 0x0c4a6e,
    ringColor: 0x38bdf8,
    smokeBaseColor: 0x1e293b,
    sparkPrimaryColor: 0x7dd3fc,
    sparkSecondaryColor: 0x2dd4bf,
    debrisColor: 0x334155,
    sparkCount: 26,
    emberCount: 14,
    debrisCount: 6,
    cameraTraumaBoost: 0.22,
  },
};

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeOutQuart(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv * inv;
}

/**
 * Evaluates every visual layer of a layered 3D explosion at elapsed age `ageSec`.
 * Pure deterministic function: zero allocations, safe for 60Hz hot loops and unit tests.
 */
export function evaluateExplosionPhase(
  ageSec: number,
  durationSec: number,
  baseScale: number
): ExplosionPhaseSample {
  const dur = Math.max(0.5, durationSec);
  const s = Math.max(0.25, baseScale);
  const age = Math.max(0, ageSec);
  const progress = clamp01(age / dur);

  // 1. White-hot incandescent flash core (0 -> 0.30s)
  const flashDur = Math.min(0.32, dur * 0.16);
  const flashT = clamp01(age / flashDur);
  const flashScale = s * (0.55 + 2.1 * easeOutQuart(flashT));
  const flashOpacity = age <= flashDur ? Math.pow(1 - flashT, 1.45) : 0;

  // 2. Inner turbulent plasma fireball (0 -> 0.92s)
  const innerDur = Math.min(0.96, dur * 0.38);
  const innerT = clamp01(age / innerDur);
  const innerFireScale = s * (0.65 + 2.85 * easeOutCubic(innerT));
  const innerFireOpacity = age <= innerDur ? Math.pow(1 - innerT, 1.05) * 0.98 : 0;

  // 3. Outer rolling orange-to-crimson fireball shell (0 -> 1.32s)
  const outerDur = Math.min(1.38, dur * 0.48);
  const outerT = clamp01(age / outerDur);
  const outerFireScale = s * (0.62 + 3.25 * easeOutCubic(outerT));
  const outerFireOpacity =
    age <= outerDur
      ? (outerT < 0.1 ? outerT / 0.1 : Math.pow(1 - (outerT - 0.1) / 0.9, 1.15)) * 0.96
      : 0;
  const outerFireRise = s * (0.35 + 2.05 * easeOutCubic(outerT));

  // 4. Flat ground shockwave ring (0 -> 0.68s)
  const ringDur = Math.min(0.72, dur * 0.32);
  const ringT = clamp01(age / ringDur);
  const shockRingScale = s * (0.7 + 8.0 * easeOutQuart(ringT));
  const shockRingOpacity = age <= ringDur ? Math.pow(1 - ringT, 1.2) * 0.96 : 0;

  // 5. Translucent vertical pressure dome (0 -> 0.56s)
  const domeDur = Math.min(0.6, dur * 0.28);
  const domeT = clamp01(age / domeDur);
  const domeScale = s * (0.58 + 5.6 * easeOutQuart(domeT));
  const domeOpacity = age <= domeDur ? Math.pow(1 - domeT, 1.45) * 0.78 : 0;

  // 6. Jagged vertical flame-tongue plume (0 -> 0.86s)
  const plumeDur = Math.min(0.92, dur * 0.34);
  const plumeT = clamp01(age / plumeDur);
  const plumeScaleY = s * (0.85 + 4.8 * easeOutQuart(plumeT));
  const plumeScaleXZ = s * (0.65 + 2.65 * easeOutCubic(plumeT));
  const plumeOpacity = age <= plumeDur ? Math.pow(1 - plumeT, 1.15) * 0.96 : 0;

  // 7. Billowing rising dark soot/smoke plume + warm internal under-glow
  const heatDur = Math.min(1.45, dur * 0.48);
  const smokeHeatGlow = age <= heatDur ? Math.pow(1 - clamp01(age / heatDur), 1.35) : 0;
  const smokeFadeIn = clamp01(age / Math.min(0.22, dur * 0.1));
  const smokeFadeOut = progress < 0.46 ? 1 : Math.pow(1 - clamp01((progress - 0.46) / 0.54), 1.3);
  const smokeEnvelope = smokeFadeIn * smokeFadeOut;

  return {
    progress,
    flashScale,
    flashOpacity,
    innerFireScale,
    innerFireProgress: innerT,
    innerFireOpacity,
    outerFireScale,
    outerFireProgress: outerT,
    outerFireOpacity,
    outerFireRise,
    shockRingScale,
    shockRingOpacity,
    domeScale,
    domeOpacity,
    plumeScaleY,
    plumeScaleXZ,
    plumeOpacity,
    smokeHeatGlow,
    smokeEnvelope,
    done: age >= dur,
  };
}

/** Picks which explosion pool slot index to reuse (first inactive, otherwise oldest active). */
export function selectExplosionPoolIndex(
  slots: ReadonlyArray<{ active: boolean; age: number }>
): number {
  let oldestIdx = 0;
  let oldestAge = -1;
  for (let i = 0; i < slots.length; i++) {
    if (!slots[i].active) return i;
    if (slots[i].age > oldestAge) {
      oldestAge = slots[i].age;
      oldestIdx = i;
    }
  }
  return oldestIdx;
}
