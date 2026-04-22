/** @module Full chrome.storage.local backup (export before uninstall). */
import { downloadFile } from "./utils.js";

export const FULL_BACKUP_SCHEMA = "fb_uid_extension_backup@v1";

/**
 * Download JSON with every `chrome.storage.local` key (sessions, tags, archive, settings…).
 */
export async function exportFullExtensionBackup() {
  const keys = await chrome.storage.local.get(null);
  const payload = {
    schema: FULL_BACKUP_SCHEMA,
    exportedAt: Date.now(),
    extensionId: chrome.runtime?.id || "",
    keys,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadFile(
    JSON.stringify(payload, null, 2),
    `fb_uid_full_backup_${stamp}.json`,
    "application/json;charset=utf-8"
  );
}

/**
 * Merge keys from a backup file into `chrome.storage.local` (overwrites on key collision).
 * @param {string} jsonText
 * @returns {Promise<{ keyCount: number }>}
 */
export async function importFullExtensionBackup(jsonText) {
  let obj;
  try {
    obj = JSON.parse(jsonText);
  } catch {
    throw new Error("INVALID_JSON");
  }
  let flat;
  if (obj && typeof obj === "object" && obj.keys && typeof obj.keys === "object" && !Array.isArray(obj.keys)) {
    flat = obj.keys;
  } else if (
    obj &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    (Object.prototype.hasOwnProperty.call(obj, "fb_uid_sessions")
      || Object.prototype.hasOwnProperty.call(obj, "fb_uid_tags")
      || Object.prototype.hasOwnProperty.call(obj, "fb_uid_scanned_uids")
      || Object.prototype.hasOwnProperty.call(obj, "fb_uid_mongo_api")
      || Object.prototype.hasOwnProperty.call(obj, "fbUidDashboardSnapshot")
      || Object.prototype.hasOwnProperty.call(obj, "fb_uid_locale"))
  ) {
    flat = obj;
  } else {
    throw new Error("INVALID_BACKUP");
  }
  const keyCount = Object.keys(flat).length;
  if (keyCount === 0) throw new Error("EMPTY_BACKUP");
  await chrome.storage.local.set(flat);
  return { keyCount };
}
