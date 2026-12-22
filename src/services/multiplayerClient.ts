import {
  AdaptiveJitterBuffer,
  encodePoseFrameV2,
  type JitterBufferSnapshot,
} from '../game/binaryProtocolV2';
import type {
  ClientPoseDelta,
  ClientToServerMessage,
  LobbyChatEntry,
  LobbyStatePayload,
  MatchSettledPayload,
  PublicLobbySummary,
  QuickMatchRequest,
  RemotePlayerState,
  ServerToClientMessage,
} from '../game/multiplayerProtocol';
import type { WeaponId } from '../game/types';

export interface MultiplayerClientHandlers {
  onConnectionChange?: (connected: boolean, rttMs: number | null) => void;
  onWelcome?: (clientId: string) => void;
  onLobbyState?: (state: LobbyStatePayload | null) => void;
  onSnapshot?: (players: RemotePlayerState[], fedaiScore: number, hostileScore: number) => void;
  onMatchSettled?: (payload: MatchSettledPayload) => void;
  onCombatFire?: (shooterId: string, weaponId: WeaponId, fireSeq: number) => void;
  onCombatHit?: (payload: {
    attackerId: string;
    targetId: string;
    damage: number;
    remainingHp: number;
    remainingArmor: number;
    isHeadshot: boolean;
    wallbanged?: boolean;
  }) => void;
  onCombatElim?: (payload: {
    attackerId: string;
    attackerCallsign: string;
    targetId: string;
    targetCallsign: string;
    weaponId: WeaponId;
    isHeadshot: boolean;
    fedaiScore: number;
    hostileScore: number;
  }) => void;
  onCombatRespawn?: (payload: {
    playerId: string;
    x: number;
    y: number;
    z: number;
    hp: number;
    armor: number;
  }) => void;
  onChat?: (entry: LobbyChatEntry) => void;
  onError?: (code: string, message: string) => void;
}

export interface PublicLobbyDirectoryResponse {
  lobbies: PublicLobbySummary[];
  onlinePlayers: number;
  serverTimeMs: number;
}

