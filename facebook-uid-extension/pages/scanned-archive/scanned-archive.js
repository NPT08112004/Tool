const SCANNED_UIDS_KEY = "fb_uid_scanned_uids";
const LOCALE_KEY = "fb_uid_locale";

/** @type {{ id: string, ts: number }[]} */
let rows = [];

function t(key, params) {
  const loc = window.__archiveLocale || "vi";
  return window.FB_UID_I18N.t(loc, key, params);
}

function normalizeMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const inner = raw.map && typeof raw.map === "object" ? raw.map : raw;
  return typeof inner === "object" && !Array.isArray(inner) ? inner : {};
}

function applyStaticI18n() {
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const k = el.getAttribute("data-i18n-placeholder");
    if (k) el.placeholder = t(k);
  });
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (k) el.textContent = t(k);
  });
}

function escHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function facebookProfileHrefFromArchiveId(id) {
  const s = String(id ?? "").trim();
  if (!s) return "";
  if (/^\d{5,}$/.test(s)) return `https://www.facebook.com/profile.php?id=${encodeURIComponent(s)}`;
  const slug = s.startsWith("@") ? s.slice(1) : s;
  if (!/^[a-zA-Z0-9._-]{2,100}$/.test(slug)) return "";
  return `https://www.facebook.com/${encodeURIComponent(slug)}`;
}

function archiveUidCellHtml(id) {
  const label = escHtml(id);
  const href = facebookProfileHrefFromArchiveId(id);
  if (!href) return label;
  const safeHref = href.replace(/&/g, "&amp;");
  return `<a class="uid-profile-link" href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function downloadText(filename, text, mime) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function loadRows() {
  const data = await chrome.storage.local.get([SCANNED_UIDS_KEY, LOCALE_KEY]);
  window.__archiveLocale = data[LOCALE_KEY] === "en" ? "en" : "vi";
  applyStaticI18n();

  const map = normalizeMap(data[SCANNED_UIDS_KEY]);
  rows = Object.keys(map).map((id) => ({ id, ts: Number(map[id]) || 0 }));
  rows.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));

  const meta = document.getElementById("archiveMeta");
  if (meta) {
    meta.textContent = t("archiveMetaFmt", { n: rows.length });
  }
  renderTable(document.getElementById("archiveFilter")?.value?.trim() || "");
}

function renderTable(q) {
  const norm = q.toLowerCase();
  const list = norm ? rows.filter((r) => r.id.toLowerCase().includes(norm)) : rows;

  const emptyEl = document.getElementById("archiveEmpty");
  const tableEl = document.getElementById("archiveTable");
  const body = document.getElementById("archiveBody");
  if (!body || !emptyEl || !tableEl) return;

  if (!rows.length) {
    emptyEl.textContent = t("archiveEmpty");
    emptyEl.classList.remove("hidden");
    tableEl.classList.add("hidden");
    body.replaceChildren();
    return;
  }

  if (!list.length) {
    emptyEl.textContent = t("archiveNoMatch");
    emptyEl.classList.remove("hidden");
    tableEl.classList.add("hidden");
    body.replaceChildren();
    return;
  }

  emptyEl.classList.add("hidden");
  tableEl.classList.remove("hidden");

  const locStr = window.__archiveLocale === "en" ? "en-US" : "vi-VN";
  const frag = document.createDocumentFragment();
  for (const r of list) {
    const tr = document.createElement("tr");
    const timeStr = r.ts ? new Date(r.ts).toLocaleString(locStr) : "—";
    tr.innerHTML = `<td class="uid-cell">${archiveUidCellHtml(r.id)}</td><td>${escHtml(timeStr)}</td>`;
    frag.appendChild(tr);
  }
  body.replaceChildren(frag);
}

document.getElementById("archiveFilter")?.addEventListener("input", (e) => {
  renderTable(e.target.value.trim());
});

document.getElementById("archiveReload")?.addEventListener("click", () => {
  loadRows().catch(console.error);
});

document.getElementById("archiveExportJson")?.addEventListener("click", () => {
  const map = {};
  for (const r of rows) map[r.id] = r.ts;
  downloadText(
    `fb_uid_scanned_archive_${Date.now()}.json`,
    JSON.stringify({ schema: "fb_uid_scanned_archive@v1", exportedAt: new Date().toISOString(), map }, null, 2),
    "application/json"
  );
});

document.getElementById("archiveExportTxt")?.addEventListener("click", () => {
  downloadText(`fb_uid_scanned_archive_${Date.now()}.txt`, rows.map((r) => r.id).join("\n"), "text/plain");
});

document.getElementById("archiveCopyUids")?.addEventListener("click", async () => {
  const text = rows.map((r) => r.id).join("\n");
  const btn = document.getElementById("archiveCopyUids");
  const label = t("archiveCopyUids");
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      btn.textContent = t("archiveCopied");
      setTimeout(() => {
        btn.textContent = label;
      }, 1500);
    }
  } catch (e) {
    console.error(e);
  }
});

loadRows().catch(console.error);
