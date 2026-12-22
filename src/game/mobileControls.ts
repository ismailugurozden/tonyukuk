export type MobileHudPreset = 'two_finger' | 'four_finger';

export type GyroCurveMode = 'linear' | 'exponential' | 'precision_ads';

export type BuyMenuViewMode = 'radial' | 'list';

export type EditableHudElementId =
  | 'leftFire'
  | 'rightFire'
  | 'ads'
  | 'joystick'
  | 'tacticalCluster'
  | 'utilityRow';

export const EDITABLE_HUD_ELEMENT_IDS: EditableHudElementId[] = [
  'leftFire',
  'rightFire',
  'ads',
  'joystick',
  'tacticalCluster',
  'utilityRow',
];

export interface HudElementOverride {
  offsetX: number; // -180..180 px offset from preset anchor
  offsetY: number; // -180..180 px offset from preset anchor
  scale: number; // 0.75..1.35
  opacity: number; // 0.45..1.0
}

export type MobileTouchAction =
  | 'jump'
  | 'reload'
  | 'slide'
  | 'crouch'
  | 'ability'
  | 'smoke'
  | 'flash'
  | 'plate'
  | 'ping'
  | 'finisher'
  | 'focus'
  | 'switch_weapon'
  | 'camera';

export interface MobileControlPrefs {
  touchHudEnabled: boolean;
  preset: MobileHudPreset;
  gyroEnabled: boolean;
  gyroCurve: GyroCurveMode;
  touchSensitivity: number; // 0.5 .. 2.2
  gyroSensitivity: number; // 0.3 .. 2.0
  hapticsEnabled: boolean;
  buyMenuMode: BuyMenuViewMode;
  hudOverrides: Partial<Record<EditableHudElementId, HudElementOverride>>;
}

export const MOBILE_CONTROLS_STORAGE_KEY = 'sentinels_tonyukuk_mobile_controls_v1';

export function detectTouchMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  const narrow = window.innerWidth <= 1024;
  return coarse || (touchPoints > 0 && narrow);
}

export function getDefaultHudElementOverride(): HudElementOverride {
  return { offsetX: 0, offsetY: 0, scale: 1.0, opacity: 0.92 };
}

