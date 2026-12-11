import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCompassHeadingDeg,
  computeCompassTicks,
  computeWorldBearingDeg,
  evaluateMultiKill,
  signedAngleDiffDeg,
} from './tacticalCompass';

test('Compass heading maps Three.js FPS yaw accurately to 0..359 military azimuth', () => {
  assert.ok(Math.abs(computeCompassHeadingDeg(0) - 0) < 0.01); // North (-Z)
  assert.ok(Math.abs(computeCompassHeadingDeg(-Math.PI / 2) - 90) < 0.01); // East (+X)
  assert.ok(Math.abs(computeCompassHeadingDeg(Math.PI) - 180) < 0.01); // South (+Z)
  assert.ok(Math.abs(computeCompassHeadingDeg(Math.PI / 2) - 270) < 0.01); // West (-X)

  assert.equal(computeWorldBearingDeg(0, 0, 0, -20), 0);
  assert.equal(computeWorldBearingDeg(0, 0, 20, 0), 90);
  assert.equal(computeWorldBearingDeg(0, 0, 0, 20), 180);
  assert.equal(computeWorldBearingDeg(0, 0, -20, 0), 270);
});

test('Compass ticks wrap across 359->0 cleanly and localize cardinals', () => {
  assert.equal(signedAngleDiffDeg(355, 5), 10);
  assert.equal(signedAngleDiffDeg(5, 355), -10);

  const ticksTr = computeCompassTicks(2, 'tr-TR', 100);
  assert.ok(ticksTr.some((t) => t.deg === 0 && t.label === 'K' && t.isCardinal));
  assert.ok(ticksTr.some((t) => t.deg === 315 && t.label === 'KB'));
  assert.ok(ticksTr.some((t) => t.deg === 45 && t.label === 'KD'));

  const ticksEn = computeCompassTicks(90, 'en-US', 100);
  assert.ok(ticksEn.some((t) => t.deg === 90 && t.label === 'E' && Math.abs(t.offsetNorm) < 0.01));
});

test('Multi-kill evaluator chains kills within 4.5s window and resets after timeout', () => {
  const k1 = evaluateMultiKill(0, 10);
  assert.equal(k1.tier, 'none');
  assert.equal(k1.streakCount, 1);

  const k2 = evaluateMultiKill(k1.streakCount, 2.1);
  assert.equal(k2.tier, 'double');
  assert.equal(k2.bonusScore, 50);

  const k3 = evaluateMultiKill(k2.streakCount, 1.4);
  assert.equal(k3.tier, 'triple');
  assert.equal(k3.bonusScore, 100);

  const kReset = evaluateMultiKill(k3.streakCount, 6.0);
  assert.equal(kReset.tier, 'none');
  assert.equal(kReset.streakCount, 1);
});
