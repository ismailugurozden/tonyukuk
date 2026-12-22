package com.tonyukuk.sentinels

import android.content.Context
import android.graphics.Rect
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.view.View
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.sign

/**
 * AND-02: Android SensorManager Game Rotation Vector gyroscope controller
 * with drift-canceling low-pass filter, sensitivity curves, and Gesture Exclusion Rects
 * for 2-Thumb / 4-Claw drag-and-drop HUD customization.
 */
enum class GyroCurveMode { LINEAR, EXPONENTIAL, PRECISION_ADS }

data class HudButtonLayout(
    val id: String,
    val offsetX: Float = 0f,
    val offsetY: Float = 0f,
    val scale: Float = 1.0f,
    val opacity: Float = 0.92f
)

class GyroAndHudEditor(
    context: Context,
    private val onGyroLookDelta: (dYawRad: Float, dPitchRad: Float) -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val rotationSensor: Sensor? =
        sensorManager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)

    private val rotationMatrix = FloatArray(9)
    private val orientationAngles = FloatArray(3)

    private var lastPitchRad: Float? = null
    private var lastYawRad: Float? = null
    private var filteredYawDelta = 0f
    private var filteredPitchDelta = 0f

    var curveMode: GyroCurveMode = GyroCurveMode.PRECISION_ADS
    var sensitivity: Float = 1.0f
    var isAdsActive: Boolean = false

    private val customLayouts = mutableMapOf<String, HudButtonLayout>()

    fun startGyro() {
        rotationSensor?.let {
            lastPitchRad = null
            lastYawRad = null
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }
    }

    fun stopGyro() {
        sensorManager.unregisterListener(this)
        lastPitchRad = null
        lastYawRad = null
    }

    fun recalibrateZeroPoint() {
        lastPitchRad = null
        lastYawRad = null
        filteredYawDelta = 0f
        filteredPitchDelta = 0f
    }

    fun updateButtonLayout(layout: HudButtonLayout) {
        customLayouts[layout.id] = layout.copy(
            offsetX = layout.offsetX.coerceIn(-180f, 180f),
            offsetY = layout.offsetY.coerceIn(-180f, 180f),
            scale = layout.scale.coerceIn(0.75f, 1.35f),
            opacity = layout.opacity.coerceIn(0.45f, 1.0f)
        )
    }

    fun resetLayouts() {
        customLayouts.clear()
    }

    fun getButtonLayout(id: String): HudButtonLayout = customLayouts[id] ?: HudButtonLayout(id)

    /**
     * Prevents Android OEM back-swipe gestures from swallowing left-thumbstick
     * or right-fire touches near screen edges (API 29+).
     */
    fun applyCombatGestureExclusion(rootView: View) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            rootView.post {
                val h = rootView.height
                val w = rootView.width
                val edgeStrip = (w * 0.08f).toInt().coerceAtLeast(48)
                val lowerTop = (h * 0.45f).toInt()
                rootView.systemGestureExclusionRects = listOf(
                    Rect(0, lowerTop, edgeStrip, h),
                    Rect(w - edgeStrip, lowerTop, w, h)
                )
            }
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_GAME_ROTATION_VECTOR) return
        SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
        SensorManager.getOrientation(rotationMatrix, orientationAngles)

        val yawRad = orientationAngles[0]
        val pitchRad = orientationAngles[1]
        val prevYaw = lastYawRad
        val prevPitch = lastPitchRad
        lastYawRad = yawRad
        lastPitchRad = pitchRad
        if (prevYaw == null || prevPitch == null) return

        val rawDegYaw = Math.toDegrees((yawRad - prevYaw).toDouble()).toFloat()
        val rawDegPitch = Math.toDegrees((pitchRad - prevPitch).toDouble()).toFloat()

        // Complementary low-pass smoothing (alpha = 0.72) to strip MEMS jitter
        filteredYawDelta = filteredYawDelta * 0.28f + rawDegYaw * 0.72f
        filteredPitchDelta = filteredPitchDelta * 0.28f + rawDegPitch * 0.72f

        val shapedYaw = shapeAxisDeg(filteredYawDelta, curveMode, isAdsActive)
        val shapedPitch = shapeAxisDeg(filteredPitchDelta, curveMode, isAdsActive)
        val scale = (if (isAdsActive) 0.65f else 1.0f) * sensitivity.coerceIn(0.3f, 2.0f)

        val dYaw = Math.toRadians((-shapedYaw * scale).toDouble()).toFloat()
        val dPitch = Math.toRadians((shapedPitch * scale).toDouble()).toFloat()
        if (dYaw != 0f || dPitch != 0f) {
            onGyroLookDelta(dYaw, dPitch)
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    companion object {
        fun shapeAxisDeg(
            deltaDeg: Float,
            curve: GyroCurveMode,
            isAds: Boolean,
            deadzoneDeg: Float = 0.08f
        ): Float {
            if (!deltaDeg.isFinite() || abs(deltaDeg) < deadzoneDeg) return 0f
            val clamped = deltaDeg.coerceIn(-12f, 12f)
            val norm = abs(clamped) / 12f
            return when (curve) {
                GyroCurveMode.LINEAR -> clamped
                GyroCurveMode.EXPONENTIAL -> sign(clamped) * norm.pow(1.45f) * 12f
                GyroCurveMode.PRECISION_ADS -> {
                    if (isAds) sign(clamped) * norm.pow(1.70f) * 9.5f
                    else sign(clamped) * norm.pow(1.20f) * 12f
                }
            }
        }
    }
}
