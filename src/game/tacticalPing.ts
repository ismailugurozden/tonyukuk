/**
 * Pure tactical battlefield ping projection & combat suppression math
 * (zero Three.js / DOM dependencies for fast Node unit testing).
 */

export interface ActivePingState {
  active: boolean;
  kind: 'location' | 'hostile';
  x: number;
  y: number;
  z: number;
  targetEnemyId: string | null;
  remainingSec: number;
}

export interface ProjectedPingHud {
  active: boolean;
  kind: 'location' | 'hostile';
  xPct: number; // 0..100
  yPct: number; // 0..100
  distanceMeters: number;
  inFront: boolean;
}

export function createInactivePing(): ActivePingState {
  return {
    active: false,
    kind: 'location',
    x: 0,
    y: 0,
    z: 0,
    targetEnemyId: null,
    remainingSec: 0,
  };
}

/**
 * Projects a 3D world point onto screen percentage coordinates (0..100) using FPS camera
 * position, YXZ yaw/pitch, vertical FOV (degrees), and viewport aspect ratio.
 */
export function projectWorldPointToScreen(input: {
  camX: number;
  camY: number;
  camZ: number;
  camYaw: number;
  camPitch: number;
  fovDeg: number;
  aspect: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}): { xPct: number; yPct: number; inFront: boolean; distanceMeters: number } {
  const dx = input.worldX - input.camX;
  const dy = input.worldY - input.camY;
  const dz = input.worldZ - input.camZ;
  const distanceMeters = Math.hypot(dx, dy, dz);

  // Rotate world delta into camera space (inverse of YXZ Euler: undo Yaw around Y, then Pitch around X)
  const cosY = Math.cos(-input.camYaw);
  const sinY = Math.sin(-input.camYaw);
  const rx = dx * cosY + dz * sinY;
  const rz1 = -dx * sinY + dz * cosY;

  const cosP = Math.cos(-input.camPitch);
  const sinP = Math.sin(-input.camPitch);
  const ry = dy * cosP - rz1 * sinP;
  const rz = dy * sinP + rz1 * cosP;

  // In Three.js camera space, forward is -Z
  const depth = -rz;
  if (depth <= 0.15) {
    return { xPct: 50, yPct: 50, inFront: false, distanceMeters };
  }

  const tanHalfFov = Math.tan(((input.fovDeg * Math.PI) / 180) * 0.5);
  const ndcX = rx / (depth * tanHalfFov * Math.max(0.5, input.aspect));
  const ndcY = ry / (depth * tanHalfFov);

  const xPct = Math.max(4, Math.min(96, (ndcX * 0.5 + 0.5) * 100));
  const yPct = Math.max(6, Math.min(92, (0.5 - ndcY * 0.5) * 100));
  return {
    xPct,
    yPct,
    inFront: Math.abs(ndcX) <= 1.25 && Math.abs(ndcY) <= 1.25,
    distanceMeters,
  };
}

/**
 * Advances firefight suppression intensity (0..1).
 * Spikes from near-misses/blasts decay smoothly after a brief adrenaline hold.
 */
export function stepSuppression(current: number, dt: number, impulse = 0): number {
  const boosted = Math.min(1, Math.max(0, current) + Math.max(0, impulse));
  const decayRate = 0.24 + boosted * 0.22;
  return Math.max(0, boosted - decayRate * dt);
}

/**
 * Maps suppression intensity (0..1) to an acoustic lowpass cutoff frequency in Hz
 * (20 kHz clear down to 1.45 kHz muffled combat ear-ringing).
 */
export function computeSuppressionCutoffHz(suppression: number): number {
  const s = Math.max(0, Math.min(1, suppression));
  // Exponential perceptual frequency curve
  return Math.round(20000 * Math.pow(1450 / 20000, s * s));
}
