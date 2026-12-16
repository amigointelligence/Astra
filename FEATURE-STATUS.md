# Astra preview feature status

This file records the current implementation scope. “Implemented” means a code path and interface or command exist; it does not mean exhaustive testing or compatibility with every website. The app keeps Astra's existing name, icon, ChatNeo home, greeting, model picker, compact composer and sidebar styling in a newly implemented Electron browser shell.

| Area | Current state | Practical limit |
|---|---|---|
| Engine and original interface | Implemented: bundled Electron/Chromium, local Astra HTML/CSS, main-process `WebContentsView` tabs | Same general Windows foundation as Binkx; original code/UI, not a native Chromium source fork |
| Website browsing | Implemented: HTTP/HTTPS navigation, search, back/forward, reload/stop, titles, favicons, errors | Local-file and privileged-scheme browsing are rejected |
| Tabs and windows | Implemented: create/close/reopen/reorder, pin/mute/duplicate, normal/private windows, vertical tabs | Closed-tab history is local to the running window |
| Split and ChatNeo | Implemented: two website tabs side by side, original-style local ChatNeo home/sidebar, streaming, models, attachments, history | Uses the existing ChatNeo account backend; availability depends on its service |
| Sidebar intelligence | Implemented: attached-tab screenshot, readable text and open-tab titles on Send; detach controls; explicit desktop screen selection | Sign-in/payment pages and private windows are excluded from automatic sharing. No background screenshots. Live generated-page text and visual identification passed |
| Google apps | Implemented: launch Gmail, Drive, Docs, Sheets, Slides, Calendar, Meet, Classroom, Photos, YouTube, Account | Google account sign-in is unverified and subject to Google's browser policies; no Chrome Sync |
| Bookmarks | Implemented: save/remove, list, optional bar, JSON import/export controls | No HTML bookmark import or old-profile migration |
| History and startup | Implemented: profile history and restoration of regular website tabs | Authentication callback pages and private sessions are excluded; restoration is limited to 40 tabs |
| Downloads | Implemented: progress/state records, pause/resume/cancel, open completed file, reveal folder | Files are retained after private windows close |
| Page tools | Implemented: find, zoom, fullscreen, print, save page, native context menu, developer tools | Printing and device-specific behavior need manual checks |
| Profiles | Implemented: add/select local profiles with separate persistent website sessions | No Google identity account, cloud synchronization, profile removal UI, or automatic old-cookie import |
| Appearance | Implemented: system/light/dark, vertical tabs, optional bookmarks bar | Astra's own design; Binkx's rainbow themes, animation system, and eight-language interface are not reproduced |
| Privacy and permissions | Implemented: isolated private sessions, small tracker-domain list, DNT/GPC headers, site-data/cache controls, per-origin permission prompts | Not a comprehensive blocker; private downloads remain on disk; real media/screen sharing is unverified |
| Extensions | Implemented: load and restore trusted unpacked extension folders for normal profiles | Partial Electron API only; no Chrome Web Store installation, toolbar-extension UI, or private-window extensions |
| Device pairing/file sharing | Not implemented | No Binkx Link backend, device pairing, relay, or encrypted transfer protocol |
| Installer | Implemented: Windows x64, per-user one-click NSIS preview, shortcuts and browser registration | Current preview is unsigned; it does not change Windows' chosen default browser |
| GitHub distribution | Build/release configuration exists | A future direct installer link is documented; publishing has not been asserted or performed by these docs |
| In-app updates | Implemented Ed25519-authenticated stable-release controller and UI; enabled in the installed preview, disabled in source development runs | Requires the matching private release key and published stable installer/manifest; no Windows certificate required. Beta 2.0.0-beta.1 can receive stable 2.0.0. An installed upgrade still needs verification |

## Data and migration

Current data root: `%APPDATA%\Amigo Intelligence\Astra`.

- `appconfig.json` stores the profile list and selected profile.
- `profiles\<profile-id>\browser.json` stores browser records and preferences. Electron manages website cookies/storage separately under the same application data root.
- Corrupt JSON is backed up alongside the original before defaults are returned. Writes replace the state file atomically.
- Earlier Astra Chromium-launcher profiles are not copied or imported automatically. Reusing a Google sign-in identity would not import those website cookies. Bookmark JSON import/export handlers are separate from any cookie or password migration.

## Validation scope

Run `npm test` for model and updater unit tests, and `npm run test:browser` for the local Electron smoke test. The smoke test covers startup, local website rendering, Node/bridge isolation, blocked privileged navigation, back navigation, bookmarks, split view, theme/tab layout, private-cookie isolation, disabled development-build updates, and restart persistence. Its latest generated result is `test-results/smoke.json`; screenshots are supporting evidence, not proof of external account compatibility.

Updater unit tests exercise signature forgery rejection, fixed release URLs, version/platform binding, streamed download size/checksums, tampering before installation, cleanup, and installer launch failure with controlled inputs. They do not establish that a real installer has updated an installed older version. Real Google account login, media calls/screen sharing, arbitrary extensions, installed browser registration, and installed version-to-version updates remain separate release checks. See [UPDATE-RELEASE.md](UPDATE-RELEASE.md) for the release authentication and publishing procedure.
