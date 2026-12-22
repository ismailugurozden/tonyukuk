/**
 * Pure deterministic animation solvers for:
 * 1. First-person mechanical 4-stage reload (magazine drop/insert, support-hand travel, bolt rack)
 * 2. Ceremonial Kama blade slash arc
 * 3. Articulated 3D combatant rigs (two-bone leg gait with knee flexion, upper-body lean/breathing,
 *    head tracking, shoulder-aim weapon transition, muzzle recoil, and hit-flinch)
 *
 * Kept free of Three.js imports so every motion curve can be unit-tested in Node.
 */

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

export interface MechanicalReloadRigPose {
  magOffsetX: number;
  magOffsetY: number;
  magOffsetZ: number;
  magRotX: number;
  magRotZ: number;
  magVisible: boolean;
  leftHandOffsetX: number;
  leftHandOffsetY: number;
  leftHandOffsetZ: number;
  leftHandRotX: number;
  leftHandRotZ: number;
  /** 0..1 pull-back fraction applied to charging handle + bolt during Stage 4 */
  chargingPull: number;
}

/**
 * Solves mechanical sub-part offsets during the 4-stage tactical reload:
 * - Stage 1 (0.00 - 0.18): Support hand releases handguard and grips magazine base
 * - Stage 2 (0.18 - 0.46): Support hand pulls magazine cleanly downward out of magwell
 * - Swap   (0.46 - 0.54): Spent magazine clears below frame; fresh magazine rises from belt
 * - Stage 3 (0.54 - 0.76): Support hand drives fresh magazine firmly upward into magwell
 * - Stage 4 (0.76 - 0.96): Support hand sweeps to charging handle, racks bolt back, returns to forend
 */
export function computeMechanicalReloadRig(
  progress: number,
  isPistol = false
): MechanicalReloadRigPose {
  const t = clamp(progress, 0, 1);
  if (t <= 0 || t >= 1) {
    return {
      magOffsetX: 0,
      magOffsetY: 0,
      magOffsetZ: 0,
      magRotX: 0,
      magRotZ: 0,
      magVisible: true,
      leftHandOffsetX: 0,
      leftHandOffsetY: 0,
      leftHandOffsetZ: 0,
      leftHandRotX: 0,
      leftHandRotZ: 0,
      chargingPull: 0,
    };
  }

  // Hand travel target toward magwell relative to handguard rest
  const magReachZ = isPistol ? 0.02 : 0.14;
  const magReachY = isPistol ? -0.055 : -0.105;
  const magReachX = isPistol ? 0.01 : 0.015;
  const dropDepth = isPistol ? 0.24 : 0.30;

  let magOffsetX = 0;
  let magOffsetY = 0;
  let magOffsetZ = 0;
  let magRotX = 0;
  let magRotZ = 0;
  let magVisible = true;
  let leftHandOffsetX = 0;
  let leftHandOffsetY = 0;
  let leftHandOffsetZ = 0;
  let leftHandRotX = 0;
  let leftHandRotZ = 0;
  let chargingPull = 0;

  if (t < 0.18) {
    const k = smoothstep(0.0, 0.18, t);
    // Subtle wrist flick anticipation right as thumb hits the magazine release latch
    const latchFlick = smoothstep(0.11, 0.18, t);
    leftHandOffsetX = magReachX * k;
    leftHandOffsetY = magReachY * k - latchFlick * 0.008;
    leftHandOffsetZ = magReachZ * k;
    leftHandRotX = 0.22 * k + latchFlick * 0.06;
    leftHandRotZ = -0.18 * k - latchFlick * 0.07;
  } else if (t < 0.46) {
    const k = smoothstep(0.18, 0.46, t);
    const arc = Math.sin(k * Math.PI);
    magOffsetX = -0.012 * arc;
    magOffsetY = -dropDepth * k;
    magOffsetZ = (isPistol ? 0.045 : -0.03) * k - 0.008 * arc;
    magRotX = (isPistol ? 0.32 : -0.26) * k;
    magRotZ = -0.12 * k - 0.06 * arc;

    leftHandOffsetX = magReachX - 0.025 * k - 0.01 * arc;
    leftHandOffsetY = magReachY - dropDepth * 0.85 * k;
    leftHandOffsetZ = magReachZ + (isPistol ? 0.03 : -0.02) * k;
    leftHandRotX = 0.28 + 0.14 * k;
    leftHandRotZ = -0.25 - 0.15 * k;
  } else if (t < 0.54) {
    // Magazine swapped off-frame at bottom of reach
    magVisible = false;
    magOffsetY = -dropDepth;
    leftHandOffsetX = magReachX - 0.025;
    leftHandOffsetY = magReachY - dropDepth * 0.88;
    leftHandOffsetZ = magReachZ;
    leftHandRotX = 0.38;
    leftHandRotZ = -0.35;
  } else if (t < 0.76) {
    // Fresh magazine rises on a subtle curved arc and locks with crisp double-detent seat
    const k = smoothstep(0.54, 0.73, t);
    const inv = 1 - k;
    const seatCurve = Math.sin(smoothstep(0.71, 0.76, t) * Math.PI);
    const seatOvershoot = seatCurve * 0.011;
    const tapCheck = t > 0.735 ? Math.sin(smoothstep(0.735, 0.76, t) * Math.PI) * 0.004 : 0;
    magOffsetX = 0.01 * Math.sin(k * Math.PI) * inv;
    magOffsetY = -dropDepth * inv + seatOvershoot - tapCheck;
    magOffsetZ = (isPistol ? 0.035 : -0.025) * inv;
    magRotX = (isPistol ? 0.24 : -0.2) * inv;

    leftHandOffsetX = magReachX - 0.02 * inv;
    leftHandOffsetY = magReachY - dropDepth * 0.82 * inv + seatOvershoot;
    leftHandOffsetZ = magReachZ;
    leftHandRotX = 0.24 + 0.14 * inv - seatCurve * 0.05;
    leftHandRotZ = -0.2 - 0.14 * inv;
  } else {
    // Stage 4: Support hand sweeps to charging handle, racks bolt firmly, slaps/returns to forend
    const kRackIn = smoothstep(0.76, 0.84, t);
    const kPull = smoothstep(0.84, 0.90, t);
    const kRelease = smoothstep(0.90, 0.945, t);
    const kReturn = smoothstep(0.90, 1.0, t);

    const handleZ = isPistol ? 0.02 : 0.24;
    const handleY = isPistol ? 0.045 : 0.055;
    const handleX = -0.028;

    const releaseSnap = kRelease > 0 && kRelease < 1 ? Math.sin(kRelease * Math.PI) * 0.04 : 0;
    chargingPull = clamp(kPull * (1 - kRelease) - releaseSnap * 0.25, 0, 1);

    const activeWeight = 1 - kReturn;
    const blendFromMag = 1 - kRackIn;
    const targetX = magReachX * blendFromMag + handleX * kRackIn;
    const targetY = magReachY * blendFromMag + handleY * kRackIn;
    const targetZ = magReachZ * blendFromMag + (handleZ + chargingPull * 0.056) * kRackIn;

    leftHandOffsetX = targetX * activeWeight;
    leftHandOffsetY = targetY * activeWeight;
    leftHandOffsetZ = targetZ * activeWeight;
    leftHandRotX = (-0.2 * kRackIn + 0.22 * blendFromMag) * activeWeight;
    leftHandRotZ = (0.32 * kRackIn - 0.2 * blendFromMag) * activeWeight;
  }

  return {
    magOffsetX,
    magOffsetY,
    magOffsetZ,
    magRotX,
    magRotZ,
    magVisible,
    leftHandOffsetX,
    leftHandOffsetY,
    leftHandOffsetZ,
    leftHandRotX,
    leftHandRotZ,
    chargingPull,
  };
}

