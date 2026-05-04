# AGENTS.md

## Cursor Cloud specific instructions

### Codebase overview

Two Chrome extensions (Manifest V3) + one optional Express/MongoDB backend:

| Component | Path | Purpose |
|-----------|------|---------|
| **Export Facebook UID** | `facebook-uid-extension/` | Extract UIDs from Facebook pages |
| **Threads UID Extractor** | `threads-uid-extension/` | Extract user PKs from threads.net |
| **MongoDB Ingest API** | `facebook-uid-extension/server/` | HTTP bridge for UID persistence (Express, port 3847) |

### Running the services

- **MongoDB**: `cd facebook-uid-extension/server && docker compose up -d` (requires Docker daemon running: `dockerd &`)
- **API server**: `cd facebook-uid-extension/server && MONGODB_URI=mongodb://127.0.0.1:27017 npm start` (port 3847)
- **Chrome extensions**: Load unpacked via `chrome://extensions/` → Developer mode → Load unpacked → select extension folder

### Docker daemon in Cloud VM

Docker runs as Docker-in-Docker with `fuse-overlayfs` storage driver. If `dockerd` is not running, start it with `dockerd &>/tmp/dockerd.log &` and wait ~3 seconds. The daemon config is at `/etc/docker/daemon.json`.

### Available npm scripts

- `facebook-uid-extension/`: `npm test` (smoke tests), `npm run icons` (generate PNGs), `npm run build:popup` (Vite popup build — skips if already modular)
- `threads-uid-extension/`: `npm run icons` (generate PNGs)
- `facebook-uid-extension/server/`: `npm start` (requires `MONGODB_URI` env var)

### Testing notes

- Smoke tests (`npm test` in `facebook-uid-extension/`) run three checks: icon PNGs exist, CSS selectors match fixtures, and UID JSON extraction works. No browser needed.
- `npm run build:popup` exits with code 1 and message "already modular" when `popup/popup.js` is already up to date — this is expected, not a failure.
- Full end-to-end testing of the extensions requires Chrome with the extensions loaded and access to facebook.com / threads.net (login required).
- The API server health check: `curl http://127.0.0.1:3847/health`

### Package manager

All three `package.json` files use **npm**. `facebook-uid-extension/` and `facebook-uid-extension/server/` have `package-lock.json` files; `threads-uid-extension/` does not.
