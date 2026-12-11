import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLaserSpreadMultiplier,
  evaluateBarrelDamage,
  computeBlastFalloff,
  formatBodycamTimecode,
  type HazardBarrelState,
} from './tacticalEnvironment.ts';

test('Tactical laser sight tightens hipfire dispersion by 28% and leaves disabled guns unchanged', () => {
  assert.equal(computeLaserSpreadMultiplier(false, false), 1.0);
  assert.equal(computeLaserSpreadMultiplier(false, true), 1.0);
  assert.equal(computeLaserSpreadMultiplier(true, false), 0.72);
  assert.equal(computeLaserSpreadMultiplier(true, true), 0.94);
});

test('Hazard barrel transitions from intact -> pressurized leak -> immediate detonation cleanly', () => {
  const barrel: HazardBarrelState = {
    id: 'b1',
    x: 4,
    y: 0,
    z: -10,
    hp: 60,
    maxHp: 60,
    leaking: false,
    detonated: false,
    fuseTimer: 0,
  };

  const first = evaluateBarrelDamage(barrel, 20);
  assert.equal(first.leakingStarted, false);
  assert.equal(first.detonatedNow, false);
  assert.equal(first.hpRemaining, 40);

  const second = evaluateBarrelDamage(barrel, 18);
  assert.equal(second.leakingStarted, true);
  assert.equal(second.detonatedNow, false);
  assert.equal(barrel.leaking, true);
  assert.ok(barrel.fuseTimer > 2.0);

  const third = evaluateBarrelDamage(barrel, 30);
  assert.equal(third.detonatedNow, true);
  assert.equal(barrel.detonated, true);
  assert.equal(third.hpRemaining, 0);

  // Subsequent hits after detonation are no-ops
  const after = evaluateBarrelDamage(barrel, 50);
  assert.equal(after.detonatedNow, false);
});

test('Radial blast falloff scales damage monotonically with distance and triggers nearby chain reactions', () => {
  const close = computeBlastFalloff(1.0, 8.5, 135);
  const mid = computeBlastFalloff(4.2, 8.5, 135);
  const far = computeBlastFalloff(9.0, 8.5, 135);

  assert.equal(close.inRadius, true);
  assert.equal(mid.inRadius, true);
  assert.equal(far.inRadius, false);
  assert.ok(close.damage > mid.damage && mid.damage > 0);
  assert.equal(close.triggersChain, true);
  assert.equal(far.damage, 0);
  assert.equal(far.triggersChain, false);
});

test('Bodycam timecode formats zero, sub-minute, and multi-minute clocks accurately', () => {
  assert.equal(formatBodycamTimecode(0), '00:00');
  assert.equal(formatBodycamTimecode(9.8), '00:09');
  assert.equal(formatBodycamTimecode(125.4), '02:05');
});
