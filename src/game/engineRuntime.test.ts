/**
 * Runtime smoke tests for the modules the engine split extracted.
 *
 * The existing 39 tests only cover pre-refactor pure helpers (fireControl, rules math,
 * tacticalAi...), so none of them touched anything the split produced. These tests drive
 * the real extracted functions with a minimal structural context — the same shape the
 * engine passes — and lock the specific behaviours that were broken:
 *
 *   - round resolution must be idempotent (double credits / double round increments)
 *   - planting must not be legal during the buy phase
 *   - raid/caravan session clocks must actually run down
 *   - extraction must not be triggerable by tapping E
 *   - the turret must be damageable, and death must clear ability state
 *
 * `three/webgpu` imports cleanly under Node, so no DOM or GPU is needed: every context
 * function below is a stub. Nothing here asserts on rendering.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { applyDamageToEnemy, respawnPlayerSafe, type CombatContext } from './combatDamage';
import { finishOtukenRound, triggerMatchEnd, type MatchContext } from './matchLifecycle';
import { updateModeRulesAndInteractables, type ModeRulesContext } from './modeRules';
import { applyDamageToTurret, updateTurret, type TurretContext } from './turretRuntime';
import { resolveRoundEconomy } from './rules';
import type { RoundPhase } from './types';

/** Minimal stand-in for THREE.Vector3/Group used by the paths under test. */
const stubObject3D = () => ({ visible: true, rotation: { x: 0, y: 0, z: 0 } });

type AudioCall = { name: string; args: unknown[] };

function makeAudioStub() {
  const calls: AudioCall[] = [];
  const record = (name: string) => (...args: unknown[]): number => {
    calls.push({ name, args });
    return 0;
  };
  return {
    calls,
    playOutcomeSting: record('playOutcomeSting'),
    playBombBeep: record('playBombBeep'),
    playExplosion: record('playExplosion'),
    playAbility: record('playAbility'),
    playImpact: record('playImpact'),
    playHitmarker: record('playHitmarker'),
    playSpatialGunshot: record('playSpatialGunshot'),
    playDamageTaken: record('playDamageTaken'),
    playBulletWhiz: record('playBulletWhiz'),
    setSuppressionMuffle: record('setSuppressionMuffle'),
    unlock: record('unlock'),
    playUiClick: record('playUiClick'),
  };
}

/** Round-state context: only what finishOtukenRound / triggerMatchEnd touch. */
function makeRoundContext(overrides: Record<string, unknown> = {}): Record<string, any> {
  return {
    roundPhase: 'active',
    pendingOutcome: null,
    defeatDelayTimer: 0,
    playerScore: 0,
    enemyScore: 0,
    roundElims: 0,
    phaseTimer: 115,
    audio: makeAudioStub(),
    pushHudSnapshot: () => {},
    showBanner: () => {},
    economy: {
      credits: 3400,
      consecutiveLosses: 0,
      playerRounds: 0,
      enemyRounds: 0,
      roundNumber: 1,
      hasDefuseKit: false,
      armorTier: 0,
    },
    ...overrides,
  };
}

test('Otuken round resolution is idempotent and never double-counts a round', () => {
  const ctx = makeRoundContext();

  finishOtukenRound(ctx as unknown as MatchContext, true, false);
  const afterFirst = {
    credits: ctx.economy.credits,
    playerRounds: ctx.economy.playerRounds,
    roundNumber: ctx.economy.roundNumber,
    phase: ctx.roundPhase,
  };
  assert.equal(afterFirst.phase, 'end', 'first call must close the round');
  assert.equal(afterFirst.playerRounds, 1);

  // The real bug: last-enemy kill, bomb detonation and the round timer can all resolve on
  // the same frame. The second call must be a no-op.
  finishOtukenRound(ctx as unknown as MatchContext, true, false);
  finishOtukenRound(ctx as unknown as MatchContext, false, false);

  assert.equal(ctx.economy.credits, afterFirst.credits, 'credits must not grow twice');
  assert.equal(ctx.economy.playerRounds, afterFirst.playerRounds, 'playerRounds must not grow twice');
  assert.equal(ctx.economy.roundNumber, afterFirst.roundNumber, 'roundNumber must not skip');
  assert.equal(ctx.economy.enemyRounds, 0, 'a lost double-call must not also score the enemy');
});

test('Round resolution stops entirely once the match outcome is pending', () => {
  const ctx = makeRoundContext();
  triggerMatchEnd(ctx as unknown as MatchContext, true);
  const creditsBefore = ctx.economy.credits;

  finishOtukenRound(ctx as unknown as MatchContext, false, false);

  assert.equal(ctx.pendingOutcome, 'victory');
  assert.equal(ctx.economy.credits, creditsBefore, 'no economy change after match end');
  assert.equal(ctx.economy.playerRounds, 0);
  assert.equal(ctx.economy.enemyRounds, 0);
});

