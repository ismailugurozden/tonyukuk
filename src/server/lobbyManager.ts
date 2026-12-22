import crypto from 'node:crypto';
import type { GameModeId, WeaponId } from '../game/types';
import {
  AUTHORITATIVE_WEAPON_DAMAGE,
  clampFinite,
  sanitizeChatText,
  sanitizeQuickMatchRequest,
  sanitizeWeaponId,
  type ClientPoseDelta,
  type LobbyChatEntry,
  type LobbyStatePayload,
  type LobbyStatus,
  type LobbyTeam,
  type PublicLobbySummary,
  type QuickMatchRequest,
  type RemotePlayerState,
} from '../game/multiplayerProtocol';
import { sanitizeWeaponSkinId } from '../game/weaponSkins';
import { resolveServerRegion, type ServerRegionId } from './clusterCoordinator';
import {
  validateAuthoritativeShot,
  type Vec3,
} from './combatValidator';
import type { AuthoritativePlayerMatchStats } from './progressionSigner';

interface PoseHistorySample {
  tMs: number;
  x: number;
  y: number;
  z: number;
  crouchBlend: number;
}

interface ServerPlayerRecord extends RemotePlayerState {
  headshots: number;
  lastFireMs: number;
  lastHitClaimMs: number;
  lastChatMs: number;
  lastPoseMs: number;
  respawnAtMs: number | null;
  poseHistory: PoseHistorySample[];
}

interface HeldSessionReservation {
  resumeToken: string;
  oldClientId: string;
  lobbyId: string;
  expiresAtMs: number;
}

interface ServerLobbyRecord {
  lobbyId: string;
  matchId: string;
  mode: GameModeId;
  region: ServerRegionId;
  status: LobbyStatus;
  matchSettled: boolean;
  hostId: string;
  maxPlayers: number;
  fedaiScore: number;
  hostileScore: number;
  players: Map<string, ServerPlayerRecord>;
  chat: LobbyChatEntry[];
  createdAtMs: number;
}

export interface HitClaimOptions {
  aimDir?: Vec3;
  clientRttMs?: number;
}

export interface HitResolutionResult {
  lobbyId: string;
  matchId: string;
  attackerId: string;
  attackerCallsign: string;
  targetId: string;
  targetCallsign: string;
  weaponId: WeaponId;
  isHeadshot: boolean;
  wallbanged: boolean;
  distanceMeters: number;
  damage: number;
  remainingHp: number;
  remainingArmor: number;
  eliminated: boolean;
  matchCompleted: boolean;
  fedaiScore: number;
  hostileScore: number;
}

export interface RespawnEvent {
  lobbyId: string;
  playerId: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  armor: number;
}

const MODE_PREFIX: Record<GameModeId, string> = {
  otuken_5v5: 'OTUKEN',
  raid_6v6: 'AKIN',
  steppe_br: 'BOZKIR',
  caravan_extraction: 'KERVAN',
};

const MODE_MAX_PLAYERS: Record<GameModeId, number> = {
  otuken_5v5: 10,
  raid_6v6: 12,
  steppe_br: 16,
  caravan_extraction: 8,
};

const MODE_TARGET_SCORE: Record<GameModeId, number> = {
  otuken_5v5: 4,
  raid_6v6: 15,
  steppe_br: 7,
  caravan_extraction: 5,
};

const MAX_PLAYER_SPEED_MPS = 18.0;
const POSE_TELEPORT_SLACK_METERS = 3.5;

function getTeamSpawnPoint(mode: GameModeId, team: LobbyTeam, slotIndex: number): { x: number; y: number; z: number } {
  const spread = ((slotIndex % 5) - 2) * 2.6;
  if (mode === 'otuken_5v5') {
    return team === 'fedai'
      ? { x: spread, y: 0, z: 29 }
      : { x: spread, y: 0, z: -29 };
  }
  if (mode === 'raid_6v6') {
    return team === 'fedai'
      ? { x: spread, y: 0, z: 26 }
      : { x: spread, y: 0, z: -26 };
  }
  if (mode === 'steppe_br') {
    const angle = (slotIndex * 1.1) % (Math.PI * 2);
    return { x: Math.cos(angle) * 32, y: 0, z: Math.sin(angle) * 32 };
  }
  return team === 'fedai'
    ? { x: spread, y: 0, z: 26 }
    : { x: spread, y: 0, z: -26 };
}

