#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <span>

#include "sentinels_rules.hpp"

namespace sentinels::core {

// --- 6-Operator Tactical Ability Runtime (exact parity with src/game/operatorAbilities.ts) ---
enum class AbilityState : uint8_t {
  Ready = 0,
  Active = 1,
  Cooldown = 2,
};

struct PlayerAbilityRuntime {
  OperatorId operatorId = OperatorId::Borte;
  AbilityState state = AbilityState::Ready;
  float timerSec = 0.0f;
  int32_t hp = 100;
  int32_t maxHp = 100;
  int32_t armor = 50;
  int32_t maxArmor = 50;
  int32_t shieldHp = 0;
  bool thermalActive = false;
  bool cloakActive = false;
  int32_t turretHp = 0;
  float turretLifeSec = 0.0f;
};

struct BotActor {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float yaw = 0.0f;
  bool alive = true;
  bool alerted = false;
  float stunTimerSec = 0.0f;
};

[[nodiscard]] inline const OperatorSpec& getOperatorSpec(OperatorId id) noexcept {
  const auto idx = static_cast<size_t>(id);
  return kOperators[idx < kOperators.size() ? idx : 0];
}

[[nodiscard]] inline constexpr float getArmorPlateDurationSec(OperatorId id) noexcept {
  // Almila passive: +25% faster armor plate equip (1.05s vs 1.4s)
  return id == OperatorId::Almila ? 1.05f : 1.4f;
}

template <typename LosPredicate>
inline bool triggerOperatorAbility(
    PlayerAbilityRuntime& player,
    float px,
    float py,
    float pz,
    float yaw,
    std::span<BotActor> enemies,
    LosPredicate hasLineOfSight) noexcept {
  if (player.state != AbilityState::Ready) return false;
  const auto& spec = getOperatorSpec(player.operatorId);
  player.state = AbilityState::Active;
  player.timerSec = spec.durationSec;

  const float fwdX = -std::sin(yaw);
  const float fwdZ = -std::cos(yaw);

  switch (player.operatorId) {
    case OperatorId::Borte:
      player.thermalActive = true;
      break;
    case OperatorId::Tugrul:
      player.shieldHp = 350;
      for (auto& e : enemies) {
        if (!e.alive) continue;
        const float dx = e.x - px;
        const float dz = e.z - pz;
        const float horizDist = std::hypot(dx, dz);
        const float dist3D = std::hypot(horizDist, e.y - py);
        if (dist3D >= 14.0f) continue;
        const bool inFront =
            horizDist < 1e-4f || ((dx / horizDist) * fwdX + (dz / horizDist) * fwdZ) > 0.35f;
        if (inFront && hasLineOfSight(px, pz, e.x, e.z)) {
          e.stunTimerSec = std::max(e.stunTimerSec, 2.5f);
        }
      }
      break;
    case OperatorId::Almila:
      player.hp = std::min(player.maxHp, player.hp + 45);
      player.armor = std::min(player.maxArmor, player.armor + 25);
      break;
    case OperatorId::Kursad:
      for (auto& e : enemies) {
        if (!e.alive) continue;
        const float dist3D = std::hypot(std::hypot(e.x - px, e.z - pz), e.y - py);
        if (dist3D <= 16.0f && hasLineOfSight(px, pz, e.x, e.z)) {
          e.stunTimerSec = std::max(e.stunTimerSec, 5.5f);
        }
      }
      break;
    case OperatorId::Tomris:
      player.cloakActive = true;
      break;
    case OperatorId::Bilge:
      player.turretHp = 200;
      player.turretLifeSec = spec.durationSec;
      break;
  }
  return true;
}

inline void breakCloakOnFire(PlayerAbilityRuntime& player) noexcept {
  if (player.operatorId == OperatorId::Tomris && player.cloakActive) {
    player.cloakActive = false;
    if (player.state == AbilityState::Active) {
      player.state = AbilityState::Cooldown;
      player.timerSec = getOperatorSpec(player.operatorId).cooldownSec;
    }
  }
}

inline void stepOperatorAbility(PlayerAbilityRuntime& player, float dt) noexcept {
  const float safeDt = std::max(0.0f, dt);
  if (player.turretLifeSec > 0.0f) {
    player.turretLifeSec = std::max(0.0f, player.turretLifeSec - safeDt);
    if (player.turretLifeSec == 0.0f) {
      player.turretHp = 0;
    }
  }
  if (player.state == AbilityState::Ready) return;
  player.timerSec = std::max(0.0f, player.timerSec - safeDt);
  if (player.timerSec > 0.0f) return;

  if (player.state == AbilityState::Active) {
    player.state = AbilityState::Cooldown;
    player.timerSec = getOperatorSpec(player.operatorId).cooldownSec;
    player.thermalActive = false;
    player.cloakActive = false;
    player.shieldHp = 0;
  } else {
    player.state = AbilityState::Ready;
    player.timerSec = 0.0f;
  }
}

// --- Tactical Bot AI Perception & Cover Slab Math (mirrors src/game/tacticalAi.ts) ---
struct CoverBox2D {
  float minX;
  float maxX;
  float minZ;
  float maxZ;
};

[[nodiscard]] inline bool segmentIntersectsBox2D(
    float ax, float az, float bx, float bz, const CoverBox2D& box) noexcept {
  const float dx = bx - ax;
  const float dz = bz - az;
  float tmin = 0.0f;
  float tmax = 1.0f;

  if (std::fabs(dx) < 1e-6f) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    float t1 = (box.minX - ax) / dx;
    float t2 = (box.maxX - ax) / dx;
    if (t1 > t2) std::swap(t1, t2);
    tmin = std::max(tmin, t1);
    tmax = std::min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (std::fabs(dz) < 1e-6f) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    float t1 = (box.minZ - az) / dz;
    float t2 = (box.maxZ - az) / dz;
    if (t1 > t2) std::swap(t1, t2);
    tmin = std::max(tmin, t1);
    tmax = std::min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return tmax >= 0.0f && tmin <= 1.0f;
}

struct VisionCheckInput {
  float enemyX;
  float enemyZ;
  float enemyYaw;
  float targetX;
  float targetZ;
  float maxRange;
  float halfFovRad = 1.15f;
  float proximityRadius = 6.2f;
  bool isTargetCloaked = false;
  bool isTargetInSmoke = false;
  bool isTargetCrouching = false;
  bool hasLineOfSight = true;
};

[[nodiscard]] inline bool canEnemyPerceiveTarget(const VisionCheckInput& in) noexcept {
  if (in.isTargetCloaked || in.isTargetInSmoke || !in.hasLineOfSight) {
    return false;
  }
  const float dx = in.targetX - in.enemyX;
  const float dz = in.targetZ - in.enemyZ;
  const float dist = std::hypot(dx, dz);
  const float effectiveRange = in.isTargetCrouching ? in.maxRange * 0.85f : in.maxRange;
  if (dist > effectiveRange) return false;
  if (dist <= in.proximityRadius) return true;

  const float fwdX = std::sin(in.enemyYaw);
  const float fwdZ = std::cos(in.enemyYaw);
  const float dot = (dx * fwdX + dz * fwdZ) / std::max(0.0001f, dist);
  return dot >= std::cos(in.halfFovRad);
}

enum class SoundKind : uint8_t {
  Silent = 0,
  GunshotLoud = 1,
  GunshotSuppressed = 2,
  FootstepRun = 3,
  Explosion = 4,
};

struct SoundEval {
  bool heard;
  float urgency;
};

[[nodiscard]] inline SoundEval evaluateSoundStimulus(
    float soundX, float soundZ, float enemyX, float enemyZ, SoundKind kind) noexcept {
  if (kind == SoundKind::Silent) return SoundEval{false, 0.0f};
  float maxRadius = 0.0f;
  switch (kind) {
    case SoundKind::GunshotLoud:
      maxRadius = 44.0f;
      break;
    case SoundKind::GunshotSuppressed:
      maxRadius = 13.0f;
      break;
    case SoundKind::FootstepRun:
      maxRadius = 13.5f;
      break;
    case SoundKind::Explosion:
      maxRadius = 56.0f;
      break;
    case SoundKind::Silent:
    default:
      return SoundEval{false, 0.0f};
  }
  const float dist = std::hypot(soundX - enemyX, soundZ - enemyZ);
  if (dist > maxRadius) return SoundEval{false, 0.0f};
  const float urgency = std::max(0.15f, 1.0f - dist / maxRadius);
  return SoundEval{true, urgency};
}

inline int32_t alertSquadmates(
    float originX, float originZ, float alertRadius, std::span<BotActor> squad) noexcept {
  int32_t woken = 0;
  for (auto& ally : squad) {
    if (!ally.alive || ally.stunTimerSec > 0.0f || ally.alerted) continue;
    if (std::hypot(ally.x - originX, ally.z - originZ) <= alertRadius) {
      ally.alerted = true;
      ++woken;
    }
  }
  return woken;
}

}  // namespace sentinels::core
