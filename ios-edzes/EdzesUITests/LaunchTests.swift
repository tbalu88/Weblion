import XCTest

final class LaunchTests: XCTestCase {
    @MainActor func testTabsAreVisible() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-uitest"]
        app.launch()
        for t in ["Edzés", "Előzmények", "Gépek", "Terv"] {
            XCTAssertTrue(app.tabBars.buttons[t].waitForExistence(timeout: 10), "Hiányzik a fül: \(t)")
        }
        app.tabBars.buttons["Előzmények"].tap()
        XCTAssertTrue(app.staticTexts["Nincs előzmény"].waitForExistence(timeout: 5))
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "elozmenyek"; shot.lifetime = .keepAlways; add(shot)
    }
}
