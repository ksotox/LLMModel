// Where your Pokédex is: the one installed on this PC, one running elsewhere, or (none yet) a new
// collection of the game's own. Pure: the environment and the file reader are passed in.

import path from 'node:path';

/** The game's own folder in %LOCALAPPDATA%: its window's memory, its log and, without a Pokédex, its collection. */
export const FOLDER = 'Anthropomorphic';
/** Who the game is to Windows: its taskbar button, its shortcuts and its installer agree on it. */
export const APP_ID = 'io.github.ksotox.anthropomorphic';
/** The port of the game's own server. (Not the Pokédex's 3000, so installing one later doesn't clash.) */
export const OWN_PORT = 3417;

/**
 * { kind: 'remote', url } | { kind: 'installed', appDir, dataDir, port, launcherDir } | { kind: 'own', dataDir, port }.
 * `local`: %LOCALAPPDATA% (or its like). `read(file)`: its text, or null. `defaults`: the launcher's (its appDir and port).
 */
export function findPokedex({ local, read, defaults, join = path.join }) {
  const launcherDir = join(local, 'Pokedex');
  const text = read(join(launcherDir, 'config.json'));
  let config = null;
  try { config = text == null ? null : JSON.parse(text.replace(/^\uFEFF/, '')); } catch { config = {}; /* the launcher uses its defaults too */ }
  if (config?.remoteUrl) return { kind: 'remote', url: String(config.remoteUrl).replace(/\/+$/, '') };
  if (config) {
    const appDir = config.appDir || defaults.appDir;
    // (Only when it really is there: an uninstalled one may leave its settings behind.)
    if (read(join(appDir, 'package.json')) != null) {
      return { kind: 'installed', appDir, dataDir: join(appDir, 'data'), port: Number(config.port) || defaults.port, launcherDir };
    }
  }
  return { kind: 'own', dataDir: join(local, FOLDER, 'data'), port: OWN_PORT };
}

/**
 * Whose server code to run on that collection: the installed Pokédex's own when it has the game's page and
 * its packages (its code and its data belong together), else the copy that came with the game.
 */
export function codeFor(target, { ownCode, exists, join = path.join }) {
  if (target.kind !== 'installed') return ownCode;
  const ready = [['public', 'game.html'], ['node_modules', 'express', 'package.json']].every((p) => exists(join(target.appDir, ...p)));
  return ready ? target.appDir : ownCode;
}
