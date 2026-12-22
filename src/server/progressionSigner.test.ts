import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProgressionSignerService } from './progressionSigner';

describe('ProgressionSignerService (HMAC-signed XP & Ranked Points)', () => {
  it('issues verifiable HMAC-SHA256 receipts from server-authoritative stats and blocks tampering', () => {
    const signer = new ProgressionSignerService('super-secret-progression-test-key-2038');
    const now = 1_700_000_000_000;

    const issued = signer.issueOnlineMatchReceipt(
      {
        matchId: 'm_abc123',
        lobbyId: 'OTUKEN-1001',
        playerId: 'p_1111',
        uid: 'firebase_uid_01',
        mode: 'otuken_5v5',
        victory: true,
        kills: 8,
        headshots: 3,
        deaths: 2,
      },
      now
    );

    assert.equal(issued.ok, true);
    if (!issued.ok) return;

    assert.equal(issued.receipt.payload.xpAward, 8 * 65 + 3 * 40 + 250);
    assert.ok(issued.receipt.payload.rpDelta > 0);
    assert.equal(issued.receipt.payload.isOnlineMatch, true);

    const verified = signer.verifyReceiptToken(issued.receipt.token, now + 1000);
    assert.equal(verified.valid, true);
    if (verified.valid) {
      assert.equal(verified.payload.matchId, 'm_abc123');
      assert.equal(verified.payload.uid, 'firebase_uid_01');
      assert.equal(verified.payload.xpAward, issued.receipt.payload.xpAward);
      assert.equal(verified.payload.rpDelta, issued.receipt.payload.rpDelta);
    }

    // Tampered token must fail signature check
    const [b64, sig] = issued.receipt.token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...issued.receipt.payload, xpAward: 999999, rpDelta: 9000 })
    )
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const tampered = signer.verifyReceiptToken(`${forgedPayload}.${sig}`, now + 1000);
    assert.equal(tampered.valid, false);

    // Different signing secret must reject
    const otherSigner = new ProgressionSignerService('different-server-secret-key-99999');
    assert.equal(otherSigner.verifyReceiptToken(issued.receipt.token, now + 1000).valid, false);

    // Expired receipt must fail
    const expired = signer.verifyReceiptToken(issued.receipt.token, issued.receipt.payload.expiresAtMs + 1);
    assert.equal(expired.valid, false);
    if (!expired.valid) assert.equal(expired.code, 'RECEIPT_EXPIRED');

    assert.ok(b64.length > 10);
  });

  it('prevents replay / double-claiming the same (matchId, playerId) award', () => {
    const signer = new ProgressionSignerService('replay-guard-secret-key-123456');
    const stats = {
      matchId: 'm_once',
      lobbyId: 'AKIN-1002',
      playerId: 'p_2222',
      mode: 'raid_6v6' as const,
      victory: false,
      kills: 4,
      headshots: 1,
      deaths: 5,
    };

    const first = signer.issueOnlineMatchReceipt(stats, 50_000);
    assert.equal(first.ok, true);

    const replay = signer.issueOnlineMatchReceipt(stats, 51_000);
    assert.equal(replay.ok, false);
    if (!replay.ok) {
      assert.equal(replay.code, 'MATCH_ALREADY_SETTLED');
    }
  });
});
