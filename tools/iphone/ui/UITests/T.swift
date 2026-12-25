import XCTest
/// Opens Jarvis's stand-in page from its Home Screen icon and taps each way of playing. Pictures and what is on screen go to /tmp/shots.
final class T: XCTestCase {
    func snap(_ n: String) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/shots/\(n).png")) }
    func tree(_ n: String, _ a: XCUIApplication) { try? a.debugDescription.write(toFile: "/tmp/shots/\(n).txt", atomically: true, encoding: .utf8) }
    func testAll() {
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard"), web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
        XCUIDevice.shared.press(.home); sleep(2); snap("0-home"); tree("0-home", sb)
        for way in ["LIVE", "BLANK", "MP4", "MKV", "TS"] {
            web.terminate(); XCUIDevice.shared.press(.home); sleep(2)
            var icon = sb.icons["JarvisTest"]
            for _ in 0..<4 where !icon.isHittable { sb.swipeLeft(); sleep(1); icon = sb.icons["JarvisTest"] }
            guard icon.exists else { print("RESULT \(way): no icon"); snap("\(way)-noicon"); tree("noicon", sb); return }
            icon.tap(); sleep(5)
            let b = web.descendants(matching: .any)[way]
            print("RESULT \(way): page open \(b.waitForExistence(timeout: 15))"); snap("\(way)-1-page")
            if !b.exists { tree("\(way)-page", web); continue }
            b.firstMatch.tap(); sleep(12); snap("\(way)-2-open"); tree("\(way)-open", web)
            sleep(12); snap("\(way)-3-later")
            print("RESULT \(way): web app still in front \(web.state == .runningForeground)")
            for d in ["Done", "Close", "Back"] { let x = web.buttons[d].firstMatch; if x.exists && x.isHittable { x.tap(); sleep(3); print("RESULT \(way): pressed \(d), page back \(b.exists && b.isHittable)"); break } }
            snap("\(way)-4-after")
        }
    }
}
