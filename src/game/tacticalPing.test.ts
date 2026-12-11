import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSuppressionCutoffHz,
  projectWorldPointToScreen,
  stepSuppression,
} from './tacticalPing';

test('World-to-screen ping projection centers forward target, shifts right, and hides rear target', () => {
  const center = projectWorldPointToScreen({
    camX: 0,
    camY: 1.6,
    camZ: 0,
    camYaw: 0,
    camPitch: 0,
    fovDeg: 75,
    aspect: 16 / 9,
    worldX: 0,
    worldY: 1.6,
    worldZ: -20,
  });
  assert.equal(center.inFront, true);
  assert.ok(Math.abs(center.xPct - 50) < 0.2);
  assert.ok(Math.abs(center.yPct - 50) < 0.2);
  assert.ok(Math.abs(center.distanceMeters - 20) < 0.1);

  const rightTarget = projectWorldPointToScreen({
    camX: 0,
    camY: 1.6,
    camZ: 0,
    camYaw: 0,
    camPitch: 0,
    fovDeg: 75,
    aspect: 16 / 9,
    worldX: 6,
    worldY: 1.6,
    worldZ: -20,
  });
  assert.equal(rightTarget.inFront, true);
  assert.ok(rightTarget.xPct > 60);

  const behind = projectWorldPointToScreen({
    camX: 0,
    camY: 1.6,
    camZ: 0,
    camYaw: 0,
    camPitch: 0,
    fovDeg: 75,
    aspect: 16 / 9,
    worldX: 0,
    worldY: 1.6,
    worldZ: 15,
  });
  assert.equal(behind.inFront, false);
});

test('Suppression accumulates bounded [0..1], decays cleanly, and maps lowpass acoustic cutoff', () => {
  let sup = stepSuppression(0, 0.016, 0.55);
  assert.ok(sup > 0.5 && sup <= 1);

  sup = stepSuppression(sup, 0.016, 0.8);
  assert.ok(sup <= 1);

  const clearHz = computeSuppressionCutoffHz(0);
  const heavyHz = computeSuppressionCutoffHz(1);
  assert.equal(clearHz, 20000);
  assert.ok(heavyHz >= 1400 && heavyHz <= 1500);

  for (let i = 0; i < 60; i++) {
    sup = stepSuppression(sup, 0.1, 0);
  }
  assert.equal(sup, 0);
});
