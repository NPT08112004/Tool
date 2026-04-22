/**
 * Popup main entry — orchestration, table render, and event wiring.
 * Feature slices: `js/*.js` (constants, state, DOM, i18n, Mongo sync, scanned DB, tags, utils).
 */
import {
  STORAGE_KEY,
  SCANNED_UIDS_KEY,
  SCANNED_HIDE_PREF_KEY,
  DASHBOARD_SNAPSHOT_KEY,
  COMMENT_STATS_SNAPSHOT_KEY,
  TEAM_TAGS_SCHEMA,
  REACTION_EMOJI,
  PAGE_TYPE_INFO,
  PREDEFINED_TAGS,
  MESSAGED_TAG_NAME,
  TARGET_PLACEHOLDER,
} from "./js/constants.js";
import { S } from "./js/state.js";
import { D } from "./js/dom.js";
import { t, pageTypeI18n } from "./js/i18n-t.js";
import { showStatus } from "./js/ui-status.js";
import {
  escHtml,
  downloadFile,
  parseCommaList,
  sleep,
  tagClass,
  filterPostCommentRowsByKeywords,
  resolveFacebookTabIdForCurrentWindow,
  facebookProfileUrlForUserRecord,
} from "./js/utils.js";
import {
  loadMongoSyncForm,
  saveMongoSyncForm,
  ensureMongoHostPermission,
  normalizeMongoApiBase,
  pushAllLocalScannedUidsToMongo,
} from "./js/mongo-api.js";
import {
  loadScannedDbSnapshot,
  refreshScannedDiskCountBadge,
  schedulePersistScannedFromResults,
  normalizeScannedMap,
} from "./js/scanned-db.js";
import { loadTags, saveTags } from "./js/tags.js";
import { exportFullExtensionBackup, importFullExtensionBackup } from "./js/backup.js";

/** Above this count, table body is filled in rAF chunks to keep the popup responsive. */
const RENDER_TABLE_RAF_THRESHOLD = 200;
const RENDER_TABLE_CHUNK = 90;
let renderAllGeneration = 0;

async function clearScannedDatabase() {
  await chrome.storage.local.remove(SCANNED_UIDS_KEY);
  S.scannedDbSnapshot = {};
  await refreshScannedDiskCountBadge();
  renderAll();
  showStatus(t("scannedDbCleared"), "info");
}

// ── Live update từ content script ────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action !== "liveUpdate") return;

  setScrollingUI(msg.scrolling);
  updateProgress(msg.progress || 0);

  if (msg.stats) renderReactionStats(msg.stats);

  if (msg.done) {
    showStatus(t("scrollDone", { count: msg.count }), "success");
    updateProgress(100);
    setTimeout(() => D.progressWrap.classList.add("hidden"), 1500);
  }

  if (S.currentTabId) doScan(S.currentTabId, true);
});

// ── Khởi động ─────────────────────────────────────────────────────────────────
(async () => {
  await loadTags();
  await loadScannedDbSnapshot();
  await refreshScannedDiskCountBadge();
  const hidePref = await chrome.storage.local.get(SCANNED_HIDE_PREF_KEY);
  if (D.hideScannedDupesCb) {
    D.hideScannedDupesCb.checked = hidePref[SCANNED_HIDE_PREF_KEY] !== false;
  }
  const locData = await chrome.storage.local.get(window.FB_UID_I18N.STORAGE_KEY);
  S.locale = locData[window.FB_UID_I18N.STORAGE_KEY] === "en" ? "en" : "vi";
  updateLocaleButtons();
  applyStaticI18n();
  await loadMongoSyncForm();

  D.mongoSaveBtn?.addEventListener("click", async () => {
    await saveMongoSyncForm();
    await loadMongoSyncForm();
  });
  D.mongoTestBtn?.addEventListener("click", async () => {
    const base = normalizeMongoApiBase(D.mongoApiBaseInput?.value || "");
    if (!base) {
      showStatus(t("mongoTestNeedUrl"), "warning");
      return;
    }
    const ok = await ensureMongoHostPermission(base);
    if (!ok) {
      showStatus(t("mongoPermDenied"), "error");
      return;
    }
    const key = D.mongoApiKeyInput?.value?.trim() || "";
    const headers = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    try {
      const r = await fetch(`${base}/health`, { headers });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) showStatus(t("mongoTestOk"), "success");
      else showStatus(t("mongoTestFail", { detail: String(r.status) }), "error");
    } catch (e) {
      showStatus(t("mongoTestFail", { detail: String(e?.message || e) }), "error");
    }
  });

  D.mongoPushAllBtn?.addEventListener("click", async () => {
    const base = normalizeMongoApiBase(D.mongoApiBaseInput?.value || "");
    if (!base) {
      showStatus(t("mongoTestNeedUrl"), "warning");
      return;
    }
    const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
    const map = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
    const n = Object.keys(map).length;
    if (!n) {
      showStatus(t("mongoPushAllEmpty"), "warning");
      return;
    }
    if (!confirm(t("mongoPushAllConfirm", { n }))) return;
    const res = await pushAllLocalScannedUidsToMongo();
    if (res.ok) {
      showStatus(t("mongoPushAllOk", { n: res.count, touched: res.touched ?? 0 }), "success");
    } else if (res.error === "perm") {
      showStatus(t("mongoPermDenied"), "error");
    } else if (res.error === "empty") {
      showStatus(t("mongoPushAllEmpty"), "warning");
    } else {
      showStatus(
        t("mongoPushAllFail", { detail: res.detail || res.error || "?" }),
        "error"
      );
    }
  });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  if (!/facebook\.com/i.test(tab.url || "")) {
    showStatus(t("needFacebook"), "warning");
    D.scanBtn.disabled       = true;
    D.autoScrollBtn.disabled = true;
    D.scanMetaBar?.classList.add("hidden");
    D.pageInfo?.classList.add("page-info--disconnected");
    D.pageInfo?.classList.remove("page-info--connected");
    return;
  }

  S.currentTabId = tab.id;
  D.pageInfo.textContent = tab.title || tab.url;
  D.pageInfo?.classList.remove("page-info--disconnected");
  D.pageInfo?.classList.add("page-info--connected");

  await doScan(tab.id);

  S.pollTimer = setInterval(() => {
    if (!S.isScrolling) doScan(S.currentTabId, true);
  }, 2000);

  D.localeVi?.addEventListener("click", async () => {
    S.locale = "vi";
    await chrome.storage.local.set({ [window.FB_UID_I18N.STORAGE_KEY]: "vi" });
    updateLocaleButtons();
    applyStaticI18n();
    renderAll();
    renderReactionStats(S.lastStats);
    renderKeywordPostLinksPanel(S.lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    if (S.lastScanContext.scanMeta) updateScanMetaBar(S.lastScanContext.scanMeta);
  });
  D.localeEn?.addEventListener("click", async () => {
    S.locale = "en";
    await chrome.storage.local.set({ [window.FB_UID_I18N.STORAGE_KEY]: "en" });
    updateLocaleButtons();
    applyStaticI18n();
    renderAll();
    renderReactionStats(S.lastStats);
    renderKeywordPostLinksPanel(S.lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    if (S.lastScanContext.scanMeta) updateScanMetaBar(S.lastScanContext.scanMeta);
  });

  D.excludeSelfUidCb?.addEventListener("change", () => renderAll());

  D.hideScannedDupesCb?.addEventListener("change", async () => {
    await chrome.storage.local.set({
      [SCANNED_HIDE_PREF_KEY]: !!D.hideScannedDupesCb.checked,
    });
    renderAll();
  });
  D.clearScannedDbBtn?.addEventListener("click", async () => {
    if (!confirm(t("scannedDbClearConfirm"))) return;
    await clearScannedDatabase();
  });
  D.viewScannedArchiveBtn?.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/scanned-archive/scanned-archive.html") });
  });

  D.importJsonBtn?.addEventListener("click", () => D.importJsonInput?.click());
  D.importJsonInput?.addEventListener("change", onImportJsonFile);

  D.tableWrapper.querySelector("thead")?.addEventListener("click", (e) => {
    const th = e.target.closest("th.th-sort");
    if (!th || !th.dataset.sort) return;
    const sk = th.dataset.sort;
    if (S.tableSort.key === sk) S.tableSort.dir = S.tableSort.dir === "asc" ? "desc" : "asc";
    else {
      S.tableSort.key = sk;
      S.tableSort.dir = "asc";
    }
    updateSortHeaders();
    renderAll();
  });
})();

function updateLocaleButtons() {
  D.localeVi?.classList.toggle("active", S.locale === "vi");
  D.localeEn?.classList.toggle("active", S.locale === "en");
}

function applyStaticI18n() {
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const phKey = el.getAttribute("data-i18n-placeholder");
    if (!phKey) return;
    const prefix = el.id === "D.filterInput" ? "🔍 " : "";
    el.placeholder = prefix + t(phKey);
  });
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (k) el.textContent = t(k);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    if (k) el.title = t(k);
  });
  if (D.scanBtn) D.scanBtn.title = t("scanBtnTitle");
  if (D.autoScrollBtn) D.autoScrollBtn.title = t("autoScrollBtnTitle");
  if (D.importJsonBtn) {
    D.importJsonBtn.innerHTML = "&#128229; " + t("importJson");
    D.importJsonBtn.title = t("importJsonTitle");
  }
  if (D.clearBtn) D.clearBtn.title = t("clearTitle");
  if (!S.isScrolling) D.scrollText.textContent = t("scrollStart");
  if (!D.scanBtn?.disabled) D.scanText.textContent = t("scan");
}

function updateSortHeaders() {
  document.querySelectorAll("thead th.th-sort").forEach((th) => {
    th.classList.remove("sorted-asc", "sorted-desc");
    if (S.tableSort.key && th.dataset.sort === S.tableSort.key) {
      th.classList.add(S.tableSort.dir === "asc" ? "sorted-asc" : "sorted-desc");
    }
  });
}

function parseImportPayload(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("parse");
  }
  if (data.schema !== "fb_uid_export@v1" || !Array.isArray(data.records)) {
    throw new Error("schema");
  }
  return data.records;
}

async function onImportJsonFile() {
  const file = D.importJsonInput?.files?.[0];
  if (D.importJsonInput) D.importJsonInput.value = "";
  if (!file || !S.currentTabId) return;
  try {
    const text = await file.text();
    const records = parseImportPayload(text);
    const res = await chrome.tabs.sendMessage(S.currentTabId, { action: "importUsers", records });
    if (!res?.ok) throw new Error("send");
    for (const rec of records) {
      if (!Array.isArray(rec.tags) || !rec.id) continue;
      const id = String(rec.id);
      if (!S.userTags[id]) S.userTags[id] = [];
      rec.tags.forEach((tag) => {
        if (tag && !S.userTags[id].includes(tag)) S.userTags[id].push(tag);
      });
    }
    await saveTags();
    await doScan(S.currentTabId, true);
    showStatus(t("importOk", { a: res.added, m: res.merged, s: res.skipped }), "success");
  } catch (e) {
    const msg = e?.message === "schema" ? t("importBad") : t("importReadErr");
    showStatus(msg, "error");
  }
}

