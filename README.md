# Songreel

Formerly Riffbook. Both apps have the new name on screen. The project files, product IDs, web address and storage names still use the old one. Leave the storage names alone, or people lose their recordings.

An iPhone voice recorder for songwriters. SwiftUI, iOS 17 or later, no third-party code, no account, no network use.

## Run it

You need a Mac with Xcode 16 or later.

1. Open `Riffbook.xcodeproj`.
2. Select the Riffbook target, then Signing & Capabilities. Choose your team and change the bundle identifier if you are not using the one registered for this app.
3. Plug in your iPhone, choose it at the top of the window and press Run.

Use a real iPhone for anything to do with sound. The Simulator's audio timing is not representative.

## Web version

`web/` is a free version for the iPhone's Home Screen: plain HTML, CSS and JavaScript with no build step. It opens with a card over the blurred tape machine: New session, or one of the last few. A session (a song, in the code) keeps its takes and lyrics together, and nothing lives outside one. The Record tab is the tape machine (held sideways, it stands to the left of the tracks), with a metronome whose sliding switch turns on the click (all the way, or only to count you in) and the tempo beside it; or a drummer in its place, with three feels (`drums.js`; `grooves.js` holds real performances and where each hit is in the recording of the kit, both made by `scripts/build-drums.py`), which is kept as a track under the take; the tuner has its own tab, with a needle, tunings and a capo; a keyboard with a piano, a bass and an organ records without the microphone (`keys.js`; the piano and bass are recordings in `sounds/`, credited there, and the organ is worked out as a Hammond makes its sound); a session can be sent to a friend as a `.songreel` file (`trade.js`), and opening the one they send back adds only what is new; under it is a multitrack of 4, 8, 16 or 24 numbered tracks, where Record goes to the track that is picked and each track can be edited or muted; a letter on each track opens that track's own takes, and lyrics have their own page. The Mix tab is a small desk: a channel for the take and each layer, side by side, each with its own set of takes, a fader, a pan knob, a meter, mute, solo, a four-band parametric equalizer, a compressor and a reverb. Held sideways, the phone gives the desk the whole screen, with the effects as letters beside each fader; a lock keeps the faders where they are. Behind the Songreel Pro switch in Settings (greyed out until then, along with the keyboard's bass and organ), the master also has mastering to a set loudness (LUFS) and tape sounds. A sung track can be transcribed on the phone itself (`transcribe.js` finds the phrases and shortens held notes, `transcribe-worker.js` runs Whisper, whose model comes from Hugging Face the first time and whose code is in `vendor/whisper-1/`), and its words are shown under its waveform. Smart Chords does the same for a track that is played, with a trained recognizer (`ears.js` gets the sound ready and decides the changes, `chord-worker.js` runs ChordMini, fetched from Hugging Face the first time; without it `chords.js` does the listening), and a lead sheet puts the two together. Lyrics follow the recording a word at a time once it is transcribed, or once each line has been tapped in time (`follow.js`), and the chords in a track can be heard and put above them with Smart Chords (`chords.js`). The lyrics have a rhyme helper that works offline (`rhymes.js`; its list, `rhymes.txt`, is made by `scripts/make-rhymes.mjs`). Sessions can go in folders. It has takes, layers, sections, a full-screen editor (zoom, movable markers, selecting a part to delete, which either closes up or leaves a gap, and crossfades that can choose their own length), looping, lyrics and chords, a shareable video of the tape machine playing with the words, the click, the tuner, key and tempo detection, import and backup. It leaves out pitch and speed and recording with the screen locked.

- Test: `node --test web/tests/music.test.mjs`
- Publish: `git push origin $(git subtree split --prefix web main):gh-pages`, with GitHub Pages serving the `gh-pages` branch.

## Layout

- `RiffCore/`: music theory, analysis, timeline maths and storage. Plain Swift with tests: `cd RiffCore && swift test`.
- `Riffbook/Audio/`: recording, playback, layering, tuner and export.
- `Riffbook/Model/`: the library, navigation and the Record Idea shortcut.
- `Riffbook/Views/`: the screens.

## Check on a device

These depend on real hardware, and have not been run on any:

- [ ] Record, lock the phone, unlock, stop. The take is complete.
- [ ] Take a phone call while recording. The take so far is saved.
- [ ] Force-quit while recording, then reopen. The recording appears in Ideas.
- [ ] Record to a click, then layer a clap on top. It lines up; if not, adjust Timing on the layer. Try wired and Bluetooth headphones.
- [ ] Play at 50% and 150% speed. The playhead matches what you hear, including in a loop.
- [ ] Unplug headphones during recording and during playback.
- [ ] Tune against another tuner.
- [ ] Share as M4A and WAV.
- [ ] Assign Record Idea to the Action button and use it with the app closed.
