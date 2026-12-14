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

import {
  applyDamageToEnemy,
  applyDamageToPlayer,
  respawnPlayerSafe,
  type CombatContext,
} from './combatDamage';
import {
  finishOtukenRound,
  purchaseItem,
  setOperator,
  triggerMatchEnd,
  type MatchContext,
} from './matchLifecycle';
import {
  updatePlayerMovement,
  type MovementContext,
} from './movementController';
import { updateModeRulesAndInteractables, type ModeRulesContext } from './modeRules';
import { applyDamageToTurret, updateTurret, type TurretContext } from './turretRuntime';
import { resolveRoundEconomy } from './rules';
import type { RoundPhase, WeaponLoadout } from './types';
import { computeWeaponStats } from './weapons';
import { switchSlot, type WeaponsContext } from './weaponsRuntime';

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
