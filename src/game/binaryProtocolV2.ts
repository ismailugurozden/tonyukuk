import type { ClientPoseDelta } from './multiplayerProtocol';
import { clampFinite } from './multiplayerProtocol';
import type { WeaponId } from './types';
import type { WeaponSkinId } from './weaponSkins';

/**
 * Sentinels Binary Multiplayer Framing (v2) — AND-04 & IOS-04 Cross-Play Contract.
 *
 * Compact 24-byte fixed pose frame (vs ~185 bytes JSON = ~87% bandwidth reduction,
 * staying well under the 18 KB/s mobile cellular KPI at 20Hz).
 *
 * Byte Layout (Little-Endian):
 *  [0]     uint8   Magic (0x53 = 'S')
 *  [1]     uint8   Protocol Version (2)
 *  [2]     uint8   Opcode (0x01 = PlayerPose, 0x02 = PlayerFire)
 *  [3]     uint8   PackedWeaponAndSkin ((weaponIdx << 4) | skinIdx)
 *  [4..5]  int16   x * 100        (-327.68 .. +327.67 m, 1cm precision)
 *  [6..7]  int16   y * 100
 *  [8..9]  int16   z * 100
 *  [10..11] int16  yaw * 1000     (milliradians)
 *  [12..13] int16  pitch * 1000   (milliradians)
 *  [14]    uint8   moveBlend * 200
 *  [15]    uint8   aimBlend * 255
 *  [16]    uint8   crouchBlend * 255
 *  [17]    uint8   flags / reserved
 *  [18..21] uint32 clientSeq
 *  [22..23] uint16 checksum16 (XOR fold)
 */
export const BINARY_V2_MAGIC = 0x53;
export const BINARY_V2_VERSION = 2;
export const BINARY_V2_POSE_FRAME_BYTES = 24;

export const enum BinaryOpcodeV2 {
  PlayerPose = 0x01,
  PlayerFire = 0x02,
}

const WEAPON_INDEX_TABLE: WeaponId[] = [
  'mpt76x',
  'ak38',
  'kirgiz9',
  'bora338',
  'turan12',
  'sarsilmaz9x',
  'kama',
];

const SKIN_INDEX_TABLE: WeaponSkinId[] = [
  'otuken_steel',
  'kultigin_gold',
  'turquoise_tamga',
  'bozkurt_obsidian',
];

function weaponToIndex(id: WeaponId): number {
  const idx = WEAPON_INDEX_TABLE.indexOf(id);
  return idx >= 0 ? idx : 0;
}

function skinToIndex(id: WeaponSkinId): number {
  const idx = SKIN_INDEX_TABLE.indexOf(id);
  return idx >= 0 ? idx : 0;
}

function computeFrameChecksum16(view: DataView): number {
  let acc = 0x5a3c;
  for (let i = 0; i < 22; i += 2) {
    acc = (acc ^ view.getUint16(i, true)) & 0xffff;
    acc = ((acc << 3) | (acc >>> 13)) & 0xffff;
  }
  return acc;
}

export function encodePoseFrameV2(pose: ClientPoseDelta, clientSeq = 0): Uint8Array {
  const buf = new ArrayBuffer(BINARY_V2_POSE_FRAME_BYTES);
  const view = new DataView(buf);

  const wIdx = weaponToIndex(pose.weaponId) & 0x0f;
  const sIdx = skinToIndex(pose.skinId) & 0x0f;

  view.setUint8(0, BINARY_V2_MAGIC);
  view.setUint8(1, BINARY_V2_VERSION);
  view.setUint8(2, BinaryOpcodeV2.PlayerPose);
  view.setUint8(3, (wIdx << 4) | sIdx);

  view.setInt16(4, Math.round(clampFinite(pose.x, -160, 160, 0) * 100), true);
  view.setInt16(6, Math.round(clampFinite(pose.y, -10, 45, 0) * 100), true);
  view.setInt16(8, Math.round(clampFinite(pose.z, -160, 160, 0) * 100), true);

  // Normalize yaw into [-PI, PI] for int16 milliradian range
  let normYaw = clampFinite(pose.yaw, -Math.PI * 4, Math.PI * 4, 0) % (Math.PI * 2);
  if (normYaw > Math.PI) normYaw -= Math.PI * 2;
  if (normYaw < -Math.PI) normYaw += Math.PI * 2;

  view.setInt16(10, Math.round(normYaw * 1000), true);
  view.setInt16(12, Math.round(clampFinite(pose.pitch, -Math.PI * 0.55, Math.PI * 0.55, 0) * 1000), true);

  view.setUint8(14, Math.round(clampFinite(pose.moveBlend, 0, 1.25, 0) * 200));
  view.setUint8(15, Math.round(clampFinite(pose.aimBlend, 0, 1, 0) * 255));
  view.setUint8(16, Math.round(clampFinite(pose.crouchBlend, 0, 1, 0) * 255));
  view.setUint8(17, 0);
  view.setUint32(18, clientSeq >>> 0, true);
  view.setUint16(22, computeFrameChecksum16(view), true);

  return new Uint8Array(buf);
}

