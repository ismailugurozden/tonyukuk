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
import * as THREE from 'three/webgpu';
import { batchStaticArenaMeshes } from './maps';
import { disposeObject3D, type EngineTeardownContext } from './engineTeardown';

import {
  applyDamageToEnemy,
  applyDamageToPlayer,
  respawnPlayerSafe,
  spawnProjectile,
  updateProjectiles,
  type CombatContext,
} from './combatDamage';
import { updateEnemies, type EnemyDirectorContext } from './enemyDirector';
import { damageHazardBarrel, detonateHazardBarrel, updateHazardBarrels, type HazardBarrelContext } from './hazardBarrels';
import { updateEnemyGrenades, type EnemyGrenadeContext } from './enemyGrenadesRuntime';
import { pushHudSnapshot, type HudSnapshotContext } from './hudSnapshot';
import {
  finishOtukenRound,
  getInteractPromptKey,
  purchaseItem,
  setLoadout,
  setOperator,
  setPrimaryWeapon,
  startMatch,
  startRoundOrSession,
  triggerMatchEnd,
  type MatchContext,
} from './matchLifecycle';
import {
  throwFlashbang,
  triggerOperatorAbility,
  type AbilitiesContext,
} from './operatorAbilities';
import {
  tryStartSlide,
  updatePlayerMovement,
  type MovementContext,
} from './movementController';
import { updateModeRulesAndInteractables, type ModeRulesContext } from './modeRules';
import { applyDamageToTurret, updateTurret, type TurretContext } from './turretRuntime';
import { GAME_MODES, resolveRoundEconomy } from './rules';
import { handleKeyDown, handleKeyUp, handleMouseDown, isModalInputActive, type InputContext } from './engineInput';
import { updateWeaponsAndAbility, type WeaponsTickContext } from './weaponsTick';
import type { RoundPhase, WeaponLoadout } from './types';
import { computeWeaponStats } from './weapons';
import { switchSlot, tryFireWeapon, type WeaponsContext } from './weaponsRuntime';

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
    playReload: record('playReload'),
    playLowAmmoClick: record('playLowAmmoClick'),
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
    hasLineOfSight: () => true,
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

test('Otuken blocks purchases outside the buy phase', () => {
  const ctx = makeRoundContext();
  ctx.mode = 'otuken_5v5';
  ctx.roundPhase = 'active';
  ctx.economy = { ...ctx.economy, credits: 5000 };
  ctx.rebuildViewmodel = () => {};
  ctx.setPrimaryWeapon = () => {};

  const boughtMidRound = purchaseItem(ctx as unknown as MatchContext, 'armor_lv2');
  assert.equal(boughtMidRound, false, 'mid-round purchase must be refused');
  assert.equal(ctx.economy.credits, 5000, 'refusal must not spend credits');

  ctx.roundPhase = 'buy';
  const boughtInBuy = purchaseItem(ctx as unknown as MatchContext, 'armor_lv2');
  assert.equal(boughtInBuy, true, 'buy phase must allow purchasing');
  assert.equal(ctx.economy.credits, 5000 - 650);
});

test('Operator swap clears the previous operator ability state', () => {
  const removed: unknown[] = [];
  const disposed: unknown[] = [];
  const ctx = makeRoundContext();
  ctx.operatorId = 'tugrul';
  ctx.abilityState = 'active';
  ctx.abilityTimer = 4;
  ctx.shieldHp = 120;
  ctx.shieldMesh = { visible: true };
  ctx.activeTurret = { root: { name: 'turret-root' }, headPivot: stubObject3D() };
  ctx.scene = { add: () => {}, remove: (o: unknown) => removed.push(o) };
  ctx.disposeObject3D = (o: unknown) => disposed.push(o);

  setOperator(ctx as unknown as MatchContext, 'bilge');

  assert.equal(ctx.operatorId, 'bilge');
  assert.equal(ctx.abilityState, 'ready', 'new operator starts ready');
  assert.equal(ctx.shieldHp, 0, 'old shield must not carry over');
  assert.equal(ctx.shieldMesh.visible, false);
  assert.equal(ctx.activeTurret, null, 'old turret must be torn down');
  assert.equal(removed.length, 1);
  assert.equal(disposed.length, 1);
});

test('Zipline ride ends at the cable endpoint instead of dropping to the floor', () => {
  const ctx = makeMovementContext();
  ctx.ziplineActive = true;
  ctx.ziplineT = 1;
  ctx.ziplineFrom.set(0, 8, 0);
  ctx.ziplineTo.set(40, 6.5, 0);

  updatePlayerMovement(ctx as unknown as MovementContext, 0.016);

  assert.equal(ctx.ziplineActive, false, 'ride must finish');
  assert.equal(ctx.py, 6.5, 'must land on the cable endpoint, not y=0');
  assert.equal(ctx.vy, 0, 'vertical velocity must not carry over');
  assert.equal(ctx.grounded, true, 'player must be grounded on arrival');
});

test('Vaulting requires a real cover height and a grounded player', () => {
  const box = {
    minX: -1,
    maxX: 1,
    minZ: -1,
    maxZ: 1,
    minY: 0,
    maxY: 1.0,
    vaultable: true,
    disabled: false,
  };

  // Low lip: stepping up is fine, but it must not trigger the vault launch impulse.
  const lowLip = makeMovementContext();
  lowLip.arena.colliders = [{ ...box, maxY: 0.3 }];
  lowLip.heldKeys.add('Space');
  updatePlayerMovement(lowLip as unknown as MovementContext, 0.016);
  assert.equal(lowLip.vy, 0, 'a 30 cm lip must not apply the vault boost');

  // Chest-high cover while grounded: mantle is allowed.
  const grounded = makeMovementContext();
  grounded.arena.colliders = [box];
  grounded.heldKeys.add('Space');
  updatePlayerMovement(grounded as unknown as MovementContext, 0.016);
  assert.ok(grounded.py > 0.9, `grounded mantle should climb, got ${grounded.py}`);
  assert.equal(grounded.vy, 3.2, 'vault must apply its upward impulse');

  // Same box while airborne: no climb, which closes the airborne ladder exploit.
  const airborne = makeMovementContext({ grounded: false });
  airborne.arena.colliders = [box];
  airborne.heldKeys.add('Space');
  updatePlayerMovement(airborne as unknown as MovementContext, 0.016);
  assert.equal(airborne.py, 0, 'airborne mantle must be refused');
  assert.equal(airborne.vy, 0, 'airborne mantle must not launch the player');
});

/** Movement stub: the fields updatePlayerMovement reads on the paths under test. */
function makeMovementContext(overrides: Record<string, unknown> = {}): Record<string, any> {
  const vec = (x = 0, y = 0, z = 0) => ({
    x,
    y,
    z,
    set(nx: number, ny: number, nz: number) {
      this.x = nx;
      this.y = ny;
      this.z = nz;
      return this;
    },
  });
  return {
    arena: {
      colliders: [],
      shootableMeshes: [],
      enemySpawns: [],
      ramps: [],
      surfaceZones: [],
      arenaBound: 60,
    },
    audio: makeAudioStub(),
    bodycam: {
      breathPhase: 0,
      gaitPhase: 0,
      strafe: 0,
      landingOffset: 0,
      landingVel: 0,
      reloadPhase: 0,
    },
    breathHold: { stamina: 1, holding: false, exhausted: false },
    buyMenuOpen: false,
    camera: { position: vec(), rotation: { set: () => {} }, fov: 75 },
    cameraMode: 'fpp',
    cameraTrauma: 0,
    coyoteTimer: 0,
    crouchToggle: false,
    frameLookDeltaPitch: 0,
    frameLookDeltaYaw: 0,
    grounded: true,
    heldKeys: new Set<string>(),
    inspectDuration: 0,
    inspectTimer: 0,
    isCrouching: false,
    jumpBufferTimer: 0,
    mouseAdsHeld: false,
    operatorId: 'borte',
    peekTilt: 0,
    pitch: 0,
    plateTimer: 0,
    px: 0,
    py: 0,
    pz: 0,
    recoilKickZ: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    reloadDuration: 0,
    reloadTimer: 0,
    reloading: false,
    slideCooldown: 0,
    slideDirX: 0,
    slideDirZ: 0,
    slideTimer: 0,
    stepDistAcc: 0,
    tppAvatar: null,
    vx: 0,
    vy: 0,
    vz: 0,
    walkDist: 0,
    weaponMount: { visible: true },
    yaw: 0,
    ziplineActive: false,
    ziplineFrom: vec(),
    ziplineT: 0,
    ziplineTo: vec(),
    getActiveWeaponId: () => 'mpt76x',
    getNearInteractable: () => null,
    getWeaponStats: () => ({ moveSpeed: 5.2, magSize: 30 }),
    notifyEnemiesOfSound: () => {},
    pushHudSnapshot: () => {},
    ...overrides,
  };
}

test('Bolt-action magazine penalty rounds symmetrically and honours the floor', () => {
  const bare: WeaponLoadout = {
    muzzle: 'muz_none',
    optic: 'opt_none',
    stock: 'stk_none',
    magazine: 'mag_none',
    underbarrel: 'und_none',
  };

  // bora338 ships 5 rounds. mag_ap is -5, scaled to 30% for the bolt action -> -1.5.
  // Math.round(-1.5) is -1 in JS and gave 4 rounds; the intended penalty is 2 -> 3.
  const apRounds = computeWeaponStats('bora338', { ...bare, magazine: 'mag_ap' }).magSize;
  assert.equal(apRounds, 3, 'AP magazine must be a 2-round penalty, not 1');

  // The floor still protects the bolt action from over-shrinking.
  assert.ok(apRounds >= 3);

  // A 30-round rifle with the extended mag gains its full +10.
  const extended = computeWeaponStats('mpt76x', { ...bare, magazine: 'mag_extended' }).magSize;
  assert.equal(extended, 40);
});

test('Tugrul shield only absorbs frontal fire', () => {
  // Engine convention: yaw 0 => forward (0, 0, -1). Player at origin facing -Z.
  const frontal = makeShieldContext(0, 0, -10);
  applyDamageToPlayer(frontal as unknown as CombatContext, 40, false, 0, -10);
  assert.equal(frontal.shieldHp, 80, 'frontal damage must drain the shield pool');
  assert.equal(frontal.hp, 100, 'no health lost while the shield absorbs');

  // Same damage from behind must reach the body.
  const behind = makeShieldContext(0, 0, 10);
  applyDamageToPlayer(behind as unknown as CombatContext, 40, false, 0, 10);
  assert.equal(behind.shieldHp, 120, 'shield must be untouched by rear fire');
  assert.ok(behind.hp < 100, 'rear fire must damage the player');

  // A flank at ~90 degrees also bypasses the 60-degree cone.
  const flank = makeShieldContext(0, 0, -10);
  applyDamageToPlayer(flank as unknown as CombatContext, 40, false, -10, 0);
  assert.equal(flank.shieldHp, 120, 'flank fire must bypass the shield');
});

function makeShieldContext(px: number, pz: number, _unusedZ: number): Record<string, any> {
  const base = makeEnemyDamageContext();
  return {
    ...base,
    operatorId: 'tugrul',
    abilityState: 'active',
    abilityTimer: 5,
    px,
    pz,
    yaw: 0,
    hp: 100,
    maxHp: 100,
    armor: 0,
    maxArmor: 100,
    shieldHp: 120,
    shieldMesh: { visible: true },
    roundPhase: 'active',
    phase: 'playing',
    pendingOutcome: null,
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    damageFlash: 0,
    damageDirAlpha: 0,
    hitstopTimer: 0,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    killFeed: [],
    pushHudSnapshot: () => {},
  };
}

test('A death after the plant does not cancel the ticking core', () => {
  const planted = makeShieldContext(0, 0, 0);
  planted.operatorId = 'borte';
  planted.abilityState = 'ready';
  planted.mode = 'otuken_5v5';
  planted.roundPhase = 'planted';
  planted.hp = 5;
  let finishes = 0;
  planted.finishOtukenRound = () => {
    finishes++;
  };
  applyDamageToPlayer(planted as unknown as CombatContext, 200, false, 0, -10);
  assert.equal(planted.hp <= 0, true, 'player must die');
  assert.equal(finishes, 0, 'planted round must be decided by the detonation timer');

  // Without a plant the death must still close the round immediately.
  const unplanted = makeShieldContext(0, 0, 0);
  unplanted.operatorId = 'borte';
  unplanted.abilityState = 'ready';
  unplanted.mode = 'otuken_5v5';
  unplanted.roundPhase = 'active';
  unplanted.hp = 5;
  let finishes2 = 0;
  unplanted.finishOtukenRound = () => {
    finishes2++;
  };
  applyDamageToPlayer(unplanted as unknown as CombatContext, 200, false, 0, -10);
  assert.equal(finishes2, 1, 'unplanted round must end on death');
});

