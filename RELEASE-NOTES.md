Astra 2.0 for Windows — Preview

[**Download for Windows (x64)**](https://github.com/amigointelligence/Astra/releases/download/v2.0.0-beta.1/Astra-Setup.exe)

Run **Astra-Setup.exe**. Setup installs Astra for your Windows account, creates shortcuts, and opens it. No ZIP extraction, Node.js, or separate Chrome/Chromium installation is needed.

This version rebuilds Astra on Electron with bundled Chromium. Websites render inside Astra's own tabs and window. It preserves the original Astra icon, ChatNeo home, greeting, model picker, compact composer, and sidebar design.

- Original-style ChatNeo sidebar with streamed answers, conversation history, attachments, and Io/Exo models.
- Attach a browser tab to share its visible image, readable text, and open-tab titles when sending a question. Detach it at any time. An explicit screen picker can attach a desktop screen instead. No background screenshots are taken.
- Horizontal/vertical tabs, split view, bookmarks, history, downloads, private windows, separate profiles, and Google-app shortcuts.
- Automatic checks for future stable updates, with a **Download and restart** button. Update packages are checked against Astra's embedded release-signing key and signed checksum before installation; updates include the Chromium runtime.

This is a preview. Windows may show an unknown-publisher warning because this initial installer is not Authenticode-signed. Earlier Astra profiles and website sign-ins are not automatically imported. Google sign-in pages and Google apps were checked for loading; completed Google account login is not yet verified, and Chrome Sync is not included. Binkx Link device pairing is not included.

Validation: 54 unit checks and 15 browser integration checks passed. Live ChatNeo tests verified a guest reply and identification of both page text and a color drawn in the attached screenshot. Desktop sharing and real account sign-in still need interactive user testing.

The attached **Astra-Windows-Source.zip** contains the implemented application source and build instructions. **SHA256SUMS.txt** contains download checksums. Report issues at [Astra issues](https://github.com/amigointelligence/Astra/issues).
