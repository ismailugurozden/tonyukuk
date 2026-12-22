package com.tonyukuk.sentinels

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * AND-04 — Android Mobile Netcode Client
 *
 * Implements:
 * 1) 24-byte Binary v2 Little-Endian pose framing (exact byte-level parity with
 *    `src/game/binaryProtocolV2.ts`, >85% bandwidth reduction over JSON).
 * 2) Automatic Wi-Fi <-> 5G seamless handover via `ConnectivityManager.NetworkCallback`
 *    and server-issued 10s cryptographic `resumeToken` (`session:resume`).
 * 3) RFC 3550 Adaptive Jitter Buffer (35ms..180ms interpolation playback target).
 */
class MobileNetcodeClient(
    private val context: Context,
    private val endpointUrl: String,
    private val listener: Listener
) {
    interface Listener {
        fun onConnectionState(connected: Boolean, transport: String, rttMs: Int?)
        fun onWelcome(clientId: String, binaryV2: Boolean)
        fun onLobbyJson(json: JSONObject)
        fun onSnapshotJson(json: JSONObject, jitterTargetDelayMs: Int)
        fun onCombatEvent(type: String, payload: JSONObject)
    }

    data class PoseFrame(
        val x: Float,
        val y: Float,
        val z: Float,
        val yaw: Float,
        val pitch: Float,
        val moveBlend: Float,
        val aimBlend: Float,
        val crouchBlend: Float,
        val weaponId: String,
        val skinId: String
    )

    companion object {
        const val BINARY_V2_MAGIC: Byte = 0x53 // 'S'
        const val BINARY_V2_VERSION: Byte = 2
        const val OPCODE_PLAYER_POSE: Byte = 0x01
        const val POSE_FRAME_BYTES = 24

        private val WEAPON_TABLE = listOf(
            "mpt76x", "ak38", "kirgiz9", "bora338", "turan12", "sarsilmaz9x", "kama"
        )
        private val SKIN_TABLE = listOf(
            "otuken_steel", "kultigin_gold", "turquoise_tamga", "bozkurt_obsidian"
        )

        /**
         * Encodes a player pose into the exact 24-byte Binary v2 frame shared with Web & iOS.
         */
        fun encodePoseFrameV2(pose: PoseFrame, clientSeq: Int): ByteArray {
            val buf = ByteBuffer.allocate(POSE_FRAME_BYTES).order(ByteOrder.LITTLE_ENDIAN)
            val wIdx = WEAPON_TABLE.indexOf(pose.weaponId).let { if (it >= 0) it else 0 } and 0x0F
            val sIdx = SKIN_TABLE.indexOf(pose.skinId).let { if (it >= 0) it else 0 } and 0x0F

            buf.put(0, BINARY_V2_MAGIC)
            buf.put(1, BINARY_V2_VERSION)
            buf.put(2, OPCODE_PLAYER_POSE)
            buf.put(3, ((wIdx shl 4) or sIdx).toByte())

            buf.putShort(4, (pose.x.coerceIn(-160f, 160f) * 100f).roundToInt().toShort())
            buf.putShort(6, (pose.y.coerceIn(-10f, 45f) * 100f).roundToInt().toShort())
            buf.putShort(8, (pose.z.coerceIn(-160f, 160f) * 100f).roundToInt().toShort())

            var normYaw = (pose.yaw.toDouble() % (2.0 * PI))
            if (normYaw > PI) normYaw -= 2.0 * PI
            if (normYaw < -PI) normYaw += 2.0 * PI

            buf.putShort(10, (normYaw * 1000.0).roundToInt().toShort())
            buf.putShort(
                12,
                (pose.pitch.coerceIn(-1.727f, 1.727f) * 1000f).roundToInt().toShort()
            )

            buf.put(14, (pose.moveBlend.coerceIn(0f, 1.25f) * 200f).roundToInt().toByte())
            buf.put(15, (pose.aimBlend.coerceIn(0f, 1f) * 255f).roundToInt().toByte())
            buf.put(16, (pose.crouchBlend.coerceIn(0f, 1f) * 255f).roundToInt().toByte())
            buf.put(17, 0)
            buf.putInt(18, clientSeq)

            val checksum = computeChecksum16(buf)
            buf.putShort(22, checksum.toShort())
            return buf.array()
        }

        private fun computeChecksum16(buf: ByteBuffer): Int {
            var acc = 0x5A3C
            var i = 0
            while (i < 22) {
                val word = buf.getShort(i).toInt() and 0xFFFF
                acc = (acc xor word) and 0xFFFF
                acc = ((acc shl 3) or (acc ushr 13)) and 0xFFFF
                i += 2
            }
            return acc
        }
    }

    /** RFC 3550 EWMA adaptive jitter tracker for 4G/5G cellular variance */
    class AdaptiveJitterTracker {
        private var lastArrivalMs: Long? = null
        private var lastServerMs: Long? = null
        private var jitterMs = 8.0

        fun record(serverTimeMs: Long, arrivalTimeMs: Long): Int {
            val prevArrival = lastArrivalMs
            val prevServer = lastServerMs
            if (prevArrival != null && prevServer != null) {
                val diff = abs((arrivalTimeMs - prevArrival) - (serverTimeMs - prevServer)).toDouble()
                jitterMs += (diff - jitterMs) / 16.0
            }
            lastArrivalMs = arrivalTimeMs
            lastServerMs = serverTimeMs
            return min(180, max(35, (40.0 + jitterMs * 2.2).roundToInt()))
        }

        fun reset() {
            lastArrivalMs = null
            lastServerMs = null
            jitterMs = 8.0
        }
    }

    private val client = OkHttpClient.Builder()
        .pingInterval(5, TimeUnit.SECONDS)
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    private val mainHandler = Handler(Looper.getMainLooper())
    private val disposed = AtomicBoolean(false)
    private val poseSeq = AtomicInteger(0)
    private val jitterTracker = AdaptiveJitterTracker()

    @Volatile private var ws: WebSocket? = null
    @Volatile private var resumeToken: String? = null
    @Volatile private var pendingResumeToken: String? = null
    @Volatile private var inActiveLobby = false
    @Volatile private var binaryV2Enabled = false
    @Volatile private var activeTransport = "wifi"
    @Volatile private var reconnectAttempt = 0
    @Volatile private var lastRttMs: Int? = null

    private var networkCallbackRegistered = false
    private val connectivityManager: ConnectivityManager? =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val caps = connectivityManager?.getNetworkCapabilities(network)
            val nextTransport = when {
                caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "wifi"
                caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "5g"
                else -> "other"
            }
            if (nextTransport != activeTransport && !disposed.get()) {
                activeTransport = nextTransport
                // Trigger seamless Wi-Fi <-> 5G handover using 10s server resumeToken
                initiateSeamlessHandover()
            }
        }
    }

    fun start() {
        disposed.set(false)
        registerNetworkMonitor()
        openSocket()
    }

    fun stop() {
        disposed.set(true)
        inActiveLobby = false
        pendingResumeToken = null
        unregisterNetworkMonitor()
        ws?.close(1000, "client_stop")
        ws = null
    }

    fun quickMatch(
        mode: String,
        callsign: String,
        operatorId: String,
        weaponId: String,
        skinId: String,
        rankedPoints: Int
    ) {
        val payload = JSONObject()
            .put("mode", mode)
            .put("callsign", callsign)
            .put("platform", "android")
            .put("operatorId", operatorId)
            .put("weaponId", weaponId)
            .put("skinId", skinId)
            .put("rankedPoints", rankedPoints)
        sendJson(JSONObject().put("type", "lobby:quickmatch").put("payload", payload))
    }

    fun sendPose(pose: PoseFrame) {
        val socket = ws ?: return
        if (binaryV2Enabled) {
            val bytes = encodePoseFrameV2(pose, poseSeq.incrementAndGet())
            socket.send(bytes.toByteString(0, bytes.size))
            return
        }
        val payload = JSONObject()
            .put("x", pose.x)
            .put("y", pose.y)
            .put("z", pose.z)
            .put("yaw", pose.yaw)
            .put("pitch", pose.pitch)
            .put("moveBlend", pose.moveBlend)
            .put("aimBlend", pose.aimBlend)
            .put("crouchBlend", pose.crouchBlend)
            .put("weaponId", pose.weaponId)
            .put("skinId", pose.skinId)
        sendJson(JSONObject().put("type", "player:pose").put("payload", payload))
    }

    fun sendHitClaim(targetId: String, weaponId: String, isHeadshot: Boolean) {
        val payload = JSONObject()
            .put("targetId", targetId)
            .put("weaponId", weaponId)
            .put("isHeadshot", isHeadshot)
        sendJson(JSONObject().put("type", "player:hit").put("payload", payload))
    }

    private fun initiateSeamlessHandover() {
        if (inActiveLobby && !resumeToken.isNullOrEmpty()) {
            pendingResumeToken = resumeToken
        }
        ws?.close(1001, "network_handover")
        ws = null
        openSocket()
    }

    private fun openSocket() {
        if (disposed.get()) return
        val request = Request.Builder().url(endpointUrl).build()
        ws = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                reconnectAttempt = 0
                listener.onConnectionState(true, activeTransport, lastRttMs)
                val token = pendingResumeToken
                if (!token.isNullOrEmpty()) {
                    pendingResumeToken = null
                    sendJson(
                        JSONObject()
                            .put("type", "session:resume")
                            .put("payload", JSONObject().put("resumeToken", token))
                    )
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val msg = runCatching { JSONObject(text) }.getOrNull() ?: return
                val type = msg.optString("type")
                val payload = msg.optJSONObject("payload") ?: JSONObject()
                when (type) {
                    "session:welcome" -> {
                        val id = payload.optString("clientId")
                        val token = payload.optString("resumeToken")
                        if (token.isNotEmpty()) resumeToken = token
                        binaryV2Enabled = payload.optBoolean("binaryV2", false)
                        listener.onWelcome(id, binaryV2Enabled)
                    }
                    "session:resumed" -> {
                        inActiveLobby = true
                        payload.optJSONObject("lobby")?.let { listener.onLobbyJson(it) }
                    }
                    "lobby:state" -> {
                        inActiveLobby = true
                        listener.onLobbyJson(payload)
                    }
                    "lobby:left" -> {
                        inActiveLobby = false
                        pendingResumeToken = null
                        jitterTracker.reset()
                    }
                    "match:snapshot" -> {
                        val serverMs = payload.optLong("serverTimeMs", System.currentTimeMillis())
                        val targetDelay = jitterTracker.record(serverMs, System.currentTimeMillis())
                        listener.onSnapshotJson(payload, targetDelay)
                    }
                    "pong" -> {
                        val sent = payload.optLong("clientTimeMs", System.currentTimeMillis())
                        lastRttMs = max(1, min(999, (System.currentTimeMillis() - sent).toInt()))
                        listener.onConnectionState(true, activeTransport, lastRttMs)
                    }
                    "combat:fire", "combat:hit", "combat:elim", "combat:respawn" -> {
                        listener.onCombatEvent(type, payload)
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                // Reserved for future server-to-client compressed snapshot frames
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handleDisconnect()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                handleDisconnect()
            }
        })
    }

    private fun handleDisconnect() {
        if (inActiveLobby && !resumeToken.isNullOrEmpty()) {
            pendingResumeToken = resumeToken
        }
        listener.onConnectionState(false, activeTransport, null)
        if (!disposed.get()) {
            val backoffMs = min(8000L, (900L * (1 shl min(4, reconnectAttempt))))
            reconnectAttempt += 1
            mainHandler.postDelayed({ openSocket() }, backoffMs)
        }
    }

    private fun sendJson(obj: JSONObject) {
        ws?.send(obj.toString())
    }

    private fun registerNetworkMonitor() {
        if (networkCallbackRegistered) return
        val cm = connectivityManager ?: return
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        runCatching {
            cm.registerNetworkCallback(req, networkCallback)
            networkCallbackRegistered = true
        }
    }

    private fun unregisterNetworkMonitor() {
        if (!networkCallbackRegistered) return
        runCatching {
            connectivityManager?.unregisterNetworkCallback(networkCallback)
        }
        networkCallbackRegistered = false
    }
}
