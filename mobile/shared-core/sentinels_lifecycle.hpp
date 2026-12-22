#pragma once

#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>

#include "sentinels_rules.hpp"

namespace sentinels::core {

// Android ProcessLifecycleOwner / iOS UIApplication background preservation window (AND-03 KPI: 15s)
inline constexpr float kBackgroundGraceSec = 15.0f;
inline constexpr uint32_t kSnapshotMagic = 0x53454E54;  // 'SENT'
inline constexpr uint16_t kSnapshotVersion = 1;

enum class OfflineDrillMode : uint8_t {
  TargetRange = 0,   // Precision headshot drill (10 bots, static/strafe)
  SquadSkirmish = 1, // 5v5 offline tactical wave scrimmage
  Clutch1v3 = 2,     // Bomb planted 1v3 retake drill
};

enum class DrillMedal : uint8_t {
  None = 0,
  Bronze = 1,
  Silver = 2,
  Gold = 3,
};

struct MatchLifecycleSnapshot {
  uint32_t magic = kSnapshotMagic;
  uint16_t version = kSnapshotVersion;
  uint8_t modeIndex = 0;      // 0..3 matching kGameModes
  uint8_t operatorIndex = 0;  // 0..5 matching kOperators
  uint8_t roundNumber = 1;
  uint8_t playerRounds = 0;
  uint8_t enemyRounds = 0;
  uint8_t aliveBots = 0;
  int32_t credits = 800;
  int16_t playerHp = 100;
  int16_t playerArmor = 50;
  int16_t magAmmo = 30;
  int16_t reserveAmmo = 120;
  float playerX = 0.0f;
  float playerY = 0.0f;
  float playerZ = 0.0f;
  float playerYaw = 0.0f;
  float roundTimerSec = 105.0f;
  uint64_t backgroundedAtMs = 0;
  uint32_t checksum = 0;
};

struct OfflineDrillSpec {
  OfflineDrillMode mode;
  int botCount;
  float timeLimitSec;
  float botReactionSec;
  int goldScoreThreshold;
};

inline constexpr std::array<OfflineDrillSpec, 3> kOfflineDrills{{
    {OfflineDrillMode::TargetRange, 10, 45.0f, 0.95f, 900},
    {OfflineDrillMode::SquadSkirmish, 5, 120.0f, 0.52f, 1400},
    {OfflineDrillMode::Clutch1v3, 3, 40.0f, 0.42f, 1100},
}};

struct OfflineDrillResult {
  int score = 0;
  float accuracyPct = 0.0f;
  DrillMedal medal = DrillMedal::None;
  bool completed = false;
};

inline uint32_t computeSnapshotChecksum(const MatchLifecycleSnapshot& snap) {
  // Fast FNV-1a over payload fields excluding the trailing checksum field
  uint32_t hash = 2166136261u;
  const auto* bytes = reinterpret_cast<const uint8_t*>(&snap);
  const size_t payloadLen = offsetof(MatchLifecycleSnapshot, checksum);
  for (size_t i = 0; i < payloadLen; ++i) {
    hash ^= bytes[i];
    hash *= 16777619u;
  }
  return hash;
}

inline MatchLifecycleSnapshot sealLifecycleSnapshot(MatchLifecycleSnapshot snap) {
  snap.magic = kSnapshotMagic;
  snap.version = kSnapshotVersion;
  snap.checksum = computeSnapshotChecksum(snap);
  return snap;
}

inline bool validateLifecycleSnapshot(const MatchLifecycleSnapshot& snap) {
  if (snap.magic != kSnapshotMagic || snap.version != kSnapshotVersion) return false;
  if (snap.modeIndex >= kGameModes.size() || snap.operatorIndex >= kOperators.size()) return false;
  if (snap.playerHp < 0 || snap.playerHp > 150 || snap.playerArmor < 0 || snap.playerArmor > 125) {
    return false;
  }
  return snap.checksum == computeSnapshotChecksum(snap);
}

enum class LifecycleResumeDecision : uint8_t {
  ResumeHot = 0,       // Returned within 15s grace window -> restore exact match state
  PausedRecovery = 1,  // > 15s in offline mode -> restore paused checkpoint cleanly
  SessionExpired = 2,  // > 15s in online match or corrupted snapshot -> return to lobby
};

inline LifecycleResumeDecision evaluateLifecycleResume(
    const MatchLifecycleSnapshot& snap,
    uint64_t resumedAtMs,
    bool isOnlineMatch) {
  if (!validateLifecycleSnapshot(snap)) return LifecycleResumeDecision::SessionExpired;
  if (resumedAtMs < snap.backgroundedAtMs) return LifecycleResumeDecision::SessionExpired;
  const float elapsedSec = static_cast<float>(resumedAtMs - snap.backgroundedAtMs) * 0.001f;
  if (elapsedSec <= kBackgroundGraceSec) {
    return LifecycleResumeDecision::ResumeHot;
  }
  return isOnlineMatch ? LifecycleResumeDecision::SessionExpired
                       : LifecycleResumeDecision::PausedRecovery;
}

inline OfflineDrillResult evaluateOfflineDrill(
    OfflineDrillMode mode,
    int eliminations,
    int headshots,
    int shotsHit,
    int shotsFired,
    float elapsedSec,
    bool objectiveDone) {
  const auto& spec = kOfflineDrills[static_cast<size_t>(mode)];
  const int clampedElims = eliminations < 0 ? 0 : (eliminations > spec.botCount ? spec.botCount : eliminations);
  const int clampedHs = headshots < 0 ? 0 : (headshots > clampedElims ? clampedElims : headshots);
  const float accuracy =
      shotsFired > 0 ? std::min(100.0f, std::max(0.0f, (static_cast<float>(shotsHit) / shotsFired) * 100.0f))
                     : 0.0f;
  const bool completed =
      elapsedSec <= spec.timeLimitSec &&
      (mode == OfflineDrillMode::Clutch1v3 ? objectiveDone : clampedElims >= spec.botCount);

  const float timeBonus = completed ? std::max(0.0f, (spec.timeLimitSec - elapsedSec) * 8.0f) : 0.0f;
  const int score =
      clampedElims * 100 + clampedHs * 45 + static_cast<int>(std::lround(accuracy * 2.0f + timeBonus)) +
      (objectiveDone ? 250 : 0);

  DrillMedal medal = DrillMedal::None;
  if (completed) {
    if (score >= spec.goldScoreThreshold) {
      medal = DrillMedal::Gold;
    } else if (score >= static_cast<int>(spec.goldScoreThreshold * 0.72f)) {
      medal = DrillMedal::Silver;
    } else {
      medal = DrillMedal::Bronze;
    }
  }

  return OfflineDrillResult{score, accuracy, medal, completed};
}

}  // namespace sentinels::core
