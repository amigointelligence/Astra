'use strict';
// Update authenticity uses the bundled Ed25519 public key. Authenticode is optional.
const signed = process.env.ASTRA_SIGNED_RELEASE === '1';
const release = signed || process.env.ASTRA_RELEASE === '1';
const publisher = process.env.ASTRA_PUBLISHER_NAME;
if (signed && (!publisher || (!process.env.CSC_LINK && !process.env.CSC_NAME))) {
  throw new Error('Signed releases require ASTRA_PUBLISHER_NAME and a signing certificate (CSC_LINK or CSC_NAME).');
}
module.exports = {
  appId: 'com.amigointelligence.astra',
  productName: 'Astra',
  executableName: 'Astra',
  artifactName: release ? 'Astra-Setup.${ext}' : 'Astra-Preview-Setup.${ext}',
  directories: { output: process.env.ASTRA_DIST_DIR || 'dist', buildResources: 'assets' },
  files: ['src/**/*', 'assets/**/*', 'package.json'],
  asar: true,
  compression: 'normal',
  extraMetadata: { astraSignedRelease: signed, ...(signed ? { astraPublisherName: publisher } : {}) },
  electronLanguages: ['en-US', 'en-GB'],
  win: {
    target: ['nsis'], icon: 'assets/Astra.ico',
    ...(signed ? { publisherName: publisher, verifyUpdateCodeSignature: true } : { signAndEditExecutable: true }),
    legalTrademarks: 'Astra by Amigo Intelligence',
  },
  nsis: {
    include: 'assets/installer.nsh',
    oneClick: true, perMachine: false, allowElevation: false,
    createDesktopShortcut: true, createStartMenuShortcut: true,
    shortcutName: 'Astra', uninstallDisplayName: 'Astra',
    deleteAppDataOnUninstall: false, runAfterFinish: true,
  },
  ...(release ? { publish: [{ provider: 'github', owner: 'amigointelligence', repo: 'Astra', releaseType: 'release' }] } : { publish: null }),
};
