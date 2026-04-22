/**
 * @module Optional Mongo / Node API sync (POST scanned UIDs + form save).
 */
import { MONGO_SYNC_KEY, SCANNED_UIDS_KEY } from "./constants.js";
import { D } from "./dom.js";
import { t } from "./i18n-t.js";
import { showStatus } from "./ui-status.js";

export function normalizeMongoApiBase(raw) {
  let s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return `${u.origin}`;
  } catch {
    return "";
  }
}

export async function getMongoSyncConfig() {
  const d = await chrome.storage.local.get(MONGO_SYNC_KEY);
  const c = d[MONGO_SYNC_KEY];
  if (!c || typeof c !== "object") return { enabled: false, baseUrl: "", apiKey: "" };
  return {
    enabled: !!c.enabled,
    baseUrl: normalizeMongoApiBase(c.baseUrl || ""),
    apiKey: String(c.apiKey || ""),
  };
}

/** Xin quyền gọi fetch tới origin của API (MV3 optional_host_permissions). */
export function ensureMongoHostPermission(baseUrl) {
  return new Promise((resolve) => {
    const origin = normalizeMongoApiBase(baseUrl);
    if (!origin) return resolve(false);
    const pattern = `${origin}/*`;
    try {
      chrome.permissions.contains({ origins: [pattern] }, (has) => {
        if (chrome.runtime.lastError) return resolve(false);
        if (has) return resolve(true);
        chrome.permissions.request({ origins: [pattern] }, (granted) => {
          if (chrome.runtime.lastError) return resolve(false);
          resolve(!!granted);
        });
      });
    } catch {
      resolve(false);
    }
  });
}

export function updateMongoSyncIndicator(state, synced, failed) {
  const el = D.mongoSyncIndicator;
  if (!el) return;
  if (state === "syncing") {
    el.textContent = "⏳ Đang sync…";
    el.className = "mongo-sync-indicator syncing";
  } else if (state === "ok") {
    el.textContent = `✅ Đã sync ${synced} records`;
    el.className = "mongo-sync-indicator ok";
  } else {
    el.textContent = `❌ Sync lỗi (${failed} records)`;
    el.className = "mongo-sync-indicator error";
  }
  el.classList.remove("hidden");
}

function normalizeScannedStorageMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const inner = raw.map && typeof raw.map === "object" ? raw.map : raw;
  return typeof inner === "object" && !Array.isArray(inner) ? { ...inner } : {};
}

/**
 * @param {{ baseUrl: string, apiKey: string }} cfg
 * @param {string[]} ids
 * @param {{ scannedAt?: number, idTimestamps?: Record<string, number> }} [extra]
 */
async function postScannedIdsChunk(cfg, ids, extra = {}) {
  const url = `${cfg.baseUrl}/fb-uids/scanned`;
  const headers = { "Content-Type": "application/json" };
  const key = (cfg.apiKey || "").trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  const body = {
    ids,
    scannedAt: typeof extra.scannedAt === "number" ? extra.scannedAt : Date.now(),
  };
  if (extra.idTimestamps && typeof extra.idTimestamps === "object") {
    body.idTimestamps = extra.idTimestamps;
  }
  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const txt = await r.text().catch(() => "");
  let j = {};
  try {
    j = JSON.parse(txt);
  } catch {
    /* ignore */
  }
  return { ok: r.ok, status: r.status, j, txt };
}

/**
 * @param {string[]} ids
 * @param {{ idTimestamps?: Record<string, number>, force?: boolean, suppressIndicator?: boolean }} [opts]
 */
