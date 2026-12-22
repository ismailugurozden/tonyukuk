package com.tonyukuk.sentinels

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * AND-02 (and02-d3) — Weapon Recoil & Ceremonial Kama Finisher Haptics Engine.
 *
 * Uses Android `VibrationEffect.Composition` (API 30+ hardware primitives: THUD, TICK, CLICK,
 * SPIN) with clean waveform amplitude fallbacks on API 26–29 so every weapon in the 7-gun
 * arsenal has a distinct tactile signature.
 */
class WeaponHapticsEngine(context: Context) {

    @Volatile
    var enabled: Boolean = true

    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        vm?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

    fun playWeaponRecoil(weaponId: String) {
        if (!enabled) return
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val comp = VibrationEffect.startComposition()
            when (weaponId) {
                "bora338" -> {
                    // Heavy bolt-action punch + metallic bolt-cycle click
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 1.0f, 0)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.65f, 38)
                }
                "turan12" -> {
                    // Broad 12-gauge shotgun kick
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.95f, 0)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.70f, 22)
                }
                "kirgiz9" -> {
                    // Rapid, tight 9mm SMG snap
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.45f, 0)
                }
                "sarsilmaz9x" -> {
                    // Crisp sidearm slide snap
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.55f, 0)
                }
                "kama" -> {
                    playKamaFinisher()
                    return
                }
                "ak38" -> {
                    // Punchy 7.62mm Kalashnikov thump
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.78f, 0)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.42f, 16)
                }
                else -> {
                    // MPT-76X disciplined 7.62 NATO rifle impulse
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.72f, 0)
                    comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.38f, 14)
                }
            }
            vib.vibrate(comp.compose())
            return
        }

        // API 26–29 amplitude waveform fallback
        val (timings, amps) = when (weaponId) {
            "bora338" -> longArrayOf(0, 32, 22, 18) to intArrayOf(0, 255, 0, 145)
            "turan12" -> longArrayOf(0, 28, 16, 16) to intArrayOf(0, 240, 0, 130)
            "kirgiz9" -> longArrayOf(0, 9) to intArrayOf(0, 110)
            "sarsilmaz9x" -> longArrayOf(0, 12) to intArrayOf(0, 135)
            "kama" -> longArrayOf(0, 18, 26, 42) to intArrayOf(0, 160, 0, 255)
            else -> longArrayOf(0, 14, 16, 10) to intArrayOf(0, 185, 0, 105)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vib.vibrate(VibrationEffect.createWaveform(timings, amps, -1))
        }
    }

    fun playKamaFinisher() {
        if (!enabled) return
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val comp = VibrationEffect.startComposition()
                .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.65f, 0)
                .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.85f, 34)
                .addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 1.0f, 24)
            vib.vibrate(comp.compose())
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vib.vibrate(
                VibrationEffect.createWaveform(
                    longArrayOf(0, 18, 28, 44),
                    intArrayOf(0, 150, 0, 255),
                    -1
                )
            )
        }
    }

    fun playHitConfirmation(isHeadshot: Boolean) {
        if (!enabled) return
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val comp = VibrationEffect.startComposition()
            if (isHeadshot) {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.9f, 0)
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.85f, 22)
            } else {
                comp.addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.65f, 0)
            }
            vib.vibrate(comp.compose())
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val dur = if (isHeadshot) 26L else 14L
            val amp = if (isHeadshot) 220 else 140
            vib.vibrate(VibrationEffect.createOneShot(dur, amp))
        }
    }
}