window.addEventListener("unload", () => {
  clearInterval(S.pollTimer);
  if (S.isScrolling && S.currentTabId) {
    chrome.tabs.sendMessage(S.currentTabId, { action: "stopScroll" }).catch(() => {});
  }
});

// ── Auto-scroll ───────────────────────────────────────────────────────────────
D.autoScrollBtn.addEventListener("click", async () => {
  if (!S.currentTabId) return;
  if (S.isScrolling) {
    await chrome.tabs.sendMessage(S.currentTabId, { action: "stopScroll" }).catch(() => {});
    setScrollingUI(false);
    updateProgress(100);
    setTimeout(() => D.progressWrap.classList.add("hidden"), 1000);
    showStatus(t("scrollStopped"), "info");
  } else {
    setScrollingUI(true);
    D.progressWrap.classList.remove("hidden");
    updateProgress(0);
    showStatus(t("scrollActive"), "info");
    await chrome.tabs.sendMessage(S.currentTabId, { action: "startScroll" }).catch(() => {
      showStatus(t("scrollConnErr"), "error");
      setScrollingUI(false);
    });
  }
});

// ── Quét thủ công ─────────────────────────────────────────────────────────────
D.scanBtn.addEventListener("click", async () => {
  if (S.currentTabId) await doScan(S.currentTabId);
});

// ── Xóa dữ liệu ──────────────────────────────────────────────────────────────
D.clearBtn.addEventListener("click", async () => {
  if (S.currentTabId) {
    await chrome.tabs.sendMessage(S.currentTabId, { action: "clear" }).catch(() => {});
  }
  S.allUsers = []; S.filtered = []; S.selectedUids.clear(); S.reactionFilter = null;
  S.lastActiveKeywordsPosts = [];
  S.lastActiveNegativeKeywordsPosts = [];
  S.lastActiveKeywordsComments = [];
  S.lastActiveNegativeKeywordsComments = [];
  S.lastKeywordPostLinks = [];
  S.lastKeywordCommentUids = [];
  S.lastPostCommentRows = [];
  renderKeywordPostLinksPanel([]);
  renderKeywordCommentUidsPanel();
  if (D.keywordInputPosts) D.keywordInputPosts.value = "";
  if (D.postUrlCommentInput) D.postUrlCommentInput.value = "";
  if (D.keywordInputComments) D.keywordInputComments.value = "";
  if (D.negativeKeywordInputComments) D.negativeKeywordInputComments.value = "";
  if (D.keywordStatusPosts) D.keywordStatusPosts.classList.add("hidden");
  if (D.keywordStatusComments) D.keywordStatusComments.classList.add("hidden");
  if (D.onlyNumericUidCb) D.onlyNumericUidCb.checked = false;
  S.lastScanContext = { ...S.lastScanContext, scanMeta: null, keywordScanMode: "" };
  updateScanMetaBar(null);
  renderAll();
  renderReactionStats({});
  showStatus(t("cleared"), "info");
});

// ── Tabs ──────────────────────────────────────────────────────────────────────
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    S.activeTab = btn.dataset.tab;
    renderAll();
  });
});

// ── Filter input ──────────────────────────────────────────────────────────────
let filterDebounceTimer = null;
D.filterInput.addEventListener("input", () => {
  clearTimeout(filterDebounceTimer);
  filterDebounceTimer = setTimeout(() => {
    filterDebounceTimer = null;
    renderAll();
  }, 160);
});
D.filterInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    D.filterInput.value = "";
    clearTimeout(filterDebounceTimer);
    filterDebounceTimer = null;
    renderAll();
  }
});
D.onlyNumericUidCb?.addEventListener("change", renderAll);

// ── Select all (button in filter row) ────────────────────────────────────────
D.selectAllBtn.addEventListener("click", () => {
  const allSelected = S.filtered.every(u => S.selectedUids.has(u.id));
  if (allSelected) {
    S.filtered.forEach(u => S.selectedUids.delete(u.id));
    D.selectAllBtn.textContent = "☐";
    D.checkAllBox.checked = false;
  } else {
    S.filtered.forEach(u => S.selectedUids.add(u.id));
    D.selectAllBtn.textContent = "☑";
    D.checkAllBox.checked = true;
  }
  renderAll();
});

// ── Check all (thead checkbox) ────────────────────────────────────────────────
D.checkAllBox.addEventListener("change", () => {
  if (D.checkAllBox.checked) {
    S.filtered.forEach(u => S.selectedUids.add(u.id));
    D.selectAllBtn.textContent = "☑";
  } else {
    S.filtered.forEach(u => S.selectedUids.delete(u.id));
    D.selectAllBtn.textContent = "☐";
  }
  renderAll();
});

// ── Table click delegation ────────────────────────────────────────────────────
D.resultsBody.addEventListener("click", (e) => {
  // Copy button
  const copyBtn = e.target.closest(".copy-btn");
  if (copyBtn) { flashCopy(copyBtn, copyBtn.dataset.uid, "✓"); return; }

  if (e.target.closest("a.uid-profile-link")) return;

  // UID cell click → copy (khi không bấm vào link profile)
  const td = e.target.closest(".uid-cell");
  if (td) { flashCopy(td, td.dataset.uid); return; }

  // Checkbox
  const cb = e.target.closest(".row-cb");
  if (cb) {
    const uid = cb.dataset.uid;
    if (cb.checked) S.selectedUids.add(uid);
    else            S.selectedUids.delete(uid);
    updateSelectionUI();
    return;
  }

  // Tag cell → open dropdown
  const tagCell = e.target.closest(".tag-cell");
  if (tagCell) {
    const uid = tagCell.dataset.uid;
    openTagDropdown(uid, tagCell);
    return;
  }
});

function flashCopy(el, text, label = "✓ Copy!") {
  navigator.clipboard.writeText(text).then(() => {
    const origHtml = el.innerHTML;
    el.textContent = label;
    setTimeout(() => {
      el.innerHTML = origHtml;
    }, 900);
  });
}

// ── Copy all ─────────────────────────────────────────────────────────────────
D.copyAllBtn.addEventListener("click", () => {
  const list = S.selectedUids.size > 0
    ? S.filtered.filter(u => S.selectedUids.has(u.id))
    : S.filtered;
  const text = list.map(u => u.id).join("\n");
  navigator.clipboard.writeText(text).then(() => {
    const orig = D.copyAllBtn.innerHTML;
    D.copyAllBtn.textContent = `✓ Đã copy ${list.length}`;
    setTimeout(() => (D.copyAllBtn.innerHTML = orig), 1500);
  });
});

