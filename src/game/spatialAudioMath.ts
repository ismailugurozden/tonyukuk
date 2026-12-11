/**
 * Pure spatial-audio math helpers (zero Web Audio dependencies, unit-testable).
 *
 * Conventions match the engine's camera rig:
 * - yaw = 0 faces -Z, right is +X
 * - forward = (-cos(pitch)·sin(yaw), sin(pitch), -cos(pitch)·cos(yaw))
 * - azimuth is measured clockwise from forward: 0° = dead ahead, +90° = right, ±180° = behind
 */

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

/**
 * Web Audio "inverse" distance model gain:
 * `refDistance / (refDistance + rolloffFactor * (distance - refDistance))`
 * Clamped to [0, 1]; distances at or inside refDistance return exactly 1.
 * A rolloffFactor of 0 disables distance attenuation (gain always 1) which lets
 * callers keep their own hand-tuned attenuation curve while still using HRTF panning.
 */
export function computeInverseDistanceGain(
  distance: number,
  refDistance = 3,
  rolloffFactor = 1
): number {
  if (Number.isNaN(distance)) return 1;
  if (distance === Number.POSITIVE_INFINITY) return 0;
  if (!Number.isFinite(distance) || distance <= 0) return 1;
  if (!Number.isFinite(refDistance) || refDistance <= 0) return 0;
  if (distance <= refDistance) return 1;
  const rolloff = Number.isFinite(rolloffFactor) ? Math.max(0, rolloffFactor) : 0;
  if (rolloff === 0) return 1;
  const denom = refDistance + rolloff * (distance - refDistance);
  if (denom <= 0) return 0;
  return Math.min(1, refDistance / denom);
}

export interface AzimuthElevation {
  /** Horizontal angle in degrees: 0 ahead, +90 right, -90 left, ±180 behind. */
  azimuthDeg: number;
  /** Horizontal angle in radians (same convention as azimuthDeg). */
  azimuthRad: number;
  /** Vertical angle in degrees: positive above the listener, negative below. */
  elevationDeg: number;
  /** Vertical angle in radians (same convention as elevationDeg). */
  elevationRad: number;
  /** 3D distance between listener and source. */
  distance: number;
}

/**
 * Derives azimuth / elevation / distance from a source offset relative to the listener.
 * Azimuth follows the engine camera convention (0 = forward/-Z, +90 = right/+X) so it can
 * feed both HRTF panner placement and the stereo-pan fallback without extra flips.
 */
export function computeAzimuthElevation(dx: number, dy: number, dz: number): AzimuthElevation {
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDy = Number.isFinite(dy) ? dy : 0;
  const safeDz = Number.isFinite(dz) ? dz : 0;
  const horiz = Math.hypot(safeDx, safeDz);
  const distance = Math.hypot(horiz, safeDy);
  if (distance < 1e-6) {
    return { azimuthDeg: 0, azimuthRad: 0, elevationDeg: 0, elevationRad: 0, distance: 0 };
  }
  // Forward is -Z, so a source straight ahead has dz < 0 and atan2(dx, -dz) = 0.
  const azimuthRad = Math.atan2(safeDx, -safeDz);
  const elevationRad = Math.atan2(safeDy, horiz);
  return {
    azimuthDeg: azimuthRad * DEG,
    azimuthRad,
    elevationDeg: elevationRad * DEG,
    elevationRad,
    distance,
  };
}

/**
 * Converts an azimuth/elevation pair (degrees) into a unit-direction offset on a
 * given radius. Used to place near-miss bullet whiz cues around the listener.
 */
export function dirFromAzimuthElevation(
  azimuthDeg: number,
  elevationDeg: number,
  radius = 1
): { x: number; y: number; z: number } {
  const az = (Number.isFinite(azimuthDeg) ? azimuthDeg : 0) * RAD;
  const el = (Number.isFinite(elevationDeg) ? elevationDeg : 0) * RAD;
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1;
  const cosEl = Math.cos(el);
  return {
    x: Math.sin(az) * cosEl * r,
    y: Math.sin(el) * r,
    z: -Math.cos(az) * cosEl * r,
  };
}

/**
 * Listener forward vector for a yaw/pitch pair (engine camera convention).
 * Exported so the AudioListener orientation update and tests share one source of truth.
 */
export function listenerForward(yaw: number, pitch = 0): { x: number; y: number; z: number } {
  const y = Number.isFinite(yaw) ? yaw : 0;
  const p = Number.isFinite(pitch) ? pitch : 0;
  const cosP = Math.cos(p);
  return {
    x: -cosP * Math.sin(y),
    y: Math.sin(p),
    z: -cosP * Math.cos(y),
  };
}
