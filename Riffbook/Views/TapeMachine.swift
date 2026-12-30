import SwiftUI

/// Two reels, placed by the time on the tape, so winding back turns them back.
struct Reels: View {
    let seconds: Double
    /// How much of the tape has moved from the left reel to the right, from 0 to 1.
    let progress: Double
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let isDark = scheme == .dark
        Canvas { context, size in
            // Drawn on a 320 by 150 plate, scaled to fit.
            let scale = min(size.width / 320, size.height / 150)
            context.translateBy(x: (size.width - 320 * scale) / 2, y: (size.height - 150 * scale) / 2)
            context.scaleBy(x: scale, y: scale)
            draw(in: context, isDark: isDark)
        }
        .background(Color(hex: isDark ? 0x22292A : 0xD5D8D4), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityHidden(true)
    }

    private func draw(in context: GraphicsContext, isDark: Bool) {
        let done = min(1, max(0, progress))
        let left = Self.radius(holding: 1 - done), right = Self.radius(holding: done)

        var thread = Path()
        thread.move(to: CGPoint(x: 66 - left * 0.5, y: 64 + left * 0.866))
        thread.addLine(to: CGPoint(x: 122, y: 143))
        thread.addLine(to: CGPoint(x: 198, y: 143))
        thread.addLine(to: CGPoint(x: 254 + right * 0.5, y: 64 + right * 0.866))
        context.stroke(thread, with: .color(Color(hex: 0x4A2F1E)), lineWidth: 2.5)

        reel(in: context, x: 66, radius: left, isDark: isDark)
        reel(in: context, x: 254, radius: right, isDark: isDark)

        let head = Path(roundedRect: CGRect(x: 134, y: 122, width: 52, height: 24), cornerRadius: 4)
        context.fill(head, with: .color(Color(hex: 0x3A3F3F)))
        for x in [122.0, 198.0] {
            context.fill(Self.circle(5, at: CGPoint(x: x, y: 138)), with: .color(Color(hex: 0xD9DCD9)))
            context.stroke(Self.circle(5, at: CGPoint(x: x, y: 138)), with: .color(Color(hex: 0x6B7170)), lineWidth: 1)
        }
    }

    private func reel(in context: GraphicsContext, x: CGFloat, radius: CGFloat, isDark: Bool) {
        let tape = Color(hex: 0x2B1C13), line = Color(hex: 0x6B7170), slot = Color(hex: 0x33302A)
        var reel = context
        reel.translateBy(x: x, y: 64)
        reel.fill(Self.circle(59, at: CGPoint(x: 0, y: 2)), with: .color(.black.opacity(0.2)))
        reel.fill(Self.circle(radius), with: .color(tape))
        // A fuller reel turns more slowly, as on the real thing.
        reel.rotate(by: .degrees((-seconds * 5200 / Double(radius)).truncatingRemainder(dividingBy: 360)))
        reel.fill(Self.circle(58), with: .color(Color(hex: isDark ? 0xA9B0AF : 0xE9EBE8).opacity(0.72)))
        reel.stroke(Self.circle(58), with: .color(line), lineWidth: 1)
        for _ in 0..<3 {
            reel.fill(Self.window, with: .color(tape.opacity(0.85)))
            reel.stroke(Self.window, with: .color(line), lineWidth: 1)
            reel.rotate(by: .degrees(120))
        }
        reel.fill(Self.circle(17), with: .color(Color(hex: 0xF3EFE2)))
        reel.stroke(Self.circle(17), with: .color(line), lineWidth: 1)
        for _ in 0..<3 {
            reel.fill(Path(CGRect(x: -2, y: -15, width: 4, height: 8)), with: .color(slot))
            reel.rotate(by: .degrees(120))
        }
        reel.fill(Self.circle(4), with: .color(slot))
    }

    /// The same length of tape covers the same area, however it is wound.
    private static func radius(holding share: Double) -> CGFloat {
        CGFloat((20.0 * 20.0 + share * (54.0 * 54.0 - 20.0 * 20.0)).squareRoot())
    }

    private static func circle(_ radius: CGFloat, at center: CGPoint = .zero) -> Path {
        Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    }

