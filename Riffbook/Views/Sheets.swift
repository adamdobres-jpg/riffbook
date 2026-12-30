import RiffCore
import StoreKit
import SwiftUI

struct KeyPicker: View {
    @Binding var key: MusicalKey?

    var body: some View {
        Picker("Key", selection: $key) {
            Text("Not set").tag(MusicalKey?.none)
            ForEach(MusicalKey.all, id: \.self) { Text($0.name).tag(MusicalKey?.some($0)) }
        }
    }
}

struct TempoControl: View {
    @Binding var bpm: Double
    @State private var taps = TapTempo()

    var body: some View {
        Stepper(value: $bpm, in: 40...240, step: 1) {
            HStack {
                Text("Tempo")
                Spacer()
                Text(bpmText(bpm) + " BPM").monospacedDigit().foregroundStyle(.secondary)
            }
        }
        Button("Tap Tempo", systemImage: "hand.tap") {
            if let tempo = taps.tap(at: AudioSession.now) { bpm = tempo }
        }
    }
}

struct SongDetailsSheet: View {
    let songID: UUID
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private func binding<Value>(_ path: WritableKeyPath<Song, Value>, _ fallback: Value) -> Binding<Value> {
        Binding(get: { model.song(songID)?[keyPath: path] ?? fallback },
                set: { value in model.updateSong(songID) { $0[keyPath: path] = value } })
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Title", text: binding(\.title, "")).font(.system(.title3, design: .serif))
                Section {
                    KeyPicker(key: binding(\.key, nil))
                    Stepper(value: binding(\.capo, 0), in: 0...11) {
                        LabeledContent("Capo", value: (model.song(songID)?.capo ?? 0) == 0 ? "None" : "Fret \(model.song(songID)?.capo ?? 0)")
                    }
                } footer: {
                    if let song = model.song(songID), song.capo > 0, let key = song.key, let shapes = song.shapeKey {
                        Text("Sounds in \(key.name). Play \(shapes.name) shapes.")
                    }
                }
                Section {
                    if model.song(songID)?.bpm == nil {
                        Button("Set Tempo") { model.updateSong(songID) { $0.bpm = 100 } }
                    } else {
                        TempoControl(bpm: Binding(get: { model.song(songID)?.bpm ?? 100 },
                                                  set: { new in model.updateSong(songID) { $0.bpm = new } }))
                        Button("Clear Tempo", role: .destructive) { model.updateSong(songID) { $0.bpm = nil } }
                    }
                    Stepper("\(model.song(songID)?.beatsPerBar ?? 4) beats per bar", value: binding(\.beatsPerBar, 4), in: 2...12)
                }
            }
            .navigationTitle("Song Details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

struct ClickSheet: View {
    var songID: UUID?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @AppStorage(Pref.clickOn) private var clickOn = false
    @AppStorage(Pref.clickBPM) private var clickBPM = 100.0
    @AppStorage(Pref.clickBeats) private var clickBeats = 4
    @AppStorage(Pref.countInBars) private var countInBars = 1
    @AppStorage(Pref.clickContinues) private var continues = true

    /// In a song, the song's own tempo is the one being changed.
    private var bpm: Binding<Double> {
        Binding(get: { model.song(songID)?.bpm ?? clickBPM }, set: { new in
            if let songID { model.updateSong(songID) { $0.bpm = new } } else { clickBPM = new }
        })
    }

    private var beats: Binding<Int> {
        Binding(get: { model.song(songID)?.beatsPerBar ?? clickBeats }, set: { new in
            if let songID { model.updateSong(songID) { $0.beatsPerBar = new } } else { clickBeats = new }
        })
    }

    var body: some View {
        NavigationStack {
            Form {
                Toggle("Record to a Click", isOn: $clickOn)
                if clickOn {
                    Section {
                        TempoControl(bpm: bpm)
                        Stepper("\(beats.wrappedValue) beats per bar", value: beats, in: 2...12)
                        Picker("Count-in", selection: $countInBars) {
                            Text("1 bar").tag(1)
                            Text("2 bars").tag(2)
                        }
                    }
                    Section {
                        Toggle("Keep Clicking While Recording", isOn: $continues)
                    } footer: {
                        Text("Only through headphones. On the speaker the click stops after the count-in, so it doesn't end up in your take; the beat keeps flashing on screen.")
                    }
                }
            }
            .navigationTitle("Click")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(Pref.rawInput) private var rawInput = true
    @AppStorage(Pref.compact) private var compact = false
    @AppStorage(Pref.a4) private var a4 = 440.0
    @Environment(Membership.self) private var membership
    @State private var managesSubscription = false
    @State private var showsPaywall = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if membership.isActive {
                        Button("Manage Subscription") { managesSubscription = true }
                    } else {
                        Button("Subscribe or Restore") { showsPaywall = true }
                    }
                }
                Section {
                    Toggle("Natural Dynamics", isOn: $rawInput)
                } footer: {
                    Text("Turns off the iPhone's voice processing, so quiet parts stay quiet and loud parts aren't squashed.")
                }
                Section {
                    Picker("Quality", selection: $compact) {
                        Text("Lossless").tag(false)
                        Text("Compact").tag(true)
                    }
                } footer: {
                    Text(compact ? "AAC. Sounds great and takes little space." : "24-bit, about 9 MB a minute.")
                }
                Section("Tuner") {
                    Stepper(value: $a4, in: 415...466, step: 1) { LabeledContent("A4", value: "\(Int(a4)) Hz") }
                }
                Section {
                    LabeledContent("Record with one press", value: "Record Idea")
                } footer: {
                    Text("On an iPhone with an Action button, open Settings, choose Action Button, then Shortcut, and pick Record Idea.")
                }
                Section {
                    LabeledContent("Your recordings", value: "Files app")
                } footer: {
                    Text("Every take is in On My iPhone, in the Riffbook folder. Audio you put there appears in Ideas next time the app starts.")
                }
                Section {
                    Link("Help", destination: Links.support)
                    Link("Privacy Policy", destination: Links.privacy)
                    Link("Terms of Use", destination: Links.terms)
                }
            }
            .manageSubscriptionsSheet(isPresented: $managesSubscription)
            .sheet(isPresented: $showsPaywall) { PaywallView() }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

struct TunerView: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(Pref.a4) private var a4 = 440.0
    @State private var tuner = Tuner()

    var body: some View {
        let note = tuner.frequency.map { NoteReading(frequency: $0, a4: a4) }
        NavigationStack {
            VStack(spacing: 28) {
                if let problem = tuner.problem {
                    ContentUnavailableView("Can't listen", systemImage: "mic.slash", description: Text(problem))
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text(note?.name ?? "–").font(.system(size: 110, weight: .semibold, design: .serif))
                        Text(note.map { "\($0.octave)" } ?? "").font(.title).foregroundStyle(.secondary)
                    }
                    .foregroundStyle(note?.isInTune == true ? Color.green : Color.primary)
                    needle(note)
                    Text(advice(note)).font(.headline).foregroundStyle(.secondary)
                    Text(tuner.frequency.map { String(format: "%.1f Hz", $0) } ?? " ").font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                }
            }
            .padding()
            .navigationTitle("Tuner")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        // Solid, or the red record button glows through behind the needle.
        .presentationBackground(Color(uiColor: .systemBackground))
        .sensoryFeedback(.success, trigger: note?.isInTune == true) { _, new in new }
        .task { await tuner.start() }
        .onDisappear { tuner.stop() }
    }

    private func needle(_ note: NoteReading?) -> some View {
        GeometryReader { space in
            let middle = space.size.width / 2
            ZStack {
                ForEach(-5...5, id: \.self) { tick in
                    Capsule().fill(Color.secondary.opacity(tick == 0 ? 0.9 : 0.35))
                        .frame(width: 2, height: tick == 0 ? 44 : 20)
                        .position(x: middle + CGFloat(tick) * middle * 0.18, y: 30)
                }
                if let note {
                    Capsule().fill(note.isInTune ? Color.green : Color.accentColor)
                        .frame(width: 6, height: 56)
                        .position(x: middle + CGFloat(note.cents / 50) * middle * 0.9, y: 30)
                        .animation(.easeOut(duration: 0.12), value: note.cents)
                }
            }
        }
        .frame(height: 60)
        .accessibilityHidden(true)
    }

    private func advice(_ note: NoteReading?) -> String {
        guard let note else { return "Play one string" }
        if note.isInTune { return "In tune" }
        return "\(Int(abs(note.cents).rounded())) cents \(note.cents < 0 ? "flat, tune up" : "sharp, tune down")"
    }
}
