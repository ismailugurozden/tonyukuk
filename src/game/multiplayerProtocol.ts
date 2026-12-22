import type { GameModeId, OperatorId, WeaponId } from './types';
import { sanitizeWeaponSkinId, type WeaponSkinId } from './weaponSkins';

export type LobbyTeam = 'fedai' | 'hostile';
export type LobbyStatus = 'waiting' | 'in_match';
export type ClientPlatform = 'web' | 'android' | 'ios';

export interface RemotePlayerState {
  id: string;
  callsign: string;
  platform?: ClientPlatform;
  team: LobbyTeam;
  operatorId: OperatorId;
  weaponId: WeaponId;
  skinId: WeaponSkinId;
  rankedPoints: number;
  ready: boolean;
  alive: boolean;
  hp: number;
  armor: number;
  kills: number;
  headshots?: number;
  deaths: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  moveBlend: number;
  aimBlend: number;
  crouchBlend: number;
  fireSeq: number;
}

export interface LobbyChatEntry {
  id: string;
  senderId: string;
  callsign: string;
  team: LobbyTeam;
  text: string;
  timestampMs: number;
}

export interface PublicLobbySummary {
  lobbyId: string;
  mode: GameModeId;
  region?: string;
  avgRankedPoints?: number;
  playerCount: number;
  maxPlayers: number;
  status: LobbyStatus;
  hostCallsign: string;
}

export interface LobbyStatePayload {
  lobbyId: string;
  mode: GameModeId;
  status: LobbyStatus;
  hostId: string;
  maxPlayers: number;
  fedaiScore: number;
  hostileScore: number;
  players: RemotePlayerState[];
  chat: LobbyChatEntry[];
}

export interface ClientPoseDelta {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  moveBlend: number;
  aimBlend: number;
  crouchBlend: number;
  weaponId: WeaponId;
  skinId: WeaponSkinId;
}

export interface QuickMatchRequest {
  mode: GameModeId;
  region?: string;
  callsign: string;
  platform?: ClientPlatform;
  operatorId: OperatorId;
  weaponId: WeaponId;
  skinId: WeaponSkinId;
  rankedPoints: number;
}

