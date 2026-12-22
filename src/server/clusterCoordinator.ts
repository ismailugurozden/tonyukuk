import crypto from 'node:crypto';
import type { PublicLobbySummary } from '../game/multiplayerProtocol';

export type ServerRegionId =
  | 'eu-central'
  | 'tr-istanbul'
  | 'me-dubai'
  | 'us-east'
  | 'ap-southeast';

export interface ServerRegionSpec {
  id: ServerRegionId;
  label: string;
  cloudRegion: string;
  targetPingMs: number;
}

export const SERVER_REGIONS: readonly ServerRegionSpec[] = [
  { id: 'eu-central', label: 'Avrupa (Frankfurt)', cloudRegion: 'europe-west3', targetPingMs: 38 },
  { id: 'tr-istanbul', label: 'Türkiye (İstanbul)', cloudRegion: 'eu-south-tr1', targetPingMs: 14 },
  { id: 'me-dubai', label: 'Orta Doğu (Dubai)', cloudRegion: 'me-central1', targetPingMs: 58 },
  { id: 'us-east', label: 'Kuzey Amerika (Doğu)', cloudRegion: 'us-east1', targetPingMs: 118 },
  { id: 'ap-southeast', label: 'Asya-Pasifik (Singapur)', cloudRegion: 'asia-southeast1', targetPingMs: 145 },
] as const;

const REGION_ID_SET = new Set<ServerRegionId>(SERVER_REGIONS.map((r) => r.id));

export function resolveServerRegion(raw?: string): ServerRegionId {
  const val = (raw ?? '').trim().toLowerCase();
  if (REGION_ID_SET.has(val as ServerRegionId)) return val as ServerRegionId;
  if (val.includes('istanbul') || val === 'tr') return 'tr-istanbul';
  if (val.includes('me-') || val.includes('dubai')) return 'me-dubai';
  if (val.includes('us-') || val.includes('america')) return 'us-east';
  if (val.includes('asia-') || val.includes('ap-')) return 'ap-southeast';
  return 'eu-central';
}

export interface ClusterNodeHeartbeat {
  nodeId: string;
  region: ServerRegionId;
  onlinePlayers: number;
  lobbyCount: number;
  queueDepth: number;
  updatedAtMs: number;
}

export interface HeldSessionRecord {
  lobbyId: string;
  nodeId: string;
  oldClientId: string;
  expiresAtMs: number;
}

export type ClusterAdapterMode = 'in-memory' | 'redis-rest';

export interface ClusterHealthStatus {
  mode: ClusterAdapterMode;
  healthy: boolean;
  degraded: boolean;
  latencyMs: number;
  activeNodes: number;
  error?: string;
}

export interface ClusterStateAdapter {
  readonly mode: ClusterAdapterMode;
  publishNodeHeartbeat(info: ClusterNodeHeartbeat): Promise<void>;
  listActiveNodes(nowMs?: number): Promise<ClusterNodeHeartbeat[]>;
  publishLobbySummary(summary: PublicLobbySummary): Promise<void>;
  removeLobbySummary(lobbyId: string): Promise<void>;
  listClusterLobbies(): Promise<PublicLobbySummary[]>;
  storeHeldSession(token: string, record: HeldSessionRecord): Promise<void>;
  consumeHeldSession(token: string): Promise<HeldSessionRecord | null>;
  checkHealth(): Promise<ClusterHealthStatus>;
}

const NODE_STALE_MS = 25_000;

/**
 * Default single-node adapter for local development and single-instance previews.
 */
export class InMemoryClusterAdapter implements ClusterStateAdapter {
  readonly mode: ClusterAdapterMode = 'in-memory';
  private nodes = new Map<string, ClusterNodeHeartbeat>();
  private lobbies = new Map<string, PublicLobbySummary>();
  private held = new Map<string, HeldSessionRecord>();

  async publishNodeHeartbeat(info: ClusterNodeHeartbeat): Promise<void> {
    this.nodes.set(info.nodeId, info);
  }

