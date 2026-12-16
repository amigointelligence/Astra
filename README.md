# Astra for Windows

Astra is an original Windows browser by Amigo Intelligence. This preview preserves Astra's icon, original ChatNeo home, greeting, model picker and compact composer, with an original-style intelligent sidebar and Google-app launcher.

The browser bundles **Electron and Chromium**. Its interface is local HTML/CSS, and websites run in separate `WebContentsView` instances managed by the main process. This is the same general foundation used by Binkx on Windows, with an original Astra interface and implementation. It is not a Chromium source fork, and no separate Chrome installation is required.

## Install the preview

Open [Astra-Preview-Setup.exe](dist/Astra-Preview-Setup.exe). The per-user installer installs Astra, creates shortcuts, and launches it. End users do not need Node.js or to extract an application ZIP.

**This preview is not Windows Authenticode signed, so Windows may display a publisher or reputation warning.** Its installed app can check for authenticated updates using Astra's embedded Ed25519 public key. A future stable `2.0.0` release can update this `2.0.0-beta.1` preview once the installer and matching signed release manifest are published. Development runs from source have updates disabled. The installer registers Astra as an available browser; choosing a default remains a Windows Settings action.

For a future published stable release, the intended direct download is [Astra-Setup.exe — available only after publishing](https://github.com/amigointelligence/Astra/releases/latest/download/Astra-Setup.exe). That link describes the planned stable release location; it is not a claim that this installer is currently published. The beta preview can be uploaded as a separate GitHub prerelease for direct download.

## What's included

- Website tabs with back/forward, reload/stop, titles, favicons, loading/error states, tab reordering, pinning, muting, and reopening closed tabs.
- Horizontal or vertical tabs and a two-page split view.
- The original ChatNeo home and local sidebar, streamed answers, Io/Exo models, attachments, conversation history and cancellation.
- The sidebar can use the attached tab's visible image, readable text and open-tab titles when you send. You can detach it or explicitly choose a desktop screen instead. Sign-in/payment pages and private windows are excluded from automatic tab sharing.
- Google, DuckDuckGo, or Bing search; Google-app shortcuts for Gmail, Drive, Docs, Sheets, Slides, Calendar, Meet, Classroom, Photos, YouTube, and Google Account.
- Bookmarks and an optional bookmarks bar, browsing history, downloads, find in page, zoom, printing, saving pages, and native context menus.
- Local profiles, session restoration, private windows, system/light/dark appearance, basic tracker blocking, permission prompts, and cache/site-data controls.

See [FEATURE-STATUS.md](FEATURE-STATUS.md) for implementation details and remaining gaps.

## Google apps, profiles, and extensions

Google apps open as normal websites using the current profile's cookies. **Actual Google account sign-in has not been verified.** Google controls whether embedded Chromium browsers may sign in; opening Google apps does not establish account compatibility. This preview provides neither Chrome Sync nor automatic Google sign-in. [Google's supported-browser guidance](https://support.google.com/accounts/answer/7675428).

Profiles are local and separate their website storage, bookmarks, history, and settings. Data is stored under `%APPDATA%\Amigo Intelligence\Astra`, with browser records in `profiles\<profile-id>\browser.json`. This is a new data location. The preview does not automatically import cookies, passwords, or sessions from older Astra/Chromium installations. Keep the old profile until an explicit migration has been tested.

Settings can load a trusted **unpacked** Chromium extension folder. Electron supports only part of the extension API; Chrome Web Store installation and broad extension compatibility are not provided. Binkx Link-style device pairing and file sharing are not implemented.

Private windows use a separate in-memory website session and do not save their browsing history or restored tabs. Files downloaded to disk remain there after the window closes. The tracker blocker uses a small built-in domain list; it is not a full ad-blocking service. Websites decide whether to honor Do Not Track requests.

## Run from source

From this folder on Windows, with Node.js and npm installed:

```powershell
npm ci
npm start
```

If the package installation blocked Electron's download script, run this once before starting:

```powershell
node node_modules/electron/install.js
npm start
```

## Validate and package

```powershell
npm test
npm run test:browser
npm run dist
```

`npm test` runs navigation, persistence, ChatNeo, context and updater unit tests. `npm run test:browser` starts hidden Electron windows with a temporary profile and local test pages; its result is written to `test-results`. `node scripts/neo-smoke.cjs` tests a live guest answer; `node scripts/vision-smoke.cjs` tests a generated page and screenshot. `npm run dist` builds the Windows x64 preview installer in `dist`. `npm run pack` builds an unpacked application for local inspection.

These commands describe the validation workflow, not a claim that every feature or external service has been tested. Google account login, real camera/microphone/screen sharing, extension compatibility, and an installed version-to-version upgrade require separate verification.

## Release updates

The active updater verifies an Ed25519-signed release manifest, the exact stable GitHub release/version, and the installer's size and SHA-512 checksum before offering installation. It notifies while the installed app is open, downloads after the user asks, and restarts to install after confirmation. No paid Windows certificate is required for this release authentication, and no background service runs while Astra is closed. The private release key is stored separately from this source and must be backed up securely. A complete stable release must be published before an update can be offered; an installed version-to-version upgrade still needs verification. See [UPDATE-RELEASE.md](UPDATE-RELEASE.md).