test('Slot switching preserves each gun barrel heat and spray position', () => {
  const ctx = makeWeaponsContext();

  // Heat the primary up mid-spray.
  ctx.barrelHeat = 0.6;
  ctx.shotIndexInSpray = 7;

  switchSlot(ctx as unknown as WeaponsContext, 2);
  assert.equal(ctx.barrelHeat, 0, 'the pistol starts cold');
  assert.equal(ctx.shotIndexInSpray, 0, 'the pistol starts a fresh spray');

  // Tapping back must restore the primary state instead of laundering the heat away.
  switchSlot(ctx as unknown as WeaponsContext, 1);
  assert.equal(ctx.barrelHeat, 0.6, 'primary heat must survive the round trip');
  assert.equal(ctx.shotIndexInSpray, 7, 'primary spray position must survive');
});

function makeWeaponsContext(): Record<string, any> {
  return {
    abilityState: 'ready',
    abilityTimer: 0,
    activeSlot: 1,
    ammoByWeapon: {},
    arena: null,
    audio: makeAudioStub(),
    barrelHeat: 0,
    bodycam: {},
    boltBlowback: 0,
    breathHold: { stamina: 1, holding: false, exhausted: false },
    burstRemaining: 0,
    cachedWeaponStats: new Map(),
    camera: {},
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    enemies: [],
    fireCooldown: 0,
    fireModeByWeapon: {},
    weaponSprayState: {},
    grounded: true,
    inspectTimer: 0,
    isCrouching: false,
    kursadReloadBuffTimer: 0,
    laserOn: false,
    mouseAdsHeld: false,
    operatorId: 'borte',
    primaryWeaponId: 'mpt76x',
    pushHudSnapshot: () => {},
    rebuildViewmodel: () => {},
    shotIndexInSpray: 0,
    sprayResetTimer: 0,
    // rebuildViewmodel builds real THREE objects; give it a material library stand-in and
    // empty loadouts so the module-level call succeeds without touching the GPU.
    mats: { sharedMaterials: new Set(), windTimeUniform: { value: 0 } },
    loadouts: { mpt76x: {}, sarsilmaz9x: {}, kama: {} },
    viewmodelObj: null,
    weaponMount: { add: () => {}, remove: () => {} },
    disposeObject3D: () => {},
  };
}


test('Turret refuses to fire on enemies hidden behind cover', () => {
  const visible = makeTurretContext([], []);
  visible.enemies = [
    { id: 'e1', alive: true, x: 6, y: 0, z: 0 },
    { id: 'e2', alive: true, x: -6, y: 0, z: 0 },
  ];
  const visibleHits: string[] = [];
  visible.applyDamageToEnemy = (enemy: { id: string }) => visibleHits.push(enemy.id);
  visible.hasLineOfSight = (_fx: number, _fz: number, tx: number) => tx > 0; // only +X visible
  updateTurret(visible as unknown as TurretContext, 0.4);
  assert.deepEqual(visibleHits, ['e1'], 'only the enemy in line of sight may be shot');

  const blocked = makeTurretContext([], []);
  blocked.enemies = [{ id: 'e1', alive: true, x: 6, y: 0, z: 0 }];
  const blockedHits: string[] = [];
  blocked.applyDamageToEnemy = (enemy: { id: string }) => blockedHits.push(enemy.id);
  blocked.hasLineOfSight = () => false;
  updateTurret(blocked as unknown as TurretContext, 0.4);
  assert.deepEqual(blockedHits, [], 'a wall must stop the turret entirely');
});

test('Static arena batcher merges matching static meshes while preserving shootables and kept props', () => {
  const root = new THREE.Group();
  const stoneMat = new THREE.MeshStandardNodeMaterial({ color: 0x888888 });
  const clothMat = new THREE.MeshStandardNodeMaterial({ color: 0x224466 });

  const wallA = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 1), stoneMat);
  wallA.position.set(-5, 1.5, 0);
  wallA.castShadow = true;
  wallA.receiveShadow = true;
  wallA.userData = { wallbang: 'stone', isWorld: true };

  const wallB = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1), stoneMat);
  wallB.position.set(5, 1.5, 0);
  wallB.castShadow = true;
  wallB.receiveShadow = true;
  wallB.userData = { wallbang: 'stone', isWorld: true };

  const destructibleCrate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5), stoneMat);
  destructibleCrate.userData = { wallbang: 'wood', isWorld: true, destructibleId: 'crate_1' };

  const windBanner = new THREE.Mesh(new THREE.PlaneGeometry(2, 3), clothMat);
  root.add(wallA, wallB, destructibleCrate, windBanner);

  const shootables: THREE.Object3D[] = [wallA, wallB, destructibleCrate];
  const saved = batchStaticArenaMeshes(
    root,
    shootables,
    new Set([destructibleCrate]),
    new Set([clothMat])
  );

  assert.equal(saved, 1, 'two matching static walls must collapse into one batched draw call');
  assert.equal(shootables.length, 2, 'shootables must keep the destructible crate plus the merged wall batch');
  assert.ok(shootables.includes(destructibleCrate), 'destructible crate must stay untouched in shootables');
  const mergedWall = shootables.find((m) => m !== destructibleCrate) as THREE.Mesh;
  assert.equal((mergedWall.userData as { wallbang?: string }).wallbang, 'stone');
  assert.ok(root.children.includes(windBanner), 'wind-animated cloth material must not be merged');
  stoneMat.dispose();
  clothMat.dispose();
});

test('disposeObject3D disposes per-object material textures without touching shared library textures', () => {
  const sharedTex = new THREE.Texture();
  const localTex = new THREE.Texture();
  let sharedDisposed = 0;
  let localDisposed = 0;
  sharedTex.dispose = () => {
    sharedDisposed++;
  };
  localTex.dispose = () => {
    localDisposed++;
  };

  const sharedMat = new THREE.MeshStandardNodeMaterial({ map: sharedTex });
  const localMat = new THREE.MeshStandardNodeMaterial({ map: localTex });
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), sharedMat),
    new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), localMat)
  );

  const ctx = {
    sharedGeos: new Set<THREE.BufferGeometry>(),
    mats: {
      sharedMaterials: new Set<THREE.Material>([sharedMat]),
      sharedTextures: new Set<THREE.Texture>([sharedTex]),
    },
  } as unknown as EngineTeardownContext;

  disposeObject3D(ctx, root);
  assert.equal(sharedDisposed, 0, 'shared MaterialLibrary textures must remain alive across arena switches');
  assert.equal(localDisposed, 1, 'non-shared material textures must be disposed to prevent GPU memory leaks');
  sharedMat.dispose();
});

test('Defender dying on enemy-planted bomb ends round in defeat; dead player cannot defuse or move', () => {
  const defender = makeShieldContext(0, 0, 0);
  defender.operatorId = 'borte';
  defender.abilityState = 'ready';
  defender.mode = 'otuken_5v5';
  defender.roundPhase = 'planted';
  defender.bombPlanted = true;
  defender.bombPlantedByPlayer = false;
  defender.hp = 5;
  const results: boolean[] = [];
  defender.finishOtukenRound = (won: boolean) => results.push(won);
  applyDamageToPlayer(defender as unknown as CombatContext, 200, false, 0, -10);
  assert.deepEqual(results, [false], 'defender dying with enemy bomb ticking must lose immediately');

  // Dead player standing on enemy bomb must not advance defuse or get an interact prompt
  const deadMode = makeBuyPhaseContext('planted');
  deadMode.hp = 0;
  deadMode.bombPlanted = true;
  deadMode.bombPlantedByPlayer = false;
  deadMode.bombX = 4;
  deadMode.bombZ = 4;
  deadMode.px = 4;
  deadMode.pz = 4;
  deadMode.heldKeys.add('KeyE');
  updateModeRulesAndInteractables(deadMode as unknown as ModeRulesContext, 8.0);
  assert.equal(deadMode.plantProgress, 0, 'dead player must never advance defusal');
  assert.equal(getInteractPromptKey(deadMode as unknown as MatchContext), null);
});

test('Defusal requires proximity to the actual planted bomb (not an empty alternate site)', () => {
  const ctx = makeBuyPhaseContext('planted');
  ctx.bombPlanted = true;
  ctx.bombPlantedByPlayer = false;
  ctx.bombX = -26;
  ctx.bombZ = -18;
  // Player stands on empty Site B (52m away)
  ctx.px = 26;
  ctx.pz = -18;
  ctx.getNearInteractable = () => ({ id: 'site_b', type: 'site_b', x: 26, y: 0, z: -18, radius: 4 });
  ctx.heldKeys.add('KeyE');
  let finished = 0;
  ctx.finishOtukenRound = () => finished++;

  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 8.0);
  assert.equal(ctx.plantProgress, 0, 'must not defuse from the wrong bombsite');
  assert.equal(finished, 0);
  assert.equal(getInteractPromptKey(ctx as unknown as MatchContext), null);

  // Move player onto actual Site A where bomb was planted -> defusal succeeds
  ctx.px = -26;
  ctx.pz = -18;
  ctx.getNearInteractable = () => ({ id: 'site_a', type: 'site_a', x: -26, y: 0, z: -18, radius: 4 });
  assert.equal(getInteractPromptKey(ctx as unknown as MatchContext), 'UI_HUD_DEFUSE_PROMPT');
  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 8.0);
  assert.equal(finished, 1, 'defusal at real bomb location must win the round');
});

test('Eliminating last hostile does not auto-win when enemy bomb is active, and carrier role transfers pre-plant', () => {
  const ctx = makeEnemyDamageContext();
  ctx.mode = 'otuken_5v5';
  ctx.bombPlanted = true;
  ctx.bombPlantedByPlayer = false;
  let wins = 0;
  ctx.finishOtukenRound = () => wins++;

  applyDamageToEnemy(ctx as unknown as CombatContext, ctx.enemies[0], 200, false, 'mpt76x');
  assert.equal(wins, 0, 'must still defuse enemy bomb after eliminating all hostiles');

  // Carrier inheritance pre-plant
  const ctx2 = makeEnemyDamageContext();
  ctx2.mode = 'otuken_5v5';
  ctx2.bombPlanted = false;
  const e2 = { ...ctx2.enemies[0], id: 'enemy_1', x: 8, z: 8, isObjectiveCarrier: false };
  ctx2.enemies[0].isObjectiveCarrier = true;
  ctx2.enemies[0].targetSiteType = 'site_b';
  ctx2.enemies.push(e2);
  applyDamageToEnemy(ctx2 as unknown as CombatContext, ctx2.enemies[0], 200, false, 'mpt76x');
  assert.equal(e2.isObjectiveCarrier, true, 'surviving teammate must inherit objective carrier duty');
  assert.equal(e2.targetSiteType, 'site_b');
});

test('Enemy carrier blocked by obstacle never remote-plants and enemies freeze during buy/end phases', () => {
  let planted = 0;
  const carrier: any = {
    id: 'e0',
    alive: true,
    hp: 100,
    maxHp: 100,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    archetype: 'breacher',
    koTimer: 0,
    hitFlashTimer: 0,
    stunTimer: 0,
    state: 'planting',
    stateTimer: 0,
    plantProgress: 0,
    isObjectiveCarrier: true,
    targetSiteType: 'site_a',
    burstRemaining: 0,
    fireCooldown: 0,
    patrolTargetX: 0,
    patrolTargetZ: 0,
    walkPhase: 0,
    respawnTimer: 0,
    alertLevel: 0,
    coverX: 0,
    coverZ: 0,
    peekX: 0,
    peekZ: 0,
    hasCover: false,
    coverTimer: 0,
    postureY: 1,
    investigateX: 0,
    investigateZ: 0,
    root: { position: { set: () => {} }, rotation: { x: 0, y: 0 }, scale: { set: () => {} }, visible: true },
    leftLeg: { rotation: { x: 0 } },
    rightLeg: { rotation: { x: 0 } },
    visorMat: { emissive: { setHex: () => {} }, emissiveIntensity: 0 },
    telegraphLaser: { visible: true },
  };
  const dirCtx: any = {
    arena: {
      arenaBound: 40,
      colliders: [],
      shootableMeshes: [],
      enemySpawns: [],
      interactables: [{ id: 'site_a', type: 'site_a', x: -26, y: 0, z: -18, radius: 4 }],
    },
    enemies: [carrier],
    activeSmokes: [],
    audio: makeAudioStub(),
    raycaster: { set: () => {}, far: 100, intersectObjects: () => [] },
    mode: 'otuken_5v5',
    operatorId: 'borte',
    abilityState: 'ready',
    px: 20,
    py: 0,
    pz: 20,
    hp: 100,
    yaw: 0,
    isCrouching: false,
    uavTimer: 0,
    bombPlanted: false,
    bombX: 0,
    bombZ: 0,
    suppression: 0,
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    collidesPoint: () => true, // Completely blocked by a wall 31m away from site A
    spawnTracer: () => {},
    applyDamageToPlayer: () => {},
    activeTurret: null,
    applyDamageToTurret: () => {},
    roundPhase: 'active',
    isPlayerAttackingRound: false,
    completeEnemyPlant: () => planted++,
  };

  for (let i = 0; i < 100; i++) {
    updateEnemies(dirCtx as EnemyDirectorContext, 0.1);
  }
  assert.equal(planted, 0, 'blocked carrier far from site must never remote-plant');
  assert.equal(carrier.plantProgress, 0);

  // During buy phase enemies must freeze and hide telegraph lasers
  dirCtx.roundPhase = 'buy';
  dirCtx.collidesPoint = () => false;
  carrier.state = 'patrol';
  carrier.patrolTargetX = 10;
  carrier.telegraphLaser.visible = true;
  updateEnemies(dirCtx as EnemyDirectorContext, 0.5);
  assert.equal(carrier.x, 0, 'enemies must stay frozen during buy phase');
  assert.equal(carrier.telegraphLaser.visible, false);
});

