import Foundation
import UIKit
import Capacitor
import AVFoundation
import MediaPlayer

// The iPhone app's own audio player (YY, 2026-12-03). The website's player (components/Player.js) still decides what
// plays, saves your spot, logs and so on; inside the app it hands the sound itself to this plugin through
// lib/native-audio.js, which looks to the website like a normal <audio> element. Playing through the phone rather than
// the web view is what lets the lock screen show back 15 / forward 30 (a web page can only get "10"), and keeps the
// sound going reliably when you switch apps.
//
// Because the web page can be paused by iPhone while Hooked is in the background, a few things happen here on their
// own, without waiting for the page: the lock screen's buttons, the sleep timer, counting the seconds you actually heard
// (for autolog), and starting the next episode on Up next when one ends (the page tells us which one ahead of time).
// The page catches up when it wakes: everything that happens is sent to it as an "event" with the player's state.
@objc(HookedAudioPlugin)
public class HookedAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HookedAudioPlugin"
    public let jsName = "HookedAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setSource", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMeta", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNext", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSleep", returnType: CAPPluginReturnPromise),
    ]

    private let player = AVPlayer()
    private var currentURL: String?
    private var rate: Float = 1
    private var wasPaused = true
    private var ready = false
    private var failed = false
    private var startAt: Double = 0

    // Seconds actually heard since the page last asked (small steps forward while playing; jumps don't count).
    private var heard: Double = 0
    private var lastTick: Double?

    // What to play when this episode ends: ["url", "start", "title", "artist", "album", "artwork"].
    private var next: [String: Any]?
    // Sleep timer: pause at this time, or (sleepEnd) at the end of this episode instead of moving on.
    private var sleepUntil: Date?
    private var sleepEnd = false

    // The lock screen's card.
    private var title = ""
    private var artist = ""
    private var album = "Hooked"
    private var artworkURL = ""
    private var artwork: MPMediaItemArtwork?
    private var hasPrevTrack = false
    private var hasNextTrack = false

    private var statusObservation: NSKeyValueObservation?
    private var controlObservation: NSKeyValueObservation?
    private var timeObserver: Any?

    override public func load() {
        player.automaticallyWaitsToMinimizeStalling = true
        controlObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.controlChanged() }
        }
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 1000), queue: .main) { [weak self] _ in
            self?.tick()
        }
        NotificationCenter.default.addObserver(self, selector: #selector(itemEnded(_:)), name: .AVPlayerItemDidPlayToEndTime, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        setUpRemoteCommands()
    }

    // MARK: - Calls from the page

    @objc func setSource(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let start = call.getDouble("start") ?? 0
        DispatchQueue.main.async {
            self.open(url, at: start)
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.player.currentItem != nil else {
                call.reject("Nothing loaded", "NotSupportedError")
                return
            }
            self.activateSession()
            self.player.playImmediately(atRate: self.rate)
            call.resolve()
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player.pause()
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let time = call.getDouble("time") ?? 0
        DispatchQueue.main.async {
            self.seek(to: time)
            call.resolve()
        }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        let r = Float(call.getDouble("rate") ?? 1)
        DispatchQueue.main.async {
            self.rate = r > 0 ? r : 1
            if self.player.timeControlStatus != .paused { self.player.rate = self.rate }
            self.updateNowPlaying()
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player.pause()
            self.statusObservation = nil
            self.player.replaceCurrentItem(with: nil)
            self.currentURL = nil
            self.ready = false
            self.failed = false
            self.next = nil
            self.lastTick = nil
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            call.resolve()
        }
    }

    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(self.state())
        }
    }

    @objc func setMeta(_ call: CAPPluginCall) {
        let t = call.getString("title") ?? ""
        let a = call.getString("artist") ?? ""
        let al = call.getString("album") ?? "Hooked"
        let art = call.getString("artwork") ?? ""
        let prev = call.getBool("prevTrack") ?? false
        let nxt = call.getBool("nextTrack") ?? false
        DispatchQueue.main.async {
            self.applyMeta(title: t, artist: a, album: al, artwork: art)
            self.hasPrevTrack = prev
            self.hasNextTrack = nxt
            let c = MPRemoteCommandCenter.shared()
            c.previousTrackCommand.isEnabled = prev
            c.nextTrackCommand.isEnabled = nxt
            call.resolve()
        }
    }

    @objc func setNext(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let info: [String: Any] = [
            "url": url,
            "start": call.getDouble("start") ?? 0,
            "title": call.getString("title") ?? "",
            "artist": call.getString("artist") ?? "",
            "album": call.getString("album") ?? "Hooked",
            "artwork": call.getString("artwork") ?? "",
        ]
        DispatchQueue.main.async {
            self.next = url.isEmpty ? nil : info
            call.resolve()
        }
    }

    @objc func setSleep(_ call: CAPPluginCall) {
        let until = call.getDouble("until") ?? 0
        let end = call.getBool("end") ?? false
        DispatchQueue.main.async {
            self.sleepUntil = until > 0 ? Date(timeIntervalSince1970: until / 1000) : nil
            self.sleepEnd = end
            call.resolve()
        }
    }

    // MARK: - Playing

    private func open(_ url: String, at start: Double) {
        statusObservation = nil
        ready = false
        failed = false
        lastTick = nil
        startAt = start
        guard let u = URL(string: url), !url.isEmpty else {
            player.replaceCurrentItem(with: nil)
            currentURL = nil
            return
        }
        currentURL = url
        let item = AVPlayerItem(url: u)
        item.audioTimePitchAlgorithm = .timeDomain // clearer speech when sped up
        statusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            DispatchQueue.main.async { self?.statusChanged(item) }
        }
        player.replaceCurrentItem(with: item)
        updateNowPlaying()
    }

    private func statusChanged(_ item: AVPlayerItem) {
        guard item === player.currentItem else { return }
        if item.status == .readyToPlay && !ready {
            ready = true
            if startAt > 0 {
                let at = startAt
                startAt = 0
                player.seek(to: CMTime(seconds: at, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                    DispatchQueue.main.async {
                        self?.emit("loadedmetadata")
                        self?.updateNowPlaying()
                    }
                }
            } else {
                emit("loadedmetadata")
                updateNowPlaying()
            }
        } else if item.status == .failed && !failed {
            failed = true
            emit("error", ["message": item.error?.localizedDescription ?? ""])
        }
    }

    private func seek(to time: Double) {
        guard player.currentItem != nil else { return }
        let d = duration()
        let t = max(0, d > 0 ? min(time, d - 0.5) : time)
        lastTick = nil
        player.seek(to: CMTime(seconds: t, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            DispatchQueue.main.async {
                self?.lastTick = nil
                self?.emit("seeked")
                self?.updateNowPlaying()
            }
        }
    }

    private func controlChanged() {
        switch player.timeControlStatus {
        case .playing:
            if wasPaused { emit("play") }
            wasPaused = false
            emit("playing")
        case .waitingToPlayAtSpecifiedRate:
            if wasPaused { emit("play") }
            wasPaused = false
        case .paused:
            if !wasPaused { emit("pause") }
            wasPaused = true
            lastTick = nil
        @unknown default:
            break
        }
        updateNowPlaying()
    }

    private func tick() {
        let now = currentTime()
        if player.timeControlStatus == .playing, let last = lastTick {
            let step = now - last
            if step > 0 && step <= 5 { heard += step }
        }
        lastTick = player.timeControlStatus == .playing ? now : nil
        if let until = sleepUntil, Date() >= until {
            sleepUntil = nil
            player.pause()
        }
    }

    @objc private func itemEnded(_ note: Notification) {
        DispatchQueue.main.async {
            guard let item = note.object as? AVPlayerItem, item === self.player.currentItem else { return }
            // Move on to the next episode by ourselves (the page may be asleep), unless the sleep timer says stop here.
            let upcoming = self.sleepEnd ? nil : self.next
            self.sleepEnd = false
            if let n = upcoming, let url = n["url"] as? String, !url.isEmpty {
                self.emit("ended", ["next": url])
                self.next = nil
                self.applyMeta(title: n["title"] as? String ?? "", artist: n["artist"] as? String ?? "", album: n["album"] as? String ?? "Hooked", artwork: n["artwork"] as? String ?? "")
                self.hasPrevTrack = false
                self.hasNextTrack = false
                MPRemoteCommandCenter.shared().previousTrackCommand.isEnabled = false
                MPRemoteCommandCenter.shared().nextTrackCommand.isEnabled = false
                self.open(url, at: n["start"] as? Double ?? 0)
                self.activateSession()
                self.player.playImmediately(atRate: self.rate)
            } else {
                self.player.pause()
                self.emit("ended")
            }
        }
    }

    // A phone call or another app's sound stopped us: carry on afterwards when iPhone says to.
    @objc private func interrupted(_ note: Notification) {
        guard let info = note.userInfo,
              let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        guard type == .ended, let optRaw = info[AVAudioSessionInterruptionOptionKey] as? UInt else { return }
        if AVAudioSession.InterruptionOptions(rawValue: optRaw).contains(.shouldResume) {
            DispatchQueue.main.async {
                guard self.player.currentItem != nil else { return }
                self.activateSession()
                self.player.playImmediately(atRate: self.rate)
            }
        }
    }

    private func activateSession() {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .spokenAudio, options: [])
        try? s.setActive(true)
    }

    // MARK: - Lock screen

    private func setUpRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()
        c.playCommand.isEnabled = true
        c.playCommand.addTarget { [weak self] _ in
            guard let self = self, self.player.currentItem != nil else { return .noActionableNowPlayingItem }
            self.activateSession()
            self.player.playImmediately(atRate: self.rate)
            return .success
        }
        c.pauseCommand.isEnabled = true
        c.pauseCommand.addTarget { [weak self] _ in
            self?.player.pause()
            return .success
        }
        c.togglePlayPauseCommand.isEnabled = true
        c.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self, self.player.currentItem != nil else { return .noActionableNowPlayingItem }
            if self.player.timeControlStatus == .paused {
                self.activateSession()
                self.player.playImmediately(atRate: self.rate)
            } else {
                self.player.pause()
            }
            return .success
        }
        // Back 15 and forward 30, like the buttons in Hooked's player.
        c.skipBackwardCommand.preferredIntervals = [15]
        c.skipBackwardCommand.isEnabled = true
        c.skipBackwardCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            self.seek(to: self.currentTime() - 15)
            return .success
        }
        c.skipForwardCommand.preferredIntervals = [30]
        c.skipForwardCommand.isEnabled = true
        c.skipForwardCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            self.seek(to: self.currentTime() + 30)
            return .success
        }
        c.changePlaybackPositionCommand.isEnabled = true
        c.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self = self, let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self.seek(to: e.positionTime)
            return .success
        }
        // In a list's clips, the track buttons jump between clips; the page does that (it knows the clips).
        c.previousTrackCommand.isEnabled = false
        c.previousTrackCommand.addTarget { [weak self] _ in
            guard let self = self, self.hasPrevTrack else { return .noSuchContent }
            self.emit("remote", ["action": "previoustrack"])
            return .success
        }
        c.nextTrackCommand.isEnabled = false
        c.nextTrackCommand.addTarget { [weak self] _ in
            guard let self = self, self.hasNextTrack else { return .noSuchContent }
            self.emit("remote", ["action": "nexttrack"])
            return .success
        }
    }

    private func applyMeta(title: String, artist: String, album: String, artwork url: String) {
        self.title = title
        self.artist = artist
        self.album = album
        if url != artworkURL {
            artworkURL = url
            artwork = nil
            if let u = URL(string: url), !url.isEmpty {
                URLSession.shared.dataTask(with: u) { [weak self] data, _, _ in
                    guard let data = data, let image = UIImage(data: data) else { return }
                    DispatchQueue.main.async {
                        guard let self = self, self.artworkURL == url else { return }
                        self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                        self.updateNowPlaying()
                    }
                }.resume()
            }
        }
        updateNowPlaying()
    }

    private func updateNowPlaying() {
        guard currentURL != nil else { return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: artist,
            MPMediaItemPropertyAlbumTitle: album,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTime(),
            MPNowPlayingInfoPropertyPlaybackRate: player.timeControlStatus == .paused ? 0.0 : Double(rate),
            MPNowPlayingInfoPropertyDefaultPlaybackRate: Double(rate),
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        let d = duration()
        if d > 0 { info[MPMediaItemPropertyPlaybackDuration] = d }
        if let art = artwork { info[MPMediaItemPropertyArtwork] = art }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    // MARK: - State sent to the page

    private func currentTime() -> Double {
        let t = player.currentTime().seconds
        return t.isFinite ? max(0, t) : 0
    }

    private func duration() -> Double {
        guard let item = player.currentItem else { return 0 }
        let d = item.duration.seconds
        return d.isFinite && d > 0 ? d : 0
    }

    // The player's state; the heard seconds are handed over once (the page adds them up).
    private func state() -> [String: Any] {
        let h = heard
        heard = 0
        return [
            "src": currentURL ?? "",
            "time": currentTime(),
            "duration": duration(),
            "paused": player.timeControlStatus == .paused,
            "ready": ready,
            "failed": failed,
            "rate": Double(rate),
            "heard": h,
            "at": Date().timeIntervalSince1970 * 1000,
        ]
    }

    private func emit(_ type: String, _ extra: [String: Any] = [:]) {
        var data = state()
        data["type"] = type
        for (k, v) in extra { data[k] = v }
        notifyListeners("event", data: data)
    }
}
