import XCTest
/// Adds the page to the Home Screen the way a person does, opens it from the icon, plays a channel, and looks for every way back.
final class T: XCTestCase {
    let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard"), web = XCUIApplication(bundleIdentifier: "com.apple.webapp"), saf = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    var n = 0
    func note(_ s: String) { print("RESULT \(s)") }
    func snap(_ t: String, _ a: XCUIApplication? = nil) { n += 1; let f = String(format: "/tmp/shots/%02d-%@", n, t); try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: f + ".png")); if let a { try? a.debugDescription.write(toFile: f + ".txt", atomically: true, encoding: .utf8) } }
    @discardableResult func tap(_ a: XCUIApplication, _ names: [String], _ wait: Double = 5) -> Bool {
        let p = NSPredicate(format: "label IN %@ OR identifier IN %@", names, names), end = Date().addingTimeInterval(wait)
        repeat { for q in [a.buttons, a.cells, a.menuItems, a.staticTexts, a.otherElements] { let m = q.matching(p); for i in 0..<min(m.count, 4) { let e = m.element(boundBy: i); if e.isHittable { e.tap(); return true } } }; usleep(400_000) } while Date() < end
        return false
    }
    func here() -> Bool { let e = row("ALPHA NEWS"); return e.exists && e.isHittable }
    func row(_ t: String) -> XCUIElement { web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", t)).firstMatch }
    func testAll() {
        continueAfterFailure = true
        XCUIDevice.shared.press(.home); sleep(2); let icon = sb.icons["ClipTest"]
        for _ in 0..<4 where !(icon.exists && icon.isHittable) { sb.swipeLeft(); sleep(1) }
        icon.tap(); sleep(12); snap("open", web)
        let f = web.searchFields.firstMatch
        for name in ["ALPHA NEWS", "BRAVO NEWS", "CHARLIE NEWS", "DELTA NEWS", "ECHO NEWS", "FOXTROT NEWS", "GOLF NEWS", "HOTEL NEWS"] {
            if !here() && f.waitForExistence(timeout: 10) { f.tap(); f.typeText("news\n"); sleep(3) }
            snap("\(name)-list", web); note("--- \(name): list shown \(here())")
            guard row(name).waitForExistence(timeout: 5) else { note("no row"); continue }
            row(name).coordinate(withNormalizedOffset: .init(dx: 0.1, dy: 0.5)).tap(); sleep(12); snap("\(name)-opened"); sleep(3); snap("\(name)-later"); note("\(name): still on the list \(here())")
            for (way, act) in [("tap then X", { self.web.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap(); sleep(1); self.snap("\(name)-controls", self.web); _ = self.tap(self.web, ["Done", "Close"], 2) }),
                               ("edge swipe", { self.web.coordinate(withNormalizedOffset: .init(dx: 0.0, dy: 0.7)).press(forDuration: 0.05, thenDragTo: self.web.coordinate(withNormalizedOffset: .init(dx: 0.9, dy: 0.7))) }),
                               ("leave and reopen", { XCUIDevice.shared.press(.home); sleep(2); self.web.activate() }),
                               ("close the app and open it", { self.web.terminate(); sleep(1); XCUIDevice.shared.press(.home); sleep(1); self.sb.icons["ClipTest"].tap(); sleep(8); f.tap(); f.typeText("news\n") })] as [(String, () -> Void)] {
                if here() { break }
                act(); sleep(3); note("\(name): \(way) -> back \(here())")
            }
            snap("\(name)-end", web)
        }
    }
}
