# 0002: One server per collection; every app connects to it

**Status:** accepted, 2026-12-30.

**Context.** The game shares the owner's Pokédex: cards, maps, arenas and downloaded models. That lives in one `data/`
folder (SQLite and files), which the Pokédex's updater moves during an update.

**Decision.** Only one server runs on a data folder. An app that finds one answering connects to it; otherwise it starts
one. Whoever started it keeps it running until the other app has closed too.

**Why.** Two servers on one folder would run the hourly price jobs twice, spend the price budget twice, and could hold
files open while the updater moves them.

**Costs.** The apps must agree on who may stop the server (a small lease: `server/runtimeLease.js`). The game can meet a server of
another version, so the server's API may only grow.
