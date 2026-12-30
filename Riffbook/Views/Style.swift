import RiffCore
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }

    static let record = Color(hex: 0xE5383B)
}

extension SectionKind {
    /// A song's shape can be read at a glance from these, wherever its waveform appears.
    var color: Color {
        switch self {
        case .intro: return Color(hex: 0x7A8797)
        case .verse: return Color(hex: 0x3F83F0)
        case .preChorus: return Color(hex: 0x1FA391)
        case .chorus: return Color(hex: 0xEF9A1A)
        case .bridge: return Color(hex: 0x9464EE)
        case .solo: return Color(hex: 0xE2558C)
        case .outro: return Color(hex: 0x98897A)
        case .spark: return Color(hex: 0x57A83B)
        }
    }
}

enum Clock {
    static func text(_ seconds: Double) -> String {
        let total = Int(max(0, seconds))
        return total >= 3600
            ? String(format: "%d:%02d:%02d", total / 3600, total / 60 % 60, total % 60)
            : String(format: "%d:%02d", total / 60, total % 60)
    }

    static func precise(_ seconds: Double) -> String {
        text(seconds) + String(format: ".%d", Int(max(0, seconds) * 10) % 10)
    }
}

func bpmText(_ bpm: Double) -> String { bpm.formatted(.number.precision(.fractionLength(0...1))) }

/// Lays children out like words, wrapping at the edge.
struct FlowLayout: Layout {
    var spacing: CGFloat = 0
    var lineSpacing: CGFloat = 4

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        arrange(subviews, width: proposal.width ?? .infinity).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let points = arrange(subviews, width: bounds.width).points
        for (subview, point) in zip(subviews, points) {
            subview.place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), proposal: .unspecified)
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> (size: CGSize, points: [CGPoint]) {
        var points: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, lineHeight: CGFloat = 0, widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width {
                x = 0
                y += lineHeight + lineSpacing
                lineHeight = 0
            }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            widest = max(widest, x - spacing)
            lineHeight = max(lineHeight, size.height)
        }
        return (CGSize(width: widest, height: y + lineHeight), points)
    }
}

/// The big red button, with the click and tuner either side of it.
struct RecordBar: View {
    var songID: UUID?
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @AppStorage(Pref.clickOn) private var clickOn = false
    @AppStorage(Pref.clickBPM) private var clickBPM = 100.0
    @State private var showsClick = false
    @State private var showsTuner = false

    var body: some View {
        HStack {
            Button { showsClick = true } label: {
                VStack(spacing: 4) {
                    Image(systemName: "metronome").font(.title3)
                    Text(clickOn ? bpmText(model.song(songID)?.bpm ?? clickBPM) : "Click off").font(.caption)
                }
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
            }
            .foregroundStyle(clickOn ? Color.accentColor : Color.secondary)
            .accessibilityLabel(clickOn ? "Click on" : "Click off")

            Button { router.record(songID: songID) } label: {
                Circle()
                    .fill(Color.record)
                    .frame(width: 64, height: 64)
                    .padding(5)
                    .overlay(Circle().strokeBorder(Color.primary.opacity(0.25), lineWidth: 2))
            }
            .accessibilityLabel("Record")

            Button { showsTuner = true } label: {
                VStack(spacing: 4) {
                    Image(systemName: "tuningfork").font(.title3)
                    Text("Tuner").font(.caption)
                }
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
            }
            .foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .padding(.vertical, 10)
        .background(.bar)
        .sheet(isPresented: $showsClick) { ClickSheet(songID: songID) }
        .sheet(isPresented: $showsTuner) { TunerView() }
    }
}
