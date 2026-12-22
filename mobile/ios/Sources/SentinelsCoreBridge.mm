#include "SentinelsCoreBridge.h"

#include "../../shared-core/sentinels_ballistics.hpp"
#include "../../shared-core/sentinels_explosion_vfx.hpp"

using namespace sentinels::core;

extern "C" STDamageResult st_resolve_hit(
    int32_t weaponId,
    float distanceMeters,
    bool isHeadshot,
    int32_t targetHp,
    int32_t targetArmor) {
    const auto wId = static_cast<WeaponId>(
        weaponId >= 0 && weaponId <= 5 ? weaponId : 0);
    const auto r = resolveCombatHit(wId, distanceMeters, isHeadshot, targetHp, targetArmor);
    return STDamageResult{
        r.hpDamage,
        r.armorDamage,
        r.remainingHp,
        r.remainingArmor,
        r.lethal
    };
}

extern "C" STExplosionSample st_evaluate_explosion_phase(
    float ageSec,
    float durationSec,
    float baseScale) {
    const auto s = evaluateExplosionPhase(ageSec, durationSec, baseScale);
    return STExplosionSample{
        s.progress,
        s.flashScale,
        s.flashOpacity,
        s.innerFireScale,
        s.innerFireProgress,
        s.innerFireOpacity,
        s.outerFireScale,
        s.outerFireProgress,
        s.outerFireOpacity,
        s.outerFireRise,
        s.shockRingScale,
        s.shockRingOpacity,
        s.domeScale,
        s.domeOpacity,
        s.plumeScaleY,
        s.plumeScaleXZ,
        s.plumeOpacity,
        s.smokeHeatGlow,
        s.smokeEnvelope,
        s.done
    };
}

extern "C" int32_t st_select_explosion_pool_index(
    const bool* activeFlags,
    const float* ages,
    int32_t count) {
    if (activeFlags == nullptr || ages == nullptr || count <= 0) return 0;
    const int32_t capped = count > static_cast<int32_t>(kExplosionPoolSize)
        ? static_cast<int32_t>(kExplosionPoolSize)
        : count;
    ExplosionPoolSlotState slots[kExplosionPoolSize]{};
    for (int32_t i = 0; i < capped; ++i) {
        slots[i].active = activeFlags[i];
        slots[i].age = ages[i];
    }
    return static_cast<int32_t>(selectExplosionPoolIndex(slots, static_cast<size_t>(capped)));
}
