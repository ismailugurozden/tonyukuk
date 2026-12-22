import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVirtualStickVector,
  computeTouchLookDelta,
  computeGyroLookDelta,
  shapeGyroAxisDeg,
  sanitizeMobileControlPrefs,
  sanitizeHudElementOverride,
  getDefaultMobileControlPrefs,
  HAPTIC_PATTERNS,
} from './mobileControls';

test('virtual thumbstick applies circular deadzone, clamps radius, and triggers push-up sprint lock', () => {
  const dead = computeVirtualStickVector(3, -3, 48, 0.14);
  assert.equal(dead.right, 0);
  assert.equal(dead.forward, 0);
  assert.equal(dead.sprintLocked, false);

  const forwardFull = computeVirtualStickVector(0, -80, 48, 0.14);
  assert.equal(forwardFull.right, 0);
  assert.equal(forwardFull.forward, 1);
  assert.equal(forwardFull.knobY, -48);
  assert.equal(forwardFull.sprintLocked, true);

  const strafeRight = computeVirtualStickVector(48, 0, 48, 0.14);
  assert.equal(strafeRight.right, 1);
  assert.equal(strafeRight.forward, 0);
  assert.equal(strafeRight.sprintLocked, false);
});

test('touch look delta clamps extreme jumps and slows cleanly during ADS', () => {
  const hip = computeTouchLookDelta(20, -10, false, 1.0);
  const ads = computeTouchLookDelta(20, -10, true, 1.0);
  assert.ok(Math.abs(ads.dYaw) < Math.abs(hip.dYaw));
  assert.ok(hip.dYaw < 0, 'dragging right turns yaw negative in engine convention');
  assert.ok(hip.dPitch > 0, 'dragging up pitches upward');

  const spike = computeTouchLookDelta(500, -500, false, 1.0);
  const maxClamped = computeTouchLookDelta(90, -90, false, 1.0);
  assert.equal(spike.dYaw, maxClamped.dYaw);
  assert.equal(spike.dPitch, maxClamped.dPitch);
});

test('gyroscope response curves filter micro-jitter and dampen fine ADS micro-aim', () => {
  const drift = computeGyroLookDelta(0.03, -0.04, false, 1.0, 0.08, 'linear');
  assert.equal(drift.dYaw, 0);
  assert.equal(drift.dPitch, 0);

  const linearSmall = Math.abs(shapeGyroAxisDeg(1.5, 'linear', true, 0.08));
  const expSmall = Math.abs(shapeGyroAxisDeg(1.5, 'exponential', true, 0.08));
  const adsPrecSmall = Math.abs(shapeGyroAxisDeg(1.5, 'precision_ads', true, 0.08));

  assert.ok(expSmall < linearSmall, 'exponential curve softens small micro-tilts');
  assert.ok(adsPrecSmall < expSmall, 'precision_ads softens ADS micro-tilts even further');

  const turn = computeGyroLookDelta(2.0, 4.0, false, 1.0, 0.08, 'exponential');
  assert.ok(turn.dYaw < 0);
  assert.ok(turn.dPitch > 0);
});

test('sanitizeMobileControlPrefs clamps sensitivities, gyro curves, and HUD layout overrides', () => {
  const defaults = getDefaultMobileControlPrefs(true);
  assert.equal(defaults.touchHudEnabled, true);
  assert.equal(defaults.gyroCurve, 'precision_ads');
  assert.equal(defaults.buyMenuMode, 'radial');

  const ov = sanitizeHudElementOverride({
    offsetX: 999,
    offsetY: -999,
    scale: 4.5,
    opacity: 0.1,
  });
  assert.equal(ov.offsetX, 180);
  assert.equal(ov.offsetY, -180);
  assert.equal(ov.scale, 1.35);
  assert.equal(ov.opacity, 0.45);

  const sanitized = sanitizeMobileControlPrefs(
    {
      touchHudEnabled: true,
      preset: 'invalid_preset',
      gyroEnabled: true,
      gyroCurve: 'exponential',
      touchSensitivity: 99,
      gyroSensitivity: -5,
      hapticsEnabled: false,
      buyMenuMode: 'radial',
      hudOverrides: {
        rightFire: { offsetX: -40, offsetY: -20, scale: 1.15, opacity: 0.85 },
      },
    },
    false
  );
  assert.equal(sanitized.preset, 'four_finger');
  assert.equal(sanitized.gyroCurve, 'exponential');
  assert.equal(sanitized.touchSensitivity, 2.2);
  assert.equal(sanitized.gyroSensitivity, 0.3);
  assert.equal(sanitized.hapticsEnabled, false);
  assert.equal(sanitized.buyMenuMode, 'radial');
  assert.deepEqual(sanitized.hudOverrides.rightFire, {
    offsetX: -40,
    offsetY: -20,
    scale: 1.15,
    opacity: 0.85,
  });

  // Weapon haptic signatures exist for AHAP/VibrationEffect parity
  assert.ok(Array.isArray(HAPTIC_PATTERNS.kama_finisher));
  assert.ok(Array.isArray(HAPTIC_PATTERNS.fire_sniper));
});
