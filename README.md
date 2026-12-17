# Loan Book

Private loan tracker. Data is stored only on the phone.

- `www/` is the app (plain HTML/JS). Edit here to add features.
- Pushing to `main` redeploys it to GitHub Pages; the Android app loads from there, so the phone gets the update next time it is opened with internet.
- The Android install file is built by the workflow (Actions tab, artifact `loan-book-apk`).
- `debug.keystore` is the fixed signing key so new install files can replace old ones. Keep this repo's code public (Pages needs it on the free plan); it contains no loan data.

Tests: `node tests/core.test.js`
