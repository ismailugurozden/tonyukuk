import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCombatShockGrading,
  computeDamageIndicatorAngle,
  computeInspectPose,
  computeNearMissFactor,
} from './combatFeedback';

test('Directional damage angle accurately maps front, right, left, and behind attackers', () => {
  // Player at (0, 0) facing -Z (yaw = 0 => forward = (0, -1), right = (1, 0))
  const front = computeDamageIndicatorAngle(0, 0, 0, 0, -10);
  const right = computeDamageIndicatorAngle(0, 0, 0, 10, 0);
  const left = computeDamageIndicatorAngle(0, 0, 0, -10, 0);
  const behind = computeDamageIndicatorAngle(0, 0, 0, 0, 10);

  assert.ok(Math.abs(front) < 0.01, `Front should be ~0 rad, got ${front}`);
  assert.ok(Math.abs(right - Math.PI / 2) < 0.01, `Right should be ~+PI/2, got ${right}`);
  assert.ok(Math.abs(left + Math.PI / 2) < 0.01, `Left should be ~-PI/2, got ${left}`);
  assert.ok(Math.abs(Math.abs(behind) - Math.PI) < 0.01, `Behind should be ~±PI, got ${behind}`);
});

test('Near-miss bullet whiz computes stereo pan and ignores distant shots', () => {
  const rightWhiz = computeNearMissFactor(0, 0, 0, 0.8, 0, 2.2);
  assert.ok(rightWhiz.intensity > 0.5);
  assert.ok(rightWhiz.pan > 0.8);

  const farMiss = computeNearMissFactor(0, 0, 0, 5.0, 0, 2.2);
  assert.equal(farMiss.intensity, 0);
});

test('Tactical weapon inspect pose starts/ends at neutral and rotates rifle at mid-cycle', () => {
  const start = computeInspectPose(0);
  const mid = computeInspectPose(0.5);
  const end = computeInspectPose(1);

  assert.equal(start.rotY, 0);
  assert.equal(end.rotY, 0);
  assert.ok(mid.rotY > 0.5 && mid.posX < -0.05);
});

test('Combat shock grading stays neutral at full health, escalates under suppression/low HP, and respects balanced quality', () => {
  const calm = computeCombatShockGrading(0, 100, 100, 0.026);
  assert.equal(calm.desaturation, 0);
  assert.equal(calm.grainStrength, 0.026);

  const suppressed = computeCombatShockGrading(0.8, 100, 100, 0.026);
  assert.ok(suppressed.desaturation > 0.15 && suppressed.desaturation <= 0.42);
  assert.ok(suppressed.grainStrength > calm.grainStrength);

  const critical = computeCombatShockGrading(1, 10, 100, 0.026);
  assert.ok(critical.desaturation > suppressed.desaturation);
  assert.ok(critical.desaturation <= 0.42);
  assert.ok(critical.grainStrength <= 0.068);

  const balanced = computeCombatShockGrading(1, 10, 100, 0);
  assert.equal(balanced.desaturation, 0);
  assert.equal(balanced.grainStrength, 0);
});

