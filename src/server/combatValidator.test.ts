import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AUTHORITATIVE_WEAPON_BALLISTICS,
  forwardFromYawPitch,
  validateAuthoritativeShot,
} from './combatValidator';
import { PublicLobbyManager } from './lobbyManager';

function yawPitchToPoint(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  // Camera forward is (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, horiz);
  return { yaw, pitch };
}

describe('Server-authoritative combat validator (ray, range, hitbox, LOS)', () => {
  it('computes headshot vs torso strictly from 3D ray intersection on server', () => {
    const attacker = { x: -10, y: 0, z: 18, crouchBlend: 0 };
    const target = { x: -10, y: 0, z: 6, crouchBlend: 0 }; // 12m away, clear line on Caspian Rig

    const headAim = yawPitchToPoint(
      { x: attacker.x, y: attacker.y + 1.62, z: attacker.z },
      { x: target.x, y: target.y + 1.56, z: target.z }
    );
    const headRes = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'mpt76x',
      attacker: { ...attacker, ...headAim },
      target,
    });
    assert.equal(headRes.hit, true);
    if (headRes.hit) {
      assert.equal(headRes.isHeadshot, true);
      assert.equal(headRes.wallbanged, false);
      assert.equal(headRes.damage, Math.round(34 * 2.1));
    }

    const bodyAim = yawPitchToPoint(
      { x: attacker.x, y: attacker.y + 1.62, z: attacker.z },
      { x: target.x, y: target.y + 0.95, z: target.z }
    );
    const bodyRes = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'mpt76x',
      attacker: { ...attacker, ...bodyAim },
      target,
    });
    assert.equal(bodyRes.hit, true);
    if (bodyRes.hit) {
      assert.equal(bodyRes.isHeadshot, false);
      assert.equal(bodyRes.damage, 34);
    }
  });

  it('rejects aimbot / look-away spoofing outside server yaw/pitch weapon cone', () => {
    const attacker = { x: -10, y: 0, z: 18, yaw: Math.PI, pitch: 0, crouchBlend: 0 }; // Facing +Z (away from target)
    const target = { x: -10, y: 0, z: 6, crouchBlend: 0 };
    const spoofedDir = { x: 0, y: 0, z: -1 }; // Client tries to shoot backwards

    const res = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'bora338',
      attacker,
      target,
      claimedAimDir: spoofedDir,
    });
    assert.equal(res.hit, false);
    if (!res.hit) {
      assert.equal(res.rejectReason, 'AIM_CONE_MISMATCH');
    }
  });

  it('rejects shots occluded by solid stone arena walls and attenuates thin wood wallbangs', () => {
    // Caspian Rig central derrick bulkhead sits at x: -3.2..3.2, y: 0..3.6, z: -3.2..3.2 (stone)
    const attacker = { x: 0, y: 0, z: 12, crouchBlend: 0 };
    const target = { x: 0, y: 0, z: -12, crouchBlend: 0 };
    const aim = yawPitchToPoint(
      { x: attacker.x, y: 1.62, z: attacker.z },
      { x: target.x, y: 1.56, z: target.z }
    );

    const blocked = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'bora338',
      attacker: { ...attacker, ...aim },
      target,
    });
    assert.equal(blocked.hit, false);
    if (!blocked.hit) {
      assert.equal(blocked.rejectReason, 'OCCLUDED_BY_WALL');
    }

    // Thin wood crate at (-7, 0, 16), h=1.25 -> crouching torso shot through crate wallbangs with 0.65x damage
    const crateShooter = { x: -7, y: 0, z: 20, crouchBlend: 1 };
    const crateTarget = { x: -7, y: 0, z: 12, crouchBlend: 1 };
    const crateAim = yawPitchToPoint(
      { x: crateShooter.x, y: 1.18, z: crateShooter.z },
      { x: crateTarget.x, y: 0.9, z: crateTarget.z }
    );
    const wallbang = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'mpt76x',
      attacker: { ...crateShooter, ...crateAim },
      target: crateTarget,
    });
    assert.equal(wallbang.hit, true);
    if (wallbang.hit) {
      assert.equal(wallbang.wallbanged, true);
      assert.equal(wallbang.damage, Math.round(34 * 0.65));
    }
  });

  it('enforces per-weapon max range and distance damage falloff', () => {
    const attacker = { x: -10, y: 0, z: 20, yaw: 0, pitch: 0, crouchBlend: 0 };
    const farTarget = { x: -10, y: 0, z: -20, crouchBlend: 0 }; // 40m away

    // Melee (max 3m) rejected
    const melee = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'kama',
      attacker,
      target: farTarget,
    });
    assert.equal(melee.hit, false);
    if (!melee.hit) assert.equal(melee.rejectReason, 'OUT_OF_RANGE');

    // Shotgun (max 34m) rejected at 40m
    const sg = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'turan12',
      attacker,
      target: farTarget,
    });
    assert.equal(sg.hit, false);
    if (!sg.hit) assert.equal(sg.rejectReason, 'OUT_OF_RANGE');

    // SMG at 60m suffers distance falloff below base damage
    const smgTarget = { x: -10, y: 0, z: -40, crouchBlend: 0 };
    const smgAim = yawPitchToPoint({ x: -10, y: 1.62, z: 20 }, { x: -10, y: 1.0, z: -40 });
    const smgHit = validateAuthoritativeShot({
      mode: 'raid_6v6',
      weaponId: 'kirgiz9',
      attacker: { ...attacker, ...smgAim },
      target: smgTarget,
      occluders: [],
    });
    assert.equal(smgHit.hit, true);
    if (smgHit.hit) {
      assert.ok(smgHit.damage < AUTHORITATIVE_WEAPON_BALLISTICS.kirgiz9.baseDamage);
    }
  });

  it('ignores client-forged headshot claims and clamps teleport cheats inside PublicLobbyManager', () => {
    const mgr = new PublicLobbyManager();
    const t0 = 10_000;
    mgr.quickMatch('a', {
      mode: 'raid_6v6',
      callsign: 'ALPHA',
      operatorId: 'borte',
      weaponId: 'mpt76x',
      skinId: 'otuken_steel',
      rankedPoints: 1200,
    }, t0);
    mgr.quickMatch('b', {
      mode: 'raid_6v6',
      callsign: 'BRAVO',
      operatorId: 'kursad',
      weaponId: 'ak38',
      skinId: 'otuken_steel',
      rankedPoints: 1200,
    }, t0);
    mgr.startMatch('a', t0);

    // Move 'a' slowly to clear lane (-10, 0, 18) and 'b' to (-10, 0, 8)
    mgr.updatePlayerPose('a', { x: -6, y: 0, z: 24 }, t0 + 1000);
    mgr.updatePlayerPose('b', { x: -6, y: 0, z: -24 }, t0 + 1000);

    // Attempt 1-tick 100m teleport -> must be speed-clamped!
    mgr.updatePlayerPose('b', { x: 95, y: 0, z: 95 }, t0 + 1050);
    const afterTeleport = mgr.getRewoundPlayerPosition('b', 0, t0 + 1050);
    assert.ok(afterTeleport);
    assert.ok(Math.hypot(afterTeleport.x - -6, afterTeleport.z - -24) < 6, 'teleport must be clamped');

    // Aim directly at b's chest (NOT head) while passing legacy true -> server MUST force isHeadshot = false
    const aimChest = yawPitchToPoint(
      { x: -6, y: 1.62, z: 24 },
      { x: afterTeleport.x, y: 0.95, z: afterTeleport.z }
    );
    mgr.updatePlayerPose('a', { x: -6, y: 0, z: 24, yaw: aimChest.yaw, pitch: aimChest.pitch }, t0 + 1100);
    const hit = mgr.processHitClaim(
      'a',
      'b',
      'mpt76x',
      { aimDir: forwardFromYawPitch(aimChest.yaw, aimChest.pitch) },
      t0 + 1200
    );
    assert.ok(hit);
    assert.equal(hit.isHeadshot, false);
  });
});
