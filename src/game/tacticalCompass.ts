/**
 * Pure military bearing compass & multi-kill combat momentum logic
 * (zero Three.js / DOM dependencies for instant Node unit testing).
 */

export interface CompassTick {
  deg: number;
  label: string;
  isCardinal: boolean;
  offsetNorm: number; // -1 (left edge) .. +1 (right edge)
}

export interface MultiKillResult {
  streakCount: number;
  bonusScore: number;
  tier: 'none' | 'double' | 'triple' | 'quad' | 'ace';
}

const CARDINAL_LABELS_EN: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

const CARDINAL_LABELS_TR: Record<number, string> = {
  0: 'K',
  45: 'KD',
  90: 'D',
  135: 'GD',
  180: 'G',
  225: 'GB',
  270: 'B',
  315: 'KB',
};

/**
 * Converts Three.js FPS camera yaw (0 = North -Z, -PI/2 = East +X, PI = South +Z, +PI/2 = West -X)
 * into a standard military compass azimuth in [0, 360).
 */
export function computeCompassHeadingDeg(yawRad: number): number {
  const raw = ((-yawRad * 180) / Math.PI) % 360;
  return (raw + 360) % 360;
}

/**
 * Returns shortest signed angular difference (targetDeg - headingDeg) in [-180, +180].
 */
export function signedAngleDiffDeg(headingDeg: number, targetDeg: number): number {
  let diff = ((targetDeg - headingDeg + 540) % 360) - 180;
  if (diff === -180) diff = 180;
  return diff;
}

/**
 * Computes azimuth in [0, 360) from player (px, pz) to a world point (tx, tz).
 * Matches Three.js world axes: -Z = 0° (North), +X = 90° (East), +Z = 180° (South), -X = 270° (West).
 */
export function computeWorldBearingDeg(
  playerX: number,
  playerZ: number,
  targetX: number,
  targetZ: number
): number {
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  if (Math.hypot(dx, dz) < 0.001) return 0;
  const rad = Math.atan2(dx, -dz);
  return (((rad * 180) / Math.PI) % 360 + 360) % 360;
}

/**
 * Builds visible military compass ticks every 15 degrees within ±(spanDeg/2) of current heading.
 */
export function computeCompassTicks(
  headingDeg: number,
  locale: 'tr-TR' | 'en-US',
  spanDeg = 110
): CompassTick[] {
  const halfSpan = spanDeg * 0.5;
  const labels = locale === 'tr-TR' ? CARDINAL_LABELS_TR : CARDINAL_LABELS_EN;
  const ticks: CompassTick[] = [];

  for (let deg = 0; deg < 360; deg += 15) {
    const diff = signedAngleDiffDeg(headingDeg, deg);
    if (Math.abs(diff) > halfSpan) continue;
    const isCardinal = deg % 45 === 0;
    const label = labels[deg] ?? String(deg).padStart(3, '0');
    ticks.push({
      deg,
      label,
      isCardinal,
      offsetNorm: diff / halfSpan,
    });
  }
  return ticks;
}

/**
 * Evaluates rapid multi-kill momentum within a 4.5s chaining window.
 */
export function evaluateMultiKill(
  prevStreak: number,
  timeSinceLastKillSec: number,
  windowSec = 4.5
): MultiKillResult {
  const nextStreak = timeSinceLastKillSec <= windowSec ? prevStreak + 1 : 1;
  if (nextStreak <= 1) {
    return { streakCount: 1, bonusScore: 0, tier: 'none' };
  }
  if (nextStreak === 2) {
    return { streakCount: 2, bonusScore: 50, tier: 'double' };
  }
  if (nextStreak === 3) {
    return { streakCount: 3, bonusScore: 100, tier: 'triple' };
  }
  if (nextStreak === 4) {
    return { streakCount: 4, bonusScore: 150, tier: 'quad' };
  }
  return { streakCount: nextStreak, bonusScore: 250, tier: 'ace' };
}
