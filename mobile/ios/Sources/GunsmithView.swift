import SwiftUI

/// IOS-03: 360-degree touch 5-Slot Gunsmith & Neo-Göktürk Finish Studio.
/// All interactive targets comply with >= 44x44pt Apple HIG ergonomics.
public struct GunsmithView: View {
    public enum AttachmentSlot: String, CaseIterable, Identifiable {
        case muzzle, optic, stock, magazine, underbarrel
        public var id: String { rawValue }
    }

    public struct WeaponSkinOption: Identifiable {
        public let id: String
        public let title: String
        public let primaryHex: UInt
        public let accentHex: UInt
    }

    @State private var selectedSlot: AttachmentSlot = .optic
    @State private var selectedSkinId: String = "otuken_steel"
    @State private var orbitYaw: Double = 0.68
    @State private var orbitZoom: CGFloat = 1.0
    @State private var equippedBySlot: [AttachmentSlot: String] = [
        .muzzle: "Suppressor",
        .optic: "Orkhon Holo",
        .stock: "Tactical Folding",
        .magazine: "Extended 40rd",
        .underbarrel: "Angled Grip",
    ]

    private let skins: [WeaponSkinOption] = [
        .init(id: "otuken_steel", title: "Ötüken Steel", primaryHex: 0x1A222E, accentHex: 0x2DD4BF),
        .init(id: "kultigin_gold", title: "Kültigin Gold", primaryHex: 0xC89B3C, accentHex: 0xF5D07E),
        .init(id: "turquoise_tamga", title: "Turquoise Tamga", primaryHex: 0x0F2B30, accentHex: 0x2DD4BF),
        .init(id: "bozkurt_obsidian", title: "Bozkurt Obsidian", primaryHex: 0x0D1117, accentHex: 0xDC2626),
    ]

    private let haptics = CoreHapticsWeaponLibrary()

    public init() {}

    public var body: some View {
        VStack(spacing: 12) {
            // 360° Touch Orbit & Pinch-Zoom Turntable Stage
            ZStack(alignment: .bottomTrailing) {
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color(red: 0.06, green: 0.09, blue: 0.13))
                    .overlay(
                        VStack(spacing: 6) {
                            Text("360° METAL 3 TURNTABLE")
                                .font(.caption2.monospaced())
                                .foregroundColor(Color(red: 0.18, green: 0.83, blue: 0.75))
                            Text(String(format: "YAW %.0f° · ZOOM %.2fx", orbitYaw * 57.3, orbitZoom))
                                .font(.caption.monospaced())
                                .foregroundColor(.white.opacity(0.8))
                        }
                    )
                    .gesture(
                        DragGesture()
                            .onChanged { value in
                                orbitYaw += Double(value.translation.width) * 0.008
                            }
                    )
                    .simultaneousGesture(
                        MagnificationGesture()
                            .onChanged { scale in
                                orbitZoom = min(max(scale, 0.7), 1.6)
                            }
                    )

                Button("Reset") {
                    orbitYaw = 0.68
                    orbitZoom = 1.0
                    haptics.play(.radialWheelDetent)
                }
                .font(.caption.monospaced())
                .frame(minWidth: 56, minHeight: 44)
                .padding(.horizontal, 8)
            }
            .frame(height: 210)

            // 4 Neo-Göktürk Finish Swatches
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(skins) { skin in
                        let isSelected = skin.id == selectedSkinId
                        Button {
                            selectedSkinId = skin.id
                            haptics.play(.radialWheelDetent)
                        } label: {
                            Text(skin.title)
                                .font(.caption.monospaced().bold())
                                .foregroundColor(isSelected ? .white : .gray)
                                .frame(minHeight: 44)
                                .padding(.horizontal, 12)
                                .background(isSelected ? Color(red: 0.07, green: 0.16, blue: 0.17) : Color(red: 0.05, green: 0.07, blue: 0.11))
                                .overlay(
                                    Rectangle()
                                        .stroke(isSelected ? Color(red: 0.18, green: 0.83, blue: 0.75) : Color.white.opacity(0.15), lineWidth: 1.5)
                                )
                        }
                    }
                }
            }

            // 5 Attachment Sockets
            HStack(spacing: 6) {
                ForEach(AttachmentSlot.allCases) { slot in
                    let active = slot == selectedSlot
                    Button {
                        selectedSlot = slot
                        haptics.play(.radialWheelDetent)
                    } label: {
                        VStack(spacing: 2) {
                            Text(slot.rawValue.uppercased())
                                .font(.caption2.monospaced().bold())
                            Text(equippedBySlot[slot] ?? "Stock")
                                .font(.caption2)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .foregroundColor(active ? .white : .gray)
                        .background(active ? Color(red: 0.13, green: 0.11, blue: 0.05) : Color(red: 0.06, green: 0.09, blue: 0.12))
                        .overlay(
                            Rectangle()
                                .stroke(active ? Color(red: 0.96, green: 0.62, blue: 0.04) : Color.white.opacity(0.12), lineWidth: 1.2)
                        )
                    }
                }
            }
        }
        .padding()
        .background(Color(red: 0.05, green: 0.07, blue: 0.10))
    }
}
