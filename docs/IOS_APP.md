# The iPhone app

The App Store app is a thin native shell (Capacitor) around the live site: it opens https://hookedonpods.com full
screen, so every change merged to `main` reaches the app too, with no new App Store release. A new release is only
needed when something in `ios/` or `capacitor.config.json` changes (icon, opening screen, native features).

## What's in the repo

| Where | What |
|---|---|
| `capacitor.config.json` | App id `com.hookedonpods.app`, name "Hooked", loads `https://hookedonpods.com`. Adds `HookedApp` to the browser's user agent, so the site can tell it's inside the app. `contentInset: always` keeps pages below the clock and above the home bar (the site doesn't use `viewport-fit=cover`). Navigation is limited to app-bound domains so the site's service worker (downloads, offline page) runs. |
| `ios/` | The Xcode project (made by `npx cap add ios`; Swift Package Manager, no CocoaPods). iPhone only, portrait only. |
| `ios/App/App/Info.plist` | `UIBackgroundModes: audio` (keeps playing with the screen locked), `WKAppBoundDomains: hookedonpods.com`, no export-compliance question. |
| `ios/App/App/AppDelegate.swift` | Sets the audio session to playback, so podcasts play with the silent switch on. |
| `ios/App/App/Assets.xcassets` | The 1024×1024 icon and the cream opening screen, made by `node scripts/make-app-icons.mjs`. |
| `ios/App/App/MainViewController.swift` | Registers the app's own audio player plugin. Set as the screen's class in `Main.storyboard`. |
| `ios/App/App/HookedAudioPlugin.swift` | The app's own audio player (2026-12-03): plays episodes through the phone (AVPlayer), fills in the lock screen with back 15 / forward 30, keeps the sleep timer, counts seconds heard and starts the next Up next episode by itself. The website reaches it through `lib/native-audio.js`, which looks like an `<audio>` element to `components/Player.js`. Downloads still play in the web page. Needs a new TestFlight build when changed. |
| Plugins (`package.json`, run `npx cap sync ios` after changing) | `@capacitor/haptics` (real taps, used by `lib/haptics.js`), `@capacitor/file-transfer` + `@capacitor/filesystem` (downloads in `lib/downloads.js`: the phone fetches the file itself, so hosts that block websites, like Conan, save too). The page reaches them through `window.Capacitor.Plugins`, so the website never bundles them. |
| `mobile/www/` | Two small local pages: a fallback, and "Can't reach Hooked" when the site doesn't load. |

## Run it on a Mac (first time)

1. Install **Xcode** from the Mac App Store, open it once, and let it install the iOS components.
2. In Terminal:
   ```
   cd ~/hooked
   git pull
   npm install
   npm run ios
   ```
   `npm run ios` copies the settings into the Xcode project and opens it in Xcode.
3. In Xcode, click **App** at the top of the left sidebar → **Signing & Capabilities** → **Team**: pick the Apple
   Developer account. Leave the bundle identifier as `com.hookedonpods.app`.
4. At the top of the window, pick an iPhone simulator (or plug in your iPhone and pick it), then press ▶ (Run).
   On a real iPhone the first time: Settings → Privacy & Security → **Developer Mode** → on, restart, then allow it.

After pulling changes to `ios/` or `capacitor.config.json`, run `npm run ios` again before pressing ▶.

## When the TestFlight app needs a new build

Website changes reach the app as soon as they're merged to `main`: close the app fully and reopen it to load them.
A new build is only needed when a PR changes `ios/`, `capacitor.config.json` or the `@capacitor/...` packages. Those PRs
say **"Needs a new TestFlight build"** at the top. Then, on the Mac: `git pull`, `npm install`, `npm run ios`, and in
Xcode **Product → Archive → Distribute App → TestFlight** (raise the build number first). Preview links open only in a
browser, never in the app.

## Still to come (docs/PLAN.md, iPhone app)

Push notifications, links that open the app (universal links), then TestFlight and the App Store listing. The App Store needs a test account for the
reviewer (sign-up is invite-only) and in-app account deletion (done: My log gear → Delete account).
