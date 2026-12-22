import type { MobileTouchAction } from './mobileControls';

export type GamepadAimCurve = 'linear' | 'exponential' | 'dynamic_s_curve';

export interface GamepadStickInput {
  x: number; // -1..1
  y: number; // -1..1
}

export interface GamepadAimOptions {
  curve: GamepadAimCurve;
  isAds: boolean;
  sensitivity: number; // 0.4..2.4
  innerDeadzone?: number; // default 0.12
  outerDeadzone?: number; // default 0.96
  dtSec: number;
}

export interface GamepadLookOutput {
  dYaw: number;
  dPitch: number;
  magnitude: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Radial deadzone + rescaling for Backbone One / DualSense / Xbox analog sticks.
 */
export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  innerDeadzone = 0.12,
  outerDeadzone = 0.96
): { x: number; y: number; magnitude: number } {
  const sx = Number.isFinite(rawX) ? clamp(rawX, -1, 1) : 0;
  const sy = Number.isFinite(rawY) ? clamp(rawY, -1, 1) : 0;
  const dist = Math.hypot(sx, sy);
  const inner = clamp(innerDeadzone, 0.02, 0.45);
  const outer = clamp(outerDeadzone, inner + 0.1, 1.0);

  if (dist <= inner || dist < 1e-5) {
    return { x: 0, y: 0, magnitude: 0 };
  }

  const clampedDist = Math.min(dist, outer);
  const normMag = (clampedDist - inner) / (outer - inner);
  const nx = sx / dist;
  const ny = sy / dist;

  return {
    x: nx * normMag + 0,
    y: ny * normMag + 0,
    magnitude: clamp(normMag, 0, 1) + 0,
  };
}

/**
 * Pure right-stick aiming response curve solver (IOS-02 / AND-02 parity).
 * - `linear`: 1:1 tracking
 * - `exponential`: smooth gamma=2.0 curve for precise micro-corrections
 * - `dynamic_s_curve`: responsive mid-band with rapid outer turn acceleration (CoD-style)
 */
export function computeGamepadLookDelta(
  stick: GamepadStickInput,
  opts: GamepadAimOptions
): GamepadLookOutput {
  const dz = applyRadialDeadzone(stick.x, stick.y, opts.innerDeadzone ?? 0.12, opts.outerDeadzone ?? 0.96);
  if (dz.magnitude <= 0 || !Number.isFinite(opts.dtSec) || opts.dtSec <= 0) {
    return { dYaw: 0, dPitch: 0, magnitude: 0 };
  }

  const dt = clamp(opts.dtSec, 0.001, 0.05);
  const m = dz.magnitude;
  let shapedMag = m;

  if (opts.curve === 'exponential') {
    shapedMag = Math.pow(m, 2.0);
  } else if (opts.curve === 'dynamic_s_curve') {
    // Soft S-curve with fast outer-ring flick boost above 0.85 deflection
    const s = m * m * (3 - 2 * m);
    const outerBoost = m > 0.85 ? 1 + ((m - 0.85) / 0.15) * 0.45 : 1;
    shapedMag = s * outerBoost;
  }

  const nx = dz.x / m;
  const ny = dz.y / m;

  // Base angular speed in rad/s (yaw slightly faster than pitch for horizontal FPS flicks)
  const sens = clamp(opts.sensitivity, 0.4, 2.4);
  const adsMult = opts.isAds ? 0.56 : 1.0;
  const yawSpeedRad = 3.15 * sens * adsMult;
  const pitchSpeedRad = 2.25 * sens * adsMult;

  return {
    dYaw: -nx * shapedMag * yawSpeedRad * dt + 0,
    dPitch: -ny * shapedMag * pitchSpeedRad * dt + 0,
    magnitude: m,
  };
}

/**
 * Standard W3C Gamepad mapping matching DualSense, Xbox Wireless, and Backbone One:
 *  0: Cross/A (Jump)       1: Circle/B (Crouch/Slide)
 *  2: Square/X (Reload)    3: Triangle/Y (Switch Weapon)
 *  4: L1/LB (Ability [X])  5: R1/RB (Smoke)
 *  6: L2/LT (ADS)          7: R2/RT (Fire)
 * 10: L3 (Focus)          11: R3 (Kama Finisher)
 * 12: D-Up (Ping)         13: D-Down (Armor Plate)
 * 14: D-Left (Flash)      15: D-Right (Camera FPP/TPP)
 */
export interface GamepadButtonEdgeResult {
  firing: boolean;
  ads: boolean;
  moveRight: number;
  moveForward: number;
  triggeredActions: MobileTouchAction[];
}

const EDGE_ACTION_MAP: ReadonlyArray<{ index: number; action: MobileTouchAction }> = [
  { index: 0, action: 'jump' },
  { index: 1, action: 'crouch' },
  { index: 2, action: 'reload' },
  { index: 3, action: 'switch_weapon' },
  { index: 4, action: 'ability' },
  { index: 5, action: 'smoke' },
  { index: 10, action: 'focus' },
  { index: 11, action: 'finisher' },
  { index: 12, action: 'ping' },
  { index: 13, action: 'plate' },
  { index: 14, action: 'flash' },
  { index: 15, action: 'camera' },
];

export function evaluateStandardGamepadFrame(
  axes: readonly number[],
  buttons: readonly { pressed: boolean; value: number }[],
  prevPressed: readonly boolean[]
): { state: GamepadButtonEdgeResult; nextPressed: boolean[] } {
  const leftStick = applyRadialDeadzone(axes[0] ?? 0, axes[1] ?? 0, 0.14, 0.96);
  const ads = (buttons[6]?.value ?? 0) > 0.25 || Boolean(buttons[6]?.pressed);
  const firing = (buttons[7]?.value ?? 0) > 0.22 || Boolean(buttons[7]?.pressed);

  const nextPressed = buttons.map((b) => Boolean(b?.pressed || (b?.value ?? 0) > 0.5));
  const triggeredActions: MobileTouchAction[] = [];

  for (const mapping of EDGE_ACTION_MAP) {
    const isNow = Boolean(nextPressed[mapping.index]);
    const wasBefore = Boolean(prevPressed[mapping.index]);
    if (isNow && !wasBefore) {
      // Pressing Circle/B while sprinting forward triggers tactical slide instead of static crouch
      if (mapping.action === 'crouch' && -leftStick.y > 0.72) {
        triggeredActions.push('slide');
      } else {
        triggeredActions.push(mapping.action);
      }
    }
  }

  return {
    state: {
      firing,
      ads,
      moveRight: leftStick.x,
      moveForward: -leftStick.y + 0,
      triggeredActions,
    },
    nextPressed,
  };
}

/**
 * Triggers dual-rumble vibration actuator on DualSense / Xbox / Backbone controllers when supported.
 */
export function pulseGamepadRumble(
  strongMagnitude: number,
  weakMagnitude: number,
  durationMs: number
): void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
  const pads = navigator.getGamepads();
  for (const pad of pads) {
    if (!pad) continue;
    const actuator = (pad as Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: string,
          params: { duration: number; strongMagnitude: number; weakMagnitude: number }
        ) => Promise<string>;
      };
    }).vibrationActuator;
    if (actuator && typeof actuator.playEffect === 'function') {
      void actuator
        .playEffect('dual-rumble', {
          duration: clamp(durationMs, 10, 350),
          strongMagnitude: clamp(strongMagnitude, 0, 1),
          weakMagnitude: clamp(weakMagnitude, 0, 1),
        })
        .catch(() => {});
      break;
    }
  }
}
