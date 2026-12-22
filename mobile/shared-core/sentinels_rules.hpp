#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <optional>
#include <span>

namespace sentinels::core {

// --- Wallbang Penetration Table (exact parity with src/game/rules.ts) ---
enum class WallbangMaterial : uint8_t {
  None = 0,
  Glass = 1,
  Wood = 2,
  Metal = 3,
  Stone = 4,
};

[[nodiscard]] inline constexpr float getWallbangFactor(WallbangMaterial material) noexcept {
  switch (material) {
    case WallbangMaterial::Glass:
      return 0.85f;
    case WallbangMaterial::Wood:
      return 0.55f;
    case WallbangMaterial::Metal:
      return 0.35f;
    case WallbangMaterial::Stone:
      return 0.0f;
    case WallbangMaterial::None:
    default:
      return 1.0f;
  }
}

// --- Hybrid Ballistics Constants (0-35m hitscan, >35m gravity projectile) ---
inline constexpr float kHitscanThresholdMeters = 35.0f;
inline constexpr float kGravityMps2 = 9.81f;

struct BallisticEvaluation {
  bool isHitscan;
  float flightTimeSec;
  float bulletDropMeters;
  int32_t effectiveDamage;
};

[[nodiscard]] inline BallisticEvaluation evaluateHybridBallistics(
    float distanceMeters,
    float baseDamage,
    bool headshot,
    float headshotMult,
    float muzzleVelocity,
    WallbangMaterial wallbangThrough = WallbangMaterial::None) noexcept {
  const bool isHitscan = distanceMeters <= kHitscanThresholdMeters;
  const float speed = std::max(120.0f, muzzleVelocity);
  const float flightTimeSec = isHitscan ? 0.0f : (distanceMeters - kHitscanThresholdMeters) / speed;
  const float bulletDropMeters =
      isHitscan ? 0.0f : 0.5f * kGravityMps2 * flightTimeSec * flightTimeSec;

  const float rangeFactor =
      distanceMeters <= 45.0f ? 1.0f : std::max(0.68f, 1.0f - (distanceMeters - 45.0f) * 0.0022f);
  const float wallFactor = getWallbangFactor(wallbangThrough);
  const float hsFactor = headshot ? headshotMult : 1.0f;
  const auto effectiveDamage =
      static_cast<int32_t>(std::lround(baseDamage * rangeFactor * wallFactor * hsFactor));

  return BallisticEvaluation{isHitscan, flightTimeSec, bulletDropMeters, effectiveDamage};
}

// --- MR12 Economy & Bomb Rules (Otuken Guard 5v5) ---
inline constexpr int32_t kMinCredits = 800;
inline constexpr int32_t kMaxCredits = 16000;
inline constexpr float kBombFuseSec = 40.0f;
inline constexpr float kBombPlantSec = 3.5f;
inline constexpr float kBombDefuseBaseSec = 7.0f;
inline constexpr float kBombDefuseKitSec = 3.5f;

enum class RoundPhase : uint8_t {
  Buy = 0,
  Active = 1,
  RoundOver = 2,
};

struct RoundEconomyState {
  int32_t credits = 3400;
  int32_t consecutiveLosses = 0;
  int32_t playerRounds = 0;
  int32_t enemyRounds = 0;
  int32_t roundNumber = 1;
};

[[nodiscard]] inline constexpr float getDefuseDuration(bool hasDefuseKit) noexcept {
  return hasDefuseKit ? kBombDefuseKitSec : kBombDefuseBaseSec;
}

[[nodiscard]] inline float advanceHoldProgress(
    float currentProgress, float dt, float durationSec, bool isHolding) noexcept {
  if (!isHolding || durationSec <= 0.0f) return 0.0f;
  return std::clamp(currentProgress + dt / durationSec, 0.0f, 1.0f);
}

[[nodiscard]] inline constexpr bool isPlayerAttackingRound(int32_t roundNumber) noexcept {
  return (roundNumber % 2) == 1;
}

[[nodiscard]] inline constexpr bool canPlayerPlantBomb(
    bool isAttacking, bool bombPlanted, RoundPhase roundPhase) noexcept {
  return isAttacking && !bombPlanted && roundPhase == RoundPhase::Active;
}

[[nodiscard]] inline constexpr bool resolveActiveTimeoutWinner(bool isAttacking) noexcept {
  return !isAttacking;
}

[[nodiscard]] inline constexpr bool canPlayerDefuseBomb(
    bool bombPlanted, bool plantedByPlayer) noexcept {
  return bombPlanted && !plantedByPlayer;
}

[[nodiscard]] inline RoundEconomyState resolveRoundEconomy(
    const RoundEconomyState& state,
    bool wonRound,
    int32_t /*eliminationsThisRound*/,
    bool plantedOrDefused) noexcept {
  const int32_t objBonus = plantedOrDefused ? 500 : 0;
  int32_t nextLosses = state.consecutiveLosses;
  int32_t roundReward = 0;

  if (wonRound) {
    roundReward = 3250;
    nextLosses = 0;
  } else {
    nextLosses = std::min<int32_t>(4, state.consecutiveLosses + 1);
    roundReward = 1400 + (nextLosses - 1) * 500;
  }

  const int32_t nextCredits =
      std::clamp(state.credits + roundReward + objBonus, kMinCredits, kMaxCredits);

  return RoundEconomyState{
      nextCredits,
      nextLosses,
      state.playerRounds + (wonRound ? 1 : 0),
      state.enemyRounds + (wonRound ? 0 : 1),
      state.roundNumber + 1,
  };
}

// --- 6-Phase EMP Circle (Steppe Siege BR) ---
struct EmpPhaseConfig {
  int32_t phase;
  int32_t specRadiusMeters;
  float arenaRadius;
  int32_t damagePerSec;
  float durationSec;
  bool opensDam;
};

inline constexpr std::array<EmpPhaseConfig, 6> kEmpPhases = {{
    {1, 1600, 56.0f, 1, 28.0f, false},
    {2, 950, 40.0f, 2, 24.0f, false},
    {3, 520, 27.0f, 4, 22.0f, true},
    {4, 260, 16.0f, 7, 18.0f, false},
    {5, 110, 8.0f, 11, 15.0f, false},
    {6, 0, 1.5f, 16, 12.0f, false},
}};

struct EmpRingSnapshot {
  int32_t phase;
  int32_t specRadius;
  float arenaRadius;
  int32_t damagePerSec;
  bool damOpened;
};

[[nodiscard]] inline EmpRingSnapshot evaluateEmpRing(float elapsedSec) noexcept {
  float acc = 0.0f;
  for (size_t i = 0; i < kEmpPhases.size(); ++i) {
    const auto& p = kEmpPhases[i];
    const auto& next = kEmpPhases[std::min(kEmpPhases.size() - 1, i + 1)];
    if (elapsedSec < acc + p.durationSec || i == kEmpPhases.size() - 1) {
      const float localT = std::clamp((elapsedSec - acc) / p.durationSec, 0.0f, 1.0f);
      const float arenaRadius = p.arenaRadius + (next.arenaRadius - p.arenaRadius) * localT;
      const auto specRadius = static_cast<int32_t>(
          std::lround(static_cast<float>(p.specRadiusMeters) +
                      static_cast<float>(next.specRadiusMeters - p.specRadiusMeters) * localT));
      return EmpRingSnapshot{p.phase, specRadius, arenaRadius, p.damagePerSec, p.phase >= 3};
    }
    acc += p.durationSec;
  }
  const auto& last = kEmpPhases.back();
  return EmpRingSnapshot{last.phase, 0, last.arenaRadius, last.damagePerSec, true};
}

// --- Scorestreaks (Raid 6v6) ---
enum class ScorestreakId : uint8_t {
  Uav = 0,
  Jammer = 1,
  Mortar = 2,
  Supply = 3,
};

struct ScorestreakConfig {
  ScorestreakId id;
  int32_t threshold;
};

inline constexpr std::array<ScorestreakConfig, 4> kScorestreaks = {{
    {ScorestreakId::Uav, 450},
    {ScorestreakId::Jammer, 600},
    {ScorestreakId::Mortar, 850},
    {ScorestreakId::Supply, 1100},
}};

[[nodiscard]] inline std::optional<ScorestreakId> getUnlockedScorestreak(
    int32_t score, uint8_t usedBitmask) noexcept {
  for (int i = static_cast<int>(kScorestreaks.size()) - 1; i >= 0; --i) {
    const auto& s = kScorestreaks[static_cast<size_t>(i)];
    const uint8_t bit = static_cast<uint8_t>(1U << static_cast<uint8_t>(s.id));
    if (score >= s.threshold && (usedBitmask & bit) == 0) {
      return s.id;
    }
  }
  return std::nullopt;
}

// --- Dynamic Spawn-Flip Algorithm (Min 22m safe distance) ---
struct Point2D {
  float x;
  float z;
};

inline constexpr float kMinSafeSpawnDist = 22.0f;

template <typename LosPredicate>
[[nodiscard]] inline Point2D selectSafeSpawn(
    std::span<const Point2D> candidates,
    std::span<const Point2D> hostiles,
    LosPredicate hasLineOfSight) noexcept {
  if (candidates.empty()) return Point2D{0.0f, 0.0f};
  if (hostiles.empty()) return candidates[0];

  Point2D best = candidates[0];
  float bestScore = -std::numeric_limits<float>::infinity();

  for (const auto& c : candidates) {
    float minDist = std::numeric_limits<float>::infinity();
    int32_t visibleCount = 0;

    for (const auto& h : hostiles) {
      const float dist = std::hypot(c.x - h.x, c.z - h.z);
      if (dist < minDist) minDist = dist;
      if (hasLineOfSight(c, h)) {
        ++visibleCount;
      }
    }

    const float meetsMinDist = minDist >= kMinSafeSpawnDist ? 100.0f : 0.0f;
    const float score = meetsMinDist + minDist - static_cast<float>(visibleCount) * 60.0f;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

// --- Canonical 4 Game Modes & 6 Operators Catalog ---
enum class GameModeId : uint8_t {
  Otuken5v5 = 0,
  Raid6v6 = 1,
  SteppeBr = 2,
  CaravanExtraction = 3,
};

struct GameModeSpec {
  GameModeId id;
  const char* code;
  const char* mapCode;
  int32_t targetScore;
  bool allowTpp;
};

inline constexpr std::array<GameModeSpec, 4> kGameModes = {{
    {GameModeId::Otuken5v5, "otuken_5v5", "silk_citadel", 4, false},
    {GameModeId::Raid6v6, "raid_6v6", "caspian_rig", 15, false},
    {GameModeId::SteppeBr, "steppe_br", "orkhon_valley", 7, true},
    {GameModeId::CaravanExtraction, "caravan_extraction", "altai_vault", 1, false},
}};

enum class OperatorId : uint8_t {
  Borte = 0,
  Tugrul = 1,
  Almila = 2,
  Kursad = 3,
  Tomris = 4,
  Bilge = 5,
};

struct OperatorSpec {
  OperatorId id;
  const char* code;
  float cooldownSec;
  float durationSec;
};

inline constexpr std::array<OperatorSpec, 6> kOperators = {{
    {OperatorId::Borte, "borte", 22.0f, 6.0f},
    {OperatorId::Tugrul, "tugrul", 24.0f, 7.0f},
    {OperatorId::Almila, "almila", 20.0f, 4.0f},
    {OperatorId::Kursad, "kursad", 22.0f, 8.0f},
    {OperatorId::Tomris, "tomris", 25.0f, 7.0f},
    {OperatorId::Bilge, "bilge", 28.0f, 16.0f},
}};

}  // namespace sentinels::core
