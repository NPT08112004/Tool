// ── Constants ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = "fb_uid_sessions";
const TAGS_KEY    = "fb_uid_tags";
/** Kho UID đã từng quét (persist). Bộ lọc ẩn dùng snapshot lúc mở popup — lần mở sau mới ẩn trùng. */
const SCANNED_UIDS_KEY     = "fb_uid_scanned_uids";
const SCANNED_HIDE_PREF_KEY = "fb_uid_hide_scanned_dupes";
/** Cấu hình POST lên API Node → MongoDB (tuỳ chọn). */
const MONGO_SYNC_KEY = "fb_uid_mongo_api";

/** @type {"vi"|"en"} */
let locale = "vi";
let myFacebookUid = null;
let tableSort = { key: null, dir: "asc" };

/** @param {string} key @param {Record<string,string|number>=} params */
function t(key, params) {
  return window.FB_UID_I18N.t(locale, key, params);
}
function pageTypeI18n(type) {
  return window.FB_UID_I18N.pageTypeLabel(locale, type);
}

const DASHBOARD_SNAPSHOT_KEY = "fbUidDashboardSnapshot";
/** Snapshot cho comment-stats.html (BL theo link bài). */
const COMMENT_STATS_SNAPSHOT_KEY = "fbUidCommentStatsSnapshot";
const TEAM_TAGS_SCHEMA = "fb_uid_team_tags@v1";

// ── DOM refs ──────────────────────────────────────────────────────────────────
const autoScrollBtn  = document.getElementById("autoScrollBtn");
const scrollIcon     = document.getElementById("scrollIcon");
const scrollText     = document.getElementById("scrollText");
const scanBtn        = document.getElementById("scanBtn");
const scanIcon       = document.getElementById("scanIcon");
const scanText       = document.getElementById("scanText");
const clearBtn       = document.getElementById("clearBtn");
const exportCsvBtn   = document.getElementById("exportCsvBtn");
const exportJsonBtn  = document.getElementById("exportJsonBtn");
const exportAdsBtn   = document.getElementById("exportAdsBtn");
const exportTxtBtn   = document.getElementById("exportTxtBtn");
const copyAllBtn     = document.getElementById("copyAllBtn");
const openProfilesBtn = document.getElementById("openProfilesBtn");
const enrichBtn       = document.getElementById("enrichBtn");
const graphApiBtn     = document.getElementById("graphApiBtn");
const saveBtn        = document.getElementById("saveBtn");
const historyBtn     = document.getElementById("historyBtn");
const statusEl       = document.getElementById("status");
const progressWrap   = document.getElementById("progressWrap");
const progressBar    = document.getElementById("progressBar");
const progressText   = document.getElementById("progressText");
const statsBar       = document.getElementById("statsBar");
const reactionStats  = document.getElementById("reactionStats");
const countBadge     = document.getElementById("countBadge");
const cntAll         = document.getElementById("cntAll");
const cntUid         = document.getElementById("cntUid");
const cntSlug        = document.getElementById("cntSlug");
const cntTagged      = document.getElementById("cntTagged");
const tableWrapper   = document.getElementById("tableWrapper");
const resultsBody    = document.getElementById("resultsBody");
const guide          = document.getElementById("guide");
const pageInfo       = document.getElementById("pageInfo");
const filterInput    = document.getElementById("filterInput");
const pageTypeBar    = document.getElementById("pageTypeBar");
const pageTypeIcon   = document.getElementById("pageTypeIcon");
const pageTypeLabel  = document.getElementById("pageTypeLabel");
const scanMetaBar       = document.getElementById("scanMetaBar");
const scanMetaText      = document.getElementById("scanMetaText");
const diagnosticsText   = document.getElementById("diagnosticsText");
const selectAllBtn   = document.getElementById("selectAllBtn");
const checkAllBox    = document.getElementById("checkAll");
const onlyNumericUidCb = document.getElementById("onlyNumericUid");
const tagDropdown    = document.getElementById("tagDropdown");
const tagList        = document.getElementById("tagList");
const tagInput       = document.getElementById("tagInput");
const tagAddBtn      = document.getElementById("tagAddBtn");
const localeVi       = document.getElementById("localeVi");
const localeEn       = document.getElementById("localeEn");
const excludeSelfUidCb = document.getElementById("excludeSelfUid");
const importJsonBtn  = document.getElementById("importJsonBtn");
const importJsonInput = document.getElementById("importJsonInput");
const hideScannedDupesCb = document.getElementById("hideScannedDupes");
const clearScannedDbBtn  = document.getElementById("clearScannedDbBtn");
const viewScannedArchiveBtn = document.getElementById("viewScannedArchiveBtn");
const scannedDbBadge     = document.getElementById("scannedDbBadge");
const mongoApiBaseInput    = document.getElementById("mongoApiBase");
const mongoApiKeyInput     = document.getElementById("mongoApiKey");
const syncMongoEnabledCb   = document.getElementById("syncMongoEnabled");
const mongoSaveBtn         = document.getElementById("mongoSaveBtn");
const mongoTestBtn         = document.getElementById("mongoTestBtn");
const keywordPostLinksPanel   = document.getElementById("keywordPostLinksPanel");
const keywordPostLinksTitle   = document.getElementById("keywordPostLinksTitle");
const keywordPostLinksList    = document.getElementById("keywordPostLinksList");
const copyKeywordPostLinksBtn = document.getElementById("copyKeywordPostLinksBtn");
const exportKeywordPostLinksTxtBtn = document.getElementById("exportKeywordPostLinksTxtBtn");
const keywordCommentUidsPanel = document.getElementById("keywordCommentUidsPanel");
const keywordCommentUidsTitle = document.getElementById("keywordCommentUidsTitle");
const keywordCommentUidsList = document.getElementById("keywordCommentUidsList");
const copyKeywordCommentUidsBtn = document.getElementById("copyKeywordCommentUidsBtn");
const exportKeywordCommentUidsTxtBtn = document.getElementById("exportKeywordCommentUidsTxtBtn");
const scanKeywordPostsBtn = document.getElementById("scanKeywordPostsBtn");

// ── State ─────────────────────────────────────────────────────────────────────
let allUsers      = [];
let filtered      = [];
let activeTab     = "all";
let isScrolling   = false;
let currentTabId  = null;
let pollTimer     = null;
let reactionFilter= null;   // null = show all, or "LIKE","LOVE","HAHA"…
let selectedUids  = new Set();
let tagTargetUid  = null;   // UID đang mở tag dropdown
let userTags      = {};     // { uid: ["VIP","Khách hàng",...] }
let customTags    = [];     // tên tag tuỳ chỉnh người dùng thêm
let lastStats     = {};
/** Bối cảnh trang + meta quét từ content (phục vụ export JSON / pipeline). */
let lastScanContext = {
  url: "",
  title: "",
  pageType: "",
  pageContext: "",
  keywordScanMode: "",
  scanMeta: null,
};
/** Từ khóa đang active trên tab (hai luồng) — highlight trong bảng. */
let lastActiveKeywordsPosts = [];
let lastActiveNegativeKeywordsPosts = [];
let lastActiveKeywordsComments = [];
let lastActiveNegativeKeywordsComments = [];
/** Link bài viết khớp từ khóa (từ content script) — hiển thị popup + export JSON. */
let lastKeywordPostLinks = [];
/** UID / @slug người bình luận khớp từ khóa (trang keyword-hits / setKeywords comments). */
let lastKeywordCommentUids = [];
/** Mỗi dòng: UID + nội dung BL (quét theo link bài — extractPostComments). */
let lastPostCommentRows = [];

/** Snapshot bản đồ UID đã lưu (từ storage) khi mở popup — dùng để ẩn trùng trong phiên này. */
let scannedDbSnapshot = {};
let scannedPersistTimer = null;

// ── Reaction emoji map ────────────────────────────────────────────────────────
const REACTION_EMOJI = {
  LIKE: "👍", LOVE: "❤️", HAHA: "😆", WOW: "😮",
  SAD:  "😢", ANGRY:"😡", CARE: "🤗", ALL: "😍",
};

