# Astra Preview Beta 1.0 feature reference

This describes the Windows x64 2.0.5 build. For a quick walkthrough, see [Getting Started](docs/GETTING-STARTED.md).

| Area | What's available |
| --- | --- |
| Browser | Bundled Chromium/Electron, HTTP/HTTPS navigation, back/forward, reload/stop, page titles and icons, address history suggestions and inline completion, Google/DuckDuckGo/Bing search, find in page, zoom, fullscreen, print, save page, and context menus. |
| Tabs and windows | Animated pill tabs with reordering, pin, mute, close/reopen and normal windows; optional vertical tabs; session restoration for regular browsing. |
| History, bookmarks and downloads | Searchable local history and clear-history control, bookmark groups, JSON bookmark import/export, site icons on the optional bookmarks bar, and download progress with pause/resume/cancel and open/reveal where supported. |
| Appearance and home | Astra branding, light/dark/system themes, profile tab-bar colours, personalised greeting, a flowing four-colour new-tab mesh and reduced-motion support, and a nine-dot workspace launcher. |
| ChatNeo | New-tab composer, chat or search, attachments, streaming answers, cancellation, chat history drawer, supported account/history sync, NEO-4.2 Io and Exo (eligible ChatNeo Plus accounts), plus the Ask ChatNeo sidebar. |
| Tab and screen context | Tab attachment pill with site icon; readable text and screenshot on Send; explicit screen selection; address-bar connection and certificate status where verifiable; per-tab website visibility. Eligible regular sites default to Allowed; Ghost and protected pages remain blocked. No background page capture. |
| Productivity | Type @ to choose NeoWrite, NeoSlides, NeoSheets, Calendar, Reminders or Contacts; create supported drafts and open results in a new tab. Contacts supports saved-person selection, review-first Gmail drafts, and approved sharing for supported files. |
| Accounts | Named Astra profiles linked to ChatNeo accounts, supported profile-photo and model preference sync, saved profile switching and separate windows and website storage. |
| Passwords | Local encrypted vault, supported HTTPS save prompts, matching-site autofill by request and controls to reveal, edit or remove saved entries. Passwords do not sync. |
| Privacy and extensions | Isolated Ghost tabs, basic tracker blocking, Do Not Track preference, per-site permission prompts, cache/site-data controls, and trusted unpacked Chromium extensions under Settings. |
| Installer | One-click Windows x64 per-user setup with Start menu/desktop shortcuts and browser registration. Does not change your default browser for you. |

## Preview limits

- This beta is a manual install from GitHub. It does not replace the stable auto-update feed and its installer is not Authenticode-signed.
- No Chrome Sync, Chrome Web Store installation, or guaranteed Google sign-in. Electron's extension API is partial. The current macOS release is separate.
- ChatNeo features depend on account eligibility, service availability and connector permissions. Live Gmail was not part of release verification; email and sharing tests use sample accounts. Not every request or file type is supported.
- Ghost tabs do not provide anonymity. Websites and network providers can observe ordinary connections; files you download may remain on disk.
- Do not share sensitive data through a full-screen attachment. Review every email, file share, or calendar draft before confirming.
- This beta does not silently migrate separate legacy preview profiles. Back up important data before switching builds.
