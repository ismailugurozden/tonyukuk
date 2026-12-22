import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';

import { evaluateMusicIntensity } from './dynamicMusic';
import {
  ENEMY_GRENADE_BLAST_RADIUS,
  ENEMY_GRENADE_MAX_DAMAGE,
  computeGrenadeBlastDamage,
  computeGrenadeLaunchVelocity,
  evaluateGrenadeDanger,
  shouldThrowFlushGrenade,
} from './enemyGrenades';
import {
  DEFAULT_COMBAT_SETTINGS,
  sanitizeCombatSettings,
} from './playerSettings';
import {
  applyMatchToCareer,
  computeRankInfo,
  createEmptyCareerProfile,
  evaluateMatchXp,
} from './careerStats';
import { DEFAULT_LOADOUTS } from './weapons';
import { applyDamageToEnemy } from './combatDamage';
import { switchSlot } from './weaponsRuntime';
import { handleMouseMove } from './engineInput';

describe('Adaptive Combat Music Director', () => {
  it('stays silent outside playing phase and stealth during buy phase', () => {
    const titleState = evaluateMusicIntensity({
      phase: 'title',
      roundPhase: 'buy',
      alertedEnemies: 3,
      suppression: 0.9,
      hp: 100,
      maxHp: 100,
      bombPlanted: false,
      bombTimer: 40,
      adrenalineTimer: 0,
      multiKillTimer: 0,
      grenadeThreat: false,
    });
    assert.equal(titleState.tier, 'silent');
    assert.equal(titleState.intensity, 0);

    const buyState = evaluateMusicIntensity({
      phase: 'playing',
      roundPhase: 'buy',
      alertedEnemies: 0,
      suppression: 0,
      hp: 100,
      maxHp: 100,
      bombPlanted: false,
      bombTimer: 40,
      adrenalineTimer: 0,
      multiKillTimer: 0,
      grenadeThreat: false,
    });
    assert.equal(buyState.tier, 'stealth');
    assert.ok(buyState.intensity > 0 && buyState.intensity < 0.34);
  });

  it('escalates from skirmish to climax on bomb plant, suppression, and adrenaline', () => {
    const skirmish = evaluateMusicIntensity({
      phase: 'playing',
      roundPhase: 'active',
      alertedEnemies: 2,
      suppression: 0.25,
      hp: 85,
      maxHp: 100,
      bombPlanted: false,
      bombTimer: 40,
      adrenalineTimer: 0,
      multiKillTimer: 0,
      grenadeThreat: false,
    });
    assert.equal(skirmish.tier, 'skirmish');

    const climax = evaluateMusicIntensity({
      phase: 'playing',
      roundPhase: 'planted',
      alertedEnemies: 3,
      suppression: 0.7,
      hp: 25,
      maxHp: 100,
      bombPlanted: true,
      bombTimer: 8,
      adrenalineTimer: 2.5,
      multiKillTimer: 2.0,
      grenadeThreat: true,
    });
    assert.equal(climax.tier, 'climax');
    assert.equal(climax.intensity, 1);
    assert.ok(climax.tempoBpm > skirmish.tempoBpm);
  });
});

describe('Tactical Enemy Frag Grenades', () => {
  it('allows breachers/heavies to flush covered players while blocking marksmen and cooldown overlap', () => {
    assert.equal(
      shouldThrowFlushGrenade({
        archetype: 'breacher',
        distanceToPlayer: 12,
        hasLineOfSight: false,
        alertLevel: 0.9,
        squadCooldown: 0,
        activeEnemyGrenades: 0,
        playerAlive: true,
      }),
      true
    );

    assert.equal(
      shouldThrowFlushGrenade({
        archetype: 'marksman',
        distanceToPlayer: 14,
        hasLineOfSight: false,
        alertLevel: 0.9,
        squadCooldown: 0,
        activeEnemyGrenades: 0,
        playerAlive: true,
      }),
      false
    );

    assert.equal(
      shouldThrowFlushGrenade({
        archetype: 'heavy',
        distanceToPlayer: 14,
        hasLineOfSight: false,
        alertLevel: 0.9,
        squadCooldown: 5,
        activeEnemyGrenades: 0,
        playerAlive: true,
      }),
      false
    );
  });

  it('computes a valid ballistic trajectory landing at the target point', () => {
    const g = 16.5;
    const launch = computeGrenadeLaunchVelocity(0, 1.4, 0, 12, 0.2, -5, g);
    const landX = launch.vx * launch.flightTime;
    const landZ = launch.vz * launch.flightTime;
    const landY = 1.4 + launch.vy * launch.flightTime - 0.5 * g * launch.flightTime * launch.flightTime;
    assert.ok(Math.abs(landX - 12) < 1e-4);
    assert.ok(Math.abs(landZ - -5) < 1e-4);
    assert.ok(Math.abs(landY - 0.2) < 1e-4);
    assert.ok(launch.vy > 0);
  });

  it('evaluates relative danger direction and monotonic blast damage falloff', () => {
    // Player facing -Z (yaw = 0); grenade to the right (+X) -> positive right angle (~+pi/2)
    const danger = evaluateGrenadeDanger(0, 0, 0, [
      { active: true, x: 4, z: 0, fuse: 1.2 },
    ]);
    assert.equal(danger.inDanger, true);
    assert.equal(danger.distanceMeters, 4);
    assert.ok(Math.abs(danger.directionRad - Math.PI / 2) < 0.01);

    const pointBlank = computeGrenadeBlastDamage(0);
    const midRange = computeGrenadeBlastDamage(ENEMY_GRENADE_BLAST_RADIUS * 0.5);
    const outside = computeGrenadeBlastDamage(ENEMY_GRENADE_BLAST_RADIUS + 0.1);
    assert.equal(pointBlank, ENEMY_GRENADE_MAX_DAMAGE);
    assert.ok(midRange > 0 && midRange < pointBlank);
    assert.equal(outside, 0);
  });
});

