import XCTest

final class LaunchTests: XCTestCase {
    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    @MainActor func testTabsAreVisible() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-uitest"]
        app.launch()
        for t in ["Edzés", "Előzmények", "Gépek", "Terv"] {
            XCTAssertTrue(app.tabBars.buttons[t].waitForExistence(timeout: 10), "Hiányzik a fül: \(t)")
        }
        app.tabBars.buttons["Előzmények"].tap()
        XCTAssertTrue(app.staticTexts["Nincs előzmény"].waitForExistence(timeout: 5))
        shot(app, "elozmenyek-ures")
    }

    /// Üres edzés → gyakorlat keresése → sorozat kitöltése és kipipálása → befejezés → az előzményekben megjelenik.
    @MainActor func testLogWorkout() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-uitest"]
        app.launch()
        app.buttons["Üres edzés indítása"].tap()
        XCTAssertTrue(app.buttons["Gyakorlat hozzáadása"].waitForExistence(timeout: 5))
        app.buttons["Gyakorlat hozzáadása"].tap()
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap(); search.typeText("lehuz")
        shot(app, "gyakorlatvalaszto")
        app.buttons.containing(.staticText, identifier: "Lehúzás csigán").firstMatch.tap()
        let fields = app.textFields
        XCTAssertTrue(fields.element(boundBy: 1).waitForExistence(timeout: 5))
        fields.element(boundBy: 1).tap(); fields.element(boundBy: 1).typeText("50")
        fields.element(boundBy: 2).tap(); fields.element(boundBy: 2).typeText("10")
        app.buttons["Megjelölés készként"].firstMatch.tap()
        shot(app, "edzes-rogzites")
        app.buttons["Befejezés"].tap()
        app.buttons["Befejezés és mentés"].tap()
        app.tabBars.buttons["Előzmények"].tap()
        XCTAssertTrue(app.staticTexts["Lehúzás csigán"].waitForExistence(timeout: 5))
        shot(app, "elozmenyek")
    }
}