// ── Export CSV (CRM-friendly: thêm score / lead / source) ────────────────────
D.exportCsvBtn.addEventListener("click", () => {
  const list = exportList();
  if (!list.length) return;
  const bom = "\uFEFF";
  const header = "STT,UID,Tên,Loại,Reaction,Nhãn,URL Profile,Score,Lead,Source,All Sources,Source Page,Context,First Seen,Last Seen,KeywordPosts,KeywordSnippets";
  const rows = list.map((u, i) => {
    const name        = (u.name || "").replace(/"/g, '""');
    const type        = u.verified ? "UID" : "Username";
    const reaction    = u.reaction || "ALL";
    const tags        = (S.userTags[u.id] || []).join("|");
    const url         = (u.url || "").replace(/"/g, '""');
    const score       = u.score != null ? String(u.score) : "";
    const lead        = (u.leadStatus || "").replace(/"/g, '""');
    const source      = (u.source || "").replace(/"/g, '""');
    const allSources  = (Array.isArray(u.sourcesSeen) ? u.sourcesSeen : []).join("|").replace(/"/g, '""');
    const srcPage     = (u.scannedFromUrl || "").replace(/"/g, '""');
    const ctx         = (u.scannedFromContext || "").replace(/"/g, '""');
    const firstSeen   = u.firstSeenAt ? new Date(u.firstSeenAt).toISOString() : "";
    const lastSeen    = u.lastSeenAt  ? new Date(u.lastSeenAt).toISOString()  : "";
    const kwPosts     = JSON.stringify(u.keywordPostHits || []).replace(/"/g, '""');
    const kwSnip      = (u.keywordCommentSnippets || []).join(" | ").replace(/"/g, '""').slice(0, 4000);
    return `${i+1},${u.id},"${name}",${type},${reaction},"${tags}","${url}",${score},"${lead}","${source}","${allSources}","${srcPage}","${ctx}","${firstSeen}","${lastSeen}","${kwPosts}","${kwSnip}"`;
  });
  downloadFile(bom + [header, ...rows].join("\n"), `fb_uid_${Date.now()}.csv`, "text/csv");
});

// ── Export JSON (pipeline / automation — schema ổn định) ────────────────────
function buildPipelineExport() {
  const manifest = chrome.runtime.getManifest();
  const list = exportList().map((u) => ({
    id: u.id,
    name: u.name || "",
    verified: !!u.verified,
    url: u.url || "",
    reaction: u.reaction || "ALL",
    score: u.score ?? null,
    leadStatus: u.leadStatus || null,
    source: u.source || null,
    sourcesSeen: Array.isArray(u.sourcesSeen) && u.sourcesSeen.length ? u.sourcesSeen : undefined,
    avatar: u.avatar || null,
    tags: [...(S.userTags[u.id] || [])],
    firstSeenAt: u.firstSeenAt ? new Date(u.firstSeenAt).toISOString() : null,
    lastSeenAt: u.lastSeenAt   ? new Date(u.lastSeenAt).toISOString()  : null,
    scannedFromUrl: u.scannedFromUrl || null,
    scannedFromUrls: Array.isArray(u.scannedFromUrls) && u.scannedFromUrls.length ? u.scannedFromUrls : undefined,
    scannedFromContext: u.scannedFromContext || null,
    scannedFromName: u.scannedFromName || null,
    keywordPostHits: u.keywordPostHits?.length ? u.keywordPostHits : undefined,
    keywordCommentSnippets: u.keywordCommentSnippets?.length ? u.keywordCommentSnippets : undefined,
  }));
  const sm = S.lastScanContext.scanMeta;
  return {
    schema: "fb_uid_export@v1",
    exportedAt: new Date().toISOString(),
    extension: { name: manifest.name, version: manifest.version },
    sourcePage: {
      url: S.lastScanContext.url || "",
      title: S.lastScanContext.title || "",
      pageType: S.lastScanContext.pageType || "",
      pageContext: S.lastScanContext.pageContext || "",
      keywordScanMode: S.lastScanContext.keywordScanMode || "",
      activeKeywordsPosts: S.lastActiveKeywordsPosts.length ? S.lastActiveKeywordsPosts : undefined,
      activeNegativeKeywordsPosts: S.lastActiveNegativeKeywordsPosts.length
        ? S.lastActiveNegativeKeywordsPosts
        : undefined,
      activeKeywordsComments: S.lastActiveKeywordsComments.length
        ? S.lastActiveKeywordsComments
        : undefined,
      activeNegativeKeywordsComments: S.lastActiveNegativeKeywordsComments.length
        ? S.lastActiveNegativeKeywordsComments
        : undefined,
    },
    scan: sm
      ? {
          fullScanAt: sm.fullScanAt ? new Date(sm.fullScanAt).toISOString() : null,
          lastPass: sm.lastPass || null,
          scannerVersion: sm.scannerVersion || null,
          pageContext: sm.pageContext || null,
          keywordScanMode: sm.keywordScanMode || null,
          anchorCount: sm.anchorCount ?? null,
          keywordMatchesLast: sm.keywordMatchesLast ?? null,
          negativeKeywordCount:
            S.lastActiveNegativeKeywordsPosts.length + S.lastActiveNegativeKeywordsComments.length,
        }
      : null,
    keywordPostLinks: S.lastKeywordPostLinks.length ? S.lastKeywordPostLinks : undefined,
    keywordCommentUids: S.lastKeywordCommentUids.length ? S.lastKeywordCommentUids : undefined,
    postCommentRows: S.lastPostCommentRows.length ? S.lastPostCommentRows : undefined,
    recordCount: list.length,
    records: list,
  };
}

D.exportJsonBtn.addEventListener("click", () => {
  const list = exportList();
  if (!list.length) return;
  const payload = buildPipelineExport();
  downloadFile(
    JSON.stringify(payload, null, 2),
    `fb_uid_export_${Date.now()}.json`,
    "application/json;charset=utf-8"
  );
});

// ── Export Ads (Custom Audience) ──────────────────────────────────────────────
D.exportAdsBtn.addEventListener("click", () => {
  const list = exportList().filter(u => u.verified);
  if (!list.length) {
    showStatus("Không có UID số nào để xuất. Custom Audience yêu cầu UID dạng số.", "warning");
    return;
  }
  const content = "uid\n" + list.map(u => u.id).join("\n");
  downloadFile(content, `fb_custom_audience_${Date.now()}.csv`, "text/csv");
  showStatus(`Đã xuất ${list.length} UID cho Facebook Custom Audience.`, "success");
});

// ── Export TXT ────────────────────────────────────────────────────────────────
D.exportTxtBtn.addEventListener("click", () => {
  const list = exportList();
  if (!list.length) return;
  downloadFile(list.map(u => u.id).join("\n"), `fb_uid_${Date.now()}.txt`, "text/plain");
});

// ── Mở nhiều profile ──────────────────────────────────────────────────────────
D.openProfilesBtn.addEventListener("click", async () => {
  const list = S.selectedUids.size > 0
    ? S.filtered.filter(u => S.selectedUids.has(u.id))
    : S.filtered;

  if (!list.length) { showStatus("Không có UID nào để mở.", "warning"); return; }

  const MAX = 20;
  const toOpen = list.slice(0, MAX);

  if (list.length > MAX) {
    showStatus(`Chỉ mở tối đa ${MAX} profile. Đang mở ${MAX} đầu tiên...`, "warning");
  } else {
    showStatus(`Đang mở ${toOpen.length} profile...`, "info");
  }

  for (const u of toOpen) {
    const url = u.url || (u.verified
      ? `https://www.facebook.com/profile.php?id=${u.id}`
      : `https://www.facebook.com/${u.id}`);
    await chrome.tabs.create({ url, active: false });
    await new Promise(r => setTimeout(r, 150)); // nhẹ tránh rate-limit
  }

  showStatus(`Đã mở ${toOpen.length} profile trong tab mới.`, "success");
});

// ── Lưu phiên ────────────────────────────────────────────────────────────────
D.saveBtn.addEventListener("click", async () => {
  if (!S.allUsers.length) return;
  const now  = new Date();
  const date = now.toLocaleDateString("vi-VN") + " " + now.toLocaleTimeString("vi-VN", { hour:"2-digit", minute:"2-digit" });
  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  const session = {
    id:        now.getTime(),
    date,
    url:       tab?.url   || "",
    title:     tab?.title || "Facebook",
    pageType:  D.pageTypeBar.classList.contains("hidden") ? "other" : (D.pageTypeLabel.textContent || "other"),
    count:     S.allUsers.length,
    uidCount:  S.allUsers.filter(u => u.verified).length,
    slugCount: S.allUsers.filter(u => !u.verified).length,
    users:     S.allUsers.map(u => ({ id:u.id, name:u.name, verified:u.verified, url:u.url||"" })),
  };
  const data     = await chrome.storage.local.get(STORAGE_KEY);
  const sessions = data[STORAGE_KEY] || [];
  sessions.unshift(session);
  await chrome.storage.local.set({ [STORAGE_KEY]: sessions });
  const orig = D.saveBtn.innerHTML;
  D.saveBtn.innerHTML = "✓ Đã lưu!";
  D.saveBtn.disabled  = true;
  setTimeout(() => { D.saveBtn.innerHTML = orig; D.saveBtn.disabled = false; }, 2000);
});

// ── Lịch sử ──────────────────────────────────────────────────────────────────
D.historyBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("pages/history/history.html") });
});

// ── Tag dropdown ──────────────────────────────────────────────────────────────
function allTagNames() {
  return [...PREDEFINED_TAGS.map(t => t.name), ...S.customTags];
}

function openTagDropdown(uid, anchorEl) {
  if (S.tagTargetUid === uid && !D.tagDropdown.classList.contains("hidden")) {
    closeTagDropdown(); return;
  }
  S.tagTargetUid = uid;
  renderTagList(uid);
  D.tagDropdown.classList.remove("hidden");
  D.tagInput.value = "";

  // Position near the anchor
  const rect = anchorEl.getBoundingClientRect();
  D.tagDropdown.style.left = Math.min(rect.left, window.innerWidth - 200) + "px";
  D.tagDropdown.style.top  = (rect.bottom + 4) + "px";
}

function closeTagDropdown() {
  D.tagDropdown.classList.add("hidden");
  S.tagTargetUid = null;
}

function renderTagList(uid) {
  D.tagList.innerHTML = "";
  const tags = S.userTags[uid] || [];
  allTagNames().forEach(name => {
    const isSelected = tags.includes(name);
    const cls = tagClass(name);
    const item = document.createElement("div");
    item.className = `tag-item ${cls}${isSelected ? " selected" : ""}`;
    item.textContent = name;
    item.addEventListener("click", () => toggleTag(uid, name, item));
    D.tagList.appendChild(item);
  });
}

function toggleTag(uid, name, itemEl) {
  if (!S.userTags[uid]) S.userTags[uid] = [];
  const idx = S.userTags[uid].indexOf(name);
  if (idx >= 0) {
    S.userTags[uid].splice(idx, 1);
    itemEl.classList.remove("selected");
  } else {
    S.userTags[uid].push(name);
    itemEl.classList.add("selected");
  }
  saveTags();
  refreshTagCellFor(uid);
}

function refreshTagCellFor(uid) {
  const cell = D.resultsBody.querySelector(`.tag-cell[data-uid="${CSS.escape(uid)}"]`);
  if (!cell) return;
  cell.innerHTML = buildTagBadges(uid);
}

function buildTagBadges(uid) {
  const tags = S.userTags[uid] || [];
  if (!tags.length) return `<span style="color:#bbb;font-size:11px">＋ Nhãn</span>`;
  return `<div class="tag-badges">${tags.map(t =>
    `<span class="tag-badge ${tagClass(t)}">${escHtml(t)}</span>`
  ).join("")}</div>`;
}

/** One data row for the results table (used by sync and chunked render). */
function createUserTableRow(u) {
  const tr = document.createElement("tr");
  if (S.selectedUids.has(u.id)) tr.classList.add("checked");
  const avatarEl = u.avatar
    ? `<img class="avatar" src="${escHtml(u.avatar)}" alt="" loading="lazy" onerror="this.style.display='none'">`
    : `<div class="avatar-ph">👤</div>`;
  const reactionEmoji = REACTION_EMOJI[u.reaction] || "";
  const scoreCell =
    u.score != null ? escHtml(String(u.score)) : "<span style='color:#bbb'>—</span>";
  const profileUrl = facebookProfileUrlForUserRecord(u);
  const uidInner = profileUrl
    ? `<a class="uid-profile-link" href="${escHtml(profileUrl)}" target="_blank" rel="noopener noreferrer" data-uid="${escHtml(u.id)}">${escHtml(u.id)}</a>`
    : escHtml(u.id);
  tr.innerHTML = `
      <td><input type="checkbox" class="row-cb" data-uid="${escHtml(u.id)}"${S.selectedUids.has(u.id) ? " checked" : ""}></td>
      <td>${avatarEl}</td>
      <td class="uid-cell" data-uid="${escHtml(u.id)}" title="Bấm UID mở profile · click vùng trống để copy">${uidInner}</td>
      <td class="name-cell" title="${escHtml(u.name || "")}">${escHtml(u.name) || "<em style='color:#bbb'>—</em>"}</td>
      <td class="reaction-cell" title="${u.reaction || ""}">${reactionEmoji}</td>
      <td class="score-cell">${scoreCell}</td>
      <td class="keyword-post-cell">${formatKeywordPostCell(u)}</td>
      <td class="tag-cell" data-uid="${escHtml(u.id)}">${buildTagBadges(u.id)}</td>
      <td class="copy-cell"><button type="button" class="copy-btn" data-uid="${escHtml(u.id)}" title="Copy">📋</button></td>
    `;
  return tr;
}

// Add new custom tag
D.tagAddBtn.addEventListener("click", addCustomTag);
D.tagInput.addEventListener("keydown", e => { if (e.key === "Enter") addCustomTag(); });

function addCustomTag() {
  const name = D.tagInput.value.trim();
  if (!name || allTagNames().includes(name)) { D.tagInput.value = ""; return; }
  S.customTags.push(name);
  saveTags();
  D.tagInput.value = "";
  if (S.tagTargetUid) renderTagList(S.tagTargetUid);
}

// Close dropdown on outside click
document.addEventListener("click", (e) => {
  if (!D.tagDropdown.contains(e.target) && !e.target.closest(".tag-cell")) {
    closeTagDropdown();
  }
});

// ── Reaction stats bar ────────────────────────────────────────────────────────
function renderReactionStats(stats) {
  S.lastStats = stats || {};
  const types = Object.entries(S.lastStats).filter(([k, v]) => k !== "ALL" && v > 0);
  if (!types.length) { D.reactionStats.classList.add("hidden"); return; }
  D.reactionStats.classList.remove("hidden");
  D.reactionStats.innerHTML = "";

  // "Tất cả" chip
  const allItem = document.createElement("div");
  allItem.className = `reaction-stat-item${S.reactionFilter === null ? " active" : ""}`;
  allItem.innerHTML = `<span class="r-emoji">${REACTION_EMOJI.ALL}</span><span class="r-count">${t("reactionAll")}</span>`;
  allItem.addEventListener("click", () => { S.reactionFilter = null; renderReactionStats(S.lastStats); renderAll(); });
  D.reactionStats.appendChild(allItem);

  types.sort((a, b) => b[1] - a[1]);
  types.forEach(([key, count]) => {
    const item = document.createElement("div");
    item.className = `reaction-stat-item${S.reactionFilter === key ? " active" : ""}`;
    item.innerHTML = `<span class="r-emoji">${REACTION_EMOJI[key] || "❓"}</span><span class="r-count">${count}</span>`;
    item.addEventListener("click", () => {
      S.reactionFilter = (S.reactionFilter === key) ? null : key;
      renderReactionStats(S.lastStats);
      renderAll();
    });
    D.reactionStats.appendChild(item);
  });
}

// ── Scan function ─────────────────────────────────────────────────────────────
async function doScan(tabId, silent = false) {
  if (!silent) setScanLoading(true);
  try {
    const res = await chrome.tabs.sendMessage(tabId, { action: "getResults" });
    const prev = S.allUsers.length;
    S.allUsers = res.users || [];
    S.lastActiveKeywordsPosts = Array.isArray(res.activeKeywordsPosts) ? res.activeKeywordsPosts : [];
    S.lastActiveNegativeKeywordsPosts = Array.isArray(res.activeNegativeKeywordsPosts)
      ? res.activeNegativeKeywordsPosts
      : [];
    S.lastActiveKeywordsComments = Array.isArray(res.activeKeywordsComments)
      ? res.activeKeywordsComments
      : [];
    S.lastActiveNegativeKeywordsComments = Array.isArray(res.activeNegativeKeywordsComments)
      ? res.activeNegativeKeywordsComments
      : [];
    S.myFacebookUid = res.myUid || null;
    S.lastScanContext = {
      url: res.url || "",
      title: res.title || "",
      pageType: res.pageType || "",
      pageContext: res.pageContext || "",
      keywordScanMode: res.keywordScanMode || "",
      scanMeta: res.scanMeta || null,
    };
    S.lastKeywordPostLinks = Array.isArray(res.keywordPostLinks) ? res.keywordPostLinks : [];
    S.lastKeywordCommentUids = Array.isArray(res.keywordCommentUids) ? res.keywordCommentUids : [];
    S.lastPostCommentRows = Array.isArray(res.postCommentRows) ? res.postCommentRows : [];
    renderKeywordPostLinksPanel(S.lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    updateScanMetaBar(res.scanMeta);

    if (res.hasDialog) {
      D.pageTypeIcon.textContent  = "😍";
      D.pageTypeLabel.textContent = t("scanningDialog", { label: res.dialogLabel || "Reaction" });
      D.pageTypeBar.classList.remove("hidden");
    } else if (res.pageType && res.pageType !== "other") {
      const info = PAGE_TYPE_INFO[res.pageType];
      if (info) {
        D.pageTypeIcon.textContent  = info.icon;
        D.pageTypeLabel.textContent = pageTypeI18n(res.pageType);
        D.pageTypeBar.classList.remove("hidden");
      }
    }

    if (res.scrolling !== undefined) setScrollingUI(res.scrolling);
    if (res.stats) renderReactionStats(res.stats);

    renderAll();
    schedulePersistScannedFromResults();

    if (!silent) {
      if (S.allUsers.length === 0) {
        const anc = res.scanMeta && typeof res.scanMeta.anchorCount === "number"
          ? res.scanMeta.anchorCount
          : null;
        if (anc !== null && anc <= 8) {
          showStatus(t("noUidFoundLowAnchors", { n: anc }), "warning");
        } else {
          showStatus(t("noUidFound"), "warning");
        }
      } else {
        showStatus(t("foundN", { n: S.allUsers.length }), "success");
      }
    } else if (S.allUsers.length > prev) {
      showStatus(t("foundUpdating", { n: S.allUsers.length }), "success");
    }
  } catch {
    if (!silent) {
      showStatus(t("csError"), "error");
    }
  } finally {
    if (!silent) setScanLoading(false);
  }
}

/** Reload state after full backup import or external storage changes. */
async function rehydrateFromStorageAfterImport() {
  await loadTags();
  await loadScannedDbSnapshot();
  await refreshScannedDiskCountBadge();
  const hidePref = await chrome.storage.local.get(SCANNED_HIDE_PREF_KEY);
  if (D.hideScannedDupesCb) {
    D.hideScannedDupesCb.checked = hidePref[SCANNED_HIDE_PREF_KEY] !== false;
  }
  const locData = await chrome.storage.local.get(window.FB_UID_I18N.STORAGE_KEY);
  S.locale = locData[window.FB_UID_I18N.STORAGE_KEY] === "en" ? "en" : "vi";
  updateLocaleButtons();
  applyStaticI18n();
  await loadMongoSyncForm();
  if (S.currentTabId) await doScan(S.currentTabId, true);
  else renderAll();
}

function userHasMessagedTag(uid) {
  return (S.userTags[uid] || []).includes(MESSAGED_TAG_NAME);
}

// ── Render bảng ──────────────────────────────────────────────────────────────
function renderAll() {
  const q = D.filterInput.value.trim().toLowerCase();

  let base = S.allUsers;
  if (S.activeTab === "uid")    base = S.allUsers.filter(u => u.verified);
  if (S.activeTab === "slug")   base = S.allUsers.filter(u => !u.verified);
  if (S.activeTab === "tagged") base = S.allUsers.filter(u => (S.userTags[u.id] || []).length > 0);
  if (S.activeTab === "not_messaged") {
    base = S.allUsers.filter((u) => !userHasMessagedTag(u.id));
  }

  // Chỉ giữ UID số (profile) — bỏ dòng @username
  if (D.onlyNumericUidCb?.checked) base = base.filter((u) => u.verified);

  if (D.excludeSelfUidCb?.checked && S.myFacebookUid) {
    base = base.filter((u) => !(u.verified && String(u.id) === String(S.myFacebookUid)));
  }

  if (D.hideScannedDupesCb?.checked && S.scannedDbSnapshot && Object.keys(S.scannedDbSnapshot).length) {
    base = base.filter((u) => !S.scannedDbSnapshot[u.id]);
  }

  // Reaction filter
  if (S.reactionFilter) base = base.filter(u => u.reaction === S.reactionFilter);

  // Text filter
  S.filtered = q
    ? base.filter(u => {
        const tagStr = (S.userTags[u.id] || []).join(" ").toLowerCase();
        const hitStr = (u.keywordPostHits || [])
          .map((h) => `${h.url || ""} ${h.title || ""} ${h.preview || ""}`)
          .join(" ")
          .toLowerCase();
        const snipStr = (u.keywordCommentSnippets || []).join(" ").toLowerCase();
        return u.id.includes(q) || (u.name || "").toLowerCase().includes(q) || tagStr.includes(q)
          || hitStr.includes(q) || snipStr.includes(q);
      })
    : [...base];

  if (S.tableSort.key) {
    const dir = S.tableSort.dir === "asc" ? 1 : -1;
    const sk = S.tableSort.key;
    S.filtered.sort((a, b) => {
      if (sk === "score") {
        return dir * ((a.score ?? 0) - (b.score ?? 0));
      }
      if (sk === "reaction") {
        return dir * String(a.reaction || "").localeCompare(String(b.reaction || ""));
      }
      if (sk === "name") {
        return dir * String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });
      }
      return dir * String(a.id || "").localeCompare(String(b.id || ""), undefined, { numeric: true });
    });
  }

  // Tab counts — single pass
  let nUid = 0, nTagged = 0, nNotMessaged = 0;
  for (const u of S.allUsers) {
    if (u.verified) nUid++;
    if ((S.userTags[u.id] || []).length > 0) nTagged++;
    if (!userHasMessagedTag(u.id)) nNotMessaged++;
  }
  const nSlug = S.allUsers.length - nUid;
  D.cntAll.textContent    = S.allUsers.length;
  D.cntUid.textContent    = nUid;
  D.cntSlug.textContent   = nSlug;
  D.cntTagged.textContent = nTagged;
  if (D.cntNotMessaged) D.cntNotMessaged.textContent = nNotMessaged;

  // Show/hide sections
  D.guide.classList.toggle("hidden", S.allUsers.length > 0);
  D.statsBar.classList.toggle("hidden", S.allUsers.length === 0);
  D.tableWrapper.classList.toggle("hidden", S.filtered.length === 0);

  D.clearBtn.disabled        = S.allUsers.length === 0;
  D.exportCsvBtn.disabled    = S.filtered.length === 0;
  if (D.exportJsonBtn) D.exportJsonBtn.disabled = S.filtered.length === 0;
  D.exportAdsBtn.disabled    = !S.filtered.some((u) => u.verified);
  D.exportTxtBtn.disabled    = S.filtered.length === 0;
  D.copyAllBtn.disabled      = S.filtered.length === 0;
  D.openProfilesBtn.disabled = S.filtered.length === 0;
  D.saveBtn.disabled         = S.allUsers.length === 0;
  // Enrich chỉ hoạt động khi có UID số
  D.enrichBtn.disabled = !S.allUsers.some(u => u.verified);

  if (D.excludeSelfUidCb) {
    D.excludeSelfUidCb.disabled = !S.myFacebookUid;
    if (!S.myFacebookUid) D.excludeSelfUidCb.checked = false;
  }

  // Sync checkAll checkbox
  const anySelected = S.filtered.some(u => S.selectedUids.has(u.id));
  const allSelected = S.filtered.length > 0 && S.filtered.every(u => S.selectedUids.has(u.id));
  D.checkAllBox.checked       = allSelected;
  D.checkAllBox.indeterminate = anySelected && !allSelected;
  D.selectAllBtn.textContent  = allSelected ? "☑" : "☐";

  // Update open profiles / copy button labels
  const selCount = S.selectedUids.size;
  D.openProfilesBtn.innerHTML = selCount > 0
    ? `🔗 Mở ${selCount} profile`
    : `🔗 Mở profile`;

  const rows = S.filtered;
  const n = rows.length;
  renderAllGeneration += 1;
  const gen = renderAllGeneration;

  if (n === 0) {
    D.tableWrapper.classList.remove("table-wrapper--rendering");
    D.resultsBody.replaceChildren();
    updateSortHeaders();
    updateBadgeAfterRender();
    return;
  }

  if (n <= RENDER_TABLE_RAF_THRESHOLD) {
    const frag = document.createDocumentFragment();
    for (const u of rows) frag.appendChild(createUserTableRow(u));
    D.resultsBody.replaceChildren(frag);
    D.tableWrapper.classList.remove("table-wrapper--rendering");
    updateSortHeaders();
    updateBadgeAfterRender();
    return;
  }

  D.tableWrapper.classList.add("table-wrapper--rendering");
  D.resultsBody.replaceChildren();
  const loading = document.createElement("tr");
  loading.className = "render-loading-row";
  loading.innerHTML = `<td colspan="9" class="render-loading-cell">${escHtml(t("renderingTableHint"))}</td>`;
  D.resultsBody.appendChild(loading);

  (async () => {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i += RENDER_TABLE_CHUNK) {
      if (gen !== renderAllGeneration) return;
      for (let j = i; j < Math.min(i + RENDER_TABLE_CHUNK, n); j++) {
        frag.appendChild(createUserTableRow(rows[j]));
      }
      if (i + RENDER_TABLE_CHUNK < n) {
        await new Promise((r) => requestAnimationFrame(r));
      }
    }
    if (gen !== renderAllGeneration) return;
    D.resultsBody.replaceChildren(frag);
    D.tableWrapper.classList.remove("table-wrapper--rendering");
    updateSortHeaders();
    updateBadgeAfterRender();
  })();
}

function updateBadgeAfterRender() {
  const count = D.hideScannedDupesCb?.checked ? S.filtered.length : S.allUsers.length;
  updateBadge(count);
}

function updateSelectionUI() {
  const selCount    = S.filtered.filter(u => S.selectedUids.has(u.id)).length;
  const allSel      = S.filtered.length > 0 && selCount === S.filtered.length;
  D.checkAllBox.checked       = allSel;
  D.checkAllBox.indeterminate = selCount > 0 && !allSel;
  D.selectAllBtn.textContent  = allSel ? "☑" : "☐";
  D.openProfilesBtn.innerHTML = S.selectedUids.size > 0
    ? `🔗 Mở ${S.selectedUids.size} profile`
    : `🔗 Mở profile`;
}

function exportList() {
  return S.selectedUids.size > 0
    ? S.filtered.filter(u => S.selectedUids.has(u.id))
    : S.filtered;
}

// ── UI helpers ────────────────────────────────────────────────────────────────
function formatScanMetaLine(scanMeta) {
  if (!scanMeta) return "";
  if (scanMeta.scanError) {
    const s = String(scanMeta.scanError);
    return s.length > 180 ? `${s.slice(0, 177)}…` : s;
  }
  if (!scanMeta.fullScanAt) return "";
  const locStr = S.locale === "en" ? "en-US" : "vi-VN";
  const timeStr = new Date(scanMeta.fullScanAt).toLocaleString(locStr);
  const ver = scanMeta.scannerVersion ?? "?";
  return t("scanMetaFmt", { time: timeStr, ver });
}

function formatDiagnosticsLine(scanMeta) {
  if (!scanMeta) return "";
  const parts = [];
  if (typeof scanMeta.anchorCount === "number")
    parts.push(t("diagLinks", { n: scanMeta.anchorCount }));
  if (typeof scanMeta.keywordMatchesLast === "number" && scanMeta.keywordMatchesLast > 0) {
    parts.push(t("diagKw", { n: scanMeta.keywordMatchesLast }));
  }
  if (scanMeta.negKeywordCount > 0) parts.push(t("diagNeg", { n: scanMeta.negKeywordCount }));
  if (scanMeta.pageContext) parts.push(`CTX ${scanMeta.pageContext}`);
  if (scanMeta.keywordScanMode) parts.push(t("diagScanMode", { m: scanMeta.keywordScanMode }));
  return parts.join(" · ");
}

function renderKeywordPostLinksPanel(links) {
  if (!D.keywordPostLinksPanel || !D.keywordPostLinksList || !D.keywordPostLinksTitle) return;
  const list = Array.isArray(links) ? links : [];
  if (!list.length) {
    D.keywordPostLinksPanel.classList.add("hidden");
    D.keywordPostLinksList.innerHTML = "";
    return;
  }
  D.keywordPostLinksTitle.textContent = t("keywordPostLinksTitleCount", { n: list.length });
  D.keywordPostLinksList.innerHTML = "";
  list.forEach((item) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const u = String(item.url || "");
    const display = u.length > 72 ? `${u.slice(0, 69)}…` : u;
    a.textContent = display;
    a.title = u;
    li.appendChild(a);
    if (item.preview) {
      const p = document.createElement("div");
      p.className = "kw-post-preview";
      p.textContent = String(item.preview).slice(0, 140) + (String(item.preview).length > 140 ? "…" : "");
      li.appendChild(p);
    }
    D.keywordPostLinksList.appendChild(li);
  });
  D.keywordPostLinksPanel.classList.remove("hidden");
}

function getCommentPanelDisplayRows() {
  if (S.lastPostCommentRows.length) {
    return S.lastPostCommentRows.map((r) => ({
      uid: r.uid,
      name: r.name || "",
      commentText: r.commentText || "",
    }));
  }
  return S.lastKeywordCommentUids.map((x) => ({
    uid: x.uid,
    name: x.name || "",
    commentText: x.snippet || "",
  }));
}

function renderKeywordCommentUidsPanel() {
  if (!D.keywordCommentUidsPanel || !D.keywordCommentUidsList || !D.keywordCommentUidsTitle) return;
  const list = getCommentPanelDisplayRows();
  if (!list.length) {
    D.keywordCommentUidsPanel.classList.add("hidden");
    D.keywordCommentUidsList.innerHTML = "";
    return;
  }
  const titleKey = S.lastPostCommentRows.length ? "postCommentRowsTitleCount" : "keywordCommentUidsTitleCount";
  D.keywordCommentUidsTitle.textContent = t(titleKey, { n: list.length });
  D.keywordCommentUidsList.innerHTML = "";
  list.forEach((row) => {
    const li = document.createElement("li");
    const uidSpan = document.createElement("span");
    uidSpan.className = "kw-comment-uid-id";
    uidSpan.textContent = String(row.uid || "");
    li.appendChild(uidSpan);
    if (row.name) {
      const nm = document.createElement("div");
      nm.className = "kw-post-preview";
      nm.textContent = String(row.name).slice(0, 120);
      li.appendChild(nm);
    }
    const body = String(row.commentText || "").trim();
    if (body) {
      const p = document.createElement("div");
      p.className = "kw-post-preview";
      p.textContent = body.length > 500 ? `${body.slice(0, 500)}…` : body;
      li.appendChild(p);
    }
    D.keywordCommentUidsList.appendChild(li);
  });
  D.keywordCommentUidsPanel.classList.remove("hidden");
}

function updateScanMetaBar(scanMeta) {
  if (!D.scanMetaBar || !D.scanMetaText) return;
  const line = formatScanMetaLine(scanMeta);
  const diag = formatDiagnosticsLine(scanMeta);
  D.scanMetaText.textContent = line;
  if (D.diagnosticsText) {
    D.diagnosticsText.textContent = diag;
    D.diagnosticsText.classList.toggle("hidden", !diag);
  }
  const show = !!(line || diag);
  D.scanMetaBar.classList.toggle("hidden", !show);
}

function setScanLoading(on) {
  D.scanBtn.disabled     = on;
  D.scanBtn.setAttribute("aria-busy", on ? "true" : "false");
  D.scanIcon.innerHTML   = on ? '<span class="spinner" aria-hidden="true"></span>' : "🔍";
  D.scanText.textContent = on ? t("scanLoading") : t("scan");
}

function setScrollingUI(on) {
  S.isScrolling = on;
  if (on) {
    D.scrollIcon.textContent = "⏹";
    D.scrollText.textContent = t("scrollStop");
    D.autoScrollBtn.classList.replace("btn-green", "btn-orange");
    D.autoScrollBtn.classList.add("pulsing");
  } else {
    D.scrollIcon.textContent = "▶";
    D.scrollText.textContent = t("scrollStart");
    D.autoScrollBtn.classList.replace("btn-orange", "btn-green");
    D.autoScrollBtn.classList.remove("pulsing");
  }
}

function updateProgress(pct) {
  D.progressBar.style.width  = pct + "%";
  D.progressText.textContent = pct + "%";
}

function updateBadge(count) {
  if (count > 0) {
    D.countBadge.textContent = count;
    D.countBadge.classList.remove("hidden");
    D.countBadge.classList.add("bump");
    setTimeout(() => D.countBadge.classList.remove("bump"), 300);
  } else {
    D.countBadge.classList.add("hidden");
  }
}

/** Hiển thị link bài + đoạn comment khớp keyword (dữ liệu từ content.js). */
function formatKeywordPostCell(u) {
  const hi = globalThis.FB_UID_HIGHLIGHT?.highlightKeywordsInText;
  const kwArr = [
    ...new Set([
      ...(S.lastActiveKeywordsPosts || []),
      ...(S.lastActiveKeywordsComments || []),
    ]),
  ];
  const hl = (txt) =>
    typeof hi === "function" ? hi(String(txt ?? ""), kwArr) : escHtml(String(txt ?? ""));

  const hits = u.keywordPostHits;
  const parts = [];
  if (hits && hits.length) {
    const nshow = Math.min(3, hits.length);
    for (let i = 0; i < nshow; i++) {
      const h = hits[i];
      const url = escHtml(h.url || "");
      const rawLabel = (h.title || "").trim() || String(h.url || "").slice(0, 44) || "Post";
      const label = escHtml(rawLabel);
      const pv = (h.preview || "").trim();
      const pvShort = pv.length > 80 ? `${pv.slice(0, 80)}…` : pv;
      const pesc = pv ? `<span class="kw-post-prev">${hl(pvShort)}</span>` : "";
      parts.push(
        `<div class="kw-post-line"><a href="${url}" target="_blank" rel="noopener noreferrer" class="kw-post-link">${label}</a>${pesc}</div>`
      );
    }
    if (hits.length > 3) parts.push(`<div class="kw-post-more">+${hits.length - 3}</div>`);
  }

  const snips = (u.keywordCommentSnippets || []).length
    ? (u.keywordCommentSnippets || []).join("\n\n")
    : String(u.commentText || "").trim();
  const snipBlock = snips
    ? `<div class="kw-comment-snips">${hl(snips)}</div>`
    : "";

  if (!parts.length && !snipBlock) return "<span class='kw-post-empty'>—</span>";
  return parts.join("") + snipBlock;
}

/** Chuẩn hoá URL bài Facebook (mở tab quét BL). */
async function saveCommentStatsSnapshot({
  sourceUrl,
  rows,
  postTitle,
  filterKeywords,
  filterNegativeKeywords,
  totalCommentsBeforeFilter,
}) {
  const payload = {
    schema: "fb_comment_stats@v1",
    savedAt: Date.now(),
    sourceUrl: sourceUrl || "",
    postTitle: postTitle || "",
    rowCount: Array.isArray(rows) ? rows.length : 0,
    rows: Array.isArray(rows) ? rows : [],
    filterKeywords: Array.isArray(filterKeywords) ? filterKeywords : [],
    filterNegativeKeywords: Array.isArray(filterNegativeKeywords) ? filterNegativeKeywords : [],
    totalCommentsBeforeFilter:
      typeof totalCommentsBeforeFilter === "number" ? totalCommentsBeforeFilter : null,
  };
  await chrome.storage.local.set({ [COMMENT_STATS_SNAPSHOT_KEY]: payload });
}

/** Bỏ hash + param theo dõi — permalink sạch để so khớp & lưu snapshot. */
function canonicalizeFacebookPostUrl(href) {
  try {
    const u = new URL(href);
    u.hash = "";
    [
      "fbclid",
      "ref",
      "__tn__",
      "stp",
      "eid",
      "comment_id",
      "reply_comment_id",
      "_fb_ext_nav",
    ].forEach((k) => u.searchParams.delete(k));
    return u.href;
  } catch {
    return null;
  }
}

/**
 * Thêm param một lần để Chrome luôn tải lại URL (thoát modal feed, mở trang bài đầy đủ).
 * Facebook thường bỏ qua param lạ; strip khi so sánh qua canonicalizeFacebookPostUrl.
 */
function withPostPermalinkLoadBuster(canonicalHref) {
  const u = new URL(canonicalHref);
  u.searchParams.set("_fb_ext_nav", String(Date.now()));
  return u.href;
}

function normalizeFacebookPostUrl(raw) {
  raw = String(raw || "").trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    /** Chuẩn hoá về www — content script & DOM bài viết ổn định hơn (tránh m.facebook không có script cũ). */
    if (host === "m.facebook.com" || host === "web.facebook.com" || host === "facebook.com") {
      u.hostname = "www.facebook.com";
    } else if (host !== "www.facebook.com" && !/^[a-z0-9.-]+\.facebook\.com$/i.test(host)) {
      return null;
    }
    return canonicalizeFacebookPostUrl(u.href);
  } catch {
    return null;
  }
}

/**
 * Facebook SPA đôi khi bỏ qua chrome.tabs.update — dùng MAIN world location.replace
 * để buộc tải lại document (thoát modal feed).
 */
async function navigateToPostPermalinkForCommentScan(tabId, navUrl) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: (href) => {
        try {
          if (
            typeof href === "string" &&
            /^https:\/\/(www\.)?facebook\.com\//i.test(href)
          ) {
            window.location.replace(href);
            return;
          }
        } catch (_e) {
          /* ignore */
        }
        try {
          window.location.assign(href);
        } catch (_e2) {
          /* ignore */
        }
      },
      args: [navUrl],
    });
  } catch (_e) {
    await chrome.tabs.update(tabId, { url: navUrl });
  }
}

