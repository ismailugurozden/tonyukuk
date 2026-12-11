import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReloadPose,
  createBodycamState,
  stepBodycamRig,
  triggerBodycamShotImpulse,
  triggerLandingImpulse,
} from './bodycam';

test('Bodycam rig generates figure-8 gait motion when moving and tightens sway under ADS', () => {
  const hipState = createBodycamState();
  const adsState = createBodycamState();

  let hipOut = stepBodycamRig(hipState, {
    dt: 0.016,
    horizSpeed: 6.2,
    maxSpeed: 6.2,
    strafeVelocity: 4.5,
    walkDist: 1.2,
    lookDeltaYaw: 0.06,
    lookDeltaPitch: -0.03,
    grounded: true,
    isAds: false,
    isCrouching: false,
    isSliding: false,
    isSilentWalk: false,
  });

  let adsOut = stepBodycamRig(adsState, {
    dt: 0.016,
    horizSpeed: 6.2,
    maxSpeed: 6.2,
    strafeVelocity: 4.5,
    walkDist: 1.2,
    lookDeltaYaw: 0.06,
    lookDeltaPitch: -0.03,
    grounded: true,
    isAds: true,
    isCrouching: false,
    isSliding: false,
    isSilentWalk: false,
  });

  // Strafe right banks camera roll slightly negative (leaning into movement)
  assert.ok(hipOut.camRollOffset < 0, 'Strafe right should bank camera roll');
  // ADS must significantly stabilize both weapon sway and vertical gait bob
  assert.ok(Math.abs(adsOut.vmOffsetX) < Math.abs(hipOut.vmOffsetX));
  assert.ok(Math.abs(adsOut.camOffsetY) < Math.abs(hipOut.camOffsetY));
});

test('Landing impulse compresses camera spring downward and recovers smoothly', () => {
  const state = createBodycamState();
  const strength = triggerLandingImpulse(state, 7.5);
  assert.ok(strength > 0.4, 'Heavy fall should trigger landing shock');

  let minDip = 0;
  for (let i = 0; i < 15; i++) {
    const out = stepBodycamRig(state, {
      dt: 0.016,
      horizSpeed: 0,
      maxSpeed: 6,
      strafeVelocity: 0,
      walkDist: 0,
      lookDeltaYaw: 0,
      lookDeltaPitch: 0,
      grounded: true,
      isAds: false,
      isCrouching: false,
      isSliding: false,
      isSilentWalk: false,
    });
    minDip = Math.min(minDip, out.camOffsetY);
  }
  assert.ok(minDip < -0.03, 'Landing spring should visibly dip eye height');

  // After ~1.5s of settling, dip returns near zero
  for (let i = 0; i < 90; i++) {
    stepBodycamRig(state, {
      dt: 0.016,
      horizSpeed: 0,
      maxSpeed: 6,
      strafeVelocity: 0,
      walkDist: 0,
      lookDeltaYaw: 0,
      lookDeltaPitch: 0,
      grounded: true,
      isAds: false,
      isCrouching: false,
      isSliding: false,
      isSilentWalk: false,
    });
  }
  assert.ok(Math.abs(state.landDip) < 0.005, 'Landing spring should settle back to zero');
});

test('Shot impulse kicks rotational roll and stays bounded', () => {
  const state = createBodycamState();
  for (let i = 0; i < 12; i++) {
    triggerBodycamShotImpulse(state, 1.5, 1);
  }
  assert.ok(state.recoilRoll > 0 && state.recoilRoll <= 0.075);
});

test('4-stage tactical reload pose starts/ends at zero and performs cant, dip, slam, and bolt kick', () => {
  const start = computeReloadPose(0);
  const cant = computeReloadPose(0.2);
  const magDip = computeReloadPose(0.4);
  const magSlam = computeReloadPose(0.69);
  const bolt = computeReloadPose(0.9);
  const end = computeReloadPose(1);

  assert.equal(start.rotZ, 0);
  assert.equal(end.rotZ, 0);
  assert.ok(cant.rotZ > 0.35, 'Stage 1 cants rifle inward');
  assert.ok(magDip.posY < -0.1, 'Stage 2 dips weapon during mag swap');
  assert.ok(magSlam.posY > magDip.posY + 0.12, 'Stage 3 slams mag upward');
  assert.ok(bolt.posZ > 0.03, 'Stage 4 pulls charging handle/bolt backward');
});
