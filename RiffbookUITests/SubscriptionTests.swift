import StoreKitTest
import XCTest

/// Buys through a pretend App Store, using Config/Riffbook.storekit.
final class SubscriptionTests: XCTestCase {
    func testTrialUnlocksRecording() throws {
        let session = try SKTestSession(configurationFileNamed: "Riffbook")
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true

        let app = XCUIApplication()
        app.launchArguments = ["-demoInput", "YES"]
        app.launch()
        app.buttons["Record"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Catch every idea"].waitForExistence(timeout: 15), "The paywall didn't open")
        let trial = app.buttons.containing(NSPredicate(format: "label CONTAINS[c] 'try' OR label CONTAINS[c] 'free'")).firstMatch
        XCTAssertTrue(trial.waitForExistence(timeout: 15), "No free trial was offered")
        sleep(1)
        try shoot("8-paywall")
        trial.tap()
        XCTAssertTrue(app.buttons["Stop and save"].waitForExistence(timeout: 20), "Recording didn't start after subscribing")
        sleep(2)
        app.buttons["Stop and save"].tap()
        XCTAssertTrue(app.buttons["Play"].waitForExistence(timeout: 10))
        session.clearTransactions()
    }
}
