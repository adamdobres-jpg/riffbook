import RiffCore
import SwiftUI

struct TakeView: View {
    let takeID: UUID
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    @State private var player = TakePlayer()
    @State private var peaks: [Float] = []
    @State private var loopStart: Double?
    @State private var confirmsDelete = false
    @State private var namesSong = false
    @State private var songTitle = ""
    @State private var isExporting = false
    @State private var shared: SharedFile?

    private struct SharedFile: Identifiable {
        let url: URL
        var id: URL { url }
    }

    var body: some View {
        if let take = model.take(takeID) {
            content(take)
        } else {
            ContentUnavailableView("This take was deleted", systemImage: "waveform.slash")
        }
    }

    private func content(_ take: Take) -> some View {
        List {
            Section {
                VStack(spacing: 14) {
                    TextField("Title", text: Binding(get: { take.title }, set: { new in model.updateTake(takeID) { $0.title = new } }))
                        .font(.system(.title2, design: .serif).weight(.semibold))
                        .submitLabel(.done)
                    if let problem = player.errorMessage {
                        Label(problem, systemImage: "exclamationmark.triangle").font(.subheadline)
                    }
                    Waveform(peaks: peaks, take: take, player: player).frame(height: 120)
                    TimeLabels(player: player)
                    transport
                }
                .padding(.vertical, 6)
            }
            practice
            sections(take)
            layers(take)
            details(take)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Favourite", systemImage: take.isFavorite ? "star.fill" : "star") {
                    model.updateTake(takeID) { $0.isFavorite.toggle() }
                }
            }
            ToolbarItem(placement: .topBarTrailing) { menu(take) }
        }
        .task(id: take.tracks.map(\.id)) {
            player.load(take, folder: model.store.audioFolder)
            let url = model.store.audioFolder.appending(path: take.tracks[0].fileName)
            peaks = (try? await Task.detached { try AudioFiles.peaks(url, count: 400) }.value) ?? []
        }
        .onChange(of: take.tracks) { old, new in
            player.updateGains(from: take)
            // Nudging moves a layer, which means laying the take out again.
            if old.map(\.id) == new.map(\.id), old.map(\.offset) != new.map(\.offset) {
                player.load(take, folder: model.store.audioFolder)
            }
        }
        .onChange(of: router.recording) { _, new in if new != nil { player.handOver() } }
        .onDisappear { player.close() }
        .sheet(item: $shared) { ShareSheet(url: $0.url) }
        .alert("Start a Song", isPresented: $namesSong) {
            TextField("Working title", text: $songTitle)
            Button("Cancel", role: .cancel) {}
            Button("Create") {
                let id = model.addSong(titled: songTitle)
                model.move(takeID, to: id)
                router.path = [.song(id)]
            }
        }
        .confirmationDialog("Delete “\(take.title)”?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("Delete Recording", role: .destructive) {
                player.close()
                dismiss()
                model.deleteTake(takeID)
            }
        } message: {
            Text("This can't be undone.")
        }
    }

    // MARK: Playing

    private var transport: some View {
        HStack {
            Button("Back 5 seconds", systemImage: "gobackward.5") { player.seek(to: player.position - 5) }
                .font(.title2).frame(maxWidth: .infinity)
            Button(player.isPlaying ? "Pause" : "Play", systemImage: player.isPlaying ? "pause.circle.fill" : "play.circle.fill") { player.toggle() }
                .font(.system(size: 58)).frame(maxWidth: .infinity)
            Button(loopLabel, systemImage: player.loop == nil ? "repeat" : "repeat.circle.fill") { stepLoop() }
                .font(.title2).frame(maxWidth: .infinity)
                .foregroundStyle(player.loop != nil || loopStart != nil ? Color.accentColor : Color.primary)
        }
        .labelStyle(.iconOnly)
        // Without this, tapping anywhere in the row would press all three.
        .buttonStyle(.borderless)
        .tint(.primary)
    }

    private var loopLabel: String {
        if player.loop != nil { return "Clear loop" }
        return loopStart == nil ? "Set loop start" : "Set loop end"
    }

    private func stepLoop() {
        if player.loop != nil {
            player.setLoop(nil)
        } else if let start = loopStart {
            player.setLoop(min(start, player.position)..<max(start, player.position))
            loopStart = nil
        } else {
            loopStart = player.position
        }
    }

    private var practice: some View {
        Section {
            HStack {
                Text("Speed")
                Slider(value: $player.rate, in: 0.5...1.5, step: 0.05)
                Button("\(Int((player.rate * 100).rounded()))%") { player.rate = 1 }
                    .monospacedDigit().frame(width: 56).buttonStyle(.borderless)
                    .accessibilityHint("Resets to full speed")
            }
            Stepper(value: $player.semitones, in: -12...12) {
                LabeledContent("Pitch", value: player.semitones == 0 ? "As played" : String(format: "%+d semitones", player.semitones))
            }
        } footer: {
            if let start = loopStart { Text("Loop starts at \(Clock.precise(start)). Press the loop button again where it should end.") }
        }
    }

    // MARK: Sections

    private func sections(_ take: Take) -> some View {
        Section("Sections") {
            ForEach(take.spans) { span in
                HStack {
                    Button {
                        if player.loop != nil { player.setLoop(nil) }
                        player.seek(to: span.range.lowerBound)
                    } label: {
                        HStack {
                            RoundedRectangle(cornerRadius: 3).fill(span.mark.kind.color).frame(width: 6, height: 26)
                            Text(span.mark.kind.label)
                            Spacer()
                            Text(Clock.text(span.range.lowerBound)).monospacedDigit().foregroundStyle(.secondary)
                        }
                        .contentShape(Rectangle())
                    }
                    Button("Loop \(span.mark.kind.label)", systemImage: "repeat") {
                        loopStart = nil
                        player.setLoop(player.loop == span.range ? nil : span.range)
                    }
                    .labelStyle(.iconOnly)
                    .foregroundStyle(player.loop == span.range ? Color.accentColor : Color.secondary)
                    .frame(minWidth: 44, minHeight: 36)
                }
                .buttonStyle(.borderless)
                .tint(.primary)
                .swipeActions {
                    Button("Remove", role: .destructive) { model.updateTake(takeID) { $0.marks.removeAll { $0.id == span.id } } }
                }
            }
            Menu("Add Section Here", systemImage: "plus") {
                ForEach(SectionKind.allCases, id: \.self) { kind in
                    Button(kind.label) {
                        let time = player.position
                        model.updateTake(takeID) { $0.marks.append(SectionMark(kind: kind, time: time)) }
                    }
                }
            }
        }
    }

    // MARK: Layers

    private func layers(_ take: Take) -> some View {
        Section {
            if take.tracks.count > 1 {
                ForEach(take.tracks) { track in
                    LayerRow(track: track, isOriginal: track.id == take.tracks[0].id) { change in
                        model.updateTake(takeID) { take in
                            for index in take.tracks.indices where take.tracks[index].id == track.id { change(&take.tracks[index]) }
                        }
                    }
                    .swipeActions {
                        if track.id != take.tracks[0].id {
                            Button("Delete", role: .destructive) { model.deleteTrack(track.id, from: takeID) }
                        }
                    }
                }
            }
            Button("Record a Layer", systemImage: "square.stack.3d.up") { router.record(layerOn: takeID) }
                .disabled(player.errorMessage != nil)
        } header: {
            Text("Layers")
        } footer: {
            if take.tracks.count == 1 { Text("Sing a harmony or add a part while this take plays. Headphones help.") }
        }
    }

    // MARK: Details

    private func details(_ take: Take) -> some View {
        Section("Details") {
            KeyPicker(key: Binding(get: { take.key }, set: { new in model.updateTake(takeID) { $0.key = new } }))
            if model.analysing.contains(takeID) {
                LabeledContent("Tempo", value: "Listening…")
            } else if take.recordedToClick {
                // The take's bars are tied to this, so it isn't editable.
                LabeledContent("Tempo", value: bpmText(take.bpm ?? 0) + " BPM")
            } else if take.bpm == nil {
                Button("Set Tempo") { model.updateTake(takeID) { $0.bpm = 100 } }
            } else {
                TempoControl(bpm: Binding(get: { take.bpm ?? 100 }, set: { new in model.updateTake(takeID) { $0.bpm = new } }))
            }
            TextField("Notes: tuning, voicing, what to fix", text: Binding(get: { take.notes }, set: { new in
                model.updateTake(takeID) { $0.notes = new }
            }), axis: .vertical)
        }
    }

    private func menu(_ take: Take) -> some View {
        Menu("More", systemImage: isExporting ? "hourglass" : "ellipsis.circle") {
            Button("Share as M4A", systemImage: "square.and.arrow.up") { export(take, .m4a) }
            Button("Share as WAV", systemImage: "waveform") { export(take, .wav) }
            Menu("Move to Song", systemImage: "folder") {
                Button("New Song…", systemImage: "plus") {
                    songTitle = ""
                    namesSong = true
                }
                if take.songID != nil { Button("Back to Ideas") { model.move(takeID, to: nil) } }
                ForEach(model.library.songsByActivity.filter { $0.id != take.songID }) { song in
                    Button(song.title) { model.move(takeID, to: song.id) }
                }
            }
            Button("Delete", systemImage: "trash", role: .destructive) { confirmsDelete = true }
        }
        .disabled(isExporting)
    }

    private func export(_ take: Take, _ format: AudioFiles.ExportFormat) {
        isExporting = true
        let folder = model.store.audioFolder
        Task {
            do {
                shared = SharedFile(url: try await Task.detached { try AudioFiles.mixdown(take, folder: folder, format: format) }.value)
            } catch {
                model.alert = "The take couldn't be prepared for sharing: \(error.localizedDescription)"
            }
            isExporting = false
        }
    }
}