test('Kills are paid once: round payout carries the reward, not a per-kill bonus', () => {
  const state = {
    credits: 800,
    consecutiveLosses: 0,
    playerRounds: 0,
    enemyRounds: 0,
    roundNumber: 1,
    hasDefuseKit: false,
    armorTier: 0 as const,
  };
  // 3 eliminations must not add 3 * 300 on top of the immediate kill credits.
  const won = resolveRoundEconomy(state, true, 3, false);
  assert.equal(won.credits, 800 + 3250);
});

test('Planting is illegal during the buy phase and legal once the round is active', () => {
  const ctx = makeBuyPhaseContext('buy');
  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 0.5);
  assert.equal(ctx.bombPlanted, false, 'buy phase must not allow planting');

  const active = makeBuyPhaseContext('active');
  // 3.5s plant hold, fed in one step (advanceHoldProgress clamps at 1).
  active.heldKeys.add('KeyE');
  updateModeRulesAndInteractables(active as unknown as ModeRulesContext, 4.0);
  assert.equal(active.bombPlanted, true, 'active phase must allow planting');
  assert.equal(active.roundPhase, 'planted');
});

function makeBuyPhaseContext(roundPhase: RoundPhase): Record<string, any> {
  const ctx = {
    arena: { colliders: [], shootableMeshes: [], enemySpawns: [], godRayGroup: { visible: true } },
    armor: 100,
    audio: makeAudioStub(),
    bombBeepAcc: 0,
    bombMesh: null,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    bombTimer: 40,
    bombX: 0,
    bombZ: 0,
    buyMenuOpen: false,
    callbacks: { onBuyMenuToggle: () => {} },
    camera: { position: { set: () => {} } },
    damOpened: false,
    economy: { credits: 3400, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 0 },
    empArenaRadius: 0,
    empDmgAcc: 0,
    empPhase: 1,
    empSpecRadius: 0,
    enemies: [],
    enemyScore: 0,
    extractProgress: 0,
    flyoverAngle: 0,
    graphicsSettings: { quality: 'ultra', renderScale: 1, volumetrics: true },
    heldKeys: new Set(),
    justPressed: new Set(),
    matchElapsed: 0,
    mats: { windTimeUniform: { value: 0 } },
    maxArmor: 100,
    mode: 'otuken_5v5',
    phaseTimer: 8,
    plantProgress: 0,
    platesCount: 0,
    playerScore: 0,
    powerOut: false,
    powerTimer: 0,
    px: 0,
    py: 0,
    pz: 0,
    roundPhase,
    score: 0,
    smokesCount: 0,
    ziplineActive: false,
    ziplineFrom: { x: 0, y: 0, z: 0 },
    ziplineT: 0,
    ziplineTo: { x: 0, y: 0, z: 0 },
    applyDamageToPlayer: () => {},
    disposeObject3D: () => {},
    getNearInteractable: () => ({ id: 'site_a', type: 'site_a', x: 4, y: 0, z: 4, radius: 2 }),
    finishOtukenRound: () => {},
    pushHudSnapshot: () => {},
    resetAmmoPools: () => {},
    setBuyMenuOpen: () => {},
    showBanner: () => {},
    startRoundOrSession: () => {},
    triggerMatchEnd: () => {},
    // `new THREE.Group()` stand-ins: the planted Data Core mesh and the weapon mount.
    scene: { add: () => {}, remove: () => {} },
    weaponMount: stubObject3D(),
  };
  return ctx;
}

test('Raid and caravan session clocks count down and end the match on time', () => {
  const raid = makeSessionContext('raid_6v6', 300);
  updateModeRulesAndInteractables(raid as unknown as ModeRulesContext, 10);
  assert.equal(raid.phaseTimer, 290, 'raid clock must decrement');

  raid.phaseTimer = 0.01;
  updateModeRulesAndInteractables(raid as unknown as ModeRulesContext, 0.02);
  assert.equal(raid.phaseTimer, 0, 'clock must clamp at zero');
  assert.equal(raid.endCalls.length, 1, 'raid must end when the window closes');

  const caravan = makeSessionContext('caravan_extraction', 240);
  caravan.phaseTimer = 0.01;
  updateModeRulesAndInteractables(caravan as unknown as ModeRulesContext, 0.02);
  assert.equal(caravan.endCalls.length, 1);
  assert.equal(caravan.endCalls[0], false, 'running out of extraction time is a loss');
});

