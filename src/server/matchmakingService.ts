import crypto from 'node:crypto';
import type { GameModeId } from '../game/types';
import {
  clampFinite,
  sanitizeCallsign,
  sanitizeClientPlatform,
  sanitizeModeId,
  type ClientPlatform,
} from '../game/multiplayerProtocol';
import { resolveServerRegion, type ServerRegionId } from './clusterCoordinator';

export type MatchTicketStatus = 'queued' | 'matched' | 'cancelled' | 'expired';

export interface MatchmakingTicketRequest {
  mode: GameModeId;
  region: ServerRegionId;
  callsign: string;
  platform: ClientPlatform;
  rankedPoints: number;
}

export interface MatchmakingTicket {
  ticketId: string;
  status: MatchTicketStatus;
  mode: GameModeId;
  region: ServerRegionId;
  matchedRegion?: ServerRegionId;
  matchId?: string;
  callsign: string;
  platform: ClientPlatform;
  rankedPoints: number;
  enqueuedAtMs: number;
  expiresAtMs: number;
  partySize: number;
  toleranceRp: number;
  estimatedWaitSec: number;
}

const MAX_TICKETS = 4096;
const TICKET_TTL_MS = 120_000;
const BASE_RP_TOLERANCE = 120;
const EXPAND_RP_PER_5S = 80;
const MAX_RP_TOLERANCE = 600;
const CROSS_REGION_FALLBACK_MS = 15_000;

const MODE_MIN_MATCH_SIZE: Record<GameModeId, number> = {
  otuken_5v5: 2,
  raid_6v6: 2,
  steppe_br: 2,
  caravan_extraction: 2,
};

export function sanitizeMatchmakingTicketRequest(
  raw: unknown,
  defaultRegion: ServerRegionId
): MatchmakingTicketRequest {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    mode: sanitizeModeId(obj.mode),
    region: typeof obj.region === 'string' && obj.region.trim() ? resolveServerRegion(obj.region) : defaultRegion,
    callsign: sanitizeCallsign(obj.callsign, 'FEDAI-01'),
    platform: sanitizeClientPlatform(obj.platform),
    rankedPoints: Math.round(clampFinite(obj.rankedPoints, 0, 9999, 1000)),
  };
}

export function computeSkillTolerance(waitMs: number): number {
  const steps = Math.floor(Math.max(0, waitMs) / 5000);
  return Math.min(MAX_RP_TOLERANCE, BASE_RP_TOLERANCE + steps * EXPAND_RP_PER_5S);
}

/**
 * Region-aware Skill-Based Matchmaking (SBMM) ticket queue.
 * Pairs queued players inside the same mode & preferred region using an expanding
 * RP tolerance window, falling back to cross-region matching after 15s wait.
 */
export class MatchmakingService {
  private readonly tickets = new Map<string, MatchmakingTicket>();
  private seq = 100;

  constructor(private readonly defaultRegion: ServerRegionId = 'eu-central') {}

  enqueue(rawReq: unknown, nowMs = Date.now()): MatchmakingTicket {
    this.pruneExpired(nowMs);
    if (this.tickets.size >= MAX_TICKETS) {
      const oldestKey = this.tickets.keys().next().value;
      if (oldestKey) this.tickets.delete(oldestKey);
    }

    const req = sanitizeMatchmakingTicketRequest(rawReq, this.defaultRegion);
    const ticketId = `mm_${crypto.randomBytes(8).toString('hex')}`;
    const ticket: MatchmakingTicket = {
      ticketId,
      status: 'queued',
      mode: req.mode,
      region: req.region,
      callsign: req.callsign,
      platform: req.platform,
      rankedPoints: req.rankedPoints,
      enqueuedAtMs: nowMs,
      expiresAtMs: nowMs + TICKET_TTL_MS,
      partySize: 1,
      toleranceRp: BASE_RP_TOLERANCE,
      estimatedWaitSec: this.estimateWaitSec(req.mode, req.region),
    };
    this.tickets.set(ticketId, ticket);
    this.matchTick(nowMs);
    return { ...ticket };
  }

  getTicket(ticketId: string, nowMs = Date.now()): MatchmakingTicket | null {
    this.pruneExpired(nowMs);
    const t = this.tickets.get(ticketId);
    if (!t) return null;
    if (t.status === 'queued') {
      t.toleranceRp = computeSkillTolerance(nowMs - t.enqueuedAtMs);
    }
    return { ...t };
  }

