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
    func here() -> Bool { let t = web.staticTexts.matching(NSPredicate(format: "label CONTAINS 'standalone'")).firstMatch; if t.exists && t.isHittable { note("  Jarvis page: \(t.label)"); return true }; return false }
    func testAll() {
        continueAfterFailure = true
        let ip = (try! String(contentsOfFile: "/tmp/ip.txt", encoding: .utf8)).trimmingCharacters(in: .whitespacesAndNewlines)
        saf.launch(); sleep(4); saf.open(URL(string: "https://\(ip):8443/")!); sleep(8); snap("safari", saf)
        for k in 0..<4 {
            if tap(saf, ["Share", "ShareButton"], 1) { note("share menu open"); break }
            if tap(saf, ["xmark.circle.fill"], 1) || (saf.buttons["Close"].exists && tap(saf, ["Close"], 1)) { sleep(1) }
            saf.buttons["MoreMenuButton"].firstMatch.tap(); sleep(2); snap("more\(k)", saf)
        }
        sleep(3); snap("share", saf)
        if !tap(saf, ["Add to Home Screen"], 2) { tap(saf, ["View More", "More", "Show More"], 2); for _ in 0..<4 { if tap(saf, ["Add to Home Screen"], 1) { break }; saf.swipeUp() } }
        sleep(3); snap("add", saf); note("added \(tap(saf, ["Add"], 4) || tap(sb, ["Add"], 2))"); sleep(4)
        for (name, way) in [("JarvisTest", "LIVE"), ("JarvisTest", "BLANK"), ("ClipTest", "LIVE")] {
            web.terminate(); XCUIDevice.shared.press(.home); sleep(3); let icon = sb.icons[name]
            for _ in 0..<4 where !(icon.exists && icon.isHittable) { sb.swipeLeft(); sleep(1) }
            guard icon.exists else { note("no icon \(name)"); snap("noicon", sb); continue }
            icon.tap(); sleep(6); snap("\(way)-page", web); note("--- \(name) \(way) start \(here())")
            guard web.buttons[way].waitForExistence(timeout: 5) else { note("no button"); continue }
            web.buttons[way].tap(); sleep(10); snap("\(way)-playing", web)
            web.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap(); sleep(1); snap("\(way)-after-tap", web)
            note("\(way) buttons on screen: " + web.buttons.allElementsBoundByIndex.filter { $0.isHittable }.map { $0.label }.joined(separator: ", "))
            if tap(web, ["Done", "Close", "Back", "Close Video"], 1) { sleep(3); snap("\(way)-after-done", web); note("\(way) Done/Close -> back \(here())") }
            if !here() { web.coordinate(withNormalizedOffset: .init(dx: 0.0, dy: 0.7)).press(forDuration: 0.05, thenDragTo: web.coordinate(withNormalizedOffset: .init(dx: 0.9, dy: 0.7))); sleep(3); snap("\(way)-after-swipe", web); note("\(way) edge swipe -> back \(here())") }
            if !here() { XCUIDevice.shared.press(.home); sleep(2); web.activate(); sleep(3); snap("\(way)-reopened", web); note("\(way) leave and reopen -> back \(here())") }
        }
    }
}
