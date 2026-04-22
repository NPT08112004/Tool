/** @type {string} — cùng key với popup.js */
const COMMENT_STATS_SNAPSHOT_KEY = "fbUidCommentStatsSnapshot";
/** @type {string} — cùng `FB_COMMENT_MESSAGED_UIDS_KEY` trong constants.js */
const FB_COMMENT_MESSAGED_UIDS_KEY = "fbUidCommentMessagedUidsV1";
const FB_COMMENT_MESSAGED_BACKUP_SCHEMA = "fbCommentMessagedUidsBackupV1";
/** Cùng `MONGO_SYNC_KEY` trong popup/js/constants.js */
const MONGO_SYNC_STORAGE_KEY = "fb_uid_mongo_api";

/** @type {{ schema?: string, savedAt?: number, sourceUrl?: string, postTitle?: string, rowCount?: number, rows?: Array<{ uid?: string, name?: string, commentText?: string }>, filterKeywords?: string[], filterNegativeKeywords?: string[], totalCommentsBeforeFilter?: number | null } | null} */
let snapshot = null;

/** @type {Record<string, { at: number }>} */
let messagedUids = {};
let backupStatusTimer = null;

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function facebookProfileHrefFromCommentUid(uid) {
  const s = String(uid ?? "").trim();
  if (!s || s === "(unknown)") return "";
  if (/^\d{5,}$/.test(s)) return `https://www.facebook.com/profile.php?id=${encodeURIComponent(s)}`;
  const slug = s.startsWith("@") ? s.slice(1) : s;
  if (!/^[a-zA-Z0-9._-]{2,100}$/.test(slug)) return "";
  return `https://www.facebook.com/${encodeURIComponent(slug)}`;
}

