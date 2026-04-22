# MongoDB ingest API (for the extension)

The Chrome extension cannot open a MongoDB wire protocol connection. This folder is a tiny **HTTP** service that writes UIDs into MongoDB when the extension calls the routes below.

**Đã có sẵn** trong repo: `index.js` (Express) — collections `scanned_uids` (quét) và `messaged_uids` (đã nhắn / comment-stats) trong DB `fb_uid_extension` (mặc định).

## MongoDB chưa cài? (Docker)

Từ thư mục `server/`:

```bash
docker compose up -d
```

Rồi bật API (bước dưới) với `MONGODB_URI=mongodb://127.0.0.1:27017`.

## Setup

1. **MongoDB** chạy (local, Docker, hoặc [Atlas](https://www.mongodb.com/cloud/atlas)).
2. Install dependencies: `npm install`
3. Set environment variables (see `.env.example`).
4. Start: `npm start` (default port **3847**)

Example (PowerShell):

```powershell
$env:MONGODB_URI="mongodb://127.0.0.1:27017"
$env:API_BEARER="your-secret-token"
npm start
```

## Extension

In the extension popup, open **MongoDB · API đồng bộ**, set **API base URL** to e.g. `http://127.0.0.1:3847`, enter the same token if you set `API_BEARER`, enable **Đồng bộ**, then **Lưu cấu hình**. Use **Kiểm tra API** first; Chrome will ask for host access.

Trang **Thống kê bình luận** (comment-stats) dùng cùng base URL + Bearer: **Đẩy đã nhắn lên DB** và **So khớp từ DB (gộp)** — không cần bật “đồng bộ sau mỗi lần quét” để dùng hai nút này; chỉ cần đã lưu URL + token trong popup.

## API routes

| Method | Path | Body | Purpose |
|--------|------|------|---------|
| `POST` | `/fb-uids/scanned` | `{ ids: string[], scannedAt?: number, idTimestamps?: { [id]: number } }` | Upsert “đã quét”; nếu có `idTimestamps[id]` thì dùng làm `scannedAt` cho từng UID (đẩy cả kho từ extension) |
| `POST` | `/fb-uids/messaged` | `{ ids: string[], messagedAt?: number }` | Upsert “đã nhắn” (backup / nguồn so sánh) |
| `POST` | `/fb-uids/messaged/lookup` | `{ ids: string[] }` | Trả về `{ found: { [uid]: { messagedAt: number } } }` cho các UID có trong DB |

## Data shape

Database: `MONGODB_DB` (default `fb_uid_extension`).

**`scanned_uids`**

- `_id`: string (UID or username from the extension)
- `scannedAt`: `Date`

**`messaged_uids`**

- `_id`: string (Facebook UID như trên comment-stats)
- `messagedAt`: `Date`

So sánh ngoài extension: truy vấn Mongo (`find`, Compass, v.v.) hoặc gọi `POST /fb-uids/messaged/lookup` với danh sách UID cần kiểm tra.
