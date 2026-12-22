import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { decodePoseFrameV2 } from './src/game/binaryProtocolV2';
import { PublicLobbyManager } from './src/server/lobbyManager';
import { MobileAttestationService } from './src/server/mobileAttestation';
import {
  SERVER_REGIONS,
  createClusterCoordinatorFromEnv,
} from './src/server/clusterCoordinator';
import { MatchmakingService } from './src/server/matchmakingService';
import { ProgressionSignerService } from './src/server/progressionSigner';
import type { ClientToServerMessage, ServerToClientMessage } from './src/game/multiplayerProtocol';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  const cluster = createClusterCoordinatorFromEnv();
  const lobbyManager = new PublicLobbyManager(cluster.region);
  const matchmakingService = new MatchmakingService(cluster.region);
  const attestationService = new MobileAttestationService();
  const progressionSigner = new ProgressionSignerService();
  const socketsByClientId = new Map<string, WebSocket>();
  const sessionTokenByClientId = new Map<string, string>();

  const sendToClient = (clientId: string, message: ServerToClientMessage): void => {
    const ws = socketsByClientId.get(clientId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(message));
  };

  const broadcastLobby = (lobbyId: string, message: ServerToClientMessage, excludeClientId?: string): void => {
    const memberIds = lobbyManager.getLobbyMemberIds(lobbyId);
    if (memberIds.length === 0) return;
    const encoded = JSON.stringify(message);
    for (const memberId of memberIds) {
      if (excludeClientId && memberId === excludeClientId) continue;
      const ws = socketsByClientId.get(memberId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(encoded);
      }
    }
  };

  // Public matchmaking directory API (read-only room telemetry, zero PII)
  app.get('/api/lobbies', async (_req, res) => {
    const localLobbies = lobbyManager.listPublicLobbies();
    const clusterLobbies =
      cluster.adapter.mode === 'redis-rest'
        ? await cluster.adapter.listClusterLobbies()
        : localLobbies;
    const mergedMap = new Map<string, (typeof localLobbies)[number]>();
    for (const l of clusterLobbies) mergedMap.set(l.lobbyId, l);
    for (const l of localLobbies) mergedMap.set(l.lobbyId, l);

    res.json({
      lobbies: Array.from(mergedMap.values()),
      onlinePlayers: lobbyManager.getOnlinePlayerCount(),
      region: cluster.region,
      nodeId: cluster.nodeId,
      adapterMode: cluster.adapter.mode,
      queueDepth: matchmakingService.getQueueDepth(),
      serverTimeMs: Date.now(),
    });
  });

  app.get('/api/regions', async (_req, res) => {
    const nodes = await cluster.adapter.listActiveNodes();
    res.json({
      currentRegion: cluster.region,
      nodeId: cluster.nodeId,
      adapterMode: cluster.adapter.mode,
      regions: SERVER_REGIONS,
      activeNodes: nodes,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      region: cluster.region,
      nodeId: cluster.nodeId,
      adapterMode: cluster.adapter.mode,
      onlinePlayers: lobbyManager.getOnlinePlayerCount(),
      queueDepth: matchmakingService.getQueueDepth(),
      attestation: attestationService.getReadiness(),
    });
  });

  app.get('/api/ready', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const health = await cluster.adapter.checkHealth();
    res.status(health.healthy ? 200 : 503).json({
      ready: health.healthy,
      region: cluster.region,
      nodeId: cluster.nodeId,
      cluster: health,
      attestation: attestationService.getReadiness(),
    });
  });

  // Region-aware Skill-Based Matchmaking (SBMM) ticket API
  app.post('/api/matchmaking/ticket', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticket = matchmakingService.enqueue(req.body);
    res.status(201).json(ticket);
  });

  app.get('/api/matchmaking/ticket/:ticketId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticketId = typeof req.params.ticketId === 'string' ? req.params.ticketId : '';
    if (!/^mm_[a-f0-9]{16}$/.test(ticketId)) {
      res.status(400).json({ code: 'INVALID_TICKET_ID', message: 'Ticket ID format is invalid.' });
      return;
    }
    const ticket = matchmakingService.getTicket(ticketId);
    if (!ticket) {
      res.status(404).json({ code: 'TICKET_NOT_FOUND', message: 'Matchmaking ticket not found.' });
      return;
    }
    res.json(ticket);
  });

  app.delete('/api/matchmaking/ticket/:ticketId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ticketId = typeof req.params.ticketId === 'string' ? req.params.ticketId : '';
    if (!/^mm_[a-f0-9]{16}$/.test(ticketId)) {
      res.status(400).json({ code: 'INVALID_TICKET_ID', message: 'Ticket ID format is invalid.' });
      return;
    }
    const ticket = matchmakingService.cancelTicket(ticketId);
    if (!ticket) {
      res.status(404).json({ code: 'TICKET_NOT_FOUND', message: 'Matchmaking ticket not found.' });
      return;
    }
    res.json(ticket);
  });

  // Fail-closed native mobile attestation endpoints (Play Integrity / Apple App Attest)
  app.get('/api/mobile/attest/nonce', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(attestationService.issueNonce());
  });

  app.post('/api/mobile/attest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await attestationService.verifyRequest(req.body);
    res.status(result.status).json({
      verified: Boolean(result.verified),
      code: result.code,
      message: result.message,
      platform: result.platform,
      attestationToken: result.attestationToken,
      expiresAtMs: result.expiresAtMs,
    });
  });

  // Server-authoritative HMAC-signed XP & Ranked Points settlement endpoints
  app.post('/api/progression/claim', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    const sessionToken = typeof body.sessionToken === 'string' ? body.sessionToken.trim() : '';
    const uid = typeof body.uid === 'string' ? body.uid.trim() : null;

    const expectedToken = sessionTokenByClientId.get(clientId);
    if (!expectedToken || !sessionToken) {
      res.status(401).json({ ok: false, code: 'INVALID_SESSION', message: 'Active multiplayer session token is required.' });
      return;
    }
    const a = Buffer.from(expectedToken, 'utf8');
    const b = Buffer.from(sessionToken, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ ok: false, code: 'SESSION_MISMATCH', message: 'Session token verification failed.' });
      return;
    }

    const stats = lobbyManager.getAuthoritativePlayerMatchStats(clientId);
    if (!stats) {
      res.status(404).json({ ok: false, code: 'NO_ACTIVE_MATCH', message: 'No authoritative online match record found for this session.' });
      return;
    }

    const issued = progressionSigner.issueOnlineMatchReceipt({ ...stats, uid });
    if (!issued.ok) {
      res.status(409).json({ ok: false, code: issued.code, message: issued.message });
      return;
    }
    res.json({ ok: true, receipt: issued.receipt });
  });

  app.post('/api/progression/verify', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = progressionSigner.verifyReceiptToken(body.token);
    if (!result.valid) {
      res.status(403).json({ valid: false, code: result.code });
      return;
    }
    res.json({ valid: true, payload: result.payload });
  });

  const httpServer = http.createServer(app);

  // Real-time WebSocket server running on the exact same port 3000 HTTP server.
  // Use noServer: true so unrelated upgrade requests never collide with /ws/matchmaking.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
  });

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname === '/ws/matchmaking') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  let snapshotSeq = 0;

  wss.on('connection', (ws) => {
    const clientId = `p_${crypto.randomBytes(6).toString('hex')}`;
    const resumeToken = crypto.randomBytes(16).toString('hex');
    socketsByClientId.set(clientId, ws);
    sessionTokenByClientId.set(clientId, resumeToken);

    ws.on('error', () => {
      // Handled gracefully; 'close' triggers 10s Wi-Fi <-> 5G resume hold or cleanup.
    });

    sendToClient(clientId, {
      type: 'session:welcome',
      payload: { clientId, serverTimeMs: Date.now(), resumeToken, binaryV2: true },
    });

    ws.on('message', (rawBuf, isBinary) => {
      // Phase 4 (AND-04 / IOS-04): Fast-path 24-byte Binary v2 pose frames (~87% bandwidth savings)
      if (isBinary && Buffer.isBuffer(rawBuf)) {
        const decoded = decodePoseFrameV2(new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength));
        if (decoded) {
          lobbyManager.updatePlayerPose(clientId, decoded.pose);
        }
        return;
      }

      let msg: ClientToServerMessage;
      try {
        const text = typeof rawBuf === 'string' ? rawBuf : rawBuf.toString('utf8');
        if (text.length > 4096) return;
        msg = JSON.parse(text) as ClientToServerMessage;
      } catch {
        sendToClient(clientId, {
          type: 'error',
          payload: { code: 'INVALID_JSON', message: 'Malformed protocol frame.' },
        });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'session:resume': {
          const token = typeof msg.payload?.resumeToken === 'string' ? msg.payload.resumeToken : '';
          const res = lobbyManager.resumeHeldSession(token, clientId);
          if (res.ok) {
            sendToClient(clientId, {
              type: 'session:resumed',
              payload: { clientId, lobbyId: res.lobbyId, serverTimeMs: Date.now() },
            });
            broadcastLobby(res.lobbyId, { type: 'lobby:state', payload: res.state });
          } else {
            sendToClient(clientId, {
              type: 'error',
              payload: { code: res.code, message: 'Session resume window expired.' },
            });
          }
          break;
        }
        case 'ping': {
          const clientTimeMs =
            typeof msg.payload?.clientTimeMs === 'number' && Number.isFinite(msg.payload.clientTimeMs)
              ? msg.payload.clientTimeMs
              : Date.now();
          sendToClient(clientId, {
            type: 'pong',
            payload: { clientTimeMs, serverTimeMs: Date.now() },
          });
          break;
        }
        case 'lobby:quickmatch': {
          const prevLobbyId = lobbyManager.getLobbyIdForClient(clientId);
          const state = lobbyManager.quickMatch(clientId, msg.payload);
          if (prevLobbyId && prevLobbyId !== state.lobbyId) {
            const prevState = lobbyManager.getLobbySnapshot(prevLobbyId);
            if (prevState) {
              broadcastLobby(prevLobbyId, { type: 'lobby:state', payload: prevState });
            }
          }
          broadcastLobby(state.lobbyId, { type: 'lobby:state', payload: state });
          break;
        }
        case 'lobby:join': {
          const prevLobbyId = lobbyManager.getLobbyIdForClient(clientId);
          const targetLobbyId = typeof msg.payload?.lobbyId === 'string' ? msg.payload.lobbyId : '';
          const res = lobbyManager.joinLobbyById(clientId, targetLobbyId, msg.payload);
          if (!res.ok) {
            sendToClient(clientId, { type: 'error', payload: { code: res.code, message: res.message } });
          } else {
            if (prevLobbyId && prevLobbyId !== res.state.lobbyId) {
              const prevState = lobbyManager.getLobbySnapshot(prevLobbyId);
              if (prevState) {
                broadcastLobby(prevLobbyId, { type: 'lobby:state', payload: prevState });
              }
            }
            broadcastLobby(res.state.lobbyId, { type: 'lobby:state', payload: res.state });
          }
          break;
        }
        case 'lobby:leave': {
          const left = lobbyManager.leaveLobby(clientId);
          sendToClient(clientId, { type: 'lobby:left' });
          if (left?.remainingState) {
            broadcastLobby(left.lobbyId, { type: 'lobby:state', payload: left.remainingState });
          } else if (left && cluster.adapter.mode === 'redis-rest') {
            void cluster.adapter.removeLobbySummary(left.lobbyId);
          }
          break;
        }
        case 'lobby:ready': {
          const state = lobbyManager.setPlayerReady(clientId, Boolean(msg.payload?.ready));
          if (state) {
            broadcastLobby(state.lobbyId, { type: 'lobby:state', payload: state });
          }
          break;
        }
        case 'lobby:start': {
          const state = lobbyManager.startMatch(clientId);
          if (state) {
            broadcastLobby(state.lobbyId, { type: 'lobby:state', payload: state });
          }
          break;
        }
        case 'lobby:chat': {
          const chatRes = lobbyManager.addChatMessage(clientId, msg.payload?.text);
          if (chatRes) {
            broadcastLobby(chatRes.lobbyId, { type: 'lobby:chat', payload: chatRes.entry });
          }
          break;
        }
        case 'player:pose': {
          lobbyManager.updatePlayerPose(clientId, msg.payload ?? {});
          break;
        }
        case 'player:fire': {
          const fireRes = lobbyManager.recordPlayerFire(clientId, msg.payload?.weaponId);
          if (fireRes) {
            broadcastLobby(
              fireRes.lobbyId,
              {
                type: 'combat:fire',
                payload: {
                  shooterId: fireRes.shooterId,
                  weaponId: fireRes.weaponId,
                  fireSeq: fireRes.fireSeq,
                },
              },
              clientId
            );
          }
          break;
        }
        case 'player:hit': {
          const targetId = typeof msg.payload?.targetId === 'string' ? msg.payload.targetId : '';
          const rawAim = msg.payload?.aimDir;
          const aimDir =
            rawAim &&
            typeof rawAim === 'object' &&
            typeof rawAim.x === 'number' &&
            typeof rawAim.y === 'number' &&
            typeof rawAim.z === 'number'
              ? { x: rawAim.x, y: rawAim.y, z: rawAim.z }
              : undefined;
          const clientRttMs =
            typeof msg.payload?.clientRttMs === 'number' ? msg.payload.clientRttMs : undefined;

          const hit = lobbyManager.processHitClaim(
            clientId,
            targetId,
            msg.payload?.weaponId,
            { aimDir, clientRttMs }
          );
          if (hit) {
            broadcastLobby(hit.lobbyId, {
              type: 'combat:hit',
              payload: {
                attackerId: hit.attackerId,
                targetId: hit.targetId,
                damage: hit.damage,
                remainingHp: hit.remainingHp,
                remainingArmor: hit.remainingArmor,
                isHeadshot: hit.isHeadshot,
                wallbanged: hit.wallbanged,
              },
            });
            if (hit.eliminated) {
              broadcastLobby(hit.lobbyId, {
                type: 'combat:elim',
                payload: {
                  attackerId: hit.attackerId,
                  attackerCallsign: hit.attackerCallsign,
                  targetId: hit.targetId,
                  targetCallsign: hit.targetCallsign,
                  weaponId: hit.weaponId,
                  isHeadshot: hit.isHeadshot,
                  fedaiScore: hit.fedaiScore,
                  hostileScore: hit.hostileScore,
                },
              });
            }
            if (hit.matchCompleted) {
              const allStats = lobbyManager.getAuthoritativeLobbyMatchStats(hit.lobbyId);
              for (const st of allStats) {
                const issued = progressionSigner.issueOnlineMatchReceipt(st);
                if (issued.ok) {
                  sendToClient(st.playerId, {
                    type: 'match:settled',
                    payload: {
                      matchId: issued.receipt.payload.matchId,
                      lobbyId: issued.receipt.payload.lobbyId,
                      mode: issued.receipt.payload.mode,
                      victory: issued.receipt.payload.victory,
                      kills: issued.receipt.payload.kills,
                      headshots: issued.receipt.payload.headshots,
                      deaths: issued.receipt.payload.deaths,
                      xpAward: issued.receipt.payload.xpAward,
                      rpDelta: issued.receipt.payload.rpDelta,
                      receiptToken: issued.receipt.token,
                      issuedAtMs: issued.receipt.payload.issuedAtMs,
                      expiresAtMs: issued.receipt.payload.expiresAtMs,
                    },
                  });
                }
              }
            }
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      socketsByClientId.delete(clientId);
      sessionTokenByClientId.delete(clientId);
      const heldLobbyId = lobbyManager.getLobbyIdForClient(clientId);
      // Hold mobile/web player slot for 10s so Wi-Fi <-> 5G handoff reconnects seamlessly
      if (lobbyManager.holdClientForResume(clientId, resumeToken)) {
        if (heldLobbyId && cluster.adapter.mode === 'redis-rest') {
          void cluster.adapter.storeHeldSession(resumeToken, {
            lobbyId: heldLobbyId,
            nodeId: cluster.nodeId,
            oldClientId: clientId,
            expiresAtMs: Date.now() + 10_000,
          });
        }
      } else {
        const left = lobbyManager.leaveLobby(clientId);
        if (left?.remainingState) {
          broadcastLobby(left.lobbyId, { type: 'lobby:state', payload: left.remainingState });
        } else if (left && cluster.adapter.mode === 'redis-rest') {
          void cluster.adapter.removeLobbySummary(left.lobbyId);
        }
      }
    });
  });

  // Authoritative 20Hz simulation snapshot, respawn & resume-grace sweep for active multiplayer lobbies
  setInterval(() => {
    const nowMs = Date.now();
    const expired = lobbyManager.sweepExpiredReservations(nowMs);
    for (const left of expired) {
      if (left.remainingState) {
        broadcastLobby(left.lobbyId, { type: 'lobby:state', payload: left.remainingState });
      } else if (cluster.adapter.mode === 'redis-rest') {
        void cluster.adapter.removeLobbySummary(left.lobbyId);
      }
    }

    const respawns = lobbyManager.tickRespawns(nowMs);
    for (const ev of respawns) {
      broadcastLobby(ev.lobbyId, {
        type: 'combat:respawn',
        payload: {
          playerId: ev.playerId,
          x: ev.x,
          y: ev.y,
          z: ev.z,
          hp: ev.hp,
          armor: ev.armor,
        },
      });
    }

    const activeIds = lobbyManager.getActiveMatchLobbyIds();
    snapshotSeq += 1;
    for (const lobbyId of activeIds) {
      const snap = lobbyManager.getLobbySnapshot(lobbyId);
      if (!snap) continue;
      broadcastLobby(lobbyId, {
        type: 'match:snapshot',
        payload: {
          lobbyId: snap.lobbyId,
          players: snap.players,
          fedaiScore: snap.fedaiScore,
          hostileScore: snap.hostileScore,
          serverTimeMs: nowMs,
          seq: snapshotSeq,
        },
      });
    }
  }, 50);

  // Periodic cluster heartbeat, distributed lobby directory sync & matchmaking queue sweep (5s)
  setInterval(() => {
    const nowMs = Date.now();
    matchmakingService.matchTick(nowMs);
    const localLobbies = lobbyManager.listPublicLobbies();
    void cluster.adapter.publishNodeHeartbeat({
      nodeId: cluster.nodeId,
      region: cluster.region,
      onlinePlayers: lobbyManager.getOnlinePlayerCount(),
      lobbyCount: localLobbies.length,
      queueDepth: matchmakingService.getQueueDepth(),
      updatedAtMs: nowMs,
    });
    if (cluster.adapter.mode === 'redis-rest') {
      for (const lobby of localLobbies) {
        void cluster.adapter.publishLobbySummary(lobby);
      }
    }
  }, 5000);

  if (!IS_PROD) {
    // HMR/WebSocket is disabled in preview middleware mode; serve a clean zero-WebSocket
    // /@vite/client shim so CSS injection (updateStyle/removeStyle) works with 0 console errors.
    const viteClientShim = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = url.slice(pathname.length).replace(/#.*$/, '');
  const hash = url.slice(pathname.length + search.length);
  return pathname + (search ? search + '&' : '?') + queryToInject + hash;
}
export class ErrorOverlay extends HTMLElement {}
`;
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(viteClientShim);
    });

    // Prevent stale HTTP cache or Service Worker caches from trapping AI Studio preview reloads.
    // Only clears "cache" (never "storage" or "cookies"), so user career & auth stay intact.
    app.use((req, res, next) => {
      if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Clear-Site-Data', '"cache"');
      }
      next();
    });

    // Self-unregistering kill-switch for any stale Service Worker (/dev-sw.js or /sw.js) in dev preview.
    // Claims clients BEFORE unregistering so trapped preview iframes automatically reload to fresh HTML.
    const swKillSwitch = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try { await self.clients.claim(); } catch {}
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {}
    let clients = [];
    try {
      clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    } catch {}
    try { await self.registration.unregister(); } catch {}
    for (const client of clients) {
      try { await client.navigate(client.url); } catch {}
    }
  })());
});`;
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Service-Worker-Allowed', '/');
      res.send(swKillSwitch);
    });

    // If an old cached HTML requests /registerSW.js in dev preview, unregister stale SWs and reload cleanly.
    const devRegisterSwCleaner = `(function(){
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.getRegistrations().then(function(regs){
    if (!regs || !regs.length) return;
    return Promise.all(regs.map(function(r){ return r.unregister(); }))
      .then(function(){
        return ('caches' in window)
          ? caches.keys().then(function(ks){ return Promise.all(ks.map(function(k){ return caches.delete(k); })); })
          : undefined;
      })
      .then(function(){
        if (!sessionStorage.getItem('__st_sw_cleaned__')) {
          sessionStorage.setItem('__st_sw_cleaned__', '1');
          window.location.reload();
        }
      });
  }).catch(function(){});
})();`;
    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.send(devRegisterSwCleaner);
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        id: '/',
        name: "Tonyukuk'un Fedaileri — Sentinels of Tonyukuk",
        short_name: 'Tonyukuk',
        description:
          '2038 Eurasian Neo-Göktürk 3D tactical shooter with mobile touch/gyro controls, 4 modes, 6 operators, and 5-slot Gunsmith.',
        theme_color: '#080B0F',
        background_color: '#080B0F',
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Sentinels Server] Listening on http://0.0.0.0:${PORT} (ws: /ws/matchmaking, region: ${cluster.region}, adapter: ${cluster.adapter.mode})`
    );
  });
}

startServer().catch((err) => {
  console.error('[Sentinels Server] Failed to boot:', err);
  process.exit(1);
});
