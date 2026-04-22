const STORAGE_KEY = "fb_uid_sessions";

const PAGE_TYPE_INFO = {
  friends:         { icon: "👥", label: "Danh sách bạn bè" },
  group_members:   { icon: "👤", label: "Thành viên nhóm" },
  group:           { icon: "🏘️", label: "Nhóm Facebook" },
  event_attendees: { icon: "📅", label: "Người tham dự" },
  event:           { icon: "📅", label: "Sự kiện" },
  followers:       { icon: "➕", label: "Người theo dõi" },
  following:       { icon: "➕", label: "Đang theo dõi" },
  photo:           { icon: "🖼️", label: "Ảnh" },
  post:            { icon: "📝", label: "Bài viết" },
  other:           { icon: "🔍", label: "Facebook" },
};

// ── State ─────────────────────────────────────────────────────────────────────
let sessions    = [];
let selectedIds = new Set();

// ── DOM — khớp đúng với history.html ─────────────────────────────────────────
const elStatSessions  = document.getElementById("stat-sessions");
const elStatUids      = document.getElementById("stat-uids");
const elStatSelected  = document.getElementById("stat-selected");
const elSessionGrid   = document.getElementById("session-grid");
const elEmptyState    = document.getElementById("empty-state");
const elSelectAll     = document.getElementById("chk-select-all");
const elDeleteSelBtn  = document.getElementById("btn-delete-selected");
const elCompareBtn    = document.getElementById("btn-compare");
const elDiffSection   = document.getElementById("diff-section");
const elDiffLabel     = document.getElementById("diff-sessions-label");
const elBadgeAdded    = document.getElementById("badge-added");
const elBadgeRemoved  = document.getElementById("badge-removed");
const elBadgeCommon   = document.getElementById("badge-common");
const elTbodyAdded    = document.getElementById("tbody-added");
const elTbodyRemoved  = document.getElementById("tbody-removed");
const elTbodyCommon   = document.getElementById("tbody-common");
const elExportAdded   = document.getElementById("btn-export-added");
const elExportRemoved = document.getElementById("btn-export-removed");
const elExportCommon  = document.getElementById("btn-export-common");
const elCloseDiff     = document.getElementById("btn-close-diff");
const elToast         = document.getElementById("toast-container");
const elModalOverlay  = document.getElementById("modal-overlay");
const elModalBody     = document.getElementById("modal-body");
const elModalConfirm  = document.getElementById("modal-confirm");
const elModalCancel   = document.getElementById("modal-cancel");
const elEmptyAdded    = document.getElementById("empty-added");
const elEmptyRemoved  = document.getElementById("empty-removed");
const elEmptyCommon   = document.getElementById("empty-common");

// ── Boot ──────────────────────────────────────────────────────────────────────
loadSessions();

// ── Load từ storage ───────────────────────────────────────────────────────────
async function loadSessions() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  sessions = data[STORAGE_KEY] || [];
  selectedIds.clear();
  render();
}