struct LayerRow: View {
    let track: Track
    let isOriginal: Bool
    let change: ((inout Track) -> Void) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                TextField("Name", text: Binding(get: { track.name }, set: { new in change { $0.name = new } }))
                Button(track.isMuted ? "Unmute" : "Mute", systemImage: track.isMuted ? "speaker.slash.fill" : "speaker.wave.2.fill") {
                    change { $0.isMuted.toggle() }
                }
                .labelStyle(.iconOnly)
                .buttonStyle(.borderless)
                .foregroundStyle(track.isMuted ? Color.record : Color.secondary)
            }
            Slider(value: Binding(get: { track.volume }, set: { new in change { $0.volume = new } }), in: 0...1.5) { Text("Volume") }
                .disabled(track.isMuted)
            if !isOriginal {
                Stepper(value: Binding(get: { Int((track.offset * 1000).rounded()) }, set: { new in change { $0.offset = Double(new) / 1000 } }),
                        in: -500...500, step: 5) {
                    LabeledContent("Timing", value: "\(Int((track.offset * 1000).rounded())) ms").font(.subheadline)
                }
            }
        }
    }
}

/// Its own view so that only this redraws as the playhead moves.
struct TimeLabels: View {
    let player: TakePlayer

    var body: some View {
        HStack {
            Text(Clock.precise(player.position))
            Spacer()
            Text(Clock.precise(player.duration))
        }
        .font(.caption.monospacedDigit())
        .foregroundStyle(.secondary)
    }
}