/**
 * Chờ DOM + cuộn + extract BL (gọi lại được khi retry tab mới).
 */
async function runPostCommentExtractPasses(tabId, canonicalUrl) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: "preparePostCommentScan" });
  } catch {
    /* content script chưa inject */
  }

  showStatus(t("postCommentWaitingRender"), "info");
  const groupWait = /\/groups\//i.test(canonicalUrl) ? 7500 : 4500;
  await sleep(groupWait);

  // Bước 1: Chờ content script sẵn sàng — tối đa 20 lần × 1s = 20s
  // Bug 4 fix: lưu kết quả extract đầu tiên thành công vào lastExtract
  let lastExtract = { ok: false, count: 0, rows: [] };
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    try {
      await chrome.tabs.sendMessage(tabId, { action: "scrollPostCommentsBurst" });
      const firstExtract = await chrome.tabs.sendMessage(tabId, { action: "extractPostComments" });
      if (firstExtract?.ok) lastExtract = firstExtract; // Bug 4: lưu lại thay vì bỏ qua
      break;
    } catch {
      /* content script chưa sẵn, thử lại */
    }
  }

  // Bước 2: Cuộn + extract lặp đến khi count ổn định (threshold cao hơn để FB kịp lazy-load BL)
  let prevCount = lastExtract.count ?? 0;
  let stable = 0;
  for (let i = 0; i < 52; i++) {
    await sleep(850);
    try {
      await chrome.tabs.sendMessage(tabId, { action: "scrollPostCommentsBurst" }).catch(() => {});
      const ex = await chrome.tabs.sendMessage(tabId, { action: "extractPostComments" });
      if (ex?.ok) lastExtract = ex;
      const c = ex?.count ?? 0;
      if (c === prevCount) stable++;
      else { stable = 0; prevCount = c; }
      if (c > 0 && stable >= 8) break;
      if (c === 0 && stable >= 12) break;
    } catch {
      /* retry */
    }
  }

  const rows = Array.isArray(lastExtract.rows) ? lastExtract.rows : [];
  return { rows, lastExtract };
}

