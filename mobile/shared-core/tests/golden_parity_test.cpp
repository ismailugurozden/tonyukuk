#include <cassert>
#include <cmath>
#include <iostream>
#include <vector>

#include "../sentinels_ai_abilities.hpp"
#include "../sentinels_ballistics.hpp"
#include "../sentinels_explosion_vfx.hpp"
#include "../sentinels_lifecycle.hpp"
#include "../sentinels_rules.hpp"
#include "../sentinels_spatial_audio.hpp"

using namespace sentinels::core;

static void testHybridBallisticsAndWallbang() {
  // <= 35m => instant hitscan (0 flight time, 0 bullet drop)
  const auto closeHit = evaluateHybridBallistics(25.0f, 28.0f, false, 2.0f, 820.0f);
  assert(closeHit.isHitscan == true);
  assert(closeHit.flightTimeSec == 0.0f);
  assert(closeHit.bulletDropMeters == 0.0f);
  assert(closeHit.effectiveDamage == 28);

  // > 35m => projectile travel time & gravity bullet drop + wallbang wood (0.55)
  const auto longWallbang =
      evaluateHybridBallistics(115.0f, 78.0f, true, 2.4f, 940.0f, WallbangMaterial::Wood);
  assert(longWallbang.isHitscan == false);
  assert(longWallbang.flightTimeSec > 0.08f);
  assert(longWallbang.bulletDropMeters > 0.03f);
  assert(longWallbang.effectiveDamage > 0);

  // Stone blocks wallbang completely (0.0)
  const auto stoneShot =
      evaluateHybridBallistics(20.0f, 78.0f, true, 2.4f, 940.0f, WallbangMaterial::Stone);
  assert(stoneShot.effectiveDamage == 0);

  // Armor penetration resolution
  const auto hit = resolveCombatHit(WeaponId::Mpt76x, 20.0f, false, 100, 50);
  assert(hit.usedHitscan == true);
  assert(hit.armorDamage > 0);
  assert(hit.hpDamage > 0);
  assert(hit.remainingHp < 100);
  assert(hit.remainingArmor < 50);
}

static void testMr12EconomyAndBombParity() {
  RoundEconomyState econ{800, 0, 0, 0, 1};

  // Loss bonus escalation: 1400 -> 1900 -> 2400 -> 2900
  econ = resolveRoundEconomy(econ, false, 1, false);
  assert(econ.credits == 2200);
  assert(econ.consecutiveLosses == 1);
  assert(econ.roundNumber == 2);

  econ = resolveRoundEconomy(econ, false, 0, false);
  assert(econ.credits == 4100);
  assert(econ.consecutiveLosses == 2);

  econ = resolveRoundEconomy(econ, false, 0, true);  // +2400 +500 obj
  assert(econ.credits == 7000);
  assert(econ.consecutiveLosses == 3);

  // Win resets loss bonus & awards 3250
  econ = resolveRoundEconomy(econ, true, 2, false);
  assert(econ.credits == 10250);
  assert(econ.consecutiveLosses == 0);
  assert(econ.playerRounds == 1);

  // Clamp ceiling at 16000
  RoundEconomyState rich{15500, 0, 2, 1, 4};
  rich = resolveRoundEconomy(rich, true, 0, true);
  assert(rich.credits == kMaxCredits);

  // Alternating sides & plant/defuse guards
  assert(isPlayerAttackingRound(1) == true);
  assert(isPlayerAttackingRound(2) == false);
  assert(canPlayerPlantBomb(true, false, RoundPhase::Buy) == false);
  assert(canPlayerPlantBomb(true, false, RoundPhase::Active) == true);
  assert(canPlayerPlantBomb(false, false, RoundPhase::Active) == false);
  assert(canPlayerDefuseBomb(true, true) == false);
  assert(canPlayerDefuseBomb(true, false) == true);
  assert(resolveActiveTimeoutWinner(true) == false);
  assert(resolveActiveTimeoutWinner(false) == true);
  assert(getDefuseDuration(false) == 7.0f);
  assert(getDefuseDuration(true) == 3.5f);
  assert(std::fabs(advanceHoldProgress(0.5f, 1.75f, 3.5f, true) - 1.0f) < 1e-5f);
  assert(advanceHoldProgress(0.5f, 1.0f, 3.5f, false) == 0.0f);
}