test('High-speed >35m sniper projectile sweeps segment without tunneling and attributes original weapon', () => {
  const ctx = makeEnemyDamageContext();
  ctx.enemies[0].x = 0;
  ctx.enemies[0].y = 0;
  ctx.enemies[0].z = -3.0; // Directly in the middle of a 6.65m single-frame bullet step!
  ctx.enemies[0].hp = 100;
  ctx.getActiveWeaponId = () => 'kama'; // Player swapped to knife mid-flight

  const slot = {
    active: false,
    pos: new THREE.Vector3(),
    prevPos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    damage: 110,
    headshotMult: 2,
    life: 0,
    fromPlayer: true,
    weaponId: 'mpt76x' as const,
    remainingWallbangs: 0,
    mesh: { position: new THREE.Vector3(), visible: false },
  };
  ctx.projectiles = [slot];

  spawnProjectile(
    ctx as unknown as CombatContext,
    new THREE.Vector3(0, 1.5, 0),
    new THREE.Vector3(0, 0, -1),
    133,
    110,
    2.2,
    true,
    'bora338',
    0
  );
  // Single 50ms tick advances 6.65m straight across enemy at z = -3.0
  updateProjectiles(ctx as unknown as CombatContext, 0.05);

  assert.equal(ctx.enemies[0].alive, false, 'swept segment must catch high-speed sniper bullet');
  assert.equal(ctx.killFeed[0].weaponKey, 'WPN_BORA338_NAME', 'kill feed must credit firing weapon');
});

test('Gunsmith blocks free Otuken weapon swaps, prevents mid-match ammo refills, and buy menu refuses duplicates', () => {
  const ctx = makeRoundContext();
  ctx.mode = 'otuken_5v5';
  ctx.phase = 'playing';
  ctx.roundPhase = 'buy';
  ctx.primaryWeaponId = 'mpt76x';
  ctx.activeSlot = 1;
  ctx.armor = 50;
  ctx.smokesCount = 3;
  ctx.flashesCount = 3;
  ctx.economy.credits = 5000;
  ctx.economy.armorTier = 2;
  ctx.economy.hasDefuseKit = true;
  ctx.cachedWeaponStats = new Map();
  ctx.loadouts = { mpt76x: { muzzle: 'muz_none', optic: 'opt_none', stock: 'stk_none', magazine: 'mag_none', underbarrel: 'und_none' } };
  ctx.ammoByWeapon = { mpt76x: { mag: 4, reserve: 10 } };
  ctx.getWeaponStats = () => ({ magSize: 30 });
  ctx.getActiveWeaponId = () => 'mpt76x';
  ctx.rebuildViewmodel = () => {};

  // Free mid-match swap to Bora-338 via Gunsmith must be blocked in Otuken 5v5
  setPrimaryWeapon(ctx as unknown as MatchContext, 'bora338');
  assert.equal(ctx.primaryWeaponId, 'mpt76x', 'Gunsmith must not grant free weapons in Otuken 5v5');

  // Attachment swap mid-match must not refill depleted mag/reserve
  setLoadout(ctx as unknown as MatchContext, 'mpt76x', { ...ctx.loadouts.mpt76x, optic: 'opt_holo' });
  assert.equal(ctx.ammoByWeapon.mpt76x.mag, 4, 'mid-match attachment swap must preserve remaining mag');
  assert.equal(ctx.ammoByWeapon.mpt76x.reserve, 10, 'mid-match attachment swap must preserve remaining reserve');

  // Duplicate purchases must not silently burn credits
  assert.equal(purchaseItem(ctx as unknown as MatchContext, 'defuse_kit'), false);
  assert.equal(purchaseItem(ctx as unknown as MatchContext, 'smoke'), false);
  assert.equal(purchaseItem(ctx as unknown as MatchContext, 'flash'), false);
  assert.equal(purchaseItem(ctx as unknown as MatchContext, 'armor_lv2'), false);
  assert.equal(ctx.economy.credits, 5000, 'refused duplicate purchases must spend zero credits');
});

test('Raid respawn starts real ability cooldown instead of granting a free instant reset', () => {
  const ctx = makeRespawnContext([], []);
  ctx.operatorId = 'tugrul';
  ctx.abilityState = 'active';
  ctx.abilityTimer = 3;

  respawnPlayerSafe(ctx as unknown as CombatContext);
  assert.equal(ctx.abilityState, 'cooldown');
  assert.ok(ctx.abilityTimer > 10, `expected real cooldown timer, got ${ctx.abilityTimer}`);
});

test('First Space press right next to a vaultable crate mantles immediately instead of jumping', () => {
  const ctx = makeMovementContext();
  ctx.arena.colliders = [
    { minX: -1, maxX: 1, minZ: -1.6, maxZ: -0.6, minY: 0, maxY: 1.1, vaultable: true, disabled: false },
  ];
  ctx.px = 0;
  ctx.pz = 0;
  ctx.yaw = 0; // Facing -Z directly toward the crate
  ctx.heldKeys.add('Space');
  ctx.jumpBufferTimer = 0.13;
  updatePlayerMovement(ctx as unknown as MovementContext, 0.016);

  assert.ok(ctx.py > 1.05, `first Space press against cover must vault, got py=${ctx.py}`);
  assert.ok(ctx.vy < 4.0, `vault impulse (3.2) must run instead of full jump (6.2), got vy=${ctx.vy}`);
});

test('Elevated turret passes 3D Y coordinates to hasLineOfSight', () => {
  const ctx = makeTurretContext([], []);
  ctx.activeTurret.y = 3.2;
  ctx.enemies = [{ id: 'e1', alive: true, x: 5, y: 0, z: 2 }];
  let seenFromY = -1;
  let seenToY = -1;
  ctx.hasLineOfSight = (_fx: number, _fz: number, _tx: number, _tz: number, _d: number, fy?: number, ty?: number) => {
    seenFromY = fy ?? -1;
    seenToY = ty ?? -1;
    return true;
  };
  updateTurret(ctx as unknown as TurretContext, 0.4);
  assert.ok(Math.abs(seenFromY - 4.1) < 1e-6, `expected turret LOS fromY=4.1, got ${seenFromY}`);
  assert.ok(Math.abs(seenToY - 1.15) < 1e-6, `expected enemy LOS toY=1.15, got ${seenToY}`);
});

test('Hazard barrel detonation disables its physical collider and respects wall LOS', () => {
  const collider = { minX: -0.38, maxX: 0.38, minY: 0, maxY: 1.08, minZ: -0.38, maxZ: 0.38, vaultable: false, disabled: false };
  const barrel: any = {
    state: { id: 'b0', x: 0, y: 0.54, z: 0, hp: 0, maxHp: 60, leaking: false, detonated: false, fuseTimer: 0 },
    group: { visible: true },
    hitMesh: {},
    collider,
    uHeat: { value: 0 },
    sparkTimer: 0,
  };
  let enemyHits = 0;
  let playerHits = 0;
  const ctx: any = {
    arena: { shootableMeshes: [barrel.hitMesh], colliders: [collider] },
    hazardBarrels: [barrel],
    enemies: [{ id: 'e1', alive: true, x: 2, y: 0, z: 0 }],
    blastPointLight: { position: { set: () => {} }, intensity: 0 },
    audio: { playBarrelExplosion: () => {} },
    px: 2,
    py: 0,
    pz: 0,
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    spawnParticles: () => {},
    notifyEnemiesOfSound: () => {},
    applyDamageToEnemy: () => enemyHits++,
    applyDamageToPlayer: () => playerHits++,
    hasLineOfSight: () => false, // Solid wall between barrel and targets
    getActiveWeaponId: () => 'mpt76x',
  };

  detonateHazardBarrel(ctx as HazardBarrelContext, barrel);
  assert.equal(collider.disabled, true, 'detonated barrel collider must be disabled');
  assert.equal(enemyHits, 0, 'wall must block barrel blast damage to enemy');
  assert.equal(playerHits, 0, 'wall must block barrel blast damage to player');
});

test('Elevated enemy descends to ground off catwalk and Raid respawn restores spawn Y', () => {
  const enemy: any = {
    id: 'e_elev',
    alive: true,
    hp: 100,
    maxHp: 100,
    x: 0,
    y: 3.2,
    z: 0,
    yaw: 0,
    archetype: 'breacher',
    koTimer: 0,
    hitFlashTimer: 0,
    stunTimer: 0,
    state: 'patrol',
    stateTimer: 1,
    plantProgress: 0,
    isObjectiveCarrier: false,
    burstRemaining: 0,
    fireCooldown: 0,
    patrolTargetX: 6,
    patrolTargetZ: 0,
    walkPhase: 0,
    respawnTimer: 0,
    alertLevel: 0,
    coverX: 0,
    coverZ: 0,
    peekX: 0,
    peekZ: 0,
    hasCover: false,
    coverTimer: 0,
    postureY: 1,
    investigateX: 0,
    investigateZ: 0,
    root: { position: { set: () => {} }, rotation: { x: 0, y: 0 }, scale: { set: () => {} }, visible: true },
    leftLeg: { rotation: { x: 0 } },
    rightLeg: { rotation: { x: 0 } },
    visorMat: { emissive: { setHex: () => {} }, emissiveIntensity: 0 },
    telegraphLaser: { visible: false },
  };
  const dirCtx: any = {
    arena: {
      arenaBound: 40,
      colliders: [],
      ramps: [],
      shootableMeshes: [],
      enemySpawns: [{ x: 14, y: 3.2, z: -12 }],
      interactables: [],
    },
    enemies: [enemy],
    activeSmokes: [],
    audio: makeAudioStub(),
    raycaster: { set: () => {}, far: 100, intersectObjects: () => [] },
    mode: 'raid_6v6',
    operatorId: 'borte',
    abilityState: 'ready',
    px: -25,
    py: 0,
    pz: 25,
    hp: 100,
    yaw: 0,
    isCrouching: false,
    uavTimer: 0,
    bombPlanted: false,
    bombX: 0,
    bombZ: 0,
    suppression: 0,
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    collidesPoint: () => false,
    spawnTracer: () => {},
    applyDamageToPlayer: () => {},
    activeTurret: null,
    applyDamageToTurret: () => {},
    roundPhase: 'active',
    isPlayerAttackingRound: true,
    completeEnemyPlant: () => {},
  };

  for (let i = 0; i < 10; i++) updateEnemies(dirCtx as EnemyDirectorContext, 0.1);
  assert.equal(enemy.y, 0, 'enemy with no floor beneath it must drop smoothly to y=0');

  // Now kill and respawn on elevated spawn at y=3.2
  enemy.alive = false;
  enemy.respawnTimer = 0.05;
  updateEnemies(dirCtx as EnemyDirectorContext, 0.1);
  assert.equal(enemy.alive, true);
  assert.equal(enemy.y, 3.2, 'Raid respawn must restore the chosen spawn elevation Y');
});

test('Raid respawn clears velocity, zipline/slide/reload/plate/burst state, and refills ammo pools', () => {
  const ctx = makeRespawnContext([], []) as any;
  let ammoRefilled = 0;
  ctx.vx = 12;
  ctx.vy = -5;
  ctx.vz = 8;
  ctx.ziplineActive = true;
  ctx.slideTimer = 0.4;
  ctx.reloading = true;
  ctx.plateTimer = 0.9;
  ctx.burstRemaining = 2;
  ctx.resetAmmoPools = () => {
    ammoRefilled++;
  };

  respawnPlayerSafe(ctx as CombatContext);
  assert.equal(ctx.vx, 0);
  assert.equal(ctx.vy, 0);
  assert.equal(ctx.vz, 0);
  assert.equal(ctx.ziplineActive, false);
  assert.equal(ctx.slideTimer, 0);
  assert.equal(ctx.reloading, false);
  assert.equal(ctx.plateTimer, 0);
  assert.equal(ctx.burstRemaining, 0);
  assert.equal(ammoRefilled, 1);
});

