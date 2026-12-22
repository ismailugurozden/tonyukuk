import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodePoseFrameV2, encodePoseFrameV2 } from '../game/binaryProtocolV2';
import type { ClientPlatform, QuickMatchRequest } from '../game/multiplayerProtocol';
import { PublicLobbyManager, SESSION_RESUME_GRACE_MS } from './lobbyManager';

function makeJoinReq(
  callsign: string,
  platform: ClientPlatform,
  overrides: Partial<QuickMatchRequest> = {}
): QuickMatchRequest {
  return {
    mode: 'otuken_5v5',
    callsign,
    platform,
    operatorId: 'borte',
    weaponId: 'mpt76x',
    skinId: 'otuken_steel',
    rankedPoints: 1200,
    ...overrides,
  };
}

function aimYawPitch(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number }
): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

describe('Cross-Play Netcode & Hit-Compensation Suite (IOS-04 / AND-04)', () => {
  it('balances 10 mixed Web, Android, and iOS players into 5v5 teams while preserving platforms', () => {
    const mgr = new PublicLobbyManager();
    const platforms: ClientPlatform[] = [
      'web',
      'android',
      'ios',
      'android',
      'ios',
      'web',
      'ios',
      'android',
      'web',
      'ios',
    ];

    let lastState = mgr.quickMatch('c-0', makeJoinReq('WEB-01', platforms[0]));
    for (let i = 1; i < platforms.length; i++) {
      lastState = mgr.quickMatch(`c-${i}`, makeJoinReq(`OP-${i}`, platforms[i]));
    }

    assert.equal(lastState.players.length, 10);
    const fedai = lastState.players.filter((p) => p.team === 'fedai');
    const hostile = lastState.players.filter((p) => p.team === 'hostile');
    assert.equal(fedai.length, 5);
    assert.equal(hostile.length, 5);

    const byPlatform = new Map<ClientPlatform, number>();
    for (const p of lastState.players) {
      byPlatform.set(p.platform ?? 'web', (byPlatform.get(p.platform ?? 'web') ?? 0) + 1);
    }
    assert.equal(byPlatform.get('web'), 3);
    assert.equal(byPlatform.get('android'), 3);
    assert.equal(byPlatform.get('ios'), 4);

    // 11th player automatically spills into a fresh public lobby
    const overflow = mgr.quickMatch('c-10', makeJoinReq('OVERFLOW', 'ios'));
    assert.notEqual(overflow.lobbyId, lastState.lobbyId);
    assert.equal(overflow.players.length, 1);
  });

  it('supports seamless 10s Wi-Fi <-> 5G resume handover and preserves host ownership & match stats', () => {
    const mgr = new PublicLobbyManager();
    const t0 = 100_000;

    const initial = mgr.quickMatch('ios-old', makeJoinReq('ALMILA-IOS', 'ios'), t0);
    mgr.quickMatch('and-1', makeJoinReq('KURSAD-AND', 'android'), t0 + 10);
    mgr.startMatch('ios-old', t0 + 100);

    // Aim ios-old (fedai spawn -5.2, 0, 29) directly at and-1's head (hostile spawn -2.6, 0, -29) along clear west lane
    const headAim = aimYawPitch({ x: -5.2, y: 1.62, z: 29 }, { x: -2.6, y: 1.56, z: -29 });
    mgr.updatePlayerPose('ios-old', { x: -5.2, y: 0, z: 29, yaw: headAim.yaw, pitch: headAim.pitch }, t0 + 250);

    // Score a server-verified headshot kill before network drop
    const elim = mgr.processHitClaim('ios-old', 'and-1', 'bora338', {}, t0 + 500);
    assert.ok(elim && elim.eliminated);
    assert.equal(elim.isHeadshot, true);
    assert.equal(elim.fedaiScore, 1);

    // Reject weak/short tokens
    assert.equal(mgr.holdClientForResume('ios-old', 'short', t0 + 1000), false);

    // Hold with valid 32-char cryptographic token
    const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    assert.equal(mgr.holdClientForResume('ios-old', token, t0 + 1000), true);

    // Reconnect on 5G within 4.5s (< 10s grace window)
    const resumed = mgr.resumeHeldSession(token, 'ios-new-5g', t0 + 5500);
    assert.equal(resumed.ok, true);
    if (resumed.ok) {
      assert.equal(resumed.lobbyId, initial.lobbyId);
      assert.equal(resumed.state.hostId, 'ios-new-5g');
      const restored = resumed.state.players.find((p) => p.id === 'ios-new-5g');
      assert.ok(restored);
      assert.equal(restored.kills, 1);
      assert.equal(restored.platform, 'ios');
      assert.equal(resumed.state.players.some((p) => p.id === 'ios-old'), false);
    }

    // Replaying an already-consumed token must fail
    const replay = mgr.resumeHeldSession(token, 'hijack-sock', t0 + 5600);
    assert.equal(replay.ok, false);
  });

  it('expires abandoned resume reservations after 10s grace window and migrates host', () => {
    const mgr = new PublicLobbyManager();
    const t0 = 200_000;
    mgr.quickMatch('host-and', makeJoinReq('HOST-AND', 'android'), t0);
    mgr.quickMatch('peer-web', makeJoinReq('PEER-WEB', 'web'), t0 + 10);

    const token = 'fedcba98765432100123456789abcdef';
    assert.equal(mgr.holdClientForResume('host-and', token, t0 + 100), true);

    // Still alive at +9.9s
    assert.equal(mgr.sweepExpiredReservations(t0 + 100 + SESSION_RESUME_GRACE_MS - 100).length, 0);

    // Evicted after +10.001s and host migrated to peer-web
    const evicted = mgr.sweepExpiredReservations(t0 + 100 + SESSION_RESUME_GRACE_MS + 1);
    assert.equal(evicted.length, 1);
    assert.equal(evicted[0].remainingState?.hostId, 'peer-web');
    assert.equal(evicted[0].remainingState?.players.length, 1);
  });

  it('rewinds bounded 200ms pose history from Binary v2 frames for lag-compensated cross-play hits', () => {
    const mgr = new PublicLobbyManager();
    const baseMs = 500_000;
    mgr.quickMatch('shooter-ios', makeJoinReq('IOS-SNIPER', 'ios', { weaponId: 'bora338' }), baseMs);
    mgr.quickMatch('target-and', makeJoinReq('AND-RUNNER', 'android'), baseMs);
    mgr.startMatch('shooter-ios', baseMs);

    // Feed 6 consecutive 20Hz Binary v2 pose frames starting from hostile spawn (-2.6, 0, -29)
    // moving -0.8m along X each 50ms tick (16 m/s, within server anti-teleport speed ceiling)
    for (let i = 0; i < 6; i++) {
      const encoded = encodePoseFrameV2(
        {
          x: -2.6 - i * 0.8,
          y: 0,
          z: -29,
          yaw: 0.4,
          pitch: 0,
          moveBlend: 1,
          aimBlend: 0,
          crouchBlend: 0,
          weaponId: 'ak38',
          skinId: 'turquoise_tamga',
        },
        i + 1
      );
      const decoded = decodePoseFrameV2(encoded);
      assert.ok(decoded);
      mgr.updatePlayerPose('target-and', decoded.pose, baseMs + (i + 1) * 50);
    }

    const latestMs = baseMs + 300; // i = 5 -> x = -6.6
    // Rewind 100ms -> should match t = baseMs + 200 (i = 3) -> x = -5.0
    const rewound100 = mgr.getRewoundPlayerPosition('target-and', 100, latestMs);
    assert.ok(rewound100);
    assert.ok(Math.abs(rewound100.x - -5.0) < 0.05);

    // Rewind 600ms -> clamped to MAX_LAG_COMP_REWIND_MS (200ms) -> t = baseMs + 100 (i = 1) -> x = -3.4
    const rewoundClamped = mgr.getRewoundPlayerPosition('target-and', 600, latestMs);
    assert.ok(rewoundClamped);
    assert.ok(Math.abs(rewoundClamped.x - -3.4) < 0.05);

    // Aim shooter-ios (at -5.2, 0, 29) at target-and's torso at its 100ms lag-compensated position (-5.0, 1.0, -29)
    const torsoAim = aimYawPitch({ x: -5.2, y: 1.62, z: 29 }, { x: -5.0, y: 1.0, z: -29 });
    mgr.updatePlayerPose('shooter-ios', { x: -5.2, y: 0, z: 29, yaw: torsoAim.yaw, pitch: torsoAim.pitch }, latestMs);

    // Authoritative cross-play hit claim validates lag-compensated torso ray, damage & armor absorption
    const bodyHit = mgr.processHitClaim('shooter-ios', 'target-and', 'mpt76x', { clientRttMs: 200 }, latestMs);
    assert.ok(bodyHit);
    assert.equal(bodyHit.isHeadshot, false);
    assert.equal(bodyHit.eliminated, false);
    assert.ok(bodyHit.remainingHp < 100);
    assert.ok(bodyHit.remainingArmor < 50);

    // Self-hit rejected
    assert.equal(mgr.processHitClaim('shooter-ios', 'shooter-ios', 'mpt76x', {}, latestMs), null);
  });
});
