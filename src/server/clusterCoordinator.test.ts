import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  InMemoryClusterAdapter,
  RedisRestClusterAdapter,
  createClusterCoordinatorFromEnv,
  isSafeRedisRestUrl,
  resolveServerRegion,
} from './clusterCoordinator';
import type { PublicLobbySummary } from '../game/multiplayerProtocol';

function makeLobby(lobbyId: string, region: string): PublicLobbySummary {
  return {
    lobbyId,
    mode: 'otuken_5v5',
    region,
    avgRankedPoints: 1200,
    playerCount: 2,
    maxPlayers: 10,
    status: 'waiting',
    hostCallsign: 'FEDAI-01',
  };
}

describe('clusterCoordinator', () => {
  it('resolves known regions and aliases with eu-central fallback', () => {
    assert.equal(resolveServerRegion('tr-istanbul'), 'tr-istanbul');
    assert.equal(resolveServerRegion('TR'), 'tr-istanbul');
    assert.equal(resolveServerRegion('dubai'), 'me-dubai');
    assert.equal(resolveServerRegion('us-east1'), 'us-east');
    assert.equal(resolveServerRegion('ap-southeast'), 'ap-southeast');
    assert.equal(resolveServerRegion('unknown-zone'), 'eu-central');
    assert.equal(resolveServerRegion(undefined), 'eu-central');
  });

  it('rejects unsafe Redis REST URLs (HTTP, loopback, RFC1918, metadata, IPv6 private, credentials)', () => {
    assert.equal(isSafeRedisRestUrl('https://eu-central.upstash.io'), true);
    assert.equal(isSafeRedisRestUrl('http://eu-central.upstash.io'), false);
    assert.equal(isSafeRedisRestUrl('https://user:pass@eu-central.upstash.io'), false);
    assert.equal(isSafeRedisRestUrl('https://localhost:8443'), false);
    assert.equal(isSafeRedisRestUrl('https://127.0.0.1'), false);
    assert.equal(isSafeRedisRestUrl('https://10.0.0.5'), false);
    assert.equal(isSafeRedisRestUrl('https://169.254.169.254/latest/meta-data'), false);
    assert.equal(isSafeRedisRestUrl('https://192.168.1.10'), false);
    assert.equal(isSafeRedisRestUrl('https://172.16.0.2'), false);
    assert.equal(isSafeRedisRestUrl('https://[::1]/redis'), false);
    assert.equal(isSafeRedisRestUrl('https://[fd00::1]/redis'), false);
    assert.equal(isSafeRedisRestUrl('https://[fe80::1]/redis'), false);
    assert.equal(isSafeRedisRestUrl('https://metadata.google.internal'), false);
    assert.equal(isSafeRedisRestUrl('https://redis.internal'), false);
    assert.equal(isSafeRedisRestUrl('not-a-url'), false);
  });

  it('manages heartbeats, lobby directory, and single-use held sessions in memory', async () => {
    const adapter = new InMemoryClusterAdapter();
    await adapter.publishNodeHeartbeat({
      nodeId: 'tr-1',
      region: 'tr-istanbul',
      onlinePlayers: 4,
      lobbyCount: 1,
      queueDepth: 2,
      updatedAtMs: 10_000,
    });
    await adapter.publishNodeHeartbeat({
      nodeId: 'stale-1',
      region: 'eu-central',
      onlinePlayers: 0,
      lobbyCount: 0,
      queueDepth: 0,
      updatedAtMs: 1_000,
    });

    const active = await adapter.listActiveNodes(30_000);
    assert.equal(active.length, 1);
    assert.equal(active[0].nodeId, 'tr-1');

    await adapter.publishLobbySummary(makeLobby('LOB-1', 'tr-istanbul'));
    assert.equal((await adapter.listClusterLobbies()).length, 1);
    await adapter.removeLobbySummary('LOB-1');
    assert.equal((await adapter.listClusterLobbies()).length, 0);

    await adapter.storeHeldSession('tok_abc', {
      lobbyId: 'LOB-1',
      nodeId: 'tr-1',
      oldClientId: 'p_123',
      expiresAtMs: 50_000,
    });
    const first = await adapter.consumeHeldSession('tok_abc');
    assert.equal(first?.oldClientId, 'p_123');
    assert.equal(await adapter.consumeHeldSession('tok_abc'), null);

    const health = await adapter.checkHealth();
    assert.equal(health.healthy, true);
    assert.equal(health.mode, 'in-memory');
  });

  it('degrades gracefully to local memory when Redis REST endpoint fails', async () => {
    const failingFetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    const adapter = new RedisRestClusterAdapter(
      'https://eu-central.upstash.io',
      'test-token',
      500,
      failingFetch
    );

    const lobby = makeLobby('LOB-REDIS', 'eu-central');
    await adapter.publishLobbySummary(lobby);
    const listed = await adapter.listClusterLobbies();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].lobbyId, 'LOB-REDIS');

    const health = await adapter.checkHealth();
    assert.equal(health.healthy, false);
    assert.equal(health.degraded, true);
    assert.equal(health.mode, 'redis-rest');
  });

  it('falls back to in-memory adapter when env supplies an unsafe Redis URL', () => {
    const cfg = createClusterCoordinatorFromEnv({
      SERVER_REGION: 'tr-istanbul',
      NODE_ID: 'node_tr_01',
      CLUSTER_REDIS_REST_URL: 'http://127.0.0.1:8080',
      CLUSTER_REDIS_REST_TOKEN: 'secret',
    });
    assert.equal(cfg.region, 'tr-istanbul');
    assert.equal(cfg.nodeId, 'node_tr_01');
    assert.equal(cfg.adapter.mode, 'in-memory');

    const safeCfg = createClusterCoordinatorFromEnv({
      SERVER_REGION: 'eu-central',
      CLUSTER_REDIS_REST_URL: 'https://cluster.upstash.io',
      CLUSTER_REDIS_REST_TOKEN: 'secret',
    });
    assert.equal(safeCfg.adapter.mode, 'redis-rest');
  });
});
