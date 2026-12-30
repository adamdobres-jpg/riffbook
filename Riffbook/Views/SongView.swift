import RiffCore
import SwiftUI
import UniformTypeIdentifiers

struct SongView: View {
    let songID: UUID
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var showsLyrics = false
    @State private var isEditing = false
    @State private var showsDetails = false
    @State private var confirmsDelete = false
    @State private var importsAudio = false

    var body: some View {
        if let song = model.song(songID) {
            content(song)
        } else {
            ContentUnavailableView("This song was deleted", systemImage: "music.note")
        }
    }

    private func content(_ song: Song) -> some View {
        VStack(spacing: 0) {
            VStack(spacing: 10) {
                Button { showsDetails = true } label: {
                    HStack(spacing: 14) {
                        Label(song.key?.name ?? "Set key", systemImage: "music.quarternote.3")
                        Label(song.bpm.map { bpmText($0) + " BPM" } ?? "Set tempo", systemImage: "metronome")
                        if song.capo > 0 { Text("Capo \(song.capo)") }
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption)
                    }
                    .font(.subheadline)
                }
                Picker("Show", selection: $showsLyrics) {
                    Text("Takes").tag(false)
                    Text("Lyrics").tag(true)
                }
                .pickerStyle(.segmented)
            }
            .padding(.horizontal)
            .padding(.bottom, 10)

            if showsLyrics {
                if isEditing { LyricEditor(songID: songID) } else { lyrics(song) }
            } else {
                takes
            }
        }
        .navigationTitle(song.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if showsLyrics {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(isEditing ? "Done" : "Edit") { isEditing.toggle() }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis.circle") {
                    Button("Song Details", systemImage: "slider.horizontal.3") { showsDetails = true }
                    Button("Transpose Up", systemImage: "arrow.up") { model.updateSong(songID) { $0.transpose(by: 1) } }
                    Button("Transpose Down", systemImage: "arrow.down") { model.updateSong(songID) { $0.transpose(by: -1) } }
                    if !song.lyrics.isEmpty { ShareLink("Share Lyrics", item: song.title + "\n\n" + song.lyrics) }
                    Button("Import Audio", systemImage: "square.and.arrow.down") { importsAudio = true }
                    Button("Delete Song", systemImage: "trash", role: .destructive) { confirmsDelete = true }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !(showsLyrics && isEditing) { RecordBar(songID: songID) }
        }
        .sheet(isPresented: $showsDetails) { SongDetailsSheet(songID: songID) }
        .fileImporter(isPresented: $importsAudio, allowedContentTypes: [.audio], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { Task { await model.importAudio(urls, into: songID) } }
        }
        .confirmationDialog("Delete “\(song.title)”?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("Delete Song, Keep Takes in Ideas") { delete(keepingTakes: true) }
            Button("Delete Song and Its Takes", role: .destructive) { delete(keepingTakes: false) }
        } message: {
            Text("The lyrics will be deleted either way.")
        }
    }

    private func delete(keepingTakes: Bool) {
        dismiss()
        model.deleteSong(songID, keepingTakes: keepingTakes)
    }

    private var takes: some View {
        let takes = model.takes(in: songID)
        return List {
            // Favourites first: they are the takes worth coming back to.
            ForEach(takes.filter(\.isFavorite) + takes.filter { !$0.isFavorite }) { TakeRow(take: $0) }
        }
        .overlay {
            if takes.isEmpty {
                ContentUnavailableView("No takes yet", systemImage: "waveform",
                                       description: Text("Press record. Your lyrics stay on screen while you sing."))
            }
        }
    }

    @ViewBuilder
    private func lyrics(_ song: Song) -> some View {
        if song.lyrics.isEmpty {
            ContentUnavailableView {
                Label("No lyrics yet", systemImage: "text.quote")
            } description: {
                Text("Write words, and drop chords in as you go.")
            } actions: {
                Button("Start Writing") { isEditing = true }.buttonStyle(.borderedProminent)
            }
        } else {
            ScrollView { LyricSheetView(source: song.lyrics).padding() }
        }
    }
}

