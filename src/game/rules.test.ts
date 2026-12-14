import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCALIZATION_TABLE,
  t,
  exportLocalizationCSV,
  type LocalizationKey,
} from '../localization/locales';
import { WEAPONS, DEFAULT_LOADOUTS, computeWeaponStats } from './weapons';
import { OPERATORS, OPERATOR_LIST } from './operators';
import {
  advanceHoldProgress,
  canPlayerDefuseBomb,
  canPlayerPlantBomb,
  computeProjectileBaseDamage,
  evaluateHybridBallistics,
  computeShotRecoil,
  isPlayerAttackingRound,
  resolveActiveTimeoutWinner,
  resolveRoundEconomy,
  getDefuseDuration,
  evaluateEmpRing,
  selectSafeSpawn,
  shouldEnemiesAttack,
  getUnlockedScorestreak,
  MAX_CREDITS,
  MIN_CREDITS,
} from './rules';

test('Localization table has complete TR and EN parity with zero empty strings', () => {
  const enKeys = Object.keys(LOCALIZATION_TABLE['en-US']) as LocalizationKey[];
  const trKeys = Object.keys(LOCALIZATION_TABLE['tr-TR']) as LocalizationKey[];
  assert.equal(trKeys.length, enKeys.length);
  for (const key of enKeys) {
    assert.ok(t('tr-TR', key).length > 0, `Missing tr-TR value for ${key}`);
    assert.ok(t('en-US', key).length > 0, `Missing en-US value for ${key}`);
  }
  assert.equal(t('tr-TR', 'WPN_MPT76X_NAME'), 'MPT-76X');
  assert.ok(exportLocalizationCSV().includes('UI_HUD_RELOAD'));
});

test('Gunsmith 5-slot tradeoffs recalculate velocity, recoil, mag size, and stealth', () => {
  const baseLoadout = {
    muzzle: 'muz_none',
    optic: 'opt_none',
    stock: 'stk_none',
    magazine: 'mag_none',
    underbarrel: 'und_none',
  };
  const baseStats = computeWeaponStats('mpt76x', baseLoadout);
  const suppressedStats = computeWeaponStats('mpt76x', {
    ...baseLoadout,
    muzzle: 'muz_suppressor',
    magazine: 'mag_extended',
    underbarrel: 'und_angled',
  });

  // Carbon Suppressor reduces bullet velocity by 8% while raising stealth
  assert.equal(suppressedStats.suppressed, true);
  assert.equal(suppressedStats.muzzleVelocity, Math.round(baseStats.muzzleVelocity * 0.92));
  assert.ok(suppressedStats.stealth > baseStats.stealth + 30);
  // Extended mag adds +10 rounds
  assert.equal(suppressedStats.magSize, baseStats.magSize + 10);
  // Angled foregrip improves recoil control
  assert.ok(suppressedStats.recoilControl > baseStats.recoilControl);
});

test('Hybrid ballistics switches from hitscan (<=35m) to gravity projectile (>35m) with wallbang table', () => {
  const close = evaluateHybridBallistics({
    distanceMeters: 25,
    baseDamage: 34,
    headshot: true,
    headshotMult: 2.2,
    muzzleVelocity: 840,
  });
  assert.equal(close.mode, 'hitscan');
  assert.equal(close.bulletDropMeters, 0);
  assert.equal(close.effectiveDamage, Math.round(34 * 2.2));

  const far = evaluateHybridBallistics({
    distanceMeters: 135,
    baseDamage: 34,
    headshot: false,
    headshotMult: 2.2,
    muzzleVelocity: 840,
  });
  assert.equal(far.mode, 'projectile');
  assert.ok(far.flightTimeSec > 0.1);
  assert.ok(far.bulletDropMeters > 0.05);

  const woodWallbang = evaluateHybridBallistics({
    distanceMeters: 20,
    baseDamage: 34,
    headshot: false,
    headshotMult: 2.2,
    muzzleVelocity: 840,
    wallbangThrough: 'wood',
  });
  assert.equal(woodWallbang.effectiveDamage, Math.round(34 * 0.55));

  const stoneWallbang = evaluateHybridBallistics({
    distanceMeters: 20,
    baseDamage: 34,
    headshot: false,
    headshotMult: 2.2,
    muzzleVelocity: 840,
    wallbangThrough: 'stone',
  });
  assert.equal(stoneWallbang.effectiveDamage, 0);
});

test('Learnable recoil controller uses deterministic first 5 shots and penalizes movement', () => {
  const mpt = WEAPONS.mpt76x;
  const stillShot = computeShotRecoil({
    weapon: mpt,
    shotIndex: 0,
    recoilMult: 1,
    isAds: true,
    isCrouching: false,
    moveSpeedRatio: 0,
    isAirborne: false,
  });
  const movingShot = computeShotRecoil({
    weapon: mpt,
    shotIndex: 0,
    recoilMult: 1,
    isAds: true,
    isCrouching: false,
    moveSpeedRatio: 1,
    isAirborne: false,
  });

  assert.equal(stillShot.pitchKick, movingShot.pitchKick);
  assert.ok(movingShot.spreadRad > stillShot.spreadRad);
  assert.equal(mpt.recoilPattern.length, 5);
});

