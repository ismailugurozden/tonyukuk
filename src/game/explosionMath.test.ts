import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXPLOSION_CONFIGS,
  evaluateExplosionPhase,
  selectExplosionPoolIndex,
} from './explosionMath';

test('explosion timeline peaks incandescent flash early and fades cleanly', () => {
  const start = evaluateExplosionPhase(0.01, 3.4, 1.0);
  const mid = evaluateExplosionPhase(0.18, 3.4, 1.0);
  const late = evaluateExplosionPhase(0.65, 3.4, 1.0);

  assert.ok(start.flashOpacity > 0.85, 'initial flash should be blazing bright');
  assert.ok(mid.flashScale > start.flashScale, 'flash core should expand rapidly');
  assert.ok(mid.flashOpacity < start.flashOpacity, 'flash should fade rapidly');
  assert.equal(late.flashOpacity, 0, 'flash must be completely gone by 0.65s');
});

test('shockwave ring expands monotonically across its lifetime and outgrows fireball', () => {
  const samples = [0.02, 0.1, 0.22, 0.38, 0.55].map((t) =>
    evaluateExplosionPhase(t, 3.4, 1.15)
  );
  for (let i = 1; i < samples.length; i++) {
    assert.ok(
      samples[i].shockRingScale >= samples[i - 1].shockRingScale,
      `shockwave ring must keep expanding at sample ${i}`
    );
  }
  const lateRing = samples[samples.length - 1];
  assert.ok(lateRing.shockRingScale > 7.0, 'barrel shockwave should reach >7m radius');
  assert.ok(
    lateRing.shockRingScale > lateRing.outerFireScale,
    'shockwave ring should outrun the rolling fireball'
  );
});

test('outer fireball rises upward and smoke lingers warmly after flash disappears', () => {
  const early = evaluateExplosionPhase(0.12, 3.4, 1.0);
  const mid = evaluateExplosionPhase(0.55, 3.4, 1.0);
  const linger = evaluateExplosionPhase(1.8, 3.4, 1.0);
  const done = evaluateExplosionPhase(3.5, 3.4, 1.0);

  assert.ok(mid.outerFireRise > early.outerFireRise, 'fireball must rise upward');
  assert.ok(early.smokeHeatGlow > mid.smokeHeatGlow, 'smoke internal glow cools over time');
  assert.equal(linger.innerFireOpacity, 0, 'fireball finishes before lingering smoke');
  assert.ok(linger.smokeEnvelope > 0.5, 'dark smoke column should linger past 1.8s');
  assert.equal(done.done, true, 'explosion slot finishes cleanly at duration end');
  assert.equal(done.smokeEnvelope, 0, 'smoke fully dissipates by end');
});

test('bomb preset outscales grenade preset and all presets have positive light & crater radii', () => {
  assert.ok(EXPLOSION_CONFIGS.bomb.scorchRadius > EXPLOSION_CONFIGS.barrel.scorchRadius);
  assert.ok(EXPLOSION_CONFIGS.barrel.scorchRadius > EXPLOSION_CONFIGS.grenade.scorchRadius);
  for (const [kind, cfg] of Object.entries(EXPLOSION_CONFIGS)) {
    assert.ok(cfg.durationSec > 1.0, `${kind} duration should exceed 1s`);
    assert.ok(cfg.lightIntensity >= 80, `${kind} blast light should visibly illuminate cover`);
    assert.ok(cfg.sparkCount >= 20, `${kind} should launch rich spark streaks`);
  }
});

test('selectExplosionPoolIndex picks free slots first and recycles oldest when saturated', () => {
  assert.equal(
    selectExplosionPoolIndex([
      { active: true, age: 0.9 },
      { active: false, age: 0 },
      { active: true, age: 0.2 },
    ]),
    1
  );
  assert.equal(
    selectExplosionPoolIndex([
      { active: true, age: 0.5 },
      { active: true, age: 2.3 },
      { active: true, age: 1.1 },
    ]),
    1
  );
});