// Toggle panel
D.targetToggle.addEventListener("click", () => {
  const isHidden = D.targetPanel.classList.toggle("hidden");
  D.targetArrow.classList.toggle("open", !isHidden);
});

D.targetType.addEventListener("change", () => {
  D.targetId.placeholder = TARGET_PLACEHOLDER[D.targetType.value] || "";
  updateTargetPreview();
});
D.targetId.addEventListener("input", updateTargetPreview);

function buildTargetUrl(type, raw) {
  if (!raw) return null;
  raw = raw.trim();

  // Nếu là URL đầy đủ
  if (/^https?:\/\//.test(raw)) {
    if (type === "custom") return raw;
    // Tự trích slug/ID từ URL
    try {
      const u = new URL(raw);
      raw = u.pathname.replace(/^\//, "").replace(/\/$/, "");
    } catch { return null; }
  }

  // Bỏ "facebook.com/" prefix nếu có
  raw = raw.replace(/^(www\.)?facebook\.com\//, "").replace(/\/+$/, "");

  if (!raw) return null;

  switch (type) {
    case "followers":        return `https://www.facebook.com/${raw}/followers`;
    case "following":        return `https://www.facebook.com/${raw}/following`;
    case "group_members":    return `https://www.facebook.com/groups/${raw}/members`;
    case "event_going":      return `https://www.facebook.com/events/${raw}/going`;
    case "event_interested": return `https://www.facebook.com/events/${raw}/interested`;
    case "custom":           return `https://www.facebook.com/${raw}`;
    default: return null;
  }
}

function updateTargetPreview() {
  const url = buildTargetUrl(D.targetType.value, D.targetId.value);
  if (url) {
    D.targetPreview.textContent = "🔗 " + url;
    D.targetPreview.classList.remove("hidden");
  } else {
    D.targetPreview.classList.add("hidden");
  }
}

// ── Helpers cho target scan ───────────────────────────────────────────────
async function waitForTabComplete(tabId, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await sleep(500);
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return;
    } catch {
      throw new Error("Tab đã bị đóng trước khi tải xong");
    }
  }
  // Timeout — tiếp tục thử dù chưa "complete"
}

