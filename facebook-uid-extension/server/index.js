/**
 * Small HTTP API: receives scanned UID ids + "messaged" UIDs from the browser extension → MongoDB.
 *
 * Env:
 *   MONGODB_URI   — required (e.g. mongodb://127.0.0.1:27017 or Atlas SRV)
 *   MONGODB_DB    — default fb_uid_extension
 *   API_BEARER    — optional; if set, require Authorization: Bearer <token>
 *   PORT          — default 3847
 *
 * CORS: allows any origin so chrome-extension://… can call this API (use API_BEARER in production).
 */
import cors from "cors";
import express from "express";
import { MongoClient } from "mongodb";

const MONGODB_URI = process.env.MONGODB_URI || "";
const MONGODB_DB = process.env.MONGODB_DB || "fb_uid_extension";
const API_BEARER = process.env.API_BEARER || "";
const PORT = Number(process.env.PORT || 3847, 10) || 3847;
const COL_SCANNED = "scanned_uids";
const COL_MESSAGED = "messaged_uids";

if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI. Example: MONGODB_URI=mongodb://127.0.0.1:27017 node index.js");
  process.exit(1);
}

const client = new MongoClient(MONGODB_URI);
await client.connect();
const db = client.db(MONGODB_DB);
const col = db.collection(COL_SCANNED);
const colMessaged = db.collection(COL_MESSAGED);
await col.createIndex({ scannedAt: 1 });
await colMessaged.createIndex({ messagedAt: 1 });

function auth(req, res, next) {
  if (!API_BEARER) return next();
  const h = req.headers.authorization || "";
  const ok = h === `Bearer ${API_BEARER}`;
  if (!ok) return res.status(401).json({ error: "unauthorized" });
  next();
}

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    db: MONGODB_DB,
    collections: { scanned: COL_SCANNED, messaged: COL_MESSAGED },
  });
});

app.post("/fb-uids/scanned", auth, async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length) {
    return res.status(400).json({ error: "expected body.ids as non-empty string array" });
  }
  const defaultScannedAt = typeof req.body.scannedAt === "number" ? req.body.scannedAt : Date.now();
  const idTimestamps = req.body?.idTimestamps;
  const hasPerIdTs = idTimestamps && typeof idTimestamps === "object" && !Array.isArray(idTimestamps);
  const clean = [...new Set(ids.map((x) => String(x).trim()).filter(Boolean))].slice(0, 50000);
  if (!clean.length) {
    return res.status(400).json({ error: "no valid ids" });
  }

  const ops = clean.map((id) => {
    let ts = defaultScannedAt;
    if (hasPerIdTs && idTimestamps[id] != null) {
      const v = Number(idTimestamps[id]);
      if (Number.isFinite(v) && v > 0) ts = v;
    }
    return {
      updateOne: {
        filter: { _id: id },
        update: { $set: { scannedAt: new Date(ts) } },
        upsert: true,
      },
    };
  });

  const CHUNK = 1000;
  let upsertedCount = 0;
  let modifiedCount = 0;
  let matchedCount = 0;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const result = await col.bulkWrite(slice, { ordered: false });
    upsertedCount += result.upsertedCount;
    modifiedCount += result.modifiedCount;
    matchedCount += result.matchedCount;
  }

  res.json({
    ok: true,
    upsertedCount,
    modifiedCount,
    matchedCount,
    received: clean.length,
  });
});

/** UID đã nhắn (comment-stats) — để backup / so sánh giữa máy hoặc công cụ ngoài. */
app.post("/fb-uids/messaged", auth, async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length) {
    return res.status(400).json({ error: "expected body.ids as non-empty string array" });
  }
  const messagedAt = typeof req.body.messagedAt === "number" ? req.body.messagedAt : Date.now();
  const clean = [...new Set(ids.map((x) => String(x).trim()).filter(Boolean))].slice(0, 50000);
  if (!clean.length) {
    return res.status(400).json({ error: "no valid ids" });
  }

  const ops = clean.map((id) => ({
    updateOne: {
      filter: { _id: id },
      update: { $set: { messagedAt: new Date(messagedAt) } },
      upsert: true,
    },
  }));

  const CHUNK = 1000;
  let upsertedCount = 0;
  let modifiedCount = 0;
  let matchedCount = 0;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const result = await colMessaged.bulkWrite(slice, { ordered: false });
    upsertedCount += result.upsertedCount;
    modifiedCount += result.modifiedCount;
    matchedCount += result.matchedCount;
  }

  res.json({
    ok: true,
    upsertedCount,
    modifiedCount,
    matchedCount,
    received: clean.length,
  });
});

/** Tra cứu UID nào đã có trong DB (so khớp với danh sách bình luận đang xem). */
app.post("/fb-uids/messaged/lookup", auth, async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids)) {
    return res.status(400).json({ error: "expected body.ids as array" });
  }
  const clean = [...new Set(ids.map((x) => String(x).trim()).filter(Boolean))].slice(0, 10000);
  if (!clean.length) {
    return res.json({ ok: true, found: {} });
  }

  const docs = await colMessaged.find({ _id: { $in: clean } }).toArray();
  const found = {};
  for (const d of docs) {
    const t = d.messagedAt;
    found[d._id] = {
      messagedAt: t instanceof Date ? t.getTime() : typeof t === "number" ? t : Date.now(),
    };
  }
  res.json({ ok: true, found });
});

app.listen(PORT, () => {
  console.log(`fb-uid-mongo-ingest listening on http://127.0.0.1:${PORT}`);
  console.log(`POST /fb-uids/scanned          → ${MONGODB_DB}.${COL_SCANNED}`);
  console.log(`POST /fb-uids/messaged        → ${MONGODB_DB}.${COL_MESSAGED}`);
  console.log(`POST /fb-uids/messaged/lookup → ${MONGODB_DB}.${COL_MESSAGED}`);
});
