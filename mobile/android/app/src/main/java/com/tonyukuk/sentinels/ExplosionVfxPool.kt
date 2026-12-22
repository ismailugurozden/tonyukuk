package com.tonyukuk.sentinels

/**
 * Zero-GC 8-slot layered 3D explosion VFX pool backed by the shared C++20 timeline core.
 * Matches Web vfxParticles.ts (8 explosions, 12 scorch craters, 280 spark streaks).
 */
class ExplosionVfxPool {
    companion object {
        const val MAX_EXPLOSIONS = 8
        const val MAX_SCORCH_DECALS = 12
        const val MAX_SPARK_PARTICLES = 280

        private val DURATION_BY_KIND = floatArrayOf(3.4f, 3.0f, 4.8f, 2.2f, 3.8f, 1.5f)
    }

    class Slot {
        var active = false
        var age = 0f
        var duration = 3.4f
        var scale = 1f
        var kind = 0
        var x = 0f
        var y = 0f
        var z = 0f
        var lastSample: NativeCoreBridge.ExplosionPhaseSample? = null
    }

    class ScorchDecal {
        var active = false
        var x = 0f
        var y = 0f
        var z = 0f
        var radius = 3.6f
    }

    val slots = Array(MAX_EXPLOSIONS) { Slot() }
    val scorchDecals = Array(MAX_SCORCH_DECALS) { ScorchDecal() }
    private val activeFlagsScratch = BooleanArray(MAX_EXPLOSIONS)
    private val agesScratch = FloatArray(MAX_EXPLOSIONS)
    private var scorchCursor = 0

    fun spawn(x: Float, y: Float, z: Float, scale: Float, kind: Int) {
        val safeKind = kind.coerceIn(0, DURATION_BY_KIND.lastIndex)
        for (i in 0 until MAX_EXPLOSIONS) {
            activeFlagsScratch[i] = slots[i].active
            agesScratch[i] = slots[i].age
        }
        val idx = NativeCoreBridge.selectExplosionPoolIndex(activeFlagsScratch, agesScratch)
            .coerceIn(0, MAX_EXPLOSIONS - 1)
        val slot = slots[idx]
        slot.active = true
        slot.age = 0f
        slot.duration = DURATION_BY_KIND[safeKind]
        slot.scale = scale.coerceAtLeast(0.3f)
        slot.kind = safeKind
        slot.x = x
        slot.y = y
        slot.z = z
        slot.lastSample = NativeCoreBridge.evaluateExplosionPhase(0.016f, slot.duration, slot.scale)

        if (y <= 2.6f) {
            val decal = scorchDecals[scorchCursor]
            decal.active = true
            decal.x = x
            decal.y = (y + 0.045f).coerceAtLeast(0.04f)
            decal.z = z
            decal.radius = 3.2f * slot.scale
            scorchCursor = (scorchCursor + 1) % MAX_SCORCH_DECALS
        }
    }

    fun update(dtSec: Float) {
        for (slot in slots) {
            if (!slot.active) continue
            slot.age += dtSec
            val sample = NativeCoreBridge.evaluateExplosionPhase(slot.age, slot.duration, slot.scale)
            slot.lastSample = sample
            if (sample.done) {
                slot.active = false
                slot.age = 0f
            }
        }
    }

    fun clear() {
        for (slot in slots) {
            slot.active = false
            slot.age = 0f
            slot.lastSample = null
        }
        for (decal in scorchDecals) {
            decal.active = false
        }
        scorchCursor = 0
    }
}