// Mở trang & auto-quét
D.openTargetBtn.addEventListener("click", async () => {
  const url = buildTargetUrl(D.targetType.value, D.targetId.value);
  if (!url) {
    showStatus("Nhập username / ID hợp lệ rồi thử lại.", "warning");
    return;
  }

  const orig = D.openTargetBtn.innerHTML;
  D.openTargetBtn.disabled = true;
  D.openTargetBtn.innerHTML = '<span class="spinner"></span> Đang mở...';

  try {
    // active:false → popup KHÔNG đóng, có thể điều khiển tab mới
    const res = await chrome.runtime.sendMessage({ action: "startTargetScan", url });
    if (!res?.ok) throw new Error("Không tạo được tab mới");

    const newTabId = res.tabId;
    showStatus("⏳ Đang chờ trang tải...", "info");

    // Bước 1: Chờ tab load xong
    await waitForTabComplete(newTabId);
    showStatus("⏳ Trang đã tải — đang chờ Facebook render nội dung...", "info");

    // Bước 2: Retry gửi startScroll — Facebook SPA cần thêm thời gian render
    // Mỗi 2s thử 1 lần, tối đa 10 lần = 20s
    let started = false;
    for (let i = 0; i < 10; i++) {
      await sleep(2000);
      try {
        const sr = await chrome.tabs.sendMessage(newTabId, { action: "startScroll" });
        if (sr?.ok) { started = true; break; }
      } catch { /* content script chưa sẵn, thử lại */ }
    }

    // Bước 3: Cập nhật tracking TRƯỚC khi chuyển tab (popup sẽ đóng sau lệnh này)
    S.currentTabId = newTabId;
    clearInterval(S.pollTimer);
    S.pollTimer = setInterval(() => {
      if (!S.isScrolling) doScan(S.currentTabId, true);
    }, 2000);

    // Bước 4: Chuyển sang tab để user theo dõi
    await chrome.tabs.update(newTabId, { active: true });

    showStatus(
      started ? "✓ Đang tự động cuộn tab mới!" : "⚠️ Đã mở tab. Nhấn 'Tự cuộn' nếu nội dung chưa load.",
      started ? "success" : "warning"
    );

  } catch (e) {
    showStatus("Lỗi: " + e.message, "error");
  } finally {
    D.openTargetBtn.disabled = false;
    D.openTargetBtn.innerHTML = orig;
  }
});

D.copyKeywordPostLinksBtn?.addEventListener("click", async () => {
  if (!S.lastKeywordPostLinks.length) return;
  const text = S.lastKeywordPostLinks.map((x) => x.url).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showStatus(t("keywordPostLinksCopied"), "success");
  } catch {
    showStatus("Clipboard error", "error");
  }
});

