import SwiftUI

/// Settings that apply across the app, stored in UserDefaults.
enum Pref {
    static let clickOn = "click.on"
    static let clickBPM = "click.bpm"
    static let clickBeats = "click.beats"
    static let countInBars = "click.countIn"
    static let clickContinues = "click.continues"
    static let rawInput = "audio.raw"
    static let compact = "audio.compact"
    static let a4 = "tuner.a4"
}
