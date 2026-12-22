#include <jni.h>
#include <cstdint>

#include "../../../../../shared-core/sentinels_ai_abilities.hpp"
#include "../../../../../shared-core/sentinels_ballistics.hpp"
#include "../../../../../shared-core/sentinels_explosion_vfx.hpp"
#include "../../../../../shared-core/sentinels_lifecycle.hpp"
#include "../../../../../shared-core/sentinels_rules.hpp"

using namespace sentinels::core;

extern "C" JNIEXPORT jintArray JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeResolveHit(
    JNIEnv* env,
    jobject /*thiz*/,
    jint weaponId,
    jfloat distanceMeters,
    jboolean isHeadshot,
    jint targetHp,
    jint targetArmor) {
  const auto wId = static_cast<WeaponId>(
      weaponId >= 0 && weaponId <= 5 ? weaponId : 0);
  const auto out = resolveCombatHit(
      wId,
      distanceMeters,
      isHeadshot == JNI_TRUE,
      targetHp,
      targetArmor);

  jintArray result = env->NewIntArray(5);
  if (result == nullptr) return nullptr;
  jint payload[5] = {
      out.hpDamage,
      out.armorDamage,
      out.remainingHp,
      out.remainingArmor,
      out.lethal ? 1 : 0,
  };
  env->SetIntArrayRegion(result, 0, 5, payload);
  return result;
}

extern "C" JNIEXPORT jintArray JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeResolveRoundEconomy(
    JNIEnv* env,
    jobject /*thiz*/,
    jint credits,
    jint consecutiveLosses,
    jint playerRounds,
    jint enemyRounds,
    jint roundNumber,
    jboolean wonRound,
    jint eliminations,
    jboolean plantedOrDefused) {
  RoundEconomyState current{credits, consecutiveLosses, playerRounds, enemyRounds, roundNumber};
  const auto next = resolveRoundEconomy(
      current,
      wonRound == JNI_TRUE,
      eliminations,
      plantedOrDefused == JNI_TRUE);

  jintArray result = env->NewIntArray(5);
  if (result == nullptr) return nullptr;
  jint payload[5] = {
      next.credits,
      next.consecutiveLosses,
      next.playerRounds,
      next.enemyRounds,
      next.roundNumber,
  };
  env->SetIntArrayRegion(result, 0, 5, payload);
  return result;
}

extern "C" JNIEXPORT jintArray JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeEvaluateEmpRing(
    JNIEnv* env,
    jobject /*thiz*/,
    jfloat elapsedSec) {
  const auto snap = evaluateEmpRing(elapsedSec);
  jintArray result = env->NewIntArray(4);
  if (result == nullptr) return nullptr;
  jint payload[4] = {
      snap.phase,
      snap.specRadius,
      snap.damagePerSec,
      snap.damOpened ? 1 : 0,
  };
  env->SetIntArrayRegion(result, 0, 4, payload);
  return result;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeCanEnemyPerceive(
    JNIEnv* /*env*/,
    jobject /*thiz*/,
    jfloat enemyX,
    jfloat enemyZ,
    jfloat enemyYaw,
    jfloat targetX,
    jfloat targetZ,
    jfloat maxRange,
    jboolean isCloaked,
    jboolean isInSmoke,
    jboolean isCrouching,
    jboolean hasLos) {
  const bool seen = canEnemyPerceiveTarget(VisionCheckInput{
      enemyX,
      enemyZ,
      enemyYaw,
      targetX,
      targetZ,
      maxRange,
      1.15f,
      6.2f,
      isCloaked == JNI_TRUE,
      isInSmoke == JNI_TRUE,
      isCrouching == JNI_TRUE,
      hasLos == JNI_TRUE,
  });
  return seen ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jfloat JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeGetPlateDurationSec(
    JNIEnv* /*env*/,
    jobject /*thiz*/,
    jint operatorId) {
  const auto opId = static_cast<OperatorId>(
      operatorId >= 0 && operatorId <= 5 ? operatorId : 0);
  return getArmorPlateDurationSec(opId);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeEvaluateLifecycleResume(
    JNIEnv* /*env*/,
    jobject /*thiz*/,
    jlong backgroundedAtMs,
    jlong resumedAtMs,
    jboolean isOnlineMatch) {
  MatchLifecycleSnapshot snap{};
  snap.backgroundedAtMs = backgroundedAtMs > 0 ? static_cast<uint64_t>(backgroundedAtMs) : 0;
  snap = sealLifecycleSnapshot(snap);
  const auto decision = evaluateLifecycleResume(
      snap,
      resumedAtMs > 0 ? static_cast<uint64_t>(resumedAtMs) : 0,
      isOnlineMatch == JNI_TRUE);
  return static_cast<jint>(decision);
}

extern "C" JNIEXPORT jintArray JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeEvaluateOfflineDrill(
    JNIEnv* env,
    jobject /*thiz*/,
    jint drillMode,
    jint eliminations,
    jint headshots,
    jint shotsHit,
    jint shotsFired,
    jfloat elapsedSec,
    jboolean objectiveDone) {
  const auto mode = static_cast<OfflineDrillMode>(
      drillMode >= 0 && drillMode <= 2 ? drillMode : 0);
  const auto res = evaluateOfflineDrill(
      mode,
      eliminations,
      headshots,
      shotsHit,
      shotsFired,
      elapsedSec,
      objectiveDone == JNI_TRUE);

  jintArray out = env->NewIntArray(4);
  if (out == nullptr) return nullptr;
  jint payload[4] = {
      res.score,
      static_cast<jint>(std::lround(res.accuracyPct)),
      static_cast<jint>(res.medal),
      res.completed ? 1 : 0,
  };
  env->SetIntArrayRegion(out, 0, 4, payload);
  return out;
}

extern "C" JNIEXPORT jfloatArray JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeEvaluateExplosionPhase(
    JNIEnv* env,
    jobject /*thiz*/,
    jfloat ageSec,
    jfloat durationSec,
    jfloat baseScale) {
  const auto s = evaluateExplosionPhase(ageSec, durationSec, baseScale);
  jfloatArray out = env->NewFloatArray(19);
  if (out == nullptr) return nullptr;
  jfloat payload[19] = {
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
  };
  env->SetFloatArrayRegion(out, 0, 19, payload);
  return out;
}

extern "C" JNIEXPORT jint JNICALL
Java_com_tonyukuk_sentinels_NativeCoreBridge_nativeSelectExplosionPoolIndex(
    JNIEnv* env,
    jobject /*thiz*/,
    jbooleanArray activeFlags,
    jfloatArray ages) {
  if (activeFlags == nullptr || ages == nullptr) return 0;
  const jsize len = env->GetArrayLength(activeFlags);
  if (len <= 0 || env->GetArrayLength(ages) < len) return 0;
  const jsize capped = len > static_cast<jsize>(kExplosionPoolSize)
      ? static_cast<jsize>(kExplosionPoolSize)
      : len;
  jboolean flagsBuf[kExplosionPoolSize]{};
  jfloat agesBuf[kExplosionPoolSize]{};
  env->GetBooleanArrayRegion(activeFlags, 0, capped, flagsBuf);
  env->GetFloatArrayRegion(ages, 0, capped, agesBuf);

  ExplosionPoolSlotState slots[kExplosionPoolSize]{};
  for (jsize i = 0; i < capped; ++i) {
    slots[i].active = flagsBuf[i] == JNI_TRUE;
    slots[i].age = agesBuf[i];
  }
  return static_cast<jint>(selectExplosionPoolIndex(slots, static_cast<size_t>(capped)));
}