export interface MeleeSlashPose {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

/**
 * Computes a dynamic diagonal slash arc for the ceremonial Neo-Göktürk Kama dagger.
 * Windup (0..0.22) -> Crisp diagonal cut (0.22..0.55) -> Smooth flourish recovery (0.55..1.0).
 */
export function computeMeleeSlashPose(progress: number): MeleeSlashPose {
  const t = clamp(progress, 0, 1);
  if (t <= 0 || t >= 1) {
    return { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };
  }

  if (t < 0.22) {
    const k = smoothstep(0, 0.22, t);
    const coil = k * k;
    return {
      posX: 0.095 * k,
      posY: 0.078 * k,
      posZ: 0.068 * coil,
      rotX: 0.44 * k,
      rotY: -0.38 * k,
      rotZ: -0.62 * k,
    };
  }

  if (t < 0.56) {
    const k = smoothstep(0.22, 0.56, t);
    // Snappy whip acceleration during blade strike
    const whip = Math.pow(k, 0.82);
    const arc = Math.sin(k * Math.PI);
    return {
      posX: 0.095 - 0.36 * whip,
      posY: 0.078 - 0.165 * whip + 0.036 * arc,
      posZ: 0.068 - 0.24 * arc,
      rotX: 0.44 - 1.42 * whip,
      rotY: -0.38 + 1.12 * whip,
      rotZ: -0.62 + 1.68 * whip,
    };
  }

  const k = smoothstep(0.56, 1.0, t);
  const inv = 1 - k;
  // Subtle wrist flourish twirl on recovery back to ready stance
  const flourish = Math.sin(k * Math.PI) * 0.085;
  return {
    posX: -0.265 * inv,
    posY: -0.087 * inv + flourish * 0.2,
    posZ: 0.068 * inv,
    rotX: -0.98 * inv,
    rotY: 0.74 * inv,
    rotZ: 1.06 * inv + flourish,
  };
}

export interface CombatantPoseInput {
  /** Accumulated stride phase in radians */
  walkPhase: number;
  /** Normalized movement speed 0 (idle) .. 1 (full sprint) */
  moveBlend: number;
  /** Aim/engagement readiness 0 (low-ready patrol) .. 1 (shouldered fire stance) */
  aimBlend: number;
  /** Crouch factor 0 (standing) .. 1 (crouched) */
  crouchBlend: number;
  /** Elapsed time in seconds for organic idle breathing */
  timeSec: number;
  /** Firing recoil impulse 0..1 */
  fireRecoil: number;
  /** Hit flinch intensity 0..1 */
  flinchAmount: number;
  flinchPitch: number;
  flinchRoll: number;
}

export interface CombatantRigPose {
  leftHipX: number;
  leftKneeX: number;
  rightHipX: number;
  rightKneeX: number;
  upperBodyY: number;
  upperBodyPitch: number;
  upperBodyYaw: number;
  upperBodyRoll: number;
  headPitch: number;
  headYaw: number;
  weaponPitch: number;
  weaponYaw: number;
  weaponOffsetY: number;
  weaponOffsetZ: number;
}

/**
 * Pure procedural multi-joint pose solver for Enemies, Allied Fedai bots, and Player TPP Avatar.
 * Guarantees natural bent-knee stride, upper-body aim lean, breathing, recoil kick, and flinch.
 */
export function computeCombatantRigPose(input: CombatantPoseInput): CombatantRigPose {
  const move = clamp(input.moveBlend, 0, 1.25);
  const aim = clamp(input.aimBlend, 0, 1);
  const crouch = clamp(input.crouchBlend, 0, 1);
  const recoil = clamp(input.fireRecoil, 0, 1);
  const flinch = clamp(input.flinchAmount, 0, 1);

  const strideSin = Math.sin(input.walkPhase);
  const strideCos = Math.cos(input.walkPhase);

  // Two-bone leg stride: swing leg bends at the knee during forward lift (realistic non-peg gait)
  const strideAmp = 0.56 * Math.min(1, move);
  const crouchHipBias = crouch * -0.44;
  const crouchKneeBias = crouch * 0.78;

  const leftHipX = strideSin * strideAmp + crouchHipBias;
  const rightHipX = -strideSin * strideAmp + crouchHipBias;

  const leftLift = Math.max(0, -strideCos) * Math.min(1, move);
  const rightLift = Math.max(0, strideCos) * Math.min(1, move);
  const leftKneeX = clamp(crouchKneeBias + leftLift * 0.68 + Math.max(0, -strideSin) * 0.22 * move, 0, 1.35);
  const rightKneeX = clamp(crouchKneeBias + rightLift * 0.68 + Math.max(0, strideSin) * 0.22 * move, 0, 1.35);

  // Upper body asymmetric breathing (faster inhale / softer exhale), smooth cosine heel-strike bob,
  // natural stance-leg hip roll, shoulder counter-twist, combat lean, and hit flinch
  const breathCycle = Math.sin(input.timeSec * 2.05) + 0.28 * Math.sin(input.timeSec * 4.1 - 0.65);
  const breathAmp = 0.011 * (1 - aim * 0.35);
  const breath = breathCycle * breathAmp;
  const moveClamped = Math.min(1, move);
  const strideBob = (0.5 - 0.5 * Math.cos(input.walkPhase * 2)) * 0.036 * moveClamped;
  const strideRoll = strideSin * 0.038 * moveClamped * (1 - aim * 0.55);

  const upperBodyY = breath + strideBob - crouch * 0.14;
  const upperBodyPitch =
    0.055 * moveClamped +
    aim * 0.085 +
    crouch * 0.14 +
    flinch * input.flinchPitch -
    recoil * 0.052;
  const upperBodyYaw = -strideSin * 0.125 * moveClamped * (1 - aim * 0.65) - aim * 0.16;
  const upperBodyRoll = strideRoll + flinch * input.flinchRoll;

  // Head actively stabilizes horizon against stride roll, lean, and breathing
  const headPitch = -upperBodyPitch * 0.58 - flinch * 0.22 - breathCycle * 0.008;
  const headYaw = -upperBodyYaw * 0.76 + Math.sin(input.timeSec * 0.72) * 0.025 * (1 - aim);

  // Weapon shifts from low-ready patrol carry (aim=0) to crisp shouldered aim (aim=1) + sharp shot kick
  const recoilCurve = recoil * Math.sqrt(Math.max(0.0001, recoil));
  const weaponPitch =
    -0.34 * (1 - aim) -
    recoilCurve * 0.18 +
    Math.sin(input.walkPhase * 2 - 0.4) * 0.028 * move * (1 - aim * 0.72);
  const weaponYaw = 0.28 * (1 - aim) + strideSin * 0.024 * moveClamped * (1 - aim * 0.75);
  const weaponOffsetY =
    0.11 * aim +
    recoilCurve * 0.02 +
    (0.5 - 0.5 * Math.cos(input.walkPhase * 2 - 0.35)) * 0.012 * moveClamped * (1 - aim * 0.6);
  const weaponOffsetZ = 0.06 * aim - recoilCurve * 0.062;

  return {
    leftHipX,
    leftKneeX,
    rightHipX,
    rightKneeX,
    upperBodyY,
    upperBodyPitch,
    upperBodyYaw,
    upperBodyRoll,
    headPitch,
    headYaw,
    weaponPitch,
    weaponYaw,
    weaponOffsetY,
    weaponOffsetZ,
  };
}