test('>35m wallbang projectile penetrates wood but stops at solid stone walls', () => {
  const ctx = makeEnemyDamageContext() as any;
  ctx.enemies[0].x = 0;
  ctx.enemies[0].y = 0;
  ctx.enemies[0].z = -5.0;
  ctx.enemies[0].hp = 100;
  ctx.arena = {
    colliders: [
      { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -3.2, maxZ: -2.8, wallbang: 'stone', disabled: false },
    ],
  };

  const makeSlot = () => ({
    active: false,
    pos: new THREE.Vector3(),
    prevPos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    damage: 110,
    headshotMult: 2,
    life: 0,
    fromPlayer: true,
    weaponId: 'bora338' as const,
    remainingWallbangs: 0,
    mesh: { position: new THREE.Vector3(), visible: false },
  });

  ctx.projectiles = [makeSlot()];
  spawnProjectile(
    ctx as CombatContext,
    new THREE.Vector3(0, 1.4, 0),
    new THREE.Vector3(0, 0, -1),
    140,
    110,
    2.0,
    true,
    'bora338',
    1
  );
  updateProjectiles(ctx as CombatContext, 0.05);
  assert.equal(ctx.enemies[0].alive, true, 'stone wall must stop >35m wallbang projectile');

  // Switch barrier to wood -> same projectile must penetrate once and eliminate target
  ctx.arena.colliders[0].wallbang = 'wood';
  ctx.projectiles = [makeSlot()];
  spawnProjectile(
    ctx as CombatContext,
    new THREE.Vector3(0, 1.4, 0),
    new THREE.Vector3(0, 0, -1),
    140,
    110,
    2.0,
    true,
    'bora338',
    1
  );
  updateProjectiles(ctx as CombatContext, 0.05);
  assert.equal(ctx.enemies[0].alive, false, 'wood cover must allow 1 wallbang penetration');
});

test('Steppe Siege BR EMP bypasses player shield/armor and eliminates enemies outside the safe ring', () => {
  const combatCtx = makeEnemyDamageContext() as any;
  combatCtx.operatorId = 'tugrul';
  combatCtx.abilityState = 'active';
  combatCtx.shieldHp = 350;
  combatCtx.armor = 100;
  combatCtx.hp = 100;
  combatCtx.phase = 'playing';
  combatCtx.pendingOutcome = false;
  combatCtx.mode = 'steppe_br';
  combatCtx.bodycam = { swayX: 0, swayY: 0, roll: 0, trauma: 0, recoilPitch: 0, recoilRoll: 0, landingDip: 0 };

  applyDamageToPlayer(combatCtx as CombatContext, 10, false, undefined, undefined, true);
  assert.equal(combatCtx.shieldHp, 350, 'EMP must bypass Tugrul ballistic shield');
  assert.equal(combatCtx.armor, 100, 'EMP must bypass ceramic armor');
  assert.equal(combatCtx.hp, 90, 'EMP must deal full damage directly to HP');

  let matchWon: boolean | null = null;
  const brEnemy: any = {
    id: 'br_e1',
    alive: true,
    hp: 4,
    x: 90,
    z: 0,
    koTimer: 0,
    telegraphLaser: { visible: true },
  };
  const modeCtx: any = {
    arena: { empRingMesh: null, damGateMesh: null, damGateCollider: null, vaultLights: [], godRayGroup: { visible: true } },
    mode: 'steppe_br',
    matchElapsed: 120,
    economy: { roundNumber: 1, hasDefuseKit: false, armorTier: 2 },
    empPhase: 1,
    empSpecRadius: 1600,
    empArenaRadius: 56,
    empDmgAcc: 0,
    damOpened: false,
    px: 0,
    py: 0,
    pz: 0,
    hp: 100,
    enemies: [brEnemy],
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(),
    buyMenuOpen: false,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    plantProgress: 0,
    bombX: 0,
    bombZ: 0,
    roundPhase: 'active',
    audio: makeAudioStub(),
    getNearInteractable: () => null,
    applyDamageToPlayer: () => {},
    showBanner: () => {},
    pushHudSnapshot: () => {},
    triggerMatchEnd: (won: boolean) => {
      matchWon = won;
    },
  };

  updateModeRulesAndInteractables(modeCtx as ModeRulesContext, 1.0);
  assert.equal(brEnemy.alive, false, 'enemy outside EMP ring must take zone damage and die');
  assert.equal(matchWon, true, 'last BR enemy dying to EMP must trigger victory');
});

test('Enemy defender defuses player-planted Data Core and blocked carrier swaps target site', () => {
  let enemyDefused = 0;
  const defender: any = {
    id: 'def_1',
    alive: true,
    hp: 100,
    maxHp: 100,
    x: 1,
    y: 0,
    z: 0,
    yaw: 0,
    archetype: 'breacher',
    koTimer: 0,
    hitFlashTimer: 0,
    stunTimer: 0,
    state: 'patrol',
    stateTimer: 1,
    plantProgress: 0,
    defuseProgress: 0,
    isObjectiveCarrier: false,
    burstRemaining: 0,
    fireCooldown: 0,
    patrolTargetX: 0,
    patrolTargetZ: 0,
    walkPhase: 0,
    respawnTimer: 0,
    alertLevel: 0,
    coverX: 0,
    coverZ: 0,
    peekX: 0,
    peekZ: 0,
    hasCover: false,
    coverTimer: 0,
    postureY: 1,
    investigateX: 0,
    investigateZ: 0,
    root: { position: { set: () => {} }, rotation: { x: 0, y: 0 }, scale: { set: () => {} }, visible: true },
    leftLeg: { rotation: { x: 0 } },
    rightLeg: { rotation: { x: 0 } },
    visorMat: { emissive: { setHex: () => {} }, emissiveIntensity: 0 },
    telegraphLaser: { visible: false },
  };

  const dirCtx: any = {
    arena: {
      arenaBound: 40,
      colliders: [],
      ramps: [],
      shootableMeshes: [],
      enemySpawns: [],
      interactables: [
        { id: 'site_a', type: 'site_a', x: -20, y: 0, z: 0, radius: 3.5 },
        { id: 'site_b', type: 'site_b', x: 20, y: 0, z: 0, radius: 3.5 },
      ],
    },
    enemies: [defender],
    activeSmokes: [],
    audio: makeAudioStub(),
    raycaster: { set: () => {}, far: 100, intersectObjects: () => [] },
    mode: 'otuken_5v5',
    operatorId: 'borte',
    abilityState: 'ready',
    px: 25,
    py: 0,
    pz: 25,
    hp: 0, // Dead attacker: defender should safely defuse the planted core!
    yaw: 0,
    isCrouching: false,
    uavTimer: 0,
    bombPlanted: true,
    bombPlantedByPlayer: true,
    bombX: 0,
    bombZ: 0,
    suppression: 0,
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    collidesPoint: () => false,
    spawnTracer: () => {},
    applyDamageToPlayer: () => {},
    activeTurret: null,
    applyDamageToTurret: () => {},
    roundPhase: 'planted',
    isPlayerAttackingRound: true,
    completeEnemyPlant: () => {},
    completeEnemyDefuse: () => enemyDefused++,
  };

  for (let i = 0; i < 80; i++) updateEnemies(dirCtx as EnemyDirectorContext, 0.1);
  assert.equal(enemyDefused, 1, 'living defender must defuse player-planted core when uncontested');

  // Blocked carrier should flip targetSiteType from site_a -> site_b after 0.8s
  defender.state = 'planting';
  defender.isObjectiveCarrier = true;
  defender.targetSiteType = 'site_a';
  defender.x = 0;
  dirCtx.bombPlanted = false;
  dirCtx.roundPhase = 'active';
  dirCtx.isPlayerAttackingRound = false;
  dirCtx.collidesPoint = () => true;
  for (let i = 0; i < 10; i++) updateEnemies(dirCtx as EnemyDirectorContext, 0.1);
  assert.equal(defender.targetSiteType, 'site_b', 'blocked carrier should rotate to alternate bombsite');
});

test('Tugrul shield flash, Kursad EMP, and Flashbang all respect solid wall LOS and frontal cone', () => {
  const rearEnemy: any = { id: 'rear', alive: true, x: 0, y: 0, z: 4, stunTimer: 0 };
  const wallEnemy: any = { id: 'wall', alive: true, x: 0, y: 0, z: -4, stunTimer: 0 };
  const openEnemy: any = { id: 'open', alive: true, x: 2, y: 0, z: -4, stunTimer: 0 };
  const abCtx: any = {
    abilityState: 'ready',
    abilityTimer: 0,
    operatorId: 'tugrul',
    px: 0,
    py: 0,
    pz: 0,
    yaw: 0, // Facing -Z
    hp: 100,
    maxHp: 100,
    armor: 50,
    maxArmor: 50,
    shieldHp: 0,
    shieldMesh: null,
    flashesCount: 1,
    flashBlind: 0,
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    activeSmokes: [],
    arena: null,
    camera: { getWorldPosition: () => {}, getWorldDirection: () => {} },
    raycaster: { set: () => {}, far: 10, intersectObjects: () => [] },
    enemies: [rearEnemy, wallEnemy, openEnemy],
    audio: makeAudioStub(),
    hasLineOfSight: (_fx: number, _fz: number, tx: number) => tx !== 0, // Block wallEnemy at x=0
    showBanner: () => {},
    spawnParticles: () => {},
    notifyEnemiesOfSound: () => {},
    pushHudSnapshot: () => {},
  };

  triggerOperatorAbility(abCtx as AbilitiesContext);
  assert.equal(rearEnemy.stunTimer, 0, 'Tugrul flash must not stun enemies behind the shield');
  assert.equal(wallEnemy.stunTimer, 0, 'Tugrul flash must not stun enemies behind solid walls');
  assert.ok(openEnemy.stunTimer > 0, 'Tugrul flash must stun visible frontal enemies');

  // Reset and verify Kursad EMP respects LOS
  wallEnemy.stunTimer = 0;
  openEnemy.stunTimer = 0;
  abCtx.operatorId = 'kursad';
  abCtx.abilityState = 'ready';
  triggerOperatorAbility(abCtx as AbilitiesContext);
  assert.equal(wallEnemy.stunTimer, 0, 'Kursad EMP must respect wall LOS');
  assert.ok(openEnemy.stunTimer > 0, 'Kursad EMP must stun enemies with clear LOS');

  // Reset and verify Flashbang respects LOS
  wallEnemy.stunTimer = 0;
  openEnemy.stunTimer = 0;
  throwFlashbang(abCtx as AbilitiesContext);
  assert.equal(wallEnemy.stunTimer, 0, 'Flashbang must not blind enemies behind solid walls');
  assert.ok(openEnemy.stunTimer > 0, 'Flashbang must blind visible enemies');
});

test('Buy menu blocks Lv4->Lv2 armor downgrade and Otuken death strips purchased gear on next round', () => {
  const ctx = makeRoundContext() as any;
  ctx.mode = 'otuken_5v5';
  ctx.roundPhase = 'buy';
  ctx.economy.credits = 4000;
  ctx.economy.armorTier = 4;
  ctx.armor = 40; // Damaged Lv4 armor must NEVER downgrade to Lv2
  assert.equal(purchaseItem(ctx as MatchContext, 'armor_lv2'), false);
  assert.equal(ctx.economy.armorTier, 4);
  assert.equal(ctx.economy.credits, 4000);

  // Verify Otuken round 2 death strips purchased Bora-338, Lv4 armor, and defuse kit
  ctx.economy.roundNumber = 2;
  ctx.economy.hasDefuseKit = true;
  ctx.primaryWeaponId = 'bora338';
  ctx.hp = 0; // Died last round
  ctx.arena = {
    playerSpawn: { x: 0, y: 0, z: 20, yaw: 0 },
    enemySpawns: [{ x: 0, y: 0, z: -20 }],
    vaultLights: [],
    interactables: [],
    destructibles: [],
    godRayGroup: { visible: true },
    shootableMeshes: [],
    colliders: [],
  };
  ctx.mats = {
    obsidianMetal: {},
    bronzeEmissive: {},
    sharedMaterials: new Set(),
    sharedTextures: new Set(),
  };
  ctx.scene = { add: () => {}, remove: () => {} };
  ctx.enemies = [];
  ctx.activeSmokes = [];
  ctx.hazardBarrels = [];
  ctx.projectiles = [];
  ctx.tracerPool = [];
  ctx.debrisPieces = [];
  ctx.shellPool = [];
  ctx.graphicsSettings = { quality: 'ultra', renderScale: 1, volumetrics: true };
  ctx.ammoByWeapon = {};
  ctx.getWeaponStats = () => ({ magSize: 30 });
  ctx.disposeObject3D = () => {};
  ctx.spawnHazardBarrels = () => {};
  ctx.rebuildViewmodel = () => {};
  ctx.audio = { ...makeAudioStub(), setSuppressionMuffle: () => {} };

  startRoundOrSession(ctx as MatchContext, true);
  assert.equal(ctx.primaryWeaponId, 'mpt76x', 'dying in Otuken must strip purchased primary');
  assert.equal(ctx.economy.armorTier, 1, 'dying in Otuken must strip Lv4 armor');
  assert.equal(ctx.economy.hasDefuseKit, false, 'dying in Otuken must strip defuse kit');
  assert.equal(ctx.maxArmor, 25);
});

