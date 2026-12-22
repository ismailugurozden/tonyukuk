import SwiftUI

/// Canonical 4 Game Modes & 6 Specialist Operators catalog (IOS-03 — mirrors src/game/rules.ts & operators.ts).
public enum SentinelsGameMode: String, CaseIterable, Identifiable {
    case otuken5v5 = "otuken_5v5"
    case raid6v6 = "raid_6v6"
    case steppeBr = "steppe_br"
    case caravanExtraction = "caravan_extraction"

    public var id: String { rawValue }

    public var nameKey: String {
        switch self {
        case .otuken5v5: return "MODE_OTUKEN_NAME"
        case .raid6v6: return "MODE_RAID_NAME"
        case .steppeBr: return "MODE_BR_NAME"
        case .caravanExtraction: return "MODE_EXTRACTION_NAME"
        }
    }

    public var descKey: String {
        switch self {
        case .otuken5v5: return "MODE_OTUKEN_DESC"
        case .raid6v6: return "MODE_RAID_DESC"
        case .steppeBr: return "MODE_BR_DESC"
        case .caravanExtraction: return "MODE_EXTRACTION_DESC"
        }
    }

    public var mapNameKey: String {
        switch self {
        case .otuken5v5: return "MAP_SILK_CITADEL_NAME"
        case .raid6v6: return "MAP_CASPIAN_RIG_NAME"
        case .steppeBr: return "MAP_ORKHON_VALLEY_NAME"
        case .caravanExtraction: return "MAP_ALTAI_VAULT_NAME"
        }
    }

    public var targetScore: Int {
        switch self {
        case .otuken5v5: return 4
        case .raid6v6: return 15
        case .steppeBr: return 7
        case .caravanExtraction: return 1
        }
    }

    public var allowsTpp: Bool { self == .steppeBr }
}

public enum SentinelsOperator: String, CaseIterable, Identifiable {
    case borte
    case tugrul
    case almila
    case kursad
    case tomris
    case bilge

    public var id: String { rawValue }

    public var nameKey: String { "OP_\(rawValue.uppercased())_NAME" }
    public var callsignKey: String { "OP_\(rawValue.uppercased())_CALLSIGN" }
    public var roleKey: String { "OP_\(rawValue.uppercased())_ROLE" }
    public var activeKey: String { "OP_\(rawValue.uppercased())_ACTIVE" }
    public var passiveKey: String { "OP_\(rawValue.uppercased())_PASSIVE" }

    public var cooldownSec: Double {
        switch self {
        case .borte: return 22
        case .tugrul: return 24
        case .almila: return 20
        case .kursad: return 22
        case .tomris: return 25
        case .bilge: return 28
        }
    }

    public var durationSec: Double {
        switch self {
        case .borte: return 6
        case .tugrul: return 7
        case .almila: return 4
        case .kursad: return 8
        case .tomris: return 7
        case .bilge: return 16
        }
    }

    public var accentColor: Color {
        switch self {
        case .borte: return Color(red: 0.18, green: 0.83, blue: 0.75)
        case .tugrul: return Color(red: 0.96, green: 0.62, blue: 0.04)
        case .almila: return Color(red: 0.20, green: 0.83, blue: 0.60)
        case .kursad: return Color(red: 0.22, green: 0.74, blue: 0.97)
        case .tomris: return Color(red: 0.65, green: 0.55, blue: 0.98)
        case .bilge: return Color(red: 0.98, green: 0.57, blue: 0.24)
        }
    }
}