D.exportKeywordPostLinksTxtBtn?.addEventListener("click", () => {
  if (!S.lastKeywordPostLinks.length) return;
  const lines = S.lastKeywordPostLinks.map((x) => {
    const prev = x.preview ? String(x.preview).replace(/\s+/g, " ").trim() : "";
    return prev ? `${x.url}\t${prev}` : x.url;
  });
  downloadFile(lines.join("\n"), `fb_keyword_posts_${Date.now()}.txt`, "text/plain;charset=utf-8");
  showStatus(t("keywordPostLinksExported"), "success");
});

D.copyKeywordCommentUidsBtn?.addEventListener("click", async () => {
  const rows = getCommentPanelDisplayRows();
  if (!rows.length) return;
  const text = rows
    .map((r) => {
      const id = String(r.uid || "").trim();
      const nm = r.name ? String(r.name).replace(/\s+/g, " ").trim() : "";
      const ct = r.commentText ? String(r.commentText).replace(/\s+/g, " ").trim() : "";
      return [id, nm, ct].join("\t");
    })
    .join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showStatus(t("keywordCommentUidsCopied"), "success");
  } catch {
    showStatus("Clipboard error", "error");
  }
});

D.exportKeywordCommentUidsTxtBtn?.addEventListener("click", () => {
  const rows = getCommentPanelDisplayRows();
  if (!rows.length) return;
  const lines = rows.map((r) => {
    const id = String(r.uid || "").trim();
    const nm = r.name ? String(r.name).replace(/\s+/g, " ").trim() : "";
    const ct = r.commentText ? String(r.commentText).replace(/\s+/g, " ").trim() : "";
    return [id, nm, ct].join("\t");
  });
  const base =
    S.lastPostCommentRows.length ? "fb_post_comment_rows" : "fb_keyword_comment_uids";
  downloadFile(lines.join("\n"), `${base}_${Date.now()}.txt`, "text/plain;charset=utf-8");
  showStatus(t("keywordCommentUidsExported"), "success");
});

async function runKeywordScanFromPopup() {
  const raw = (D.keywordInputPosts?.value || "").trim();
  if (!raw) {
    showStatus(t("keywordNeed"), "warning");
    return;
  }
  if (!S.currentTabId) {
    showStatus(t("needFacebook"), "error");
    return;
  }

  const keywords = parseCommaList(raw);
  const negativeKeywords = [];
  const activeBtn = D.scanKeywordPostsBtn;
  const orig = activeBtn ? activeBtn.innerHTML : "";
  if (activeBtn) {
    activeBtn.disabled = true;
    activeBtn.innerHTML = '<span class="spinner"></span>';
  }

  try {
    const res = await chrome.tabs.sendMessage(S.currentTabId, {
      action: "setKeywords",
      keywords,
      negativeKeywords,
      mode: "posts",
    });
    const count = res?.matched ?? 0;
    if (D.keywordStatusPosts) {
      D.keywordStatusPosts.textContent = t("D.keywordStatusPosts", { count, kw: keywords.join(", ") });
      D.keywordStatusPosts.classList.remove("hidden");
    }
    await doScan(S.currentTabId);
    showStatus(t("keywordDonePosts", { count }), "success");
  } catch (e) {
    showStatus(t("keywordErr", { msg: String(e && e.message ? e.message : e) }), "error");
  } finally {
    if (activeBtn) {
      activeBtn.disabled = false;
      activeBtn.innerHTML = orig;
    }
  }
}

/**
 * Tải permalink → cuộn hết BL đọc được từ DOM → lọc theo từ khóa → lưu & mở trang thống kê.
 * Nếu 0 dòng sau quét DOM: tự mở tab mới permalink rồi quét lại.
 */
