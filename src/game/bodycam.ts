/**
 * Pure Bodycam / Unrecord camera kinematics, weapon inertia sway,
 * landing shock spring, and multi-phase tactical reload animation solver.
 * Decoupled from Three.js runtime for deterministic unit testing and zero-GC simulation.
 */

export interface BodycamState {
  breathTime: number;
  strafeRoll: number;
  swayYaw: number;
  swayPitch: number;
  swayRoll: number;
  landDip: number;
  landVel: number;
  recoilRoll: number;
  footstepPulse: number;
}

export interface BodycamStepInput {
  dt: number;
  /** Horizontal speed in m/s */
  horizSpeed: number;
  /** Max reference speed for gait normalization */
  maxSpeed: number;
  /** Lateral movement velocity relative to camera right vector (+right, -left) */
  strafeVelocity: number;
  /** Accumulated walk distance in meters */
  walkDist: number;
  /** Frame mouse yaw delta in radians */
  lookDeltaYaw: number;
  /** Frame mouse pitch delta in radians */
  lookDeltaPitch: number;
  grounded: boolean;
  isAds: boolean;
  isCrouching: boolean;
  isSliding: boolean;
  isSilentWalk: boolean;
}

export interface BodycamOutput {
  camOffsetX: number;
  camOffsetY: number;
  camPitchOffset: number;
  camYawOffset: number;
  camRollOffset: number;
  vmOffsetX: number;
  vmOffsetY: number;
  vmOffsetZ: number;
  vmRotX: number;
  vmRotY: number;
  vmRotZ: number;
}

export interface ReloadPose {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function createBodycamState(): BodycamState {
  return {
    breathTime: 0,
    strafeRoll: 0,
    swayYaw: 0,
    swayPitch: 0,
    swayRoll: 0,
    landDip: 0,
    landVel: 0,
    recoilRoll: 0,
    footstepPulse: 0,
  };
}

/**
 * Triggers a physical camera/weapon weight compression when landing from a jump or drop.
 */
export function triggerLandingImpulse(state: BodycamState, impactSpeedDown: number): number {
  const clampedImpact = clamp(impactSpeedDown, 0, 14);
  if (clampedImpact < 2.0) return 0;
  const strength = clamp((clampedImpact - 1.5) / 10, 0.14, 1.0);
  state.landVel -= strength * 2.65;
  state.recoilRoll += (Math.random() > 0.5 ? 1 : -1) * strength * 0.024;
  return strength;
}

/**
 * Triggers rotational bodycam shock roll on weapon recoil or heavy impacts.
 */
export function triggerBodycamShotImpulse(
  state: BodycamState,
  kickStrength: number,
  directionSign: number
): void {
  const sign = directionSign >= 0 ? 1 : -1;
  state.recoilRoll = clamp(state.recoilRoll + sign * kickStrength * 0.028, -0.075, 0.075);
  state.swayPitch = clamp(state.swayPitch + kickStrength * 0.018, -0.09, 0.09);
}

/**
 * Advances Bodycam head-mounted / chest-mounted kinematics and Unrecord-style weapon inertia.
 * Tightens sway & headbob cleanly during ADS so competitive precision is preserved.
 */
export function stepBodycamRig(state: BodycamState, input: BodycamStepInput): BodycamOutput {
  const dt = clamp(input.dt, 0.0001, 0.05);
  state.breathTime += dt;

  const adsScale = input.isAds ? 0.24 : 1.0;
  const crouchScale = input.isCrouching ? 0.62 : 1.0;
  const speedNorm = clamp(input.horizSpeed / Math.max(1, input.maxSpeed), 0, 1.35);

  // 1. Dual-harmonic organic breathing oscillation (realistic chest/helmet micro-drift)
  const breathFreq = input.isAds ? 1.05 : 1.45 + speedNorm * 0.65;
  const breathAmp = (input.isAds ? 0.0018 : 0.0042) * crouchScale;
  const breathPitch =
    Math.sin(state.breathTime * breathFreq) * breathAmp +
    Math.sin(state.breathTime * breathFreq * 2.13 + 0.7) * breathAmp * 0.35;
  const breathYaw = Math.cos(state.breathTime * breathFreq * 0.72) * breathAmp * 0.65;
  const breathRoll = Math.sin(state.breathTime * breathFreq * 0.55 + 1.2) * breathAmp * 0.45;

  // 2. Figure-8 Bodycam gait cycle (vertical heel-strike + lateral hip shift + stride roll)
  let gaitX = 0;
  let gaitY = 0;
  let gaitRoll = 0;
  let gaitPitch = 0;
  if (input.grounded && !input.isSliding && speedNorm > 0.05) {
    const stridePhase = input.walkDist * 2.85;
    const silentMult = input.isSilentWalk ? 0.45 : 1.0;
    const gaitMag = speedNorm * adsScale * crouchScale * silentMult;
    gaitX = Math.cos(stridePhase * 0.5) * 0.026 * gaitMag;
    // Asymmetric heel-strike curve (sharper bottom drop, softer top apex)
    const rawSin = Math.sin(stridePhase);
    gaitY = (rawSin * 0.036 + Math.abs(Math.cos(stridePhase * 0.5)) * 0.012) * gaitMag;
    gaitRoll = Math.cos(stridePhase * 0.5) * 0.018 * gaitMag;
    gaitPitch = -Math.sin(stridePhase) * 0.0075 * gaitMag;
  }

  // 3. Strafe banking roll (natural tactical shoulder lean into lateral movement)
  const maxStrafeRoll = input.isSliding ? 0.068 : 0.036 * adsScale;
  const targetStrafeRoll = clamp(-input.strafeVelocity / Math.max(1, input.maxSpeed), -1, 1) * maxStrafeRoll;
  state.strafeRoll = damp(state.strafeRoll, targetStrafeRoll, 11, dt);

  // 4. Second-order spring for landing compression dip
  const springK = 140;
  const springDamp = 17;
  const landAccel = -springK * state.landDip - springDamp * state.landVel;
  state.landVel += landAccel * dt;
  state.landDip = clamp(state.landDip + state.landVel * dt, -0.22, 0.08);

  // 5. Unrecord-style free-aim weapon lag / mouse inertia sway
  const inertiaSens = input.isAds ? 0.28 : 1.0;
  const targetSwayYaw = clamp(state.swayYaw + input.lookDeltaYaw * 0.85 * inertiaSens, -0.14, 0.14);
  const targetSwayPitch = clamp(state.swayPitch + input.lookDeltaPitch * 0.85 * inertiaSens, -0.1, 0.1);
  const targetSwayRoll = clamp(state.swayRoll - input.lookDeltaYaw * 1.15 * inertiaSens, -0.16, 0.16);

  state.swayYaw = damp(targetSwayYaw, 0, 12.5, dt);
  state.swayPitch = damp(targetSwayPitch, 0, 13.5, dt);
  state.swayRoll = damp(targetSwayRoll, 0, 11.0, dt);

  // 6. Decay recoil bodycam roll & footstep pulse
  state.recoilRoll = damp(state.recoilRoll, 0, 13, dt);
  state.footstepPulse = damp(state.footstepPulse, 0, 16, dt);

  const slideRoll = input.isSliding ? 0.075 : 0;

  return {
    camOffsetX: gaitX,
    camOffsetY: gaitY + state.landDip * 0.85 - state.footstepPulse * 0.012,
    camPitchOffset: breathPitch + gaitPitch + state.landDip * 0.24,
    camYawOffset: breathYaw + state.swayYaw * 0.06,
    camRollOffset: state.strafeRoll + gaitRoll + breathRoll + state.recoilRoll + slideRoll,
    vmOffsetX: -state.swayYaw * 0.18 + gaitX * 0.45,
    vmOffsetY: -state.swayPitch * 0.14 + gaitY * 0.55 + state.landDip * 0.35,
    vmOffsetZ: Math.abs(state.swayYaw) * 0.04,
    vmRotX: -state.swayPitch * 0.42 + gaitPitch * 1.3 + state.landDip * 0.55,
    vmRotY: -state.swayYaw * 0.58,
    vmRotZ: state.swayRoll * 0.65 + state.strafeRoll * 1.45 + state.recoilRoll * 1.2,
  };
}

/**
 * Computes a realistic 4-stage tactical reload pose for the first-person weapon viewmodel:
 * Stage 1 (0.00 - 0.22): Cant rifle inward & elevate barrel to expose magwell
 * Stage 2 (0.22 - 0.58): Eject spent magazine & reach for fresh pouch (dip down)
 * Stage 3 (0.58 - 0.80): Slam fresh magazine home (sharp upward seating impulse)
 * Stage 4 (0.80 - 1.00): Rack charging handle / bolt snap & return smoothly to ready stance
 */
export function computeReloadPose(progress: number): ReloadPose {
  const t = clamp(progress, 0, 1);

  if (t <= 0 || t >= 1) {
    return { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };
  }

  // Smooth envelope so start/end never snap
  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return u * u * (3 - 2 * u);
  };