// ── Predefined tags ───────────────────────────────────────────────────────────
const PREDEFINED_TAGS = [
  { name: "VIP",         cls: "tag-vip"       },
  { name: "Khách hàng",  cls: "tag-khachhang" },
  { name: "Tiềm năng",   cls: "tag-tiemnang"  },
  { name: "Đã liên hệ",  cls: "tag-dalienhe"  },
  { name: "Quan trọng",  cls: "tag-quantrong" },
];

function tagClass(name) {
  const found = PREDEFINED_TAGS.find(t => t.name === name);
  return found ? found.cls : "tag-custom";
}

// ── Page type info ────────────────────────────────────────────────────────────
const PAGE_TYPE_INFO = {
  friends:            { icon: "👥", label: "Danh sách bạn bè" },
  friend_requests:  { icon: "📬", label: "Lời mời kết bạn" },
  friend_suggestions: { icon: "💡", label: "Gợi ý kết bạn" },
  friends_labels:     { icon: "🏷️", label: "Danh sách bạn (nhãn)" },
  group_members:    { icon: "👤", label: "Thành viên nhóm" },
  group:              { icon: "🏘️", label: "Nhóm Facebook" },
  event_attendees:    { icon: "📅", label: "Người tham dự sự kiện" },
  event:              { icon: "📅", label: "Sự kiện" },
  followers:          { icon: "➕", label: "Người theo dõi" },
  following:          { icon: "➕", label: "Đang theo dõi" },
  people:             { icon: "🧑‍🤝‍🧑", label: "Thư mục People" },
  watch:              { icon: "📺", label: "Watch" },
  reels:              { icon: "🎬", label: "Reels" },
  marketplace:        { icon: "🛒", label: "Marketplace" },
  search:             { icon: "🔎", label: "Tìm kiếm" },
  photo:              { icon: "🖼️", label: "Ảnh / Bình luận" },
  post:               { icon: "📝", label: "Bài viết" },
  other:              { icon: "🔍", label: "Trang Facebook" },
};

// ── Load tags from storage ────────────────────────────────────────────────────
async function loadTags() {
  const data = await chrome.storage.local.get(TAGS_KEY);
  const saved = data[TAGS_KEY] || {};
  userTags   = saved.map    || {};
  customTags = saved.custom || [];
}

async function saveTags() {
  await chrome.storage.local.set({ [TAGS_KEY]: { map: userTags, custom: customTags } });
}

function normalizeScannedMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const inner = raw.map && typeof raw.map === "object" ? raw.map : raw;
  return typeof inner === "object" && !Array.isArray(inner) ? { ...inner } : {};
}

async function loadScannedDbSnapshot() {
  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  scannedDbSnapshot = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
}

async function refreshScannedDiskCountBadge() {
  const d = await chrome.storage.local.get(SCANNED_UIDS_KEY);
  const m = normalizeScannedMap(d[SCANNED_UIDS_KEY]);
  const n = Object.keys(m).length;
  if (scannedDbBadge) scannedDbBadge.textContent = n ? ` (${n})` : "";
}

/** Gộp UID vào storage (không đổi snapshot — lần mở popup sau mới lọc theo các UID này). */
async function persistScannedIdsMerge(ids) {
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

function schedulePersistScannedFromResults() {
  clearTimeout(scannedPersistTimer);
  scannedPersistTimer = setTimeout(() => {
    persistScannedIdsMerge(allUsers.map((u) => u.id)).catch(() => {});
  }, 650);
}

async function clearScannedDatabase() {
  await chrome.storage.local.remove(SCANNED_UIDS_KEY);
  scannedDbSnapshot = {};
  await refreshScannedDiskCountBadge();
  renderAll();
  showStatus(t("scannedDbCleared"), "info");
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

async function getMongoSyncConfig() {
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

async function pushScannedIdsToMongoApi(ids) {
  const cfg = await getMongoSyncConfig();
  if (!cfg.enabled || !cfg.baseUrl) return;
  const uniq = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))];
  if (!uniq.length) return;
  const allowed = await ensureMongoHostPermission(cfg.baseUrl);
  if (!allowed) return;
  const url = `${cfg.baseUrl}/fb-uids/scanned`;
  const headers = { "Content-Type": "application/json" };
  const key = (cfg.apiKey || "").trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  updateMongoSyncIndicator("syncing", 0, 0);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: uniq, scannedAt: Date.now() }),
    });
    if (r.ok) {
      const j = await r.json().catch(() => ({}));
      const synced = (j.upsertedCount ?? 0) + (j.modifiedCount ?? 0) + (j.matchedCount ?? 0);
      updateMongoSyncIndicator("ok", synced, 0);
    } else {
      const txt = await r.text().catch(() => "");
      console.warn("[fb_uid] Mongo API sync HTTP", r.status, txt);
      updateMongoSyncIndicator("error", 0, uniq.length);
    }
  } catch (e) {
    console.warn("[fb_uid] Mongo API sync error", e);
    updateMongoSyncIndicator("error", 0, uniq.length);
  }
}

function updateMongoSyncIndicator(state, synced, failed) {
  const el = document.getElementById("mongoSyncIndicator");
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

async function loadMongoSyncForm() {
  const cfg = await getMongoSyncConfig();
  if (mongoApiBaseInput) mongoApiBaseInput.value = cfg.baseUrl || "";
  if (mongoApiKeyInput) mongoApiKeyInput.value = cfg.apiKey || "";
  if (syncMongoEnabledCb) syncMongoEnabledCb.checked = cfg.enabled;
}

async function saveMongoSyncForm() {
  const baseUrl = normalizeMongoApiBase(mongoApiBaseInput?.value || "");
  const enabled = !!syncMongoEnabledCb?.checked;
  const apiKey = mongoApiKeyInput?.value?.trim() || "";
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

// ── Live update từ content script ────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action !== "liveUpdate") return;

  setScrollingUI(msg.scrolling);
  updateProgress(msg.progress || 0);

  if (msg.stats) renderReactionStats(msg.stats);

  if (msg.done) {
    showStatus(t("scrollDone", { count: msg.count }), "success");
    updateProgress(100);
    setTimeout(() => progressWrap.classList.add("hidden"), 1500);
  }

  if (currentTabId) doScan(currentTabId, true);
});

