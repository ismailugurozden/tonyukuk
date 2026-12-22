import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PublicLobbyManager } from '../server/lobbyManager';
import { ProgressionSignerService } from '../server/progressionSigner';
import {
  AUTHORITATIVE_WEAPON_DAMAGE,
  CALLSIGN_PATTERN,
  clampFinite,
  sanitizeCallsign,
  sanitizeChatText,
  sanitizeQuickMatchRequest,
} from './multiplayerProtocol';
import {
  computeRankedDelta,
  computeRankedLeague,
  DEFAULT_RANKED_POINTS,
  mergeGuestAndCloudCareer,
  RANKED_LEAGUE_TIERS,
  sanitizeCareerInvariants,
} from './rankedLeague';
import { applyMatchToCareer, createEmptyCareerProfile } from './careerStats';

function aimYawPitch(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number }
): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

test('PublicLobbyManager quickMatch pairs players into same open lobby with balanced teams', () => {
  const manager = new PublicLobbyManager();
  const s1 = manager.quickMatch(
    'cli-1',
    {
      mode: 'raid_6v6',
      callsign: 'Börte-01',
      operatorId: 'borte',
      weaponId: 'mpt76x',
      skinId: 'kultigin_gold',
      rankedPoints: 1450,
    },
    1000
  );
  assert.equal(s1.players.length, 1);
  assert.equal(s1.players[0].team, 'fedai');
  assert.equal(s1.hostId, 'cli-1');

  const s2 = manager.quickMatch(
    'cli-2',
    {
      mode: 'raid_6v6',
      callsign: 'Kürşad-02',
      operatorId: 'kursad',
      weaponId: 'ak38',
      skinId: 'turquoise_tamga',
      rankedPoints: 1620,
    },
    1200
  );
  assert.equal(s2.lobbyId, s1.lobbyId);
  assert.equal(s2.players.length, 2);
  const p2 = s2.players.find((p) => p.id === 'cli-2');
  assert.ok(p2);
  assert.equal(p2.team, 'hostile');

  const summaries = manager.listPublicLobbies();
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].playerCount, 2);
  assert.equal(summaries[0].hostCallsign, 'Börte-01');
  assert.equal(summaries[0].status, 'waiting');
});

test('PublicLobbyManager joinLobbyById handles valid joins and unknown rooms', () => {
  const manager = new PublicLobbyManager();
  const created = manager.quickMatch('cli-a', {
    mode: 'otuken_5v5',
    callsign: 'Almila',
    operatorId: 'almila',
    weaponId: 'kirgiz9',
    skinId: 'otuken_steel',
    rankedPoints: 1100,
  });

  const missing = manager.joinLobbyById('cli-b', 'UNKNOWN-999', {
    mode: 'otuken_5v5',
    callsign: 'Tuğrul',
    operatorId: 'tugrul',
    weaponId: 'bora338',
    skinId: 'bozkurt_obsidian',
    rankedPoints: 1200,
  });
  assert.equal(missing.ok, false);

  const joined = manager.joinLobbyById('cli-b', created.lobbyId, {
    mode: 'otuken_5v5',
    callsign: 'Tuğrul',
    operatorId: 'tugrul',
    weaponId: 'bora338',
    skinId: 'bozkurt_obsidian',
    rankedPoints: 1200,
  });
  assert.equal(joined.ok, true);
  if (joined.ok) {
    assert.equal(joined.state.players.length, 2);
  }
});

