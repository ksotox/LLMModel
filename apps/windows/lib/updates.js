// New versions of the installed game: looked for on GitHub when it starts and every few hours, downloaded
// quietly, and installed when the game closes. Never while you play. `updater` is electron-updater's.

export function watchUpdates(updater, { log, onReady = () => {}, everyMs = 4 * 3600 * 1000 }) {
  updater.logger = null; // (only what matters goes in the game's log)
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  let ready = null;
  updater.on('update-available', ({ version }) => log(`version ${version} is out: downloading it`));
  updater.on('update-downloaded', ({ version }) => {
    ready = version;
    log(`version ${version} is ready: it installs when the game closes`);
    onReady(version);
  });
  // (No connection, or no release yet: it tries again later. The game plays on either way.)
  updater.on('error', (err) => log(`couldn't look for a new version: ${String(err?.message ?? err).split('\n')[0]}`));
  const check = () => { if (!ready) Promise.resolve(updater.checkForUpdates()).catch(() => {}); };
  check();
  const timer = setInterval(check, everyMs);
  timer.unref?.();
  return { get ready() { return ready; }, stop: () => clearInterval(timer) };
}