/**
 * Pure server-authoritative public matchmaking & lobby state manager.
 * Zero direct socket I/O so every matchmaking, team balance, combat validation,
 * and respawn rule is deterministically unit-testable.
 */
export const SESSION_RESUME_GRACE_MS = 10_000;
const MAX_LAG_COMP_REWIND_MS = 200;

export class PublicLobbyManager {
  private lobbies = new Map<string, ServerLobbyRecord>();
  private clientToLobby = new Map<string, string>();
  private heldReservations = new Map<string, HeldSessionReservation>();
  private seq = 1000;

  constructor(private readonly defaultRegion: ServerRegionId = 'eu-central') {}

  getOnlinePlayerCount(): number {
    return this.clientToLobby.size;
  }

  getLobbyIdForClient(clientId: string): string | null {
    return this.clientToLobby.get(clientId) ?? null;
  }

  getLobbyMemberIds(lobbyId: string): string[] {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return [];
    return Array.from(lobby.players.keys());
  }

  listPublicLobbies(): PublicLobbySummary[] {
    const result: PublicLobbySummary[] = [];
    for (const lobby of this.lobbies.values()) {
      const host = lobby.players.get(lobby.hostId);
      let rpSum = 0;
      for (const p of lobby.players.values()) rpSum += p.rankedPoints;
      const avgRankedPoints = lobby.players.size > 0 ? Math.round(rpSum / lobby.players.size) : 1000;
      result.push({
        lobbyId: lobby.lobbyId,
        mode: lobby.mode,
        region: lobby.region,
        avgRankedPoints,
        playerCount: lobby.players.size,
        maxPlayers: lobby.maxPlayers,
        status: lobby.status,
        hostCallsign: host?.callsign ?? 'FEDAI',
      });
    }
    result.sort((a, b) => b.playerCount - a.playerCount || a.lobbyId.localeCompare(b.lobbyId));
    return result;
  }

  getLobbySnapshot(lobbyId: string): LobbyStatePayload | null {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return null;
    return {
      lobbyId: lobby.lobbyId,
      mode: lobby.mode,
      status: lobby.status,
      hostId: lobby.hostId,
      maxPlayers: lobby.maxPlayers,
      fedaiScore: lobby.fedaiScore,
      hostileScore: lobby.hostileScore,
      players: Array.from(lobby.players.values()).map((p) => this.stripInternal(p)),
      chat: lobby.chat.slice(-24),
    };
  }

  getActiveMatchLobbyIds(): string[] {
    const ids: string[] = [];
    for (const lobby of this.lobbies.values()) {
      if (lobby.status === 'in_match' && lobby.players.size > 0) {
        ids.push(lobby.lobbyId);
      }
    }
    return ids;
  }

  /**
   * Public Quick-Match: joins the best open public lobby for the requested mode,
   * or creates a fresh public lobby when none has space.
   */
  quickMatch(clientId: string, rawReq: QuickMatchRequest, nowMs = Date.now()): LobbyStatePayload {
    const req = sanitizeQuickMatchRequest(rawReq);
    const preferredRegion = rawReq?.region ? resolveServerRegion(rawReq.region) : this.defaultRegion;

    // Leave previous lobby first so a player is never duplicated across rooms
    this.leaveLobby(clientId);

    // Score open lobbies: prioritize same region, closest skill bracket, and fuller rooms
    let chosen: ServerLobbyRecord | null = null;
    let bestScore = -Infinity;
    for (const lobby of this.lobbies.values()) {
      if (lobby.mode !== req.mode) continue;
      if (lobby.players.size >= lobby.maxPlayers) continue;
      let rpSum = 0;
      for (const p of lobby.players.values()) rpSum += p.rankedPoints;
      const avgRp = lobby.players.size > 0 ? rpSum / lobby.players.size : req.rankedPoints;
      const regionBonus = lobby.region === preferredRegion ? 1000 : 0;
      const skillPenalty = Math.min(400, Math.abs(avgRp - req.rankedPoints) * 0.4);
      const fillBonus = lobby.players.size * 24;
      const score = regionBonus + fillBonus - skillPenalty;
      if (score > bestScore) {
        bestScore = score;
        chosen = lobby;
      }
    }

    if (!chosen) {
      this.seq += 1;
      const lobbyId = `${MODE_PREFIX[req.mode]}-${this.seq}`;
      chosen = {
        lobbyId,
        matchId: `m_${crypto.randomBytes(6).toString('hex')}`,
        mode: req.mode,
        region: preferredRegion,
        status: 'waiting',
        matchSettled: false,
        hostId: clientId,
        maxPlayers: MODE_MAX_PLAYERS[req.mode],
        fedaiScore: 0,
        hostileScore: 0,
        players: new Map(),
        chat: [],
        createdAtMs: nowMs,
      };
      this.lobbies.set(lobbyId, chosen);
    }

    this.addPlayerToLobby(chosen, clientId, req);
    return this.getLobbySnapshot(chosen.lobbyId)!;
  }