test('PublicLobbyManager authoritative PvP combat rejects self-hit/friendly-fire, computes armor/HP, scores elimination, and respawns', () => {
  const manager = new PublicLobbyManager();
  const lobby = manager.quickMatch('p1', {
    mode: 'raid_6v6',
    callsign: 'Fedai1',
    operatorId: 'borte',
    weaponId: 'bora338',
    skinId: 'kultigin_gold',
    rankedPoints: 1500,
  });
  manager.quickMatch('p2', {
    mode: 'raid_6v6',
    callsign: 'Hostile1',
    operatorId: 'kursad',
    weaponId: 'ak38',
    skinId: 'otuken_steel',
    rankedPoints: 1500,
  });
  manager.quickMatch('p3', {
    mode: 'raid_6v6',
    callsign: 'Fedai2',
    operatorId: 'tomris',
    weaponId: 'mpt76x',
    skinId: 'turquoise_tamga',
    rankedPoints: 1500,
  });

  // Cannot deal damage before match starts
  assert.equal(manager.processHitClaim('p1', 'p2', 'bora338', true, 2000), null);

  const started = manager.startMatch('p1', 1000);
  assert.ok(started);
  assert.equal(started.status, 'in_match');

  // Move p1 and p2 realistically along the open west flank of Caspian Rig (x=-6, 20m apart, clear LOS)
  manager.updatePlayerPose('p1', { x: -6, y: 0, z: 10 }, 2050);
  manager.updatePlayerPose('p2', { x: -6, y: 0, z: -10 }, 2050);

  // Self-hit rejected
  assert.equal(manager.processHitClaim('p1', 'p1', 'bora338', {}, 2100), null);
  // Friendly-fire rejected in team mode (p1 & p3 are both fedai)
  assert.equal(manager.processHitClaim('p1', 'p3', 'bora338', {}, 2100), null);

  // Aim at p2's torso (y = 1.0) -> Body hit with MPT-76X (34 base -> 40% armor = 14 absorbed, 20 HP damage)
  const torsoAim = aimYawPitch({ x: -6, y: 1.62, z: 10 }, { x: -6, y: 1.0, z: -10 });
  manager.updatePlayerPose('p1', { x: -6, y: 0, z: 10, yaw: torsoAim.yaw, pitch: torsoAim.pitch }, 2150);
  const hit1 = manager.processHitClaim('p1', 'p2', 'mpt76x', {}, 2200);
  assert.ok(hit1);
  assert.equal(hit1.isHeadshot, false);
  assert.equal(hit1.damage, AUTHORITATIVE_WEAPON_DAMAGE.mpt76x.base);
  assert.equal(hit1.remainingArmor, 36);
  assert.equal(hit1.remainingHp, 80);
  assert.equal(hit1.eliminated, false);

  // Anti-cheat hit-claim flood guard: immediate forged claim 10ms later must be rejected
  assert.equal(manager.processHitClaim('p1', 'p2', 'mpt76x', {}, 2210), null);

  // Aim at p2's head (y = 1.56) -> Server-verified headshot with Bora-338 (92 * 2.2 = 202 damage -> eliminates target)
  const headAim = aimYawPitch({ x: -6, y: 1.62, z: 10 }, { x: -6, y: 1.56, z: -10 });
  manager.updatePlayerPose('p1', { x: -6, y: 0, z: 10, yaw: headAim.yaw, pitch: headAim.pitch }, 2900);
  const elim = manager.processHitClaim('p1', 'p2', 'bora338', {}, 3000);
  assert.ok(elim);
  assert.equal(elim.isHeadshot, true);
  assert.equal(elim.eliminated, true);
  assert.equal(elim.remainingHp, 0);
  assert.equal(elim.fedaiScore, 1);
  assert.equal(elim.hostileScore, 0);

  // Dead target cannot be hit again until respawn
  assert.equal(manager.processHitClaim('p1', 'p2', 'mpt76x', {}, 3500), null);

  // Before 3500ms respawn window -> no respawn yet
  assert.equal(manager.tickRespawns(6400).length, 0);

  // At 6500ms -> player respawns with full HP & armor
  const respawns = manager.tickRespawns(6500);
  assert.equal(respawns.length, 1);
  assert.equal(respawns[0].playerId, 'p2');
  assert.equal(respawns[0].hp, 100);
  assert.equal(respawns[0].armor, 50);

  const snap = manager.getLobbySnapshot(lobby.lobbyId);
  assert.ok(snap);
  const p2After = snap.players.find((p) => p.id === 'p2');
  assert.equal(p2After?.alive, true);
  assert.equal(p2After?.deaths, 1);
  const p1After = snap.players.find((p) => p.id === 'p1');
  assert.equal(p1After?.headshots, 1);
});

test('PublicLobbyManager enforces fire cooldown, chat rate-limit, host transfer, and empty lobby cleanup', () => {
  const manager = new PublicLobbyManager();
  manager.quickMatch('h1', {
    mode: 'raid_6v6',
    callsign: 'Host',
    operatorId: 'borte',
    weaponId: 'bora338',
    skinId: 'otuken_steel',
    rankedPoints: 1000,
  });
  manager.quickMatch('h2', {
    mode: 'raid_6v6',
    callsign: 'Guest',
    operatorId: 'bilge',
    weaponId: 'mpt76x',
    skinId: 'otuken_steel',
    rankedPoints: 1000,
  });
  manager.startMatch('h1');

  // Fire rate guard for Bora-338 (650ms * 0.7 = 455ms)
  const fire1 = manager.recordPlayerFire('h1', 'bora338', 1000);
  assert.ok(fire1);
  assert.equal(manager.recordPlayerFire('h1', 'bora338', 1200), null);
  assert.ok(manager.recordPlayerFire('h1', 'bora338', 1600));

  // Chat rate guard (600ms) and newline sanitization
  const chat1 = manager.addChatMessage('h1', 'Selam\ntim!', 2000);
  assert.ok(chat1);
  assert.equal(chat1.entry.text, 'Selam tim!');
  assert.equal(manager.addChatMessage('h1', 'spam', 2200), null);
  assert.ok(manager.addChatMessage('h1', 'Hazırız', 2700));

  // Leaving reassigns host to h2
  const left1 = manager.leaveLobby('h1');
  assert.ok(left1?.remainingState);
  assert.equal(left1.remainingState.hostId, 'h2');

  // Last player leaving deletes lobby cleanly
  const left2 = manager.leaveLobby('h2');
  assert.equal(left2?.remainingState, null);
  assert.equal(manager.listPublicLobbies().length, 0);
});

