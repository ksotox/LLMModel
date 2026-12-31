import https from 'node:https';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { CardCatalog } from './catalog.js';
import { TcgCsvClient } from './prices.js';
import { PtcgDataClient } from './ptcgData.js';
import { createScheduler } from './scheduler.js';
import { TcgClient } from './tcg.js';

const port = Number(process.env.PORT ?? 3000);
const dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
const catalog = new CardCatalog({
  tcgdex: new TcgClient({ baseUrl: process.env.TCGDEX_URL }),
  tcgdexJa: new TcgClient({ baseUrl: process.env.TCGDEX_JA_URL, lang: 'ja' }),
  ptcg: new PtcgDataClient({ baseUrl: process.env.PTCG_DATA_URL }),
  tcgcsv: new TcgCsvClient({ baseUrl: process.env.TCGCSV_URL }),
});

// `--open` (used by the "Start Pokedex" launcher) opens the app in the default browser.
const openBrowser = process.argv.includes('--open');
const url = `http://localhost:${port}`;

function launchBrowser() {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]]
      : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, windowsVerbatimArguments: true }).on('error', () => {}).unref();
}

// Run by the desktop launcher (desktop/launcher.mjs): it talks to us over IPC.
const desktop = process.send && process.env.POKEDEX_DESKTOP
  ? {
    update: null,
    version: () => {
      try {
        return JSON.parse(fs.readFileSync('.pokedex-version', 'utf8'));
      } catch {
        return null;
      }
    },
    restart: () => process.send({ type: 'restart' }),
  }
  : null;

const app = createApp({
  dataDir, catalog, desktop,
  // A public website (scripts/cloud-setup.sh with a Cloudflare tunnel): open sign-up, the owner's setup
  // code, and fair-use limits for everyone else's accounts.
  allowSignup: process.env.ALLOW_SIGNUP === '1',
  setupCode: process.env.SETUP_CODE || null,
  userStorageMb: Number(process.env.USER_STORAGE_MB ?? 500),
  userPriceLookups: Number(process.env.USER_PRICE_LOOKUPS ?? 25),
});
// Behind a proxy on the same machine (the cloud setup's `tailscale serve`): trust its X-Forwarded-*
// headers, so HTTPS requests are seen as HTTPS (Secure session cookie) and the right host is checked.
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
// HOST=127.0.0.1 keeps the server private to this machine (the proxy is the only way in).
const host = process.env.HOST || undefined;
// Optional trusted certificate enables phone cameras without a separate hosting service.
const tlsKey = process.env.POKEDEX_TLS_KEY;
const tlsCert = process.env.POKEDEX_TLS_CERT;
if (Boolean(tlsKey) !== Boolean(tlsCert)) throw new Error('Set both POKEDEX_TLS_KEY and POKEDEX_TLS_CERT.');
const httpsServer = tlsKey ? https.createServer({ key: fs.readFileSync(tlsKey), cert: fs.readFileSync(tlsCert), minVersion: 'TLSv1.2' }, app).listen(Number(process.env.HTTPS_PORT ?? 3443), host) : null;
httpsServer?.on('listening', () => console.log(`Phone scanner HTTPS enabled on port ${httpsServer.address().port}; use the hostname on your trusted certificate.`));
httpsServer?.on('error', (err) => { console.error(`HTTPS: ${err.message}`); process.exit(1); });
const server = app.listen(port, host);
server.on('listening', () => {
  console.log(`Pokédex collection running at ${url}`);
  console.log(`Collection data is stored in ${dataDir}`);
  const { tracker } = app.locals;
  console.log(tracker.configured
    ? `PokemonPriceTracker: on (${tracker.dailyCredits} credits a day)`
    : 'PokemonPriceTracker: off (set POKEMONPRICETRACKER_API_KEY to add graded eBay sales)');
  if (openBrowser) {
    console.log('Keep this window open while you use the app. Close it (or press Ctrl+C) to stop.');
    launchBrowser();
  }
});
server.on('error', (err) => {
  // Clicking the icon again while the app is already running just opens it again.
  if (err.code === 'EADDRINUSE' && openBrowser) {
    console.log(`The Pokédex is already running: opening ${url}`);
    launchBrowser();
    process.exit(0);
  }
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is the app already running?` : err.message);
  process.exit(1);
});

// Keep every card's price history growing while the app is running.
const scheduler = createScheduler({ store: app.locals.store, refreshCardMarket: app.locals.refreshCardMarket, tracker: app.locals.tracker });
scheduler.start();

if (desktop) {
  const shutdown = () => {
    scheduler.stop();
    httpsServer?.close();
    httpsServer?.closeAllConnections?.();
    server.close();
    server.closeAllConnections?.();
    app.locals.store.close();
    process.exit(0);
  };
  // The app that started us crashed: carry on only while another one on this PC is open (runtimeLease.js).
  process.on('disconnect', () => {
    for (const out of [process.stdout, process.stderr]) out.on('error', () => {}); // (nobody reads them now)
    const alone = () => { if (!app.locals.leases.apps().length) shutdown(); };
    alone();
    setInterval(alone, 2000);
  });
  process.on('message', (msg) => {
    if (msg?.type === 'update-available') desktop.update = { sha: msg.sha, message: msg.message, date: msg.date };
    if (msg?.type === 'shutdown') shutdown();
  });
}
