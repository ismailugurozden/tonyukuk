#if os(iOS)
import SwiftUI

/// Native SwiftUI Landscape Lobby with 4-Mode & 6-Operator Picker (IOS-03).
/// Enforces Apple HIG >= 44x44pt touch targets and Xcode String Catalog localization.
struct LobbyView: View {
    @Binding var selectedMode: SentinelsGameMode
    @Binding var selectedOperator: SentinelsOperator
    let onDeploy: () -> Void

    private let obsidianBg = Color(red: 0.03, green: 0.05, blue: 0.07)
    private let panelBg = Color(red: 0.06, green: 0.09, blue: 0.12)
    private let turquoise = Color(red: 0.18, green: 0.83, blue: 0.75)
    private let amber = Color(red: 0.96, green: 0.62, blue: 0.04)

    var body: some View {
        ZStack {
            obsidianBg.ignoresSafeArea()

            HStack(spacing: 20) {
                // Left Command Column: Branding + 4 Game Modes
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(LocalizedStringKey("GAME_TITLE"))
                            .font(.system(size: 26, weight: .bold, design: .rounded))
                            .foregroundColor(.white)
                        Text(LocalizedStringKey("GAME_SUBTITLE"))
                            .font(.caption)
                            .foregroundColor(.gray)
                    }

                    Text(LocalizedStringKey("UI_MODE_SECTION"))
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.gray)

                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        ForEach(SentinelsGameMode.allCases) { mode in
                            let isSelected = mode == selectedMode
                            Button {
                                selectedMode = mode
                            } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(LocalizedStringKey(mode.nameKey))
                                        .font(.caption.weight(.bold))
                                        .foregroundColor(.white)
                                        .lineLimit(1)
                                    Text(LocalizedStringKey(mode.mapNameKey))
                                        .font(.caption2)
                                        .foregroundColor(isSelected ? turquoise : .gray)
                                        .lineLimit(1)
                                }
                                .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                                .padding(.horizontal, 12)
                                .background(isSelected ? turquoise.opacity(0.18) : panelBg)
                                .overlay(
                                    Rectangle()
                                        .stroke(isSelected ? turquoise : Color.white.opacity(0.12), lineWidth: 1.5)
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    Text(LocalizedStringKey(selectedMode.descKey))
                        .font(.caption2)
                        .foregroundColor(.gray)
                        .fixedSize(horizontal: false, vertical: true)

                    Spacer()

                    Button(action: onDeploy) {
                        Text(LocalizedStringKey("UI_CTA_DEPLOY"))
                            .font(.headline.weight(.bold))
                            .foregroundColor(obsidianBg)
                            .frame(maxWidth: .infinity, minHeight: 52)
                            .background(turquoise)
                    }
                    .buttonStyle(.plain)
                }
                .frame(maxWidth: .infinity)

                // Right Column: 6 Specialist Operators Roster
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(LocalizedStringKey("UI_OPERATOR_SECTION"))
                            .font(.caption.weight(.semibold))
                            .foregroundColor(.gray)
                        Spacer()
                        Text(LocalizedStringKey(selectedOperator.callsignKey))
                            .font(.caption.monospaced().weight(.bold))
                            .foregroundColor(amber)
                    }

                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                        ForEach(SentinelsOperator.allCases) { op in
                            let isSelected = op == selectedOperator
                            Button {
                                selectedOperator = op
                            } label: {
                                VStack(spacing: 4) {
                                    Text(LocalizedStringKey(op.nameKey))
                                        .font(.caption.weight(.bold))
                                        .foregroundColor(.white)
                                    Text(LocalizedStringKey(op.roleKey))
                                        .font(.caption2)
                                        .foregroundColor(isSelected ? op.accentColor : .gray)
                                }
                                .frame(maxWidth: .infinity, minHeight: 52)
                                .background(isSelected ? op.accentColor.opacity(0.18) : panelBg)
                                .overlay(
                                    Rectangle()
                                        .stroke(isSelected ? op.accentColor : Color.white.opacity(0.12), lineWidth: 1.5)
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .top, spacing: 6) {
                            Text("[X]")
                                .font(.caption.monospaced().weight(.bold))
                                .foregroundColor(turquoise)
                            Text(LocalizedStringKey(selectedOperator.activeKey))
                                .font(.caption)
                                .foregroundColor(.white)
                        }
                        HStack(alignment: .top, spacing: 6) {
                            Text("P")
                                .font(.caption.monospaced().weight(.bold))
                                .foregroundColor(amber)
                            Text(LocalizedStringKey(selectedOperator.passiveKey))
                                .font(.caption)
                                .foregroundColor(.gray)
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(panelBg)
                    .overlay(Rectangle().stroke(Color.white.opacity(0.1), lineWidth: 1))

                    Spacer()
                }
                .frame(maxWidth: .infinity)
            }
            .padding(20)
        }
    }
}
#endif