test('multiplayerProtocol sanitizers guard callsigns, chat text, finite bounds, and quickmatch requests', () => {
  assert.equal(sanitizeCallsign('Ötüken_Fedai 99'), 'Ötüken_Fedai 99');
  assert.equal(sanitizeCallsign('<script>alert(1)</script>'), 'scriptalert1script');
  assert.equal(sanitizeCallsign('!@#$'), 'FEDAI');
  assert.equal(sanitizeCallsign('a'), 'FEDAI');
  assert.equal(CALLSIGN_PATTERN.test('Börte-Üstün_01'), true);
  assert.equal(CALLSIGN_PATTERN.test('bad<tag>'), false);

  assert.equal(sanitizeChatText('  hello\r\nworld  '), 'hello world');
  assert.equal(sanitizeChatText('x'.repeat(200)).length, 140);

  assert.equal(clampFinite(NaN, 0, 10, 5), 5);
  assert.equal(clampFinite(Infinity, 0, 10, 5), 5);
  assert.equal(clampFinite(999, 0, 10, 5), 10);

  const req = sanitizeQuickMatchRequest({
    mode: 'invalid_mode',
    callsign: '!!!',
    operatorId: 'hacker',
    weaponId: 'railgun',
    skinId: 'gold_hack',
    rankedPoints: 999999,
  });
  assert.equal(req.mode, 'raid_6v6');
  assert.equal(req.callsign, 'FEDAI-01');
  assert.equal(req.operatorId, 'borte');
  assert.equal(req.weaponId, 'mpt76x');
  assert.equal(req.skinId, 'otuken_steel');
  assert.equal(req.rankedPoints, 9999);
});

test('rankedLeague tiers, competitive deltas, and lossless guest-to-cloud merge enforce invariants', () => {
  assert.equal(RANKED_LEAGUE_TIERS.length, 7);
  for (let i = 1; i < RANKED_LEAGUE_TIERS.length; i++) {
    assert.ok(RANKED_LEAGUE_TIERS[i].minRp > RANKED_LEAGUE_TIERS[i - 1].minRp);
  }

  assert.equal(computeRankedLeague(0).tier.id, 'iron_nefer');
  assert.equal(computeRankedLeague(DEFAULT_RANKED_POINTS).tier.id, 'iron_nefer');
  assert.equal(computeRankedLeague(1150).tier.id, 'bronze_oguz');
  assert.equal(computeRankedLeague(1900).tier.id, 'turquoise_gokboru');
  assert.equal(computeRankedLeague(2750).tier.id, 'kagan_legend');
  assert.equal(computeRankedLeague(2750).nextTier, null);
  assert.equal(computeRankedLeague(2750).progressRatio, 1);

  const onlineWin = computeRankedDelta({ victory: true, eliminations: 10, headshots: 4, isOnlineMatch: true });
  const soloWin = computeRankedDelta({ victory: true, eliminations: 10, headshots: 4, isOnlineMatch: false });
  assert.ok(onlineWin > soloWin);

  const goodLoss = computeRankedDelta({ victory: false, eliminations: 12, headshots: 5, isOnlineMatch: true });
  const poorLoss = computeRankedDelta({ victory: false, eliminations: 0, headshots: 0, isOnlineMatch: true });
  assert.ok(goodLoss < 0 && poorLoss < 0);
  assert.ok(goodLoss > poorLoss); // Better combat performance loses fewer RP

  const merged = mergeGuestAndCloudCareer(
    {
      xp: 4200,
      rankedPoints: 1450,
      matchesPlayed: 5,
      matchesWon: 4,
      totalElims: 40,
      totalHeadshots: 18,
      bestScoreByMode: { raid_6v6: 22, otuken_5v5: 900 },
    },
    {
      xp: 3100,
      rankedPoints: 1700,
      matchesPlayed: 3,
      matchesWon: 99, // corrupted cloud attempt: must be clamped <= matchesPlayed
      totalElims: 60,
      totalHeadshots: 999, // corrupted cloud attempt: must be clamped <= totalElims
      bestScoreByMode: { otuken_5v5: 2800, raid_6v6: 12 },
    }
  );
  assert.equal(merged.xp, 4200);
  assert.equal(merged.rankedPoints, 1700);
  assert.equal(merged.matchesPlayed, 5);
  assert.equal(merged.matchesWon, 5);
  assert.equal(merged.totalElims, 60);
  assert.equal(merged.totalHeadshots, 60);
  assert.equal(merged.bestScoreByMode.raid_6v6, 22);
  assert.equal(merged.bestScoreByMode.otuken_5v5, 2800, 'higher cloud bestScoreByMode must never be overwritten by a lower local guest score');

  const sanitized = sanitizeCareerInvariants({
    ...createEmptyCareerProfile(),
    matchesPlayed: 2,
    matchesWon: 10,
    totalElims: 5,
    totalHeadshots: 12,
  });
  assert.equal(sanitized.matchesWon, 2);
  assert.equal(sanitized.totalHeadshots, 5);

  const applied = applyMatchToCareer(
    createEmptyCareerProfile(),
    {
      mode: 'raid_6v6',
      victory: true,
      score: 18,
      eliminations: 12,
      headshots: 5,
      damageDealt: 1400,
      shotsFired: 80,
      shotsHit: 42,
      playerRounds: 1,
      enemyRounds: 0,
      elapsedSec: 210,
    },
    onlineWin
  );
  assert.equal(applied.nextProfile.rankedPoints, DEFAULT_RANKED_POINTS + onlineWin);
});