// ── Khởi động ─────────────────────────────────────────────────────────────────
(async () => {
  await loadTags();
  await loadScannedDbSnapshot();
  await refreshScannedDiskCountBadge();
  const hidePref = await chrome.storage.local.get(SCANNED_HIDE_PREF_KEY);
  if (hideScannedDupesCb) {
    hideScannedDupesCb.checked = hidePref[SCANNED_HIDE_PREF_KEY] !== false;
  }
  const locData = await chrome.storage.local.get(window.FB_UID_I18N.STORAGE_KEY);
  locale = locData[window.FB_UID_I18N.STORAGE_KEY] === "en" ? "en" : "vi";
  updateLocaleButtons();
  applyStaticI18n();
  await loadMongoSyncForm();

  mongoSaveBtn?.addEventListener("click", async () => {
    await saveMongoSyncForm();
    await loadMongoSyncForm();
  });
  mongoTestBtn?.addEventListener("click", async () => {
    const base = normalizeMongoApiBase(mongoApiBaseInput?.value || "");
    if (!base) {
      showStatus(t("mongoTestNeedUrl"), "warning");
      return;
    }
    const ok = await ensureMongoHostPermission(base);
    if (!ok) {
      showStatus(t("mongoPermDenied"), "error");
      return;
    }
    const key = mongoApiKeyInput?.value?.trim() || "";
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

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  if (!/facebook\.com/i.test(tab.url || "")) {
    showStatus(t("needFacebook"), "warning");
    scanBtn.disabled       = true;
    autoScrollBtn.disabled = true;
    scanMetaBar?.classList.add("hidden");
    pageInfo?.classList.add("page-info--disconnected");
    pageInfo?.classList.remove("page-info--connected");
    return;
  }

  currentTabId = tab.id;
  pageInfo.textContent = tab.title || tab.url;
  pageInfo?.classList.remove("page-info--disconnected");
  pageInfo?.classList.add("page-info--connected");

  await doScan(tab.id);

  pollTimer = setInterval(() => {
    if (!isScrolling) doScan(currentTabId, true);
  }, 2000);

  localeVi?.addEventListener("click", async () => {
    locale = "vi";
    await chrome.storage.local.set({ [window.FB_UID_I18N.STORAGE_KEY]: "vi" });
    updateLocaleButtons();
    applyStaticI18n();
    renderAll();
    renderReactionStats(lastStats);
    renderKeywordPostLinksPanel(lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    if (lastScanContext.scanMeta) updateScanMetaBar(lastScanContext.scanMeta);
  });
  localeEn?.addEventListener("click", async () => {
    locale = "en";
    await chrome.storage.local.set({ [window.FB_UID_I18N.STORAGE_KEY]: "en" });
    updateLocaleButtons();
    applyStaticI18n();
    renderAll();
    renderReactionStats(lastStats);
    renderKeywordPostLinksPanel(lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    if (lastScanContext.scanMeta) updateScanMetaBar(lastScanContext.scanMeta);
  });

  excludeSelfUidCb?.addEventListener("change", () => renderAll());

  hideScannedDupesCb?.addEventListener("change", async () => {
    await chrome.storage.local.set({
      [SCANNED_HIDE_PREF_KEY]: !!hideScannedDupesCb.checked,
    });
    renderAll();
  });
  clearScannedDbBtn?.addEventListener("click", async () => {
    if (!confirm(t("scannedDbClearConfirm"))) return;
    await clearScannedDatabase();
  });
  viewScannedArchiveBtn?.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("scanned-archive.html") });
  });

  importJsonBtn?.addEventListener("click", () => importJsonInput?.click());
  importJsonInput?.addEventListener("change", onImportJsonFile);

  tableWrapper.querySelector("thead")?.addEventListener("click", (e) => {
    const th = e.target.closest("th.th-sort");
    if (!th || !th.dataset.sort) return;
    const sk = th.dataset.sort;
    if (tableSort.key === sk) tableSort.dir = tableSort.dir === "asc" ? "desc" : "asc";
    else {
      tableSort.key = sk;
      tableSort.dir = "asc";
    }
    updateSortHeaders();
    renderAll();
  });
})();

function updateLocaleButtons() {
  localeVi?.classList.toggle("active", locale === "vi");
  localeEn?.classList.toggle("active", locale === "en");
}

function applyStaticI18n() {
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const phKey = el.getAttribute("data-i18n-placeholder");
    if (!phKey) return;
    const prefix = el.id === "filterInput" ? "🔍 " : "";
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
  if (scanBtn) scanBtn.title = t("scanBtnTitle");
  if (autoScrollBtn) autoScrollBtn.title = t("autoScrollBtnTitle");
  if (importJsonBtn) {
    importJsonBtn.innerHTML = "&#128229; " + t("importJson");
    importJsonBtn.title = t("importJsonTitle");
  }
  if (clearBtn) clearBtn.title = t("clearTitle");
  if (!isScrolling) scrollText.textContent = t("scrollStart");
  if (!scanBtn?.disabled) scanText.textContent = t("scan");
}

