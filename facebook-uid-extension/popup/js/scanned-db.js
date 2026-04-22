/**
 * @module Persisted “already scanned” UID set + debounced merge after each scan.
 */
import { SCANNED_UIDS_KEY } from "./constants.js";
import { D } from "./dom.js";
import { pushScannedIdsToMongoApi } from "./mongo-api.js";
import { S } from "./state.js";

export function normalizeScannedMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const inner = raw.map && typeof raw.map === "object" ? raw.map : raw;
  return typeof inner === "object" && !Array.isArray(inner) ? { ...inner } : {};
}

export async function loadScannedDbSnapshot() {
  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  S.scannedDbSnapshot = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
}

export async function refreshScannedDiskCountBadge() {
  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  const m = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
  const n = Object.keys(m).length;
  if (D.scannedDbBadge) D.scannedDbBadge.textContent = n ? ` (${n})` : "";
}

/** Gộp UID vào storage (không đổi snapshot — lần mở popup sau mới lọc theo các UID này). */
export async function persistScannedIdsMerge(ids) {
  const uniq = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))];
  if (!uniq.length) return;
  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  const map = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
  const now = Date.now();
  for (const id of uniq) map[id] = now;
  await chrome.storage.local.set({ [SCANNED_UIDS_KEY]: { map } });
  await refreshScannedDiskCountBadge();
  void pushScannedIdsToMongoApi(uniq);
}

export function schedulePersistScannedFromResults() {
  clearTimeout(S.scannedPersistTimer);
  S.scannedPersistTimer = setTimeout(() => {
    persistScannedIdsMerge(S.allUsers.map((u) => u.id)).catch(() => {});
  }, 650);
}
