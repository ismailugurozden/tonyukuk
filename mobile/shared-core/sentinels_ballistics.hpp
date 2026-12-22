#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

namespace sentinels::core {

enum class WeaponId : uint8_t {
  Mpt76x = 0,
  Sar9x = 1,
  Bora12x = 2,
  KarguSmg = 3,
  TuranLmg = 4,
  KamaBlade = 5,
};

struct WeaponBallisticSpec {
  WeaponId id;
  float baseDamage;
  float headshotMultiplier;
  float armorPenetration;   // 0.0 - 1.0 fraction bypassing ceramic plates
  float rpm;
  float hitscanRangeMeters; // Hybrid ballistics: hitscan inside range, projectile beyond
  float muzzleVelocityMps;
  float recoilKickRad;
  uint16_t magSize;
};

struct DamageOutcome {
  int32_t hpDamage;
  int32_t armorDamage;
  int32_t remainingHp;
  int32_t remainingArmor;
  bool lethal;
  bool usedHitscan;
};

inline constexpr std::array<WeaponBallisticSpec, 6> kWeaponSpecs = {{
    {WeaponId::Mpt76x, 28.0f, 2.0f, 0.58f, 650.0f, 42.0f, 820.0f, 0.018f, 30},
    {WeaponId::Sar9x, 22.0f, 1.85f, 0.35f, 420.0f, 28.0f, 390.0f, 0.014f, 15},
    {WeaponId::Bora12x, 78.0f, 2.4f, 0.85f, 52.0f, 70.0f, 940.0f, 0.048f, 5},
    {WeaponId::KarguSmg, 19.0f, 1.75f, 0.38f, 880.0f, 24.0f, 440.0f, 0.012f, 36},
    {WeaponId::TuranLmg, 26.0f, 1.85f, 0.62f, 700.0f, 38.0f, 790.0f, 0.022f, 75},
    {WeaponId::KamaBlade, 85.0f, 1.5f, 1.0f, 90.0f, 2.6f, 0.0f, 0.0f, 0},
}};

[[nodiscard]] inline const WeaponBallisticSpec& getWeaponSpec(WeaponId id) noexcept {
  const auto index = static_cast<size_t>(id);
  return kWeaponSpecs[index < kWeaponSpecs.size() ? index : 0];
}

// Deterministic hybrid ballistics & ceramic armor resolution (mirrors src/game/combatDamage.ts)
[[nodiscard]] inline DamageOutcome resolveCombatHit(
    WeaponId weaponId,
    float distanceMeters,
    bool isHeadshot,
    int32_t targetHp,
    int32_t targetArmor) noexcept {
  const auto& spec = getWeaponSpec(weaponId);
  const float safeDist = std::max(0.0f, distanceMeters);
  const bool usedHitscan = safeDist <= spec.hitscanRangeMeters;

  // Mild distance falloff beyond hitscan range (capped at 65% floor)
  float rangeFactor = 1.0f;
  if (!usedHitscan && spec.hitscanRangeMeters > 0.0f) {
    const float excess = safeDist - spec.hitscanRangeMeters;
    rangeFactor = std::clamp(1.0f - (excess / 120.0f) * 0.35f, 0.65f, 1.0f);
  }

  const float rawDamage =
      spec.baseDamage * rangeFactor * (isHeadshot ? spec.headshotMultiplier : 1.0f);

  const int32_t safeArmor = std::max<int32_t>(0, targetArmor);
  const int32_t safeHp = std::max<int32_t>(0, targetHp);

  int32_t armorDamage = 0;
  int32_t hpDamage = 0;

  if (safeArmor > 0) {
    const float directHp = rawDamage * spec.armorPenetration;
    const float absorbedByPlate = rawDamage - directHp;
    const auto plateHit = static_cast<int32_t>(std::lround(absorbedByPlate));
    armorDamage = std::min(safeArmor, plateHit);
    const int32_t overflow = std::max<int32_t>(0, plateHit - safeArmor);
    hpDamage = static_cast<int32_t>(std::lround(directHp)) + overflow;
  } else {
    hpDamage = static_cast<int32_t>(std::lround(rawDamage));
  }

  const int32_t remainingArmor = std::max<int32_t>(0, safeArmor - armorDamage);
  const int32_t remainingHp = std::max<int32_t>(0, safeHp - hpDamage);

  return DamageOutcome{
      hpDamage,
      armorDamage,
      remainingHp,
      remainingArmor,
      remainingHp <= 0,
      usedHitscan,
  };
}

}  // namespace sentinels::core
