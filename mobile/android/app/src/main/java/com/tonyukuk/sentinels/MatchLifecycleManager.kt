package com.tonyukuk.sentinels

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner

/**
 * AND-03: Activity / ProcessLifecycleOwner recovery manager and offline bot drill controller.
 * Preserves match state across 15-second background transitions (calls, notifications)
 * and evaluates offline bot training drills via the shared C++20 core.
 */
class MatchLifecycleManager(
    private val onResumeHot: () -> Unit,
    private val onPausedRecovery: () -> Unit,
    private val onSessionExpired: () -> Unit
) : DefaultLifecycleObserver {

    enum class OfflineDrill(val coreIndex: Int, val labelTr: String, val labelEn: String) {
        TARGET_RANGE(0, "Hedef Poligonu (10 Bot)", "Target Range (10 Bots)"),
        SQUAD_SKIRMISH(1, "5v5 Çevrimdışı Çatışma", "5v5 Offline Skirmish"),
        CLUTCH_1V3(2, "1v3 Bomba Kurtarma", "1v3 Bomb Retake Clutch")
    }

    private var backgroundedAtMs: Long? = null
    var inActiveMatch: Boolean = false
    var isOnlineMatch: Boolean = false

    override fun onStop(owner: LifecycleOwner) {
        if (inActiveMatch) {
            backgroundedAtMs = System.currentTimeMillis()
        }
    }

    override fun onStart(owner: LifecycleOwner) {
        val bgAt = backgroundedAtMs ?: return
        backgroundedAtMs = null
        if (!inActiveMatch) return

        val now = System.currentTimeMillis()
        when (NativeCoreBridge.evaluateLifecycleResume(bgAt, now, isOnlineMatch)) {
            NativeCoreBridge.ResumeDecision.RESUME_HOT -> onResumeHot()
            NativeCoreBridge.ResumeDecision.PAUSED_RECOVERY -> onPausedRecovery()
            NativeCoreBridge.ResumeDecision.SESSION_EXPIRED -> {
                inActiveMatch = false
                onSessionExpired()
            }
        }
    }

    fun finishOfflineDrill(
        drill: OfflineDrill,
        eliminations: Int,
        headshots: Int,
        shotsHit: Int,
        shotsFired: Int,
        elapsedSec: Float,
        objectiveDone: Boolean
    ): NativeCoreBridge.OfflineDrillScore {
        return NativeCoreBridge.evaluateOfflineDrill(
            drillMode = drill.coreIndex,
            eliminations = eliminations,
            headshots = headshots,
            shotsHit = shotsHit,
            shotsFired = shotsFired,
            elapsedSec = elapsedSec,
            objectiveDone = objectiveDone
        )
    }
}