describe('Player Combat Settings & Career Mastery Progression', () => {
  it('sanitizes and clamps out-of-range combat settings safely', () => {
    const clean = sanitizeCombatSettings({
      sensitivity: 9.9,
      baseFov: 30,
      crosshairStyle: 'invalid' as unknown as 'cross',
      crosshairColor: 'purple' as unknown as 'amber',
      musicEnabled: false,
    });
    assert.equal(clean.sensitivity, 2.0);
    assert.equal(clean.baseFov, 65);
    assert.equal(clean.crosshairStyle, DEFAULT_COMBAT_SETTINGS.crosshairStyle);
    assert.equal(clean.crosshairColor, DEFAULT_COMBAT_SETTINGS.crosshairColor);
    assert.equal(clean.musicEnabled, false);
  });

  it('awards match XP, promotes career rank tiers, and records new best scores', () => {
    const base = createEmptyCareerProfile();
    assert.equal(computeRankInfo(base.xp).level, 1);

    const match = {
      victory: true,
      eliminations: 8,
      headshots: 3,
      shotsFired: 40,
      shotsHit: 24,
      damageDealt: 840,
      playerRounds: 4,
      enemyRounds: 2,
      score: 1250,
      elapsedSec: 185,
      mode: 'otuken_5v5' as const,
    };
    const xpPreview = evaluateMatchXp(match, 0);
    assert.equal(xpPreview.elimXp, 8 * 65);
    assert.equal(xpPreview.headshotXp, 3 * 40);
    assert.equal(xpPreview.victoryXp, 250);
    assert.equal(xpPreview.newBestScore, true);

    const { nextProfile, breakdown } = applyMatchToCareer(base, match);
    assert.equal(nextProfile.xp, breakdown.totalXp);
    assert.equal(nextProfile.matchesPlayed, 1);
    assert.equal(nextProfile.matchesWon, 1);
    assert.equal(nextProfile.bestScoreByMode.otuken_5v5, 1250);
    assert.ok(computeRankInfo(nextProfile.xp).level >= 2);
  });
});

