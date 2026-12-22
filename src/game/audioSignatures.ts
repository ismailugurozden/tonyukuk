import type { SurfaceMaterial, WeaponId } from './types';

/**
 * Pure acoustic profile definitions and scheduling helpers for the procedural
 * Web Audio foley engine (`src/game/audio.ts`).
 *
 * Kept free of Web Audio / DOM APIs so weapon signatures, saturation curves,
 * shell bounce timing, and footstep acoustics can be unit-tested in Node.
 */

export interface WeaponAcousticProfile {
  /** Low-end chamber chest punch start frequency (Hz) */
  bodyFreqStart: number;
  /** Low-end chamber chest punch end frequency (Hz) */
  bodyFreqEnd: number;
  /** Chamber blast body amplitude (0..1) */
  bodyGain: number;
  /** Chamber blast duration (sec) */
  bodyDur: number;
  /** Supersonic muzzle crack high-pass cutoff (Hz) */
  crackFreq: number;
  /** Supersonic muzzle crack duration (sec) */
  crackDur: number;
  /** Supersonic muzzle crack amplitude (0..1) */
  crackGain: number;
  /** Broadband blast low-pass opening cutoff (Hz) */
  blastCutoffStart: number;
  /** Broadband blast tail low-pass floor (Hz) */
  blastCutoffEnd: number;
  /** Broadband blast duration (sec) */
  blastDur: number;
  /** Broadband blast amplitude (0..1) */
  blastGain: number;
  /** Metallic bolt/carrier clack delay after ignition (sec) */
  boltDelay: number;
  /** Bolt clack resonant bandpass frequency (Hz) */
  boltFreq: number;
  /** Bolt clack amplitude (0..1) */
  boltGain: number;
  /** Biome convolver reverb wet send level (0..1) */
  reverbSend: number;
  /** Analog-style soft-clip drive amount (0.6..2.2) */
  drive: number;
  /** Optional secondary mechanical cycle (bolt-action sniper or pump shotgun) */
  actionCycle?: 'bolt' | 'pump';
}

