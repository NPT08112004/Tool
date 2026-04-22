/* global FB_UID_I18N */
const SESSION_KEY = "fbUidKeywordHits";

/** @type {"vi"|"en"} */
let locale = "vi";

const STR = {
  vi: {
    khTitle: "Kết quả quét bình luận",
    khSubtitle: "Chỉ hiển thị người có bình luận khớp từ khóa đã nhập trên popup.",
    khBack: "← Quay lại popup",
    khRefresh: "Quét lại",
    khThAvatar: "Ảnh",
    khThUid: "UID / Username",
    khThName: "Tên",
    khThSnippet: "Đoạn bình luận",
    khThScore: "Điểm",
    khEmptyHint:
      "Không có ai khớp. Mở bài / phần bình luận trên Facebook, nhập từ khóa ở popup và thử Quét BL hoặc nút Quét bình luận lại.",
    khNoData:
      "Chưa có dữ liệu. Trên trang Facebook: mở popup extension → nhập từ khóa → nhấn «Quét bình luận» (hoặc Quét BL rồi mở lại trang này từ popup).",
    khStat: "{n} người khớp",
    khTabClosed: "Tab Facebook đã đóng hoặc không còn. Mở lại facebook.com và chạy từ popup.",
    khConnErr: "Không kết nối được tab Facebook (F5 trang, mở popup và thử lại).",
    kwLabel: "Từ khóa:",
    kwNegLabel: "Loại:",
    khExportJson: "JSON BL",
    khExportCsv: "CSV BL",
  },
  en: {
    khTitle: "Comment keyword results",
    khSubtitle: "Only people whose comments matched your keywords (scanned from the popup).",
    khBack: "← Back to popup",
    khRefresh: "Scan again",
    khThAvatar: "Photo",
    khThUid: "UID / Username",
    khThName: "Name",
    khThSnippet: "Comment snippet",
    khThScore: "Score",
    khEmptyHint:
      "No matches. Open the post/comments on Facebook, enter keywords in the extension popup, then use Scan comments or «Quét BL» again.",
    khNoData:
      "No data yet. On Facebook: open the extension popup → enter keywords → press «Quét bình luận» (or Quét BL, then open this page from the popup).",
    khStat: "{n} matching people",
    khTabClosed: "The Facebook tab was closed. Open facebook.com again and run from the popup.",
    khConnErr: "Could not reach the Facebook tab (reload the page, try again from the popup).",
    kwLabel: "Keywords:",
    kwNegLabel: "Exclude:",
    khExportJson: "BL JSON",
    khExportCsv: "BL CSV",
  },
};

function normalizeSearchText(s) {
  try {
    return String(s).normalize("NFC").trim().toLowerCase();
  } catch {
    return String(s).trim().toLowerCase();
  }
}

function t(key, params) {
  let s = STR[locale][key] || STR.vi[key] || key;
  if (params) {
    Object.keys(params).forEach((k) => {
      s = s.split(`{${k}}`).join(String(params[k]));
    });
  }
  return s;
}

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });
}

function escHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function facebookProfileHrefForKeywordUser(u) {
  const rawUrl = u && u.url ? String(u.url).trim() : "";
  if (rawUrl && /^https?:\/\/([\w.]*\.)?facebook\.com\//i.test(rawUrl)) {
    try {
      return new URL(rawUrl).href;
    } catch {
      /* fallthrough */
    }
  }
  const id = String(u?.id ?? "").trim();
  if (!id) return "";
  if (u.verified && /^\d{5,}$/.test(id)) return `https://www.facebook.com/profile.php?id=${encodeURIComponent(id)}`;
  const slug = id.startsWith("@") ? id.slice(1) : id;
  if (!/^[a-zA-Z0-9._-]{2,100}$/.test(slug)) return "";
  return `https://www.facebook.com/${encodeURIComponent(slug)}`;
}