export interface DecodedPoseFrameV2 {
  opcode: BinaryOpcodeV2;
  pose: ClientPoseDelta;
  clientSeq: number;
}

export function decodePoseFrameV2(raw: Uint8Array | ArrayBuffer): DecodedPoseFrameV2 | null {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength !== BINARY_V2_POSE_FRAME_BYTES) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BINARY_V2_MAGIC) return null;
  if (view.getUint8(1) !== BINARY_V2_VERSION) return null;

  const expectedCrc = computeFrameChecksum16(view);
  if (view.getUint16(22, true) !== expectedCrc) return null;

  const opcode = view.getUint8(2) as BinaryOpcodeV2;
  if (opcode !== BinaryOpcodeV2.PlayerPose) return null;

  const packed = view.getUint8(3);
  const weaponId = WEAPON_INDEX_TABLE[(packed >>> 4) & 0x0f] ?? 'mpt76x';
  const skinId = SKIN_INDEX_TABLE[packed & 0x0f] ?? 'otuken_steel';

  return {
    opcode,
    clientSeq: view.getUint32(18, true),
    pose: {
      x: clampFinite(view.getInt16(4, true) / 100, -160, 160, 0),
      y: clampFinite(view.getInt16(6, true) / 100, -10, 45, 0),
      z: clampFinite(view.getInt16(8, true) / 100, -160, 160, 0),
      yaw: clampFinite(view.getInt16(10, true) / 1000, -Math.PI, Math.PI, 0),
      pitch: clampFinite(view.getInt16(12, true) / 1000, -Math.PI * 0.55, Math.PI * 0.55, 0),
      moveBlend: clampFinite(view.getUint8(14) / 200, 0, 1.25, 0),
      aimBlend: clampFinite(view.getUint8(15) / 255, 0, 1, 0),
      crouchBlend: clampFinite(view.getUint8(16) / 255, 0, 1, 0),
      weaponId,
      skinId,
    },
  };
}

/**
 * Adaptive Mobile Jitter Buffer (AND-04 / IOS-04).
 * Tracks RFC 3550 inter-arrival jitter on 4G/5G cellular links and computes
 * an optimal interpolation playback delay (35ms..180ms) for smooth 20Hz motion.
 */
export interface JitterBufferSnapshot {
  jitterMs: number;
  targetDelayMs: number;
  packetsReceived: number;
  outOfOrderCount: number;
}

export class AdaptiveJitterBuffer {
  private lastArrivalMs: number | null = null;
  private lastServerMs: number | null = null;
  private lastSeq = -1;
  private jitterMs = 8;
  private packetsReceived = 0;
  private outOfOrderCount = 0;

  recordPacket(seq: number, serverTimeMs: number, arrivalTimeMs: number): JitterBufferSnapshot {
    this.packetsReceived += 1;
    if (this.lastSeq >= 0 && seq < this.lastSeq) {
      this.outOfOrderCount += 1;
    } else {
      this.lastSeq = seq;
    }

    if (this.lastArrivalMs !== null && this.lastServerMs !== null) {
      const transitDiff = Math.abs(
        (arrivalTimeMs - this.lastArrivalMs) - (serverTimeMs - this.lastServerMs)
      );
      // RFC 3550 EWMA smoothing (1/16 gain)
      this.jitterMs += (transitDiff - this.jitterMs) / 16;
    }

    this.lastArrivalMs = arrivalTimeMs;
    this.lastServerMs = serverTimeMs;

    return this.getSnapshot();
  }

  getSnapshot(): JitterBufferSnapshot {
    // Base 50ms tick (20Hz) + 2.2x jitter safety margin, clamped to [35ms, 180ms]
    const targetDelayMs = Math.round(clampFinite(40 + this.jitterMs * 2.2, 35, 180, 55));
    return {
      jitterMs: Number(this.jitterMs.toFixed(2)),
      targetDelayMs,
      packetsReceived: this.packetsReceived,
      outOfOrderCount: this.outOfOrderCount,
    };
  }

  reset(): void {
    this.lastArrivalMs = null;
    this.lastServerMs = null;
    this.lastSeq = -1;
    this.jitterMs = 8;
    this.packetsReceived = 0;
    this.outOfOrderCount = 0;
  }
}
