import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MatchmakingService,
  computeSkillTolerance,
  sanitizeMatchmakingTicketRequest,
} from './matchmakingService';

describe('MatchmakingService (region-aware SBMM)', () => {
  it('expands RP skill tolerance over wait time up to max cap', () => {
    assert.equal(computeSkillTolerance(0), 120);
    assert.equal(computeSkillTolerance(5_000), 200);
    assert.equal(computeSkillTolerance(15_000), 360);
    assert.equal(computeSkillTolerance(120_000), 600);
  });

  it('sanitizes invalid matchmaking ticket inputs safely', () => {
    const req = sanitizeMatchmakingTicketRequest(
      {
        mode: 'invalid_mode',
        region: 'dubai',
        callsign: '  <script>x</script>  ',
        platform: 'unknown',
        rankedPoints: 999999,
      },
      'eu-central'
    );
    assert.equal(req.mode, 'raid_6v6');
    assert.equal(req.region, 'me-dubai');
    assert.equal(req.rankedPoints, 9999);
    assert.equal(req.platform, 'web');
  });

  it('matches compatible same-region players immediately and isolates wide RP gaps initially', () => {
    const mm = new MatchmakingService('eu-central');
    const t1 = mm.enqueue(
      { mode: 'otuken_5v5', region: 'tr-istanbul', callsign: 'ALP-1', rankedPoints: 1200 },
      1_000
    );
    assert.equal(t1.status, 'queued');

    const far = mm.enqueue(
      { mode: 'otuken_5v5', region: 'tr-istanbul', callsign: 'ALP-2', rankedPoints: 1550 },
      1_500
    );
    assert.equal(far.status, 'queued');

    const close = mm.enqueue(
      { mode: 'otuken_5v5', region: 'tr-istanbul', callsign: 'ALP-3', rankedPoints: 1280 },
      2_000
    );
    assert.equal(close.status, 'matched');
    assert.equal(close.matchedRegion, 'tr-istanbul');

    assert.equal(mm.getTicket(t1.ticketId, 2_000)?.status, 'matched');
    assert.equal(mm.getTicket(far.ticketId, 2_000)?.status, 'queued');
  });

  it('falls back to cross-region matching after 15s wait', () => {
    const mm = new MatchmakingService('eu-central');
    const eu = mm.enqueue(
      { mode: 'raid_6v6', region: 'eu-central', callsign: 'EU-1', rankedPoints: 1100 },
      1_000
    );
    const tr = mm.enqueue(
      { mode: 'raid_6v6', region: 'tr-istanbul', callsign: 'TR-1', rankedPoints: 1150 },
      2_000
    );

    // Before 15s wait, players stay isolated in their preferred regions
    assert.equal(mm.matchTick(10_000).length, 0);
    assert.equal(mm.getTicket(eu.ticketId, 10_000)?.status, 'queued');

    // After 15s wait, cross-region match forms cleanly
    const matches = mm.matchTick(17_000);
    assert.equal(matches.length, 1);
    assert.equal(mm.getTicket(eu.ticketId, 17_000)?.status, 'matched');
    assert.equal(mm.getTicket(tr.ticketId, 17_000)?.status, 'matched');
  });

  it('supports ticket cancellation and TTL expiry', () => {
    const mm = new MatchmakingService('eu-central');
    const t = mm.enqueue({ mode: 'steppe_br', region: 'eu-central', rankedPoints: 1000 }, 1_000);
    assert.equal(mm.cancelTicket(t.ticketId)?.status, 'cancelled');
    assert.equal(mm.getQueueDepth(), 0);

    const t2 = mm.enqueue({ mode: 'steppe_br', region: 'eu-central', rankedPoints: 1000 }, 1_000);
    assert.equal(mm.getTicket(t2.ticketId, 130_000)?.status, 'expired');
    assert.equal(mm.getTicket(t2.ticketId, 200_000), null);
  });
});
