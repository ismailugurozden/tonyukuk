import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_WEAPON_IDS,
  WEAPON_SKIN_IDS,
  WEAPON_SKINS,
  createDefaultWeaponSkins,
  sanitizeWeaponSkinId,
  sanitizeWeaponSkins,
} from './weaponSkins';
import {
  computeCombatantRigPose,
  computeMechanicalReloadRig,
  computeMeleeSlashPose,
} from './rigAnimations';
import { LOCALIZATION_TABLE } from '../localization/locales';

describe('Neo-Göktürk weapon skins & persistence sanitization', () => {
  it('defines 4 distinct Neo-Göktürk finishes with complete TR and EN localization', () => {
    assert.equal(WEAPON_SKIN_IDS.length, 4);
    for (const skinId of WEAPON_SKIN_IDS) {
      const spec = WEAPON_SKINS[skinId];
      assert.ok(spec, `Missing spec for ${skinId}`);
      assert.equal(spec.id, skinId);
      assert.ok(
        LOCALIZATION_TABLE['tr-TR'][spec.nameKey]?.length > 0,
        `Missing TR nameKey for ${skinId}`
      );
      assert.ok(
        LOCALIZATION_TABLE['en-US'][spec.nameKey]?.length > 0,
        `Missing EN nameKey for ${skinId}`
      );
      assert.ok(
        LOCALIZATION_TABLE['tr-TR'][spec.subtitleKey]?.length > 0,
        `Missing TR subtitleKey for ${skinId}`
      );
      assert.ok(
        LOCALIZATION_TABLE['en-US'][spec.subtitleKey]?.length > 0,
        `Missing EN subtitleKey for ${skinId}`
      );
    }
  });

  it('creates default skins covering every weapon and sanitizes corrupted storage payloads', () => {
    const defaults = createDefaultWeaponSkins();
    for (const wId of ALL_WEAPON_IDS) {
      assert.ok(
        (WEAPON_SKIN_IDS as readonly string[]).includes(defaults[wId]),
        `Invalid default skin for ${wId}`
      );
    }

    assert.equal(sanitizeWeaponSkinId('kultigin_gold'), 'kultigin_gold');
    assert.equal(sanitizeWeaponSkinId('invalid_skin', 'turquoise_tamga'), 'turquoise_tamga');
    assert.equal(sanitizeWeaponSkinId(42), 'otuken_steel');

    const sanitized = sanitizeWeaponSkins({
      mpt76x: 'kultigin_gold',
      kama: 'bogus_value',
      extraUnknown: 'turquoise_tamga',
    });
    assert.equal(sanitized.mpt76x, 'kultigin_gold');
    assert.equal(sanitized.kama, defaults.kama);
    assert.equal(sanitized.bora338, defaults.bora338);
    assert.deepEqual(sanitizeWeaponSkins(null), defaults);
  });
});

describe('Mechanical 4-stage weapon reload solver', () => {
  it('returns neutral zeroed pose at endpoints t=0 and t=1', () => {
    for (const edge of [0, 1, -0.2, 1.4]) {
      const pose = computeMechanicalReloadRig(edge, false);
      assert.equal(pose.magOffsetY, 0);
      assert.equal(pose.leftHandOffsetY, 0);
      assert.equal(pose.chargingPull, 0);
      assert.equal(pose.magVisible, true);
    }
  });

  it('executes reach -> mag drop -> hidden swap -> re-seat -> charging handle rack', () => {
    const stage1 = computeMechanicalReloadRig(0.12, false);
    assert.equal(stage1.magOffsetY, 0);
    assert.equal(stage1.magVisible, true);
    assert.ok(stage1.leftHandOffsetY < -0.04, 'Support hand should reach down to magazine');
    assert.equal(stage1.chargingPull, 0);

    const stage2 = computeMechanicalReloadRig(0.36, false);
    assert.equal(stage2.magVisible, true);
    assert.ok(stage2.magOffsetY < -0.15, 'Magazine should drop out of magwell in Stage 2');

    const swap = computeMechanicalReloadRig(0.5, false);
    assert.equal(swap.magVisible, false, 'Spent magazine should hide briefly during swap');

    const stage3 = computeMechanicalReloadRig(0.68, false);
    assert.equal(stage3.magVisible, true);
    assert.ok(
      stage3.magOffsetY > stage2.magOffsetY,
      'Fresh magazine should rise back into magwell in Stage 3'
    );

    const stage4 = computeMechanicalReloadRig(0.89, false);
    assert.equal(stage4.magOffsetY, 0);
    assert.ok(stage4.chargingPull > 0.5, 'Charging handle should pull back in Stage 4');

    const pistolDrop = computeMechanicalReloadRig(0.45, true);
    const rifleDrop = computeMechanicalReloadRig(0.45, false);
    assert.ok(
      Math.abs(pistolDrop.magOffsetY) < Math.abs(rifleDrop.magOffsetY),
      'Pistol magazine drop depth should be shorter than rifle drop depth'
    );
  });
});