test('Non-firearm damage (countAsShotHit=false) never inflates shotsHit accuracy and Caravan extraction decays outside pad', () => {
  const combatCtx = makeEnemyDamageContext() as any;
  combatCtx.shotsHit = 0;
  applyDamageToEnemy(combatCtx as CombatContext, combatCtx.enemies[0], 20, false, 'mpt76x', false);
  assert.equal(combatCtx.shotsHit, 0, 'turret/barrel/mortar damage must not increment shotsHit');

  let onPad = true;
  const extractCtx: any = {
    arena: {},
    mode: 'caravan_extraction',
    economy: { roundNumber: 1, hasDefuseKit: false, armorTier: 2 },
    phaseTimer: 240,
    extractProgress: 0.5,
    hp: 100,
    px: 0,
    py: 0,
    pz: 0,
    enemies: [],
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(),
    buyMenuOpen: false,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    plantProgress: 0,
    bombX: 0,
    bombZ: 0,
    roundPhase: 'active',
    powerOut: false,
    audio: makeAudioStub(),
    getNearInteractable: () => (onPad ? { id: 'ex', type: 'extract', x: 0, y: 0, z: 0, radius: 5 } : null),
    pushHudSnapshot: () => {},
    triggerMatchEnd: () => {},
  };

  onPad = false;
  updateModeRulesAndInteractables(extractCtx as ModeRulesContext, 1.0);
  assert.ok(extractCtx.extractProgress < 0.5, 'leaving extraction zone must decay extractProgress');
});

test('Otuken 5v5 buy phase freezes player spawn movement, sliding, firing, grenades, and abilities', () => {
  const moveCtx: any = {
    arena: {
      colliders: [],
      ramps: [],
      surfaceZones: [],
      surfaceMaterial: 'stone',
      arenaBound: 50,
    },
    audio: makeAudioStub(),
    bodycam: { footstepPulse: 0 },
    buyMenuOpen: false,
    cameraMode: 'fpp',
    coyoteTimer: 0.1,
    crouchToggle: false,
    frameLookDeltaPitch: 0,
    frameLookDeltaYaw: 0,
    grounded: true,
    heldKeys: new Set(['KeyW']),
    isCrouching: false,
    jumpBufferTimer: 0,
    mode: 'otuken_5v5',
    mouseAdsHeld: false,
    operatorId: 'kursad',
    peekTilt: 0,
    pitch: 0,
    plateTimer: 0,
    px: 0,
    py: 0,
    pz: 10,
    roundPhase: 'buy',
    slideCooldown: 0,
    slideDirX: 0,
    slideDirZ: -1,
    slideTimer: 0.3,
    stepDistAcc: 0,
    tppAvatar: null,
    vx: 0,
    vy: 0,
    vz: -5,
    walkDist: 0,
    weaponMount: new THREE.Group(),
    yaw: 0,
    ziplineActive: false,
    ziplineFrom: new THREE.Vector3(),
    ziplineT: 0,
    ziplineTo: new THREE.Vector3(),
    getActiveWeaponId: () => 'mpt76x',
    getNearInteractable: () => null,
    notifyEnemiesOfSound: () => {},
    pushHudSnapshot: () => {},
  };

  tryStartSlide(moveCtx as MovementContext);
  assert.equal(moveCtx.slideTimer, 0.3, 'tryStartSlide must not start a new slide during buy phase');
  updatePlayerMovement(moveCtx as MovementContext, 0.25);
  assert.equal(moveCtx.slideTimer, 0, 'buy phase must clear any active slide');
  assert.ok(Math.abs(moveCtx.vz) < 2, 'buy phase must damp horizontal velocity toward zero instead of sprinting');

  let fired = 0;
  let smoked = 0;
  let flashed = 0;
  let abilityUsed = 0;
  const inputCtx: any = {
    phase: 'playing',
    mode: 'otuken_5v5',
    roundPhase: 'buy',
    buyMenuOpen: false,
    hp: 100,
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(),
    mouseFireHeld: false,
    jumpBufferTimer: 0,
    renderer: { domElement: {} },
    audio: { ...makeAudioStub(), unlock: () => {} },
    triggerOperatorAbility: () => { abilityUsed++; },
    throwVolumetricSmoke: () => { smoked++; },
    throwFlashbang: () => { flashed++; },
    tryFireWeapon: () => { fired++; },
  };
  for (const code of ['Space', 'KeyX', 'KeyG', 'KeyF']) {
    handleKeyDown(inputCtx as InputContext, {
      code,
      repeat: false,
      target: null,
      preventDefault: () => {},
    } as any);
  }
  handleMouseDown(inputCtx as InputContext, {
    button: 0,
    target: inputCtx.renderer.domElement,
    clientX: 0,
    clientY: 0,
    preventDefault: () => {},
  } as any);
  assert.equal(inputCtx.jumpBufferTimer, 0, 'jump must be blocked during buy phase');
  assert.equal(abilityUsed, 0, 'operator ability must be blocked during buy phase');
  assert.equal(smoked, 0, 'smoke grenade must be blocked during buy phase');
  assert.equal(flashed, 0, 'flashbang must be blocked during buy phase');
  assert.equal(fired, 0, 'firing must be blocked during buy phase');

  const wpnCtx: any = {
    mode: 'otuken_5v5',
    roundPhase: 'buy',
    fireCooldown: 0,
    reloading: false,
    ziplineActive: false,
    shotsFired: 0,
  };
  tryFireWeapon(wpnCtx as WeaponsContext, true);
  assert.equal(wpnCtx.shotsFired, 0, 'tryFireWeapon must early-return during buy phase');
});

test('Enemy bomb detonation does not award +500 CR objBonus to losing defender', () => {
  const calls: Array<{ playerWon: boolean; objBonus: boolean }> = [];
  const makeDetCtx = (byPlayer: boolean): any => ({
    arena: {},
    mode: 'otuken_5v5',
    roundPhase: 'planted',
    bombPlanted: true,
    bombPlantedByPlayer: byPlayer,
    bombTimer: 0.05,
    bombBeepAcc: 0,
    phaseTimer: 0,
    economy: { roundNumber: byPlayer ? 1 : 2, hasDefuseKit: false, armorTier: 2 },
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(),
    buyMenuOpen: false,
    hp: 100,
    px: 0,
    py: 0,
    pz: 0,
    enemies: [],
    audio: makeAudioStub(),
    finishOtukenRound: (playerWon: boolean, objBonus: boolean) => calls.push({ playerWon, objBonus }),
    getNearInteractable: () => null,
    pushHudSnapshot: () => {},
  });

  updateModeRulesAndInteractables(makeDetCtx(false) as ModeRulesContext, 0.1);
  updateModeRulesAndInteractables(makeDetCtx(true) as ModeRulesContext, 0.1);
  assert.deepEqual(calls[0], { playerWon: false, objBonus: false }, 'enemy detonation must not pay defender objBonus');
  assert.deepEqual(calls[1], { playerWon: true, objBonus: true }, 'player detonation must pay attacker objBonus');
});

test('Steppe Siege BR targetScore matches the 7 spawned non-respawning enemies', () => {
  assert.equal(GAME_MODES.steppe_br.targetScore, 7);
});

test('TPP avatar syncs position and yaw throughout active zipline ride', () => {
  const avatar = new THREE.Group();
  const zipCtx: any = {
    arena: { colliders: [], ramps: [], surfaceZones: [], surfaceMaterial: 'metal', arenaBound: 50 },
    cameraMode: 'tpp',
    heldKeys: new Set<string>(),
    frameLookDeltaYaw: 0,
    frameLookDeltaPitch: 0,
    yaw: 0.5,
    pitch: 0,
    px: 0,
    py: 0,
    pz: 0,
    vy: 0,
    grounded: false,
    ziplineActive: true,
    ziplineT: 0,
    ziplineFrom: new THREE.Vector3(0, 2, 0),
    ziplineTo: new THREE.Vector3(20, 4, 0),
    tppAvatar: avatar,
    weaponMount: new THREE.Group(),
  };

  updatePlayerMovement(zipCtx as MovementContext, 0.5);
  assert.ok(avatar.position.x > 1, 'TPP avatar must move along zipline with player');
  assert.equal(avatar.position.x, zipCtx.px);
  assert.equal(avatar.position.y, zipCtx.py);
  assert.equal(avatar.rotation.y, zipCtx.yaw + Math.PI);
});

test('Title screen Enter/Space is blocked when any [data-modal="true"] exists even if target is null', () => {
  const prevDoc = (globalThis as any).document;
  (globalThis as any).document = {
    querySelector: (sel: string) => (sel === '[data-modal="true"]' ? {} : null),
  };
  try {
    assert.equal(isModalInputActive(null), true);
    let started = 0;
    const ctx: any = {
      phase: 'title',
      startMatch: () => { started++; },
    };
    handleKeyDown(ctx as InputContext, {
      code: 'Enter',
      repeat: false,
      target: null,
      preventDefault: () => {},
    } as any);
    assert.equal(started, 0, 'Enter must not launch match while a modal is open');
  } finally {
    (globalThis as any).document = prevDoc;
  }
});

test('Tugrul shieldHp resets to 0 when ability duration expires', () => {
  const shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  shieldMesh.visible = true;
  const tickCtx: any = {
    abilityState: 'active',
    abilityTimer: 0.05,
    ammoByWeapon: { mpt76x: { mag: 30, reserve: 90 } },
    armor: 50,
    audio: makeAudioStub(),
    barrelHeat: 0,
    boltBlowback: 0,
    breathHold: { holding: false, stamina: 1, swayScale: 1, exhausted: false },
    burstRemaining: 0,
    buyMenuOpen: false,
    fireCooldown: 0,
    heldKeys: new Set<string>(),
    hp: 100,
    kursadReloadBuffTimer: 0,
    maxArmor: 50,
    maxHp: 100,
    mode: 'otuken_5v5',
    mouseAdsHeld: false,
    mouseFireHeld: false,
    operatorId: 'tugrul',
    plateTimer: 0,
    platesCount: 2,
    recoilKickZ: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    reloadTimer: 0,
    reloading: false,
    roundPhase: 'active',
    shieldHp: 350,
    shieldMesh,
    shotIndexInSpray: 0,
    sprayResetTimer: 0,
    uavTimer: 0,
    viewmodelObj: null,
    getActiveFireMode: () => 'auto',
    getActiveWeaponId: () => 'mpt76x',
    getWeaponStats: () => computeWeaponStats('mpt76x', { muzzle: 'muz_none', optic: 'opt_none', stock: 'stk_none', magazine: 'mag_none', underbarrel: 'und_none' }),
    pushHudSnapshot: () => {},
    tryFireWeapon: () => {},
  };

  updateWeaponsAndAbility(tickCtx as WeaponsTickContext, 0.1);
  assert.equal(tickCtx.abilityState, 'cooldown');
  assert.equal(tickCtx.shieldHp, 0, 'shieldHp must reset to 0 when Tugrul ability expires');
  assert.equal(shieldMesh.visible, false);
});