  joinLobbyById(
    clientId: string,
    lobbyId: string,
    rawReq: QuickMatchRequest
  ): { ok: true; state: LobbyStatePayload } | { ok: false; code: string; message: string } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) {
      return { ok: false, code: 'LOBBY_NOT_FOUND', message: 'Public lobby no longer exists.' };
    }
    if (lobby.players.has(clientId)) {
      return { ok: true, state: this.getLobbySnapshot(lobby.lobbyId)! };
    }
    if (lobby.players.size >= lobby.maxPlayers) {
      return { ok: false, code: 'LOBBY_FULL', message: 'Lobby is currently full.' };
    }

    this.leaveLobby(clientId);
    const req = sanitizeQuickMatchRequest({ ...rawReq, mode: lobby.mode });
    this.addPlayerToLobby(lobby, clientId, req);
    return { ok: true, state: this.getLobbySnapshot(lobby.lobbyId)! };
  }

  leaveLobby(clientId: string): { lobbyId: string; remainingState: LobbyStatePayload | null } | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    this.clientToLobby.delete(clientId);

    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return null;

    lobby.players.delete(clientId);
    if (lobby.players.size === 0) {
      this.lobbies.delete(lobbyId);
      return { lobbyId, remainingState: null };
    }

    if (lobby.hostId === clientId) {
      const nextHost = lobby.players.keys().next().value;
      if (nextHost) lobby.hostId = nextHost;
    }

    return { lobbyId, remainingState: this.getLobbySnapshot(lobbyId) };
  }

  /**
   * Mobile Wi-Fi <-> 5G seamless handover (AND-04 / IOS-04):
   * Holds the disconnected player's slot for 10 seconds keyed by a cryptographic resumeToken.
   */
  holdClientForResume(clientId: string, resumeToken: string, nowMs = Date.now()): boolean {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId || !resumeToken || resumeToken.length < 16) return false;
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || !lobby.players.has(clientId)) return false;

    this.heldReservations.set(resumeToken, {
      resumeToken,
      oldClientId: clientId,
      lobbyId,
      expiresAtMs: nowMs + SESSION_RESUME_GRACE_MS,
    });
    return true;
  }

  resumeHeldSession(
    resumeToken: string,
    newClientId: string,
    nowMs = Date.now()
  ): { ok: true; lobbyId: string; state: LobbyStatePayload } | { ok: false; code: string } {
    const held = this.heldReservations.get(resumeToken);
    if (!held) return { ok: false, code: 'RESUME_NOT_FOUND' };
    this.heldReservations.delete(resumeToken);

    if (nowMs > held.expiresAtMs) {
      this.leaveLobby(held.oldClientId);
      return { ok: false, code: 'RESUME_EXPIRED' };
    }

    const lobby = this.lobbies.get(held.lobbyId);
    const existing = lobby?.players.get(held.oldClientId);
    if (!lobby || !existing) return { ok: false, code: 'LOBBY_GONE' };

    // Ensure newClientId is not left orphaned in another lobby before atomic migration
    if (this.clientToLobby.has(newClientId) && newClientId !== held.oldClientId) {
      this.leaveLobby(newClientId);
    }

    // Migrate player slot atomically from old socket ID to new socket ID
    lobby.players.delete(held.oldClientId);
    this.clientToLobby.delete(held.oldClientId);

    existing.id = newClientId;
    lobby.players.set(newClientId, existing);
    this.clientToLobby.set(newClientId, lobby.lobbyId);
    if (lobby.hostId === held.oldClientId) {
      lobby.hostId = newClientId;
    }

    return { ok: true, lobbyId: lobby.lobbyId, state: this.getLobbySnapshot(lobby.lobbyId)! };
  }

  sweepExpiredReservations(nowMs = Date.now()): Array<{ lobbyId: string; remainingState: LobbyStatePayload | null }> {
    const evicted: Array<{ lobbyId: string; remainingState: LobbyStatePayload | null }> = [];
    for (const [token, held] of this.heldReservations.entries()) {
      if (nowMs > held.expiresAtMs) {
        this.heldReservations.delete(token);
        const left = this.leaveLobby(held.oldClientId);
        if (left) evicted.push(left);
      }
    }
    return evicted;
  }

  setPlayerReady(clientId: string, ready: boolean): LobbyStatePayload | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    const player = lobby?.players.get(clientId);
    if (!lobby || !player) return null;
    player.ready = Boolean(ready);
    return this.getLobbySnapshot(lobbyId);
  }

  startMatch(clientId: string, nowMs = Date.now()): LobbyStatePayload | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || !lobby.players.has(clientId)) return null;

    // Allow host (or any player if match is already live) to deploy immediately
    if (lobby.status === 'waiting') {
      lobby.status = 'in_match';
      lobby.matchSettled = false;
      lobby.matchId = `m_${crypto.randomBytes(6).toString('hex')}`;
      lobby.fedaiScore = 0;
      lobby.hostileScore = 0;
      let idx = 0;
      for (const p of lobby.players.values()) {
        const spawn = getTeamSpawnPoint(lobby.mode, p.team, idx++);
        p.x = spawn.x;
        p.y = spawn.y;
        p.z = spawn.z;
        p.hp = 100;
        p.armor = 50;
        p.kills = 0;
        p.headshots = 0;
        p.deaths = 0;
        p.alive = true;
        p.respawnAtMs = null;
        p.lastPoseMs = nowMs;
        p.poseHistory = [{ tMs: nowMs, x: spawn.x, y: spawn.y, z: spawn.z, crouchBlend: 0 }];
      }
    }
    return this.getLobbySnapshot(lobbyId);
  }

  updatePlayerPose(clientId: string, rawPose: Partial<ClientPoseDelta>, nowMs = Date.now()): string | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    const player = lobby?.players.get(clientId);
    if (!lobby || !player || !player.alive) return null;

    const nextX = clampFinite(rawPose.x, -160, 160, player.x);
    const nextY = clampFinite(rawPose.y, -10, 45, player.y);
    const nextZ = clampFinite(rawPose.z, -160, 160, player.z);

    // Server-side anti-teleport movement speed check during live matches
    if (lobby.status === 'in_match' && player.lastPoseMs > 0) {
      const dtSec = Math.max(0.02, Math.min(2.0, (nowMs - player.lastPoseMs) / 1000));
      const maxAllowedDist = MAX_PLAYER_SPEED_MPS * dtSec + POSE_TELEPORT_SLACK_METERS;
      const moveDist = Math.hypot(nextX - player.x, nextY - player.y, nextZ - player.z);
      if (moveDist > maxAllowedDist) {
        const scale = maxAllowedDist / moveDist;
        player.x += (nextX - player.x) * scale;
        player.y += (nextY - player.y) * scale;
        player.z += (nextZ - player.z) * scale;
      } else {
        player.x = nextX;
        player.y = nextY;
        player.z = nextZ;
      }
    } else {
      player.x = nextX;
      player.y = nextY;
      player.z = nextZ;
    }
    player.lastPoseMs = nowMs;

    player.yaw = clampFinite(rawPose.yaw, -Math.PI * 4, Math.PI * 4, player.yaw);
    player.pitch = clampFinite(rawPose.pitch, -Math.PI * 0.55, Math.PI * 0.55, player.pitch);
    player.moveBlend = clampFinite(rawPose.moveBlend, 0, 1.25, 0);
    player.aimBlend = clampFinite(rawPose.aimBlend, 0, 1, 0);
    player.crouchBlend = clampFinite(rawPose.crouchBlend, 0, 1, 0);
    if (rawPose.weaponId) player.weaponId = sanitizeWeaponId(rawPose.weaponId);
    if (rawPose.skinId) player.skinId = sanitizeWeaponSkinId(rawPose.skinId, player.skinId);

    // Record bounded 200ms pose history for cross-play lag-compensated hit verification
    player.poseHistory.push({
      tMs: nowMs,
      x: player.x,
      y: player.y,
      z: player.z,
      crouchBlend: player.crouchBlend,
    });
    if (player.poseHistory.length > 8) {
      player.poseHistory.shift();
    }
    return lobbyId;
  }

  getRewoundPlayerPosition(
    clientId: string,
    rewindMs: number,
    nowMs = Date.now()
  ): { x: number; y: number; z: number; crouchBlend: number } | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const player = this.lobbies.get(lobbyId)?.players.get(clientId);
    if (!player) return null;

    const clampedRewind = Math.max(0, Math.min(MAX_LAG_COMP_REWIND_MS, rewindMs));
    const targetTime = nowMs - clampedRewind;
    const hist = player.poseHistory;
    if (hist.length === 0) {
      return { x: player.x, y: player.y, z: player.z, crouchBlend: player.crouchBlend };
    }
    let best = hist[hist.length - 1];
    let bestDiff = Math.abs(best.tMs - targetTime);
    for (let i = hist.length - 2; i >= 0; i--) {
      const diff = Math.abs(hist[i].tMs - targetTime);
      if (diff < bestDiff) {
        best = hist[i];
        bestDiff = diff;
      }
    }
    return { x: best.x, y: best.y, z: best.z, crouchBlend: best.crouchBlend };
  }

  recordPlayerFire(
    clientId: string,
    weaponIdRaw: unknown,
    nowMs = Date.now()
  ): { lobbyId: string; shooterId: string; weaponId: WeaponId; fireSeq: number } | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    const player = lobby?.players.get(clientId);
    if (!lobby || !player || !player.alive || lobby.status !== 'in_match') return null;

    const weaponId = sanitizeWeaponId(weaponIdRaw);
    const spec = AUTHORITATIVE_WEAPON_DAMAGE[weaponId];
    if (nowMs - player.lastFireMs < spec.minIntervalMs * 0.7) {
      return null;
    }
    player.lastFireMs = nowMs;
    player.weaponId = weaponId;
    player.fireSeq += 1;
    return { lobbyId, shooterId: clientId, weaponId, fireSeq: player.fireSeq };
  }

  /**
   * Server-authoritative PvP hit validation & damage calculation.
   * Never trusts client damage or isHeadshot claims:
   * - Re-validates 3D aim ray within weapon cone of server-tracked (yaw, pitch)
   * - Rewinds target pose up to 200ms based on bounded RTT
   * - Intersects ray against authoritative head sphere & torso cylinder within weapon max range
   * - Checks 3D line-of-sight & wallbang occlusion against arena AABB geometry
   * - Computes authoritative range falloff, wallbang attenuation, armor absorption, and scoring
   */
  processHitClaim(
    attackerId: string,
    targetId: string,
    weaponIdRaw: unknown,
    optionsOrLegacyHeadshot: HitClaimOptions | boolean = {},
    nowMs = Date.now()
  ): HitResolutionResult | null {
    if (attackerId === targetId) return null;
    const lobbyId = this.clientToLobby.get(attackerId);
    if (!lobbyId || this.clientToLobby.get(targetId) !== lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.status !== 'in_match') return null;

    const attacker = lobby.players.get(attackerId);
    const target = lobby.players.get(targetId);
    if (!attacker || !target || !attacker.alive || !target.alive) return null;
    if (attacker.team === target.team && lobby.mode !== 'steppe_br') return null;

    const weaponId = sanitizeWeaponId(weaponIdRaw);
    const spec = AUTHORITATIVE_WEAPON_DAMAGE[weaponId];
    // Server-authoritative anti-cheat rate limit: reject hit claims faster than 65% of weapon fire interval
    // (shotgun turan12 permits up to 12ms burst tolerance for same-frame pellet hits).
    const minHitGapMs = weaponId === 'turan12' ? 12 : spec.minIntervalMs * 0.65;
    if (nowMs - attacker.lastHitClaimMs < minHitGapMs) {
      return null;
    }

    const opts: HitClaimOptions =
      typeof optionsOrLegacyHeadshot === 'object' && optionsOrLegacyHeadshot !== null
        ? optionsOrLegacyHeadshot
        : {};
    const rewindMs =
      typeof opts.clientRttMs === 'number' && Number.isFinite(opts.clientRttMs)
        ? Math.max(0, Math.min(MAX_LAG_COMP_REWIND_MS, opts.clientRttMs * 0.5))
        : 0;
    const rewoundTarget =
      this.getRewoundPlayerPosition(targetId, rewindMs, nowMs) ?? {
        x: target.x,
        y: target.y,
        z: target.z,
        crouchBlend: target.crouchBlend,
      };

    const shotCheck = validateAuthoritativeShot({
      mode: lobby.mode,
      weaponId,
      attacker: {
        x: attacker.x,
        y: attacker.y,
        z: attacker.z,
        yaw: attacker.yaw,
        pitch: attacker.pitch,
        crouchBlend: attacker.crouchBlend,
      },
      target: rewoundTarget,
      claimedAimDir: opts.aimDir,
    });
    if (!shotCheck.hit) {
      return null;
    }

    attacker.lastHitClaimMs = nowMs;

    const isHeadshot = shotCheck.isHeadshot;
    const damage = shotCheck.damage;

    // Armor absorbs 40% of incoming damage while armor > 0
    let remainingDamage = damage;
    if (target.armor > 0) {
      const armorAbsorb = Math.min(target.armor, Math.round(damage * 0.4));
      target.armor = Math.max(0, target.armor - armorAbsorb);
      remainingDamage = Math.max(1, damage - armorAbsorb);
    }
    target.hp = Math.max(0, target.hp - remainingDamage);

    let eliminated = false;
    let matchCompleted = false;
    if (target.hp <= 0) {
      eliminated = true;
      target.alive = false;
      target.deaths += 1;
      target.respawnAtMs = nowMs + 3500;
      attacker.kills += 1;
      if (isHeadshot) {
        attacker.headshots += 1;
      }
      if (attacker.team === 'fedai') {
        lobby.fedaiScore += 1;
      } else {
        lobby.hostileScore += 1;
      }
      const targetScore = MODE_TARGET_SCORE[lobby.mode];
      if (!lobby.matchSettled && (lobby.fedaiScore >= targetScore || lobby.hostileScore >= targetScore)) {
        lobby.matchSettled = true;
        matchCompleted = true;
      }
    }

    return {
      lobbyId,
      matchId: lobby.matchId,
      attackerId,
      attackerCallsign: attacker.callsign,
      targetId,
      targetCallsign: target.callsign,
      weaponId,
      isHeadshot,
      wallbanged: shotCheck.wallbanged,
      distanceMeters: shotCheck.distanceMeters,
      damage,
      remainingHp: target.hp,
      remainingArmor: target.armor,
      eliminated,
      matchCompleted,
      fedaiScore: lobby.fedaiScore,
      hostileScore: lobby.hostileScore,
    };
  }

  /**
   * Builds authoritative match settlement summaries for every player in a lobby
   * using strictly server-recorded combat stats.
   */
  getAuthoritativeLobbyMatchStats(lobbyId: string): AuthoritativePlayerMatchStats[] {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return [];
    const results: AuthoritativePlayerMatchStats[] = [];
    for (const p of lobby.players.values()) {
      const victory =
        p.team === 'fedai'
          ? lobby.fedaiScore >= lobby.hostileScore && lobby.fedaiScore > 0
          : lobby.hostileScore > lobby.fedaiScore;
      results.push({
        matchId: lobby.matchId,
        lobbyId: lobby.lobbyId,
        playerId: p.id,
        mode: lobby.mode,
        victory,
        kills: p.kills,
        headshots: p.headshots,
        deaths: p.deaths,
      });
    }
    return results;
  }

  getAuthoritativePlayerMatchStats(clientId: string): AuthoritativePlayerMatchStats | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    const p = lobby?.players.get(clientId);
    if (!lobby || !p || lobby.status !== 'in_match') return null;
    const victory =
      p.team === 'fedai'
        ? lobby.fedaiScore >= lobby.hostileScore && lobby.fedaiScore > 0
        : lobby.hostileScore > lobby.fedaiScore;
    return {
      matchId: lobby.matchId,
      lobbyId: lobby.lobbyId,
      playerId: p.id,
      mode: lobby.mode,
      victory,
      kills: p.kills,
      headshots: p.headshots,
      deaths: p.deaths,
    };
  }

  tickRespawns(nowMs = Date.now()): RespawnEvent[] {
    const events: RespawnEvent[] = [];
    for (const lobby of this.lobbies.values()) {
      if (lobby.status !== 'in_match') continue;
      let idx = 0;
      for (const player of lobby.players.values()) {
        idx += 1;
        if (!player.alive && player.respawnAtMs !== null && nowMs >= player.respawnAtMs) {
          const spawn = getTeamSpawnPoint(lobby.mode, player.team, idx);
          player.alive = true;
          player.hp = 100;
          player.armor = 50;
          player.respawnAtMs = null;
          player.x = spawn.x;
          player.y = spawn.y;
          player.z = spawn.z;
          player.lastPoseMs = nowMs;
          player.poseHistory = [{ tMs: nowMs, x: spawn.x, y: spawn.y, z: spawn.z, crouchBlend: 0 }];
          events.push({
            lobbyId: lobby.lobbyId,
            playerId: player.id,
            x: spawn.x,
            y: spawn.y,
            z: spawn.z,
            hp: 100,
            armor: 50,
          });
        }
      }
    }
    return events;
  }

  addChatMessage(
    clientId: string,
    rawText: unknown,
    nowMs = Date.now()
  ): { lobbyId: string; entry: LobbyChatEntry } | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const lobby = this.lobbies.get(lobbyId);
    const player = lobby?.players.get(clientId);
    if (!lobby || !player) return null;

    if (nowMs - player.lastChatMs < 600) return null;
    const text = sanitizeChatText(rawText);
    if (!text) return null;

    player.lastChatMs = nowMs;
    this.seq += 1;
    const entry: LobbyChatEntry = {
      id: `chat-${this.seq}`,
      senderId: clientId,
      callsign: player.callsign,
      team: player.team,
      text,
      timestampMs: nowMs,
    };
    lobby.chat.push(entry);
    if (lobby.chat.length > 32) {
      lobby.chat.splice(0, lobby.chat.length - 32);
    }
    return { lobbyId, entry };
  }

  private addPlayerToLobby(lobby: ServerLobbyRecord, clientId: string, req: QuickMatchRequest): void {
    let fedaiCount = 0;
    let hostileCount = 0;
    for (const p of lobby.players.values()) {
      if (p.team === 'fedai') fedaiCount += 1;
      else hostileCount += 1;
    }
    const team: LobbyTeam = fedaiCount <= hostileCount ? 'fedai' : 'hostile';
    const spawn = getTeamSpawnPoint(lobby.mode, team, lobby.players.size);

    const record: ServerPlayerRecord = {
      id: clientId,
      callsign: req.callsign,
      platform: req.platform ?? 'web',
      team,
      operatorId: req.operatorId,
      weaponId: req.weaponId,
      skinId: req.skinId,
      rankedPoints: req.rankedPoints,
      ready: true,
      alive: true,
      hp: 100,
      armor: 50,
      kills: 0,
      headshots: 0,
      deaths: 0,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: team === 'fedai' ? 0 : Math.PI,
      pitch: 0,
      moveBlend: 0,
      aimBlend: 0,
      crouchBlend: 0,
      fireSeq: 0,
      lastFireMs: 0,
      lastHitClaimMs: -1_000_000,
      lastChatMs: 0,
      lastPoseMs: 0,
      respawnAtMs: null,
      poseHistory: [{ tMs: Date.now(), x: spawn.x, y: spawn.y, z: spawn.z, crouchBlend: 0 }],
    };

    lobby.players.set(clientId, record);
    this.clientToLobby.set(clientId, lobby.lobbyId);
  }

  private stripInternal(p: ServerPlayerRecord): RemotePlayerState {
    return {
      id: p.id,
      callsign: p.callsign,
      platform: p.platform ?? 'web',
      team: p.team,
      operatorId: p.operatorId,
      weaponId: p.weaponId,
      skinId: p.skinId,
      rankedPoints: p.rankedPoints,
      ready: p.ready,
      alive: p.alive,
      hp: p.hp,
      armor: p.armor,
      kills: p.kills,
      headshots: p.headshots,
      deaths: p.deaths,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      moveBlend: p.moveBlend,
      aimBlend: p.aimBlend,
      crouchBlend: p.crouchBlend,
      fireSeq: p.fireSeq,
    };
  }
}
