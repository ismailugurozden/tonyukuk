/**
 * Cross-platform Dynamic Resolution Scaling (DRS 0.65x - 1.0x) & Frame Pacing solver
 * (AND-01 & IOS-01 parity module). Pure TypeScript (zero Three.js imports) so it is
 * directly unit-testable and drives adaptive mobile render scale inside SentinelsEngine.
 */

export interface MobileDrsState {
  enabled: boolean;
  targetFps: number;
  minScale: number;
  maxScale: number;
  currentScale: number;
  emaFrameMs: number;
  cooldownSec: number;
}

export interface MobileDrsStepResult {
  nextState: MobileDrsState;
  recommendedScale: number;
  scaleChanged: boolean;
}

export function createMobileDrsState(options?: {
  enabled?: boolean;
  targetFps?: number;
  minScale?: number;
  maxScale?: number;
  initialScale?: number;
}): MobileDrsState {
  const targetFps = Math.max(30, Math.min(120, options?.targetFps ?? 60));
  const minScale = Math.max(0.55, Math.min(0.95, options?.minScale ?? 0.65));
  const maxScale = Math.max(minScale, Math.min(1.0, options?.maxScale ?? 1.0));
  const initialScale = Math.max(minScale, Math.min(maxScale, options?.initialScale ?? 1.0));
  return {
    enabled: options?.enabled ?? false,
    targetFps,
    minScale,
    maxScale,
    currentScale: initialScale,
    emaFrameMs: 1000 / targetFps,
    cooldownSec: 0,
  };
}

/**
 * Feeds raw frame delta into EMA frame-time tracker and adjusts DRS smoothly with
 * hysteresis + cooldown so resolution never ping-pongs frame-to-frame.
 */
export function stepMobileDrs(state: MobileDrsState, rawDtSec: number): MobileDrsStepResult {
  if (!state.enabled || !Number.isFinite(rawDtSec) || rawDtSec <= 0) {
    return {
      nextState: state,
      recommendedScale: state.currentScale,
      scaleChanged: false,
    };
  }

  const clampedDt = Math.max(0.004, Math.min(0.08, rawDtSec));
  const frameMs = clampedDt * 1000;
  const emaFrameMs = state.emaFrameMs * 0.88 + frameMs * 0.12;
  const nextCooldown = Math.max(0, state.cooldownSec - clampedDt);

  if (nextCooldown > 0) {
    return {
      nextState: {
        ...state,
        emaFrameMs,
        cooldownSec: nextCooldown,
      },
      recommendedScale: state.currentScale,
      scaleChanged: false,
    };
  }

  const budgetMs = 1000 / state.targetFps;
  let nextScale = state.currentScale;

  // Step down decisively when sustained frame time exceeds 112% of budget
  if (emaFrameMs > budgetMs * 1.12 && state.currentScale > state.minScale) {
    nextScale = Math.max(state.minScale, Number((state.currentScale - 0.05).toFixed(2)));
  } else if (emaFrameMs < budgetMs * 0.82 && state.currentScale < state.maxScale) {
    // Recover gently when headroom stays comfortable
    nextScale = Math.min(state.maxScale, Number((state.currentScale + 0.03).toFixed(2)));
  }

  const scaleChanged = Math.abs(nextScale - state.currentScale) >= 0.02;
  return {
    nextState: {
      ...state,
      emaFrameMs,
      currentScale: scaleChanged ? nextScale : state.currentScale,
      cooldownSec: scaleChanged ? 0.6 : 0,
    },
    recommendedScale: scaleChanged ? nextScale : state.currentScale,
    scaleChanged,
  };
}
