# Threads UID Extractor (Chrome extension)

Sister project to `facebook-uid-extension`, scoped to **threads.net** only.

## 0.2.1+ — Stats tab after auto-scroll

- When **auto-scroll** ends, the service worker opens `pages/stats/stats.html?source=scroll` in a **new tab**.
- The stats page uses the **same layout as Facebook `comment-stats`**: meta strip, KPIs, filter, **chi tiết từng bình luận**, **gom theo người**, CSV / Copy TSV. Data: `threadsThreadCommentsV1` + UID strip from `threadsExtractV1`.
- Manually: popup **Thống kê (tab mới)**.

## 0.2.0+ — Comments on a thread (post)

- On a `…/post/…` page: **network** `extractUserCommentsFromJsonText` (user + text) + **DOM** scan of reply `article` blocks.
- Popup: second section **Bình luận trong bài** — per-user **PK / @, snippet count, combined text**, **keyword filter**, **CSV bình luận**.

## Phase 1 (base)

- **MAIN world:** `content/uid-json-extract.js` (pk + related fields, Relay id decode) → `content/interceptor.js` (fetch hook).
- **Isolated:** `content/content.js` — listens to `postMessage`, DOM scan for `/@user`, merge pk ↔ @username, `chrome.storage.local` (`threadsExtractV1`).
- **Popup:** table, filter, auto-scroll, CSV/JSON export, VI/EN.
- **Background:** minimal service worker.

## Icons (Threads brand, distinct from Facebook)

- Visual: **purple/ink gradient + `@`** (Facebook build uses **blue + `f`**).
- Regenerate PNGs: `npm install` then `npm run icons` (uses `canvas`), or run `node generate-icons.js` with `NODE_PATH` pointing at a folder that has `canvas` installed.
- Vector reference: `icons/logo.svg`.

## Load in Chrome

`chrome://extensions` → **Developer mode** → **Load unpacked** → this folder (must contain `manifest.json`).

## Roadmap (see your plan)

Phase 2: keyword scan on thread replies, stronger scroll tuning.  
Phase 3: dashboard, session history, Mongo, team tags, interaction scoring (like / repost / reply).

## Permissions

- `https://www.threads.net/*`, `https://threads.net/*`, `https://i.instagram.com/*` (API host).
- `storage`, `tabs` (message active tab + open threads tab).

---

**Tiếng Việt:** tiện ích đọc `pk` từ JSON (fetch) và `@username` từ DOM; dữ liệu lưu local, xuất CSV/JSON. Cài tương tự: Load unpacked thư mục này.
