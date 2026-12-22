#pragma once

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    int32_t hpDamage;
    int32_t armorDamage;
    int32_t remainingHp;
    int32_t remainingArmor;
    bool lethal;
} STDamageResult;

typedef struct {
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
} STExplosionSample;

STDamageResult st_resolve_hit(
    int32_t weaponId,
    float distanceMeters,
    bool isHeadshot,
    int32_t targetHp,
    int32_t targetArmor);

STExplosionSample st_evaluate_explosion_phase(
    float ageSec,
    float durationSec,
    float baseScale);

int32_t st_select_explosion_pool_index(
    const bool* activeFlags,
    const float* ages,
    int32_t count);

#ifdef __cplusplus
}
#endif