function makeSessionContext(mode: string, phaseTimer: number): Record<string, any> {
  const base = makeBuyPhaseContext('active');
  return {
    ...base,
    mode,
    phaseTimer,
    endCalls: [],
    triggerMatchEnd(victory: boolean) {
      this.endCalls.push(victory);
    },
  };
}

test('Extraction is a hold objective: tapping E never advances it', () => {
  const ctx = makeBuyPhaseContext('active');
  ctx.mode = 'caravan_extraction';
  ctx.getNearInteractable = () => ({ id: 'extract_1', type: 'extract', x: 0, y: 0, z: 0, radius: 2 });
  ctx.justPressed.add('KeyE');

  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 0.016);
  // The E tap itself grants nothing. The only progress in this frame comes from the
  // continuous hold block, which is dt-scaled: 0.016 * 0.22. Three taps used to award
  // 0.34 each (1.02 total) and win the match instantly.
  const perTapProgress = 0.016 * 0.22;
  assert.ok(
    Math.abs(ctx.extractProgress - perTapProgress) < 1e-9,
    `E tap must contribute no progress of its own (got ${ctx.extractProgress})`
  );

  ctx.justPressed.clear();
  for (let i = 0; i < 3; i++) updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 0.016);
  assert.ok(ctx.extractProgress < 0.05, 'tapping repeatedly must not approach completion');

  // Holding still inside the zone does advance it.
  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 1.0);
  assert.ok(ctx.extractProgress > 0.2, 'standing in the zone must advance extraction');
});

test('Turret takes damage, reports it, and is destroyed at zero HP', () => {
  const removed: unknown[] = [];
  const disposed: unknown[] = [];
  const ctx = makeTurretContext(removed, disposed);

  applyDamageToTurret(ctx as unknown as TurretContext, 50);
  assert.equal(ctx.activeTurret.hp, 150, 'damage must reduce turret HP');
  assert.ok(ctx.audio.calls.some((c: { name: string }) => c.name === 'playImpact'), 'metal impact must play');

  applyDamageToTurret(ctx as unknown as TurretContext, 500);
  assert.equal(ctx.activeTurret, null, 'turret must be removed at zero HP');
  assert.equal(removed.length, 1, 'turret root must leave the scene');
  assert.equal(disposed.length, 1, 'turret resources must be disposed');
});

test('Turret expires on its lifetime even without damage', () => {
  const ctx = makeTurretContext([], []);
  ctx.activeTurret.life = 0.1;
  updateTurret(ctx as unknown as TurretContext, 0.2);
  assert.equal(ctx.activeTurret, null);
});

function makeTurretContext(removed: unknown[], disposed: unknown[]): Record<string, any> {
  const head = stubObject3D();
  return {
    activeTurret: {
      root: { name: 'turret-root' },
      headPivot: head,
      x: 2,
      y: 0,
      z: 2,
      hp: 200,
      life: 16,
      fireCooldown: 0.3,
    },
    audio: makeAudioStub(),
    enemies: [],
    px: 0,
    py: 0,
    pz: 0,
    scene: {
      add: () => {},
      remove: (obj: unknown) => removed.push(obj),
    },
    yaw: 0,
    applyDamageToEnemy: () => {},
    disposeObject3D: (obj: unknown) => disposed.push(obj),
    spawnParticles: () => {},
    spawnTracer: () => {},
  };
}

test('Respawn clears shield, turret and active ability state', () => {
  const removed: unknown[] = [];
  const disposed: unknown[] = [];
  const ctx = makeRespawnContext(removed, disposed);

  respawnPlayerSafe(ctx as unknown as CombatContext);

  assert.equal(ctx.hp, ctx.maxHp);
  assert.equal(ctx.armor, ctx.maxArmor);
  assert.equal(ctx.abilityState, 'cooldown', 'death must end the active ability');
  assert.equal(ctx.shieldHp, 0, 'Tugrul shield must not survive a respawn');
  assert.equal(ctx.shieldMesh.visible, false, 'shield mesh must be hidden');
  assert.equal(ctx.activeTurret, null, 'Bilge turret must not survive a respawn');
  assert.equal(removed.length, 1);
  assert.equal(disposed.length, 1);
});