// ── Render toàn bộ ────────────────────────────────────────────────────────────
function render() {
  // Stats
  const totalUids = countUniqueUids(sessions);
  elStatSessions.textContent = sessions.length;
  elStatUids.textContent     = totalUids;
  elStatSelected.textContent = selectedIds.size;

  // Toolbar
  elDeleteSelBtn.disabled = selectedIds.size === 0;
  elCompareBtn.disabled   = selectedIds.size !== 2;

  // Empty / grid
  const isEmpty = sessions.length === 0;
  setHidden(elEmptyState,  !isEmpty);
  setHidden(elSessionGrid,  isEmpty);

  // Cards
  elSessionGrid.innerHTML = "";
  sessions.forEach((s, idx) => {
    const info     = PAGE_TYPE_INFO[s.pageType] || PAGE_TYPE_INFO.other;
    const checked  = selectedIds.has(s.id);
    const selArr   = [...selectedIds];
    const selIndex = selArr.indexOf(s.id); // 0 = A, 1 = B, -1 = không chọn

    const labelHtml = selIndex >= 0
      ? `<span class="sel-badge" style="background:${selIndex === 0 ? "#1877f2" : "#28a745"}">Phiên ${selIndex === 0 ? "A" : "B"}</span>`
      : "";

    const card = document.createElement("div");
    card.className = "session-card" + (checked ? ` selected sel-${selIndex === 0 ? "a" : "b"}` : "");
    card.dataset.id = s.id;
    card.innerHTML = `
      <div class="card-checkbox-wrap">
        <input type="checkbox" class="card-chk" data-id="${s.id}" ${checked ? "checked" : ""}>
        ${labelHtml}
      </div>
      <div class="card-top">
        <div class="card-icon">${info.icon}</div>
        <div class="card-info">
          <div class="card-title" title="${esc(s.title)}">${esc(s.title)}</div>
          <div class="card-url">${esc(s.url)}</div>
          <div class="card-date">🕐 ${s.date} · ${info.label}</div>
        </div>
      </div>
      <div class="card-chips">
        <span class="chip chip-total">Tổng: ${s.count}</span>
        ${s.uidCount  ? `<span class="chip chip-uid">UID: ${s.uidCount}</span>`  : ""}
        ${s.slugCount ? `<span class="chip chip-slug">Username: ${s.slugCount}</span>` : ""}
      </div>
      <div class="card-actions">
        <button class="btn btn-secondary btn-sm btn-export-card" data-id="${s.id}">📥 CSV</button>
        <button class="btn btn-danger   btn-sm btn-delete-card"  data-id="${s.id}">🗑️</button>
      </div>
    `;
    elSessionGrid.appendChild(card);
  });

  // selectAll state
  elSelectAll.indeterminate = selectedIds.size > 0 && selectedIds.size < Math.min(sessions.length, 2);
  elSelectAll.checked = sessions.length > 0 && selectedIds.size === Math.min(sessions.length, 2);
}

function countUniqueUids(list) {
  const set = new Set();
  list.forEach((s) => (s.users || []).forEach((u) => set.add(u.id)));
  return set.size;
}

// ── Checkbox từng card ────────────────────────────────────────────────────────
elSessionGrid.addEventListener("change", (e) => {
  const cb = e.target.closest(".card-chk");
  if (!cb) return;
  const id = Number(cb.dataset.id);
  if (cb.checked) {
    if (selectedIds.size >= 2) {
      cb.checked = false;
      toast("Chỉ được chọn tối đa 2 phiên để so sánh.", "error");
      return;
    }
    selectedIds.add(id);
  } else {
    selectedIds.delete(id);
  }
  render();
});

// ── Click trên card (export / delete / toggle) ────────────────────────────────
elSessionGrid.addEventListener("click", (e) => {
  if (e.target.closest(".btn-delete-card")) {
    const id = Number(e.target.closest(".btn-delete-card").dataset.id);
    confirm("Xóa phiên này? Hành động không thể hoàn tác.", () => deleteSession(id));
    return;
  }
  if (e.target.closest(".btn-export-card")) {
    const id = Number(e.target.closest(".btn-export-card").dataset.id);
    exportSession(id);
    return;
  }
  // Click vùng card → toggle checkbox
  const card = e.target.closest(".session-card");
  if (card && !e.target.closest(".card-actions")) {
    const cb = card.querySelector(".card-chk");
    if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event("change", { bubbles: true })); }
  }
});

// ── Select all ────────────────────────────────────────────────────────────────
elSelectAll.addEventListener("change", () => {
  if (elSelectAll.checked) {
    if (sessions.length > 2) {
      elSelectAll.checked = false;
      toast("Chỉ chọn được tối đa 2 phiên. Hãy chọn thủ công.", "error");
      return;
    }
    sessions.forEach((s) => selectedIds.add(s.id));
  } else {
    selectedIds.clear();
  }
  render();
});

// ── Xóa đã chọn ──────────────────────────────────────────────────────────────
elDeleteSelBtn.addEventListener("click", () => {
  confirm(`Xóa ${selectedIds.size} phiên đã chọn? Hành động không thể hoàn tác.`, async () => {
    sessions = sessions.filter((s) => !selectedIds.has(s.id));
    selectedIds.clear();
    await saveSessions();
    render();
    setHidden(elDiffSection, true);
    toast("Đã xóa các phiên đã chọn.", "success");
  });
});

// ── So sánh ───────────────────────────────────────────────────────────────────
elCompareBtn.addEventListener("click", () => {
  const [idA, idB] = [...selectedIds];
  const sA = sessions.find((s) => s.id === idA);
  const sB = sessions.find((s) => s.id === idB);
  if (!sA || !sB) return;
  showDiff(sA, sB);
});

