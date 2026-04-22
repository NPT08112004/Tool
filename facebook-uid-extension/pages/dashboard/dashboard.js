const DASHBOARD_SNAPSHOT_KEY = "fbUidDashboardSnapshot";
const PAGE_SIZE = 200;

const REACTION_EMOJI = {
  LIKE: "👍",
  LOVE: "❤️",
  HAHA: "😆",
  WOW: "😮",
  SAD: "😢",
  ANGRY: "😡",
  CARE: "🤗",
  ALL: "😍",
};

/** @type {any[]} */
let users = [];
let page = 1;

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function facebookProfileHrefForDashUser(u) {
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

function uidCellDashHtml(u) {
  const label = escHtml(String(u.id ?? ""));
  const href = facebookProfileHrefForDashUser(u);
  if (!href) return label;
  const safeHref = href.replace(/&/g, "&amp;");
  return `<a class="uid-mono uid-profile-link" href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function renderCharts(stats) {
  const el = document.getElementById("reactionBars");
  if (!el || !stats) {
    if (el) el.replaceChildren();
    return;
  }
  const entries = Object.entries(stats).filter(([k, v]) => k !== "ALL" && v > 0);
  const max = Math.max(1, ...entries.map(([, v]) => v));
  const frag = document.createDocumentFragment();
  for (const [k, v] of entries.sort((a, b) => b[1] - a[1])) {
    const row = document.createElement("div");
    row.className = "rbar-row";
    const pct = Math.round((v / max) * 100);
    row.innerHTML = `
      <span style="width:2rem">${REACTION_EMOJI[k] || k}</span>
      <span style="width:2rem;text-align:right">${v}</span>
      <div class="rbar-track"><div class="rbar-fill" style="width:${pct}%"></div></div>
    `;
    frag.appendChild(row);
  }
  el.replaceChildren(frag);
}

function totalPages() {
  return Math.max(1, Math.ceil(users.length / PAGE_SIZE));
}

function renderTable() {
  const tbody = document.getElementById("dashBody");
  const pageTotal = document.getElementById("pageTotal");
  const pageInput = document.getElementById("pageInput");
  const dashCount = document.getElementById("dashCount");
  if (!tbody) return;

  const tp = totalPages();
  if (page > tp) page = tp;
  pageInput.max = String(tp);
  pageInput.value = String(page);
  pageTotal.textContent = String(tp);
  dashCount.textContent = `${users.length} người · trang ${page}/${tp}`;

  const start = (page - 1) * PAGE_SIZE;
  const slice = users.slice(start, start + PAGE_SIZE);
  const frag = document.createDocumentFragment();
  for (const u of slice) {
    const tr = document.createElement("tr");
    const src = (u.sourcesSeen || []).join(", ") || "—";
    tr.innerHTML = `
      <td class="uid-mono">${uidCellDashHtml(u)}</td>
      <td>${escHtml(u.name || "")}</td>
      <td>${REACTION_EMOJI[u.reaction] || escHtml(u.reaction || "")}</td>
      <td>${u.score != null ? escHtml(String(u.score)) : "—"}</td>
      <td>${escHtml(u.source || "")}</td>
      <td style="max-width:12rem;word-break:break-all;font-size:0.75rem;color:#8b95a5">${escHtml(src)}</td>
    `;
    frag.appendChild(tr);
  }
  tbody.replaceChildren(frag);
}

async function loadSnapshot() {
  const data = await chrome.storage.local.get(DASHBOARD_SNAPSHOT_KEY);
  const snap = data[DASHBOARD_SNAPSHOT_KEY];
  users = Array.isArray(snap?.users) ? snap.users : [];
  const sub = document.getElementById("dashSubtitle");
  if (sub) {
    const t = snap?.sourcePage?.title || "";
    const u = snap?.sourcePage?.url || "";
    const kwp = (snap?.activeKeywordsPosts || []).join(", ");
    const kwc = (snap?.activeKeywordsComments || []).join(", ");
    const negp = (snap?.activeNegativeKeywordsPosts || []).length
      ? ` · neg bài: ${snap.activeNegativeKeywordsPosts.join(", ")}`
      : "";
    const negc = (snap?.activeNegativeKeywordsComments || []).length
      ? ` · neg BL: ${snap.activeNegativeKeywordsComments.join(", ")}`
      : "";
    const legacyKw = (snap?.activeKeywords || []).join(", ");
    const legacyNeg = (snap?.activeNegativeKeywords || []).length
      ? ` · neg: ${snap.activeNegativeKeywords.join(", ")}`
      : "";
    const parts = [];
    if (kwp || kwc) {
      if (kwp) parts.push(`KW bài: ${kwp}`);
      if (kwc) parts.push(`KW BL: ${kwc}`);
      parts.push(negp + negc);
    } else if (legacyKw) {
      parts.push(`KW: ${legacyKw}${legacyNeg}`);
    }
    sub.textContent = [t, u, ...parts].filter(Boolean).join(" · ");
  }
  renderCharts(snap?.stats || {});
  page = 1;
  renderTable();
}

function exportPageCsv() {
  const start = (page - 1) * PAGE_SIZE;
  const slice = users.slice(start, start + PAGE_SIZE);
  const header = "id,name,verified,reaction,score,source,sourcesSeen\n";
  const rows = slice.map((u) => {
    const src = (u.sourcesSeen || []).join("|");
    return [
      u.id,
      `"${String(u.name || "").replace(/"/g, '""')}"`,
      u.verified ? "1" : "0",
      u.reaction || "",
      u.score ?? "",
      u.source || "",
      `"${src.replace(/"/g, '""')}"`,
    ].join(",");
  });
  const blob = new Blob([header + rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `dashboard_page${page}_${Date.now()}.csv`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
}

document.getElementById("btnReload")?.addEventListener("click", () => loadSnapshot());
document.getElementById("btnPrev")?.addEventListener("click", () => {
  page = Math.max(1, page - 1);
  renderTable();
});
document.getElementById("btnNext")?.addEventListener("click", () => {
  page = Math.min(totalPages(), page + 1);
  renderTable();
});
document.getElementById("pageInput")?.addEventListener("change", (e) => {
  const v = parseInt(e.target.value, 10);
  page = Number.isFinite(v) ? Math.min(Math.max(1, v), totalPages()) : 1;
  renderTable();
});
document.getElementById("btnExportCsv")?.addEventListener("click", () => exportPageCsv());

loadSnapshot();