test('firestore.rules and firebase-blueprint.json maintain hardened security invariants and regex synchronicity', () => {
  const root = process.cwd();
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));

  // Pillar 1: Global default-deny safety net
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);

  // Pillar 2 & 3: Verified owner check + zero collection scraping on private /players
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/players\/\{userId\}[\s\S]*allow list: if false;/);
  assert.match(rules, /match \/players\/\{userId\}[\s\S]*allow delete: if isVerifiedOwner\(userId\) && isValidId\(userId\);/);
  assert.match(rules, /match \/leaderboard\/\{userId\}[\s\S]*allow delete: if isVerifiedOwner\(userId\) && isValidId\(userId\);/);

  // Pillar 4 & 5: Explicit allowlists and server timestamp enforcement
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);

  // Split public-safe leaderboard with zero PII and isPublic guard
  assert.match(rules, /match \/leaderboard\/\{userId\}[\s\S]*allow list: if existing\(\)\.isPublic == true;/);
  const lbProps = Object.keys(blueprint.entities.LeaderboardEntry.properties);
  assert.equal(lbProps.includes('email'), false);
  assert.equal(lbProps.includes('phoneNumber'), false);
  assert.equal(lbProps.includes('isPublic'), true);

  // Validation synchronicity: verbatim callsign pattern across client, blueprint, and rules
  const blueprintPattern = blueprint.entities.PlayerProfile.properties.callsign.pattern;
  assert.equal(blueprintPattern, CALLSIGN_PATTERN.source);
  const rulesEscapedPattern = blueprintPattern.replace(/\\/g, '\\\\');
  assert.ok(
    rules.includes(`val.matches('${rulesEscapedPattern}')`),
    `Expected firestore.rules to contain verbatim callsign regex ${rulesEscapedPattern}`
  );
});