export function getWeaponAcousticProfile(
  weaponId: WeaponId,
  suppressed: boolean
): WeaponAcousticProfile {
  let base: WeaponAcousticProfile;
  switch (weaponId) {
    case 'bora338':
      base = {
        bodyFreqStart: 88,
        bodyFreqEnd: 22,
        bodyGain: 0.56,
        bodyDur: 0.22,
        crackFreq: 4800,
        crackDur: 0.018,
        crackGain: 0.42,
        blastCutoffStart: 4200,
        blastCutoffEnd: 150,
        blastDur: 0.42,
        blastGain: 0.58,
        boltDelay: 0.055,
        boltFreq: 2150,
        boltGain: 0.16,
        reverbSend: 0.86,
        drive: 1.9,
        actionCycle: 'bolt',
      };
      break;
    case 'turan12':
      base = {
        bodyFreqStart: 78,
        bodyFreqEnd: 24,
        bodyGain: 0.6,
        bodyDur: 0.2,
        crackFreq: 2900,
        crackDur: 0.022,
        crackGain: 0.36,
        blastCutoffStart: 3200,
        blastCutoffEnd: 120,
        blastDur: 0.35,
        blastGain: 0.62,
        boltDelay: 0.06,
        boltFreq: 1480,
        boltGain: 0.15,
        reverbSend: 0.68,
        drive: 2.0,
        actionCycle: 'pump',
      };
      break;
    case 'ak38':
      base = {
        bodyFreqStart: 104,
        bodyFreqEnd: 28,
        bodyGain: 0.46,
        bodyDur: 0.145,
        crackFreq: 3200,
        crackDur: 0.014,
        crackGain: 0.31,
        blastCutoffStart: 2700,
        blastCutoffEnd: 175,
        blastDur: 0.24,
        blastGain: 0.44,
        boltDelay: 0.048,
        boltFreq: 1850,
        boltGain: 0.16,
        reverbSend: 0.52,
        drive: 1.65,
      };
      break;
    case 'kirgiz9':
      base = {
        bodyFreqStart: 192,
        bodyFreqEnd: 46,
        bodyGain: 0.28,
        bodyDur: 0.075,
        crackFreq: 4600,
        crackDur: 0.009,
        crackGain: 0.24,
        blastCutoffStart: 3400,
        blastCutoffEnd: 320,
        blastDur: 0.115,
        blastGain: 0.28,
        boltDelay: 0.026,
        boltFreq: 2950,
        boltGain: 0.13,
        reverbSend: 0.3,
        drive: 1.25,
      };
      break;
    case 'sarsilmaz9x':
      base = {
        bodyFreqStart: 176,
        bodyFreqEnd: 48,
        bodyGain: 0.3,
        bodyDur: 0.08,
        crackFreq: 4200,
        crackDur: 0.01,
        crackGain: 0.25,
        blastCutoffStart: 3000,
        blastCutoffEnd: 290,
        blastDur: 0.11,
        blastGain: 0.27,
        boltDelay: 0.032,
        boltFreq: 3150,
        boltGain: 0.14,
        reverbSend: 0.32,
        drive: 1.2,
      };
      break;
    case 'kama':
      base = {
        bodyFreqStart: 220,
        bodyFreqEnd: 90,
        bodyGain: 0.08,
        bodyDur: 0.08,
        crackFreq: 3200,
        crackDur: 0.02,
        crackGain: 0.05,
        blastCutoffStart: 1800,
        blastCutoffEnd: 420,
        blastDur: 0.14,
        blastGain: 0.24,
        boltDelay: 0.01,
        boltFreq: 3800,
        boltGain: 0.06,
        reverbSend: 0.18,
        drive: 0.8,
      };
      break;
    case 'mpt76x':
    default:
      base = {
        bodyFreqStart: 122,
        bodyFreqEnd: 32,
        bodyGain: 0.44,
        bodyDur: 0.135,
        crackFreq: 3900,
        crackDur: 0.013,
        crackGain: 0.33,
        blastCutoffStart: 3400,
        blastCutoffEnd: 205,
        blastDur: 0.22,
        blastGain: 0.42,
        boltDelay: 0.042,
        boltFreq: 2450,
        boltGain: 0.15,
        reverbSend: 0.5,
        drive: 1.55,
      };
      break;
  }

  if (!suppressed || weaponId === 'kama') return base;

  // Suppressed acoustic transformation: muffled gas puff + audible crisp mechanical bolt action
  return {
    ...base,
    bodyFreqStart: base.bodyFreqStart * 0.88,
    bodyFreqEnd: Math.max(24, base.bodyFreqEnd * 1.1),
    bodyGain: base.bodyGain * 0.42,
    bodyDur: Math.min(0.095, base.bodyDur * 0.55),
    crackFreq: base.crackFreq * 0.62,
    crackGain: base.crackGain * 0.26,
    crackDur: base.crackDur * 0.65,
    blastCutoffStart: Math.min(1800, base.blastCutoffStart * 0.44),
    blastCutoffEnd: 240,
    blastDur: Math.min(0.13, base.blastDur * 0.46),
    blastGain: base.blastGain * 0.34,
    boltGain: Math.min(0.24, base.boltGain * 1.4),
    reverbSend: Math.min(0.2, base.reverbSend * 0.26),
    drive: Math.max(0.85, base.drive * 0.62),
  };
}

/**
 * Generates an odd-symmetric tanh soft-clipper transfer curve for WaveShaperNode
 * so loud gunshots and blasts acquire analog warmth without harsh digital clipping.
 */
