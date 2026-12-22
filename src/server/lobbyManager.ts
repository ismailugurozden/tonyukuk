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

interface PoseHistorySample {
  tMs: number;
  x: number;
  y: number;
  z: number;
}

interface ServerPlayerRecord extends RemotePlayerState {
  lastFireMs: number;
  lastHitClaimMs: number;
  lastChatMs: number;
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
  mode: GameModeId;
  status: LobbyStatus;
  hostId: string;
  maxPlayers: number;
  fedaiScore: number;
  hostileScore: number;
  players: Map<string, ServerPlayerRecord>;
  chat: LobbyChatEntry[];
  createdAtMs: number;
}

export interface HitResolutionResult {
  lobbyId: string;
  attackerId: string;
  attackerCallsign: string;
  targetId: string;
  targetCallsign: string;
  weaponId: WeaponId;
  isHeadshot: boolean;
  damage: number;
  remainingHp: number;
  remainingArmor: number;
  eliminated: boolean;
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

function getTeamSpawnPoint(mode: GameModeId, team: LobbyTeam, slotIndex: number): { x: number; y: number; z: number } {
  const spread = ((slotIndex % 5) - 2) * 2.6;
  if (mode === 'otuken_5v5') {
    return team === 'fedai'
      ? { x: spread, y: 0, z: 34 }
      : { x: spread, y: 0, z: -34 };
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
    ? { x: spread, y: 0, z: 28 }
    : { x: spread, y: 0, z: -28 };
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
      result.push({
        lobbyId: lobby.lobbyId,
        mode: lobby.mode,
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

    // Leave previous lobby first so a player is never duplicated across rooms
    this.leaveLobby(clientId);

    // Prefer an existing public lobby for the same mode with available slots (prefer fuller lobbies first)
    let chosen: ServerLobbyRecord | null = null;
    for (const lobby of this.lobbies.values()) {
      if (lobby.mode !== req.mode) continue;
      if (lobby.players.size >= lobby.maxPlayers) continue;
      if (!chosen || lobby.players.size > chosen.players.size) {
        chosen = lobby;
      }
    }

    if (!chosen) {
      this.seq += 1;
      const lobbyId = `${MODE_PREFIX[req.mode]}-${this.seq}`;
      chosen = {
        lobbyId,
        mode: req.mode,
        status: 'waiting',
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
      let idx = 0;
      for (const p of lobby.players.values()) {
        const spawn = getTeamSpawnPoint(lobby.mode, p.team, idx++);
        p.x = spawn.x;
        p.y = spawn.y;
        p.z = spawn.z;
        p.hp = 100;
        p.armor = 50;
        p.alive = true;
        p.respawnAtMs = null;
        p.poseHistory = [{ tMs: nowMs, x: spawn.x, y: spawn.y, z: spawn.z }];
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

    player.x = clampFinite(rawPose.x, -160, 160, player.x);
    player.y = clampFinite(rawPose.y, -10, 45, player.y);
    player.z = clampFinite(rawPose.z, -160, 160, player.z);
    player.yaw = clampFinite(rawPose.yaw, -Math.PI * 4, Math.PI * 4, player.yaw);
    player.pitch = clampFinite(rawPose.pitch, -Math.PI * 0.55, Math.PI * 0.55, player.pitch);
    player.moveBlend = clampFinite(rawPose.moveBlend, 0, 1.25, 0);
    player.aimBlend = clampFinite(rawPose.aimBlend, 0, 1, 0);
    player.crouchBlend = clampFinite(rawPose.crouchBlend, 0, 1, 0);
    if (rawPose.weaponId) player.weaponId = sanitizeWeaponId(rawPose.weaponId);
    if (rawPose.skinId) player.skinId = sanitizeWeaponSkinId(rawPose.skinId, player.skinId);

    // Record bounded 200ms pose history for cross-play lag-compensated hit verification
    player.poseHistory.push({ tMs: nowMs, x: player.x, y: player.y, z: player.z });
    if (player.poseHistory.length > 8) {
      player.poseHistory.shift();
    }
    return lobbyId;
  }

  getRewoundPlayerPosition(
    clientId: string,
    rewindMs: number,
    nowMs = Date.now()
  ): { x: number; y: number; z: number } | null {
    const lobbyId = this.clientToLobby.get(clientId);
    if (!lobbyId) return null;
    const player = this.lobbies.get(lobbyId)?.players.get(clientId);
    if (!player) return null;

    const clampedRewind = Math.max(0, Math.min(MAX_LAG_COMP_REWIND_MS, rewindMs));
    const targetTime = nowMs - clampedRewind;
    const hist = player.poseHistory;
    if (hist.length === 0) {
      return { x: player.x, y: player.y, z: player.z };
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
    return { x: best.x, y: best.y, z: best.z };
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
   * Never trusts client damage values; enforces weapon damage table, team check,
   * alive check, and rate limiting.
   */
  processHitClaim(
    attackerId: string,
    targetId: string,
    weaponIdRaw: unknown,
    isHeadshotRaw: unknown,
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
    attacker.lastHitClaimMs = nowMs;

    const isHeadshot = Boolean(isHeadshotRaw);
    const damage = Math.round(spec.base * (isHeadshot ? spec.hsMult : 1));

    // Armor absorbs 40% of incoming damage while armor > 0
    let remainingDamage = damage;
    if (target.armor > 0) {
      const armorAbsorb = Math.min(target.armor, Math.round(damage * 0.4));
      target.armor = Math.max(0, target.armor - armorAbsorb);
      remainingDamage = Math.max(1, damage - armorAbsorb);
    }
    target.hp = Math.max(0, target.hp - remainingDamage);

    let eliminated = false;
    if (target.hp <= 0) {
      eliminated = true;
      target.alive = false;
      target.deaths += 1;
      target.respawnAtMs = nowMs + 3500;
      attacker.kills += 1;
      if (attacker.team === 'fedai') {
        lobby.fedaiScore += 1;
      } else {
        lobby.hostileScore += 1;
      }
    }

    return {
      lobbyId,
      attackerId,
      attackerCallsign: attacker.callsign,
      targetId,
      targetCallsign: target.callsign,
      weaponId,
      isHeadshot,
      damage,
      remainingHp: target.hp,
      remainingArmor: target.armor,
      eliminated,
      fedaiScore: lobby.fedaiScore,
      hostileScore: lobby.hostileScore,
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
          player.poseHistory = [{ tMs: nowMs, x: spawn.x, y: spawn.y, z: spawn.z }];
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
      respawnAtMs: null,
      poseHistory: [{ tMs: Date.now(), x: spawn.x, y: spawn.y, z: spawn.z }],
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
