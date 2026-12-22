import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';

import {
  computeAllyFormationSlot,
  getAlliedSquadCount,
  getBotDifficultyProfile,
  sanitizeBotDifficulty,
} from './botDifficulty';
import { sanitizeCombatSettings } from './playerSettings';
import { updateEnemies } from './enemyDirector';
import { damageAlly, updateAllies } from './allyDirector';

function makeMockEnemy(id: string, x: number, z: number) {
  return {
    id,
    callsign: id.toUpperCase(),
    archetype: 'breacher' as const,
    root: new THREE.Group(),
    headMesh: new THREE.Mesh(),
    bodyMesh: new THREE.Mesh(),
    visorMat: { color: { setHex() {} }, emissive: { setHex() {} }, emissiveIntensity: 1 },
    leftLeg: { rotation: { x: 0 } },
    rightLeg: { rotation: { x: 0 } },
    weaponPivot: new THREE.Group(),
    telegraphLaser: { visible: false },
    x,
    y: 0,
    z,
    yaw: 0,
    hp: 100,
    maxHp: 100,
    alive: true,
    koTimer: 0,
    hitFlashTimer: 0,
    stunTimer: 0,
    state: 'patrol' as string,
    stateTimer: 0,
    plantProgress: 0,
    isObjectiveCarrier: false,
    burstRemaining: 0,
    fireCooldown: 0,
    patrolTargetX: x,
    patrolTargetZ: z,
    walkPhase: 0,
    respawnTimer: 0,
    alertLevel: 1,
    coverX: x,
    coverZ: z,
    peekX: x,
    peekZ: z,
    hasCover: false,
    coverTimer: 0,
    postureY: 1,
    investigateX: 0,
    investigateZ: 0,
  };
}

function makeMockAlly(id: string, x: number, z: number) {
  return {
    id,
    callsign: 'ALPARSLAN-1',
    archetype: 'breacher' as const,
    slotIndex: 0,
    root: new THREE.Group(),
    visorMat: { color: { setHex() {} }, emissive: { setHex() {} }, emissiveIntensity: 2.8 },
    leftLeg: { rotation: { x: 0 } },
    rightLeg: { rotation: { x: 0 } },
    telegraphLaser: { visible: false },
    x,
    y: 0,
    z,
    yaw: 0,
    hp: 120,
    maxHp: 120,
    alive: true,
    koTimer: 0,
    hitFlashTimer: 0,
    flinchTimer: 0,
    respawnTimer: 0,
    fireCooldown: 0,
    walkPhase: 0,
    state: 'follow' as const,
  };
}

describe('Bot Difficulty & Allied Squad Pure Logic', () => {
  it('scales difficulty profiles monotonically across recruit, veteran, and elite', () => {
    const recruit = getBotDifficultyProfile('recruit');
    const veteran = getBotDifficultyProfile('veteran');
    const elite = getBotDifficultyProfile('elite');

    assert.ok(recruit.accuracyMult < veteran.accuracyMult && veteran.accuracyMult < elite.accuracyMult);
    assert.ok(recruit.damageMult < veteran.damageMult && veteran.damageMult < elite.damageMult);
    assert.ok(recruit.telegraphMult > veteran.telegraphMult && veteran.telegraphMult > elite.telegraphMult);
    assert.ok(
      recruit.grenadeCooldownMult > veteran.grenadeCooldownMult &&
        veteran.grenadeCooldownMult > elite.grenadeCooldownMult
    );
    assert.equal(recruit.maxAttackers, 2);
    assert.equal(veteran.maxAttackers, 3);
    assert.equal(elite.maxAttackers, 4);
    assert.equal(sanitizeBotDifficulty('bogus'), 'veteran');
  });

  it('deploys 2 allied bots in team modes when enabled and 0 in solo modes or when disabled', () => {
    assert.equal(getAlliedSquadCount('otuken_5v5', true), 2);
    assert.equal(getAlliedSquadCount('raid_6v6', true), 2);
    assert.equal(getAlliedSquadCount('steppe_br', true), 0);
    assert.equal(getAlliedSquadCount('caravan_extraction', true), 0);
    assert.equal(getAlliedSquadCount('otuken_5v5', false), 0);

    const s0 = computeAllyFormationSlot(0, 0, 0, 0);
    const s1 = computeAllyFormationSlot(0, 0, 0, 1);
    assert.ok(s0.x < 0 && s1.x > 0);
    assert.ok(s0.z > 0 && s1.z > 0);

    const settings = sanitizeCombatSettings({ botDifficulty: 'elite', alliesEnabled: false });
    assert.equal(settings.botDifficulty, 'elite');
    assert.equal(settings.alliesEnabled, false);
  });
});