  async listActiveNodes(nowMs = Date.now()): Promise<ClusterNodeHeartbeat[]> {
    const active: ClusterNodeHeartbeat[] = [];
    for (const [id, node] of this.nodes.entries()) {
      if (nowMs - node.updatedAtMs > NODE_STALE_MS) {
        this.nodes.delete(id);
        continue;
      }
      active.push(node);
    }
    return active;
  }

  async publishLobbySummary(summary: PublicLobbySummary): Promise<void> {
    this.lobbies.set(summary.lobbyId, summary);
  }

  async removeLobbySummary(lobbyId: string): Promise<void> {
    this.lobbies.delete(lobbyId);
  }

  async listClusterLobbies(): Promise<PublicLobbySummary[]> {
    return Array.from(this.lobbies.values());
  }

  async storeHeldSession(token: string, record: HeldSessionRecord): Promise<void> {
    this.held.set(token, record);
  }

  async consumeHeldSession(token: string): Promise<HeldSessionRecord | null> {
    const rec = this.held.get(token) ?? null;
    if (rec) this.held.delete(token);
    return rec;
  }

  async checkHealth(): Promise<ClusterHealthStatus> {
    const nodes = await this.listActiveNodes();
    return {
      mode: this.mode,
      healthy: true,
      degraded: false,
      latencyMs: 0,
      activeNodes: Math.max(1, nodes.length),
    };
  }
}

/**
 * Validates that an external Redis REST endpoint uses HTTPS and does not target
 * loopback, private RFC1918, or cloud link-local metadata addresses.
 */
export function isSafeRedisRestUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const rawHost = parsed.hostname.toLowerCase();
    const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1' || host === '::') {
      return false;
    }
    if (host.endsWith('.local') || host.endsWith('.internal') || host === 'metadata.google.internal') {
      return false;
    }
    // Block IPv6 private, link-local, unique-local, and IPv4-mapped loopback/private literals
    if (
      host.includes(':') &&
      (host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('fe80') ||
        host.startsWith('::ffff:'))
    ) {
      return false;
    }
    if (host.startsWith('127.') || host.startsWith('10.') || host.startsWith('169.254.')) {
      return false;
    }
    if (host.startsWith('192.168.')) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Zero-dependency HTTPS REST Redis adapter (Upstash / compatible REST gateways)
 * for multi-instance lobby directory, session resume handoff, and region heartbeats.
 * Automatically degrades cleanly to an internal in-memory mirror if upstream times out.
 */
export class RedisRestClusterAdapter implements ClusterStateAdapter {
  readonly mode: ClusterAdapterMode = 'redis-rest';
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fallback = new InMemoryClusterAdapter();
  private lastDegraded = false;
  private lastError: string | undefined;

