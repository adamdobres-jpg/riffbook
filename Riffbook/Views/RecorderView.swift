import RiffCore
import SwiftUI

struct RecorderView: View {
    let request: RecordRequest
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @Environment(\.openURL) private var openURL
    @AppStorage(Pref.clickOn) private var clickOn = false
    @AppStorage(Pref.clickBPM) private var clickBPM = 100.0
    @AppStorage(Pref.clickBeats) private var clickBeats = 4
    @AppStorage(Pref.countInBars) private var countInBars = 1
    @AppStorage(Pref.clickContinues) private var continues = true
    @AppStorage(Pref.rawInput) private var rawInput = true
    @AppStorage(Pref.compact) private var compact = false

    @State private var recorder = Recorder()
    @State private var click: Recorder.Click?
    @State private var marks: [SectionMark] = []
    @State private var confirmsDiscard = false
    @State private var isSaving = false

    private var backing: Take? { model.take(request.layerOn) }
    private var song: Song? { model.song(request.songID ?? backing?.songID) }

    var body: some View {
        VStack(spacing: 18) {
            header
            switch recorder.phase {
            case .denied:
                ContentUnavailableView {
                    Label("The microphone is off", systemImage: "mic.slash")
                } description: {
                    Text("Songreel needs it to record. You can turn it on in Settings.")
                } actions: {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                }
            case .failed(let message):
                ContentUnavailableView("Recording couldn't start", systemImage: "exclamationmark.triangle", description: Text(message))
            default:
                stage
            }
        }
        .padding()
        .interactiveDismissDisabled()
        .persistentSystemOverlays(.hidden)
        .task { await begin() }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        .sensoryFeedback(.impact, trigger: marks.count)
        .sensoryFeedback(.start, trigger: recorder.phase == .recording) { _, new in new }
        .confirmationDialog("Throw this take away?", isPresented: $confirmsDiscard, titleVisibility: .visible) {
            Button("Discard Take", role: .destructive) { discard() }
            Button("Keep Recording", role: .cancel) {}
        }
    }