async function runExtractPostCommentsFromUrl() {
  const url = normalizeFacebookPostUrl(D.postUrlCommentInput?.value || "");
  if (!url) {
    showStatus(t("postCommentNeedUrl"), "warning");
    return;
  }

  const kws = parseCommaList(D.keywordInputComments?.value || "");
  const negKws = parseCommaList(D.negativeKeywordInputComments?.value || "");
  if (!kws.length) {
    showStatus(t("keywordCommentNeed"), "warning");
    return;
  }

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let targetTabId = activeTab?.id;
  const activeIsFb = activeTab && /facebook\.com/i.test(activeTab.url || "");
  if (!activeIsFb) {
    const fbId = await resolveFacebookTabIdForCurrentWindow();
    if (fbId == null) {
      showStatus(t("needFacebook"), "error");
      return;
    }
    targetTabId = fbId;
  }
  if (!targetTabId) {
    showStatus(t("needFacebook"), "error");
    return;
  }

  const btn = D.scanCommentByPostBtn;
  const orig = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
  }

  try {
    /** Permalink + buster; MAIN world replace để SPA Facebook thật sự tải lại (không kẹt modal). */
    const navUrl = withPostPermalinkLoadBuster(url);
    await navigateToPostPermalinkForCommentScan(targetTabId, navUrl);
    showStatus(t("postCommentNavFullPage"), "info");
    await waitForTabComplete(targetTabId);

    try {
      await chrome.tabs.sendMessage(targetTabId, {
        action: "setKeywords",
        keywords: kws,
        negativeKeywords: negKws,
        mode: "comments",
      });
    } catch {
      /* content script có thể chưa sẵn — không chặn quét BL */
    }

    let { rows, lastExtract } = await runPostCommentExtractPasses(targetTabId, url);

    /** Vẫn 0 dòng thô: mở tab mới — document sạch, tránh kẹt overlay/feed. */
    if (rows.length === 0) {
      showStatus(t("postCommentRetryNewTab"), "info");
      const t2 = await chrome.tabs.create({
        url: withPostPermalinkLoadBuster(url),
        active: true,
      });
      targetTabId = t2.id;
      await waitForTabComplete(targetTabId);
      try {
        await chrome.tabs.sendMessage(targetTabId, {
          action: "setKeywords",
          keywords: kws,
          negativeKeywords: negKws,
          mode: "comments",
        });
      } catch {
        /* ignore */
      }
      const second = await runPostCommentExtractPasses(targetTabId, url);
      rows = second.rows;
      lastExtract = second.lastExtract;
    }

    const totalCommentsBeforeFilter = rows.length;
    rows = filterPostCommentRowsByKeywords(rows, kws, negKws);

    let postTitle = "";
    try {
      const tabInfo = await chrome.tabs.get(targetTabId);
      postTitle = tabInfo?.title || "";
    } catch {
      /* ignore */
    }

    await saveCommentStatsSnapshot({
      sourceUrl: url,
      rows,
      postTitle,
      filterKeywords: kws,
      filterNegativeKeywords: negKws,
      totalCommentsBeforeFilter,
    });

    S.lastPostCommentRows = rows;
    renderKeywordCommentUidsPanel();

    await chrome.tabs.sendMessage(targetTabId, { action: "stopScroll" }).catch(() => {});

    S.currentTabId = targetTabId;
    clearInterval(S.pollTimer);
    S.pollTimer = setInterval(() => {
      if (!S.isScrolling) doScan(S.currentTabId, true);
    }, 2000);
    await doScan(S.currentTabId, true);

    /**
     * Luôn mở tab extension `comment-stats.html`: iframe overlay trên facebook.com
     * thường trống / bị CSP chặn trong khi sendMessage vẫn thành công → fallback không chạy.
     */
    await chrome.tabs.create({
      url: `${chrome.runtime.getURL("pages/comment-stats/comment-stats.html")}?t=${Date.now()}`,
      active: true,
    });

    try {
      await chrome.tabs.sendMessage(targetTabId, { action: "showCommentStatsOverlay" });
    } catch {
      /* Không bắt buộc — trang thống kê đã mở ở tab mới. */
    }

    if (!rows.length) {
      showStatus(
        totalCommentsBeforeFilter > 0
          ? t("postCommentKeywordNoMatch", { total: totalCommentsBeforeFilter })
          : t("postCommentExtractEmptyStats"),
        "warning"
      );
    } else {
      showStatus(
        t("postCommentStatsKeywordDone", { n: rows.length, total: totalCommentsBeforeFilter }),
        "success"
      );
    }
  } catch (e) {
    showStatus(t("postCommentExtractErr", { msg: String(e?.message || e) }), "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  }
}

D.scanKeywordPostsBtn?.addEventListener("click", () => runKeywordScanFromPopup());
D.scanCommentByPostBtn?.addEventListener("click", () => runExtractPostCommentsFromUrl());

// ── Quét BL trang đang mở (user tự mở bài, không cần navigate) ───────────────
function setCurrentPageProgress(msg, state = "") {
  if (!D.scanCurrentPageProgress) return;
  D.scanCurrentPageProgress.textContent = msg;
  D.scanCurrentPageProgress.className = "kw-status" + (state ? ` ${state}` : "");
  D.scanCurrentPageProgress.classList.toggle("hidden", !msg);
}

async function runScanCurrentPageComments() {
  const tabId = await resolveFacebookTabIdForCurrentWindow();
  if (tabId == null) {
    showStatus(
      "Không thấy tab Facebook trong cửa sổ này. Mở bài trên facebook.com rồi quét lại.",
      "error"
    );
    return;
  }
  S.currentTabId = tabId;

  let tabInfo;
  try {
    tabInfo = await chrome.tabs.get(tabId);
  } catch {
    showStatus("Không lấy được thông tin tab Facebook. Thử mở lại popup.", "error");
    return;
  }
  if (!/facebook\.com/i.test(tabInfo.url || "")) {
    showStatus("Tab chọn không phải Facebook.", "warning");
    return;
  }

  const kws = parseCommaList(D.keywordInputComments?.value || "");
  const negKws = parseCommaList(D.negativeKeywordInputComments?.value || "");

  const btn = D.scanCurrentPageCommentsBtn;
  const orig = btn?.innerHTML || "";
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Đang quét…'; }

  try {
    setCurrentPageProgress("⏳ Đang cuộn tải bình luận…", "running");

    try {
      await chrome.tabs.sendMessage(tabId, { action: "preparePostCommentScan" });
    } catch {
      /* content script chưa sẵn */
    }

    let lastExtract = { ok: false, count: 0, rows: [] };
    let prevCount = -1;
    let stable = 0;

    for (let i = 0; i < 48; i++) {
      try {
        await chrome.tabs.sendMessage(tabId, { action: "scrollPostCommentsBurst" }).catch(() => {});
        const ex = await chrome.tabs.sendMessage(tabId, { action: "extractPostComments" });
        if (ex?.ok) {
          lastExtract = ex;
          const c = ex.count ?? 0;
          setCurrentPageProgress(`⏳ Đang đọc… ${c} bình luận`, "running");

          if (c === prevCount) stable++;
          else { stable = 0; prevCount = c; }

          if (c > 0 && stable >= 7) break;
          if (c === 0 && stable >= 10) break;
        }
      } catch {
        /* content script chưa ready, thử lại */
      }
      await sleep(800);
    }

    const rawRows = Array.isArray(lastExtract.rows) ? lastExtract.rows : [];
    const totalBefore = rawRows.length;
    const matchedRows = kws.length
      ? filterPostCommentRowsByKeywords(rawRows, kws, negKws)
      : rawRows;

    // Lưu snapshot cho comment-stats.html
    await saveCommentStatsSnapshot({
      sourceUrl: tabInfo.url || "",
      rows: matchedRows,
      postTitle: tabInfo.title || "",
      filterKeywords: kws,
      filterNegativeKeywords: negKws,
      totalCommentsBeforeFilter: totalBefore,
    });

    S.lastPostCommentRows = matchedRows;
    renderKeywordCommentUidsPanel();

    // Mở trang thống kê
    await chrome.tabs.create({
      url: `${chrome.runtime.getURL("pages/comment-stats/comment-stats.html")}?t=${Date.now()}`,
      active: true,
    });

    // Thử hiện overlay luôn trên tab Facebook
    chrome.tabs.sendMessage(tabId, { action: "showCommentStatsOverlay" }).catch(() => {});

    if (matchedRows.length > 0) {
      setCurrentPageProgress(
        `✅ ${matchedRows.length} BL khớp từ khóa / ${totalBefore} BL đọc được`, "done"
      );
      showStatus(`Tìm thấy ${matchedRows.length} bình luận khớp.`, "success");
    } else if (totalBefore > 0) {
      setCurrentPageProgress(
        `⚠️ ${totalBefore} BL đọc được nhưng 0 khớp từ khóa`, "warn"
      );
      showStatus("Không có BL nào khớp từ khóa. Thử từ khóa khác.", "warning");
    } else {
      setCurrentPageProgress(
        "⚠️ Không đọc được BL. Hãy mở thẳng permalink bài viết (facebook.com/…/posts/…) rồi quét lại.", "warn"
      );
      showStatus("Không đọc được bình luận. Xem hướng dẫn bên dưới.", "warning");
    }

  } catch (e) {
    setCurrentPageProgress("❌ Lỗi: " + (e?.message || e), "warn");
    showStatus("Lỗi khi quét: " + (e?.message || e), "error");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

D.scanCurrentPageCommentsBtn?.addEventListener("click", () => runScanCurrentPageComments());

async function saveDashboardSnapshot() {
  const payload = {
    savedAt: Date.now(),
    locale: S.locale,
    users: S.allUsers,
    stats: S.lastStats,
    activeKeywordsPosts: S.lastActiveKeywordsPosts,
    activeNegativeKeywordsPosts: S.lastActiveNegativeKeywordsPosts,
    activeKeywordsComments: S.lastActiveKeywordsComments,
    activeNegativeKeywordsComments: S.lastActiveNegativeKeywordsComments,
    sourcePage: {
      url: S.lastScanContext.url || "",
      title: S.lastScanContext.title || "",
      pageType: S.lastScanContext.pageType || "",
    },
    scanMeta: S.lastScanContext.scanMeta,
  };
  await chrome.storage.local.set({ [DASHBOARD_SNAPSHOT_KEY]: payload });
}

D.openDashboardBtn?.addEventListener("click", async () => {
  if (!S.allUsers.length) {
    showStatus(t("noUidFound"), "warning");
    return;
  }
  try {
    await saveDashboardSnapshot();
    await chrome.tabs.create({ url: chrome.runtime.getURL("pages/dashboard/dashboard.html") });
    showStatus(t("dashboardSaved"), "success");
  } catch (e) {
    showStatus(String(e?.message || e), "error");
  }
});

D.exportTeamTagsBtn?.addEventListener("click", () => {
  const sharedTags = [...S.customTags];
  const payload = {
    schema: TEAM_TAGS_SCHEMA,
    exportedAt: new Date().toISOString(),
    sharedTags,
    note: "Team vocabulary — no UIDs or tokens. Merge via extension Import team tags.",
  };
  downloadFile(
    JSON.stringify(payload, null, 2),
    `fb_uid_team_tags_${Date.now()}.json`,
    "application/json;charset=utf-8"
  );
  showStatus(t("teamExportOk", { n: sharedTags.length }), "success");
});

D.importTeamTagsBtn?.addEventListener("click", () => D.importTeamTagsInput?.click());

D.importTeamTagsInput?.addEventListener("change", async () => {
  const file = D.importTeamTagsInput.files?.[0];
  D.importTeamTagsInput.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (data.schema !== TEAM_TAGS_SCHEMA || !Array.isArray(data.sharedTags)) {
      showStatus(t("teamImportBad"), "error");
      return;
    }
    let added = 0;
    for (const tag of data.sharedTags) {
      const n = String(tag || "").trim();
      if (!n || n.length > 40) continue;
      if (allTagNames().includes(n)) continue;
      S.customTags.push(n);
      added++;
    }
    await saveTags();
    if (S.tagTargetUid) renderTagList(S.tagTargetUid);
    showStatus(t("teamImportOk", { n: added }), "success");
  } catch {
    showStatus(t("importReadErr"), "error");
  }
});

function bulkTagSelectedRows() {
  if (!S.selectedUids.size) return null;
  const list = S.filtered.filter((u) => S.selectedUids.has(u.id));
  return list.length ? list : null;
}

D.markMessagedBtn?.addEventListener("click", async () => {
  const list = bulkTagSelectedRows();
  if (!list) {
    showStatus(t("markMessagedNeedSelect"), "warning");
    return;
  }
  for (const u of list) {
    if (!S.userTags[u.id]) S.userTags[u.id] = [];
    if (!S.userTags[u.id].includes(MESSAGED_TAG_NAME)) S.userTags[u.id].push(MESSAGED_TAG_NAME);
  }
  await saveTags();
  renderAll();
  showStatus(t("markMessagedOk", { n: list.length }), "success");
});

D.unmarkMessagedBtn?.addEventListener("click", async () => {
  const list = bulkTagSelectedRows();
  if (!list) {
    showStatus(t("markMessagedNeedSelect"), "warning");
    return;
  }
  for (const u of list) {
    const arr = S.userTags[u.id];
    if (!arr) continue;
    S.userTags[u.id] = arr.filter((x) => x !== MESSAGED_TAG_NAME);
  }
  await saveTags();
  renderAll();
  showStatus(t("unmarkMessagedOk", { n: list.length }), "success");
});

D.fullBackupExportBtn?.addEventListener("click", async () => {
  try {
    await exportFullExtensionBackup();
    showStatus(t("fullBackupExportOk"), "success");
  } catch (e) {
    showStatus(String(e?.message || e), "error");
  }
});
D.fullBackupImportBtn?.addEventListener("click", () => D.fullBackupImportInput?.click());
D.fullBackupImportInput?.addEventListener("change", async () => {
  const file = D.fullBackupImportInput?.files?.[0];
  if (D.fullBackupImportInput) D.fullBackupImportInput.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const { keyCount } = await importFullExtensionBackup(text);
    await rehydrateFromStorageAfterImport();
    showStatus(t("fullBackupImportOk", { n: keyCount }), "success");
  } catch (e) {
    const code = e?.message;
    if (code === "INVALID_JSON") showStatus(t("fullBackupErrJson"), "error");
    else if (code === "INVALID_BACKUP") showStatus(t("fullBackupErrFormat"), "error");
    else if (code === "EMPTY_BACKUP") showStatus(t("fullBackupErrEmpty"), "error");
    else showStatus(t("importReadErr"), "error");
  }
});

// ── Mở Graph API Explorer ─────────────────────────────────────────────────────
D.graphApiBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("pages/graphapi/graphapi.html") });
});

function classifyGraphEnrichError(message) {
  const m = String(message || "");
  if (/190|OAuthException|token|Token|session has been invalidated|expired/i.test(m)) {
    return t("enrichErrToken");
  }
  if (/\[10\]|permission|Permission|200|403|scope/i.test(m)) {
    return t("enrichErrPerm");
  }
  if (/17|rate|limit|temporarily/i.test(m)) {
    return t("enrichErrRate");
  }
  return t("enrichErrGeneric", { msg: m });
}

// ── Enrich UID via Graph API (chunked + progress + classified errors) ─────────
D.enrichBtn.addEventListener("click", async () => {
  const uids = S.allUsers.filter(u => u.verified).map(u => u.id);
  if (!uids.length) {
    showStatus(t("enrichNoUids"), "warning");
    return;
  }

  const tokenRes = await chrome.runtime.sendMessage({ action: "getToken" });
  if (!tokenRes?.token) {
    showStatus(t("enrichNoToken"), "warning");
    setTimeout(() => chrome.tabs.create({ url: chrome.runtime.getURL("pages/graphapi/graphapi.html") }), 1200);
    return;
  }

  const CHUNK = 50;
  const orig = D.enrichBtn.innerHTML;
  D.enrichBtn.disabled = true;
  D.enrichBtn.innerHTML = '<span class="spinner"></span>';
  const merged = {};
  let lastErr = null;

  try {
    for (let i = 0; i < uids.length; i += CHUNK) {
      const slice = uids.slice(i, i + CHUNK);
      const cur = Math.min(i + CHUNK, uids.length);
      showStatus(t("enrichProgress", { cur, total: uids.length }), "info");
      const res = await chrome.runtime.sendMessage({ action: "enrichUIDs", uids: slice });
      if (!res?.ok) {
        lastErr = classifyGraphEnrichError(res?.error);
        break;
      }
      Object.assign(merged, res.data || {});
    }

    let updated = 0;
    S.allUsers.forEach((u) => {
      const info = merged[u.id];
      if (!info) return;
      if (info.name) {
        u.name = info.name;
        updated++;
      }
      if (info.picture?.data?.url) u.avatar = info.picture.data.url;
    });

    renderAll();

    if (lastErr && Object.keys(merged).length === 0) {
      showStatus(lastErr, "error");
    } else if (lastErr) {
      showStatus(`${lastErr} · ${t("enrichDone", { u: updated, t: uids.length })}`, "warning");
    } else {
      showStatus(t("enrichDone", { u: updated, t: uids.length }), "success");
    }
  } catch (e) {
    showStatus(classifyGraphEnrichError(e.message), "error");
  } finally {
    D.enrichBtn.disabled = false;
    D.enrichBtn.innerHTML = orig;
  }
});