export function generateSoftClipCurve(drive = 1.4, samples = 1024): Float32Array {
  const n = Math.max(16, Math.floor(samples));
  const curve = new Float32Array(n);
  const k = Math.max(0.2, Math.min(6, drive));
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

export interface FootstepAcousticProfile {
  /** Low heel-impact thud frequency (Hz) */
  heelFreqStart: number;
  heelFreqEnd: number;
  heelGain: number;
  /** Primary surface grit/scuff bandpass center (Hz) */
  gritFreq: number;
  gritQ: number;
  gritGain: number;
  gritDur: number;
  /** Secondary crunch/splash delay for snow, sand, gravel, or water (sec) */
  secondaryDelay: number;
  /** Metallic/woody modal ring partial (Hz, 0 if none) */
  ringFreq: number;
  ringGain: number;
  /** Subtle tactical nylon/gear rustle level */
  gearGain: number;
}

export function getFootstepAcousticProfile(
  surface: SurfaceMaterial,
  mode: 'run' | 'slide'
): FootstepAcousticProfile {
  const isSlide = mode === 'slide';
  const slideBoost = isSlide ? 1.45 : 1;
  switch (surface) {
    case 'metal':
      return {
        heelFreqStart: 145,
        heelFreqEnd: 62,
        heelGain: isSlide ? 0.08 : 0.14,
        gritFreq: 1950,
        gritQ: 3.6,
        gritGain: 0.11 * slideBoost,
        gritDur: isSlide ? 0.29 : 0.08,
        secondaryDelay: isSlide ? 0 : 0.014,
        ringFreq: 520,
        ringGain: isSlide ? 0.055 : 0.085,
        gearGain: 0.036,
      };
    case 'wood':
      return {
        heelFreqStart: 128,
        heelFreqEnd: 54,
        heelGain: isSlide ? 0.07 : 0.17,
        gritFreq: 680,
        gritQ: 1.8,
        gritGain: 0.1 * slideBoost,
        gritDur: isSlide ? 0.24 : 0.068,
        secondaryDelay: 0,
        ringFreq: 215,
        ringGain: isSlide ? 0.04 : 0.09,
        gearGain: 0.032,
      };
    case 'snow':
      return {
        heelFreqStart: 92,
        heelFreqEnd: 44,
        heelGain: isSlide ? 0.05 : 0.09,
        gritFreq: 1650,
        gritQ: 1.2,
        gritGain: 0.115 * slideBoost,
        gritDur: isSlide ? 0.3 : 0.095,
        secondaryDelay: isSlide ? 0.04 : 0.026,
        ringFreq: 0,
        ringGain: 0,
        gearGain: 0.028,
      };
    case 'sand':
      return {
        heelFreqStart: 88,
        heelFreqEnd: 42,
        heelGain: isSlide ? 0.04 : 0.085,
        gritFreq: 1120,
        gritQ: 0.95,
        gritGain: 0.105 * slideBoost,
        gritDur: isSlide ? 0.31 : 0.09,
        secondaryDelay: isSlide ? 0.035 : 0.022,
        ringFreq: 0,
        ringGain: 0,
        gearGain: 0.028,
      };
    case 'water':
      return {
        heelFreqStart: 115,
        heelFreqEnd: 48,
        heelGain: 0.07,
        gritFreq: 980,
        gritQ: 0.85,
        gritGain: 0.14 * slideBoost,
        gritDur: isSlide ? 0.32 : 0.15,
        secondaryDelay: 0.028,
        ringFreq: 310,
        ringGain: 0.032,
        gearGain: 0.02,
      };
    case 'stone':
    default:
      return {
        heelFreqStart: 120,
        heelFreqEnd: 48,
        heelGain: isSlide ? 0.07 : 0.15,
        gritFreq: 1280,
        gritQ: 1.9,
        gritGain: 0.1 * slideBoost,
        gritDur: isSlide ? 0.27 : 0.068,
        secondaryDelay: isSlide ? 0.02 : 0.018,
        ringFreq: 0,
        ringGain: 0,
        gearGain: 0.034,
      };
  }
}

export interface ShellBounceEvent {
  /** Delay from initial floor contact (sec) */
  timeOffset: number;
  /** Fundamental brass ring partial (Hz) */
  freqPrimary: number;
  /** Inharmonic secondary brass overtone partial (Hz) */
  freqSecondary: number;
  /** Normalized amplitude (0..1) */
  gain: number;
  /** Ring decay duration (sec) */
  dur: number;
}

/**
 * Generates a realistic decaying multi-bounce schedule for ejected brass casings.
 * Returns an empty array for soft/muffled surfaces (snow, sand, water).
 */
export function getShellBounceSchedule(
  surface: SurfaceMaterial,
  jitter = 0.5
): ShellBounceEvent[] {
  if (surface === 'snow' || surface === 'sand' || surface === 'water') return [];
  const j = Math.max(0, Math.min(1, jitter));
  const baseFreq =
    surface === 'metal'
      ? 4700 + j * 950
      : surface === 'wood'
      ? 2850 + j * 520
      : 3900 + j * 750;
  const ampScale = surface === 'wood' ? 0.7 : surface === 'metal' ? 1.1 : 0.92;
  const ratio = 1.63 + j * 0.12; // Non-integer brass cylinder partial ratio
  const bounces = surface === 'wood' ? 2 : 3;

  const events: ShellBounceEvent[] = [];
  let t = 0;
  for (let i = 0; i < bounces; i++) {
    const decay = Math.pow(0.56, i);
    const pitchRise = 1 + i * 0.055;
    events.push({
      timeOffset: t,
      freqPrimary: baseFreq * pitchRise,
      freqSecondary: baseFreq * pitchRise * ratio,
      gain: 0.042 * ampScale * decay,
      dur: Math.max(0.022, 0.058 * decay),
    });
    t += 0.078 * Math.pow(0.62, i) + j * 0.018;
  }
  return events;
}

export interface ReloadFoleyEvent {
  /** Normalized time fraction (0..1) of total reload duration */
  timeFrac: number;
  /** Foley action type */
  kind: 'latch' | 'slideOut' | 'magSeat' | 'boltPull' | 'boltSlam';
  /** Center filter frequency (Hz) */
  freq: number;
  /** Event duration (sec) */
  dur: number;
  /** Gain multiplier (0..1) */
  gain: number;
}

/**
 * Generates weapon-class-appropriate mechanical reload foley stages (no arcade oscillator beeps).
 */
export function getReloadFoleyEvents(
  weaponId: WeaponId = 'mpt76x',
  durationSec = 1.9
): ReloadFoleyEvent[] {
  const isPistol = weaponId === 'sarsilmaz9x';
  const isShotgun = weaponId === 'turan12';
  const isSniper = weaponId === 'bora338';
  const scale = Math.max(0.6, durationSec) / 1.9;

  if (isPistol) {
    return [
      { timeFrac: 0.06, kind: 'latch', freq: 2950, dur: 0.032 * scale, gain: 0.14 },
      { timeFrac: 0.24, kind: 'slideOut', freq: 1450, dur: 0.095 * scale, gain: 0.11 },
      { timeFrac: 0.62, kind: 'magSeat', freq: 720, dur: 0.075 * scale, gain: 0.2 },
      { timeFrac: 0.82, kind: 'boltPull', freq: 2350, dur: 0.075 * scale, gain: 0.16 },
      { timeFrac: 0.91, kind: 'boltSlam', freq: 1980, dur: 0.055 * scale, gain: 0.18 },
    ];
  }
  if (isShotgun) {
    return [
      { timeFrac: 0.14, kind: 'latch', freq: 1900, dur: 0.045 * scale, gain: 0.14 },
      { timeFrac: 0.36, kind: 'magSeat', freq: 620, dur: 0.08 * scale, gain: 0.17 },
      { timeFrac: 0.6, kind: 'magSeat', freq: 680, dur: 0.08 * scale, gain: 0.18 },
      { timeFrac: 0.8, kind: 'boltPull', freq: 1420, dur: 0.11 * scale, gain: 0.2 },
      { timeFrac: 0.9, kind: 'boltSlam', freq: 1760, dur: 0.075 * scale, gain: 0.22 },
    ];
  }
  if (isSniper) {
    return [
      { timeFrac: 0.07, kind: 'latch', freq: 2100, dur: 0.045 * scale, gain: 0.15 },
      { timeFrac: 0.29, kind: 'slideOut', freq: 920, dur: 0.14 * scale, gain: 0.14 },
      { timeFrac: 0.64, kind: 'magSeat', freq: 520, dur: 0.11 * scale, gain: 0.24 },
      { timeFrac: 0.82, kind: 'boltPull', freq: 1850, dur: 0.13 * scale, gain: 0.19 },
      { timeFrac: 0.93, kind: 'boltSlam', freq: 1520, dur: 0.078 * scale, gain: 0.22 },
    ];
  }
  return [
    { timeFrac: 0.06, kind: 'latch', freq: 2450, dur: 0.038 * scale, gain: 0.14 },
    { timeFrac: 0.27, kind: 'slideOut', freq: 1120, dur: 0.11 * scale, gain: 0.12 },
    { timeFrac: 0.65, kind: 'magSeat', freq: 580, dur: 0.095 * scale, gain: 0.22 },
    { timeFrac: 0.83, kind: 'boltPull', freq: 2120, dur: 0.095 * scale, gain: 0.17 },
    { timeFrac: 0.92, kind: 'boltSlam', freq: 1780, dur: 0.064 * scale, gain: 0.21 },
  ];
}