function uidCellKeywordHtml(u) {
  const label = escHtml(String(u.id ?? ""));
  const href = facebookProfileHrefForKeywordUser(u);
  if (!href) return label;
  const safeHref = href.replace(/&/g, "&amp;");
  return `<a class="uid-profile-link" href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function buildKeywordCommentHaystack(u) {
  const bits = [...(u.keywordCommentSnippets || [])];
  if (u.commentText) bits.push(String(u.commentText));
  return normalizeSearchText(bits.join("\u0001"));
}

function userMatchesKeywordFilters(u, normKeywords, normNeg = []) {
  if (!normKeywords.length) return false;
  const hay = buildKeywordCommentHaystack(u);
  if (normNeg.length && normNeg.some((nk) => nk && hay.includes(nk))) return false;
  if (normKeywords.some((kw) => hay.includes(kw))) return true;
  return u.source === "keyword_comment" && !hay;
}

function filterUsers(users, rawKeywords, rawNeg = []) {
  const normKw = [...new Set(rawKeywords.map(normalizeSearchText).filter(Boolean))];
  const normNeg = [...new Set(rawNeg.map(normalizeSearchText).filter(Boolean))];
  const list = (users || []).filter((u) => userMatchesKeywordFilters(u, normKw, normNeg));
  const byId = new Map();
  for (const u of list) byId.set(u.id, u);
  return [...byId.values()];
}

/** @type {{ users: object[], keywords: string[], sourceTabId: number, sourceUrl?: string, sourceTitle?: string, ts?: number } | null} */
let snapshot = null;

function render() {
  const tbody = document.getElementById("tbody");
  const tableWrap = document.getElementById("tableWrap");
  const emptyState = document.getElementById("emptyState");
  const alertEmpty = document.getElementById("alertEmpty");
  const statCount = document.getElementById("statCount");
  const metaBar = document.getElementById("metaBar");
  const kwPills = document.getElementById("kwPills");

  if (!snapshot || !snapshot.keywords?.length) {
    tableWrap.classList.add("hidden");
    emptyState.classList.remove("hidden");
    emptyState.textContent = t("khNoData");
    alertEmpty.classList.add("hidden");
    statCount.textContent = "";
    metaBar.textContent = "";
    kwPills.hidden = true;
    tbody.replaceChildren();
    return;
  }

  const users = snapshot.users || [];
  kwPills.hidden = false;
  const neg = (snapshot.negativeKeywords || []).filter(Boolean);
  kwPills.textContent =
    `${t("kwLabel")} ${snapshot.keywords.join(", ")}` +
    (neg.length ? ` · ${t("kwNegLabel")} ${neg.join(", ")}` : "");

  metaBar.textContent = [snapshot.sourceTitle, snapshot.sourceUrl].filter(Boolean).join(" · ");

  if (users.length === 0) {
    tableWrap.classList.add("hidden");
    emptyState.classList.add("hidden");
    alertEmpty.classList.remove("hidden");
    alertEmpty.textContent = t("khEmptyHint");
    statCount.textContent = t("khStat", { n: 0 });
  } else {
    alertEmpty.classList.add("hidden");
    emptyState.classList.add("hidden");
    tableWrap.classList.remove("hidden");
    statCount.textContent = t("khStat", { n: users.length });

    const frag = document.createDocumentFragment();
    for (const u of users) {
      const tr = document.createElement("tr");
      const snippetsRaw =
        (u.keywordCommentSnippets || []).join("\n\n") || (u.commentText || "").trim() || "—";
      const hi = globalThis.FB_UID_HIGHLIGHT?.highlightKeywordsInText;
      const snippetsHtml =
        typeof hi === "function"
          ? hi(snippetsRaw === "—" ? "" : snippetsRaw, snapshot.keywords || [])
          : escHtml(snippetsRaw);
      const avatarEl = u.avatar
        ? `<img class="avatar" src="${escHtml(u.avatar)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
        : `<div class="avatar-ph">👤</div>`;
      const score = u.score != null ? escHtml(String(u.score)) : "—";
      tr.innerHTML = `
        <td>${avatarEl}</td>
        <td class="uid-cell">${uidCellKeywordHtml(u)}</td>
        <td>${escHtml(u.name || "") || "<em style='color:#64748b'>—</em>"}</td>
        <td class="snippet-cell">${snippetsRaw === "—" ? "—" : snippetsHtml}</td>
        <td>${score}</td>
      `;
      frag.appendChild(tr);
    }
    tbody.replaceChildren(frag);
  }
}

async function loadSnapshot() {
  const data = await chrome.storage.session.get(SESSION_KEY);
  snapshot = data[SESSION_KEY] || null;
}

async function persistSnapshot() {
  if (snapshot) await chrome.storage.session.set({ [SESSION_KEY]: snapshot });
}

