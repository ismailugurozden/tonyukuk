package com.tonyukuk.sentinels

/**
 * Zero-copy JNI bridge to shared C++20 deterministic simulation core (AND-03).
 */
object NativeCoreBridge {
    init {
        System.loadLibrary("sentinels_jni")
    }

    data class DamageResult(
        val hpDamage: Int,
        val armorDamage: Int,
        val remainingHp: Int,
        val remainingArmor: Int,
        val lethal: Boolean
    )

    data class RoundEconomySnapshot(
        val credits: Int,
        val consecutiveLosses: Int,
        val playerRounds: Int,
        val enemyRounds: Int,
        val roundNumber: Int
    )

    data class EmpRingState(
        val phase: Int,
        val specRadiusMeters: Int,
        val damagePerSec: Int,
        val damOpened: Boolean
    )

    fun resolveHit(
        weaponId: Int,
        distanceMeters: Float,
        isHeadshot: Boolean,
        targetHp: Int,
        targetArmor: Int
    ): DamageResult {
        val raw = nativeResolveHit(weaponId, distanceMeters, isHeadshot, targetHp, targetArmor)
        return DamageResult(raw[0], raw[1], raw[2], raw[3], raw[4] == 1)
    }

    fun resolveEconomy(
        state: RoundEconomySnapshot,
        wonRound: Boolean,
        eliminations: Int,
        plantedOrDefused: Boolean
    ): RoundEconomySnapshot {
        val raw = nativeResolveRoundEconomy(
            state.credits,
            state.consecutiveLosses,
            state.playerRounds,
            state.enemyRounds,
            state.roundNumber,
            wonRound,
            eliminations,
            plantedOrDefused
        )
        return RoundEconomySnapshot(raw[0], raw[1], raw[2], raw[3], raw[4])
    }

    fun evaluateEmpRing(elapsedSec: Float): EmpRingState {
        val raw = nativeEvaluateEmpRing(elapsedSec)
        return EmpRingState(raw[0], raw[1], raw[2], raw[3] == 1)
    }

    fun canEnemyPerceive(
        enemyX: Float,
        enemyZ: Float,
        enemyYaw: Float,
        targetX: Float,
        targetZ: Float,
        maxRange: Float,
        isCloaked: Boolean,
        isInSmoke: Boolean,
        isCrouching: Boolean,
        hasLos: Boolean
    ): Boolean = nativeCanEnemyPerceive(
        enemyX, enemyZ, enemyYaw, targetX, targetZ, maxRange,
        isCloaked, isInSmoke, isCrouching, hasLos
    )

    enum class ResumeDecision { RESUME_HOT, PAUSED_RECOVERY, SESSION_EXPIRED }

    data class OfflineDrillScore(
        val score: Int,
        val accuracyPercent: Int,
        val medalTier: Int,
        val completed: Boolean
    )

    fun getPlateDurationSec(operatorId: Int): Float = nativeGetPlateDurationSec(operatorId)

    fun evaluateLifecycleResume(
        backgroundedAtMs: Long,
        resumedAtMs: Long,
        isOnlineMatch: Boolean
    ): ResumeDecision {
        return when (nativeEvaluateLifecycleResume(backgroundedAtMs, resumedAtMs, isOnlineMatch)) {
            0 -> ResumeDecision.RESUME_HOT
            1 -> ResumeDecision.PAUSED_RECOVERY
            else -> ResumeDecision.SESSION_EXPIRED
        }
    }

    fun evaluateOfflineDrill(
        drillMode: Int,
        eliminations: Int,
        headshots: Int,
        shotsHit: Int,
        shotsFired: Int,
        elapsedSec: Float,
        objectiveDone: Boolean
    ): OfflineDrillScore {
        val raw = nativeEvaluateOfflineDrill(
            drillMode, eliminations, headshots, shotsHit, shotsFired, elapsedSec, objectiveDone
        )
        return OfflineDrillScore(raw[0], raw[1], raw[2], raw[3] == 1)
    }

    data class ExplosionPhaseSample(
        val progress: Float,
        val flashScale: Float,
        val flashOpacity: Float,
        val innerFireScale: Float,
        val innerFireProgress: Float,
        val innerFireOpacity: Float,
        val outerFireScale: Float,
        val outerFireProgress: Float,
        val outerFireOpacity: Float,
        val outerFireRise: Float,
        val shockRingScale: Float,
        val shockRingOpacity: Float,
        val domeScale: Float,
        val domeOpacity: Float,
        val plumeScaleY: Float,
        val plumeScaleXZ: Float,
        val plumeOpacity: Float,
        val smokeHeatGlow: Float,
        val smokeEnvelope: Float,
        val done: Boolean
    )

    fun evaluateExplosionPhase(
        ageSec: Float,
        durationSec: Float,
        baseScale: Float
    ): ExplosionPhaseSample {
        val raw = nativeEvaluateExplosionPhase(ageSec, durationSec, baseScale)
        return ExplosionPhaseSample(
            progress = raw[0],
            flashScale = raw[1],
            flashOpacity = raw[2],
            innerFireScale = raw[3],
            innerFireProgress = raw[4],
            innerFireOpacity = raw[5],
            outerFireScale = raw[6],
            outerFireProgress = raw[7],
            outerFireOpacity = raw[8],
            outerFireRise = raw[9],
            shockRingScale = raw[10],
            shockRingOpacity = raw[11],
            domeScale = raw[12],
            domeOpacity = raw[13],
            plumeScaleY = raw[14],
            plumeScaleXZ = raw[15],
            plumeOpacity = raw[16],
            smokeHeatGlow = raw[17],
            smokeEnvelope = raw[18],
            done = ageSec >= durationSec
        )
    }

    fun selectExplosionPoolIndex(activeFlags: BooleanArray, ages: FloatArray): Int =
        nativeSelectExplosionPoolIndex(activeFlags, ages)

    private external fun nativeResolveHit(
        weaponId: Int,
        distanceMeters: Float,
        isHeadshot: Boolean,
        targetHp: Int,
        targetArmor: Int
    ): IntArray

    private external fun nativeResolveRoundEconomy(
        credits: Int,
        consecutiveLosses: Int,
        playerRounds: Int,
        enemyRounds: Int,
        roundNumber: Int,
        wonRound: Boolean,
        eliminations: Int,
        plantedOrDefused: Boolean
    ): IntArray

    private external fun nativeEvaluateEmpRing(elapsedSec: Float): IntArray

    private external fun nativeCanEnemyPerceive(
        enemyX: Float,
        enemyZ: Float,
        enemyYaw: Float,
        targetX: Float,
        targetZ: Float,
        maxRange: Float,
        isCloaked: Boolean,
        isInSmoke: Boolean,
        isCrouching: Boolean,
        hasLos: Boolean
    ): Boolean

    private external fun nativeGetPlateDurationSec(operatorId: Int): Float

    private external fun nativeEvaluateLifecycleResume(
        backgroundedAtMs: Long,
        resumedAtMs: Long,
        isOnlineMatch: Boolean
    ): Int

    private external fun nativeEvaluateOfflineDrill(
        drillMode: Int,
        eliminations: Int,
        headshots: Int,
        shotsHit: Int,
        shotsFired: Int,
        elapsedSec: Float,
        objectiveDone: Boolean
    ): IntArray

    private external fun nativeEvaluateExplosionPhase(
        ageSec: Float,
        durationSec: Float,
        baseScale: Float
    ): FloatArray

    private external fun nativeSelectExplosionPoolIndex(
        activeFlags: BooleanArray,
        ages: FloatArray
    ): Int
}
