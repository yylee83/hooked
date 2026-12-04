import UIKit
import Capacitor

// The app's screen: Capacitor's web view showing hookedonpods.com, plus the app's own audio player
// (HookedAudioPlugin.swift), which gives the lock screen back 15 / forward 30. The website finds it through
// window.Capacitor (lib/native-audio.js); older app builds without it keep playing through the web page.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(HookedAudioPlugin())
    }
}