describe('Combat Feel Runtime Mechanics (Flinch, Adrenaline, Draw & Sensitivity)', () => {
  it('applies directional hit-flinch on damage and adrenaline surge + KO knockback on kill', () => {
    const enemy = {
      id: 'e1',
      callsign: 'KARA-1',
      archetype: 'breacher',
      alive: true,
      hp: 100,
      maxHp: 100,
      x: 0,
      y: 0,
      z: -10,
      yaw: 0,
      koTimer: 0,
      hitFlashTimer: 0,
      stunTimer: 0,
      state: 'combat',
      stateTimer: 1,
      isObjectiveCarrier: false,
      targetSiteType: 'site_a',
      plantProgress: 0,
      burstRemaining: 0,
      fireCooldown: 0.5,
      patrolTargetX: 0,
      patrolTargetZ: -10,
      walkPhase: 0,
      respawnTimer: 0,
      alertLevel: 1,
      coverX: 0,
      coverZ: -10,
      peekX: 0,
      peekZ: -10,
      hasCover: false,
      coverTimer: 0,
      postureY: 1,
      investigateX: 0,
      investigateZ: -10,
      root: { rotation: { x: 0, y: 0, z: 0 } },
      headMesh: { visible: true },
      bodyMesh: { visible: true },
      visorMat: { color: { setHex() {} }, emissive: { setHex() {} } },
      leftLeg: { rotation: { x: 0 } },
      rightLeg: { rotation: { x: 0 } },
      weaponPivot: { rotation: { x: 0 } },
      telegraphLaser: { visible: false },
    };

    const ctx: any = {
      px: 0,
      py: 0,
      pz: 0,
      mode: 'raid_6v6',
      operatorId: 'borte',
      adrenalineTimer: 0,
      shotsHit: 0,
      damageDealt: 0,
      hitmarkerType: 'none',
      hitmarkerTimer: 0,
      hitstopTimer: 0,
      eliminations: 0,
      roundElims: 0,
      headshots: 0,
      score: 0,
      playerScore: 0,
      kursadReloadBuffTimer: 0,
      multiKillStreak: 0,
      timeSinceLastKill: 99,
      multiKillTier: 'none',
      multiKillTimer: 0,
      killFeed: [],
      killFeedSeq: 1,
      enemies: [enemy],
      roundPhase: 'active',
      bombPlanted: false,
      economy: {
        credits: 3400,
        consecutiveLosses: 0,
        playerRounds: 0,
        enemyRounds: 0,
        roundNumber: 1,
        hasDefuseKit: false,
        armorTier: 2,
      },
      audio: {
        playHitmarker() {},
        playAbility() {},
        playMultiKillChime() {},
      },
      spawnParticles() {},
      pushHudSnapshot() {},
      finishOtukenRound() {},
      triggerMatchEnd() {},
    };

    // Non-lethal hit triggers directional flinch
    applyDamageToEnemy(ctx, enemy as any, 40, false, 'mpt76x', true);
    assert.ok((enemy as any).flinchTimer > 0);
    assert.ok((enemy as any).flinchPitch < 0);
    assert.equal(ctx.adrenalineTimer, 0);

    // Lethal headshot triggers KO fall angle and adrenaline surge
    applyDamageToEnemy(ctx, enemy as any, 90, true, 'mpt76x', true);
    assert.equal(enemy.alive, false);
    assert.ok((enemy as any).koFallAngle !== undefined);
    assert.ok(ctx.adrenalineTimer >= 3.0);
  });

  it('sets weapon draw timer on slot switch and scales mouse look by sensitivityMultiplier', () => {
    let drewAudio = 0;
    const dummyMat = new THREE.MeshStandardMaterial();
    const dummyMats = new Proxy({}, { get: () => dummyMat });
    const wCtx: any = {
      activeSlot: 1,
      primaryWeaponId: 'mpt76x',
      loadouts: structuredClone(DEFAULT_LOADOUTS),
      mats: dummyMats,
      weaponMount: new THREE.Group(),
      viewmodelObj: null,
      reloading: false,
      burstRemaining: 0,
      boltBlowback: 0,
      inspectTimer: 0,
      drawTimer: 0,
      barrelHeat: 0,
      shotIndexInSpray: 0,
      weaponSprayState: {},
      audio: {
        playWeaponDraw() {
          drewAudio++;
        },
        playReload() {},
      },
      disposeObject3D() {},
      pushHudSnapshot() {},
    };
    switchSlot(wCtx, 2);
    assert.equal(wCtx.activeSlot, 2);
    assert.ok(wCtx.drawTimer > 0.2);
    assert.equal(drewAudio, 1);

    const fakeCanvas = {};
    const makeInputCtx = (sensitivityMultiplier: number): any => ({
      phase: 'playing',
      buyMenuOpen: false,
      pointerLocked: true,
      dragLookActive: false,
      mouseAdsHeld: false,
      yaw: 0,
      pitch: 0,
      frameLookDeltaYaw: 0,
      frameLookDeltaPitch: 0,
      sensitivityMultiplier,
      renderer: { domElement: fakeCanvas },
      getActiveWeaponId: () => 'mpt76x',
    });

    const prevDoc = (globalThis as any).document;
    (globalThis as any).document = { pointerLockElement: fakeCanvas };
    try {
      const ctxNormal = makeInputCtx(1.0);
      const ctxFast = makeInputCtx(1.5);
      const evt = { movementX: 20, movementY: 10 } as MouseEvent;
      handleMouseMove(ctxNormal, evt);
      handleMouseMove(ctxFast, evt);
      assert.ok(ctxNormal.yaw !== 0);
      assert.ok(Math.abs(ctxFast.yaw / ctxNormal.yaw - 1.5) < 1e-6);
      assert.ok(Math.abs(ctxFast.pitch / ctxNormal.pitch - 1.5) < 1e-6);
    } finally {
      if (prevDoc === undefined) delete (globalThis as any).document;
      else (globalThis as any).document = prevDoc;
    }
  });
});
