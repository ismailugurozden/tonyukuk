import Foundation
import Network

/// IOS-04 — Native Apple Network.framework WebSocket/Binary v2 Client & NWPathMonitor Migration.
///
/// Uses `NWConnection` with TLS 1.3 + `NWProtocolWebSocket` for low-latency 20Hz pose sync,
/// 24-byte Binary v2 Little-Endian frames (exact parity with `binaryProtocolV2.ts` & Android),
/// and automatic Wi-Fi <-> 5G seamless handover via `NWPathMonitor` + 10s `session:resume`.
public actor NetworkFrameworkClient {
    public struct PoseFrame: Sendable {
        public var x: Float
        public var y: Float
        public var z: Float
        public var yaw: Float
        public var pitch: Float
        public var moveBlend: Float
        public var aimBlend: Float
        public var crouchBlend: Float
        public var weaponId: String
        public var skinId: String
    }

    public struct JitterMetrics: Sendable {
        public let jitterMs: Double
        public let targetDelayMs: Int
        public let packetsReceived: Int
    }

    private static let binaryMagic: UInt8 = 0x53 // 'S'
    private static let binaryVersion: UInt8 = 2
    private static let opcodePlayerPose: UInt8 = 0x01
    private static let poseFrameSize = 24

    private static let weaponTable = [
        "mpt76x", "ak38", "kirgiz9", "bora338", "turan12", "sarsilmaz9x", "kama"
    ]
    private static let skinTable = [
        "otuken_steel", "kultigin_gold", "turquoise_tamga", "bozkurt_obsidian"
    ]

    private let endpointURL: URL
    private let networkQueue = DispatchQueue(label: "com.tonyukuk.sentinels.netcode", qos: .userInteractive)
    private var connection: NWConnection?
    private var pathMonitor: NWPathMonitor?

    private var activeInterface: NWInterface.InterfaceType?
    private var resumeToken: String?
    private var pendingResumeToken: String?
    private var inActiveLobby = false
    private var binaryV2Enabled = false
    private var poseSeq: UInt32 = 0
    private var disposed = false

    // RFC 3550 adaptive jitter tracker
    private var lastArrivalMs: Int64?
    private var lastServerMs: Int64?
    private var jitterMs: Double = 8.0
    private var packetsReceived: Int = 0

    public var onLobbyState: (@Sendable ([String: Any]) -> Void)?
    public var onSnapshot: (@Sendable ([String: Any], JitterMetrics) -> Void)?
    public var onConnectionChange: (@Sendable (Bool, String) -> Void)?

    public init(endpointURL: URL) {
        self.endpointURL = endpointURL
    }

    /// Encodes a 24-byte Binary v2 Little-Endian pose frame matching Web & Android bit-for-bit.
    public static func encodePoseFrameV2(_ pose: PoseFrame, clientSeq: UInt32) -> Data {
        var bytes = [UInt8](repeating: 0, count: poseFrameSize)
        let wIdx = UInt8(weaponTable.firstIndex(of: pose.weaponId) ?? 0) & 0x0F
        let sIdx = UInt8(skinTable.firstIndex(of: pose.skinId) ?? 0) & 0x0F

        bytes[0] = binaryMagic
        bytes[1] = binaryVersion
        bytes[2] = opcodePlayerPose
        bytes[3] = (wIdx << 4) | sIdx

        writeInt16LE(&bytes, offset: 4, value: Int16(clamping: Int((clamp(pose.x, -160, 160) * 100).rounded())))
        writeInt16LE(&bytes, offset: 6, value: Int16(clamping: Int((clamp(pose.y, -10, 45) * 100).rounded())))
        writeInt16LE(&bytes, offset: 8, value: Int16(clamping: Int((clamp(pose.z, -160, 160) * 100).rounded())))

        var normYaw = Double(pose.yaw).truncatingRemainder(dividingBy: 2.0 * Double.pi)
        if normYaw > Double.pi { normYaw -= 2.0 * Double.pi }
        if normYaw < -Double.pi { normYaw += 2.0 * Double.pi }

        writeInt16LE(&bytes, offset: 10, value: Int16(clamping: Int((normYaw * 1000.0).rounded())))
        writeInt16LE(&bytes, offset: 12, value: Int16(clamping: Int((clamp(pose.pitch, -1.727, 1.727) * 1000).rounded())))

        bytes[14] = UInt8(clamping: Int((clamp(pose.moveBlend, 0, 1.25) * 200).rounded()))
        bytes[15] = UInt8(clamping: Int((clamp(pose.aimBlend, 0, 1) * 255).rounded()))
        bytes[16] = UInt8(clamping: Int((clamp(pose.crouchBlend, 0, 1) * 255).rounded()))
        bytes[17] = 0

        writeUInt32LE(&bytes, offset: 18, value: clientSeq)
        let crc = computeChecksum16(bytes)
        writeUInt16LE(&bytes, offset: 22, value: crc)

        return Data(bytes)
    }

    public func connect() {
        disposed = false
        startPathMonitor()
        openConnection()
    }

    public func disconnect() {
        disposed = true
        inActiveLobby = false
        pendingResumeToken = nil
        pathMonitor?.cancel()
        pathMonitor = nil
        connection?.cancel()
        connection = nil
    }

    public func quickMatch(
        mode: String,
        callsign: String,
        operatorId: String,
        weaponId: String,
        skinId: String,
        rankedPoints: Int
    ) {
        let msg: [String: Any] = [
            "type": "lobby:quickmatch",
            "payload": [
                "mode": mode,
                "callsign": callsign,
                "platform": "ios",
                "operatorId": operatorId,
                "weaponId": weaponId,
                "skinId": skinId,
                "rankedPoints": rankedPoints
            ]
        ]
        sendJSON(msg)
    }

    public func sendPose(_ pose: PoseFrame) {
        guard let conn = connection else { return }
        if binaryV2Enabled {
            poseSeq &+= 1
            let frame = Self.encodePoseFrameV2(pose, clientSeq: poseSeq)
            let meta = NWProtocolWebSocket.Metadata(opcode: .binary)
            let ctx = NWConnection.ContentContext(identifier: "poseV2", metadata: [meta])
            conn.send(content: frame, contentContext: ctx, isComplete: true, completion: .idempotent)
            return
        }
        sendJSON([
            "type": "player:pose",
            "payload": [
                "x": pose.x,
                "y": pose.y,
                "z": pose.z,
                "yaw": pose.yaw,
                "pitch": pose.pitch,
                "moveBlend": pose.moveBlend,
                "aimBlend": pose.aimBlend,
                "crouchBlend": pose.crouchBlend,
                "weaponId": pose.weaponId,
                "skinId": pose.skinId
            ]
        ])
    }

    private func startPathMonitor() {
        guard pathMonitor == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            Task { await self?.handlePathUpdate(path) }
        }
        monitor.start(queue: networkQueue)
        pathMonitor = monitor
    }

    private func handlePathUpdate(_ path: NWPath) {
        guard !disposed, path.status == .satisfied else { return }
        let nextType: NWInterface.InterfaceType = path.usesInterfaceType(.wifi)
            ? .wifi
            : (path.usesInterfaceType(.cellular) ? .cellular : .other)

        if let prev = activeInterface, prev != nextType {
            // Wi-Fi <-> 5G interface switch detected: preserve slot with 10s resumeToken
            activeInterface = nextType
            if inActiveLobby, let token = resumeToken {
                pendingResumeToken = token
            }
            connection?.cancel()
            connection = nil
            openConnection()
        } else {
            activeInterface = nextType
        }
    }

    private func openConnection() {
        guard !disposed else { return }
        let wsOptions = NWProtocolWebSocket.Options()
        wsOptions.autoReplyPing = true

        let params: NWParameters = endpointURL.scheme == "wss" ? .tls : .tcp
        params.defaultProtocolStack.applicationProtocols.insert(wsOptions, at: 0)
        params.multipathServiceType = .handover

        let conn = NWConnection(to: .url(endpointURL), using: params)
        connection = conn

        conn.stateUpdateHandler = { [weak self] state in
            Task { await self?.handleConnectionState(state) }
        }
        conn.start(queue: networkQueue)
        receiveNextMessage(on: conn)
    }

    private func handleConnectionState(_ state: NWConnection.State) {
        let ifaceLabel = activeInterface == .cellular ? "5g" : "wifi"
        switch state {
        case .ready:
            onConnectionChange?(true, ifaceLabel)
            if let token = pendingResumeToken {
                pendingResumeToken = nil
                sendJSON([
                    "type": "session:resume",
                    "payload": ["resumeToken": token]
                ])
            }
        case .failed, .cancelled:
            if inActiveLobby, let token = resumeToken {
                pendingResumeToken = token
            }
            onConnectionChange?(false, ifaceLabel)
            if !disposed {
                Task {
                    try? await Task.sleep(nanoseconds: 1_200_000_000)
                    await self.openConnection()
                }
            }
        default:
            break
        }
    }

    private func receiveNextMessage(on conn: NWConnection) {
        conn.receiveMessage { [weak self] data, _, _, error in
            if let data = data, !data.isEmpty {
                Task { await self?.handleIncomingData(data) }
            }
            if error == nil {
                Task { await self?.receiveNextMessage(on: conn) }
            }
        }
    }

    private func handleIncomingData(_ data: Data) {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = obj["type"] as? String,
              let payload = obj["payload"] as? [String: Any] else {
            return
        }

        switch type {
        case "session:welcome":
            if let token = payload["resumeToken"] as? String {
                resumeToken = token
            }
            binaryV2Enabled = (payload["binaryV2"] as? Bool) ?? false
        case "session:resumed":
            inActiveLobby = true
            if let lobby = payload["lobby"] as? [String: Any] {
                onLobbyState?(lobby)
            }
        case "lobby:state":
            inActiveLobby = true
            onLobbyState?(payload)
        case "lobby:left":
            inActiveLobby = false
            pendingResumeToken = nil
            lastArrivalMs = nil
            lastServerMs = nil
            jitterMs = 8.0
        case "match:snapshot":
            let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
            let serverMs = (payload["serverTimeMs"] as? NSNumber)?.int64Value ?? nowMs
            let metrics = recordJitter(serverMs: serverMs, arrivalMs: nowMs)
            onSnapshot?(payload, metrics)
        default:
            break
        }
    }

    private func recordJitter(serverMs: Int64, arrivalMs: Int64) -> JitterMetrics {
        packetsReceived += 1
        if let prevA = lastArrivalMs, let prevS = lastServerMs {
            let transitDiff = abs(Double((arrivalMs - prevA) - (serverMs - prevS)))
            jitterMs += (transitDiff - jitterMs) / 16.0
        }
        lastArrivalMs = arrivalMs
        lastServerMs = serverMs
        let targetDelay = min(180, max(35, Int((40.0 + jitterMs * 2.2).rounded())))
        return JitterMetrics(
            jitterMs: (jitterMs * 100).rounded() / 100,
            targetDelayMs: targetDelay,
            packetsReceived: packetsReceived
        )
    }

    private func sendJSON(_ dict: [String: Any]) {
        guard let conn = connection,
              let data = try? JSONSerialization.data(withJSONObject: dict) else { return }
        let meta = NWProtocolWebSocket.Metadata(opcode: .text)
        let ctx = NWConnection.ContentContext(identifier: "json", metadata: [meta])
        conn.send(content: data, contentContext: ctx, isComplete: true, completion: .idempotent)
    }

    private static func clamp(_ v: Float, _ lo: Float, _ hi: Float) -> Float {
        return min(hi, max(lo, v))
    }

    private static func writeInt16LE(_ arr: inout [UInt8], offset: Int, value: Int16) {
        let u = UInt16(bitPattern: value)
        arr[offset] = UInt8(u & 0xFF)
        arr[offset + 1] = UInt8((u >> 8) & 0xFF)
    }

    private static func writeUInt16LE(_ arr: inout [UInt8], offset: Int, value: UInt16) {
        arr[offset] = UInt8(value & 0xFF)
        arr[offset + 1] = UInt8((value >> 8) & 0xFF)
    }

    private static func writeUInt32LE(_ arr: inout [UInt8], offset: Int, value: UInt32) {
        arr[offset] = UInt8(value & 0xFF)
        arr[offset + 1] = UInt8((value >> 8) & 0xFF)
        arr[offset + 2] = UInt8((value >> 16) & 0xFF)
        arr[offset + 3] = UInt8((value >> 24) & 0xFF)
    }

    private static func computeChecksum16(_ bytes: [UInt8]) -> UInt16 {
        var acc: UInt16 = 0x5A3C
        var i = 0
        while i < 22 {
            let word = UInt16(bytes[i]) | (UInt16(bytes[i + 1]) << 8)
            acc ^= word
            acc = (acc &<< 3) | (acc &>> 13)
            i += 2
        }
        return acc
    }
}
