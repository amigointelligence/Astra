# Astra for Windows

Astra is Amigo Intelligence’s Chromium-based browser with ChatNeo built in. **Astra Preview Beta 1.0** is the first main public beta for this Windows experience. The internal Windows build number is **2.0.5**.

- [Download Astra-Setup.exe for Windows x64](https://github.com/amigointelligence/Astra/releases/download/v2.0.5/Astra-Setup.exe)
- [Start here: the first five minutes](docs/GETTING-STARTED.md)
- [See all features and preview limits](FEATURE-STATUS.md)
- [Release notes and SHA-256 checksums](https://github.com/amigointelligence/Astra/releases/tag/v2.0.5)

### Install

Close any open Astra windows, then download and run **Astra-Setup.exe** from this repository's GitHub Releases page. Setup installs for the current Windows user, creates desktop and Start menu shortcuts, and launches the browser. No ZIP extraction, administrator install, Node.js, or separate Chrome installation is required. Windows may show a publisher or reputation warning because this installer is not Authenticode-signed. Confirm that you downloaded it from this repository before running it.

This is a **manual-install Windows x64 beta**. It is not offered through the stable automatic-update channel. The current macOS release is separate and does not receive these Windows changes.

### Run from source

On Windows with Node.js and npm:

```powershell
npm ci
npm start
```

Run `npm test` for the unit suite and `npm run test:browser` for disposable-profile Electron checks. Run `npm run dist` to produce the per-user preview installer, or `npm run pack` to build an unpacked app. Stable authenticated auto-updates require the existing signing key and a matching manifest; see [UPDATE-RELEASE.md](UPDATE-RELEASE.md).