test('MR12 economy clamps credits (800-16000), escalates loss bonus, and respects defuse kit speed', () => {
  assert.equal(getDefuseDuration(false), 7.0);
  assert.equal(getDefuseDuration(true), 3.5);

  const initial = {
    credits: MIN_CREDITS,
    consecutiveLosses: 0,
    playerRounds: 0,
    enemyRounds: 0,
    roundNumber: 1,
    hasDefuseKit: false,
    armorTier: 0 as const,
  };

  // Kills pay their 300 credits immediately in combatDamage; the round payout is
  // round reward + objective bonus only, so a kill is no longer worth 600.
  const afterLoss1 = resolveRoundEconomy(initial, false, 1, false);
  assert.equal(afterLoss1.credits, 800 + 1400);
  assert.equal(afterLoss1.consecutiveLosses, 1);

  const afterLoss2 = resolveRoundEconomy(afterLoss1, false, 0, false);
  assert.equal(afterLoss2.credits, 2200 + 1900);

  const capped = resolveRoundEconomy({ ...initial, credits: 15500 }, true, 3, true);
  assert.equal(capped.credits, MAX_CREDITS);
});

test('EMP Ring shrinks across 6 phases and opens Orkhon Dam at phase 3', () => {
  const p1 = evaluateEmpRing(0);
  assert.equal(p1.phase, 1);
  assert.equal(p1.specRadius, 1600);
  assert.equal(p1.damOpened, false);

  const p3 = evaluateEmpRing(28 + 24 + 1);
  assert.equal(p3.phase, 3);
  assert.equal(p3.damOpened, true);

  const p6 = evaluateEmpRing(200);
  assert.equal(p6.phase, 6);
  assert.equal(p6.damagePerSec, 16);
});

test('Dynamic spawn-flip avoids enemies within 22m and selects line-of-sight safe spawn', () => {
  const candidates = [
    { x: 5, z: 0 },
    { x: 18, z: 0 },
    { x: -30, z: 12 },
  ];
  const hostiles = [{ x: 0, z: 0 }];
  const chosen = selectSafeSpawn(candidates, hostiles, (a, b) => a.x > 0 && b.x >= 0);
  assert.deepEqual(chosen, { x: -30, z: 12 });
});

test('All 6 operators and 4 scorestreaks are configured', () => {
  assert.equal(OPERATOR_LIST.length, 6);
  assert.ok(OPERATORS.borte && OPERATORS.tugrul && OPERATORS.almila && OPERATORS.kursad && OPERATORS.tomris && OPERATORS.bilge);
  const used = new Set<string>();
  assert.equal(getUnlockedScorestreak(400, used), null);
  assert.equal(getUnlockedScorestreak(450, used)?.id, 'uav');
  assert.equal(getUnlockedScorestreak(1150, used)?.id, 'supply');
  assert.ok(DEFAULT_LOADOUTS.mpt76x.optic);
});

test('Bomb hold-to-plant/defuse rules prevent instant own-bomb defusal and double headshot scaling', () => {
  // Hold progress advances linearly while held and resets to 0 when released
  const pHalf = advanceHoldProgress(0, 1.75, 3.5, true);
  assert.equal(pHalf, 0.5);
  const pFull = advanceHoldProgress(pHalf, 2.0, 3.5, true);
  assert.equal(pFull, 1);
  assert.equal(advanceHoldProgress(pHalf, 0.1, 3.5, false), 0);

  // Player cannot defuse their own planted Data Core, only an enemy-planted one
  assert.equal(canPlayerDefuseBomb(false, false), false);
  assert.equal(canPlayerDefuseBomb(true, true), false);
  assert.equal(canPlayerDefuseBomb(true, false), true);

  // Projectile base damage applies wallbang attenuation ONCE without pre-multiplying headshotMult
  assert.equal(computeProjectileBaseDamage(34), 34);
  assert.equal(computeProjectileBaseDamage(34, 'wood'), Math.round(34 * 0.55));
  assert.equal(computeProjectileBaseDamage(34, 'stone'), 0);
});

test('Otuken sides alternate per round and gate plant, defuse and timeout outcomes', () => {
  // Odd rounds the player attacks, even rounds the hostiles do.
  assert.equal(isPlayerAttackingRound(1), true);
  assert.equal(isPlayerAttackingRound(2), false);
  assert.equal(isPlayerAttackingRound(3), true);

  // Plant is attacker-only and only in the active phase.
  assert.equal(canPlayerPlantBomb(true, false, 'active'), true);
  assert.equal(canPlayerPlantBomb(false, false, 'active'), false, 'defender must not plant');
  assert.equal(canPlayerPlantBomb(true, true, 'active'), false, 'already planted');
  assert.equal(canPlayerPlantBomb(true, false, 'buy'), false, 'buy phase must not plant');

  // Hostiles run the objective only on their own rounds, live, with no core down.
  assert.equal(shouldEnemiesAttack(false, false, 'active'), true);
  assert.equal(shouldEnemiesAttack(true, false, 'active'), false);
  assert.equal(shouldEnemiesAttack(false, true, 'active'), false);
  assert.equal(shouldEnemiesAttack(false, false, 'buy'), false);

  // Attackers who run out of clock lose the round, so the winner flips with the side.
  assert.equal(resolveActiveTimeoutWinner(true), false, 'player attacked -> player loses');
  assert.equal(resolveActiveTimeoutWinner(false), true, 'player defended -> player wins');

  // The enemy-planted core is exactly the case that makes the defuse kit real content.
  assert.equal(canPlayerDefuseBomb(true, false), true);
});