  cancelTicket(ticketId: string): MatchmakingTicket | null {
    const t = this.tickets.get(ticketId);
    if (!t) return null;
    if (t.status === 'queued') {
      t.status = 'cancelled';
    }
    return { ...t };
  }

  pruneExpired(nowMs = Date.now()): void {
    for (const [id, t] of this.tickets.entries()) {
      if (t.expiresAtMs <= nowMs) {
        if (t.status === 'queued') {
          t.status = 'expired';
        }
        // Evict completed/expired tickets older than 30s past expiry
        if (nowMs - t.expiresAtMs > 30_000) {
          this.tickets.delete(id);
        }
      }
    }
  }

  matchTick(nowMs = Date.now()): Array<{ matchId: string; mode: GameModeId; region: ServerRegionId; ticketIds: string[] }> {
    this.pruneExpired(nowMs);
    const created: Array<{ matchId: string; mode: GameModeId; region: ServerRegionId; ticketIds: string[] }> = [];

    const queuedByMode = new Map<GameModeId, MatchmakingTicket[]>();
    for (const t of this.tickets.values()) {
      if (t.status !== 'queued') continue;
      t.toleranceRp = computeSkillTolerance(nowMs - t.enqueuedAtMs);
      let list = queuedByMode.get(t.mode);
      if (!list) {
        list = [];
        queuedByMode.set(t.mode, list);
      }
      list.push(t);
    }

    for (const [mode, list] of queuedByMode.entries()) {
      list.sort((a, b) => a.enqueuedAtMs - b.enqueuedAtMs);
      const consumed = new Set<string>();
      const minSize = MODE_MIN_MATCH_SIZE[mode];

      for (let i = 0; i < list.length; i++) {
        const anchor = list[i];
        if (consumed.has(anchor.ticketId)) continue;
        const anchorWait = nowMs - anchor.enqueuedAtMs;
        const allowCrossRegion = anchorWait >= CROSS_REGION_FALLBACK_MS;

        const candidates: MatchmakingTicket[] = [anchor];
        for (let j = i + 1; j < list.length; j++) {
          const other = list[j];
          if (consumed.has(other.ticketId)) continue;
          const otherWait = nowMs - other.enqueuedAtMs;
          const sameRegion = other.region === anchor.region;
          if (!sameRegion && !allowCrossRegion && otherWait < CROSS_REGION_FALLBACK_MS) {
            continue;
          }
          const rpGap = Math.abs(other.rankedPoints - anchor.rankedPoints);
          const allowedGap = Math.max(anchor.toleranceRp, other.toleranceRp);
          if (rpGap <= allowedGap) {
            candidates.push(other);
          }
        }

        if (candidates.length >= minSize) {
          this.seq += 1;
          const matchId = `${mode.toUpperCase()}-${anchor.region.toUpperCase()}-${this.seq}`;
          const ids: string[] = [];
          for (const c of candidates) {
            c.status = 'matched';
            c.matchId = matchId;
            c.matchedRegion = anchor.region;
            c.partySize = candidates.length;
            consumed.add(c.ticketId);
            ids.push(c.ticketId);
          }
          created.push({ matchId, mode, region: anchor.region, ticketIds: ids });
        }
      }
    }

    return created;
  }

  getQueueDepth(): number {
    let count = 0;
    for (const t of this.tickets.values()) {
      if (t.status === 'queued') count += 1;
    }
    return count;
  }

  getStats(): { queued: number; matched: number; byRegion: Record<string, number> } {
    let queued = 0;
    let matched = 0;
    const byRegion: Record<string, number> = {};
    for (const t of this.tickets.values()) {
      if (t.status === 'queued') {
        queued += 1;
        byRegion[t.region] = (byRegion[t.region] ?? 0) + 1;
      } else if (t.status === 'matched') {
        matched += 1;
      }
    }
    return { queued, matched, byRegion };
  }

  private estimateWaitSec(mode: GameModeId, region: ServerRegionId): number {
    let sameQueued = 0;
    for (const t of this.tickets.values()) {
      if (t.status === 'queued' && t.mode === mode && t.region === region) {
        sameQueued += 1;
      }
    }
    return sameQueued >= 1 ? 3 : 12;
  }
}