export function getDefaultMobileControlPrefs(isTouchDevice = false): MobileControlPrefs {
  return {
    touchHudEnabled: isTouchDevice,
    preset: 'four_finger',
    gyroEnabled: false,
    gyroCurve: 'precision_ads',
    touchSensitivity: 1.0,
    gyroSensitivity: 1.0,
    hapticsEnabled: true,
    buyMenuMode: isTouchDevice ? 'radial' : 'list',
    hudOverrides: {},
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function sanitizeHudElementOverride(raw: unknown): HudElementOverride {
  const def = getDefaultHudElementOverride();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<HudElementOverride>;
  return {
    offsetX:
      typeof obj.offsetX === 'number' && Number.isFinite(obj.offsetX)
        ? Math.round(clamp(obj.offsetX, -180, 180)) + 0
        : def.offsetX,
    offsetY:
      typeof obj.offsetY === 'number' && Number.isFinite(obj.offsetY)
        ? Math.round(clamp(obj.offsetY, -180, 180)) + 0
        : def.offsetY,
    scale:
      typeof obj.scale === 'number' && Number.isFinite(obj.scale)
        ? Number(clamp(obj.scale, 0.75, 1.35).toFixed(2))
        : def.scale,
    opacity:
      typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
        ? Number(clamp(obj.opacity, 0.45, 1.0).toFixed(2))
        : def.opacity,
  };
}

export function sanitizeMobileControlPrefs(
  raw: unknown,
  fallbackTouchDevice = false
): MobileControlPrefs {
  const defaults = getDefaultMobileControlPrefs(fallbackTouchDevice);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<MobileControlPrefs>;

  const hudOverrides: Partial<Record<EditableHudElementId, HudElementOverride>> = {};
  if (obj.hudOverrides && typeof obj.hudOverrides === 'object') {
    for (const id of EDITABLE_HUD_ELEMENT_IDS) {
      const entry = (obj.hudOverrides as Record<string, unknown>)[id];
      if (entry && typeof entry === 'object') {
        hudOverrides[id] = sanitizeHudElementOverride(entry);
      }
    }
  }

  return {
    touchHudEnabled:
      typeof obj.touchHudEnabled === 'boolean'
        ? obj.touchHudEnabled
        : defaults.touchHudEnabled,
    preset:
      obj.preset === 'two_finger' || obj.preset === 'four_finger'
        ? obj.preset
        : defaults.preset,
    gyroEnabled:
      typeof obj.gyroEnabled === 'boolean' ? obj.gyroEnabled : defaults.gyroEnabled,
    gyroCurve:
      obj.gyroCurve === 'linear' ||
      obj.gyroCurve === 'exponential' ||
      obj.gyroCurve === 'precision_ads'
        ? obj.gyroCurve
        : defaults.gyroCurve,
    touchSensitivity:
      typeof obj.touchSensitivity === 'number' && Number.isFinite(obj.touchSensitivity)
        ? clamp(obj.touchSensitivity, 0.5, 2.2)
        : defaults.touchSensitivity,
    gyroSensitivity:
      typeof obj.gyroSensitivity === 'number' && Number.isFinite(obj.gyroSensitivity)
        ? clamp(obj.gyroSensitivity, 0.3, 2.0)
        : defaults.gyroSensitivity,
    hapticsEnabled:
      typeof obj.hapticsEnabled === 'boolean'
        ? obj.hapticsEnabled
        : defaults.hapticsEnabled,
    buyMenuMode:
      obj.buyMenuMode === 'radial' || obj.buyMenuMode === 'list'
        ? obj.buyMenuMode
        : defaults.buyMenuMode,
    hudOverrides,
  };
}

export function loadMobileControlPrefs(): MobileControlPrefs {
  const isTouch = detectTouchMobileDevice();
  try {
    if (typeof window === 'undefined') return getDefaultMobileControlPrefs(isTouch);
    const raw = window.localStorage.getItem(MOBILE_CONTROLS_STORAGE_KEY);
    if (!raw) return getDefaultMobileControlPrefs(isTouch);
    return sanitizeMobileControlPrefs(JSON.parse(raw), isTouch);
  } catch {
    return getDefaultMobileControlPrefs(isTouch);
  }
}

export function saveMobileControlPrefs(prefs: MobileControlPrefs): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(MOBILE_CONTROLS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export interface VirtualStickResult {
  right: number; // -1..1
  forward: number; // -1..1 (positive = up on screen / forward in world)
  magnitude: number; // 0..1
  knobX: number; // clamped px offset
  knobY: number; // clamped px offset
  sprintLocked: boolean;
}

/**
 * Pure virtual thumbstick solver for Android & iOS touch movement.
 * Applies circular deadzone, radial normalization, and push-up sprint lock.
 */
export function computeVirtualStickVector(
  dxPx: number,
  dyPx: number,
  maxRadiusPx = 48,
  deadzoneRatio = 0.14
): VirtualStickResult {
  const safeRadius = Math.max(12, maxRadiusPx);
  const dist = Math.hypot(dxPx, dyPx);
  const clampedDist = Math.min(dist, safeRadius);
  const ratio = clampedDist / safeRadius;

  if (!Number.isFinite(dist) || ratio <= deadzoneRatio || dist < 1e-4) {
    return {
      right: 0,
      forward: 0,
      magnitude: 0,
      knobX: 0,
      knobY: 0,
      sprintLocked: false,
    };
  }

  const nx = dxPx / dist;
  const ny = dyPx / dist;
  const scaledMag = (ratio - deadzoneRatio) / (1 - deadzoneRatio);
  const right = clamp(nx * scaledMag, -1, 1) + 0;
  // Screen Y increases downward; world forward is screen upward (-ny)
  const forward = clamp(-ny * scaledMag, -1, 1) + 0;

  return {
    right,
    forward,
    magnitude: clamp(scaledMag, 0, 1) + 0,
    knobX: nx * clampedDist + 0,
    knobY: ny * clampedDist + 0,
    sprintLocked: forward > 0.88 && Math.abs(right) < 0.35,
  };
}

/**
 * Pure touch-drag look delta solver with spike guard & ADS dampening.
 */
export function computeTouchLookDelta(
  dxPx: number,
  dyPx: number,
  isAds: boolean,
  sensitivity = 1.0
): { dYaw: number; dPitch: number } {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) {
    return { dYaw: 0, dPitch: 0 };
  }
  const clampedX = clamp(dxPx, -90, 90);
  const clampedY = clamp(dyPx, -90, 90);
  const baseSens = isAds ? 0.0032 : 0.0052;
  const mult = clamp(sensitivity, 0.5, 2.2);
  return {
    dYaw: -clampedX * baseSens * mult + 0,
    dPitch: -clampedY * baseSens * mult + 0,
  };
}

/**
 * Applies Android SensorManager / iOS CoreMotion response curve shaping
 * for micro-aim precision (exponential & precision_ads) vs 1:1 linear tracking.
 */
export function shapeGyroAxisDeg(
  deltaDeg: number,
  curve: GyroCurveMode,
  isAds: boolean,
  deadzoneDeg = 0.08
): number {
  if (!Number.isFinite(deltaDeg) || Math.abs(deltaDeg) < deadzoneDeg) return 0;
  const clamped = clamp(deltaDeg, -12, 12);
  const sign = clamped < 0 ? -1 : 1;
  const mag = Math.abs(clamped);

  if (curve === 'linear') {
    return clamped;
  }

  // Normalized 0..1 magnitude across 12 deg/frame spike ceiling
  const norm = mag / 12;
  if (curve === 'exponential') {
    // Smooth power curve (gamma = 1.45): fine control on slow tilt, snappy flicks on fast turn
    return sign * Math.pow(norm, 1.45) * 12;
  }

  // precision_ads: heavy micro-damping below 2.5 deg while ADS, crisp tracking in hipfire
  if (isAds) {
    return sign * Math.pow(norm, 1.7) * 9.5;
  }
  return sign * Math.pow(norm, 1.2) * 12;
}

/**
 * Pure gyroscope angular delta solver with deadzone filtering & response curve shaping.
 */
export function computeGyroLookDelta(
  deltaBetaDeg: number,
  deltaGammaDeg: number,
  isAds: boolean,
  gyroSensitivity = 1.0,
  deadzoneDeg = 0.08,
  curve: GyroCurveMode = 'linear'
): { dYaw: number; dPitch: number } {
  if (!Number.isFinite(deltaBetaDeg) || !Number.isFinite(deltaGammaDeg)) {
    return { dYaw: 0, dPitch: 0 };
  }
  const cleanBeta = shapeGyroAxisDeg(deltaBetaDeg, curve, isAds, deadzoneDeg);
  const cleanGamma = shapeGyroAxisDeg(deltaGammaDeg, curve, isAds, deadzoneDeg);
  const degToRad = Math.PI / 180;
  const scale = (isAds ? 0.65 : 1.0) * clamp(gyroSensitivity, 0.3, 2.0);
  return {
    dYaw: -cleanGamma * degToRad * scale + 0,
    dPitch: cleanBeta * degToRad * scale + 0,
  };
}

export type HapticPatternId =
  | 'fire'
  | 'fire_assault'
  | 'fire_smg'
  | 'fire_sniper'
  | 'fire_pistol'
  | 'kama_finisher'
  | 'hit'
  | 'headshot'
  | 'reload'
  | 'ability'
  | 'slide'
  | 'plate'
  | 'ui_detent';

export const HAPTIC_PATTERNS: Record<HapticPatternId, number | number[]> = {
  fire: 12,
  fire_assault: [14, 18, 10],
  fire_smg: 8,
  fire_sniper: [32, 22, 18],
  fire_pistol: 11,
  kama_finisher: [18, 28, 42],
  hit: 18,
  headshot: [15, 20, 30],
  reload: [10, 35, 14],
  ability: [22, 25, 22],
  slide: 16,
  plate: [14, 40, 20],
  ui_detent: 7,
};

export function triggerMobileHaptic(pattern: HapticPatternId, enabled = true): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(HAPTIC_PATTERNS[pattern]);
  } catch {
    // Some browsers disallow vibrate before gesture
  }
}