    private var header: some View {
        HStack {
            Button(recorder.elapsed > 0 ? "Discard" : "Cancel") {
                if recorder.elapsed > 3 { confirmsDiscard = true } else { discard() }
            }
            .disabled(isSaving)
            Spacer()
            Text(backing.map { "Layer on \($0.title)" } ?? song?.title ?? "New Idea")
                .font(.system(.headline, design: .serif))
                .lineLimit(1)
            Spacer()
            // Balances the button so the title sits in the middle.
            Text("Discard").hidden().accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private var stage: some View {
        if let song, !song.lyrics.isEmpty {
            ScrollView { LyricSheetView(source: song.lyrics) }
        } else {
            Spacer()
        }
        TimelineView(.animation(paused: recorder.phase != .recording)) { _ in
            let seconds = recorder.phase == .recording ? max(0, AudioSession.now - recorder.downbeat) : 0
            // The tape has no set length, so the full reel empties ever more slowly.
            Reels(seconds: seconds, progress: 1 - exp(-seconds / 240))
        }
        .frame(height: song?.lyrics.isEmpty ?? true ? 160 : 100)
        if let click { BeatLights(click: click, downbeat: recorder.downbeat, isRunning: recorder.phase == .countIn || recorder.phase == .recording) }
        if recorder.phase == .countIn {
            Text(click == nil ? "Get ready" : "Count-in").font(.title2).foregroundStyle(.secondary)
        } else {
            Text(Clock.precise(recorder.elapsed))
                .font(.system(size: song?.lyrics.isEmpty ?? true ? 54 : 40, weight: .light).monospacedDigit())
                .accessibilityLabel("Recorded \(Clock.text(recorder.elapsed))")
        }
        LiveWaveform(peaks: recorder.peaks, marks: marks).frame(height: song?.lyrics.isEmpty ?? true ? 90 : 60)
        if recorder.level > 0.98 {
            Label("Too loud. Move the phone back a little.", systemImage: "exclamationmark.triangle.fill")
                .font(.subheadline).foregroundStyle(Color.record)
        } else if backing != nil, !AudioSession.outputIsPrivate {
            Label("Use headphones, or the first take will bleed into this one.", systemImage: "headphones")
                .font(.subheadline).foregroundStyle(.secondary)
        }
        if song?.lyrics.isEmpty ?? true { Spacer() }
        if backing == nil { markButtons }
        Deck {
            // Held down for as long as the tape is running.
            Button {} label: { KeyLabel(title: "Record", symbol: "circle.fill", isRed: true, glows: recorder.phase == .recording) }
                .buttonStyle(TapeKeyStyle(isDown: true))
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            Button { finish() } label: { KeyLabel(title: "Stop", symbol: "stop.fill") }
                .buttonStyle(TapeKeyStyle())
                .disabled(isSaving || recorder.phase == .preparing)
                .accessibilityLabel("Stop and save")
        }
    }

    private var markButtons: some View {
        FlowLayout(spacing: 8, lineSpacing: 8) {
            ForEach(SectionKind.allCases, id: \.self) { kind in
                Button { mark(kind) } label: {
                    Text(kind.label)
                        .font(.subheadline.weight(.medium))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 40)
                        .background(kind.color.opacity(marks.last?.kind == kind ? 0.45 : 0.16), in: Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .disabled(recorder.phase != .recording)
        .opacity(recorder.phase == .recording ? 1 : 0.4)
    }

    private func mark(_ kind: SectionKind) {
        var time = recorder.elapsed
        // "Keeper" marks an exact moment; the rest start on a bar line.
        if let click, kind != .spark { time = Meter.snapToBar(time, bpm: click.bpm, beatsPerBar: click.beatsPerBar) }
        // Marking the same spot twice is a change of mind.
        if let last = marks.last, abs(last.time - time) < 0.5 { marks.removeLast() }
        marks.append(SectionMark(kind: kind, time: time))
    }

    private func begin() async {
        if let backing {
            if backing.recordedToClick, let bpm = backing.bpm {
                click = .init(bpm: bpm, beatsPerBar: backing.beatsPerBar, countInBars: 1, continues: clickOn && continues)
            }
        } else if clickOn {
            click = .init(bpm: song?.bpm ?? clickBPM, beatsPerBar: song?.beatsPerBar ?? clickBeats, countInBars: countInBars, continues: continues)
        }
        recorder.onForcedStop = { reason in
            finish()
            model.alert = reason
        }
        await recorder.start(store: model.store, click: click, backing: backing, rawInput: rawInput)
    }

    private func finish() {
        guard !isSaving else { return }
        isSaving = true
        guard let result = recorder.stop() else {
            router.recording = nil
            return
        }
        if let takeID = request.layerOn {
            Task {
                await model.addLayer(result, to: takeID, compact: compact)
                router.recording = nil
            }
        } else {
            let id = model.addTake(result, songID: request.songID, marks: marks, click: click, compact: compact)
            if let songID = request.songID, let click { model.updateSong(songID) { $0.bpm = $0.bpm ?? click.bpm } }
            router.path.append(.take(id))
            router.recording = nil
        }
    }

    private func discard() {
        if let result = recorder.stop() {
            try? FileManager.default.removeItem(at: model.store.audioFolder.appending(path: result.fileName))
        }
        router.recording = nil
    }
}

/// One light per beat, driven by the same clock as the audio.
struct BeatLights: View {
    let click: Recorder.Click
    let downbeat: Double
    let isRunning: Bool

    var body: some View {
        TimelineView(.animation(paused: !isRunning)) { _ in
            let beats = (AudioSession.now - downbeat) * click.bpm / 60
            let current = isRunning && downbeat > 0 ? BeatCounter.index(beats, of: click.beatsPerBar) : -1
            HStack(spacing: 10) {
                ForEach(0..<click.beatsPerBar, id: \.self) { beat in
                    Circle()
                        .fill(beat == current ? (beat == 0 ? Color.record : Color.accentColor) : Color.secondary.opacity(0.25))
                        .frame(width: 16, height: 16)
                }
            }
        }
        .accessibilityHidden(true)
    }

    private enum BeatCounter {
        /// Works during the count-in too, when beats are still negative.
        static func index(_ beats: Double, of count: Int) -> Int {
            let beat = Int(beats.rounded(.down)) % count
            return beat < 0 ? beat + count : beat
        }
    }
}

/// The last few seconds of sound, newest at the right.
struct LiveWaveform: View {
    let peaks: [Float]
    let marks: [SectionMark]

    var body: some View {
        Canvas { context, size in
            let step: CGFloat = 4
            let visible = Int(size.width / step)
            let first = max(0, peaks.count - visible)
            let starts = marks.map { (index: Int($0.time * 20), color: $0.kind.color) }.sorted { $0.index < $1.index }
            for index in first..<max(first, peaks.count) {
                let height = max(2, CGFloat(peaks[index].squareRoot()) * size.height)
                let x = CGFloat(index - first) * step + max(0, size.width - CGFloat(peaks.count) * step)
                let color = starts.last { $0.index <= index }?.color ?? Color.secondary
                let bar = CGRect(x: x, y: (size.height - height) / 2, width: 2.5, height: height)
                context.fill(Path(roundedRect: bar, cornerRadius: 1.25), with: .color(color))
            }
        }
        .accessibilityHidden(true)
    }
}