function updateSortHeaders() {
  document.querySelectorAll("thead th.th-sort").forEach((th) => {
    th.classList.remove("sorted-asc", "sorted-desc");
    if (tableSort.key && th.dataset.sort === tableSort.key) {
      th.classList.add(tableSort.dir === "asc" ? "sorted-asc" : "sorted-desc");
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
  const file = importJsonInput?.files?.[0];
  if (importJsonInput) importJsonInput.value = "";
  if (!file || !currentTabId) return;
  try {
    const text = await file.text();
    const records = parseImportPayload(text);
    const res = await chrome.tabs.sendMessage(currentTabId, { action: "importUsers", records });
    if (!res?.ok) throw new Error("send");
    for (const rec of records) {
      if (!Array.isArray(rec.tags) || !rec.id) continue;
      const id = String(rec.id);
      if (!userTags[id]) userTags[id] = [];
      rec.tags.forEach((tag) => {
        if (tag && !userTags[id].includes(tag)) userTags[id].push(tag);
      });
    }
    await saveTags();
    await doScan(currentTabId, true);
    showStatus(t("importOk", { a: res.added, m: res.merged, s: res.skipped }), "success");
  } catch (e) {
    const msg = e?.message === "schema" ? t("importBad") : t("importReadErr");
    showStatus(msg, "error");
  }
}

window.addEventListener("unload", () => {
  clearInterval(pollTimer);
  if (isScrolling && currentTabId) {
    chrome.tabs.sendMessage(currentTabId, { action: "stopScroll" }).catch(() => {});
  }
});

// ── Auto-scroll ───────────────────────────────────────────────────────────────
autoScrollBtn.addEventListener("click", async () => {
  if (!currentTabId) return;
  if (isScrolling) {
    await chrome.tabs.sendMessage(currentTabId, { action: "stopScroll" }).catch(() => {});
    setScrollingUI(false);
    updateProgress(100);
    setTimeout(() => progressWrap.classList.add("hidden"), 1000);
    showStatus(t("scrollStopped"), "info");
  } else {
    setScrollingUI(true);
    progressWrap.classList.remove("hidden");
    updateProgress(0);
    showStatus(t("scrollActive"), "info");
    await chrome.tabs.sendMessage(currentTabId, { action: "startScroll" }).catch(() => {
      showStatus(t("scrollConnErr"), "error");
      setScrollingUI(false);
    });
  }
});

// ── Quét thủ công ─────────────────────────────────────────────────────────────
scanBtn.addEventListener("click", async () => {
  if (currentTabId) await doScan(currentTabId);
});

// ── Xóa dữ liệu ──────────────────────────────────────────────────────────────
clearBtn.addEventListener("click", async () => {
  if (currentTabId) {
    await chrome.tabs.sendMessage(currentTabId, { action: "clear" }).catch(() => {});
  }
  allUsers = []; filtered = []; selectedUids.clear(); reactionFilter = null;
  lastActiveKeywordsPosts = [];
  lastActiveNegativeKeywordsPosts = [];
  lastActiveKeywordsComments = [];
  lastActiveNegativeKeywordsComments = [];
  lastKeywordPostLinks = [];
  lastKeywordCommentUids = [];
  lastPostCommentRows = [];
  renderKeywordPostLinksPanel([]);
  renderKeywordCommentUidsPanel();
  if (keywordInputPosts) keywordInputPosts.value = "";
  if (postUrlCommentInput) postUrlCommentInput.value = "";
  if (keywordInputComments) keywordInputComments.value = "";
  if (negativeKeywordInputComments) negativeKeywordInputComments.value = "";
  if (keywordStatusPosts) keywordStatusPosts.classList.add("hidden");
  if (keywordStatusComments) keywordStatusComments.classList.add("hidden");
  if (onlyNumericUidCb) onlyNumericUidCb.checked = false;
  lastScanContext = { ...lastScanContext, scanMeta: null, keywordScanMode: "" };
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
    activeTab = btn.dataset.tab;
    renderAll();
  });
});

// ── Filter input ──────────────────────────────────────────────────────────────
filterInput.addEventListener("input", renderAll);
onlyNumericUidCb?.addEventListener("change", renderAll);

// ── Select all (button in filter row) ────────────────────────────────────────
selectAllBtn.addEventListener("click", () => {
  const allSelected = filtered.every(u => selectedUids.has(u.id));
  if (allSelected) {
    filtered.forEach(u => selectedUids.delete(u.id));
    selectAllBtn.textContent = "☐";
    checkAllBox.checked = false;
  } else {
    filtered.forEach(u => selectedUids.add(u.id));
    selectAllBtn.textContent = "☑";
    checkAllBox.checked = true;
  }
  renderAll();
});

// ── Check all (thead checkbox) ────────────────────────────────────────────────
checkAllBox.addEventListener("change", () => {
  if (checkAllBox.checked) {
    filtered.forEach(u => selectedUids.add(u.id));
    selectAllBtn.textContent = "☑";
  } else {
    filtered.forEach(u => selectedUids.delete(u.id));
    selectAllBtn.textContent = "☐";
  }
  renderAll();
});

// ── Table click delegation ────────────────────────────────────────────────────
resultsBody.addEventListener("click", (e) => {
  // Copy button
  const copyBtn = e.target.closest(".copy-btn");
  if (copyBtn) { flashCopy(copyBtn, copyBtn.dataset.uid, "✓"); return; }

  // UID cell click → copy
  const td = e.target.closest(".uid-cell");
  if (td) { flashCopy(td, td.dataset.uid); return; }

  // Checkbox
  const cb = e.target.closest(".row-cb");
  if (cb) {
    const uid = cb.dataset.uid;
    if (cb.checked) selectedUids.add(uid);
    else            selectedUids.delete(uid);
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
    const orig = el.textContent;
    el.textContent = label;
    setTimeout(() => (el.textContent = orig), 900);
  });
}

// ── Copy all ─────────────────────────────────────────────────────────────────
copyAllBtn.addEventListener("click", () => {
  const list = selectedUids.size > 0
    ? filtered.filter(u => selectedUids.has(u.id))
    : filtered;
  const text = list.map(u => u.id).join("\n");
  navigator.clipboard.writeText(text).then(() => {
    const orig = copyAllBtn.innerHTML;
    copyAllBtn.textContent = `✓ Đã copy ${list.length}`;
    setTimeout(() => (copyAllBtn.innerHTML = orig), 1500);
  });
});

// ── Export CSV (CRM-friendly: thêm score / lead / source) ────────────────────
exportCsvBtn.addEventListener("click", () => {
  const list = exportList();
  if (!list.length) return;
  const bom = "\uFEFF";
  const header = "STT,UID,Tên,Loại,Reaction,Nhãn,URL Profile,Score,Lead,Source,All Sources,Source Page,Context,First Seen,Last Seen,KeywordPosts,KeywordSnippets";
  const rows = list.map((u, i) => {
    const name        = (u.name || "").replace(/"/g, '""');
    const type        = u.verified ? "UID" : "Username";
    const reaction    = u.reaction || "ALL";
    const tags        = (userTags[u.id] || []).join("|");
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
    tags: [...(userTags[u.id] || [])],
    firstSeenAt: u.firstSeenAt ? new Date(u.firstSeenAt).toISOString() : null,
    lastSeenAt: u.lastSeenAt   ? new Date(u.lastSeenAt).toISOString()  : null,
    scannedFromUrl: u.scannedFromUrl || null,
    scannedFromUrls: Array.isArray(u.scannedFromUrls) && u.scannedFromUrls.length ? u.scannedFromUrls : undefined,
    scannedFromContext: u.scannedFromContext || null,
    scannedFromName: u.scannedFromName || null,
    keywordPostHits: u.keywordPostHits?.length ? u.keywordPostHits : undefined,
    keywordCommentSnippets: u.keywordCommentSnippets?.length ? u.keywordCommentSnippets : undefined,
  }));
  const sm = lastScanContext.scanMeta;
  return {
    schema: "fb_uid_export@v1",
    exportedAt: new Date().toISOString(),
    extension: { name: manifest.name, version: manifest.version },
    sourcePage: {
      url: lastScanContext.url || "",
      title: lastScanContext.title || "",
      pageType: lastScanContext.pageType || "",
      pageContext: lastScanContext.pageContext || "",
      keywordScanMode: lastScanContext.keywordScanMode || "",
      activeKeywordsPosts: lastActiveKeywordsPosts.length ? lastActiveKeywordsPosts : undefined,
      activeNegativeKeywordsPosts: lastActiveNegativeKeywordsPosts.length
        ? lastActiveNegativeKeywordsPosts
        : undefined,
      activeKeywordsComments: lastActiveKeywordsComments.length
        ? lastActiveKeywordsComments
        : undefined,
      activeNegativeKeywordsComments: lastActiveNegativeKeywordsComments.length
        ? lastActiveNegativeKeywordsComments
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
            lastActiveNegativeKeywordsPosts.length + lastActiveNegativeKeywordsComments.length,
        }
      : null,
    keywordPostLinks: lastKeywordPostLinks.length ? lastKeywordPostLinks : undefined,
    keywordCommentUids: lastKeywordCommentUids.length ? lastKeywordCommentUids : undefined,
    postCommentRows: lastPostCommentRows.length ? lastPostCommentRows : undefined,
    recordCount: list.length,
    records: list,
  };
}

exportJsonBtn.addEventListener("click", () => {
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
exportAdsBtn.addEventListener("click", () => {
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
exportTxtBtn.addEventListener("click", () => {
  const list = exportList();
  if (!list.length) return;
  downloadFile(list.map(u => u.id).join("\n"), `fb_uid_${Date.now()}.txt`, "text/plain");
});

// ── Mở nhiều profile ──────────────────────────────────────────────────────────
openProfilesBtn.addEventListener("click", async () => {
  const list = selectedUids.size > 0
    ? filtered.filter(u => selectedUids.has(u.id))
    : filtered;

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
saveBtn.addEventListener("click", async () => {
  if (!allUsers.length) return;
  const now  = new Date();
  const date = now.toLocaleDateString("vi-VN") + " " + now.toLocaleTimeString("vi-VN", { hour:"2-digit", minute:"2-digit" });
  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  const session = {
    id:        now.getTime(),
    date,
    url:       tab?.url   || "",
    title:     tab?.title || "Facebook",
    pageType:  pageTypeBar.classList.contains("hidden") ? "other" : (pageTypeLabel.textContent || "other"),
    count:     allUsers.length,
    uidCount:  allUsers.filter(u => u.verified).length,
    slugCount: allUsers.filter(u => !u.verified).length,
    users:     allUsers.map(u => ({ id:u.id, name:u.name, verified:u.verified, url:u.url||"" })),
  };
  const data     = await chrome.storage.local.get(STORAGE_KEY);
  const sessions = data[STORAGE_KEY] || [];
  sessions.unshift(session);
  await chrome.storage.local.set({ [STORAGE_KEY]: sessions });
  const orig = saveBtn.innerHTML;
  saveBtn.innerHTML = "✓ Đã lưu!";
  saveBtn.disabled  = true;
  setTimeout(() => { saveBtn.innerHTML = orig; saveBtn.disabled = false; }, 2000);
});

// ── Lịch sử ──────────────────────────────────────────────────────────────────
historyBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("history.html") });
});

// ── Tag dropdown ──────────────────────────────────────────────────────────────
function allTagNames() {
  return [...PREDEFINED_TAGS.map(t => t.name), ...customTags];
}

function openTagDropdown(uid, anchorEl) {
  if (tagTargetUid === uid && !tagDropdown.classList.contains("hidden")) {
    closeTagDropdown(); return;
  }
  tagTargetUid = uid;
  renderTagList(uid);
  tagDropdown.classList.remove("hidden");
  tagInput.value = "";

  // Position near the anchor
  const rect = anchorEl.getBoundingClientRect();
  tagDropdown.style.left = Math.min(rect.left, window.innerWidth - 200) + "px";
  tagDropdown.style.top  = (rect.bottom + 4) + "px";
}

function closeTagDropdown() {
  tagDropdown.classList.add("hidden");
  tagTargetUid = null;
}

function renderTagList(uid) {
  tagList.innerHTML = "";
  const tags = userTags[uid] || [];
  allTagNames().forEach(name => {
    const isSelected = tags.includes(name);
    const cls = tagClass(name);
    const item = document.createElement("div");
    item.className = `tag-item ${cls}${isSelected ? " selected" : ""}`;
    item.textContent = name;
    item.addEventListener("click", () => toggleTag(uid, name, item));
    tagList.appendChild(item);
  });
}

function toggleTag(uid, name, itemEl) {
  if (!userTags[uid]) userTags[uid] = [];
  const idx = userTags[uid].indexOf(name);
  if (idx >= 0) {
    userTags[uid].splice(idx, 1);
    itemEl.classList.remove("selected");
  } else {
    userTags[uid].push(name);
    itemEl.classList.add("selected");
  }
  saveTags();
  refreshTagCellFor(uid);
}

function refreshTagCellFor(uid) {
  const cell = resultsBody.querySelector(`.tag-cell[data-uid="${CSS.escape(uid)}"]`);
  if (!cell) return;
  cell.innerHTML = buildTagBadges(uid);
}

function buildTagBadges(uid) {
  const tags = userTags[uid] || [];
  if (!tags.length) return `<span style="color:#bbb;font-size:11px">＋ Nhãn</span>`;
  return `<div class="tag-badges">${tags.map(t =>
    `<span class="tag-badge ${tagClass(t)}">${escHtml(t)}</span>`
  ).join("")}</div>`;
}

// Add new custom tag
tagAddBtn.addEventListener("click", addCustomTag);
tagInput.addEventListener("keydown", e => { if (e.key === "Enter") addCustomTag(); });

function addCustomTag() {
  const name = tagInput.value.trim();
  if (!name || allTagNames().includes(name)) { tagInput.value = ""; return; }
  customTags.push(name);
  saveTags();
  tagInput.value = "";
  if (tagTargetUid) renderTagList(tagTargetUid);
}

// Close dropdown on outside click
document.addEventListener("click", (e) => {
  if (!tagDropdown.contains(e.target) && !e.target.closest(".tag-cell")) {
    closeTagDropdown();
  }
});

// ── Reaction stats bar ────────────────────────────────────────────────────────
function renderReactionStats(stats) {
  lastStats = stats || {};
  const types = Object.entries(lastStats).filter(([k, v]) => k !== "ALL" && v > 0);
  if (!types.length) { reactionStats.classList.add("hidden"); return; }
  reactionStats.classList.remove("hidden");
  reactionStats.innerHTML = "";

  // "Tất cả" chip
  const allItem = document.createElement("div");
  allItem.className = `reaction-stat-item${reactionFilter === null ? " active" : ""}`;
  allItem.innerHTML = `<span class="r-emoji">${REACTION_EMOJI.ALL}</span><span class="r-count">${t("reactionAll")}</span>`;
  allItem.addEventListener("click", () => { reactionFilter = null; renderReactionStats(lastStats); renderAll(); });
  reactionStats.appendChild(allItem);

  types.sort((a, b) => b[1] - a[1]);
  types.forEach(([key, count]) => {
    const item = document.createElement("div");
    item.className = `reaction-stat-item${reactionFilter === key ? " active" : ""}`;
    item.innerHTML = `<span class="r-emoji">${REACTION_EMOJI[key] || "❓"}</span><span class="r-count">${count}</span>`;
    item.addEventListener("click", () => {
      reactionFilter = (reactionFilter === key) ? null : key;
      renderReactionStats(lastStats);
      renderAll();
    });
    reactionStats.appendChild(item);
  });
}

// ── Scan function ─────────────────────────────────────────────────────────────
async function doScan(tabId, silent = false) {
  if (!silent) setScanLoading(true);
  try {
    const res = await chrome.tabs.sendMessage(tabId, { action: "getResults" });
    const prev = allUsers.length;
    allUsers = res.users || [];
    lastActiveKeywordsPosts = Array.isArray(res.activeKeywordsPosts) ? res.activeKeywordsPosts : [];
    lastActiveNegativeKeywordsPosts = Array.isArray(res.activeNegativeKeywordsPosts)
      ? res.activeNegativeKeywordsPosts
      : [];
    lastActiveKeywordsComments = Array.isArray(res.activeKeywordsComments)
      ? res.activeKeywordsComments
      : [];
    lastActiveNegativeKeywordsComments = Array.isArray(res.activeNegativeKeywordsComments)
      ? res.activeNegativeKeywordsComments
      : [];
    myFacebookUid = res.myUid || null;
    lastScanContext = {
      url: res.url || "",
      title: res.title || "",
      pageType: res.pageType || "",
      pageContext: res.pageContext || "",
      keywordScanMode: res.keywordScanMode || "",
      scanMeta: res.scanMeta || null,
    };
    lastKeywordPostLinks = Array.isArray(res.keywordPostLinks) ? res.keywordPostLinks : [];
    lastKeywordCommentUids = Array.isArray(res.keywordCommentUids) ? res.keywordCommentUids : [];
    lastPostCommentRows = Array.isArray(res.postCommentRows) ? res.postCommentRows : [];
    renderKeywordPostLinksPanel(lastKeywordPostLinks);
    renderKeywordCommentUidsPanel();
    updateScanMetaBar(res.scanMeta);

    if (res.hasDialog) {
      pageTypeIcon.textContent  = "😍";
      pageTypeLabel.textContent = t("scanningDialog", { label: res.dialogLabel || "Reaction" });
      pageTypeBar.classList.remove("hidden");
    } else if (res.pageType && res.pageType !== "other") {
      const info = PAGE_TYPE_INFO[res.pageType];
      if (info) {
        pageTypeIcon.textContent  = info.icon;
        pageTypeLabel.textContent = pageTypeI18n(res.pageType);
        pageTypeBar.classList.remove("hidden");
      }
    }

    if (res.scrolling !== undefined) setScrollingUI(res.scrolling);
    if (res.stats) renderReactionStats(res.stats);

    renderAll();
    schedulePersistScannedFromResults();

    if (!silent) {
      if (allUsers.length === 0) {
        showStatus(t("noUidFound"), "warning");
      } else {
        showStatus(t("foundN", { n: allUsers.length }), "success");
      }
    } else if (allUsers.length > prev) {
      showStatus(t("foundUpdating", { n: allUsers.length }), "success");
    }
  } catch {
    if (!silent) {
      showStatus(t("csError"), "error");
    }
  } finally {
    if (!silent) setScanLoading(false);
  }
}

// ── Render bảng ──────────────────────────────────────────────────────────────
function renderAll() {
  const q = filterInput.value.trim().toLowerCase();

  let base = allUsers;
  if (activeTab === "uid")    base = allUsers.filter(u => u.verified);
  if (activeTab === "slug")   base = allUsers.filter(u => !u.verified);
  if (activeTab === "tagged") base = allUsers.filter(u => (userTags[u.id] || []).length > 0);

  // Chỉ giữ UID số (profile) — bỏ dòng @username
  if (onlyNumericUidCb?.checked) base = base.filter((u) => u.verified);

  if (excludeSelfUidCb?.checked && myFacebookUid) {
    base = base.filter((u) => !(u.verified && String(u.id) === String(myFacebookUid)));
  }

  if (hideScannedDupesCb?.checked && scannedDbSnapshot && Object.keys(scannedDbSnapshot).length) {
    base = base.filter((u) => !scannedDbSnapshot[u.id]);
  }

  // Reaction filter
  if (reactionFilter) base = base.filter(u => u.reaction === reactionFilter);

  // Text filter
  filtered = q
    ? base.filter(u => {
        const tagStr = (userTags[u.id] || []).join(" ").toLowerCase();
        const hitStr = (u.keywordPostHits || [])
          .map((h) => `${h.url || ""} ${h.title || ""} ${h.preview || ""}`)
          .join(" ")
          .toLowerCase();
        const snipStr = (u.keywordCommentSnippets || []).join(" ").toLowerCase();
        return u.id.includes(q) || (u.name || "").toLowerCase().includes(q) || tagStr.includes(q)
          || hitStr.includes(q) || snipStr.includes(q);
      })
    : [...base];

  if (tableSort.key) {
    const dir = tableSort.dir === "asc" ? 1 : -1;
    const sk = tableSort.key;
    filtered.sort((a, b) => {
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
  let nUid = 0, nTagged = 0;
  for (const u of allUsers) {
    if (u.verified) nUid++;
    if ((userTags[u.id] || []).length > 0) nTagged++;
  }
  const nSlug = allUsers.length - nUid;
  cntAll.textContent    = allUsers.length;
  cntUid.textContent    = nUid;
  cntSlug.textContent   = nSlug;
  cntTagged.textContent = nTagged;

  // Show/hide sections
  guide.classList.toggle("hidden", allUsers.length > 0);
  statsBar.classList.toggle("hidden", allUsers.length === 0);
  tableWrapper.classList.toggle("hidden", filtered.length === 0);

  clearBtn.disabled        = allUsers.length === 0;
  exportCsvBtn.disabled    = filtered.length === 0;
  if (exportJsonBtn) exportJsonBtn.disabled = filtered.length === 0;
  exportAdsBtn.disabled    = !filtered.some((u) => u.verified);
  exportTxtBtn.disabled    = filtered.length === 0;
  copyAllBtn.disabled      = filtered.length === 0;
  openProfilesBtn.disabled = filtered.length === 0;
  saveBtn.disabled         = allUsers.length === 0;
  // Enrich chỉ hoạt động khi có UID số
  enrichBtn.disabled = !allUsers.some(u => u.verified);

  if (excludeSelfUidCb) {
    excludeSelfUidCb.disabled = !myFacebookUid;
    if (!myFacebookUid) excludeSelfUidCb.checked = false;
  }

  // Sync checkAll checkbox
  const anySelected = filtered.some(u => selectedUids.has(u.id));
  const allSelected = filtered.length > 0 && filtered.every(u => selectedUids.has(u.id));
  checkAllBox.checked       = allSelected;
  checkAllBox.indeterminate = anySelected && !allSelected;
  selectAllBtn.textContent  = allSelected ? "☑" : "☐";

  // Update open profiles / copy button labels
  const selCount = selectedUids.size;
  openProfilesBtn.innerHTML = selCount > 0
    ? `🔗 Mở ${selCount} profile`
    : `🔗 Mở profile`;

  // Render rows — batch via DocumentFragment to minimize reflows
  const frag = document.createDocumentFragment();
  filtered.forEach(u => {
    const tr = document.createElement("tr");
    if (selectedUids.has(u.id)) tr.classList.add("checked");

    const avatarEl = u.avatar
      ? `<img class="avatar" src="${escHtml(u.avatar)}" alt="" loading="lazy" onerror="this.style.display='none'">`
      : `<div class="avatar-ph">👤</div>`;

    const reactionEmoji = REACTION_EMOJI[u.reaction] || "";

    const scoreCell =
      u.score != null ? escHtml(String(u.score)) : "<span style='color:#bbb'>—</span>";

    tr.innerHTML = `
      <td><input type="checkbox" class="row-cb" data-uid="${escHtml(u.id)}"${selectedUids.has(u.id) ? " checked" : ""}></td>
      <td>${avatarEl}</td>
      <td class="uid-cell" data-uid="${escHtml(u.id)}" title="Click để copy">${escHtml(u.id)}</td>
      <td class="name-cell" title="${escHtml(u.name || "")}">${escHtml(u.name) || "<em style='color:#bbb'>—</em>"}</td>
      <td class="reaction-cell" title="${u.reaction || ""}">${reactionEmoji}</td>
      <td class="score-cell">${scoreCell}</td>
      <td class="keyword-post-cell">${formatKeywordPostCell(u)}</td>
      <td class="tag-cell" data-uid="${escHtml(u.id)}">${buildTagBadges(u.id)}</td>
      <td class="copy-cell"><button class="copy-btn" data-uid="${escHtml(u.id)}" title="Copy">📋</button></td>
    `;
    frag.appendChild(tr);
  });
  resultsBody.replaceChildren(frag);
  updateSortHeaders();
  updateBadgeAfterRender();
}

function updateBadgeAfterRender() {
  const count = hideScannedDupesCb?.checked ? filtered.length : allUsers.length;
  updateBadge(count);
}

function updateSelectionUI() {
  const selCount    = filtered.filter(u => selectedUids.has(u.id)).length;
  const allSel      = filtered.length > 0 && selCount === filtered.length;
  checkAllBox.checked       = allSel;
  checkAllBox.indeterminate = selCount > 0 && !allSel;
  selectAllBtn.textContent  = allSel ? "☑" : "☐";
  openProfilesBtn.innerHTML = selectedUids.size > 0
    ? `🔗 Mở ${selectedUids.size} profile`
    : `🔗 Mở profile`;
}

function exportList() {
  return selectedUids.size > 0
    ? filtered.filter(u => selectedUids.has(u.id))
    : filtered;
}

// ── UI helpers ────────────────────────────────────────────────────────────────
function showStatus(msg, type = "info") {
  statusEl.textContent = msg;
  statusEl.className   = `status ${type}`;
  statusEl.classList.remove("hidden");
}

function formatScanMetaLine(scanMeta) {
  if (!scanMeta) return "";
  if (scanMeta.scanError) {
    const s = String(scanMeta.scanError);
    return s.length > 180 ? `${s.slice(0, 177)}…` : s;
  }
  if (!scanMeta.fullScanAt) return "";
  const locStr = locale === "en" ? "en-US" : "vi-VN";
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
  if (!keywordPostLinksPanel || !keywordPostLinksList || !keywordPostLinksTitle) return;
  const list = Array.isArray(links) ? links : [];
  if (!list.length) {
    keywordPostLinksPanel.classList.add("hidden");
    keywordPostLinksList.innerHTML = "";
    return;
  }
  keywordPostLinksTitle.textContent = t("keywordPostLinksTitleCount", { n: list.length });
  keywordPostLinksList.innerHTML = "";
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
    keywordPostLinksList.appendChild(li);
  });
  keywordPostLinksPanel.classList.remove("hidden");
}

function getCommentPanelDisplayRows() {
  if (lastPostCommentRows.length) {
    return lastPostCommentRows.map((r) => ({
      uid: r.uid,
      name: r.name || "",
      commentText: r.commentText || "",
    }));
  }
  return lastKeywordCommentUids.map((x) => ({
    uid: x.uid,
    name: x.name || "",
    commentText: x.snippet || "",
  }));
}

function renderKeywordCommentUidsPanel() {
  if (!keywordCommentUidsPanel || !keywordCommentUidsList || !keywordCommentUidsTitle) return;
  const list = getCommentPanelDisplayRows();
  if (!list.length) {
    keywordCommentUidsPanel.classList.add("hidden");
    keywordCommentUidsList.innerHTML = "";
    return;
  }
  const titleKey = lastPostCommentRows.length ? "postCommentRowsTitleCount" : "keywordCommentUidsTitleCount";
  keywordCommentUidsTitle.textContent = t(titleKey, { n: list.length });
  keywordCommentUidsList.innerHTML = "";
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
    keywordCommentUidsList.appendChild(li);
  });
  keywordCommentUidsPanel.classList.remove("hidden");
}

function updateScanMetaBar(scanMeta) {
  if (!scanMetaBar || !scanMetaText) return;
  const line = formatScanMetaLine(scanMeta);
  const diag = formatDiagnosticsLine(scanMeta);
  scanMetaText.textContent = line;
  if (diagnosticsText) {
    diagnosticsText.textContent = diag;
    diagnosticsText.classList.toggle("hidden", !diag);
  }
  const show = !!(line || diag);
  scanMetaBar.classList.toggle("hidden", !show);
}

function setScanLoading(on) {
  scanBtn.disabled     = on;
  scanIcon.innerHTML   = on ? '<span class="spinner"></span>' : "🔍";
  scanText.textContent = on ? t("scanLoading") : t("scan");
}

function setScrollingUI(on) {
  isScrolling = on;
  if (on) {
    scrollIcon.textContent = "⏹";
    scrollText.textContent = t("scrollStop");
    autoScrollBtn.classList.replace("btn-green", "btn-orange");
    autoScrollBtn.classList.add("pulsing");
  } else {
    scrollIcon.textContent = "▶";
    scrollText.textContent = t("scrollStart");
    autoScrollBtn.classList.replace("btn-orange", "btn-green");
    autoScrollBtn.classList.remove("pulsing");
  }
}

function updateProgress(pct) {
  progressBar.style.width  = pct + "%";
  progressText.textContent = pct + "%";
}

function updateBadge(count) {
  if (count > 0) {
    countBadge.textContent = count;
    countBadge.classList.remove("hidden");
    countBadge.classList.add("bump");
    setTimeout(() => countBadge.classList.remove("bump"), 300);
  } else {
    countBadge.classList.add("hidden");
  }
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Hiển thị link bài + đoạn comment khớp keyword (dữ liệu từ content.js). */
function formatKeywordPostCell(u) {
  const hi = globalThis.FB_UID_HIGHLIGHT?.highlightKeywordsInText;
  const kwArr = [
    ...new Set([
      ...(lastActiveKeywordsPosts || []),
      ...(lastActiveKeywordsComments || []),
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

// ── Quét mục tiêu ─────────────────────────────────────────────────────────────
const targetToggle   = document.getElementById("targetToggle");
const targetArrow    = document.getElementById("targetArrow");
const targetPanel    = document.getElementById("targetPanel");
const targetType     = document.getElementById("targetType");
const targetId       = document.getElementById("targetId");
const targetPreview  = document.getElementById("targetPreview");
const openTargetBtn  = document.getElementById("openTargetBtn");
const keywordInputPosts = document.getElementById("keywordInputPosts");
const postUrlCommentInput = document.getElementById("postUrlCommentInput");
const keywordInputComments = document.getElementById("keywordInputComments");
const negativeKeywordInputComments = document.getElementById("negativeKeywordInputComments");
const scanCommentByPostBtn = document.getElementById("scanCommentByPostBtn");
const scanCurrentPageCommentsBtn = document.getElementById("scanCurrentPageCommentsBtn");
const scanCurrentPageProgress = document.getElementById("scanCurrentPageProgress");
const keywordStatusPosts = document.getElementById("keywordStatusPosts");
const keywordStatusComments = document.getElementById("keywordStatusComments");
const openDashboardBtn       = document.getElementById("openDashboardBtn");
const exportTeamTagsBtn      = document.getElementById("exportTeamTagsBtn");
const importTeamTagsBtn      = document.getElementById("importTeamTagsBtn");
const importTeamTagsInput    = document.getElementById("importTeamTagsInput");

function parseCommaList(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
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

  // Bước 2: Cuộn + extract lặp đến khi count ổn định
  let prevCount = lastExtract.count ?? 0;
  let stable = 0;
  for (let i = 0; i < 38; i++) {
    await sleep(900);
    try {
      await chrome.tabs.sendMessage(tabId, { action: "scrollPostCommentsBurst" }).catch(() => {});
      const ex = await chrome.tabs.sendMessage(tabId, { action: "extractPostComments" });
      if (ex?.ok) lastExtract = ex;
      const c = ex?.count ?? 0;
      if (c === prevCount) stable++;
      else { stable = 0; prevCount = c; }
      // Bug 3 fix: thoát sớm cả khi count > 0 ổn định VÀ khi count = 0 ổn định quá lâu
      if (c > 0 && stable >= 5) break;        // ổn định có dữ liệu → xong
      if (c === 0 && stable >= 10) break;     // stuck ở 0 quá 10 lần (~9s) → bỏ cuộn
    } catch {
      /* retry */
    }
  }

  const rows = Array.isArray(lastExtract.rows) ? lastExtract.rows : [];
  return { rows, lastExtract };
}

// Toggle panel
targetToggle.addEventListener("click", () => {
  const isHidden = targetPanel.classList.toggle("hidden");
  targetArrow.classList.toggle("open", !isHidden);
});

// Placeholder theo loại
const TARGET_PLACEHOLDER = {
  followers:        "username hoặc URL profile (vd: nguyen.van.a)",
  following:        "username hoặc URL profile",
  group_members:    "Group ID hoặc URL nhóm (vd: 123456789)",
  event_going:      "Event ID hoặc URL sự kiện",
  event_interested: "Event ID hoặc URL sự kiện",
  custom:           "Dán URL Facebook bất kỳ...",
};

targetType.addEventListener("change", () => {
  targetId.placeholder = TARGET_PLACEHOLDER[targetType.value] || "";
  updateTargetPreview();
});
targetId.addEventListener("input", updateTargetPreview);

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
  const url = buildTargetUrl(targetType.value, targetId.value);
  if (url) {
    targetPreview.textContent = "🔗 " + url;
    targetPreview.classList.remove("hidden");
  } else {
    targetPreview.classList.add("hidden");
  }
}

// ── Helpers cho target scan ───────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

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
openTargetBtn.addEventListener("click", async () => {
  const url = buildTargetUrl(targetType.value, targetId.value);
  if (!url) {
    showStatus("Nhập username / ID hợp lệ rồi thử lại.", "warning");
    return;
  }

  const orig = openTargetBtn.innerHTML;
  openTargetBtn.disabled = true;
  openTargetBtn.innerHTML = '<span class="spinner"></span> Đang mở...';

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
    currentTabId = newTabId;
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!isScrolling) doScan(currentTabId, true);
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
    openTargetBtn.disabled = false;
    openTargetBtn.innerHTML = orig;
  }
});

copyKeywordPostLinksBtn?.addEventListener("click", async () => {
  if (!lastKeywordPostLinks.length) return;
  const text = lastKeywordPostLinks.map((x) => x.url).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showStatus(t("keywordPostLinksCopied"), "success");
  } catch {
    showStatus("Clipboard error", "error");
  }
});

exportKeywordPostLinksTxtBtn?.addEventListener("click", () => {
  if (!lastKeywordPostLinks.length) return;
  const lines = lastKeywordPostLinks.map((x) => {
    const prev = x.preview ? String(x.preview).replace(/\s+/g, " ").trim() : "";
    return prev ? `${x.url}\t${prev}` : x.url;
  });
  downloadFile(lines.join("\n"), `fb_keyword_posts_${Date.now()}.txt`, "text/plain;charset=utf-8");
  showStatus(t("keywordPostLinksExported"), "success");
});

copyKeywordCommentUidsBtn?.addEventListener("click", async () => {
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

exportKeywordCommentUidsTxtBtn?.addEventListener("click", () => {
  const rows = getCommentPanelDisplayRows();
  if (!rows.length) return;
  const lines = rows.map((r) => {
    const id = String(r.uid || "").trim();
    const nm = r.name ? String(r.name).replace(/\s+/g, " ").trim() : "";
    const ct = r.commentText ? String(r.commentText).replace(/\s+/g, " ").trim() : "";
    return [id, nm, ct].join("\t");
  });
  const base =
    lastPostCommentRows.length ? "fb_post_comment_rows" : "fb_keyword_comment_uids";
  downloadFile(lines.join("\n"), `${base}_${Date.now()}.txt`, "text/plain;charset=utf-8");
  showStatus(t("keywordCommentUidsExported"), "success");
});

async function runKeywordScanFromPopup() {
  const raw = (keywordInputPosts?.value || "").trim();
  if (!raw) {
    showStatus(t("keywordNeed"), "warning");
    return;
  }
  if (!currentTabId) {
    showStatus(t("needFacebook"), "error");
    return;
  }

  const keywords = parseCommaList(raw);
  const negativeKeywords = [];
  const activeBtn = scanKeywordPostsBtn;
  const orig = activeBtn ? activeBtn.innerHTML : "";
  if (activeBtn) {
    activeBtn.disabled = true;
    activeBtn.innerHTML = '<span class="spinner"></span>';
  }

  try {
    const res = await chrome.tabs.sendMessage(currentTabId, {
      action: "setKeywords",
      keywords,
      negativeKeywords,
      mode: "posts",
    });
    const count = res?.matched ?? 0;
    if (keywordStatusPosts) {
      keywordStatusPosts.textContent = t("keywordStatusPosts", { count, kw: keywords.join(", ") });
      keywordStatusPosts.classList.remove("hidden");
    }
    await doScan(currentTabId);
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

/** Chỉ giữ BL có chứa ít nhất một từ khóa dương, và không chứa từ loại.
 *  Dùng normalizeText (NFC + trim + lowercase) để khớp đúng tiếng Việt. */
function normalizeFilterText(s) {
  try {
    return String(s || "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
  } catch {
    return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  }
}

function filterPostCommentRowsByKeywords(rows, keywords, negativeKeywords) {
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

/**
 * Tải permalink → cuộn hết BL đọc được từ DOM → lọc theo từ khóa → lưu & mở trang thống kê.
 * Nếu 0 dòng sau quét DOM: tự mở tab mới permalink rồi quét lại.
 */
async function runExtractPostCommentsFromUrl() {
  const url = normalizeFacebookPostUrl(postUrlCommentInput?.value || "");
  if (!url) {
    showStatus(t("postCommentNeedUrl"), "warning");
    return;
  }

  const kws = parseCommaList(keywordInputComments?.value || "");
  const negKws = parseCommaList(negativeKeywordInputComments?.value || "");
  if (!kws.length) {
    showStatus(t("keywordCommentNeed"), "warning");
    return;
  }

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let targetTabId = activeTab?.id;
  if (!targetTabId) {
    showStatus(t("needFacebook"), "error");
    return;
  }
  const curUrlEarly = activeTab.url || "";
  if (/^chrome:\/\//i.test(curUrlEarly) && !/newtab/i.test(curUrlEarly)) {
    showStatus(t("postCommentNeedFacebookTab"), "warning");
    return;
  }

  const btn = scanCommentByPostBtn;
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

    lastPostCommentRows = rows;
    renderKeywordCommentUidsPanel();

    await chrome.tabs.sendMessage(targetTabId, { action: "stopScroll" }).catch(() => {});

    currentTabId = targetTabId;
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!isScrolling) doScan(currentTabId, true);
    }, 2000);
    await doScan(currentTabId, true);

    /**
     * Luôn mở tab extension `comment-stats.html`: iframe overlay trên facebook.com
     * thường trống / bị CSP chặn trong khi sendMessage vẫn thành công → fallback không chạy.
     */
    await chrome.tabs.create({
      url: `${chrome.runtime.getURL("comment-stats.html")}?t=${Date.now()}`,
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

scanKeywordPostsBtn?.addEventListener("click", () => runKeywordScanFromPopup());
scanCommentByPostBtn?.addEventListener("click", () => runExtractPostCommentsFromUrl());

// ── Quét BL trang đang mở (user tự mở bài, không cần navigate) ───────────────
function setCurrentPageProgress(msg, state = "") {
  if (!scanCurrentPageProgress) return;
  scanCurrentPageProgress.textContent = msg;
  scanCurrentPageProgress.className = "kw-status" + (state ? ` ${state}` : "");
  scanCurrentPageProgress.classList.toggle("hidden", !msg);
}

async function runScanCurrentPageComments() {
  if (!currentTabId) {
    showStatus("Cần mở tab Facebook trước.", "error");
    return;
  }

  // Kiểm tra tab hiện tại có phải Facebook không
  let tabInfo;
  try {
    tabInfo = await chrome.tabs.get(currentTabId);
  } catch {
    showStatus("Không lấy được thông tin tab. Thử mở lại popup.", "error");
    return;
  }
  if (!/facebook\.com/i.test(tabInfo.url || "")) {
    showStatus("Tab hiện tại không phải Facebook.", "warning");
    return;
  }

  const kws = parseCommaList(keywordInputComments?.value || "");
  const negKws = parseCommaList(negativeKeywordInputComments?.value || "");

  const btn = scanCurrentPageCommentsBtn;
  const orig = btn?.innerHTML || "";
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Đang quét…'; }

  try {
    setCurrentPageProgress("⏳ Đang cuộn tải bình luận…", "running");

    let lastExtract = { ok: false, count: 0, rows: [] };
    let prevCount = -1;
    let stable = 0;

    for (let i = 0; i < 30; i++) {
      try {
        // Cuộn + extract song song theo từng nhịp
        await chrome.tabs.sendMessage(currentTabId, { action: "scrollPostCommentsBurst" }).catch(() => {});
        const ex = await chrome.tabs.sendMessage(currentTabId, { action: "extractPostComments" });
        if (ex?.ok) {
          lastExtract = ex;
          const c = ex.count ?? 0;
          setCurrentPageProgress(`⏳ Đang đọc… ${c} bình luận`, "running");

          if (c === prevCount) stable++;
          else { stable = 0; prevCount = c; }

          if (c > 0 && stable >= 4) break;   // ổn định có dữ liệu → đủ rồi
          if (c === 0 && stable >= 8) break;  // không có BL → thoát sớm
        }
      } catch {
        /* content script chưa ready, thử lại */
      }
      await sleep(900);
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

    lastPostCommentRows = matchedRows;
    renderKeywordCommentUidsPanel();

    // Mở trang thống kê
    await chrome.tabs.create({
      url: `${chrome.runtime.getURL("comment-stats.html")}?t=${Date.now()}`,
      active: true,
    });

    // Thử hiện overlay luôn trên tab Facebook
    chrome.tabs.sendMessage(currentTabId, { action: "showCommentStatsOverlay" }).catch(() => {});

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

scanCurrentPageCommentsBtn?.addEventListener("click", () => runScanCurrentPageComments());

async function saveDashboardSnapshot() {
  const payload = {
    savedAt: Date.now(),
    locale,
    users: allUsers,
    stats: lastStats,
    activeKeywordsPosts: lastActiveKeywordsPosts,
    activeNegativeKeywordsPosts: lastActiveNegativeKeywordsPosts,
    activeKeywordsComments: lastActiveKeywordsComments,
    activeNegativeKeywordsComments: lastActiveNegativeKeywordsComments,
    sourcePage: {
      url: lastScanContext.url || "",
      title: lastScanContext.title || "",
      pageType: lastScanContext.pageType || "",
    },
    scanMeta: lastScanContext.scanMeta,
  };
  await chrome.storage.local.set({ [DASHBOARD_SNAPSHOT_KEY]: payload });
}

openDashboardBtn?.addEventListener("click", async () => {
  if (!allUsers.length) {
    showStatus(t("noUidFound"), "warning");
    return;
  }
  try {
    await saveDashboardSnapshot();
    await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
    showStatus(t("dashboardSaved"), "success");
  } catch (e) {
    showStatus(String(e?.message || e), "error");
  }
});

exportTeamTagsBtn?.addEventListener("click", () => {
  const sharedTags = [...customTags];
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

importTeamTagsBtn?.addEventListener("click", () => importTeamTagsInput?.click());

importTeamTagsInput?.addEventListener("change", async () => {
  const file = importTeamTagsInput.files?.[0];
  importTeamTagsInput.value = "";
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
      customTags.push(n);
      added++;
    }
    await saveTags();
    if (tagTargetUid) renderTagList(tagTargetUid);
    showStatus(t("teamImportOk", { n: added }), "success");
  } catch {
    showStatus(t("importReadErr"), "error");
  }
});

// ── Mở Graph API Explorer ─────────────────────────────────────────────────────
graphApiBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("graphapi.html") });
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
enrichBtn.addEventListener("click", async () => {
  const uids = allUsers.filter(u => u.verified).map(u => u.id);
  if (!uids.length) {
    showStatus(t("enrichNoUids"), "warning");
    return;
  }

  const tokenRes = await chrome.runtime.sendMessage({ action: "getToken" });
  if (!tokenRes?.token) {
    showStatus(t("enrichNoToken"), "warning");
    setTimeout(() => chrome.tabs.create({ url: chrome.runtime.getURL("graphapi.html") }), 1200);
    return;
  }

  const CHUNK = 50;
  const orig = enrichBtn.innerHTML;
  enrichBtn.disabled = true;
  enrichBtn.innerHTML = '<span class="spinner"></span>';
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
    allUsers.forEach((u) => {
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
    enrichBtn.disabled = false;
    enrichBtn.innerHTML = orig;
  }
});

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revocation để browser kịp xử lý download trước khi URL bị thu hồi
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