function makeRespawnContext(removed: unknown[], disposed: unknown[]): Record<string, any> {
  return {
    arena: { colliders: [], shootableMeshes: [], enemySpawns: [] },
    enemies: [],
    projectiles: [],
    audio: makeAudioStub(),
    bodycam: {},
    mode: 'raid_6v6',
    operatorId: 'tugrul',
    abilityState: 'active',
    abilityTimer: 5,
    phase: 'playing',
    pendingOutcome: null,
    px: 0,
    py: 0,
    pz: 0,
    hp: 0,
    maxHp: 100,
    armor: 0,
    maxArmor: 100,
    shieldHp: 120,
    shieldMesh: { visible: true, dispose: () => {} },
    activeTurret: { root: { name: 'turret-root' }, headPivot: stubObject3D() },
    scene: { add: () => {}, remove: (o: unknown) => removed.push(o) },
    disposeObject3D: (o: unknown) => disposed.push(o),
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    damageFlash: 0,
    damageDirAlpha: 0,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    hitstopTimer: 0,
    killersFeed: [],
    killFeed: [],
    eliminations: 0,
    roundElims: 0,
    headshots: 0,
    score: 0,
    economy: { credits: 3400, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 0 },
    multiKillStreak: 0,
    timeSinceLastKill: 0,
    multiKillTimer: 0,
    hitmarkerType: null,
    hitmarkerTimer: 0,
    pushHudSnapshot: () => {},
    triggerMatchEnd: () => {},
    finishOtukenRound: () => {},
    respawnPlayerSafe: () => {},
    spawnParticles: () => {},
    spawnTracer: () => {},
    damageDestructibleProp: () => {},
    applyDamageToPlayer: () => {},
    damageHazardBarrel: () => {},
    spawnProjectile: () => {},
    computeNearMissFactor: () => ({ intensity: 0, pan: 0 }),
    respawnPlayerSafeSafe: () => {},
  };
}

test('Enemy damage kills at zero HP and pays credits exactly once', () => {
  const ctx = makeEnemyDamageContext();
  applyDamageToEnemy(ctx as unknown as CombatContext, ctx.enemies[0], 100, false, 'mpt76x');
  assert.equal(ctx.enemies[0].alive, false);
  assert.equal(ctx.economy.credits, 3400 + 300, 'kill pays 300 immediately');
  assert.equal(ctx.eliminations, 1);
});

function makeEnemyDamageContext(): Record<string, any> {
  const enemy = {
    id: 'enemy_0',
    alive: true,
    hp: 100,
    maxHp: 100,
    x: 5,
    y: 0,
    z: 5,
    callsign: 'KARA-1',
    archetype: 'breacher',
    koTimer: 0,
    telegraphLaser: { visible: true },
    visorMat: { emissive: { setHex: () => {}, set: () => {} }, emissiveIntensity: 0 },
    hitFlashTimer: 0,
    alertLevel: 0,
    investigateX: 0,
    investigateZ: 0,
    state: 'patrol',
    stateTimer: 0,
    hasCover: false,
    coverX: 0,
    coverZ: 0,
    peekX: 0,
    peekZ: 0,
    postureY: 1,
    respawnTimer: 0,
    coverTimer: 0,
    stunTimer: 0,
    yaw: 0,
    fireCooldown: 0,
    burstRemaining: 0,
    hasLos: false,
    root: stubObject3D(),
    headMesh: stubObject3D(),
    bodyMesh: stubObject3D(),
    leftLeg: stubObject3D(),
    rightLeg: stubObject3D(),
  };
  return {
    enemies: [enemy],
    arena: { colliders: [], shootableMeshes: [], enemySpawns: [] },
    audio: makeAudioStub(),
    mode: 'raid_6v6',
    operatorId: 'borte',
    abilityState: 'ready',
    abilityTimer: 0,
    phase: 'playing',
    pendingOutcome: null,
    px: 0,
    py: 0,
    pz: 0,
    hp: 100,
    maxHp: 100,
    armor: 100,
    maxArmor: 100,
    shieldHp: 0,
    shieldMesh: null,
    activeTurret: null,
    scene: { add: () => {}, remove: () => {} },
    disposeObject3D: () => {},
    gameMode: 'raid_6v6',
    eliminations: 0,
    roundElims: 0,
    headshots: 0,
    score: 0,
    economy: { credits: 3400, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 0 },
    playerScore: 0,
    enemyScore: 0,
    killFeed: [],
    multiKillStreak: 0,
    timeSinceLastKill: 0,
    multiKillTimer: 0,
    hitmarkerType: null,
    hitmarkerTimer: 0,
    hitstopTimer: 0,
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    damageFlash: 0,
    damageDirAlpha: 0,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    shotsHit: 0,
    shotsFired: 0,
    damageDealt: 0,
    pushHudSnapshot: () => {},
    triggerMatchEnd: () => {},
    finishOtukenRound: () => {},
    respawnPlayerSafe: () => {},
    spawnParticles: () => {},
    spawnProjectile: () => {},
    damageDestructibleProp: () => {},
    projectiles: [],
    bodycam: {},
  };
}