static void testEmpRingAndScorestreaks() {
  const auto p1 = evaluateEmpRing(0.0f);
  assert(p1.phase == 1);
  assert(p1.specRadius == 1600);
  assert(p1.damOpened == false);

  // Phase 3 begins after 28 + 24 = 52s and opens Orkhon Dam
  const auto p3 = evaluateEmpRing(53.0f);
  assert(p3.phase == 3);
  assert(p3.damOpened == true);

  // Phase 6 end
  const auto p6 = evaluateEmpRing(140.0f);
  assert(p6.phase == 6);
  assert(p6.specRadius == 0);
  assert(p6.damOpened == true);

  // Scorestreaks
  assert(!getUnlockedScorestreak(400, 0).has_value());
  assert(getUnlockedScorestreak(450, 0).value() == ScorestreakId::Uav);
  assert(getUnlockedScorestreak(900, 0).value() == ScorestreakId::Mortar);
  const uint8_t usedMortar = static_cast<uint8_t>(1U << static_cast<uint8_t>(ScorestreakId::Mortar));
  assert(getUnlockedScorestreak(900, usedMortar).value() == ScorestreakId::Jammer);
}

static void testSafeSpawnAndCatalogs() {
  const std::vector<Point2D> candidates = {{0.0f, 0.0f}, {30.0f, 0.0f}, {28.0f, 5.0f}};
  const std::vector<Point2D> hostiles = {{5.0f, 0.0f}};

  // Candidate {30, 0} has LOS blocked false -> visible, candidate {28, 5} is behind cover
  const auto chosen = selectSafeSpawn(
      candidates, hostiles, [](const Point2D& c, const Point2D&) { return c.z == 0.0f; });
  assert(chosen.x == 28.0f && chosen.z == 5.0f);

  // Verify 4 modes and 6 operators catalog sizes
  assert(kGameModes.size() == 4);
  assert(kGameModes[2].allowTpp == true);
  assert(kOperators.size() == 6);
  assert(kOperators[0].cooldownSec == 22.0f);
  assert(kOperators[5].durationSec == 16.0f);
}

static void testOperatorAbilitiesRuntime() {
  const auto clearLos = [](float, float, float, float) { return true; };

  // 1. Börte Thermal UAV + lifecycle transition (active -> cooldown -> ready)
  PlayerAbilityRuntime borte{OperatorId::Borte};
  std::vector<BotActor> bots = {{0.0f, 0.0f, -10.0f, 0.0f, true, false, 0.0f}};
  assert(triggerOperatorAbility(borte, 0, 0, 0, 0, bots, clearLos) == true);
  assert(borte.thermalActive == true);
  assert(borte.state == AbilityState::Active);
  stepOperatorAbility(borte, 6.1f);
  assert(borte.thermalActive == false);
  assert(borte.state == AbilityState::Cooldown);
  stepOperatorAbility(borte, 22.1f);
  assert(borte.state == AbilityState::Ready);

  // 2. Tuğrul 350 HP Shield + 14m frontal stun
  PlayerAbilityRuntime tugrul{OperatorId::Tugrul};
  assert(triggerOperatorAbility(tugrul, 0, 0, 0, 0, bots, clearLos) == true);
  assert(tugrul.shieldHp == 350);
  assert(bots[0].stunTimerSec >= 2.5f);

  // 3. Almila Nano-Stim (+45 HP, +25 armor) & fast plate passive (1.05s)
  PlayerAbilityRuntime almila{OperatorId::Almila};
  almila.hp = 40;
  almila.armor = 10;
  assert(triggerOperatorAbility(almila, 0, 0, 0, 0, bots, clearLos) == true);
  assert(almila.hp == 85);
  assert(almila.armor == 35);
  assert(std::fabs(getArmorPlateDurationSec(OperatorId::Almila) - 1.05f) < 1e-5f);
  assert(std::fabs(getArmorPlateDurationSec(OperatorId::Borte) - 1.4f) < 1e-5f);

  // 4. Kürşad 16m EMP Shock (5.5s stun)
  PlayerAbilityRuntime kursad{OperatorId::Kursad};
  bots[0].stunTimerSec = 0.0f;
  assert(triggerOperatorAbility(kursad, 0, 0, 0, 0, bots, clearLos) == true);
  assert(bots[0].stunTimerSec >= 5.5f);

  // 5. Tomris Optical Cloak breaks immediately upon firing
  PlayerAbilityRuntime tomris{OperatorId::Tomris};
  assert(triggerOperatorAbility(tomris, 0, 0, 0, 0, bots, clearLos) == true);
  assert(tomris.cloakActive == true);
  breakCloakOnFire(tomris);
  assert(tomris.cloakActive == false);
  assert(tomris.state == AbilityState::Cooldown);

  // 6. Bilge 200 HP Autonomous Turret (16s life)
  PlayerAbilityRuntime bilge{OperatorId::Bilge};
  assert(triggerOperatorAbility(bilge, 0, 0, 0, 0, bots, clearLos) == true);
  assert(bilge.turretHp == 200);
  assert(bilge.turretLifeSec == 16.0f);
  stepOperatorAbility(bilge, 16.5f);
  assert(bilge.turretHp == 0);
}

