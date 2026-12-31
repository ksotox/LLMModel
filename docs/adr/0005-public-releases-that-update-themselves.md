# 0005: The game is published as GitHub releases and updates itself

**Status:** accepted, 2026-12-31 (the owner's choice).

**Context.** Friends need a way to get the game and its fixes. Either the owner sends them the installer, or it is online.

**Decision.** Raising the game's version on `main` builds, tests and publishes an unsigned installer as a GitHub release.
Installed games look there, download a new version quietly and install it when they close (electron-updater).

**Why.** One link to share, nothing to send again, and every published build has been installed, played and uninstalled on a
real Windows first.

**Costs.** Anyone can download it, so it says it is a free fan-made game, and it could be asked to be taken down. Without a
certificate, Windows warns about an unknown publisher, and an update is trusted because it comes from this repository over
HTTPS with a matching checksum, not because it is signed.
