import crypto from 'node:crypto';
import type { GameModeId } from '../game/types';
import { computeRankedDelta } from '../game/rankedLeague';
import { sanitizeModeId } from '../game/multiplayerProtocol';

export interface SignedProgressionPayload {
  v: 1;
  matchId: string;
  lobbyId: string;
  playerId: string;
  uid: string | null;
  mode: GameModeId;
  isOnlineMatch: true;
  victory: boolean;
  kills: number;
  headshots: number;
  deaths: number;
  xpAward: number;
  rpDelta: number;
  issuedAtMs: number;
  expiresAtMs: number;
  nonce: string;
}

export interface SignedProgressionReceipt {
  payload: SignedProgressionPayload;
  token: string;
}

export interface AuthoritativePlayerMatchStats {
  matchId: string;
  lobbyId: string;
  playerId: string;
  uid?: string | null;
  mode: GameModeId;
  victory: boolean;
  kills: number;
  headshots: number;
  deaths: number;
}

const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SETTLED_KEYS = 4096;
const MAX_XP_PER_MATCH = 3500;
const MAX_RP_GAIN_PER_MATCH = 100;
const MAX_RP_LOSS_PER_MATCH = 60;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Server-authoritative competitive progression signer.
 * Computes XP and Ranked Points strictly from server-recorded combat statistics
 * and signs single-use HMAC-SHA256 receipts so clients cannot forge or replay awards.
 */
export class ProgressionSignerService {
  private readonly secret: Buffer;
  private readonly settledKeys = new Map<string, number>();

  constructor(secretOverride?: string) {
    const raw = secretOverride ?? process.env.PROGRESSION_SIGNING_SECRET?.trim();
    this.secret = raw && raw.length >= 16 ? Buffer.from(raw, 'utf8') : crypto.randomBytes(32);
  }

  /**
   * Computes deterministic authoritative XP & RP for a server-verified online PvP match
   * and issues an HMAC-SHA256 signed receipt at most once per (matchId, playerId).
   */
  issueOnlineMatchReceipt(
    stats: AuthoritativePlayerMatchStats,
    nowMs = Date.now()
  ): { ok: true; receipt: SignedProgressionReceipt } | { ok: false; code: string; message: string } {
    const key = `${stats.matchId}:${stats.playerId}`;
    if (this.settledKeys.has(key)) {
      return {
        ok: false,
        code: 'MATCH_ALREADY_SETTLED',
        message: 'Progression award for this match and player has already been issued.',
      };
    }

    if (this.settledKeys.size >= MAX_SETTLED_KEYS) {
      const oldest = this.settledKeys.keys().next().value;
      if (oldest) this.settledKeys.delete(oldest);
    }
    this.settledKeys.set(key, nowMs);

    const kills = Math.max(0, Math.min(40, Math.floor(stats.kills)));
    const headshots = Math.max(0, Math.min(kills, Math.floor(stats.headshots)));
    const deaths = Math.max(0, Math.min(100, Math.floor(stats.deaths)));
    const mode = sanitizeModeId(stats.mode);
    const victory = Boolean(stats.victory);

    const rawXp = kills * 65 + headshots * 40 + (victory ? 250 : 75);
    const xpAward = Math.max(0, Math.min(MAX_XP_PER_MATCH, rawXp));
    const rawRp = computeRankedDelta({
      victory,
      eliminations: kills,
      headshots,
      isOnlineMatch: true,
    });
    const rpDelta = Math.max(-MAX_RP_LOSS_PER_MATCH, Math.min(MAX_RP_GAIN_PER_MATCH, rawRp));

    const cleanUid =
      typeof stats.uid === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(stats.uid.trim())
        ? stats.uid.trim()
        : null;

    const payload: SignedProgressionPayload = {
      v: 1,
      matchId: stats.matchId,
      lobbyId: stats.lobbyId,
      playerId: stats.playerId,
      uid: cleanUid,
      mode,
      isOnlineMatch: true,
      victory,
      kills,
      headshots,
      deaths,
      xpAward,
      rpDelta,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + RECEIPT_TTL_MS,
      nonce: crypto.randomBytes(12).toString('hex'),
    };

    const payloadB64 = base64UrlEncode(JSON.stringify(payload));
    const sig = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(payloadB64).digest()
    );

    return {
      ok: true,
      receipt: {
        payload,
        token: `${payloadB64}.${sig}`,
      },
    };
  }

  verifyReceiptToken(
    token: unknown,
    nowMs = Date.now()
  ): { valid: true; payload: SignedProgressionPayload } | { valid: false; code: string } {
    if (typeof token !== 'string' || !token.includes('.') || token.length > 4096) {
      return { valid: false, code: 'MALFORMED_TOKEN' };
    }
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { valid: false, code: 'MALFORMED_TOKEN' };
    }
    const [payloadB64, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', this.secret).update(payloadB64).digest()
    );
    if (!constantTimeEqual(sig, expectedSig)) {
      return { valid: false, code: 'INVALID_SIGNATURE' };
    }

    try {
      const normalized = payloadB64.replace(/-/g, '+').replace(/_/g, '/');
      const parsed = JSON.parse(Buffer.from(normalized, 'base64').toString('utf8')) as Partial<SignedProgressionPayload>;
      if (
        parsed.v !== 1 ||
        parsed.isOnlineMatch !== true ||
        typeof parsed.matchId !== 'string' ||
        typeof parsed.lobbyId !== 'string' ||
        typeof parsed.playerId !== 'string' ||
        typeof parsed.xpAward !== 'number' ||
        typeof parsed.rpDelta !== 'number' ||
        typeof parsed.kills !== 'number' ||
        typeof parsed.headshots !== 'number' ||
        typeof parsed.expiresAtMs !== 'number'
      ) {
        return { valid: false, code: 'INVALID_PAYLOAD' };
      }
      if (parsed.expiresAtMs <= nowMs) {
        return { valid: false, code: 'RECEIPT_EXPIRED' };
      }
      if (
        parsed.headshots > parsed.kills ||
        parsed.xpAward < 0 ||
        parsed.xpAward > MAX_XP_PER_MATCH ||
        parsed.rpDelta < -MAX_RP_LOSS_PER_MATCH ||
        parsed.rpDelta > MAX_RP_GAIN_PER_MATCH
      ) {
        return { valid: false, code: 'INVARIANT_VIOLATION' };
      }
      return { valid: true, payload: parsed as SignedProgressionPayload };
    } catch {
      return { valid: false, code: 'INVALID_PAYLOAD' };
    }
  }
}
