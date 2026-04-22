/** @module Small pure helpers. */
import { PREDEFINED_TAGS } from "./constants.js";

export function tagClass(name) {
  const found = PREDEFINED_TAGS.find((x) => x.name === name);
  return found ? found.cls : "tag-custom";
}

export function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseCommaList(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** URL profile Facebook từ UID số hoặc @username / username (dùng comment-stats & bảng popup). */
export function facebookProfileUrlFromUid(uid) {
  const s = String(uid ?? "").trim();
  if (!s || s === "(unknown)") return "";
  if (/^\d{5,}$/.test(s)) return `https://www.facebook.com/profile.php?id=${encodeURIComponent(s)}`;
  const slug = s.startsWith("@") ? s.slice(1) : s;
  if (!/^[a-zA-Z0-9._-]{2,100}$/.test(slug)) return "";
  return `https://www.facebook.com/${encodeURIComponent(slug)}`;
}

/** Ưu tiên `u.url` nếu là link facebook.com; không thì suy từ id + verified. */
export function facebookProfileUrlForUserRecord(u) {
  if (!u) return "";
  const rawUrl = u.url != null ? String(u.url).trim() : "";
  if (rawUrl && /^https?:\/\/([\w.]*\.)?facebook\.com\//i.test(rawUrl)) {
    try {
      return new URL(rawUrl).href;
    } catch {
      /* fallthrough */
    }
  }
  return facebookProfileUrlFromUid(u.id);
}

export function normalizeFilterText(s) {
  try {
    return String(s || "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
  } catch {
    return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  }
}

/**
 * Tab facebook.com trong cửa sổ hiện tại để gửi message tới content script.
 * Ưu tiên tab đang focus nếu là Facebook; không thì tab FB có `lastAccessed` mới nhất
 * (tránh kẹt khi tab active là trang thống kê extension sau lần quét trước).
 */
export async function resolveFacebookTabIdForCurrentWindow() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const fb = tabs.filter((t) => /facebook\.com/i.test(t.url || ""));
  if (!fb.length) return null;
  const activeFb = fb.find((t) => t.active);
  if (activeFb?.id != null) return activeFb.id;
  fb.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  return fb[0]?.id ?? null;
}

export function filterPostCommentRowsByKeywords(rows, keywords, negativeKeywords) {
  const pos = (keywords || []).map(normalizeFilterText).filter(Boolean);
  const neg = (negativeKeywords || []).map(normalizeFilterText).filter(Boolean);
  if (!pos.length) return Array.isArray(rows) ? rows : [];
  return (Array.isArray(rows) ? rows : []).filter((r) => {
    const text = normalizeFilterText(r?.commentText);
    if (!text) return false;
    if (neg.some((n) => n && text.includes(n))) return false;
    return pos.some((k) => k && text.includes(k));
  });
}
