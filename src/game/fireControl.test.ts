import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBreathHoldState,
  cycleFireMode,
  getFireModeModifiers,
  getShotHeatDelta,
  getSupportedFireModes,
  stepBarrelHeat,
  stepBreathHold,
} from './fireControl';

test('Selective fire cycles AUTO -> BURST -> SEMI on rifles and locks SEMI on sniper/pistol', () => {
  assert.deepEqual(getSupportedFireModes('mpt76x'), ['auto', 'burst', 'semi']);
  assert.equal(cycleFireMode('mpt76x', 'auto'), 'burst');
  assert.equal(cycleFireMode('mpt76x', 'burst'), 'semi');
  assert.equal(cycleFireMode('mpt76x', 'semi'), 'auto');

  assert.deepEqual(getSupportedFireModes('bora338'), ['semi']);
  assert.equal(cycleFireMode('bora338', 'semi'), 'semi');

  const autoMods = getFireModeModifiers('auto');
  const burstMods = getFireModeModifiers('burst');
  const semiMods = getFireModeModifiers('semi');
  assert.ok(burstMods.recoilMult < autoMods.recoilMult);
  assert.ok(semiMods.recoilMult < burstMods.recoilMult);
  assert.equal(burstMods.burstCount, 3);
});

test('ADS breath-hold cuts sway, drains stamina to exhaustion, and recovers smoothly', () => {
  const s = createBreathHoldState();
  const cueIn = stepBreathHold(s, 0.1, true, true);
  assert.equal(cueIn, 'inhale');
  assert.equal(s.holding, true);
  assert.ok(s.swayScale <= 0.2);

  // Hold until lungs exhaust (> 3.2s)
  let cueOut: 'inhale' | 'exhale' | null = null;
  for (let i = 0; i < 40; i++) {
    const c = stepBreathHold(s, 0.1, true, true);
    if (c === 'exhale') cueOut = c;
  }
  assert.equal(cueOut, 'exhale');
  assert.equal(s.holding, false);
  assert.equal(s.exhausted, true);
  assert.ok(s.swayScale > 1.2);

  // Recover stamina until exhaustion clears
  for (let i = 0; i < 30; i++) {
    stepBreathHold(s, 0.1, false, true);
  }
  assert.equal(s.exhausted, false);
  assert.ok(s.stamina >= 0.42);
});

test('Barrel thermal heat accumulates per shot and cools monotonically to zero', () => {
  let heat = 0;
  for (let i = 0; i < 10; i++) {
    heat = Math.min(1, heat + getShotHeatDelta('mpt76x'));
  }
  assert.ok(heat > 0.85 && heat <= 1);

  const afterHalfSec = stepBarrelHeat(heat, 0.5);
  assert.ok(afterHalfSec < heat);

  let cooled = afterHalfSec;
  for (let i = 0; i < 60; i++) {
    cooled = stepBarrelHeat(cooled, 0.1);
  }
  assert.equal(cooled, 0);
});
