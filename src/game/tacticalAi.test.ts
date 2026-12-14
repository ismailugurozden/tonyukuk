import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canEnemyPerceiveTarget,
  computeHitChance,
  evaluateSoundStimulus,
  findBestCoverSpot,
  MIN_RANGE_ACCURACY,
  propagateSquadAlert,
  type CoverBox,
} from './tacticalAi';

test('Enemy vision cone detects forward targets and ignores unaware rear flanks beyond proximity radius', () => {
  // Enemy at origin facing +Z (yaw = 0 => forward = (0, 1))
  assert.equal(
    canEnemyPerceiveTarget({
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      targetX: 2,
      targetZ: 14,
      maxRange: 34,
      hasLineOfSight: true,
    }),
    true
  );

  // Target directly behind enemy at 12m should NOT be spotted
  assert.equal(
    canEnemyPerceiveTarget({
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      targetX: 0,
      targetZ: -12,
      maxRange: 34,
      hasLineOfSight: true,
    }),
    false
  );

  // Target right behind enemy within 4m triggers close-quarters proximity awareness
  assert.equal(
    canEnemyPerceiveTarget({
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      targetX: 0,
      targetZ: -4,
      maxRange: 34,
      hasLineOfSight: true,
    }),
    true
  );

  // Volumetric smoke or optical cloak blocks vision even in front
  assert.equal(
    canEnemyPerceiveTarget({
      enemyX: 0,
      enemyZ: 0,
      enemyYaw: 0,
      targetX: 0,
      targetZ: 10,
      maxRange: 34,
      isTargetInSmoke: true,
      hasLineOfSight: true,
    }),
    false
  );
});

test('Acoustic perception differentiates loud gunfire, suppressed fire, sprint footsteps, and 0 dB stealth', () => {
  const loudFar = evaluateSoundStimulus({
    soundX: 0,
    soundZ: 30,
    enemyX: 0,
    enemyZ: 0,
    kind: 'gunshot_loud',
  });
  assert.equal(loudFar.heard, true);

  const suppFar = evaluateSoundStimulus({
    soundX: 0,
    soundZ: 30,
    enemyX: 0,
    enemyZ: 0,
    kind: 'gunshot_suppressed',
  });
  assert.equal(suppFar.heard, false);

  const suppClose = evaluateSoundStimulus({
    soundX: 0,
    soundZ: 9,
    enemyX: 0,
    enemyZ: 0,
    kind: 'gunshot_suppressed',
  });
  assert.equal(suppClose.heard, true);

  const silent = evaluateSoundStimulus({
    soundX: 0,
    soundZ: 2,
    enemyX: 0,
    enemyZ: 0,
    kind: 'silent',
  });
  assert.equal(silent.heard, false);
});

test('Cover planner picks the far side of an obstacle blocking threat line-of-sight', () => {
  const colliders: CoverBox[] = [
    // Solid sandstone pillar centered at (0, 0)
    { minX: -1.5, maxX: 1.5, minY: 0, maxY: 2.2, minZ: -1.5, maxZ: 1.5 },
  ];

  // Threat is at (0, 14), enemy is at (2, -3) => best cover must be on the -Z side (z < -1.5)
  const cover = findBestCoverSpot({
    enemyX: 2,
    enemyZ: -3,
    threatX: 0,
    threatZ: 14,
    colliders,
    arenaBound: 40,
  });

  assert.ok(cover !== null, 'Should find valid cover behind pillar');
  assert.ok(cover!.z < -1.5, `Cover Z (${cover!.z}) must be on shielded -Z side opposite threat`);
});

test('Squad radio alert wakes nearby living unstunned allies within range only', () => {
  const alerted = propagateSquadAlert('e1', 0, 0, [
    { id: 'e1', x: 0, z: 0, alive: true, stunned: false, alertLevel: 1 },
    { id: 'e2', x: 10, z: 4, alive: true, stunned: false, alertLevel: 0 },
    { id: 'e3', x: 8, z: 2, alive: true, stunned: true, alertLevel: 0 },
    { id: 'e4', x: 35, z: 0, alive: true, stunned: false, alertLevel: 0 },
    { id: 'e5', x: 5, z: 5, alive: false, stunned: false, alertLevel: 0 },
  ]);
  assert.deepEqual(alerted, ['e2']);
});

test('Enemy hit chance falls off with range and bottoms out instead of reaching zero', () => {
  // Inside the sweet spot the shooter keeps full accuracy.
  assert.equal(computeHitChance(0.58, 5, 52), 0.58);
  assert.equal(computeHitChance(0.58, 12, 52), 0.58);

  // Monotonically decreasing past the sweet spot: this is the property that was missing,
  // where a marksman at 50 m was exactly as lethal as one at 5 m.
  const near = computeHitChance(0.58, 20, 52);
  const mid = computeHitChance(0.58, 36, 52);
  const far = computeHitChance(0.58, 52, 52);
  assert.ok(near > mid && mid > far, `expected ${near} > ${mid} > ${far}`);

  // A floor keeps distant enemies threatening rather than harmless.
  assert.equal(far, MIN_RANGE_ACCURACY);
  assert.ok(MIN_RANGE_ACCURACY > 0);

  // Degenerate input must not produce NaN or throw. A non-finite distance is treated as
  // "point blank" and keeps full accuracy; an unusable range degrades to the floor.
  assert.equal(computeHitChance(0.42, Number.NaN, 34), 0.42);
  assert.equal(computeHitChance(0.42, 30, 0), MIN_RANGE_ACCURACY);
  assert.equal(computeHitChance(0.42, 40, 34), MIN_RANGE_ACCURACY);
  assert.ok(Number.isFinite(computeHitChance(0.42, 20, 34)));
});