describe('Ceremonial Kama melee slash solver', () => {
  it('returns neutral pose at endpoints and executes windup -> diagonal slash arc', () => {
    const start = computeMeleeSlashPose(0);
    const end = computeMeleeSlashPose(1);
    assert.equal(start.posX, 0);
    assert.equal(end.rotZ, 0);

    const windup = computeMeleeSlashPose(0.15);
    assert.ok(windup.posX > 0, 'Windup should draw dagger to the right');
    assert.ok(windup.rotX > 0.1, 'Windup should cock blade back');

    const cut = computeMeleeSlashPose(0.42);
    assert.ok(Math.abs(cut.rotX) > 0.25, 'Slash cut should pitch aggressively');
    assert.ok(Math.abs(cut.rotZ) > 0.25, 'Slash cut should roll diagonally across screen');
    assert.ok(cut.posZ < -0.05, 'Slash cut should lunge forward');
  });
});

describe('Articulated 3D combatant rig solver', () => {
  const baseInput = {
    walkPhase: 0,
    moveBlend: 0,
    aimBlend: 0,
    crouchBlend: 0,
    timeSec: 0.7,
    fireRecoil: 0,
    flinchAmount: 0,
    flinchPitch: 0.35,
    flinchRoll: -0.22,
  };

  it('produces opposing hip swing and non-peg knee flexion while moving', () => {
    const stride = computeCombatantRigPose({
      ...baseInput,
      walkPhase: Math.PI * 0.4,
      moveBlend: 1,
    });
    assert.ok(stride.leftHipX * stride.rightHipX < 0, 'Left and right hips must counter-swing');
    assert.ok(
      stride.leftKneeX > 0.05 || stride.rightKneeX > 0.05,
      'At least one knee must flex during stride'
    );
  });

  it('lowers upper body and flexes both knees when crouched', () => {
    const standing = computeCombatantRigPose({ ...baseInput, crouchBlend: 0 });
    const crouched = computeCombatantRigPose({ ...baseInput, crouchBlend: 1 });
    assert.ok(crouched.upperBodyY < standing.upperBodyY - 0.1);
    assert.ok(crouched.leftKneeX > standing.leftKneeX + 0.5);
    assert.ok(crouched.rightKneeX > standing.rightKneeX + 0.5);
  });

  it('raises weapon into shouldered aim, applies firing recoil kick, and reacts to flinch', () => {
    const lowReady = computeCombatantRigPose({ ...baseInput, aimBlend: 0 });
    const aiming = computeCombatantRigPose({ ...baseInput, aimBlend: 1 });
    assert.ok(aiming.weaponOffsetY > lowReady.weaponOffsetY + 0.05);
    assert.ok(Math.abs(aiming.weaponPitch) < Math.abs(lowReady.weaponPitch));

    const recoiling = computeCombatantRigPose({ ...baseInput, aimBlend: 1, fireRecoil: 1 });
    assert.ok(recoiling.weaponOffsetZ < aiming.weaponOffsetZ - 0.03);

    const flinching = computeCombatantRigPose({ ...baseInput, flinchAmount: 1 });
    assert.ok(flinching.upperBodyPitch > lowReady.upperBodyPitch + 0.2);
    assert.ok(Math.abs(flinching.upperBodyRoll) > 0.15);
  });
});