export async function fetchPublicLobbies(): Promise<PublicLobbyDirectoryResponse> {
  const res = await fetch('/api/lobbies', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as Partial<PublicLobbyDirectoryResponse>;
  return {
    lobbies: Array.isArray(data.lobbies) ? data.lobbies : [],
    onlinePlayers: typeof data.onlinePlayers === 'number' ? data.onlinePlayers : 0,
    serverTimeMs: typeof data.serverTimeMs === 'number' ? data.serverTimeMs : Date.now(),
  };
}

/**
 * Resilient WebSocket client for public quick-match lobbies and live 20Hz arena sync.
 * Supports Binary v2 24-byte pose frames, 10s Wi-Fi <-> 5G session resume tokens,
 * and RFC 3550 adaptive jitter buffer tracking.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private clientId: string | null = null;
  private resumeToken: string | null = null;
  private pendingResumeToken: string | null = null;
  private inActiveLobby = false;
  private binaryV2Enabled = false;
  private poseSeq = 0;
  private snapshotSeq = 0;
  private jitterBuffer = new AdaptiveJitterBuffer();
  private handlers: MultiplayerClientHandlers;
  private disposed = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private rttMs: number | null = null;
  private pendingQueue: ClientToServerMessage[] = [];

  constructor(handlers: MultiplayerClientHandlers) {
    this.handlers = handlers;
  }

  getClientId(): string | null {
    return this.clientId;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  isBinaryV2Active(): boolean {
    return this.binaryV2Enabled;
  }

  getJitterMetrics(): JitterBufferSnapshot {
    return this.jitterBuffer.getSnapshot();
  }

  connect(): void {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (typeof window === 'undefined') return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/matchmaking`;

    try {
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      this.ws = socket;

      socket.onopen = () => {
        if (this.disposed) {
          socket.close();
          return;
        }
        this.reconnectAttempts = 0;
        this.handlers.onConnectionChange?.(true, this.rttMs);
        if (this.pendingResumeToken) {
          const token = this.pendingResumeToken;
          this.pendingResumeToken = null;
          socket.send(JSON.stringify({ type: 'session:resume', payload: { resumeToken: token } }));
        }
        this.flushPending();
        this.startPingLoop();
      };

      socket.onmessage = (event) => {
        if (this.disposed || typeof event.data !== 'string') return;
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(event.data) as ServerToClientMessage;
        } catch {
          return;
        }
        this.dispatchMessage(msg);
      };

      socket.onclose = () => {
        this.stopPingLoop();
        if (this.ws === socket) {
          this.ws = null;
        }
        // Preserve resume token for seamless 10s Wi-Fi <-> 5G handover while inside a lobby
        if (this.inActiveLobby && this.resumeToken) {
          this.pendingResumeToken = this.resumeToken;
        }
        this.handlers.onConnectionChange?.(false, null);
        if (!this.disposed) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // Handled cleanly via onclose reconnection
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  quickMatch(req: QuickMatchRequest): void {
    this.connect();
    this.send({ type: 'lobby:quickmatch', payload: req });
  }

  joinLobby(lobbyId: string, req: QuickMatchRequest): void {
    this.connect();
    this.send({ type: 'lobby:join', payload: { ...req, lobbyId } });
  }

  leaveLobby(): void {
    this.inActiveLobby = false;
    this.pendingResumeToken = null;
    this.jitterBuffer.reset();
    this.send({ type: 'lobby:leave' });
  }

  setReady(ready: boolean): void {
    this.send({ type: 'lobby:ready', payload: { ready } });
  }

  startMatch(): void {
    this.send({ type: 'lobby:start' });
  }

  sendChat(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.send({ type: 'lobby:chat', payload: { text: trimmed } });
  }

  sendPose(pose: ClientPoseDelta): void {
    if (!this.isConnected()) return;
    if (this.binaryV2Enabled) {
      this.poseSeq = (this.poseSeq + 1) >>> 0;
      const frame = encodePoseFrameV2(pose, this.poseSeq);
      this.ws!.send(frame.buffer as ArrayBuffer);
      return;
    }
    this.ws!.send(JSON.stringify({ type: 'player:pose', payload: pose }));
  }

  sendFire(weaponId: WeaponId): void {
    if (!this.isConnected()) return;
    this.ws!.send(JSON.stringify({ type: 'player:fire', payload: { weaponId } }));
  }

  sendHitClaim(
    targetId: string,
    weaponId: WeaponId,
    isHeadshot: boolean,
    aimDir?: { x: number; y: number; z: number }
  ): void {
    if (!this.isConnected()) return;
    this.ws!.send(
      JSON.stringify({
        type: 'player:hit',
        payload: {
          targetId,
          weaponId,
          isHeadshot,
          aimDir,
          clientRttMs: this.rttMs ?? undefined,
        },
      })
    );
  }

  async claimOnlineMatchProgression(uid?: string | null): Promise<MatchSettledPayload | null> {
    if (!this.clientId || !this.resumeToken) return null;
    try {
      const res = await fetch('/api/progression/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: this.clientId,
          sessionToken: this.resumeToken,
          uid: uid ?? undefined,
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        receipt?: { payload: MatchSettledPayload; token: string };
      };
      if (!data.ok || !data.receipt?.payload || !data.receipt?.token) return null;
      return {
        ...data.receipt.payload,
        receiptToken: data.receipt.token,
      };
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.inActiveLobby = false;
    this.pendingResumeToken = null;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingQueue = [];
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  private send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      if (this.pendingQueue.length < 16) {
        this.pendingQueue.push(msg);
      }
    }
  }

  private flushPending(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
    for (const msg of queued) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (!this.isConnected()) return;
      this.ws!.send(JSON.stringify({ type: 'ping', payload: { clientTimeMs: Date.now() } }));
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 5000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private dispatchMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'session:welcome':
        this.clientId = msg.payload.clientId;
        this.resumeToken = msg.payload.resumeToken ?? this.resumeToken;
        this.binaryV2Enabled = Boolean(msg.payload.binaryV2);
        this.handlers.onWelcome?.(msg.payload.clientId);
        break;
      case 'session:resumed':
        this.clientId = msg.payload.clientId;
        this.inActiveLobby = true;
        this.handlers.onWelcome?.(msg.payload.clientId);
        break;
      case 'lobby:state':
        this.inActiveLobby = true;
        this.handlers.onLobbyState?.(msg.payload);
        break;
      case 'lobby:left':
        this.inActiveLobby = false;
        this.pendingResumeToken = null;
        this.jitterBuffer.reset();
        this.handlers.onLobbyState?.(null);
        break;
      case 'match:snapshot': {
        this.snapshotSeq += 1;
        const seq = typeof msg.payload.seq === 'number' ? msg.payload.seq : this.snapshotSeq;
        const serverMs =
          typeof msg.payload.serverTimeMs === 'number' ? msg.payload.serverTimeMs : Date.now();
        this.jitterBuffer.recordPacket(seq, serverMs, Date.now());
        this.handlers.onSnapshot?.(
          msg.payload.players,
          msg.payload.fedaiScore,
          msg.payload.hostileScore
        );
        break;
      }
      case 'match:settled':
        this.handlers.onMatchSettled?.(msg.payload);
        break;
      case 'combat:fire':
        this.handlers.onCombatFire?.(
          msg.payload.shooterId,
          msg.payload.weaponId,
          msg.payload.fireSeq
        );
        break;
      case 'combat:hit':
        this.handlers.onCombatHit?.(msg.payload);
        break;
      case 'combat:elim':
        this.handlers.onCombatElim?.(msg.payload);
        break;
      case 'combat:respawn':
        this.handlers.onCombatRespawn?.(msg.payload);
        break;
      case 'lobby:chat':
        this.handlers.onChat?.(msg.payload);
        break;
      case 'pong':
        this.rttMs = Math.max(1, Math.min(999, Date.now() - msg.payload.clientTimeMs));
        this.handlers.onConnectionChange?.(true, this.rttMs);
        break;
      case 'error':
        this.handlers.onError?.(msg.payload.code, msg.payload.message);
        break;
    }
  }
}