describe('Bot Difficulty & Allied Squad Runtime Behavior', () => {
  it('enforces recruit (2) vs elite (4) simultaneous attacker token cap in enemyDirector', () => {
    const runWithDifficulty = (botDifficulty: 'recruit' | 'elite') => {
      const enemies = [
        makeMockEnemy('e1', -4, -12),
        makeMockEnemy('e2', -1, -12),
        makeMockEnemy('e3', 2, -12),
        makeMockEnemy('e4', 5, -12),
      ];
      const ctx: any = {
        arena: { arenaBound: 40, colliders: [], shootableMeshes: [], interactables: [], enemySpawns: [] },
        enemies,
        activeSmokes: [],
        audio: { playRadioSquawk() {}, playSpatialGunshot() {}, playBulletWhiz() {} },
        raycaster: { set() {}, far: 50, intersectObjects: () => [] },
        mode: 'raid_6v6',
        operatorId: 'borte',
        abilityState: 'ready',
        px: 0,
        py: 0,
        pz: 0,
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
        activeTurret: null,
        roundPhase: 'active',
        isPlayerAttackingRound: true,
        botDifficulty,
        collidesPoint: () => false,
        hasLineOfSight: () => true,
        spawnTracer() {},
        applyDamageToPlayer() {},
        applyDamageToTurret() {},
        completeEnemyPlant() {},
      };
      updateEnemies(ctx, 0.016);
      return enemies.filter((e) => e.state === 'telegraph').length;
    };

    assert.equal(runWithDifficulty('recruit'), 2);
    assert.equal(runWithDifficulty('elite'), 4);
  });

  it('allies freeze during Otuken buy phase, engage visible enemies in active play, and attribute kills to ally callsign', () => {
    const ally = makeMockAlly('a1', -2, 2);
    const enemy = makeMockEnemy('kara-1', -2, -10);
    enemy.hp = 10; // low HP so a hit finishes the enemy

    let tracers = 0;
    let roundEnded = false;
    const ctx: any = {
      arena: {
        arenaBound: 40,
        colliders: [],
        ramps: [],
        playerSpawn: { x: 0, y: 0, z: 20, yaw: 0 },
      },
      scene: new THREE.Scene(),
      mats: {},
      audio: { playSpatialGunshot() {} },
      allies: [ally],
      enemies: [enemy],
      activeSmokes: [],
      mode: 'otuken_5v5',
      roundPhase: 'buy',
      botDifficulty: 'recruit',
      px: 0,
      py: 0,
      pz: 4,
      yaw: 0,
      bombPlanted: false,
      bombPlantedByPlayer: false,
      bombX: 0,
      bombZ: 0,
      playerScore: 0,
      killFeed: [],
      killFeedSeq: 1,
      collidesPoint: () => false,
      hasLineOfSight: () => true,
      spawnTracer: () => {
        tracers++;
      },
      spawnParticles() {},
      disposeObject3D() {},
      finishOtukenRound: () => {
        roundEnded = true;
      },
      triggerMatchEnd() {},
      pushHudSnapshot() {},
    };

    // During buy phase ally must not fire
    updateAllies(ctx, 0.05);
    assert.equal(tracers, 0);
    assert.equal(enemy.alive, true);

    // Switch to active phase and force deterministic hit roll
    ctx.roundPhase = 'active';
    const origRandom = Math.random;
    Math.random = () => 0.01;
    try {
      updateAllies(ctx, 0.05);
    } finally {
      Math.random = origRandom;
    }

    assert.equal(tracers, 1);
    assert.equal(enemy.alive, false);
    assert.equal(roundEnded, true);
    assert.equal(ctx.killFeed.length, 1);
    assert.equal(ctx.killFeed[0].killer, 'ALPARSLAN-1');
    assert.equal(ctx.killFeed[0].isPlayerKiller, false);

    // Verify enemy fire can down an ally cleanly
    damageAlly(ctx, ally as any, 200, 'BOZ-2');
    assert.equal(ally.alive, false);
    assert.equal(ally.hp, 0);
    assert.equal(ctx.killFeed[0].victim, 'ALPARSLAN-1');
  });
});