  if (t < 0.22) {
    // Stage 1: Cant rifle left to inspect/access magwell
    const k = smoothstep(0, 0.22, t);
    return {
      posX: -0.055 * k,
      posY: -0.04 * k,
      posZ: 0.03 * k,
      rotX: 0.26 * k,
      rotY: 0.24 * k,
      rotZ: 0.52 * k,
    };
  }

  if (t < 0.58) {
    // Stage 2: Drop magazine & sweep down
    const k = smoothstep(0.22, 0.58, t);
    const dip = Math.sin(k * Math.PI);
    return {
      posX: -0.055 - 0.03 * dip,
      posY: -0.04 - 0.14 * dip,
      posZ: 0.03 + 0.02 * dip,
      rotX: 0.26 - 0.42 * dip,
      rotY: 0.24 + 0.1 * dip,
      rotZ: 0.52 + 0.14 * dip,
    };
  }

  if (t < 0.8) {
    // Stage 3: Magazine insertion slam upward
    const k = smoothstep(0.58, 0.8, t);
    const slam = Math.sin(k * Math.PI);
    return {
      posX: -0.055 * (1 - k * 0.35),
      posY: -0.04 + 0.055 * slam,
      posZ: 0.03 - 0.025 * slam,
      rotX: 0.26 + 0.12 * slam,
      rotY: 0.24 * (1 - k * 0.3),
      rotZ: 0.52 * (1 - k * 0.25),
    };
  }

  // Stage 4: Bolt rack pull-back & snap back to firing stance
  const k = smoothstep(0.8, 1.0, t);
  const boltKick = Math.sin(k * Math.PI);
  return {
    posX: -0.035 * (1 - k),
    posY: -0.025 * (1 - k) - 0.018 * boltKick,
    posZ: 0.02 * (1 - k) + 0.045 * boltKick,
    rotX: 0.22 * (1 - k) - 0.08 * boltKick,
    rotY: 0.16 * (1 - k),
    rotZ: 0.38 * (1 - k) - 0.12 * boltKick,
  };
}
