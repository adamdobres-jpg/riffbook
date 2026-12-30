import XCTest

/// Performs the app for the camera. Run by the "Store media" workflow while the screen is recorded.
final class TourTests: XCTestCase {
    func testTour() throws {
        continueAfterFailure = false
        let app = XCUIApplication.demo()
        app.writeSong(titled: "Midnight Radio", lyrics: """
        [Verse]
        [Am]Headlights on the [F]water
        [C]Static in the [G]air
        [Am]Every song's a [F]letter
        [C]To no one any[G]where

        [Chorus]
        [Am]Midnight [F]radio
        [C]Play me something [G]slow

        """)
        app.buttons["Done"].firstMatch.tap()
        sleep(1)

        try mark("lyrics")
        try shoot("store-2-lyrics")
        sleep(2)
        app.buttons["Record"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Stop and save"].waitForExistence(timeout: 10))
        try mark("record")
        app.buttons["Verse"].tap()
        sleep(9)
        app.buttons["Chorus"].tap()
        sleep(3)
        try shoot("store-1-record")
        sleep(5)
        app.buttons["Stop and save"].tap()
        XCTAssertTrue(app.buttons["Play"].waitForExistence(timeout: 10))
        // Wait for the key and tempo off camera.
        sleep(5)

        try mark("play")
        app.buttons["Play"].tap()
        sleep(3)
        try shoot("store-3-take")
        app.buttons["Loop Chorus"].tap()
        sleep(3)
        app.buttons["Rewind"].press(forDuration: 1.5)
        app.buttons["Stop"].tap()

        app.swipeUp()
        try mark("layer")
        app.buttons["Record a Layer"].tap()
        XCTAssertTrue(app.buttons["Stop and save"].waitForExistence(timeout: 10))
        sleep(6)
        app.buttons["Stop and save"].tap()
        XCTAssertTrue(app.staticTexts["Timing"].firstMatch.waitForExistence(timeout: 15))
        sleep(1)
        try mark("layers")
        try shoot("store-4-layers")
        sleep(2)

        app.navigationBars.buttons.firstMatch.tap()
        app.navigationBars.buttons.firstMatch.tap()
        try mark("tuner")
        app.buttons["Tuner"].tap()
        sleep(3)
        try shoot("store-5-tuner")
        sleep(2)
        app.buttons["Done"].firstMatch.tap()
        sleep(1)
        try mark("library")
        try shoot("store-6-library")
        sleep(3)
        try mark("end")
    }
}