static void testTacticalBotAiPerception() {
  // Forward target inside cone -> perceived
  assert(canEnemyPerceiveTarget({0, 0, 0, 0, 15, 40}) == true);
  // Rear target beyond 6.2m proximity -> not perceived
  assert(canEnemyPerceiveTarget({0, 0, 0, 0, -15, 40}) == false);
  // Rear target inside 6.2m proximity -> sixth-sense perceived
  assert(canEnemyPerceiveTarget({0, 0, 0, 0, -4, 40}) == true);
  // Cloaked or in smoke -> never perceived
  assert(canEnemyPerceiveTarget({0, 0, 0, 0, 5, 40, 1.15f, 6.2f, true, false, false, true}) == false);
  assert(canEnemyPerceiveTarget({0, 0, 0, 0, 5, 40, 1.15f, 6.2f, false, true, false, true}) == false);

  // Acoustic hearing respects loud vs suppressed vs 0dB silent
  assert(evaluateSoundStimulus(0, 0, 30, 0, SoundKind::GunshotLoud).heard == true);
  assert(evaluateSoundStimulus(0, 0, 30, 0, SoundKind::GunshotSuppressed).heard == false);
  assert(evaluateSoundStimulus(0, 0, 10, 0, SoundKind::GunshotSuppressed).heard == true);
  assert(evaluateSoundStimulus(0, 0, 2, 0, SoundKind::Silent).heard == false);

  // 2D cover slab intersection
  CoverBox2D wall{-2.0f, 2.0f, 4.0f, 6.0f};
  assert(segmentIntersectsBox2D(0.0f, 0.0f, 0.0f, 10.0f, wall) == true);
  assert(segmentIntersectsBox2D(5.0f, 0.0f, 5.0f, 10.0f, wall) == false);

  // Squad radio alert wakes nearby living unstunned allies only
  std::vector<BotActor> squad = {
      {5, 0, 0, 0, true, false, 0.0f},   // wakes
      {6, 0, 0, 0, true, false, 2.0f},   // stunned -> ignored
      {4, 0, 0, 0, false, false, 0.0f},  // dead -> ignored
      {40, 0, 0, 0, true, false, 0.0f},  // out of range -> ignored
  };
  assert(alertSquadmates(0.0f, 0.0f, 18.0f, squad) == 1);
  assert(squad[0].alerted == true);
  assert(squad[1].alerted == false);
}

static void testLifecycleRecoveryAndOfflineDrills() {
  MatchLifecycleSnapshot snap{};
  snap.modeIndex = 0;
  snap.operatorIndex = 2;  // Almila
  snap.roundNumber = 5;
  snap.playerHp = 82;
  snap.playerArmor = 45;
  snap.credits = 3400;
  snap.backgroundedAtMs = 100000;
  snap = sealLifecycleSnapshot(snap);

  assert(validateLifecycleSnapshot(snap) == true);

  // Within 15s grace window -> ResumeHot even in online match
  assert(evaluateLifecycleResume(snap, 112000, true) == LifecycleResumeDecision::ResumeHot);
  // After 15s grace window -> online expires, offline recovers paused checkpoint
  assert(evaluateLifecycleResume(snap, 120000, true) == LifecycleResumeDecision::SessionExpired);
  assert(evaluateLifecycleResume(snap, 120000, false) == LifecycleResumeDecision::PausedRecovery);

  // Tampered checksum rejected
  MatchLifecycleSnapshot tampered = snap;
  tampered.credits = 16000;
  assert(validateLifecycleSnapshot(tampered) == false);
  assert(evaluateLifecycleResume(tampered, 101000, false) == LifecycleResumeDecision::SessionExpired);

  // Offline Bot Training Drills
  const auto goldRange =
      evaluateOfflineDrill(OfflineDrillMode::TargetRange, 10, 6, 18, 22, 24.0f, false);
  assert(goldRange.completed == true);
  assert(goldRange.medal == DrillMedal::Gold);
  assert(goldRange.score >= 900);

  const auto clutchFail =
      evaluateOfflineDrill(OfflineDrillMode::Clutch1v3, 2, 1, 8, 20, 42.0f, false);
  assert(clutchFail.completed == false);
  assert(clutchFail.medal == DrillMedal::None);

  const auto clutchWin =
      evaluateOfflineDrill(OfflineDrillMode::Clutch1v3, 3, 2, 10, 12, 22.0f, true);
  assert(clutchWin.completed == true);
  assert(clutchWin.medal == DrillMedal::Silver || clutchWin.medal == DrillMedal::Gold);
}