test('startMatch in Otuken 5v5 resets primaryWeaponId to starter MPT-76X instead of leaking Bora-338', () => {
  const prevDoc = (globalThis as any).document;
  (globalThis as any).document = { body: { dataset: {} } };
  try {
    const ctx = makeBuyPhaseContext('active') as any;
    ctx.mode = 'otuken_5v5';
    ctx.primaryWeaponId = 'bora338';
    ctx.scene = new THREE.Scene();
    ctx.camera = new THREE.PerspectiveCamera();
    ctx.currentSunDir = new THREE.Vector3();
    ctx.rendererReady = false;
    ctx.sky = {
      visible: true,
      turbidity: { value: 0 },
      rayleigh: { value: 0 },
      mieCoefficient: { value: 0 },
      mieDirectionalG: { value: 0 },
      sunPosition: { value: new THREE.Vector3() },
      showSunDisc: { value: true },
      cloudCoverage: { value: 0 },
      cloudDensity: { value: 0 },
    };
    ctx.hemiLight = new THREE.HemisphereLight();
    ctx.keyLight = new THREE.DirectionalLight();
    ctx.rimLight = new THREE.DirectionalLight();
    ctx.bounceLight = new THREE.DirectionalLight();
    ctx.renderer = { toneMappingExposure: 1 };
    const sharedMat = new THREE.MeshBasicMaterial();
    ctx.mats = new Proxy({}, { get: () => sharedMat });
    ctx.arena = null;
    ctx.enemies = [];
    ctx.activeSmokes = [];
    ctx.shellPool = [];
    ctx.projectiles = [];
    ctx.tracerPool = [];
    ctx.debrisPieces = [];
    ctx.hazardBarrels = [];
    ctx.usedStreaks = new Set();
    ctx.heldKeys = new Set();
    ctx.justPressed = new Set();
    ctx.graphicsSettings = { quality: 'balanced', volumetrics: false, dprCap: 1 };
    ctx.callbacks = { onBuyMenuToggle: () => {}, onPhaseChange: () => {}, onHudUpdate: () => {}, onMatchEnd: () => {} };
    ctx.audio = new Proxy({}, { get: () => () => {} });
    ctx.ammoByWeapon = {};
    ctx.getWeaponStats = (wId: any) =>
      computeWeaponStats(wId, {
        muzzle: 'muz_none',
        optic: 'opt_none',
        stock: 'stk_none',
        magazine: 'mag_none',
        underbarrel: 'und_none',
      });
    ctx.disposeObject3D = () => {};
    ctx.spawnHazardBarrels = () => {};
    ctx.rebuildViewmodel = () => {};
    ctx.updateCameraRig = () => {};
    ctx.startLoop = () => {};
    ctx.pushHudSnapshot = () => {};
    ctx.renderFrame = () => {};

    startMatch(ctx as MatchContext);
    assert.equal(ctx.primaryWeaponId, 'mpt76x', 'Otuken 5v5 must start Round 1 with starter MPT-76X');
    assert.equal(ctx.economy.credits, 3400, 'Otuken 5v5 must start Round 1 with 3400 CR');
    assert.equal(ctx.roundPhase, 'buy');
  } finally {
    (globalThis as any).document = prevDoc;
  }
});

test('Otuken 5v5 buy/end phases block player & enemy damage, barrel fuses, and turret firing', () => {
  const combatCtx = makeEnemyDamageContext() as any;
  combatCtx.mode = 'otuken_5v5';
  combatCtx.roundPhase = 'end';
  combatCtx.phase = 'playing';
  combatCtx.hp = 100;
  combatCtx.economy.credits = 2000;
  const enemy = combatCtx.enemies[0];
  const initialEnemyHp = enemy.hp;

  applyDamageToEnemy(combatCtx as CombatContext, enemy, 200, true, 'mpt76x');
  assert.equal(enemy.hp, initialEnemyHp, 'frozen enemy must not take damage or pay +300 CR during roundPhase end');
  assert.equal(combatCtx.economy.credits, 2000);

  applyDamageToPlayer(combatCtx as CombatContext, 200, true, 0, 0);
  assert.equal(combatCtx.hp, 100, 'round winner must not die from late damage during roundPhase end');

  // Barrel fuse must freeze during Otuken end phase
  const barrelCtx: any = {
    mode: 'otuken_5v5',
    roundPhase: 'end',
    matchElapsed: 10,
    hazardBarrels: [
      {
        state: { id: 'b0', x: 0, y: 0.5, z: 0, hp: 20, maxHp: 60, leaking: true, detonated: false, fuseTimer: 0.05 },
        uHeat: { value: 0 },
        sparkTimer: 0,
      },
    ],
  };
  updateHazardBarrels(barrelCtx as HazardBarrelContext, 0.2);
  assert.equal(barrelCtx.hazardBarrels[0].state.detonated, false, 'leaking barrel must not detonate during end phase');
  assert.equal(barrelCtx.hazardBarrels[0].state.fuseTimer, 0.05);

  // Turret must not fire at frozen enemies during Otuken end phase
  let turretFired = 0;
  const turretCtx: any = {
    mode: 'otuken_5v5',
    roundPhase: 'end',
    activeTurret: {
      root: new THREE.Group(),
      headPivot: new THREE.Group(),
      x: 0,
      y: 0,
      z: 0,
      hp: 200,
      life: 10,
      fireCooldown: 0,
    },
    enemies: [{ alive: true, x: 0, y: 0, z: -5 }],
    hasLineOfSight: () => true,
    applyDamageToEnemy: () => { turretFired++; },
  };
  updateTurret(turretCtx as TurretContext, 0.2);
  assert.equal(turretFired, 0, 'turret must not shoot frozen enemies during Otuken end phase');
});

test('Tugrul shield shattering and Bilge turret destruction immediately start ability cooldown', () => {
  // 1. Tugrul shield breaks at 0 HP -> immediately enters cooldown
  const shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  shieldMesh.visible = true;
  const combatCtx = makeEnemyDamageContext() as any;
  combatCtx.phase = 'playing';
  combatCtx.mode = 'raid_6v6';
  combatCtx.roundPhase = 'active';
  combatCtx.operatorId = 'tugrul';
  combatCtx.abilityState = 'active';
  combatCtx.abilityTimer = 6.5;
  combatCtx.shieldHp = 50;
  combatCtx.shieldMesh = shieldMesh;
  combatCtx.px = 0;
  combatCtx.pz = 0;
  combatCtx.yaw = 0; // facing -Z

  applyDamageToPlayer(combatCtx as CombatContext, 50, false, 0, -10);
  assert.equal(combatCtx.shieldHp, 0);
  assert.equal(shieldMesh.visible, false);
  assert.equal(combatCtx.abilityState, 'cooldown', 'broken Tugrul shield must enter cooldown immediately');
  assert.ok(combatCtx.abilityTimer > 10, 'Tugrul cooldown timer must start immediately');

  // 2. Bilge turret destroyed at 0 HP -> immediately enters cooldown
  let hudPushed = 0;
  const turretCtx: any = {
    operatorId: 'bilge',
    abilityState: 'active',
    abilityTimer: 14,
    scene: new THREE.Scene(),
    audio: makeAudioStub(),
    activeTurret: {
      root: new THREE.Group(),
      headPivot: new THREE.Group(),
      x: 0,
      y: 0,
      z: -3,
      hp: 40,
      life: 14,
      fireCooldown: 0,
    },
    spawnParticles: () => {},
    disposeObject3D: () => {},
    pushHudSnapshot: () => { hudPushed++; },
  };
  applyDamageToTurret(turretCtx as TurretContext, 50);
  assert.equal(turretCtx.activeTurret, null);
  assert.equal(turretCtx.abilityState, 'cooldown', 'destroyed Bilge turret must enter cooldown immediately');
  assert.ok(turretCtx.abilityTimer > 10);
  assert.equal(hudPushed, 1);
});

test('Flashbang detonates along the actual 3D camera raycast vector rather than flat yaw', () => {
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.62, 0);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(Math.PI / 4, 0, 0); // Looking 45 deg upward along -Z
  cam.updateMatrixWorld(true);

  let spawnedY = 0;
  const abCtx: any = {
    arena: { shootableMeshes: [], arenaBound: 40 },
    audio: makeAudioStub(),
    camera: cam,
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    enemies: [],
    flashBlind: 0,
    flashesCount: 1,
    activeSmokes: [],
    px: 0,
    py: 0,
    pz: 0,
    yaw: 0,
    raycaster: new THREE.Raycaster(),
    suppression: 0,
    notifyEnemiesOfSound: () => {},
    pushHudSnapshot: () => {},
    spawnParticles: (_x: number, y: number) => { spawnedY = y; },
  };

  throwFlashbang(abCtx as AbilitiesContext);
  assert.ok(spawnedY > 5, 'upward-pitched flashbang must detonate high along the 3D raycast vector, not flat at ground height');
});

test('Wallbang shot through an explosive fuel barrel damages both the barrel and the enemy behind it', () => {
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.5, 0);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(0, 0, 0); // Looking along -Z
  cam.updateMatrixWorld(true);

  const barrelMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.0, 0.8));
  barrelMesh.position.set(0, 1.5, -5);
  barrelMesh.userData = { wallbang: 'metal', hazardBarrelId: 'barrel_01' };
  barrelMesh.updateMatrixWorld(true);

  const enemyBody = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.5, 0.8));
  enemyBody.position.set(0, 1.5, -10);
  enemyBody.userData = { entityId: 'enemy_behind_barrel', hitPart: 'body' };
  enemyBody.updateMatrixWorld(true);

  const enemyHead = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4));
  enemyHead.position.set(0, 3.0, -10);
  enemyHead.userData = { entityId: 'enemy_behind_barrel', hitPart: 'head' };
  enemyHead.updateMatrixWorld(true);

  const barrelHits: Array<{ id: string; dmg: number }> = [];
  const enemyHits: Array<{ id: string; dmg: number }> = [];

  const wpnCtx: any = {
    mode: 'raid_6v6',
    roundPhase: 'active',
    activeSlot: 1,
    primaryWeaponId: 'mpt76x',
    fireCooldown: 0,
    reloading: false,
    ziplineActive: false,
    plateTimer: 0,
    inspectTimer: 0,
    burstRemaining: 0,
    operatorId: 'tugrul',
    abilityState: 'ready',
    abilityTimer: 0,
    ammoByWeapon: { mpt76x: { mag: 30, reserve: 90 } },
    cachedWeaponStats: new Map(),
    loadouts: { mpt76x: { muzzle: 'none', optic: 'iron', barrel: 'standard', underbarrel: 'none', magazine: 'standard' } },
    fireModeByWeapon: { mpt76x: 'semi' },
    shotsFired: 0,
    recoilKickZ: 0,
    muzzleFlashTimer: 0,
    muzzlePointLight: { intensity: 0 },
    barrelHeat: 0,
    boltBlowback: 0,
    viewmodelObj: null,
    vx: 0,
    vz: 0,
    px: 0,
    py: 0,
    pz: 0,
    yaw: 0,
    shotIndexInSpray: 0,
    sprayResetTimer: 0,
    recoilPitch: 0,
    recoilYaw: 0,
    mouseAdsHeld: true,
    isCrouching: true,
    slideTimer: 0,
    grounded: true,
    laserOn: true,
    breathHold: { holding: true, stamina: 1 },
    cameraTrauma: 0,
    bodycam: { shotKick: 0, shotRoll: 0, stridePhase: 0, smoothRoll: 0, smoothPitch: 0, smoothYaw: 0, swayX: 0, swayY: 0 },
    dynamicChromaticKick: 0,
    camera: cam,
    raycaster: new THREE.Raycaster(),
    arena: { shootableMeshes: [barrelMesh] },
    enemies: [{ id: 'enemy_behind_barrel', alive: true, headMesh: enemyHead, bodyMesh: enemyBody }],
    audio: { ...makeAudioStub(), playGunshot: () => {}, playEmptyClick: () => {} },
    ejectBrassShell: () => {},
    spawnParticles: () => {},
    notifyEnemiesOfSound: () => {},
    spawnTracer: () => {},
    spawnProjectile: () => {},
    damageHazardBarrel: (id: string, dmg: number) => { barrelHits.push({ id, dmg }); },
    damageDestructibleProp: () => {},
    applyDamageToEnemy: (enemy: { id: string }, dmg: number) => { enemyHits.push({ id: enemy.id, dmg }); },
    pushHudSnapshot: () => {},
  };

  tryFireWeapon(wpnCtx as WeaponsContext, true);
  assert.equal(barrelHits.length, 1, 'wallbang shot through a fuel barrel must also damage the barrel');
  assert.equal(barrelHits[0].id, 'barrel_01');
  assert.ok(barrelHits[0].dmg > 0);
  assert.equal(enemyHits.length, 1, 'wallbang shot through a metal fuel barrel must still hit the enemy behind it');
  assert.equal(enemyHits[0].id, 'enemy_behind_barrel');
  assert.ok(enemyHits[0].dmg > 0);
});