export interface MatchSettledPayload {
  matchId: string;
  lobbyId: string;
  mode: GameModeId;
  victory: boolean;
  kills: number;
  headshots: number;
  deaths: number;
  xpAward: number;
  rpDelta: number;
  receiptToken: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

export type ClientToServerMessage =
  | { type: 'session:resume'; payload: { resumeToken: string } }
  | { type: 'lobby:quickmatch'; payload: QuickMatchRequest }
  | { type: 'lobby:join'; payload: QuickMatchRequest & { lobbyId: string } }
  | { type: 'lobby:leave' }
  | { type: 'lobby:ready'; payload: { ready: boolean } }
  | { type: 'lobby:start' }
  | { type: 'lobby:chat'; payload: { text: string } }
  | { type: 'player:pose'; payload: ClientPoseDelta }
  | { type: 'player:fire'; payload: { weaponId: WeaponId } }
  | {
      type: 'player:hit';
      payload: {
        targetId: string;
        weaponId: WeaponId;
        isHeadshot?: boolean;
        aimDir?: { x: number; y: number; z: number };
        clientRttMs?: number;
      };
    }
  | { type: 'ping'; payload: { clientTimeMs: number } };

export type ServerToClientMessage =
  | { type: 'session:welcome'; payload: { clientId: string; serverTimeMs: number; resumeToken?: string; binaryV2?: boolean } }
  | { type: 'session:resumed'; payload: { clientId: string; lobbyId: string; serverTimeMs: number } }
  | { type: 'lobby:state'; payload: LobbyStatePayload }
  | { type: 'lobby:left' }
  | { type: 'match:snapshot'; payload: { lobbyId: string; players: RemotePlayerState[]; fedaiScore: number; hostileScore: number; serverTimeMs?: number; seq?: number } }
  | { type: 'match:settled'; payload: MatchSettledPayload }
  | { type: 'combat:fire'; payload: { shooterId: string; weaponId: WeaponId; fireSeq: number } }
  | { type: 'combat:hit'; payload: { attackerId: string; targetId: string; damage: number; remainingHp: number; remainingArmor: number; isHeadshot: boolean; wallbanged?: boolean } }
  | { type: 'combat:elim'; payload: { attackerId: string; attackerCallsign: string; targetId: string; targetCallsign: string; weaponId: WeaponId; isHeadshot: boolean; fedaiScore: number; hostileScore: number } }
  | { type: 'combat:respawn'; payload: { playerId: string; x: number; y: number; z: number; hp: number; armor: number } }
  | { type: 'lobby:chat'; payload: LobbyChatEntry }
  | { type: 'pong'; payload: { clientTimeMs: number; serverTimeMs: number } }
  | { type: 'error'; payload: { code: string; message: string } };

const VALID_MODES = new Set<GameModeId>([
  'otuken_5v5',
  'raid_6v6',
  'steppe_br',
  'caravan_extraction',
]);

const VALID_OPERATORS = new Set<OperatorId>([
  'borte',
  'tugrul',
  'almila',
  'kursad',
  'tomris',
  'bilge',
]);

const VALID_WEAPONS = new Set<WeaponId>([
  'mpt76x',
  'ak38',
  'kirgiz9',
  'bora338',
  'turan12',
  'sarsilmaz9x',
  'kama',
]);

export const AUTHORITATIVE_WEAPON_DAMAGE: Record<WeaponId, { base: number; hsMult: number; minIntervalMs: number }> = {
  mpt76x: { base: 34, hsMult: 2.1, minIntervalMs: 75 },
  ak38: { base: 39, hsMult: 2.1, minIntervalMs: 85 },
  kirgiz9: { base: 24, hsMult: 1.9, minIntervalMs: 55 },
  bora338: { base: 92, hsMult: 2.2, minIntervalMs: 650 },
  turan12: { base: 72, hsMult: 1.5, minIntervalMs: 360 },
  sarsilmaz9x: { base: 28, hsMult: 2.0, minIntervalMs: 110 },
  kama: { base: 65, hsMult: 1.3, minIntervalMs: 320 },
};

/** Validation regex synchronized verbatim with firebase-blueprint.json and firestore.rules */
export const CALLSIGN_PATTERN = /^[a-zA-Z0-9ğüşöçıİĞÜŞÖÇ _\-]+$/;

export function sanitizeCallsign(raw: unknown, fallback = 'FEDAI'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9ğüşöçıİĞÜŞÖÇ _\-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 24)
    .trim();
  if (cleaned.length < 2 || !CALLSIGN_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
}

export function sanitizeModeId(raw: unknown): GameModeId {
  return typeof raw === 'string' && VALID_MODES.has(raw as GameModeId)
    ? (raw as GameModeId)
    : 'raid_6v6';
}

export function sanitizeOperatorId(raw: unknown): OperatorId {
  return typeof raw === 'string' && VALID_OPERATORS.has(raw as OperatorId)
    ? (raw as OperatorId)
    : 'borte';
}

export function sanitizeWeaponId(raw: unknown): WeaponId {
  return typeof raw === 'string' && VALID_WEAPONS.has(raw as WeaponId)
    ? (raw as WeaponId)
    : 'mpt76x';
}

export function clampFinite(raw: unknown, min: number, max: number, fallback = 0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
}

export function sanitizeClientPlatform(raw: unknown): ClientPlatform {
  return raw === 'android' || raw === 'ios' ? raw : 'web';
}

export function sanitizeQuickMatchRequest(raw: unknown): QuickMatchRequest {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    mode: sanitizeModeId(obj.mode),
    callsign: sanitizeCallsign(obj.callsign, 'FEDAI-01'),
    platform: sanitizeClientPlatform(obj.platform),
    operatorId: sanitizeOperatorId(obj.operatorId),
    weaponId: sanitizeWeaponId(obj.weaponId),
    skinId: sanitizeWeaponSkinId(obj.skinId, 'otuken_steel'),
    rankedPoints: Math.round(clampFinite(obj.rankedPoints, 0, 9999, 1000)),
  };
}
