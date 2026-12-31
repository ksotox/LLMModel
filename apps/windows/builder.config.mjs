// The installer (electron-builder, NSIS): `npm run dist` writes out/Anthropomorphic-Setup-<version>.exe.
// Files keep plain letters (no ó): folder names, links and command lines then work everywhere.

import { GAME_NAME } from '../../public/js/game/name.js';
import { APP_ID } from './lib/find.js';

export default {
  appId: APP_ID,
  productName: GAME_NAME,
  copyright: 'A free fan-made game. Not made or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company.',
  directories: { app: 'out/app', output: 'out', buildResources: 'build' },
  // The server runs from ordinary files (as plain Node), so nothing is packed into an archive. The packages
  // are copied as they were staged: electron-builder would look for them in a package.json that has none.
  asar: false,
  npmRebuild: false,
  files: ['**/*', '!**/node_modules/**'],
  extraResources: [
    { from: 'out/app/node_modules', to: 'app/node_modules' },
    { from: 'out/app/apps/windows/node_modules', to: 'app/apps/windows/node_modules' },
  ],
  electronLanguages: ['en-US'],
  executableName: 'Anthropomorphic',
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'build/icon.ico' },
  linux: { target: 'dir', icon: 'build/icon.png' }, // (only to try the package out where there's no Windows)
  nsis: {
    artifactName: 'Anthropomorphic-Setup-${version}.${ext}',
    oneClick: false, // you choose the folder
    perMachine: false, // just for you, without an administrator
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: GAME_NAME,
    uninstallDisplayName: GAME_NAME,
    deleteAppDataOnUninstall: false, // your cards and settings stay (they live in %LOCALAPPDATA%\Anthropomorphic)
  },
  // Where the installed game looks for new versions (lib/updates.js); publishing is release-game.yml's job.
  publish: { provider: 'github', owner: 'ksotox', repo: 'LLMModel' },
};