/// The whole take, coloured by section. Drag to move the playhead.
struct Waveform: View {
    let peaks: [Float]
    let take: Take
    let player: TakePlayer
    @State private var scrub: Double?

    var body: some View {
        // Read here, not in the canvas, so that SwiftUI knows to redraw when they change.
        let playhead = scrub ?? player.position, loop = player.loop, length = max(player.duration, 0.01)
        GeometryReader { space in
            Canvas { context, size in draw(in: context, size: size, playhead: playhead, loop: loop, length: length) }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { scrub = time(at: $0.location.x, width: space.size.width) }
                        .onEnded {
                            player.seek(to: time(at: $0.location.x, width: space.size.width))
                            scrub = nil
                        }
                )
        }
        .accessibilityElement()
        .accessibilityLabel("Playhead")
        .accessibilityValue(Clock.text(player.position))
        .accessibilityAdjustableAction { direction in
            player.seek(to: player.position + (direction == .increment ? 5 : -5))
        }
    }

    private func time(at x: CGFloat, width: CGFloat) -> Double {
        Double(min(max(0, x / max(width, 1)), 1)) * player.duration
    }

    private func draw(in context: GraphicsContext, size: CGSize, playhead: Double, loop: Range<Double>?, length: Double) {
        if let loop {
            let start = CGFloat(loop.lowerBound / length) * size.width, end = CGFloat(loop.upperBound / length) * size.width
            let rect = CGRect(x: start, y: 0, width: end - start, height: size.height)
            context.fill(Path(roundedRect: rect, cornerRadius: 6), with: .color(.accentColor.opacity(0.18)))
        }

        let count = max(1, Int(size.width / 4))
        let spans = take.spans
        // The waveform is the original recording's, which can be shorter than its layers.
        let share = min(1, take.tracks[0].duration / length)
        let bars = Levels.resample(peaks, to: max(1, Int(Double(count) * share)))
        let loudest = max(bars.max() ?? 0, 0.05)
        for (index, peak) in bars.enumerated() {
            let time = (Double(index) + 0.5) / Double(count) * length
            let color = spans.first { $0.range.contains(time) }?.mark.kind.color ?? .secondary
            let height = max(3, CGFloat((peak / loudest).squareRoot()) * size.height * 0.92)
            let bar = CGRect(x: CGFloat(index) * 4, y: (size.height - height) / 2, width: 2.5, height: height)
            context.fill(Path(roundedRect: bar, cornerRadius: 1.25), with: .color(color.opacity(time <= playhead ? 1 : 0.45)))
        }
        let x = CGFloat(playhead / length) * size.width
        context.fill(Path(CGRect(x: min(x, size.width - 2), y: 0, width: 2, height: size.height)), with: .color(.primary))
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