const BL_EXPORT_SCHEMA = "fb_uid_bl_export@v1";

function buildBlExport() {
  const list = snapshot?.users || [];
  return {
    schema: BL_EXPORT_SCHEMA,
    exportedAt: new Date().toISOString(),
    keywords: snapshot?.keywords || [],
    negativeKeywords: snapshot?.negativeKeywords || [],
    sourcePage: {
      url: snapshot?.sourceUrl || "",
      title: snapshot?.sourceTitle || "",
    },
    recordCount: list.length,
    records: list.map((u) => ({
      id: u.id,
      name: u.name || "",
      verified: !!u.verified,
      url: u.url || "",
      reaction: u.reaction || "ALL",
      score: u.score ?? null,
      source: u.source || null,
      sourcesSeen: u.sourcesSeen?.length ? u.sourcesSeen : undefined,
      keywordCommentSnippets: u.keywordCommentSnippets?.length ? u.keywordCommentSnippets : undefined,
    })),
  };
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

function exportBlJson() {
  const list = snapshot?.users || [];
  if (!list.length) return;
  downloadText(
    `fb_uid_bl_export_${Date.now()}.json`,
    JSON.stringify(buildBlExport(), null, 2),
    "application/json;charset=utf-8"
  );
}

function exportBlCsv() {
  const list = snapshot?.users || [];
  if (!list.length) return;
  const header = "id,name,verified,reaction,score,source,snippets\n";
  const rows = list.map((u) => {
    const sn = ((u.keywordCommentSnippets || []).join(" | ") || u.commentText || "")
      .replace(/"/g, '""')
      .slice(0, 4000);
    return [
      u.id,
      `"${String(u.name || "").replace(/"/g, '""')}"`,
      u.verified ? "1" : "0",
      u.reaction || "",
      u.score ?? "",
      u.source || "",
      `"${sn}"`,
    ].join(",");
  });
  downloadText(`fb_uid_bl_export_${Date.now()}.csv`, header + rows.join("\n"), "text/csv;charset=utf-8");
}

async function refreshFromTab() {
  const btn = document.getElementById("btnRefresh");
  if (!snapshot?.sourceTabId || !snapshot.keywords?.length) return;

  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span>`;

  try {
    const tab = await chrome.tabs.get(snapshot.sourceTabId).catch(() => null);
    if (!tab?.id || !/facebook\.com/i.test(tab.url || "")) {
      alert(t("khTabClosed"));
      return;
    }

    await chrome.tabs.sendMessage(tab.id, {
      action: "setKeywords",
      mode: "comments",
      keywords: snapshot.keywords,
      negativeKeywords: snapshot.negativeKeywords || [],
    });
    const res = await chrome.tabs.sendMessage(tab.id, { action: "getResults" });
    const filtered = filterUsers(
      res.users || [],
      snapshot.keywords,
      snapshot.negativeKeywords || []
    );
    snapshot = {
      ...snapshot,
      users: filtered,
      sourceUrl: res.url || snapshot.sourceUrl,
      sourceTitle: res.title || snapshot.sourceTitle,
      ts: Date.now(),
    };
    await persistSnapshot();
    render();
  } catch {
    alert(t("khConnErr"));
  } finally {
    btn.disabled = false;
    applyI18n();
  }
}

(async function init() {
  const locData = await chrome.storage.local.get(FB_UID_I18N?.STORAGE_KEY || "fb_uid_locale");
  const k = FB_UID_I18N?.STORAGE_KEY || "fb_uid_locale";
  locale = locData[k] === "en" ? "en" : "vi";
  updateLocaleButtons();
  applyI18n();

  document.querySelectorAll(".locale-btn").forEach((b) => {
    b.addEventListener("click", async () => {
      locale = b.getAttribute("data-locale") === "en" ? "en" : "vi";
      await chrome.storage.local.set({ [k]: locale });
      updateLocaleButtons();
      applyI18n();
      render();
    });
  });

  await loadSnapshot();
  render();

  document.getElementById("btnRefresh").addEventListener("click", () => refreshFromTab());
  document.getElementById("btnExportBlJson")?.addEventListener("click", () => exportBlJson());
  document.getElementById("btnExportBlCsv")?.addEventListener("click", () => exportBlCsv());
})();

function updateLocaleButtons() {
  document.querySelectorAll(".locale-btn").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-locale") === locale);
  });
}