    /// One of the three gaps in the side of a reel.
    private static let window: Path = {
        var path = Path()
        path.addArc(center: .zero, radius: 46, startAngle: .degrees(-106), endAngle: .degrees(-74), clockwise: false)
        path.addArc(center: .zero, radius: 22, startAngle: .degrees(-72), endAngle: .degrees(-108), clockwise: true)
        path.closeSubpath()
        return path
    }()
}

/// The brushed metal plate that the keys sit in.
struct Deck<Keys: View>: View {
    @ViewBuilder let keys: Keys
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let isDark = scheme == .dark
        HStack(spacing: 6) { keys }
            .padding(10)
            .background(
                LinearGradient(colors: [Color(hex: isDark ? 0x535A5B : 0xECEEEB), Color(hex: isDark ? 0x3B4142 : 0xC9CBC8)],
                               startPoint: .top, endPoint: .center),
                in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color(hex: isDark ? 0x171B1C : 0x8D918E)))
    }
}

/// A piano-style key that travels when pressed, and stays down while `isDown`.
struct TapeKeyStyle: ButtonStyle {
    var isDown = false
    var onPress: (Bool) -> Void = { _ in }

    func makeBody(configuration: Configuration) -> some View {
        let down = isDown || configuration.isPressed
        let shape = RoundedRectangle(cornerRadius: 6)
        configuration.label
            .frame(maxWidth: .infinity, minHeight: 62)
            .foregroundStyle(Color(hex: isDown ? 0xA8480A : 0x26241F))
            .background(
                LinearGradient(colors: down ? [Color(hex: 0xE9DFC6), Color(hex: 0xD9CDB0)] : [Color(hex: 0xFBF6E8), Color(hex: 0xE6DCC4), Color(hex: 0xCFC3A6)],
                               startPoint: .top, endPoint: .bottom),
                in: shape)
            .overlay(shape.strokeBorder(Color(hex: 0x6D654F)))
            .background(shape.fill(Color(hex: 0x8A7F63)).offset(y: down ? 1 : 5))
            .offset(y: down ? 4 : 0)
            .padding(.bottom, 5)
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.07), value: down)
            .onChange(of: configuration.isPressed) { _, pressed in onPress(pressed) }
            .sensoryFeedback(.impact(weight: .medium), trigger: configuration.isPressed) { _, pressed in pressed }
    }
}

/// What is printed on a key.
struct KeyLabel: View {
    let title: String
    let symbol: String
    var isRed = false
    var glows = false

    var body: some View {
        VStack(spacing: 4) {
            Image(systemName: symbol)
                .font(.system(size: 20, weight: .bold))
                .frame(height: 24)
                .foregroundStyle(isRed ? AnyShapeStyle(Color(hex: glows ? 0xFF2A1F : 0xC8201F)) : AnyShapeStyle(.foreground))
                .shadow(color: glows ? Color(hex: 0xFF4A3A) : .clear, radius: 5)
            Text(title).font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
        }
        .padding(.horizontal, 3)
    }
}

/// Tap for five seconds back, or hold it down to wind the tape.
struct RewindKey: View {
    let player: TakePlayer
    @State private var winding: Task<Void, Never>?
    @State private var hasWound = false
    @State private var resumes = false

    var body: some View {
        Button {
            if !hasWound { player.seek(to: player.position - 5) }
        } label: {
            KeyLabel(title: "Rewind", symbol: "backward.fill")
        }
        .buttonStyle(TapeKeyStyle(onPress: { $0 ? press() : release() }))
        .accessibilityHint("Goes back 5 seconds")
        .onDisappear { winding?.cancel() }
    }

    private func press() {
        hasWound = false
        winding?.cancel()
        winding = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            hasWound = true
            resumes = player.isPlaying
            player.pause()
            while !Task.isCancelled {
                player.seek(to: player.position - 0.4)
                try? await Task.sleep(for: .milliseconds(40))
            }
        }
    }

    private func release() {
        winding?.cancel()
        winding = nil
        guard hasWound else { return }
        if resumes { player.play() }
        resumes = false
        // The button's own tap arrives around now, and must still be ignored.
        Task {
            try? await Task.sleep(for: .milliseconds(100))
            hasWound = false
        }
    }
}

/// Its own view so that only this redraws as the tape moves.
struct PlayerReels: View {
    let player: TakePlayer

    var body: some View {
        Reels(seconds: player.position, progress: player.position / max(player.duration, 0.01))
    }
}
