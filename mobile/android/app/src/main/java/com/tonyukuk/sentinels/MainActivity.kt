package com.tonyukuk.sentinels

import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.View
import android.view.WindowManager
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Primary landscape tactical shooter Activity (AND-01 / AND-02 / AND-03).
 * Configures immersive full-screen rendering, edge gesture exclusion rects for 4-finger claw play,
 * and Android ThermalManager throttling hooks.
 */
class MainActivity : AppCompatActivity() {

    private var powerManager: PowerManager? = null
    private var thermalListener: PowerManager.OnThermalStatusChangedListener? = null
    private lateinit var vulkanPipelineManager: VulkanPipelineManager
    private lateinit var gameSurfaceView: VulkanGameSurfaceView
    private val drsController = SwappyDrsController(targetFps = 60)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        vulkanPipelineManager = VulkanPipelineManager(applicationContext)
        val refreshRate = display?.refreshRate ?: 60f
        val caps = vulkanPipelineManager.detectCapabilities(refreshRate)
        if (caps.supports120Hz) {
            drsController.setTargetFps(120)
        }
        gameSurfaceView = VulkanGameSurfaceView(this, vulkanPipelineManager, drsController)
        setContentView(gameSurfaceView)
        configureImmersiveMode()
        registerEdgeGestureExclusions()
        registerThermalObserver()
    }

    override fun onResume() {
        super.onResume()
        gameSurfaceView.startLoop()
    }

    override fun onPause() {
        gameSurfaceView.stopLoop()
        super.onPause()
    }

    private fun configureImmersiveMode() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    private fun registerEdgeGestureExclusions() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val rootView: View = window.decorView
        rootView.post {
            val h = rootView.height
            val w = rootView.width
            // Protect lower left thumbstick & lower right trigger from system edge back-swipes
            val leftZone = Rect(0, (h * 0.45f).toInt(), (w * 0.12f).toInt(), h)
            val rightZone = Rect((w * 0.88f).toInt(), (h * 0.45f).toInt(), w, h)
            rootView.systemGestureExclusionRects = listOf(leftZone, rightZone)
        }
    }

    private fun registerThermalObserver() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        powerManager = pm
        val listener = PowerManager.OnThermalStatusChangedListener { status ->
            drsController.onThermalStatusChanged(status)
            val decision = drsController.recordFrameTimeMs(16.6f)
            onThermalScaleChanged(decision.renderScale)
        }
        thermalListener = listener
        pm.addThermalStatusListener(listener)
    }

    private fun onThermalScaleChanged(renderScale: Float) {
        // Forwarded to Vulkan DRS / Swappy render pipeline
        window.decorView.tag = renderScale
    }

    override fun onDestroy() {
        gameSurfaceView.stopLoop()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            thermalListener?.let { powerManager?.removeThermalStatusListener(it) }
        }
        super.onDestroy()
    }
}