function uidProfileLinkHtml(uid) {
  const label = escHtml(uid);
  const href = facebookProfileHrefFromCommentUid(uid);
  if (!href) return label;
  const safeHref = href.replace(/&/g, "&amp;");
  return `<a class="uid-mono cs-uid-profile" href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function normalizeRows(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => ({
    uid: String(r?.uid ?? "").trim(),
    name: String(r?.name ?? "").trim(),
    commentText: String(r?.commentText ?? "").trim(),
  }));
}

/** Gom theo UID — giữ thứ tự xuất hiện UID */
function groupByUid(rows) {
  const order = [];
  const map = new Map();
  for (const r of rows) {
    const k = r.uid || "(unknown)";
    if (!map.has(k)) {
      map.set(k, { uid: r.uid, name: r.name, comments: [] });
      order.push(k);
    }
    const g = map.get(k);
    if (r.name && !g.name) g.name = r.name;
    g.comments.push(r.commentText);
  }
  return order.map((k) => map.get(k));
}

function readMessagedPks(raw) {
  if (!raw || typeof raw !== "object") return {};
  const p = raw.pks;
  if (!p || typeof p !== "object") return {};
  return p;
}

function isMessagedUid(uid) {
  const k = String(uid ?? "").trim();
  if (!k || k === "(unknown)") return false;
  return !!messagedUids[k];
}

function persistMessagedUids() {
  chrome.storage.local.set({ [FB_COMMENT_MESSAGED_UIDS_KEY]: { v: 1, pks: messagedUids } });
}

function mergePksObjects(current, incoming) {
  const out = {};
  for (const k of Object.keys(current)) {
    const ck = String(k).trim();
    if (!ck) continue;
    let ca = current[k]?.at != null ? Number(current[k].at) : 0;
    if (Number.isNaN(ca)) ca = 0;
    out[ck] = { at: ca };
  }
  for (const k of Object.keys(incoming)) {
    const ik = String(k).trim();
    if (!ik) continue;
    let na = incoming[k]?.at != null ? Number(incoming[k].at) : Date.now();
    if (Number.isNaN(na)) na = Date.now();
    let oa = out[ik]?.at != null ? Number(out[ik].at) : 0;
    if (Number.isNaN(oa)) oa = 0;
    if (!out[ik] || na >= oa) out[ik] = { at: na };
  }
  return out;
}

function parseMessagedImportJson(text) {
  const data = JSON.parse(text);
  const pks = data.pks;
  if (!pks || typeof pks !== "object") {
    throw new Error("File JSON thiếu trường pks hợp lệ.");
  }
  const out = {};
  for (const k of Object.keys(pks)) {
    const ik = String(k).trim();
    if (!ik) continue;
    const meta = pks[k];
    let at = meta && typeof meta === "object" && meta.at != null ? Number(meta.at) : Date.now();
    if (Number.isNaN(at)) at = Date.now();
    out[ik] = { at };
  }
  return out;
}

function setBackupStatus(msg, isErr) {
  const el = document.getElementById("csBackupStatus");
  if (!el) return;
  el.textContent = msg || "";
  el.classList.toggle("is-ok", !!msg && !isErr);
  el.classList.toggle("is-err", !!msg && !!isErr);
  if (!msg) {
    el.classList.remove("is-ok", "is-err");
    return;
  }
  if (backupStatusTimer) clearTimeout(backupStatusTimer);
  backupStatusTimer = setTimeout(() => {
    el.textContent = "";
    el.classList.remove("is-ok", "is-err");
    backupStatusTimer = null;
  }, 5000);
}

function exportMessagedJsonBackup() {
  const payload = {
    schema: FB_COMMENT_MESSAGED_BACKUP_SCHEMA,
    extension: "facebook-uid-extension",
    v: 1,
    exportedAt: Date.now(),
    pks: messagedUids,
  };
  const json = JSON.stringify(payload, null, 2);
  downloadFile(json, `fb_comment_da_nhan_${Date.now()}.json`, "application/json;charset=utf-8");
  setBackupStatus(`Đã tải file JSON (${Object.keys(messagedUids).length} UID).`, false);
}

function applyMessagedImport(imported, mode) {
  if (mode === "replace") messagedUids = imported;
  else messagedUids = mergePksObjects(messagedUids, imported);
  persistMessagedUids();
  const rows = normalizeRows(snapshot?.rows);
  render(rows);
}

function toggleMessagedUid(uid) {
  const k = String(uid ?? "").trim();
  if (!k || k === "(unknown)") return;
  if (messagedUids[k]) delete messagedUids[k];
  else messagedUids[k] = { at: Date.now() };
  persistMessagedUids();
  const rows = normalizeRows(snapshot?.rows);
  render(rows);
}

function normalizeMongoApiBase(raw) {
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

async function getPageMongoConfig() {
  const d = await chrome.storage.local.get(MONGO_SYNC_STORAGE_KEY);
  const c = d[MONGO_SYNC_STORAGE_KEY];
  if (!c || typeof c !== "object") return null;
  const baseUrl = normalizeMongoApiBase(c.baseUrl || "");
  if (!baseUrl) return null;
  return { baseUrl, apiKey: String(c.apiKey || "").trim() };
}

function ensureMongoHostPermission(baseUrl) {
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

async function mongoPushAllMessagedChunked() {
  const cfg = await getPageMongoConfig();
  if (!cfg) {
    throw new Error("Chưa cấu hình API. Mở Popup → MongoDB · đồng bộ → nhập base URL → Lưu.");
  }
  const allIds = Object.keys(messagedUids);
  if (!allIds.length) {
    throw new Error("Chưa có UID nào được đánh dấu đã nhắn.");
  }
  const allowed = await ensureMongoHostPermission(cfg.baseUrl);
  if (!allowed) {
    throw new Error("Chrome chưa cấp quyền truy cập host API.");
  }
  const url = `${cfg.baseUrl}/fb-uids/messaged`;
  const headers = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const CHUNK = 4000;
  let total = 0;
  for (let i = 0; i < allIds.length; i += CHUNK) {
    const slice = allIds.slice(i, i + CHUNK);
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: slice, messagedAt: Date.now() }),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${txt.slice(0, 200)}`);
    total += slice.length;
  }
  return total;
}

