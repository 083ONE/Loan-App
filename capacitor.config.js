// APP_URL is where the app's web files are hosted (set by the GitHub workflow).
// The Android app loads from there, so updating the website updates the app.
// Loan data is stored on the phone, never on that website.
const url = process.env.APP_URL;
module.exports = {
  appId: "com.familyapps.loanbook",
  appName: "Loan Book",
  webDir: "www",
  ...(url ? { server: { url, cleartext: false } } : {}),
};
