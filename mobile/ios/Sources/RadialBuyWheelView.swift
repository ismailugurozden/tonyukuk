import SwiftUI

/// IOS-03: SwiftUI 5v5 Tactical Radial Buy Wheel with >= 44pt sector hit targets
/// and CoreHaptics detent feedback on sector tap.
public struct RadialBuyWheelView: View {
    public struct BuySector: Identifiable {
        public let id: String
        public let title: String
        public let cost: Int
        public let owned: Bool
    }

    public let credits: Int
    public let sectors: [BuySector]
    public let onSelectItem: (String) -> Void

    private let haptics = CoreHapticsWeaponLibrary()

    public init(credits: Int, sectors: [BuySector], onSelectItem: @escaping (String) -> Void) {
        self.credits = credits
        self.sectors = sectors
        self.onSelectItem = onSelectItem
    }

    public var body: some View {
        ZStack {
            ForEach(Array(sectors.enumerated()), id: \.element.id) { index, item in
                let step = 360.0 / Double(max(1, sectors.count))
                let start = Angle.degrees(Double(index) * step - 90 + 1.8)
                let end = Angle.degrees(Double(index + 1) * step - 90 - 1.8)
                let midRad = (Double(index) + 0.5) * step * .pi / 180.0 - .pi / 2.0
                let affordable = credits >= item.cost && !item.owned

                AnnularSectorShape(startAngle: start, endAngle: end, innerRadiusRatio: 0.42)
                    .fill(
                        item.owned
                            ? Color(red: 0.07, green: 0.16, blue: 0.18)
                            : affordable
                                ? Color(red: 0.07, green: 0.10, blue: 0.14)
                                : Color(red: 0.04, green: 0.06, blue: 0.09)
                    )
                    .overlay(
                        AnnularSectorShape(startAngle: start, endAngle: end, innerRadiusRatio: 0.42)
                            .stroke(
                                item.owned
                                    ? Color(red: 0.18, green: 0.83, blue: 0.75)
                                    : affordable
                                        ? Color(red: 0.96, green: 0.62, blue: 0.04)
                                        : Color.white.opacity(0.14),
                                lineWidth: item.owned ? 2.2 : 1.4
                            )
                    )
                    .onTapGesture {
                        guard affordable else { return }
                        haptics.play(.radialWheelDetent)
                        onSelectItem(item.id)
                    }

                VStack(spacing: 2) {
                    Text(item.title)
                        .font(.caption2.monospaced().bold())
                        .foregroundColor(item.owned ? Color(red: 0.37, green: 0.92, blue: 0.83) : .white)
                    Text(item.owned ? "OWNED" : "\(item.cost) CR")
                        .font(.caption2.monospaced())
                        .foregroundColor(Color(red: 0.96, green: 0.62, blue: 0.04))
                }
                .offset(x: cos(midRad) * 102, y: sin(midRad) * 102)
                .allowsHitTesting(false)
            }

            // Center Credits Hub
            Circle()
                .fill(Color(red: 0.04, green: 0.06, blue: 0.09))
                .frame(width: 112, height: 112)
                .overlay(Circle().stroke(Color(red: 0.96, green: 0.62, blue: 0.04), lineWidth: 2))
                .overlay(
                    VStack(spacing: 2) {
                        Text("CREDITS")
                            .font(.caption2.monospaced())
                            .foregroundColor(.gray)
                        Text("\(credits)")
                            .font(.title3.monospaced().bold())
                            .foregroundColor(Color(red: 0.99, green: 0.90, blue: 0.54))
                    }
                )
        }
        .frame(width: 300, height: 300)
    }
}

private struct AnnularSectorShape: Shape {
    let startAngle: Angle
    let endAngle: Angle
    let innerRadiusRatio: CGFloat

    func path(in rect: CGRect) -> Path {
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let outerR = min(rect.width, rect.height) * 0.5
        let innerR = outerR * innerRadiusRatio
        var path = Path()
        path.addArc(center: center, radius: outerR, startAngle: startAngle, endAngle: endAngle, clockwise: false)
        path.addArc(center: center, radius: innerR, startAngle: endAngle, endAngle: startAngle, clockwise: true)
        path.closeSubpath()
        return path
    }
}
