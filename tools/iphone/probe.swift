// Plays each stand-in channel with Apple's own player (the one Safari uses) and reports: does the clock run, is there a video track, does a picture come out.
import AVFoundation
import CoreVideo
let base = CommandLine.arguments[1]
for (n, name) in [("1","H.264"),("2","HEVC 8-bit in TS"),("3","HEVC 10-bit in TS"),("4","H.264 interlaced"),("5","H.264 10-bit"),("6","H.264 segments cut off keyframes"),("7","MPEG-2"),("8","HEVC in fMP4")] {
    let item = AVPlayerItem(url: URL(string: "\(base)/\(n).m3u8")!)
    let out = AVPlayerItemVideoOutput(pixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    item.add(out); let p = AVPlayer(playerItem: item); p.volume = 0; p.play()
    var frames = 0, lit = 0; let end = Date().addingTimeInterval(14)
    while Date() < end {
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        let t = item.currentTime()
        if out.hasNewPixelBuffer(forItemTime: t), let b = out.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: nil) {
            frames += 1; CVPixelBufferLockBaseAddress(b, .readOnly)
            let q = CVPixelBufferGetBaseAddress(b)!.assumingMemoryBound(to: UInt8.self), len = CVPixelBufferGetDataSize(b); var m: UInt8 = 0
            for i in stride(from: 1, to: len, by: 4001) { m = max(m, q[i]) }
            if m > 60 { lit += 1 }; CVPixelBufferUnlockBaseAddress(b, .readOnly)
        }
    }
    let kinds = item.tracks.map { "\($0.assetTrack?.mediaType.rawValue ?? "?"):\($0.isEnabled)" }.joined(separator: ",")
    let err = item.error.map { String("\($0)".prefix(160)) } ?? ""
    print("PROBE \(name) | clock \(String(format: "%.1f", item.currentTime().seconds)) | size \(Int(item.presentationSize.width))x\(Int(item.presentationSize.height)) | tracks \(kinds) | frames \(frames) lit \(lit) | status \(item.status.rawValue) \(err)")
    fflush(stdout); p.replaceCurrentItem(with: nil)
}
