import XCTest

private let folder = URL(fileURLWithPath: "/tmp/riffbook-shots")

func shoot(_ name: String) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appendingPathComponent(name + ".png"))
}

/// Notes when a scene began, so the film can be cut to it.
func mark(_ scene: String) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let url = folder.appendingPathComponent("scenes.txt")
    let earlier = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
    try (earlier + "\(Date().timeIntervalSince1970) \(scene)\n").write(to: url, atomically: true, encoding: .utf8)
}

extension XCUIApplication {
    /// The app with recording unlocked and a guitar at the microphone.
    static func demo() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-unlocked", "YES", "-demoInput", "YES"]
        app.launch()
        return app
    }

    func writeSong(titled title: String, lyrics: String) {
        buttons["Add"].tap()
        buttons["New Song"].tap()
        let field = alerts.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText(title)
        alerts.buttons["Create"].tap()
        buttons["Lyrics"].tap()
        buttons["Start Writing"].tap()
        let editor = textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        editor.typeText(lyrics)
    }
}
