import XCTest

/// Taps through the main screens. scripts/demo-audio.py supplies a take called "Demo".
final class WalkthroughTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launch()
    }

    private func shoot(_ name: String) throws {
        let folder = URL(fileURLWithPath: "/tmp/riffbook-shots")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appendingPathComponent(name + ".png"))
    }

    func testPlayingATake() throws {
        let demo = app.staticTexts["Demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 20))
        sleep(6)
        try shoot("1-library")
        demo.tap()
        XCTAssertTrue(app.buttons["Play"].waitForExistence(timeout: 10))
        for section in ["Verse", "Chorus"] {
            if section == "Chorus" { app.otherElements["Playhead"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
            app.buttons["Add Section Here"].tap()
            app.buttons[section].tap()
        }
        let playhead = app.otherElements["Playhead"]
        let before = playhead.value as? String
        app.buttons["Play"].tap()
        sleep(4)
        try shoot("2-take")
        XCTAssertTrue(app.buttons["Pause"].exists, "Playback stopped by itself")
        XCTAssertNotEqual(playhead.value as? String, before, "The playhead didn't move")
        app.buttons["Pause"].tap()
    }

    func testWritingASong() throws {
        app.buttons["Add"].tap()
        app.buttons["New Song"].tap()
        let title = app.alerts.textFields.firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.typeText("Midnight Radio")
        app.alerts.buttons["Create"].tap()
        app.buttons["Lyrics"].tap()
        app.buttons["Start Writing"].tap()
        let editor = app.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        editor.typeText("[Verse]\n[Am]Midnight on the [F]radio\n[C]Singing something [G]slow\n")
        try shoot("3-editor")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Am "].waitForExistence(timeout: 5))
        try shoot("4-lyrics")
    }

    func testRecording() throws {
        app.buttons["Record"].firstMatch.tap()
        sleep(3)
        try shoot("5-recording")
        XCTAssertFalse(app.staticTexts["Recording couldn't start"].exists)
        XCTAssertTrue(app.buttons["Stop and save"].isEnabled)
        app.buttons["Chorus"].tap()
        sleep(2)
        app.buttons["Stop and save"].tap()
        XCTAssertTrue(app.buttons["Play"].waitForExistence(timeout: 10), "The new take didn't open")
        try shoot("6-saved")
    }

    func testTuner() throws {
        app.buttons["Tuner"].tap()
        sleep(2)
        try shoot("7-tuner")
        XCTAssertFalse(app.staticTexts["Can't listen"].exists)
    }
}