test('Zipline activation cancels active channels and ignores [E] re-triggers while already riding', () => {
  const ziplineInter = {
    type: 'zipline_a' as const,
    x: 0,
    y: 0,
    z: 0,
    radius: 3.5,
    targetX: 20,
    targetY: 8,
    targetZ: -15,
    used: false,
  };
  const audio = makeAudioStub();
  const modeCtx: any = {
    arena: { vaultLights: [], godRayGroup: { visible: true }, interactables: [ziplineInter] },
    mode: 'steppe_br',
    roundPhase: 'active',
    phaseTimer: 120,
    matchElapsed: 10,
    economy: { roundNumber: 1, hasDefuseKit: false, armorTier: 2 },
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(['KeyE']),
    buyMenuOpen: false,
    hp: 100,
    px: 0,
    py: 1,
    pz: 0,
    reloading: true,
    plateTimer: 1.4,
    inspectTimer: 0.9,
    slideTimer: 0.4,
    burstRemaining: 2,
    ziplineActive: false,
    ziplineT: 0,
    ziplineFrom: new THREE.Vector3(),
    ziplineTo: new THREE.Vector3(),
    empArenaRadius: 60,
    empSpecRadius: 60,
    empPhase: 0,
    empDmgAcc: 0,
    powerOut: false,
    powerTimer: 0,
    damOpened: false,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    bombTimer: 40,
    bombBeepAcc: 0,
    bombX: 0,
    bombZ: 0,
    plantProgress: 0,
    extractProgress: 0,
    score: 0,
    armor: 50,
    maxArmor: 50,
    platesCount: 2,
    smokesCount: 1,
    enemies: [],
    audio,
    graphicsSettings: { quality: 'ultra', renderScale: 1, volumetrics: true },
    getNearInteractable: () => ziplineInter,
    pushHudSnapshot: () => {},
    applyDamageToPlayer: () => {},
    finishOtukenRound: () => {},
    resetAmmoPools: () => {},
    setBuyMenuOpen: () => {},
    showBanner: () => {},
    startRoundOrSession: () => {},
    triggerMatchEnd: () => {},
  };

  updateModeRulesAndInteractables(modeCtx as ModeRulesContext, 0.016);
  assert.equal(modeCtx.ziplineActive, true, 'pressing E near zipline should mount it');
  assert.equal(modeCtx.ziplineT, 0);
  assert.equal(modeCtx.reloading, false, 'mounting zipline must cancel active reload');
  assert.equal(modeCtx.plateTimer, 0, 'mounting zipline must cancel armor plating');
  assert.equal(modeCtx.inspectTimer, 0, 'mounting zipline must cancel weapon inspect');
  assert.equal(modeCtx.slideTimer, 0, 'mounting zipline must cancel active slide');
  assert.equal(modeCtx.burstRemaining, 0, 'mounting zipline must cancel queued burst');

  // Simulate mid-flight progress and press E again near the anchor
  modeCtx.ziplineT = 0.55;
  modeCtx.px = 10;
  modeCtx.py = 5;
  modeCtx.pz = -7;
  modeCtx.justPressed = new Set<string>(['KeyE']);
  const abilityCallsBefore = audio.calls.filter((c) => c.name === 'playAbility').length;

  updateModeRulesAndInteractables(modeCtx as ModeRulesContext, 0.016);
  assert.equal(modeCtx.ziplineT, 0.55, 'pressing E while already riding zipline must not reset progress');
  assert.equal(modeCtx.ziplineFrom.x, 0, 'pressing E mid-zipline must not overwrite ziplineFrom');
  assert.equal(
    audio.calls.filter((c) => c.name === 'playAbility').length,
    abilityCallsBefore,
    're-triggering E while already on zipline must not replay mount audio'
  );
});

test('Looting a supply crate hides its beacon strip and startRoundOrSession restores visibility', () => {
  const beaconStrip = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.25));
  beaconStrip.visible = true;
  const lootInter = {
    type: 'loot' as const,
    x: 4,
    y: 0,
    z: 4,
    radius: 3.0,
    used: false,
    mesh: beaconStrip,
  };

  const modeCtx: any = {
    arena: { vaultLights: [], godRayGroup: { visible: true }, interactables: [lootInter] },
    mode: 'steppe_br',
    roundPhase: 'active',
    phaseTimer: 120,
    matchElapsed: 10,
    economy: { roundNumber: 1, hasDefuseKit: false, armorTier: 2 },
    heldKeys: new Set<string>(),
    justPressed: new Set<string>(['KeyE']),
    buyMenuOpen: false,
    hp: 100,
    px: 4,
    py: 0,
    pz: 4,
    ziplineActive: false,
    ziplineT: 0,
    ziplineFrom: new THREE.Vector3(),
    ziplineTo: new THREE.Vector3(),
    empArenaRadius: 60,
    empSpecRadius: 60,
    empPhase: 0,
    empDmgAcc: 0,
    powerOut: false,
    powerTimer: 0,
    damOpened: false,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    bombTimer: 40,
    bombBeepAcc: 0,
    bombX: 0,
    bombZ: 0,
    plantProgress: 0,
    extractProgress: 0,
    score: 0,
    armor: 25,
    maxArmor: 50,
    platesCount: 1,
    smokesCount: 0,
    enemies: [],
    audio: makeAudioStub(),
    graphicsSettings: { quality: 'ultra', renderScale: 1, volumetrics: true },
    getNearInteractable: () => lootInter,
    pushHudSnapshot: () => {},
    applyDamageToPlayer: () => {},
    finishOtukenRound: () => {},
    resetAmmoPools: () => {},
    setBuyMenuOpen: () => {},
    showBanner: () => {},
    startRoundOrSession: () => {},
    triggerMatchEnd: () => {},
  };

  updateModeRulesAndInteractables(modeCtx as ModeRulesContext, 0.016);
  assert.equal(lootInter.used, true);
  assert.equal(beaconStrip.visible, false, 'collecting a loot crate must hide its glowing beacon strip');

  // Verify startRoundOrSession resets both used flag and beacon mesh visibility
  const matchCtx = makeRoundContext() as any;
  matchCtx.mode = 'steppe_br';
  matchCtx.hp = 100;
  matchCtx.arena = {
    playerSpawn: { x: 0, y: 0, z: 20, yaw: 0 },
    enemySpawns: [{ x: 0, y: 0, z: -20 }],
    vaultLights: [],
    interactables: [lootInter],
    destructibles: [],
    godRayGroup: { visible: true },
    shootableMeshes: [],
    colliders: [],
  };
  matchCtx.mats = {
    obsidianMetal: {},
    bronzeEmissive: {},
    sharedMaterials: new Set(),
    sharedTextures: new Set(),
  };
  matchCtx.scene = { add: () => {}, remove: () => {} };
  matchCtx.enemies = [];
  matchCtx.activeSmokes = [];
  matchCtx.hazardBarrels = [];
  matchCtx.projectiles = [];
  matchCtx.tracerPool = [];
  matchCtx.debrisPieces = [];
  matchCtx.shellPool = [];
  matchCtx.graphicsSettings = { quality: 'ultra', renderScale: 1, volumetrics: true };
  matchCtx.ammoByWeapon = {};
  matchCtx.getWeaponStats = () => ({ magSize: 30 });
  matchCtx.disposeObject3D = () => {};
  matchCtx.spawnHazardBarrels = () => {};
  matchCtx.rebuildViewmodel = () => {};
  matchCtx.audio = { ...makeAudioStub(), setSuppressionMuffle: () => {} };

  startRoundOrSession(matchCtx as MatchContext, true);
  assert.equal(lootInter.used, false);
  assert.equal(beaconStrip.visible, true, 'startRoundOrSession must restore loot beacon strip visibility');
});

test('Explosive damage and barrel blasts bypass Heavy Vanguard frontal ballistic shield', () => {
  const heavyEnemy: any = {
    id: 'heavy_qa_1',
    callsign: 'DEMIR-4',
    archetype: 'heavy',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0, // facing +Z directly toward player
    hp: 145,
    maxHp: 145,
    alive: true,
    koTimer: 0,
    hitFlashTimer: 0,
    stunTimer: 0,
    heavyShieldHp: 110,
    heavyShieldBroken: false,
    heavyShieldMesh: { visible: true },
    telegraphLaser: { visible: false },
    state: 'patrol',
    hasCover: false,
    alertLevel: 0,
    investigateX: 0,
    investigateZ: 0,
    coverX: 0,
    coverZ: 0,
    peekX: 0,
    peekZ: 0,
  };

  const ctx: any = {
    arena: null,
    enemies: [heavyEnemy],
    projectiles: [],
    audio: makeAudioStub(),
    bodycam: { kickPitch: 0, kickRoll: 0, kickYaw: 0, swayX: 0, swayY: 0 },
    mode: 'raid_6v6',
    operatorId: 'kursad',
    abilityState: 'ready',
    abilityTimer: 0,
    roundPhase: 'active',
    phase: 'playing',
    pendingOutcome: false,
    px: 0,
    py: 0,
    pz: 10, // directly in front of the Heavy's shield
    yaw: 0,
    hp: 100,
    maxHp: 100,
    armor: 50,
    maxArmor: 50,
    shieldHp: 0,
    shieldMesh: null,
    activeTurret: null,
    scene: { remove: () => {} },
    disposeObject3D: () => {},
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    damageFlash: 0,
    damageDirAlpha: 0,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    hitstopTimer: 0,
    hitmarkerType: 'none',
    hitmarkerTimer: 0,
    bombPlanted: false,
    kursadReloadBuffTimer: 0,
    score: 0,
    playerScore: 0,
    enemyScore: 0,
    eliminations: 0,
    roundElims: 0,
    headshots: 0,
    shotsHit: 0,
    damageDealt: 0,
    economy: { credits: 3000, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 0 },
    killFeed: [],
    killFeedSeq: 1,
    multiKillStreak: 0,
    multiKillTier: 'none',
    multiKillTimer: 0,
    timeSinceLastKill: 10,
    spawnParticles: () => {},
    collidesPoint: () => false,
    getActiveWeaponId: () => 'ak38',
    pushHudSnapshot: () => {},
    triggerMatchEnd: () => {},
    finishOtukenRound: () => {},
  };

  // Frontal explosive hit must bypass the shield completely and deal full damage to HP
  applyDamageToEnemy(ctx as CombatContext, heavyEnemy, 65, false, 'ak38', false, { isExplosive: true });
  assert.equal(heavyEnemy.hp, 80, 'explosive hit must deal full HP damage through frontal Heavy shield');
  assert.equal(heavyEnemy.heavyShieldHp, 110, 'explosive bypass must not be absorbed as frontal bullet ricochet');

  // Verify detonateHazardBarrel forwards { isExplosive: true } to applyDamageToEnemy
  const receivedOpts: Array<any> = [];
  const barrel: any = {
    state: { id: 'b1', x: 1, y: 0, z: 0, hp: 0, maxHp: 45, detonated: false },
    group: { visible: true },
    hitMesh: { visible: true },
    collider: { disabled: false },
    uHeat: { value: 0 },
    sparkTimer: 0,
  };
  const barrelCtx: any = {
    arena: null,
    scene: { remove: () => {} },
    mats: {},
    audio: { ...makeAudioStub(), playBarrelExplosion: () => {} },
    isSoftwareGl: true,
    mode: 'raid_6v6',
    hazardBarrels: [barrel],
    enemies: [heavyEnemy],
    blastPointLight: { position: { set: () => {} }, intensity: 0 },
    px: 0,
    py: 0,
    pz: 20,
    matchElapsed: 5,
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    hitmarkerType: 'none',
    hitmarkerTimer: 0,
    spawnParticles: () => {},
    notifyEnemiesOfSound: () => {},
    applyDamageToEnemy: (_e: any, _d: number, _hs: boolean, _w: any, _c?: boolean, opts?: any) => {
      receivedOpts.push(opts);
    },
    applyDamageToPlayer: () => {},
    getActiveWeaponId: () => 'ak38',
  };
  detonateHazardBarrel(barrelCtx as HazardBarrelContext, barrel);
  assert.equal(receivedOpts.length, 1);
  assert.equal(receivedOpts[0]?.isExplosive, true, 'hazard barrel blast must mark damage as isExplosive');
});

test('Kama Finisher grants 55% damage reduction and cleanly resets finisher state on death or respawn', () => {
  const ctx: any = {
    arena: {
      colliders: [],
      arenaBound: 40,
    },
    enemies: [],
    projectiles: [],
    audio: makeAudioStub(),
    bodycam: { kickPitch: 0, kickRoll: 0, kickYaw: 0, swayX: 0, swayY: 0 },
    mode: 'raid_6v6',
    operatorId: 'kursad',
    abilityState: 'ready',
    abilityTimer: 0,
    roundPhase: 'active',
    phase: 'playing',
    pendingOutcome: false,
    px: 0,
    py: 0,
    pz: 0,
    yaw: 0,
    hp: 100,
    maxHp: 100,
    armor: 0,
    maxArmor: 50,
    shieldHp: 0,
    shieldMesh: null,
    activeTurret: null,
    scene: { remove: () => {} },
    disposeObject3D: () => {},
    finisherActive: true,
    finisherTimer: 0.35,
    finisherProgress: 0.3,
    finisherTargetId: 'enemy_1',
    cameraTrauma: 0,
    suppression: 0,
    dynamicChromaticKick: 0,
    damageFlash: 0,
    damageDirAlpha: 0,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    hitstopTimer: 0,
    hitmarkerType: 'none',
    hitmarkerTimer: 0,
    bombPlanted: false,
    kursadReloadBuffTimer: 0,
    score: 0,
    playerScore: 0,
    enemyScore: 0,
    eliminations: 0,
    roundElims: 0,
    headshots: 0,
    shotsHit: 0,
    damageDealt: 0,
    economy: { credits: 3000, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 0 },
    killFeed: [],
    killFeedSeq: 1,
    multiKillStreak: 0,
    multiKillTier: 'none',
    multiKillTimer: 0,
    timeSinceLastKill: 10,
    spawnParticles: () => {},
    collidesPoint: () => false,
    getActiveWeaponId: () => 'kama',
    pushHudSnapshot: () => {},
    triggerMatchEnd: () => {},
    finishOtukenRound: () => {},
  };

  // Incoming 40 damage during active Kama Finisher should be reduced by 55% -> 18 damage (HP: 82)
  applyDamageToPlayer(ctx as CombatContext, 40, false, 0, -5);
  assert.equal(ctx.hp, 82, 'active Kama Finisher must reduce incoming damage by 55%');
  assert.equal(ctx.finisherActive, true);

  // Lethal blow mid-finisher must cleanly abort finisher state and trigger safe respawn in Raid 6v6
  applyDamageToPlayer(ctx as CombatContext, 300, false, 0, -5);
  assert.equal(ctx.finisherActive, false, 'player death/respawn must clear finisherActive so player is not warped back');
  assert.equal(ctx.finisherTimer, 0);
  assert.equal(ctx.finisherProgress, 0);
  assert.equal(ctx.finisherTargetId, null);
  assert.equal(ctx.hp, 100, 'Raid 6v6 respawn must restore full HP');
});

