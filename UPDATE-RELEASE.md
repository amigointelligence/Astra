# Windows downloads and updates

Users download one Windows installer, run it, and open Astra. They do not need Node, Chromium, developer tools, or a source ZIP. The installer registers Astra as an available HTTP/HTTPS browser without changing the user's Windows defaults. Local HTML file associations are not registered in this version.

The installed preview can receive authenticated updates. It checks GitHub after five seconds, every four hours while open, and when the user selects **Check for updates**. A newer release offers **Download and install**, shows progress, then offers **Restart and install**. Downloads and installation require the user's action. There is no background update service when Astra is closed.

An app launched directly from the source folder is a development build and does not check for updates. An installed `2.0.0-beta.1` can upgrade to stable `2.0.0`; later stable versions only accept a newer stable version. An update appears only after its complete authenticated stable release is published on GitHub. Publishing the beta preview alone does not publish a stable update.

## What makes an update authentic

Astra includes the **public** Ed25519 release key in `assets/update-public-key.pem`. Its updater verifies a signed release manifest before offering an installer. The manifest binds the version, Windows x64 platform, exact installer filename, file size, and SHA-512 checksum. Astra verifies the downloaded file and verifies it again immediately before launching it. A wrong key, changed file, wrong version, unexpected download URL, or failed verification blocks installation.

This release signature is independent of a Windows Authenticode certificate. It permits authenticated in-app updates without buying a Windows signing certificate. The current unsigned Windows installer may still display a Windows publisher or reputation warning on its first download. Optional Authenticode signing can be added later with a real certificate; it does not replace the Ed25519 release signature.

**Back up the private release key securely.** The working copy stores it outside this source tree. Never put it in Git, the installer, a public release, or a source ZIP. Existing installations trust the matching public key. Losing the private key prevents normal authenticated updates to those installations; replacing the public key in a new build does not update the key already installed on users' computers.

## Preparing a stable release locally

1. Set a stable `x.y.z` version in `package.json` and update `package-lock.json`. Run the tests and build the Windows installer with `ASTRA_RELEASE=1`. This creates `dist/Astra-Setup.exe`. `ASTRA_RELEASE` selects the stable filename and does not require Authenticode.
2. Sign that exact final installer using the separately stored private release key:

   ```powershell
   node scripts/sign-update.cjs --key <private-key-path> --installer dist/Astra-Setup.exe --version <x.y.z> --out dist/astra-update.json
   ```

   The tool refuses to overwrite an existing manifest. Rebuilding an installer changes its checksum, so the final installer must be signed again before publication. The private key must match `assets/update-public-key.pem`.
3. Create a draft release in `amigointelligence/Astra` with tag **`v<x.y.z>`**. Upload **`Astra-Setup.exe`** and **`astra-update.json`**, plus `SHA256SUMS.txt` when available. Keep the names unchanged. Publish only when all files are present, and mark this a stable release rather than a prerelease. The workflow prepares these files but does not publish them automatically.
4. Point the public **Download for Windows** button directly to the installer. For the latest stable version, use `https://github.com/amigointelligence/Astra/releases/latest/download/Astra-Setup.exe`.

The updater reads the public GitHub latest release, requires its tag to match the signed version, and selects only the fixed manifest and installer URLs for that tag. It does not execute the first arbitrary `.exe` asset in a release. Serve Windows assets on every applicable latest stable release if sharing the repository with macOS; a macOS-only latest release would leave Windows without the expected update files.

Each update replaces Astra and the bundled Electron/Chromium engine. Keep Chromium security updates in the release schedule. Browser profiles are stored separately and are preserved by installer upgrades. Do not copy Chromium or Electron profile folders between incompatible versions or engines without a tested migration.

## Reproducible GitHub builds

`.github/workflows/windows.yml` builds preview installers for main-branch pushes, pull requests, and manual preview runs. It runs `npm ci`, installs Electron explicitly if npm's lifecycle policy skipped it, runs unit and browser smoke tests, builds NSIS, and uploads the installer with its checksum as an Actions artifact. It has read-only repository permission and never publishes a release automatically.

To prepare a stable release in GitHub Actions, the maintainer configures the **windows-release** environment with the secret **`ASTRA_UPDATE_PRIVATE_KEY`**, containing the existing private PEM key. Run **Windows builds** manually on main and select **stable-release**. The job requires a stable package version, checks that the private key matches the public key already included in Astra, signs the final installer metadata, verifies that signature, and uploads the release files for review. It writes the private key only to a temporary runner file and removes that file in final cleanup. No signing key is required for pull-request or preview builds.

Optional Windows Authenticode signing uses **`WINDOWS_CSC_LINK`** and **`WINDOWS_CSC_KEY_PASSWORD`** environment secrets, plus the actual certificate publisher in the **`WINDOWS_PUBLISHER_NAME`** environment variable. When configured, the job verifies the built application and installer against that real publisher. These certificate settings are not needed for Ed25519-authenticated updates.

Setting up secrets, changing GitHub permissions, or starting a cloud build is not performed by adding this workflow. Those remain separate maintainer actions.

## Existing Astra and Google accounts

The old standalone Chromium launcher is a different application architecture. Its updater cannot be assumed to deliver this version. Existing users may need to run the new installer once. The new app uses a separate profile; old tabs, cookies, and account sessions are not silently migrated.

Google apps are websites opened in Astra's Chromium tabs. The update mechanism does not establish Google sign-in compatibility. Account login, two-step verification, Workspace account switching, and Meet camera/microphone access need direct verification before claiming they all work. Chrome Sync is a separate restricted Google service.

## Developer entry points

`src/main/release-updater.cjs` is the active update controller. It exposes `getState()`, async `check()`, async `download()`, async `install()`, and async `dispose()`. `install()` launches the verified NSIS installer with `/S --force-run` and quits Astra only after the installer process starts successfully. It does not modify profile data.

States are `disabled`, `idle`, `checking`, `available`, `downloading`, `ready`, `installing`, `current`, and `error`. Checks and downloads are deduplicated; notification callbacks fire once per offered version per running session. The older certificate-based `updater.cjs` is retained as unused future integration code and is not the current update path. `latest.yml` and `.blockmap` are not required by the active Ed25519 updater.