/// Lyrics as you'd want them on a stand, with chords sitting above the words.
struct LyricSheetView: View {
    let source: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(LyricSheet.parse(source).enumerated()), id: \.offset) { _, line in
                switch line {
                case .heading(let title):
                    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary).padding(.top, 6)
                case .lyric(let segments):
                    lyric(segments)
                case .blank:
                    Color.clear.frame(height: 8)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private struct Word: Hashable {
        var chord: String?
        var text: String
    }

    /// Split at spaces so long lines can wrap, keeping each chord with the word it lands on.
    private static func words(_ segments: [LyricSheet.Segment]) -> [Word] {
        segments.flatMap { segment -> [Word] in
            var words: [Word] = []
            var current = ""
            for character in segment.text {
                current.append(character)
                if character == " " {
                    words.append(Word(chord: nil, text: current))
                    current = ""
                }
            }
            if !current.isEmpty || words.isEmpty { words.append(Word(chord: nil, text: current)) }
            words[0].chord = segment.chord
            return words
        }
    }

    private func lyric(_ segments: [LyricSheet.Segment]) -> some View {
        let hasChords = segments.contains { $0.chord != nil }
        return FlowLayout {
            ForEach(Array(Self.words(segments).enumerated()), id: \.offset) { _, word in
                VStack(alignment: .leading, spacing: 0) {
                    if hasChords {
                        Text(word.chord.map { $0 + " " } ?? " ")
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(Color.accentColor)
                    }
                    Text(word.text.isEmpty ? " " : word.text).font(.system(.title3, design: .serif))
                }
            }
        }
    }
}

struct LyricEditor: View {
    let songID: UUID
    @Environment(AppModel.self) private var model
    @State private var text = ""
    @State private var controller = LyricTextController()

    private var chords: [String] {
        // With no key set, the chords of C are as good a start as any.
        (model.song(songID)?.shapeKey ?? MusicalKey(tonic: 0, isMinor: false)).commonChords
    }

    var body: some View {
        VStack(spacing: 0) {
            LyricTextView(text: $text, controller: controller)
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(chords, id: \.self) { chord in
                        Button(chord) { controller.insert("[\(chord)]") }.fontWeight(.semibold)
                    }
                    Divider().frame(height: 24)
                    ForEach([SectionKind.verse, .chorus, .bridge], id: \.self) { kind in
                        Button(kind.label) { controller.insert("\n[\(kind.label)]\n") }
                    }
                }
                .buttonStyle(.bordered)
                .padding(.horizontal)
                .padding(.vertical, 8)
            }
            .scrollIndicators(.hidden)
            .background(.bar)
        }
        .onAppear { text = model.song(songID)?.lyrics ?? "" }
        .onChange(of: text) { _, new in model.updateSong(songID) { $0.lyrics = new } }
        // Transposing from the menu rewrites the lyrics underneath the editor.
        .onChange(of: model.song(songID)?.lyrics) { _, new in if let new, new != text { text = new } }
    }
}

@MainActor
final class LyricTextController {
    weak var textView: UITextView?
    func insert(_ text: String) { textView?.insertText(text) }
}

/// UIKit's text view, because chords have to go in at the cursor.
struct LyricTextView: UIViewRepresentable {
    @Binding var text: String
    let controller: LyricTextController

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        let body = UIFont.preferredFont(forTextStyle: .title3)
        view.font = UIFont(descriptor: body.fontDescriptor.withDesign(.serif) ?? body.fontDescriptor, size: 0)
        view.adjustsFontForContentSizeCategory = true
        view.textContainerInset = UIEdgeInsets(top: 12, left: 12, bottom: 12, right: 12)
        // Smart insertion would add spaces round a chord dropped mid-word.
        view.smartInsertDeleteType = .no
        view.keyboardDismissMode = .interactive
        view.delegate = context.coordinator
        view.text = text
        controller.textView = view
        DispatchQueue.main.async { view.becomeFirstResponder() }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        if view.text != text { view.text = text }
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: LyricTextView
        init(parent: LyricTextView) { self.parent = parent }
        func textViewDidChange(_ textView: UITextView) { parent.text = textView.text }
    }
}
