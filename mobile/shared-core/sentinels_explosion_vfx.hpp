#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

namespace sentinels::core {

enum class ExplosionKind : uint8_t {
  Barrel = 0,
  Grenade = 1,
  Bomb = 2,
  Turret = 3,
  Mortar = 4,
  Emp = 5,
};

struct ExplosionKindConfig {
  float durationSec;
  float scorchRadius;
  float lightIntensity;
  uint32_t lightColor;
  uint32_t flashColor;
  uint32_t fireCoreColor;
  uint32_t fireMidColor;
  uint32_t fireEdgeColor;
  uint32_t ringColor;
  uint32_t smokeBaseColor;
  uint32_t sparkPrimaryColor;
  uint32_t sparkSecondaryColor;
  uint32_t debrisColor;
  uint16_t sparkCount;
  uint16_t emberCount;
  uint16_t debrisCount;
  float cameraTraumaBoost;
};

struct ExplosionPhaseSample {
  float progress;
  float flashScale;
  float flashOpacity;
  float innerFireScale;
  float innerFireProgress;
  float innerFireOpacity;
  float outerFireScale;
  float outerFireProgress;
  float outerFireOpacity;
  float outerFireRise;
  float shockRingScale;
  float shockRingOpacity;
  float domeScale;
  float domeOpacity;
  float plumeScaleY;
  float plumeScaleXZ;
  float plumeOpacity;
  float smokeHeatGlow;
  float smokeEnvelope;
  bool done;
};

struct ExplosionPoolSlotState {
  bool active;
  float age;
};

inline constexpr size_t kParticlePoolSize = 280;
inline constexpr size_t kExplosionPoolSize = 8;
inline constexpr size_t kScorchPoolSize = 12;

inline constexpr std::array<ExplosionKindConfig, 6> kExplosionConfigs = {{
    // Barrel
    {3.4f, 3.6f, 145.0f, 0xff7b29, 0xfff7d1, 0xffea8a, 0xff5a0c, 0x7c1505, 0xffbd59, 0x26211d,
     0xfff08a, 0xff6b1a, 0x1e1a17, 30, 24, 16, 0.25f},
    // Grenade
    {3.0f, 2.9f, 125.0f, 0xff7b29, 0xfff7d1, 0xffea8a, 0xff5a0c, 0x7c1505, 0xffbd59, 0x26211d,
     0xfff08a, 0xff6b1a, 0x1e1a17, 28, 20, 14, 0.18f},
    // Bomb
    {4.8f, 5.8f, 240.0f, 0xff7b29, 0xfff7d1, 0xffea8a, 0xff5a0c, 0x7c1505, 0xffbd59, 0x26211d,
     0xfff08a, 0xff6b1a, 0x1e1a17, 44, 36, 22, 0.72f},
    // Turret
    {2.2f, 1.9f, 95.0f, 0x38bdf8, 0xe0f2fe, 0xbae6fd, 0x0ea5e9, 0x1e3a5f, 0x38bdf8, 0x1e242b,
     0x7dd3fc, 0xfbbf24, 0x1f2937, 24, 16, 12, 0.12f},
    // Mortar
    {3.8f, 4.4f, 165.0f, 0xff7b29, 0xfff7d1, 0xffea8a, 0xff5a0c, 0x7c1505, 0xffbd59, 0x26211d,
     0xfff08a, 0xff6b1a, 0x1e1a17, 34, 26, 18, 0.38f},
    // Emp
    {1.5f, 1.2f, 85.0f, 0x38bdf8, 0xe0f2fe, 0x7dd3fc, 0x0284c7, 0x0c4a6e, 0x38bdf8, 0x1e293b,
     0x7dd3fc, 0x2dd4bf, 0x334155, 26, 14, 6, 0.22f},
}};

inline const ExplosionKindConfig& getExplosionConfig(ExplosionKind kind) {
  const auto idx = static_cast<size_t>(kind);
  return kExplosionConfigs[idx < kExplosionConfigs.size() ? idx : 0];
}

namespace detail {
inline float clamp01(float v) {
  if (v <= 0.0f) return 0.0f;
  if (v >= 1.0f) return 1.0f;
  return v;
}

inline float easeOutCubic(float t) {
  const float inv = 1.0f - clamp01(t);
  return 1.0f - inv * inv * inv;
}

inline float easeOutQuart(float t) {
  const float inv = 1.0f - clamp01(t);
  return 1.0f - inv * inv * inv * inv;
}
}  // namespace detail

/**
 * Deterministic layered 3D explosion timeline shared across Web, Android Vulkan, and iOS Metal.
 * Exact parity with src/game/explosionMath.ts.
 */
inline ExplosionPhaseSample evaluateExplosionPhase(
    float ageSec,
    float durationSec,
    float baseScale) {
  const float dur = std::max(0.5f, durationSec);
  const float s = std::max(0.25f, baseScale);
  const float age = std::max(0.0f, ageSec);
  const float progress = detail::clamp01(age / dur);

  // 1. White-hot incandescent flash core (0 -> 0.30s)
  const float flashDur = std::min(0.32f, dur * 0.16f);
  const float flashT = detail::clamp01(age / flashDur);
  const float flashScale = s * (0.55f + 2.1f * detail::easeOutQuart(flashT));
  const float flashOpacity = age <= flashDur ? std::pow(1.0f - flashT, 1.45f) : 0.0f;

  // 2. Inner turbulent plasma fireball (0 -> 0.92s)
  const float innerDur = std::min(0.96f, dur * 0.38f);
  const float innerT = detail::clamp01(age / innerDur);
  const float innerFireScale = s * (0.65f + 2.85f * detail::easeOutCubic(innerT));
  const float innerFireOpacity = age <= innerDur ? std::pow(1.0f - innerT, 1.05f) * 0.98f : 0.0f;

  // 3. Outer rolling orange-to-crimson fireball shell (0 -> 1.32s)
  const float outerDur = std::min(1.38f, dur * 0.48f);
  const float outerT = detail::clamp01(age / outerDur);
  const float outerFireScale = s * (0.62f + 3.25f * detail::easeOutCubic(outerT));
  const float outerFireOpacity =
      age <= outerDur
          ? ((outerT < 0.1f ? outerT / 0.1f : std::pow(1.0f - (outerT - 0.1f) / 0.9f, 1.15f)) *
             0.96f)
          : 0.0f;
  const float outerFireRise = s * (0.35f + 2.05f * detail::easeOutCubic(outerT));

  // 4. Flat ground shockwave ring (0 -> 0.68s)
  const float ringDur = std::min(0.72f, dur * 0.32f);
  const float ringT = detail::clamp01(age / ringDur);
  const float shockRingScale = s * (0.7f + 8.0f * detail::easeOutQuart(ringT));
  const float shockRingOpacity = age <= ringDur ? std::pow(1.0f - ringT, 1.2f) * 0.96f : 0.0f;

  // 5. Translucent vertical pressure dome (0 -> 0.56s)
  const float domeDur = std::min(0.6f, dur * 0.28f);
  const float domeT = detail::clamp01(age / domeDur);
  const float domeScale = s * (0.58f + 5.6f * detail::easeOutQuart(domeT));
  const float domeOpacity = age <= domeDur ? std::pow(1.0f - domeT, 1.45f) * 0.78f : 0.0f;

  // 6. Jagged vertical flame-tongue plume (0 -> 0.86s)
  const float plumeDur = std::min(0.92f, dur * 0.34f);
  const float plumeT = detail::clamp01(age / plumeDur);
  const float plumeScaleY = s * (0.85f + 4.8f * detail::easeOutQuart(plumeT));
  const float plumeScaleXZ = s * (0.65f + 2.65f * detail::easeOutCubic(plumeT));
  const float plumeOpacity = age <= plumeDur ? std::pow(1.0f - plumeT, 1.15f) * 0.96f : 0.0f;

  // 7. Billowing rising dark soot/smoke plume + warm internal under-glow
  const float heatDur = std::min(1.45f, dur * 0.48f);
  const float smokeHeatGlow =
      age <= heatDur ? std::pow(1.0f - detail::clamp01(age / heatDur), 1.35f) : 0.0f;
  const float smokeFadeIn = detail::clamp01(age / std::min(0.22f, dur * 0.1f));
  const float smokeFadeOut =
      progress < 0.46f
          ? 1.0f
          : (progress >= 1.0f
                 ? 0.0f
                 : std::pow(1.0f - detail::clamp01((progress - 0.46f) / 0.54f), 1.3f));
  const float smokeEnvelope = smokeFadeIn * smokeFadeOut;

  return ExplosionPhaseSample{
      progress,
      flashScale,
      flashOpacity,
      innerFireScale,
      innerT,
      innerFireOpacity,
      outerFireScale,
      outerT,
      outerFireOpacity,
      outerFireRise,
      shockRingScale,
      shockRingOpacity,
      domeScale,
      domeOpacity,
      plumeScaleY,
      plumeScaleXZ,
      plumeOpacity,
      smokeHeatGlow,
      smokeEnvelope,
      age >= dur,
  };
}

/** Picks the first inactive slot, or recycles the oldest active slot when saturated. */
inline size_t selectExplosionPoolIndex(const ExplosionPoolSlotState* slots, size_t count) {
  if (slots == nullptr || count == 0) return 0;
  size_t oldestIdx = 0;
  float oldestAge = -1.0f;
  for (size_t i = 0; i < count; ++i) {
    if (!slots[i].active) return i;
    if (slots[i].age > oldestAge) {
      oldestAge = slots[i].age;
      oldestIdx = i;
    }
  }
  return oldestIdx;
}

}  // namespace sentinels::core