test('Otuken 5v5 blocks phantom post-detonation defusal and hides buy/end site prompts', () => {
  const ctx = makeBuyPhaseContext('end');
  ctx.bombPlanted = true;
  ctx.bombPlantedByPlayer = false;
  ctx.bombX = 4;
  ctx.bombZ = 4;
  ctx.px = 4;
  ctx.pz = 4;
  ctx.score = 100;
  ctx.heldKeys.add('KeyE');
  let finishCalls = 0;
  ctx.finishOtukenRound = () => finishCalls++;

  assert.equal(
    getInteractPromptKey(ctx as unknown as MatchContext),
    null,
    'defuse prompt must not appear after round has ended'
  );
  updateModeRulesAndInteractables(ctx as unknown as ModeRulesContext, 8.0);
  assert.equal(ctx.plantProgress, 0, 'roundPhase=end must not advance defusal progress');
  assert.equal(ctx.score, 100, 'post-detonation hold must not award phantom defuse score');
  assert.equal(finishCalls, 0);

  // During buy phase on a bomb site, plant prompt must stay hidden
  const buyCtx = makeBuyPhaseContext('buy');
  assert.equal(
    getInteractPromptKey(buyCtx as unknown as MatchContext),
    null,
    'buy phase must not show plant prompt on bomb sites'
  );
});

test('Mid-match primary weapon and loadout swaps clear stale reload and preserve per-weapon spray state', () => {
  const ctx = makeRoundContext();
  ctx.mode = 'raid_6v6';
  ctx.phase = 'playing';
  ctx.primaryWeaponId = 'mpt76x';
  ctx.activeSlot = 1;
  ctx.reloading = true;
  ctx.burstRemaining = 2;
  ctx.inspectTimer = 1.2;
  ctx.barrelHeat = 0.72;
  ctx.shotIndexInSpray = 6;
  ctx.weaponSprayState = {};
  ctx.cachedWeaponStats = new Map();
  ctx.loadouts = {
    mpt76x: { muzzle: 'muz_none', optic: 'opt_none', stock: 'stk_none', magazine: 'mag_extended', underbarrel: 'und_none' },
    ak38: { muzzle: 'muz_none', optic: 'opt_none', stock: 'stk_none', magazine: 'mag_none', underbarrel: 'und_none' },
  };
  ctx.ammoByWeapon = {
    mpt76x: { mag: 32, reserve: 60 },
    ak38: { mag: 30, reserve: 120 },
  };
  ctx.getWeaponStats = (wId: string) => ({
    magSize: ctx.loadouts[wId].magazine === 'mag_extended' ? 40 : 30,
  });
  ctx.getActiveWeaponId = () => ctx.primaryWeaponId;
  ctx.rebuildViewmodel = () => {};

  // Swap primary weapon mid-reload -> cancels reload/burst/inspect and stashes previous heat/spray
  setPrimaryWeapon(ctx as unknown as MatchContext, 'ak38');
  assert.equal(ctx.reloading, false, 'swapping to a different primary weapon must cancel active reload');
  assert.equal(ctx.burstRemaining, 0);
  assert.equal(ctx.inspectTimer, 0);
  assert.equal(ctx.barrelHeat, 0, 'fresh primary weapon must not inherit old barrel heat');
  assert.equal(ctx.shotIndexInSpray, 0);
  assert.equal(ctx.weaponSprayState.mpt76x.barrelHeat, 0.72);

  // Swap back to mpt76x -> restores stashed heat/spray
  setPrimaryWeapon(ctx as unknown as MatchContext, 'mpt76x');
  assert.equal(ctx.barrelHeat, 0.72);
  assert.equal(ctx.shotIndexInSpray, 6);

  // Shrinking magazine capacity via loadout while reloading onto a now-full mag cancels reload
  ctx.reloading = true;
  setLoadout(ctx as unknown as MatchContext, 'mpt76x', {
    ...ctx.loadouts.mpt76x,
    magazine: 'mag_none', // shrinks magSize from 40 -> 30, clamping mag 32 -> 30 (full)
  });
  assert.equal(ctx.ammoByWeapon.mpt76x.mag, 30);
  assert.equal(ctx.reloading, false, 'reload must cancel when new magazine capacity is already full');
});

test('Enemy grenades pause during 5v5 buy/end phases and respect wall LOS + 3D height for barrel chain reactions', () => {
  let barrelHits = 0;
  let playerHits = 0;
  const makeGrenade = () => ({
    active: true,
    x: 0,
    y: 0.5,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    fuse: 0.05,
    beepAcc: 0,
    bounces: 0,
    mesh: { position: { set: () => {} }, rotation: { x: 0, z: 0 } },
    beaconMat: { color: { setHex: () => {} } },
  });

  // 1. Frozen during Otuken 5v5 round-end phase
  const frozenCtx: any = {
    arena: null,
    scene: { remove: () => {} },
    audio: { ...makeAudioStub(), playBarrelExplosion: () => {} },
    mode: 'otuken_5v5',
    roundPhase: 'end',
    enemyGrenades: [makeGrenade()],
    enemies: [],
    hazardBarrels: [{ state: { id: 'b1', x: 1, y: 0.5, z: 0, detonated: false } }],
    px: 1,
    py: 0,
    pz: 0,
    cameraTrauma: 0,
    dynamicChromaticKick: 0,
    blastPointLight: { position: { set: () => {} }, intensity: 0 },
    collidesPoint: () => false,
    hasLineOfSight: () => true,
    applyDamageToPlayer: () => playerHits++,
    damageHazardBarrel: () => barrelHits++,
    spawnParticles: () => {},
    disposeObject3D: () => {},
  };
  updateEnemyGrenades(frozenCtx as EnemyGrenadeContext, 0.2);
  assert.equal(frozenCtx.enemyGrenades.length, 1, 'grenades must freeze during 5v5 end phase');
  assert.equal(playerHits, 0);
  assert.equal(barrelHits, 0);

  // 2. Active detonation must not chain-react barrels behind a solid wall
  frozenCtx.roundPhase = 'active';
  frozenCtx.hasLineOfSight = () => false;
  updateEnemyGrenades(frozenCtx as EnemyGrenadeContext, 0.2);
  assert.equal(frozenCtx.enemyGrenades.length, 0, 'grenade must detonate during active phase');
  assert.equal(barrelHits, 0, 'grenade blast must not detonate barrels through solid walls');

  // 3. damageHazardBarrel must ignore damage during 5v5 end phase
  const barrel: any = {
    state: { id: 'b2', x: 0, y: 0.5, z: 0, hp: 60, maxHp: 60, leaking: false, detonated: false, fuseTimer: 0 },
    group: { visible: true },
    hitMesh: {},
    collider: { disabled: false },
    uHeat: { value: 0 },
    sparkTimer: 0,
  };
  const hbCtx: any = {
    mode: 'otuken_5v5',
    roundPhase: 'end',
    hazardBarrels: [barrel],
    spawnParticles: () => {},
    audio: makeAudioStub(),
  };
  damageHazardBarrel(hbCtx as HazardBarrelContext, 'b2', 100, new THREE.Vector3());
  assert.equal(barrel.state.hp, 60, 'barrels must not take damage during 5v5 end phase');
  assert.equal(barrel.state.detonated, false);
});

test('HUD finisherTarget respects wall LOS and hides during 5v5 round-end phase', () => {
  let lastHud: any = null;
  const ctx: any = {
    abilityState: 'ready',
    abilityTimer: 0,
    activePing: { active: false, x: 0, y: 0, z: 0, kind: 'move' },
    activeSlot: 1,
    activeTurret: null,
    ammoByWeapon: { mpt76x: { mag: 30, reserve: 90 } },
    arena: null,
    armor: 50,
    audio: makeAudioStub(),
    bannerKey: null,
    barrelHeat: 0,
    bombPlanted: false,
    bombPlantedByPlayer: false,
    bombTimer: 40,
    breathHold: { stamina: 1, holding: false, exhausted: false },
    callbacks: { onHudUpdate: (h: any) => (lastHud = h) },
    camera: { position: { x: 0, y: 1.6, z: 0 }, rotation: { x: 0, y: 0 }, fov: 75, aspect: 1.77 },
    cameraMode: 'fpp',
    damOpened: false,
    damageDirAlpha: 0,
    damageFlash: 0,
    debrisPieces: [],
    economy: { credits: 3400, consecutiveLosses: 0, playerRounds: 0, enemyRounds: 0, roundNumber: 1, hasDefuseKit: false, armorTier: 2 },
    eliminations: 0,
    empArenaRadius: 50,
    empPhase: 1,
    empSpecRadius: 1200,
    enemies: [
      {
        id: 'e1',
        callsign: 'KARA-1',
        archetype: 'breacher',
        x: 0,
        y: 0,
        z: -2.0,
        yaw: 0,
        hp: 20,
        maxHp: 100,
        alive: true,
        stunTimer: 1.5,
        state: 'patrol',
      },
    ],
    enemyScore: 0,
    extractProgress: 0,
    flashBlind: 0,
    flashesCount: 1,
    flashlightOn: false,
    headshots: 0,
    heldKeys: new Set(),
    hitmarkerType: 'none',
    hp: 100,
    isCrouching: false,
    isSoftwareGl: true,
    killFeed: [],
    laserOn: false,
    lastDamageAttackerX: 0,
    lastDamageAttackerZ: 0,
    matchElapsed: 10,
    mats: {},
    maxArmor: 50,
    maxHp: 100,
    mode: 'otuken_5v5',
    mouseAdsHeld: false,
    multiKillTier: 'none',
    multiKillTimer: 0,
    operatorId: 'borte',
    peekTilt: 0,
    phaseTimer: 60,
    plankGeo: {},
    plantProgress: 0,
    plateDuration: 1.4,
    plateTimer: 0,
    platesCount: 2,
    playerScore: 0,
    pointerLocked: true,
    powerOut: false,
    powerTimer: 0,
    px: 0,
    py: 0,
    pz: 0,
    reloadDuration: 2,
    reloadTimer: 0,
    reloading: false,
    roundPhase: 'active',
    scene: {},
    score: 0,
    shieldHp: 0,
    shotIndexInSpray: 0,
    slideCooldown: 0,
    slideTimer: 0,
    smokesCount: 2,
    suppression: 0,
    uavTimer: 0,
    usedStreaks: new Set(),
    vx: 0,
    vz: 0,
    yaw: 0,
    finisherActive: false,
    getActiveFireMode: () => 'auto',
    getActiveWeaponId: () => 'mpt76x',
    getCurrentCallout: () => 'MAP_SILK_CITADEL_NAME',
    getInteractPromptKey: () => null,
    getWeaponStats: () => ({ magSize: 30 }),
    hasLineOfSight: () => false,
    spawnParticles: () => {},
  };

  pushHudSnapshot(ctx as HudSnapshotContext);
  assert.equal(lastHud.finisherTarget, null, 'finisher HUD prompt must not appear through solid walls');

  ctx.hasLineOfSight = () => true;
  pushHudSnapshot(ctx as HudSnapshotContext);
  assert.equal(lastHud.finisherTarget?.callsign, 'KARA-1', 'clear LOS active phase must show finisher prompt');

  ctx.roundPhase = 'end';
  pushHudSnapshot(ctx as HudSnapshotContext);
  assert.equal(lastHud.finisherTarget, null, 'finisher HUD prompt must hide during 5v5 round-end phase');
});

test('Releasing Space while paused does not cut upward jump velocity', () => {
  const ctx: any = {
    phase: 'paused',
    buyMenuOpen: false,
    ziplineActive: false,
    heldKeys: new Set(['Space']),
    vy: 5.5,
  };
  handleKeyUp(ctx as InputContext, { code: 'Space' } as KeyboardEvent);
  assert.equal(ctx.vy, 5.5, 'paused Space release must not modify vy');

  ctx.phase = 'playing';
  handleKeyUp(ctx as InputContext, { code: 'Space' } as KeyboardEvent);
  assert.ok(ctx.vy < 3.0, 'active Space release must apply variable jump-height cut');
});





