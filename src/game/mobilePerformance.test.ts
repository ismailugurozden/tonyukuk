import test from 'node:test';
import assert from 'node:assert/strict';
import { createMobileDrsState, stepMobileDrs } from './mobilePerformance';

test('mobile DRS scales render resolution down under sustained heavy frames and clamps at minScale', () => {
  let state = createMobileDrsState({ enabled: true, targetFps: 60, minScale: 0.65, maxScale: 1.0 });

  // Simulate 45 sustained 32ms frames (~31 FPS) -> DRS must step down cleanly
  let changes = 0;
  for (let i = 0; i < 120; i++) {
    const res = stepMobileDrs(state, 0.032);
    state = res.nextState;
    if (res.scaleChanged) changes++;
  }

  assert.ok(changes >= 2, 'Expected DRS to step down under heavy GPU load');
  assert.ok(state.currentScale < 0.9, 'Scale should drop below 0.90 under heavy load');
  assert.ok(state.currentScale >= 0.65, 'Scale must never fall below 0.65 floor');
});

test('mobile DRS recovers smoothly toward maxScale when frame headroom returns', () => {
  let state = createMobileDrsState({
    enabled: true,
    targetFps: 60,
    minScale: 0.65,
    maxScale: 1.0,
    initialScale: 0.72,
  });

  // Simulate 3.6s of fast 10ms frames (~100 FPS headroom) respecting 0.6s hysteresis cooldown
  for (let i = 0; i < 360; i++) {
    state = stepMobileDrs(state, 0.01).nextState;
  }

  assert.ok(state.currentScale > 0.85, 'Scale should recover toward 1.0 when frames are fast');
  assert.ok(state.currentScale <= 1.0);
});

test('disabled DRS leaves renderScale untouched', () => {
  const initial = createMobileDrsState({ enabled: false, initialScale: 0.9 });
  const res = stepMobileDrs(initial, 0.05);
  assert.equal(res.scaleChanged, false);
  assert.equal(res.recommendedScale, 0.9);
});