elCloseDiff.addEventListener("click", () => setHidden(elDiffSection, true));

function showDiff(a, b) {
  const mapA = new Map((a.users || []).map((u) => [u.id, u]));
  const mapB = new Map((b.users || []).map((u) => [u.id, u]));

  const added   = [...mapB.values()].filter((u) => !mapA.has(u.id));
  const removed = [...mapA.values()].filter((u) => !mapB.has(u.id));
  const common  = [...mapA.values()].filter((u) =>  mapB.has(u.id));

  // Label
  elDiffLabel.innerHTML = `
    <span class="diff-tag diff-tag-a">A: ${esc(shorten(a.title, 30))}</span>
    <span style="color:#aaa">→</span>
    <span class="diff-tag diff-tag-b">B: ${esc(shorten(b.title, 30))}</span>
  `;

  // Counts + tables
  elBadgeAdded.textContent   = added.length;
  elBadgeRemoved.textContent = removed.length;
  elBadgeCommon.textContent  = common.length;

  fillTable(elTbodyAdded,   elEmptyAdded,   added);
  fillTable(elTbodyRemoved, elEmptyRemoved, removed);
  fillTable(elTbodyCommon,  elEmptyCommon,  common);

  // Export buttons
  elExportAdded.disabled   = added.length   === 0;
  elExportRemoved.disabled = removed.length === 0;
  elExportCommon.disabled  = common.length  === 0;
  elExportAdded.onclick   = () => { exportList(added,   `diff_added_${Date.now()}.csv`);   toast("Đang tải file…", "info"); };
  elExportRemoved.onclick = () => { exportList(removed, `diff_removed_${Date.now()}.csv`); toast("Đang tải file…", "info"); };
  elExportCommon.onclick  = () => { exportList(common,  `diff_common_${Date.now()}.csv`);  toast("Đang tải file…", "info"); };

  setHidden(elDiffSection, false);
  elDiffSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

function fillTable(tbody, emptyEl, users) {
  tbody.innerHTML = "";
  setHidden(emptyEl, users.length > 0);
  users.forEach((u, i) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="color:#aaa;font-size:11px;width:32px;padding:5px 8px">${i + 1}</td>
      <td style="font-family:monospace;font-size:11px;color:#1877f2;padding:5px 8px">${esc(u.id)}</td>
      <td style="font-size:12px;padding:5px 8px">${esc(u.name || "—")}</td>
    `;
    tbody.appendChild(tr);
  });
}

// ── Delete / Export helpers ───────────────────────────────────────────────────
async function deleteSession(id) {
  sessions = sessions.filter((s) => s.id !== id);
  selectedIds.delete(id);
  await saveSessions();
  render();
  setHidden(elDiffSection, true);
  toast("Đã xóa phiên.", "success");
}

function exportSession(id) {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  exportList(s.users || [], `fb_uid_${s.id}.csv`);
  toast("Đang tải file CSV…", "info");
}

function exportList(users, filename) {
  const bom    = "\uFEFF";
  const header = "STT,UID,Tên,Loại,URL";
  const rows   = users.map((u, i) => {
    const name = (u.name || "").replace(/"/g, '""');
    return `${i + 1},${u.id},"${name}",${u.verified ? "UID" : "Username"},${u.url || ""}`;
  });
  downloadFile(bom + [header, ...rows].join("\n"), filename, "text/csv");
}

async function saveSessions() {
  await chrome.storage.local.set({ [STORAGE_KEY]: sessions });
}

// ── Modal confirm ─────────────────────────────────────────────────────────────
function confirm(msg, onOk) {
  elModalBody.textContent = msg;
  setHidden(elModalOverlay, false);
  elModalConfirm.onclick = () => { setHidden(elModalOverlay, true); onOk(); };
  elModalCancel.onclick  = () => setHidden(elModalOverlay, true);
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function toast(msg, type = "info") {
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  elToast.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ── Utils ─────────────────────────────────────────────────────────────────────
function setHidden(el, hide) {
  if (hide) el.setAttribute("hidden", ""); else el.removeAttribute("hidden");
}

function shorten(t, max) {
  return t && t.length > max ? t.slice(0, max - 1) + "…" : (t || "");
}

function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