static void testSpatialAudioAndDynamicMusicParity() {
  // Forward cue (-Z) => 0 deg azimuth, distance 10m, inverse gain 3 / 10 = 0.3
  const auto front = sentinels::compute_spatial_cue(0.0f, 0.0f, -10.0f, 3.0f, 1.0f);
  assert(std::fabs(front.azimuth_deg) < 1e-3f);
  assert(std::fabs(front.distance - 10.0f) < 1e-4f);
  assert(std::fabs(front.gain - 0.3f) < 1e-4f);

  // Right cue (+X) => +90 deg azimuth, inside refDistance (2m <= 3m) => gain 1.0
  const auto right = sentinels::compute_spatial_cue(2.0f, 0.0f, 0.0f, 3.0f, 1.0f);
  assert(std::fabs(right.azimuth_deg - 90.0f) < 1e-3f);
  assert(std::fabs(right.gain - 1.0f) < 1e-4f);

  // Adaptive music director parity: Buy phase -> Stealth 94 BPM
  const auto buyState = sentinels::evaluate_music_intensity(
      {true, true, 0, 0.0f, 100.0f, 100.0f, false, 40.0f, 0.0f, 0.0f, false});
  assert(buyState.tier == sentinels::MusicTier::Stealth);
  assert(buyState.tempo_bpm == 94);

  // Climax combat: bomb planted <= 12s + suppression + 2 alerted enemies -> Climax >= 120 BPM
  const auto climaxState = sentinels::evaluate_music_intensity(
      {true, false, 2, 0.7f, 30.0f, 100.0f, true, 9.0f, 3.0f, 0.0f, true});
  assert(climaxState.tier == sentinels::MusicTier::Climax);
  assert(climaxState.tempo_bpm >= 120);
}

static void testExplosionVfxParity() {
  const auto& barrel = getExplosionConfig(ExplosionKind::Barrel);
  const auto& grenade = getExplosionConfig(ExplosionKind::Grenade);
  const auto& bomb = getExplosionConfig(ExplosionKind::Bomb);
  assert(bomb.scorchRadius > barrel.scorchRadius);
  assert(barrel.scorchRadius > grenade.scorchRadius);
  assert(bomb.lightIntensity >= 200.0f);

  const auto start = evaluateExplosionPhase(0.01f, barrel.durationSec, 1.15f);
  const auto mid = evaluateExplosionPhase(0.20f, barrel.durationSec, 1.15f);
  const auto linger = evaluateExplosionPhase(1.9f, barrel.durationSec, 1.15f);
  const auto done = evaluateExplosionPhase(3.5f, barrel.durationSec, 1.15f);

  assert(start.flashOpacity > 0.85f);
  assert(mid.flashScale > start.flashScale);
  assert(mid.shockRingScale > start.shockRingScale);
  assert(mid.outerFireRise > start.outerFireRise);
  assert(linger.innerFireOpacity == 0.0f);
  assert(linger.smokeEnvelope > 0.4f);
  assert(done.done == true);
  assert(done.smokeEnvelope == 0.0f);

  const ExplosionPoolSlotState partial[3] = {{true, 1.2f}, {false, 0.0f}, {true, 0.4f}};
  assert(selectExplosionPoolIndex(partial, 3) == 1);
  const ExplosionPoolSlotState full[3] = {{true, 0.5f}, {true, 2.8f}, {true, 1.1f}};
  assert(selectExplosionPoolIndex(full, 3) == 1);
}

int main() {
  testHybridBallisticsAndWallbang();
  testMr12EconomyAndBombParity();
  testEmpRingAndScorestreaks();
  testSafeSpawnAndCatalogs();
  testOperatorAbilitiesRuntime();
  testTacticalBotAiPerception();
  testLifecycleRecoveryAndOfflineDrills();
  testSpatialAudioAndDynamicMusicParity();
  testExplosionVfxParity();
  std::cout << "[AND-03/06 C++20 GOLDEN PARITY] All 9 suites passed (100% Web parity)." << std::endl;
  return 0;
}