test('PublicLobbyManager resets lag-comp poseHistory on respawn and avoids orphaned lobby slots on session resume', () => {
  const manager = new PublicLobbyManager();
  manager.quickMatch('p1', {
    mode: 'raid_6v6',
    callsign: 'Fedai1',
    operatorId: 'borte',
    weaponId: 'bora338',
    skinId: 'otuken_steel',
    rankedPoints: 1200,
  });
  manager.quickMatch('p2', {
    mode: 'raid_6v6',
    callsign: 'Hostile1',
    operatorId: 'kursad',
    weaponId: 'ak38',
    skinId: 'otuken_steel',
    rankedPoints: 1200,
  });
  manager.startMatch('p1', 1000);

  // Move p2 realistically away from spawn along open west lane before being eliminated
  manager.updatePlayerPose('p2', { x: -6, y: 0, z: -12 }, 2000);
  const headAim = aimYawPitch({ x: -5.2, y: 1.62, z: 26 }, { x: -6, y: 1.56, z: -12 });
  manager.updatePlayerPose('p1', { x: -5.2, y: 0, z: 26, yaw: headAim.yaw, pitch: headAim.pitch }, 2050);
  const elim = manager.processHitClaim('p1', 'p2', 'bora338', {}, 2200);
  assert.equal(elim?.eliminated, true);

  // Respawn at 5700ms -> rewound pose must be the new spawn, not stale pre-death (-6, -12)
  const respawns = manager.tickRespawns(5700);
  assert.equal(respawns.length, 1);
  const rewound = manager.getRewoundPlayerPosition('p2', 150, 5750);
  assert.ok(rewound);
  assert.equal(rewound.x, respawns[0].x);
  assert.equal(rewound.z, respawns[0].z);

  // If a reconnecting client already joined another lobby before calling resumeHeldSession,
  // resuming must cleanly evict them from the temporary lobby instead of leaving an orphan.
  const token = 'a'.repeat(32);
  assert.equal(manager.holdClientForResume('p1', token, 6000), true);
  const otherLobby = manager.quickMatch('p1_new', {
    mode: 'otuken_5v5',
    callsign: 'TempUser',
    operatorId: 'bilge',
    weaponId: 'mpt76x',
    skinId: 'otuken_steel',
    rankedPoints: 1000,
  });
  const resumed = manager.resumeHeldSession(token, 'p1_new', 6100);
  assert.equal(resumed.ok, true);
  assert.equal(manager.getLobbySnapshot(otherLobby.lobbyId), null, 'temporary lobby must be cleaned up on resume');
});

test('PublicLobbyManager settles completed match into HMAC-signed authoritative XP and Ranked Points receipts', () => {
  const manager = new PublicLobbyManager();
  const signer = new ProgressionSignerService('unit-test-hmac-secret-32-bytes!!');
  const lobby = manager.quickMatch('winner', {
    mode: 'otuken_5v5', // target score = 4
    callsign: 'Winner',
    operatorId: 'borte',
    weaponId: 'bora338',
    skinId: 'kultigin_gold',
    rankedPoints: 1400,
  });
  manager.quickMatch('loser', {
    mode: 'otuken_5v5',
    callsign: 'Loser',
    operatorId: 'kursad',
    weaponId: 'ak38',
    skinId: 'otuken_steel',
    rankedPoints: 1400,
  });
  manager.startMatch('winner', 10_000);

  let now = 11_000;
  let finalHit = null;
  for (let round = 0; round < 4; round++) {
    const snap = manager.getLobbySnapshot(lobby.lobbyId)!;
    const w = snap.players.find((p) => p.id === 'winner')!;
    const l = snap.players.find((p) => p.id === 'loser')!;
    const aim = aimYawPitch({ x: w.x, y: w.y + 1.62, z: w.z }, { x: l.x, y: l.y + 1.56, z: l.z });
    manager.updatePlayerPose('winner', { x: w.x, y: w.y, z: w.z, yaw: aim.yaw, pitch: aim.pitch }, now);
    finalHit = manager.processHitClaim('winner', 'loser', 'bora338', {}, now + 100);
    assert.ok(finalHit && finalHit.eliminated);
    if (round < 3) {
      assert.equal(finalHit.matchCompleted, false);
      now += 4000;
      manager.tickRespawns(now);
    }
  }

  assert.equal(finalHit?.matchCompleted, true);
  const stats = manager.getAuthoritativeLobbyMatchStats(lobby.lobbyId);
  assert.equal(stats.length, 2);

  const winnerStats = stats.find((s) => s.playerId === 'winner')!;
  const loserStats = stats.find((s) => s.playerId === 'loser')!;
  assert.equal(winnerStats.victory, true);
  assert.equal(winnerStats.kills, 4);
  assert.equal(winnerStats.headshots, 4);
  assert.equal(loserStats.victory, false);
  assert.equal(loserStats.deaths, 4);

  const winnerReceipt = signer.issueOnlineMatchReceipt(winnerStats, now + 500);
  const loserReceipt = signer.issueOnlineMatchReceipt(loserStats, now + 500);
  assert.equal(winnerReceipt.ok, true);
  assert.equal(loserReceipt.ok, true);
  if (winnerReceipt.ok && loserReceipt.ok) {
    assert.ok(winnerReceipt.receipt.payload.rpDelta > 0);
    assert.ok(loserReceipt.receipt.payload.rpDelta < 0);
    assert.equal(signer.verifyReceiptToken(winnerReceipt.receipt.token, now + 600).valid, true);
    assert.equal(signer.verifyReceiptToken(loserReceipt.receipt.token, now + 600).valid, true);
  }
});
