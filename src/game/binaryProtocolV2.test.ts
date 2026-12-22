import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdaptiveJitterBuffer,
  BINARY_V2_POSE_FRAME_BYTES,
  decodePoseFrameV2,
  encodePoseFrameV2,
} from './binaryProtocolV2';
import type { ClientPoseDelta } from './multiplayerProtocol';

test('Binary v2 pose frame round-trips accurately and saves >70% bandwidth over JSON', () => {
  const pose: ClientPoseDelta = {
    x: 24.35,
    y: 1.82,
    z: -18.74,
    yaw: 1.425,
    pitch: -0.215,
    moveBlend: 0.95,
    aimBlend: 1.0,
    crouchBlend: 0.5,
    weaponId: 'bora338',
    skinId: 'kultigin_gold',
  };

  const jsonBytes = new TextEncoder().encode(
    JSON.stringify({ type: 'player:pose', payload: pose })
  ).byteLength;
  const bin = encodePoseFrameV2(pose, 42);

  assert.equal(bin.byteLength, BINARY_V2_POSE_FRAME_BYTES);
  assert.ok(bin.byteLength < jsonBytes * 0.3, `Expected >70% savings (${bin.byteLength} vs ${jsonBytes})`);

  const decoded = decodePoseFrameV2(bin);
  assert.ok(decoded !== null);
  assert.equal(decoded.clientSeq, 42);
  assert.ok(Math.abs(decoded.pose.x - pose.x) <= 0.011);
  assert.ok(Math.abs(decoded.pose.y - pose.y) <= 0.011);
  assert.ok(Math.abs(decoded.pose.z - pose.z) <= 0.011);
  assert.ok(Math.abs(decoded.pose.yaw - pose.yaw) <= 0.002);
  assert.ok(Math.abs(decoded.pose.pitch - pose.pitch) <= 0.002);
  assert.equal(decoded.pose.weaponId, 'bora338');
  assert.equal(decoded.pose.skinId, 'kultigin_gold');
});

test('Binary v2 decoder rejects tampered checksums, wrong magic, and truncated frames', () => {
  const valid = encodePoseFrameV2(
    {
      x: 1,
      y: 0,
      z: 2,
      yaw: 0.5,
      pitch: 0.1,
      moveBlend: 0.5,
      aimBlend: 0,
      crouchBlend: 0,
      weaponId: 'mpt76x',
      skinId: 'otuken_steel',
    },
    7
  );

  // Tamper payload byte without updating checksum
  const tampered = new Uint8Array(valid);
  tampered[4] ^= 0xff;
  assert.equal(decodePoseFrameV2(tampered), null);

  // Wrong magic byte
  const badMagic = new Uint8Array(valid);
  badMagic[0] = 0x00;
  assert.equal(decodePoseFrameV2(badMagic), null);

  // Truncated buffer
  assert.equal(decodePoseFrameV2(valid.slice(0, 12)), null);
});

test('AdaptiveJitterBuffer tracks 4G/5G cellular jitter spikes and keeps delay bounded [35..180ms]', () => {
  const jb = new AdaptiveJitterBuffer();

  // Steady 50ms Wi-Fi ticks
  let snap = jb.recordPacket(1, 1000, 1020);
  for (let i = 2; i <= 15; i++) {
    snap = jb.recordPacket(i, 1000 + i * 50, 1020 + i * 50);
  }
  const wifiDelay = snap.targetDelayMs;
  assert.ok(wifiDelay >= 35 && wifiDelay <= 65);

  // Simulate heavy 5G tower handoff jitter + out-of-order packet
  snap = jb.recordPacket(16, 1800, 1940);
  snap = jb.recordPacket(15, 1750, 1965);
  snap = jb.recordPacket(17, 1850, 2080);

  assert.equal(snap.outOfOrderCount, 1);
  assert.ok(snap.targetDelayMs > wifiDelay, 'jitter spike should raise interpolation delay');
  assert.ok(snap.targetDelayMs <= 180);
});