  constructor(
    baseUrl: string,
    token: string,
    private readonly timeoutMs = 2200,
    private readonly fetchFn: typeof fetch = fetch
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async runCommand<T = unknown>(args: Array<string | number>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await this.fetchFn(this.baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(args),
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as { result?: T; error?: string };
      if (data.error) throw new Error(data.error);
      this.lastDegraded = false;
      this.lastError = undefined;
      return data.result as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async publishNodeHeartbeat(info: ClusterNodeHeartbeat): Promise<void> {
    await this.fallback.publishNodeHeartbeat(info);
    try {
      await this.runCommand(['HSET', 'st:nodes', info.nodeId, JSON.stringify(info)]);
      await this.runCommand(['EXPIRE', 'st:nodes', 60]);
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
  }

  async listActiveNodes(nowMs = Date.now()): Promise<ClusterNodeHeartbeat[]> {
    try {
      const flat = await this.runCommand<string[]>(['HGETALL', 'st:nodes']);
      if (Array.isArray(flat) && flat.length >= 2) {
        const result: ClusterNodeHeartbeat[] = [];
        for (let i = 1; i < flat.length; i += 2) {
          try {
            const parsed = JSON.parse(flat[i]) as ClusterNodeHeartbeat;
            if (parsed && nowMs - parsed.updatedAtMs <= NODE_STALE_MS) {
              result.push(parsed);
            }
          } catch {
            // Skip malformed entry
          }
        }
        if (result.length > 0) return result;
      }
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
    return this.fallback.listActiveNodes(nowMs);
  }

  async publishLobbySummary(summary: PublicLobbySummary): Promise<void> {
    await this.fallback.publishLobbySummary(summary);
    try {
      await this.runCommand(['HSET', 'st:lobbies', summary.lobbyId, JSON.stringify(summary)]);
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
  }

  async removeLobbySummary(lobbyId: string): Promise<void> {
    await this.fallback.removeLobbySummary(lobbyId);
    try {
      await this.runCommand(['HDEL', 'st:lobbies', lobbyId]);
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
  }

  async listClusterLobbies(): Promise<PublicLobbySummary[]> {
    try {
      const flat = await this.runCommand<string[]>(['HGETALL', 'st:lobbies']);
      if (Array.isArray(flat)) {
        const list: PublicLobbySummary[] = [];
        for (let i = 1; i < flat.length; i += 2) {
          try {
            const parsed = JSON.parse(flat[i]) as PublicLobbySummary;
            if (parsed?.lobbyId) list.push(parsed);
          } catch {
            // Skip malformed entry
          }
        }
        return list;
      }
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
    return this.fallback.listClusterLobbies();
  }

  async storeHeldSession(token: string, record: HeldSessionRecord): Promise<void> {
    await this.fallback.storeHeldSession(token, record);
    try {
      const ttlSec = Math.max(5, Math.ceil((record.expiresAtMs - Date.now()) / 1000));
      await this.runCommand(['SET', `st:resume:${token}`, JSON.stringify(record), 'EX', ttlSec]);
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
    }
  }

  async consumeHeldSession(token: string): Promise<HeldSessionRecord | null> {
    const local = await this.fallback.consumeHeldSession(token);
    if (local) {
      // Best-effort remove distributed copy
      this.runCommand(['DEL', `st:resume:${token}`]).catch(() => {});
      return local;
    }
    try {
      const raw = await this.runCommand<string | null>(['GET', `st:resume:${token}`]);
      if (!raw) return null;
      await this.runCommand(['DEL', `st:resume:${token}`]);
      return JSON.parse(raw) as HeldSessionRecord;
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
      return null;
    }
  }

  async checkHealth(): Promise<ClusterHealthStatus> {
    const t0 = Date.now();
    try {
      await this.runCommand(['PING']);
      const nodes = await this.listActiveNodes();
      return {
        mode: this.mode,
        healthy: true,
        degraded: this.lastDegraded,
        latencyMs: Date.now() - t0,
        activeNodes: Math.max(1, nodes.length),
      };
    } catch (err) {
      this.lastDegraded = true;
      this.lastError = err instanceof Error ? err.message : 'redis_unreachable';
      return {
        mode: this.mode,
        healthy: false,
        degraded: true,
        latencyMs: Date.now() - t0,
        activeNodes: 1,
        error: this.lastError,
      };
    }
  }
}

export interface ClusterConfig {
  nodeId: string;
  region: ServerRegionId;
  adapter: ClusterStateAdapter;
}

export function createClusterCoordinatorFromEnv(
  env: NodeJS.ProcessEnv = process.env
): ClusterConfig {
  const region = resolveServerRegion(env.SERVER_REGION ?? env.REGION);
  const rawNodeId = env.NODE_ID?.trim();
  const nodeId =
    rawNodeId && /^[a-zA-Z0-9_\-]{3,48}$/.test(rawNodeId)
      ? rawNodeId
      : `${region}-${crypto.randomBytes(4).toString('hex')}`;

  const redisUrl = env.CLUSTER_REDIS_REST_URL?.trim() ?? '';
  const redisToken = env.CLUSTER_REDIS_REST_TOKEN?.trim() ?? '';

  if (redisUrl && redisToken && isSafeRedisRestUrl(redisUrl)) {
    return {
      nodeId,
      region,
      adapter: new RedisRestClusterAdapter(redisUrl, redisToken),
    };
  }

  return {
    nodeId,
    region,
    adapter: new InMemoryClusterAdapter(),
  };
}