async function mongoPullMessagedMergeFromDb() {
  const cfg = await getPageMongoConfig();
  if (!cfg) {
    throw new Error("Chưa cấu hình API. Mở Popup → MongoDB · đồng bộ → nhập base URL → Lưu.");
  }
  const rows = normalizeRows(snapshot?.rows);
  const uniq = [...new Set(rows.map((r) => r.uid).filter(Boolean))];
  if (!uniq.length) {
    throw new Error("Chưa có UID trong bảng thống kê để so khớp. Hãy quét bình luận trước.");
  }
  const allowed = await ensureMongoHostPermission(cfg.baseUrl);
  if (!allowed) {
    throw new Error("Chrome chưa cấp quyền truy cập host API.");
  }
  const lookupUrl = `${cfg.baseUrl}/fb-uids/messaged/lookup`;
  const headers = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const CHUNK = 3000;
  let newMarks = 0;
  let totalInDb = 0;
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const slice = uniq.slice(i, i + CHUNK);
    const r = await fetch(lookupUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: slice }),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${txt.slice(0, 200)}`);
    let j;
    try {
      j = JSON.parse(txt);
    } catch {
      throw new Error("Phản hồi API không phải JSON.");
    }
    const found = j.found && typeof j.found === "object" ? j.found : {};
    for (const id of Object.keys(found)) {
      const was = !!messagedUids[id];
      const meta = found[id];
      let at = meta?.messagedAt;
      if (typeof at === "string") at = new Date(at).getTime();
      if (typeof at !== "number" || Number.isNaN(at)) at = Date.now();
      const cur = messagedUids[id]?.at ?? 0;
      const finalAt = at >= cur ? at : cur;
      messagedUids[id] = { at: finalAt };
      if (!was) newMarks++;
    }
    totalInDb += Object.keys(found).length;
  }
  persistMessagedUids();
  render(rows);
  return { totalInDb, newMarks, uniqLen: uniq.length };
}

async function loadSnapshot() {
  const sub = document.getElementById("csSubtitle");
  const errEl = document.getElementById("csError");

  try {
    if (typeof chrome === "undefined" || !chrome.storage?.local?.get) {
      throw new Error(
        "Không đọc được dữ liệu: mở trang này từ extension (sau khi «Quét BL & thống kê»), không mở file cục bộ."
      );
    }
    const data = await chrome.storage.local.get([
      COMMENT_STATS_SNAPSHOT_KEY,
      FB_COMMENT_MESSAGED_UIDS_KEY,
    ]);
    snapshot = data[COMMENT_STATS_SNAPSHOT_KEY] || null;
    messagedUids = readMessagedPks(data[FB_COMMENT_MESSAGED_UIDS_KEY]);
    if (errEl) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    }
  } catch (e) {
    snapshot = null;
    if (errEl) {
      errEl.textContent = String(e?.message || e);
      errEl.classList.remove("hidden");
    }
    if (sub) sub.textContent = "";
    render([]);
    return;
  }

  const rows = normalizeRows(snapshot?.rows);
  if (sub) {
    const parts = [];
    if (snapshot?.postTitle) parts.push(snapshot.postTitle);
    if (snapshot?.sourceUrl) parts.push(snapshot.sourceUrl);
    if (Array.isArray(snapshot?.filterKeywords) && snapshot.filterKeywords.length) {
      parts.push(`Từ khóa: ${snapshot.filterKeywords.join(", ")}`);
    }
    if (
      Array.isArray(snapshot?.filterNegativeKeywords) &&
      snapshot.filterNegativeKeywords.length
    ) {
      parts.push(`Loại: ${snapshot.filterNegativeKeywords.join(", ")}`);
    }
    if (snapshot?.totalCommentsBeforeFilter != null && snapshot.totalCommentsBeforeFilter >= 0) {
      parts.push(`Đã đọc ${snapshot.totalCommentsBeforeFilter} BL từ trang (trước lọc)`);
    }
    if (snapshot?.savedAt) {
      try {
        parts.push(new Date(snapshot.savedAt).toLocaleString());
      } catch {
        /* ignore */
      }
    }
    sub.textContent = parts.length ? parts.join(" · ") : "Chưa có lần quét — chạy «Quét BL & thống kê» từ popup.";
  }
  render(rows);
}

if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[COMMENT_STATS_SNAPSHOT_KEY]) {
      loadSnapshot();
      return;
    }
    if (changes[FB_COMMENT_MESSAGED_UIDS_KEY]) {
      messagedUids = readMessagedPks(changes[FB_COMMENT_MESSAGED_UIDS_KEY].newValue);
      const rows = normalizeRows(snapshot?.rows);
      render(rows);
    }
  });
}

function rowMatchesFilter(r, q) {
  if (!q) return true;
  const hay = `${r.uid} ${r.name} ${r.commentText}`.toLowerCase();
  return hay.includes(q);
}

function render(rows) {
  const q = (document.getElementById("csFilter")?.value || "").trim().toLowerCase();
  const hideM = !!document.getElementById("csHideMessaged")?.checked;
  let work = rows.slice();
  if (hideM) work = work.filter((r) => !isMessagedUid(r.uid));
  const filtered = q ? work.filter((r) => rowMatchesFilter(r, q)) : work;

  const emptyEl = document.getElementById("csEmpty");
  const kpis = document.getElementById("csKpis");
  const body = document.getElementById("csBodyDetail");
  const grouped = document.getElementById("csGrouped");
  const fc = document.getElementById("csFilterCount");
  const metaBanner = document.getElementById("csMetaBanner");

  const hasSnapshot = !!(
    snapshot &&
    (snapshot.sourceUrl || snapshot.savedAt != null || snapshot.schema)
  );
  const hasRows = rows.length > 0;
  /** Có snapshot đã lưu (kể cả 0 dòng) → vẫn hiện bảng & KPI để không «trống không». */
  const showMain = hasSnapshot || hasRows;

  if (metaBanner) {
    if (hasSnapshot && snapshot) {
      metaBanner.classList.remove("hidden");
      const n = snapshot.rowCount != null ? snapshot.rowCount : rows.length;
      let band = `<strong>Lần quét gần nhất:</strong> ${n} dòng (sau lọc) · schema ${String(snapshot.schema || "—")}`;
      if (Array.isArray(snapshot.filterKeywords) && snapshot.filterKeywords.length) {
        band += ` · <strong>Từ khóa:</strong> ${escHtml(snapshot.filterKeywords.join(", "))}`;
      }
      if (
        typeof snapshot.totalCommentsBeforeFilter === "number" &&
        snapshot.totalCommentsBeforeFilter >= 0
      ) {
        band += ` · <strong>Đã đọc từ DOM:</strong> ${snapshot.totalCommentsBeforeFilter} BL`;
      }
      metaBanner.innerHTML = band;
    } else {
      metaBanner.classList.add("hidden");
      metaBanner.innerHTML = "";
    }
  }

  let zeroWarn = document.getElementById("csZeroWarn");
  if (hasSnapshot && !hasRows) {
    if (!zeroWarn) {
      zeroWarn = document.createElement("div");
      zeroWarn.id = "csZeroWarn";
      zeroWarn.className = "cs-warn-zero";
      zeroWarn.setAttribute("role", "status");
      const kpisEl = document.getElementById("csKpis");
      kpisEl?.parentNode?.insertBefore(zeroWarn, kpisEl);
    }
    zeroWarn.classList.remove("hidden");
    const hasKw =
      Array.isArray(snapshot?.filterKeywords) && snapshot.filterKeywords.length > 0;
    const domRead = snapshot?.totalCommentsBeforeFilter;
    if (hasKw && typeof domRead === "number" && domRead > 0) {
      zeroWarn.textContent = `Không bình luận nào khớp từ khóa (${snapshot.filterKeywords.join(", ")}) trong ${domRead} bình luận đã đọc. Thử từ khóa khác hoặc quét lại sau khi cuộn để tải thêm BL trên Facebook.`;
    } else if (hasKw && domRead === 0) {
      zeroWarn.textContent =
        "Chưa đọc được bình luận nào từ trang (0 trước lọc). Thử link công khai, đăng nhập Facebook, hoặc permalink www.facebook.com/… rồi quét lại.";
    } else {
      zeroWarn.textContent =
        "Đã lưu phiên quét nhưng 0 bình luận đọc được từ DOM. Thử: link bài công khai, đăng nhập Facebook, hoặc dán URL dạng www.facebook.com/… rồi quét lại.";
    }
  } else if (zeroWarn) {
    zeroWarn.classList.add("hidden");
  }

  if (emptyEl) emptyEl.classList.toggle("hidden", showMain);
  document.querySelectorAll(".dash-table-wrap, .cs-kpis, .cs-stats-toolbar").forEach((el) => {
    el.classList.toggle("hidden", !showMain);
  });
  if (!showMain) {
    document.getElementById("csZeroWarn")?.classList.add("hidden");
    if (metaBanner) {
      metaBanner.classList.add("hidden");
      metaBanner.innerHTML = "";
    }
  }

  if (fc) {
    if (rows.length && !work.length) {
      fc.textContent = "Không còn dòng (đã ẩn hết người đã nhắn?)";
    } else {
      fc.textContent = q ? `${filtered.length} / ${work.length} dòng` : `${work.length} dòng`;
    }
  }

  const uniq = new Set(rows.map((r) => r.uid || ""));
  let messagedInView = 0;
  uniq.forEach((uid) => {
    if (uid && isMessagedUid(uid)) messagedInView++;
  });
  if (kpis) {
    kpis.innerHTML = "";
    const k1 = document.createElement("div");
    k1.className = "cs-kpi";
    k1.innerHTML = `<div class="cs-kpi-val">${rows.length}</div><div class="cs-kpi-lbl">Bình luận</div>`;
    const k2 = document.createElement("div");
    k2.className = "cs-kpi";
    k2.innerHTML = `<div class="cs-kpi-val">${uniq.size}</div><div class="cs-kpi-lbl">UID khác nhau</div>`;
    const k3 = document.createElement("div");
    k3.className = "cs-kpi";
    k3.innerHTML = `<div class="cs-kpi-val">${messagedInView}</div><div class="cs-kpi-lbl">Đã nhắn (trong bài)</div>`;
    kpis.append(k1, k2, k3);
  }

  if (!body) return;
  body.replaceChildren();
  const frag = document.createDocumentFragment();
  filtered.forEach((r, i) => {
    const tr = document.createElement("tr");
    const done = isMessagedUid(r.uid);
    if (done) tr.classList.add("cs-row-messaged");
    const btnLabel = done ? "Đã nhắn · bỏ dấu" : "Đánh dấu đã nhắn";
    const uidAttr = escHtml(String(r.uid ?? "").replace(/"/g, "&quot;"));
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td class="uid-mono">${uidProfileLinkHtml(r.uid)}</td>
      <td>${escHtml(r.name)}</td>
      <td class="cs-cell-comment">${escHtml(r.commentText)}</td>
      <td class="cs-col-msg"><button type="button" class="btn btn-sm cs-msg-toggle${done ? " is-done" : ""}" data-uid="${uidAttr}">${btnLabel}</button></td>
    `;
    frag.appendChild(tr);
  });
  body.appendChild(frag);

  if (grouped) {
    grouped.replaceChildren();
    const groups = groupByUid(work);
    const fragG = document.createDocumentFragment();
    for (const g of groups) {
      if (q) {
        const headMatch = `${g.uid} ${g.name}`.toLowerCase().includes(q);
        const anyC = g.comments.some((c) => c.toLowerCase().includes(q));
        if (!headMatch && !anyC) continue;
      }
      const card = document.createElement("div");
      card.className = "cs-uid-card";
      const gDone = isMessagedUid(g.uid);
      if (gDone) card.classList.add("cs-card-messaged");
      const gBtnLabel = gDone ? "Đã nhắn · bỏ dấu" : "Đánh dấu đã nhắn";
      const gUidAttr = escHtml(String(g.uid ?? "").replace(/"/g, "&quot;"));
      const head = document.createElement("div");
      head.className = "cs-uid-head";
      head.innerHTML = `
        <span class="cs-uid-mono">${uidProfileLinkHtml(g.uid)}</span>
        <span class="cs-uid-name">${escHtml(g.name || "—")}</span>
        <span class="cs-uid-count">${g.comments.length} bình luận</span>
        <button type="button" class="btn btn-sm cs-msg-toggle${gDone ? " is-done" : ""}" data-uid="${gUidAttr}">${gBtnLabel}</button>
      `;
      const ul = document.createElement("ul");
      ul.className = "cs-uid-comments";
      for (const c of g.comments) {
        if (q && !`${g.uid} ${g.name} ${c}`.toLowerCase().includes(q)) continue;
        const li = document.createElement("li");
        li.textContent = c;
        ul.appendChild(li);
      }
      card.append(head, ul);
      fragG.appendChild(card);
    }
    grouped.appendChild(fragG);
  }
}

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function exportCsv() {
  const rows = normalizeRows(snapshot?.rows);
  if (!rows.length) return;
  const bom = "\uFEFF";
  const header = "STT,UID,Tên,Nội dung bình luận,Da_nhan";
  const lines = rows.map((r, i) => {
    const uid = String(r.uid).replace(/"/g, '""');
    const name = String(r.name).replace(/"/g, '""');
    const ct = String(r.commentText).replace(/"/g, '""');
    const dn = isMessagedUid(r.uid) ? "1" : "0";
    return `${i + 1},"${uid}","${name}","${ct}","${dn}"`;
  });
  downloadFile(bom + [header, ...lines].join("\n"), `fb_comment_stats_${Date.now()}.csv`, "text/csv;charset=utf-8");
}

async function copyTsv() {
  const rows = normalizeRows(snapshot?.rows);
  if (!rows.length) return;
  const text = rows
    .map((r) => [r.uid, r.name, r.commentText, isMessagedUid(r.uid) ? "1" : "0"].join("\t"))
    .join("\n");
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById("csCopyTsv");
    const o = btn?.textContent;
    if (btn) btn.textContent = "Đã copy!";
    setTimeout(() => {
      if (btn) btn.textContent = o || "Copy TSV";
    }, 1500);
  } catch {
    /* ignore */
  }
}

document.getElementById("csReload")?.addEventListener("click", loadSnapshot);
document.getElementById("csExportCsv")?.addEventListener("click", exportCsv);
document.getElementById("csCopyTsv")?.addEventListener("click", copyTsv);
document.getElementById("csFilter")?.addEventListener("input", () => {
  const rows = normalizeRows(snapshot?.rows);
  render(rows);
});

document.getElementById("csHideMessaged")?.addEventListener("change", () => {
  const rows = normalizeRows(snapshot?.rows);
  render(rows);
});
document.getElementById("csClearMessaged")?.addEventListener("click", () => {
  const n = Object.keys(messagedUids).length;
  if (!n) return;
  if (!confirm(`Xóa toàn bộ đánh dấu "đã nhắn" (${n} UID)?`)) return;
  messagedUids = {};
  persistMessagedUids();
  const rows = normalizeRows(snapshot?.rows);
  render(rows);
});

document.getElementById("csBodyDetail")?.addEventListener("click", (e) => {
  const btn = e.target?.closest?.(".cs-msg-toggle");
  if (!btn) return;
  const uid = btn.getAttribute("data-uid");
  if (uid) toggleMessagedUid(uid);
});
document.getElementById("csGrouped")?.addEventListener("click", (e) => {
  const btn = e.target?.closest?.(".cs-msg-toggle");
  if (!btn) return;
  const uid = btn.getAttribute("data-uid");
  if (uid) toggleMessagedUid(uid);
});

(function setupMessagedBackupUi() {
  const fileEl = document.getElementById("csImportMessagedFile");
  let mode = "merge";

  document.getElementById("csExportMessagedJson")?.addEventListener("click", () => {
    exportMessagedJsonBackup();
  });

  function openImport(nextMode) {
    mode = nextMode;
    if (fileEl) {
      fileEl.value = "";
      fileEl.click();
    }
  }

  document.getElementById("csImportMessagedMerge")?.addEventListener("click", () => {
    openImport("merge");
  });
  document.getElementById("csImportMessagedReplace")?.addEventListener("click", () => {
    openImport("replace");
  });

  if (!fileEl) return;
  fileEl.addEventListener("change", () => {
    const f = fileEl.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseMessagedImportJson(String(reader.result || ""));
        const n = Object.keys(imported).length;
        if (mode === "merge" && n === 0) {
          setBackupStatus("File không chứa UID nào — không thay đổi.", true);
          return;
        }
        if (mode === "replace") {
          if (n === 0) {
            if (!confirm("File không có UID nào. Thay thế danh sách hiện tại bằng rỗng?")) return;
          } else if (!confirm(`Thay thế toàn bộ danh sách đã nhắn bằng ${n} UID từ file?`)) {
            return;
          }
        } else if (!confirm(`Gộp ${n} UID từ file vào danh sách hiện tại?`)) {
          return;
        }
        applyMessagedImport(imported, mode);
        setBackupStatus(
          mode === "merge"
            ? `Đã gộp xong. Tổng ${Object.keys(messagedUids).length} UID.`
            : `Đã thay thế. ${n} UID.`,
          false
        );
      } catch (e) {
        setBackupStatus(String(e?.message || e), true);
      }
    };
    reader.onerror = () => {
      setBackupStatus("Không đọc được file.", true);
    };
    reader.readAsText(f, "utf-8");
  });
})();

document.getElementById("csMongoPushMessaged")?.addEventListener("click", async () => {
  try {
    const n = await mongoPushAllMessagedChunked();
    setBackupStatus(`Đã đẩy ${n} UID lên DB (collection messaged_uids).`, false);
  } catch (e) {
    setBackupStatus(String(e?.message || e), true);
  }
});
document.getElementById("csMongoPullMessaged")?.addEventListener("click", async () => {
  try {
    const { totalInDb, newMarks, uniqLen } = await mongoPullMessagedMergeFromDb();
    setBackupStatus(
      `DB: ${totalInDb}/${uniqLen} UID trong bài có bản ghi → đã gộp (${newMarks} đánh dấu mới trên máy).`,
      false
    );
  } catch (e) {
    setBackupStatus(String(e?.message || e), true);
  }
});

(function initEmbed() {
  const p = new URLSearchParams(location.search);
  if (p.get("embed") !== "1") return;
  document.documentElement.classList.add("cs-embed");
  const actions = document.querySelector(".dash-actions");
  if (actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary btn-sm";
    btn.textContent = "Đóng";
    btn.addEventListener("click", () => {
      try {
        window.parent.postMessage({ type: "fb-uid-stats-overlay-close" }, "*");
      } catch {
        /* ignore */
      }
    });
    actions.insertBefore(btn, actions.firstChild);
  }
  const popupLink = actions?.querySelector('a[href*="popup.html"]');
  if (popupLink) popupLink.style.display = "none";
})();

loadSnapshot();