export async function pushScannedIdsToMongoApi(ids, opts = {}) {
  const idTimestamps = opts.idTimestamps;
  const force = !!opts.force;
  const suppressIndicator = !!opts.suppressIndicator;
  const cfg = await getMongoSyncConfig();
  if (!cfg.baseUrl) return;
  if (!force && !cfg.enabled) return;
  const uniq = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))];
  if (!uniq.length) return;
  const allowed = await ensureMongoHostPermission(cfg.baseUrl);
  if (!allowed) return;
  if (!suppressIndicator) updateMongoSyncIndicator("syncing", 0, 0);
  try {
    const payload = idTimestamps ? { idTimestamps } : {};
    const { ok, j } = await postScannedIdsChunk(cfg, uniq, payload);
    if (ok) {
      const synced = (j.upsertedCount ?? 0) + (j.modifiedCount ?? 0) + (j.matchedCount ?? 0);
      if (!suppressIndicator) updateMongoSyncIndicator("ok", synced, 0);
    } else {
      console.warn("[fb_uid] Mongo API sync HTTP", j);
      if (!suppressIndicator) updateMongoSyncIndicator("error", 0, uniq.length);
    }
  } catch (e) {
    console.warn("[fb_uid] Mongo API sync error", e);
    if (!suppressIndicator) updateMongoSyncIndicator("error", 0, uniq.length);
  }
}

/**
 * Đẩy toàn bộ kho UID đã quét trên máy (chrome.storage `fb_uid_scanned_uids`) lên MongoDB.
 * Không cần bật «Đồng bộ sau mỗi lần quét» — chỉ cần đã lưu base URL (+ token).
 * @returns {Promise<{ ok: boolean, error?: string, count?: number, detail?: string }>}
 */
export async function pushAllLocalScannedUidsToMongo() {
  const cfg = await getMongoSyncConfig();
  if (!cfg.baseUrl) return { ok: false, error: "no_url" };
  const allowed = await ensureMongoHostPermission(cfg.baseUrl);
  if (!allowed) return { ok: false, error: "perm" };

  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  const map = normalizeScannedStorageMap(d[SCANNED_UIDS_KEY]);
  const ids = Object.keys(map);
  if (!ids.length) return { ok: false, error: "empty" };

  const idTimestamps = {};
  for (const id of ids) {
    const ts = Number(map[id]);
    idTimestamps[id] = Number.isFinite(ts) && ts > 0 ? ts : Date.now();
  }

  const CHUNK = 3500;
  updateMongoSyncIndicator("syncing", 0, 0);
  let totalTouch = 0;
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const tsSlice = {};
      for (const id of slice) tsSlice[id] = idTimestamps[id];
      const { ok, status, j, txt } = await postScannedIdsChunk(cfg, slice, { idTimestamps: tsSlice });
      if (!ok) {
        updateMongoSyncIndicator("error", 0, ids.length);
        return {
          ok: false,
          error: "http",
          count: ids.length,
          detail: `${status}: ${String(txt || "").slice(0, 180)}`,
        };
      }
      totalTouch += (j.upsertedCount ?? 0) + (j.modifiedCount ?? 0) + (j.matchedCount ?? 0);
    }
    updateMongoSyncIndicator("ok", totalTouch, 0);
    return { ok: true, count: ids.length, touched: totalTouch };
  } catch (e) {
    console.warn("[fb_uid] Mongo bulk push error", e);
    updateMongoSyncIndicator("error", 0, ids.length);
    return { ok: false, error: "network", detail: String(e?.message || e) };
  }
}

export async function loadMongoSyncForm() {
  const cfg = await getMongoSyncConfig();
  if (D.mongoApiBaseInput) D.mongoApiBaseInput.value = cfg.baseUrl || "";
  if (D.mongoApiKeyInput) D.mongoApiKeyInput.value = cfg.apiKey || "";
  if (D.syncMongoEnabledCb) D.syncMongoEnabledCb.checked = cfg.enabled;
}

export async function saveMongoSyncForm() {
  const baseUrl = normalizeMongoApiBase(D.mongoApiBaseInput?.value || "");
  const enabled = !!D.syncMongoEnabledCb?.checked;
  const apiKey = D.mongoApiKeyInput?.value?.trim() || "";
  if (enabled && baseUrl) {
    const ok = await ensureMongoHostPermission(baseUrl);
    if (!ok) {
      showStatus(t("mongoPermDenied"), "error");
      return;
    }
  }
  await chrome.storage.local.set({
    [MONGO_SYNC_KEY]: { enabled, baseUrl, apiKey },
  });
  showStatus(t("mongoSettingsSaved"), "success");
}
