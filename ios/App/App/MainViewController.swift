import UIKit
import Capacitor
import MediaPlayer

// The app's screen: Capacitor's web view showing hookedonpods.com, plus the lock screen's skip buttons.
// The website's lock-screen buttons can only show "10"; here they show back 15 and forward 30, like the player's own
// buttons, and call the page's window.hookedSkip (components/Player.js). The page leaves those two buttons to us.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        let center = MPRemoteCommandCenter.shared()
        center.skipBackwardCommand.preferredIntervals = [15]
        center.skipForwardCommand.preferredIntervals = [30]
        center.skipBackwardCommand.isEnabled = true
        center.skipForwardCommand.isEnabled = true
        center.skipBackwardCommand.addTarget { [weak self] _ in
            self?.skip(-15)
            return .success
        }
        center.skipForwardCommand.addTarget { [weak self] _ in
            self?.skip(30)
            return .success
        }
    }

    private func skip(_ seconds: Int) {
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.hookedSkip && window.hookedSkip(\(seconds))", completionHandler: nil)
        }
    }
}
