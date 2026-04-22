/**
 * graphapi.js — Gọi Facebook Graph API
 *
 * Endpoints sử dụng:
 *   GET /v19.0/me?fields=id,name,email,picture,birthday,gender,link,location
 *   GET /v19.0/me/friends?fields=id,name,picture&limit=50
 *   GET /v19.0/me/accounts?fields=id,name,category,fan_count,picture,link,access_token
 *   GET /v19.0/{page-id}?fields=id,name,category,fan_count,followers_count,...
 *   GET /v19.0/{uid}?fields=id,name,picture&access_token=...
 */

const GRAPH_API_BASE = "https://graph.facebook.com/v25.0";

// ============================================================
// Facebook Graph API Helpers
// ============================================================

/**
 * Gọi một endpoint của Graph API.
 * @param {string} endpoint  - vd: "/me", "/me/friends", "/123456"
 * @param {Object} params    - query params bổ sung (không cần access_token)
 * @param {string} token     - Access token hợp lệ
 * @returns {Promise<Object>}
 */
async function graphAPI(endpoint, params = {}, token) {
  const url = new URL(`${GRAPH_API_BASE}${endpoint}`);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res  = await fetch(url.toString());
  const json = await res.json().catch(() => ({}));

  if (json.error) {
    const { code, message } = json.error;
    throw new Error(`[Code ${code}] ${message}`);
  }
  if (!res.ok) {
    throw new Error(`[HTTP ${res.status}] ${endpoint}`);
  }
  return json;
}

/** Lấy thông tin user hiện tại */
async function fetchMe(token) {
  // Chỉ dùng fields hoạt động với cả User Token lẫn Page Token
  return graphAPI("/me", { fields: "id,name,picture.width(200).height(200)" }, token);
}

/** Lấy danh sách bạn bè đã dùng app */
async function fetchFriends(token) {
  return graphAPI(
    "/me/friends",
    { fields: "id,name,picture.width(60).height(60)", limit: "50" },
    token
  );
}

/**
 * Tra cứu UID / username / Page ID
 * - Page ID / username của Page: hoạt động bình thường
 * - UID cá nhân: bị Facebook chặn từ 2018 (Code 100)
 */
async function lookupUser(uid, token) {
  // Thử lấy fields của cả user lẫn page cùng lúc
  try {
    return await graphAPI(
      `/${encodeURIComponent(uid)}`,
      { fields: "id,name,picture.width(120).height(120),fan_count,followers_count,category,about,website,verification_status" },
      token
    );
  } catch (err) {
    // Code 100: UID cá nhân bị chặn → thử lấy tối thiểu
    if (err.message.includes("100")) {
      throw new Error("PERSONAL_UID_BLOCKED");
    }
    throw err;
  }
}

/**
 * Lấy danh sách Pages/Groups mà user đang quản lý
 * Yêu cầu quyền: pages_show_list
 * Nếu đang dùng Page Token → trả về chính trang đó
 */
async function fetchMyPages(token) {
  try {
    // Thử gọi /me/accounts (User Token)
    return await graphAPI(
      "/me/accounts",
      {
        fields: [
          "id", "name", "category", "category_list",
          "fan_count", "followers_count",
          "picture.width(80).height(80)",
          "about",
          "website", "phone",
          "access_token", "tasks",
        ].join(","),
        limit: "100",
      },
      token
    );
  } catch (err) {
    // Page Token không thể gọi /me/accounts → lấy thông tin trang hiện tại
    if (err.message.includes("100") || err.message.includes("accounts") ||
        err.message.includes("190") || err.message.includes("HTTP 4")) {
      const page = await graphAPI(
        "/me",
        { fields: "id,name,category,fan_count,followers_count,picture.width(80).height(80),about,website" },
        token
      );
      return { data: [{ ...page, access_token: token, tasks: ["MANAGE"] }] };
    }
    throw err;
  }
}

/**
 * Lấy thông tin chi tiết của một Page theo Page ID
 * Dùng Page Access Token để lấy thêm insights
 */
async function fetchPageDetail(pageId, pageToken) {
  return graphAPI(
    `/${pageId}`,
    {
      fields: [
        "id", "name", "category",
        "fan_count", "followers_count",
        "picture.width(200).height(200)",
        "cover", "about",
        "website", "phone",
        "verification_status",
      ].join(","),
    },
    pageToken
  );
}

// ============================================================
// UI Helpers
// ============================================================

const $ = (id) => document.getElementById(id);

function showSection(id) {
  ["loading", "section-login", "section-profile"].forEach((s) =>
    $(s).classList.toggle("hidden", s !== id)
  );
}

let toastTimer;
function showToast(msg, type = "default") {
  const t = $("toast");
  t.textContent = msg;
  t.className = `toast ${type}`;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2800);
}

function copyText(text, label = "Đã copy!") {
  navigator.clipboard.writeText(text).then(() => showToast(`✓ ${label}`, "success"));
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ============================================================
// Render
// ============================================================

let _token = null;
let _user  = null;

function renderProfile(user, token) {
  _token = token;
  _user  = user;

  // Avatar
  const picUrl = user.picture?.data?.url;
  if (picUrl) $("user-avatar").src = picUrl;

  $("user-name").textContent  = user.name  || "--";
  $("user-email").textContent = user.email || "Email không có sẵn";
  $("user-id").textContent    = `UID: ${user.id}`;

  // Info grid
  const rows = [
    ["ID (UID)", user.id],
    ["Họ tên",   user.name],
    ["Email",    user.email || "—"],
    ["Profile",  `https://facebook.com/${user.id}`],
  ];
  $("profile-fields").innerHTML = rows
    .map(([label, val]) => `
      <div class="info-row">
        <span class="info-label">${label}</span>
        <span class="info-value">${escHtml(val)}</span>
      </div>`)
    .join("");

  $("btn-copy-uid").onclick   = () => copyText(user.id, "Đã copy UID!");
  $("btn-copy-token").onclick = () => copyText(token,   "Đã copy Token!");

  // Raw JSON
  $("raw-json").textContent = JSON.stringify(user, null, 2);
  $("btn-copy-raw").onclick = () => copyText(JSON.stringify(user, null, 2), "Đã copy JSON!");

  showSection("section-profile");
  $("btn-logout").classList.remove("hidden");
}

function renderFriends(data) {
  const friends = data.data || [];
  $("friends-count").textContent = `${friends.length} bạn bè dùng app`;

  const list = $("friends-list");
  if (!friends.length) {
    list.innerHTML = `<p style="color:#65676b;text-align:center;padding:20px 0">Không có bạn bè nào đã dùng app này</p>`;
    return;
  }

  list.innerHTML = friends.map((f) => {
    const pic = f.picture?.data?.url || "";
    return `
      <div class="friend-item">
        ${pic ? `<img class="friend-avatar" src="${pic}" alt="${escHtml(f.name)}" />` : `<div class="friend-avatar"></div>`}
        <div class="friend-info">
          <div class="friend-name">${escHtml(f.name)}</div>
          <div class="friend-uid">ID: ${f.id}</div>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="navigator.clipboard.writeText('${f.id}').then(()=>showToast('✓ Đã copy!','success'))">Copy</button>
      </div>`;
  }).join("");
}

// ── Pages ────────────────────────────────────────────────────

let _pages = [];

function renderPages(data) {
  const pages = data.data || [];
  _pages = pages;

  $("pages-count").textContent = `${pages.length} trang`;
  $("pages-permission-notice").classList.add("hidden");

  const list = $("pages-list");
  if (!pages.length) {
    list.innerHTML = `<p style="color:#65676b;text-align:center;padding:20px 0">Không tìm thấy trang nào bạn quản lý</p>`;
    return;
  }

  list.innerHTML = pages.map((p, i) => {
    const pic = p.picture?.data?.url || "";
    const fans = typeof p.fan_count === "number"
      ? p.fan_count.toLocaleString("vi-VN") + " lượt thích"
      : "—";
    const followers = typeof p.followers_count === "number"
      ? p.followers_count.toLocaleString("vi-VN") + " theo dõi"
      : "";
    const tasks = (p.tasks || []).map(taskLabel).join(", ");

    return `
      <div class="page-item" data-index="${i}">
        <div class="page-item-left">
          ${pic
            ? `<img class="page-avatar" src="${pic}" alt="${escHtml(p.name)}" />`
            : `<div class="page-avatar page-avatar-placeholder">📄</div>`}
          <div class="page-item-info">
            <div class="page-item-name">${escHtml(p.name)}</div>
            <div class="page-item-meta">${escHtml(p.category || "—")}</div>
            <div class="page-item-stats">${fans}${followers ? " · " + followers : ""}</div>
            ${tasks ? `<div class="page-item-role">Vai trò: ${escHtml(tasks)}</div>` : ""}
          </div>
        </div>
        <button class="btn btn-secondary btn-sm page-detail-btn" data-index="${i}">Chi tiết</button>
      </div>`;
  }).join("");

  // Gắn sự kiện cho nút Chi tiết
  list.querySelectorAll(".page-detail-btn").forEach((btn) => {
    btn.addEventListener("click", () => showPageDetail(parseInt(btn.dataset.index)));
  });
}

function taskLabel(task) {
  const map = {
    MANAGE: "Quản trị viên",
    CREATE_CONTENT: "Biên tập viên",
    MODERATE: "Người kiểm duyệt",
    ADVERTISE: "Nhà quảng cáo",
    ANALYZE: "Người phân tích",
    MESSENGER: "Messenger",
  };
  return map[task] || task;
}

async function showPageDetail(index) {
  const page = _pages[index];
  if (!page) return;

  // Hiện panel chi tiết, ẩn danh sách
  $("pages-list").classList.add("hidden");
  $("pages-permission-notice").classList.add("hidden");
  $("btn-load-pages").closest(".pages-header").classList.add("hidden");
  const detail = $("page-detail");
  detail.classList.remove("hidden");
  $("page-detail-title").textContent = page.name;
  $("page-detail-fields").innerHTML = `<div class="spinner" style="margin:20px auto"></div>`;

  try {
    // Dùng page access token (nếu có) để lấy thêm chi tiết
    const token = page.access_token || _token;
    const full = await fetchPageDetail(page.id, token);
    renderPageDetailFields(full, page.access_token);

    $("btn-copy-page-id").onclick    = () => copyText(page.id, "Đã copy Page ID!");
    $("btn-copy-page-token").onclick = page.access_token
      ? () => copyText(page.access_token, "Đã copy Page Token!")
      : () => showToast("Không có Page Access Token", "error");
  } catch (err) {
    $("page-detail-fields").innerHTML = `<p style="color:#e41e3f;padding:10px">Lỗi: ${escHtml(err.message)}</p>`;
  }
}

function renderPageDetailFields(page, pageToken) {
  const yesNo = (v) => v ? "✅ Có" : "❌ Không";
  const verifyLabel = {
    blue_verified: "✅ Xác minh (Blue)",
    gray_verified: "✅ Xác minh (Gray)",
    not_verified: "❌ Chưa xác minh",
  };

  const pic = page.picture?.data?.url;
  const cover = page.cover?.source;

  const rows = [
    ["Page ID",          page.id],
    ["Tên trang",        page.name],
    ["Danh mục",         page.category || "—"],
    ["Lượt thích",       typeof page.fan_count === "number" ? page.fan_count.toLocaleString("vi-VN") : "—"],
    ["Lượt theo dõi",    typeof page.followers_count === "number" ? page.followers_count.toLocaleString("vi-VN") : "—"],
    ["Like mới (30 ngày)", typeof page.new_like_count === "number" ? page.new_like_count.toLocaleString("vi-VN") : "—"],
    ["Đánh giá",         page.rating_count ? `${page.overall_star_rating || "—"} ⭐ (${page.rating_count} đánh giá)` : "—"],
    ["Xác minh",         verifyLabel[page.verification_status] || "—"],
    ["Website",          page.website || "—"],
    ["Điện thoại",       page.phone || "—"],
    ["Email",            (page.emails || []).join(", ") || "—"],
    ["Địa chỉ",          page.location ? [page.location.street, page.location.city, page.location.country].filter(Boolean).join(", ") : "—"],
    ["Link trang",       page.link || `https://facebook.com/${page.id}`],
    ["Page Token",       pageToken ? pageToken.slice(0, 30) + "..." : "Không có (cần quyền pages_read_engagement)"],
  ];

  let html = "";

  if (pic || cover) {
    html += `<div class="page-images">`;
    if (cover) html += `<img class="page-cover" src="${cover}" alt="cover" />`;
    if (pic)   html += `<img class="page-avatar-lg" src="${pic}" alt="avatar" />`;
    html += `</div>`;
  }

  if (page.about || page.description) {
    html += `<div class="page-desc">${escHtml(page.about || page.description)}</div>`;
  }

  html += `<div class="info-grid">` + rows.map(([label, val]) => `
    <div class="info-row">
      <span class="info-label">${label}</span>
      <span class="info-value">${escHtml(String(val))}</span>
    </div>`).join("") + `</div>`;

  $("page-detail-fields").innerHTML = html;
}

function renderLookup(user) {
  const pic = user.picture?.data?.url;
  const resultEl = $("lookup-result");
  resultEl.classList.remove("hidden");
  resultEl.innerHTML = `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">
      ${pic ? `<img style="width:60px;height:60px;border-radius:50%;object-fit:cover;border:2px solid #e4e6ea" src="${pic}" alt=""/>` : ""}
      <div>
        <div style="font-weight:700;font-size:15px">${escHtml(user.name)}</div>
        <div style="font-size:12px;color:#1877F2;font-family:monospace">ID: ${user.id}</div>
      </div>
    </div>
    <div class="info-grid">
      ${[
        ["UID",     user.id],
        ["Tên",     user.name],
        ["Profile", user.link || `https://facebook.com/${user.id}`],
      ].map(([label, val]) => `
        <div class="info-row">
          <span class="info-label">${label}</span>
          <span class="info-value">${escHtml(val)}</span>
        </div>`).join("")}
    </div>
    <div style="margin-top:10px">
      <button class="btn btn-secondary btn-sm" onclick="navigator.clipboard.writeText('${user.id}').then(()=>showToast('✓ Đã copy UID!','success'))">Copy UID</button>
    </div>`;
}

// ============================================================
// Auth — OAuth trực tiếp (không qua background) + Manual Token
// ============================================================

const MANUAL_TOKEN_KEY = "fb_manual_token";
const OAUTH_TOKEN_KEY  = "fb_access_token";
const FACEBOOK_APP_ID  = "1283749983710836";
const REDIRECT_URL     = chrome.identity.getRedirectURL("facebook");
const SCOPES = [
  "public_profile", "email",
  "pages_show_list", "pages_read_engagement",
  "pages_manage_posts",
];

function buildAuthURL(rerequest = false) {
  const params = new URLSearchParams({
    client_id:     FACEBOOK_APP_ID,
    redirect_uri:  REDIRECT_URL,
    response_type: "token",
    scope:         SCOPES.join(","),
    display:       "popup",
  });
  if (rerequest) params.set("auth_type", "rerequest");
  return `https://www.facebook.com/v25.0/dialog/oauth?${params.toString()}`;
}

function extractToken(redirectUrl) {
  if (!redirectUrl) return null;
  const hash   = redirectUrl.split("#")[1] || "";
  const query  = redirectUrl.split("?")[1] || "";
  const params = new URLSearchParams(hash || query);
  return params.get("access_token");
}

/** Lưu token OAuth vào chrome.storage.local */
async function saveOAuthToken(token) {
  return new Promise(resolve =>
    chrome.storage.local.set({ [OAUTH_TOKEN_KEY]: token, fb_token_timestamp: Date.now() }, resolve)
  );
}

/** Lưu token thủ công vào chrome.storage.local */
async function saveManualToken(token) {
  return new Promise(resolve =>
    chrome.storage.local.set({ [MANUAL_TOKEN_KEY]: token }, resolve)
  );
}

/** Xóa tất cả token */
async function clearManualToken() {
  return new Promise(resolve =>
    chrome.storage.local.remove([MANUAL_TOKEN_KEY, OAUTH_TOKEN_KEY, "fb_token_timestamp"], resolve)
  );
}

/** Lấy token đã lưu (ưu tiên OAuth → manual) */
async function getManualToken() {
  return new Promise(resolve =>
    chrome.storage.local.get([OAUTH_TOKEN_KEY, MANUAL_TOKEN_KEY], r => {
      resolve(r[OAUTH_TOKEN_KEY] || r[MANUAL_TOKEN_KEY] || null);
    })
  );
}

// ── OAuth Login trực tiếp (dùng chrome.identity) ─────────────
async function doOAuthFlow(rerequest = false) {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: buildAuthURL(rerequest), interactive: true },
      (url) => {
        if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
        resolve(url);
      }
    );
  });
}

async function handleLogin() {
  const btn = $("btn-login");
  btn.disabled    = true;
  btn.textContent = "Đang mở cửa sổ đăng nhập...";

  try {
    const redirected = await doOAuthFlow(false);

    const token = extractToken(redirected);
    if (!token) throw new Error("Không lấy được token từ Facebook.");

    await saveOAuthToken(token);
    await loadProfile(token);
    showToast("✓ Đăng nhập thành công!", "success");

  } catch (err) {
    showToast("❌ " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12.073C24 5.403 18.627 0 12 0S0 5.403 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97H15.83c-1.491 0-1.956.93-1.956 1.886v2.267h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/>
      </svg>
      Đăng nhập với Facebook`;
  }
}

// ── Manual Token Login ───────────────────────────────────────
async function handleManualLogin() {
  const raw = $("manual-token-input").value.trim();
  if (!raw) {
    showToast("⚠️ Vui lòng dán Access Token vào ô trống", "error");
    return;
  }
  if (raw.length < 20) {
    showToast("❌ Token quá ngắn, hãy kiểm tra lại", "error");
    return;
  }

  const btn = $("btn-manual-login");
  btn.disabled = true;
  btn.textContent = "Đang kiểm tra token...";

  try {
    // Thử gọi /me để validate token ngay lập tức
    const user = await fetchMe(raw);
    await saveManualToken(raw);
    renderProfile(user, raw);
    showToast("✓ Kết nối thành công!", "success");
  } catch (err) {
    showToast("❌ Token không hợp lệ: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <polyline points="20 6 9 17 4 12"/>
      </svg>
      Xác nhận Token & Kết nối`;
  }
}

// ── Logout ───────────────────────────────────────────────────
async function handleLogout() {
  await clearManualToken();
  _token = null;
  _user  = null;
  $("btn-logout").classList.add("hidden");
  $("manual-token-input").value = "";
  showSection("section-login");
  showToast("Đã đăng xuất");
}

// ── Load profile ─────────────────────────────────────────────
async function loadProfile(token) {
  showSection("loading");
  try {
    const user = await fetchMe(token);
    renderProfile(user, token);
  } catch (err) {
    showToast("❌ Token hết hạn hoặc không hợp lệ: " + err.message, "error");
    await clearManualToken();
    showSection("section-login");
  }
}

// ============================================================
// Init
// ============================================================

function initTabs() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".tab-content").forEach((c) => c.classList.add("hidden"));
      tab.classList.add("active");
      $(`tab-${tab.dataset.tab}`)?.classList.remove("hidden");
    });
  });
}

function initLoginModeTabs() {
  document.querySelectorAll(".login-mode-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".login-mode-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".login-mode-content").forEach((c) => c.classList.add("hidden"));
      tab.classList.add("active");
      $(`mode-${tab.dataset.mode}`)?.classList.remove("hidden");
    });
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  initTabs();
  initLoginModeTabs();
  initInteractions();
  initMessenger();

  $("btn-login").addEventListener("click", handleLogin);
  $("btn-manual-login").addEventListener("click", handleManualLogin);
  $("btn-logout").addEventListener("click", handleLogout);

  // Load pages
  $("btn-load-pages").addEventListener("click", async () => {
    if (!_token) return;
    const btn = $("btn-load-pages");
    btn.disabled = true;
    btn.textContent = "Đang tải...";
    $("pages-permission-notice").classList.add("hidden");
    try {
      const data = await fetchMyPages(_token);
      renderPages(data);
      showToast(`✓ Tìm thấy ${data.data?.length || 0} trang`, "success");
    } catch (err) {
      if (err.message.includes("pages_show_list") || err.message.includes("190") ||
          err.message.includes("200") || err.message.includes("accounts")) {
        $("pages-permission-notice").classList.remove("hidden");
        showToast("⚠️ Thiếu quyền — nhấn 🔑 Cấp quyền lại", "error");
      } else {
        showToast("❌ " + err.message, "error");
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg> Tải danh sách trang`;
    }
  });

  // Cấp quyền lại (rerequest)
  $("btn-rerequest").addEventListener("click", async () => {
    const rb = $("btn-rerequest");
    rb.textContent = "Đang mở..."; rb.disabled = true;
    try {
      const redirected = await doOAuthFlow(true);
      const token = extractToken(redirected);
      if (!token) throw new Error("Không lấy được token");
      await saveOAuthToken(token);
      _token = token;
      $("pages-permission-notice").classList.add("hidden");
      showToast("✓ Đã cấp quyền! Đang tải danh sách trang...", "success");
      setTimeout(() => $("btn-load-pages").click(), 600);
    } catch (e) {
      showToast("❌ " + e.message, "error");
    } finally {
      rb.textContent = "🔑 Cấp quyền lại"; rb.disabled = false;
    }
  });

  // Back button in page detail
  $("btn-back-pages").addEventListener("click", () => {
    $("page-detail").classList.add("hidden");
    $("pages-list").classList.remove("hidden");
    $("btn-load-pages").closest(".pages-header").classList.remove("hidden");
  });

  // Cho phép Ctrl+Enter trong textarea để submit
  $("manual-token-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleManualLogin();
  });

  // Load friends
  $("btn-load-friends").addEventListener("click", async () => {
    if (!_token) return;
    const btn = $("btn-load-friends");
    btn.disabled = true;
    btn.textContent = "Đang tải...";
    try {
      const data = await fetchFriends(_token);
      renderFriends(data);
      showToast(`✓ Đã tải ${data.data?.length || 0} bạn bè`, "success");
    } catch (err) {
      showToast("❌ " + err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Tải danh sách";
    }
  });

  // Lookup UID
  $("btn-lookup").addEventListener("click", async () => {
    const uid = $("lookup-input").value.trim();
    if (!uid || !_token) return;
    const btn = $("btn-lookup");
    btn.disabled = true;
    btn.textContent = "Đang tra cứu...";
    const resultEl = $("lookup-result");
    resultEl.classList.remove("hidden");
    resultEl.innerHTML = `<div class="spinner" style="margin:16px auto"></div>`;
    try {
      const data = await lookupUser(uid, _token);
      renderLookup(data);
      showToast("✓ Tra cứu thành công", "success");
    } catch (err) {
      if (err.message === "PERSONAL_UID_BLOCKED") {
        resultEl.innerHTML = `
          <div class="lookup-blocked">
            <div class="lookup-blocked-icon">🔒</div>
            <div class="lookup-blocked-title">Không thể tra cứu UID cá nhân</div>
            <div class="lookup-blocked-desc">
              Facebook đã chặn việc tra cứu UID cá nhân qua Graph API từ năm 2018 để bảo vệ quyền riêng tư.<br/><br/>
              <strong>UID <code>${escHtml(uid)}</code> tồn tại</strong> nhưng không thể lấy thông tin.
            </div>
            <div class="lookup-blocked-alternatives">
              <div class="alt-title">✅ Những gì vẫn tra cứu được:</div>
              <ul>
                <li><strong>Page ID / Username của Page</strong> — vd: <code>facebook</code>, <code>123456789</code></li>
                <li><strong>ID của chính bạn</strong> — xem tab Profile</li>
              </ul>
              <div class="alt-title" style="margin-top:8px">🔎 Để xem tên của UID cá nhân:</div>
              <ul>
                <li>Mở <a href="https://www.facebook.com/profile.php?id=${escHtml(uid)}" target="_blank" class="link">facebook.com/profile.php?id=${escHtml(uid)} ↗</a></li>
              </ul>
            </div>
          </div>`;
      } else {
        resultEl.innerHTML = `<p style="color:#e41e3f;padding:12px;text-align:center">❌ ${escHtml(err.message)}</p>`;
        showToast("❌ " + err.message, "error");
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Tra cứu";
    }
  });

  $("lookup-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("btn-lookup").click();
  });

  // Kiểm tra token đã lưu (OAuth hoặc manual, trực tiếp từ storage)
  showSection("loading");
  try {
    const savedToken = await getManualToken();
    if (savedToken) {
      await loadProfile(savedToken);
      return;
    }
  } catch (e) {
    console.warn("Lỗi khi đọc token:", e);
  }
  showSection("section-login");
});

// ============================================================
// Tab: Tương tác — Posts / Comments / Reactions
// ============================================================

const REACTION_EMOJI_MAP = { LIKE:"👍", LOVE:"❤️", HAHA:"😆", WOW:"😮", SAD:"😢", ANGRY:"😡", CARE:"🤗" };
let _posts          = [];
let _selectedPost   = null;
let _reactionData   = [];
let _reactionsAllTypes = []; // full list từ /reactions (lọc loại trên client)
/** Khi /reactions trả data rỗng nhưng vẫn có tổng: { total, byType } từ summary trên post */
let _reactionSummaryByType = null;
let _commentData    = [];
let _interactToken  = null; // Page Token dùng cho reactions/comments

const REACTION_TYPES_FOR_SUMMARY = ["LIKE", "LOVE", "HAHA", "WOW", "SAD", "ANGRY", "CARE"];

function getReactionTypeFilter() {
  return ($("reaction-filter-sel")?.value || "").trim();
}

/** Lấy tổng + số theo từng loại qua field expansion (không cần danh sách người). */
async function fetchPostReactionSummaries(postId, tok) {
  const byType = {};
  let total = 0;
  try {
    const j = await graphAPI(`/${postId}`, {
      fields: "reactions.limit(0).summary(true)",
    }, tok);
    total = j.reactions?.summary?.total_count ?? 0;
  } catch (_) {
    return { total: 0, byType };
  }
  const parts = REACTION_TYPES_FOR_SUMMARY.map(
    (t) => `r_${t}:reactions.type(${t}).limit(0).summary(true)`
  );
  try {
    const j2 = await graphAPI(`/${postId}`, { fields: parts.join(",") }, tok);
    for (const t of REACTION_TYPES_FOR_SUMMARY) {
      const n = j2[`r_${t}`]?.summary?.total_count;
      if (typeof n === "number" && n > 0) byType[t] = n;
    }
  } catch (_) {
    /* một số app chỉ cho tổng, không cho breakdown */
  }
  return { total, byType };
}

/** Kiểm tra quyền thực tế của token hiện tại */
async function checkTokenPermissions() {
  if (!_token) return null;
  try {
    const data = await graphAPI("/me/permissions", {}, _token);
    const granted = {};
    for (const p of (data.data || [])) {
      granted[p.permission] = p.status; // "granted" | "declined"
    }
    return granted;
  } catch(e) {
    return null;
  }
}

/** Tải danh sách bài viết gần đây của trang */
async function loadPosts() {
  if (!_token) { showToast("⚠️ Chưa đăng nhập", "error"); return; }
  const btn = $("btn-load-posts");
  btn.disabled = true; btn.textContent = "Đang tải...";
  try {
    // Đọc token mới nhất từ storage
    const freshToken = await getManualToken();
    if (freshToken) _token = freshToken;

    const inputPageId = ($("page-id-input")?.value || "").trim();
    let pageId    = inputPageId || null;
    let pageToken = _token;

    // LUÔN thử /me/accounts để lấy Page Token chính xác
    // (kể cả khi user đã nhập Page ID thủ công)
    try {
      const acc = await graphAPI("/me/accounts", { fields: "id,name,access_token", limit: "25" }, _token);
      if (acc.data && acc.data.length > 0) {
        _pages = acc.data;
        if (!pageId) {
          // Chưa nhập → dùng trang đầu tiên
          pageId    = acc.data[0].id;
          pageToken = acc.data[0].access_token || _token;
          const inp = $("page-id-input");
          if (inp) inp.value = pageId;
        } else {
          // Đã nhập Page ID → tìm Page Token tương ứng
          const match = acc.data.find(p => p.id === pageId);
          if (match && match.access_token) {
            pageToken = match.access_token;
          }
          // Nếu không tìm thấy → giữ nguyên _token
        }
      }
    } catch(_accErr) {
      // /me/accounts thất bại (Page Token hoặc thiếu quyền)
      if (!pageId) {
        try {
          const me = await graphAPI("/me", { fields: "id,name" }, _token);
          pageId = me.id;
          const inp = $("page-id-input");
          if (inp) inp.value = pageId;
        } catch(e2) {
          throw new Error("Nhập Page ID vào ô trên rồi thử lại.");
        }
      }
    }

    if (!pageId) throw new Error("Vui lòng nhập Page ID vào ô trên.");

    const data = await graphAPI(`/${pageId}/posts`, {
      fields: "id,message,story,created_time",
      limit: "20",
    }, pageToken);

    _posts = data.data || [];
    _interactToken = pageToken;

    renderPosts();
    const st = $("posts-status");
    st.textContent = `${_posts.length} bài viết`; st.style.display = "inline";
    showToast(`✓ Tải được ${_posts.length} bài viết`, "success");
  } catch(e) {
    showToast("❌ " + e.message, "error");
    // Code 10 = thiếu quyền pages_read_engagement → chẩn đoán & hướng dẫn
    if (e.message.includes("10") || e.message.includes("pages_read")) {
      $("posts-list").innerHTML = `<div class="spinner" style="margin:12px auto"></div>`;
      // Kiểm tra quyền thực tế
      const perms = await checkTokenPermissions();
      const hasEngagement = perms?.pages_read_engagement === "granted";
      const hasPagesShow  = perms?.pages_show_list === "granted";
      $("posts-list").innerHTML = buildCode10Guide(hasEngagement, hasPagesShow);
      // Gắn sự kiện sau khi render
      const reloginBtn = $("btn-relogin-interact");
      if (reloginBtn) {
        reloginBtn.addEventListener("click", async () => {
          reloginBtn.textContent = "Đang mở..."; reloginBtn.disabled = true;
          try {
            const redirected = await doOAuthFlow(true);
            const token = extractToken(redirected);
            if (!token) throw new Error("Không lấy được token");
            await saveOAuthToken(token);
            _token = token;
            _interactToken = token;
            showToast("✓ Đã cấp quyền! Đang tải bài viết...", "success");
            $("posts-list").innerHTML = "";
            setTimeout(() => $("btn-load-posts").click(), 600);
          } catch(err) {
            showToast("❌ " + err.message, "error");
            reloginBtn.textContent = "🔑 Đăng nhập lại & Cấp quyền"; reloginBtn.disabled = false;
          }
        });
      }
    }
  } finally {
    btn.disabled = false; btn.textContent = "📋 Tải bài viết gần đây";
  }
}

function buildCode10Guide(hasEngagement, hasPagesShow) {
  const statusRow = (label, ok) =>
    `<div style="display:flex;align-items:center;gap:6px;margin:3px 0">
      <span style="font-size:14px">${ok ? "✅" : "❌"}</span>
      <code>${label}</code>: ${ok ? '<span style="color:#2e7d32">Đã cấp</span>' : '<span style="color:#c62828">Chưa có</span>'}
    </div>`;

  let steps = "";
  if (!hasEngagement || !hasPagesShow) {
    steps = `
      <div style="margin-top:10px;font-weight:600">📌 Cách 1 — Đăng nhập lại & Cấp quyền:</div>
      <button id="btn-relogin-interact" style="margin-top:8px;padding:8px 18px;background:#1877F2;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;font-size:13px">
        🔑 Đăng nhập lại & Cấp quyền
      </button>
      <div style="margin-top:4px;font-size:11px;color:#65676b">Khi màn hình hiện ra → nhớ tích chọn trang của bạn</div>`;
  }

  return `
    <div style="background:#fff3cd;border-radius:8px;padding:14px;font-size:13px;color:#856404;line-height:1.9">
      <div style="font-weight:700;margin-bottom:8px">⚠️ Lỗi [Code 10] — Thiếu quyền API</div>
      <div style="margin-bottom:8px">Trạng thái token hiện tại:</div>
      ${statusRow("pages_show_list", hasPagesShow)}
      ${statusRow("pages_read_engagement", hasEngagement)}
      ${steps}
      <hr style="margin:12px 0;border:none;border-top:1px solid #e0c050"/>
      <div style="font-weight:600">📌 Cách 2 — Dùng token từ Graph API Explorer:</div>
      <ol style="margin:6px 0 0 16px;padding:0;line-height:2">
        <li>Vào <a href="https://developers.facebook.com/tools/explorer/?app_id=1283749983710836" target="_blank" style="color:#1877F2">Graph API Explorer ↗</a></li>
        <li>Nhấn <strong>"Generate Access Token"</strong></li>
        <li>Tích: <code>pages_show_list</code> + <code>pages_read_engagement</code></li>
        <li>Chọn trang <strong>WebtoolIngaymoi</strong> khi được hỏi</li>
        <li>Copy token → dán vào tab <strong>"Dán Token thủ công"</strong> ở trang đăng nhập</li>
      </ol>
      <hr style="margin:12px 0;border:none;border-top:1px solid #e0c050"/>
      <div style="font-weight:600">📌 Cách 3 — Bật tính năng trong App Dashboard:</div>
      <ol style="margin:6px 0 0 16px;padding:0;line-height:2">
        <li>Vào <a href="https://developers.facebook.com/apps/1283749983710836/review/feature/?feature=PAGE_PUBLIC_CONTENT_ACCESS" target="_blank" style="color:#1877F2">App Dashboard → Tính năng ↗</a></li>
        <li>Tìm <strong>"Page Public Content Access"</strong> hoặc <strong>"Quyền truy cập nội dung công khai Trang"</strong></li>
        <li>Nhấn <strong>"Request"</strong> hoặc bật Development Access</li>
        <li>Quay lại đây và thử tải bài viết lại</li>
      </ol>
    </div>`;
}

function renderPosts() {
  const list = $("posts-list");
  if (!_posts.length) {
    list.innerHTML = `<p style="color:#65676b;text-align:center;padding:16px">Không có bài viết nào</p>`;
    return;
  }
  list.innerHTML = _posts.map((p, i) => {
    const msg  = p.message || p.story || "(Không có nội dung)";
    const date = new Date(p.created_time).toLocaleString("vi-VN");
    return `
      <div class="post-item" data-index="${i}">
        <div class="post-item-date">${date}</div>
        <div class="post-item-msg">${escHtml(msg)}</div>
      </div>`;
  }).join("");

  list.querySelectorAll(".post-item").forEach(el => {
    el.addEventListener("click", () => {
      list.querySelectorAll(".post-item").forEach(x => x.classList.remove("selected"));
      el.classList.add("selected");
      const idx = parseInt(el.dataset.index);
      openInteractPanel(_posts[idx]);
    });
  });
}

function openInteractPanel(post) {
  _selectedPost = post;
  _reactionData = []; _reactionsAllTypes = []; _reactionSummaryByType = null; _commentData = [];
  $("posts-list").classList.add("hidden");
  $("btn-load-posts").closest(".interact-header").classList.add("hidden");
  $("interact-panel").classList.remove("hidden");
  const msg = post.message || post.story || post.id;
  $("interact-post-title").textContent = msg.slice(0, 60) + (msg.length > 60 ? "…" : "");
  $("reactions-list").innerHTML = "";
  $("comments-list").innerHTML = "";
  $("reactions-count").style.display = "none";
  $("comments-count").style.display  = "none";
  $("btn-export-reactions").disabled = true;
  $("btn-export-comments").disabled  = true;
}

function updateReactionsToolbarState() {
  const cnt = $("reactions-count");
  let n = _reactionData.length;
  if (!n && _reactionSummaryByType) {
    const f = getReactionTypeFilter();
    if (f) n = _reactionSummaryByType.byType[f] ?? 0;
    else n = _reactionSummaryByType.total;
  }
  cnt.textContent = `${n} reactions`;
  cnt.style.display = "inline";
  const canExport =
    _reactionData.length > 0 ||
    (_reactionSummaryByType &&
      (_reactionSummaryByType.total > 0 ||
        Object.keys(_reactionSummaryByType.byType).length > 0));
  $("btn-export-reactions").disabled = !canExport;
}

/** Áp dụng bộ lọc loại reaction lên danh sách đã tải (hoặc chỉ cập nhật UI summary). */
function applyReactionFilterFromSelect() {
  const typeFilter = getReactionTypeFilter();
  _reactionData = typeFilter
    ? _reactionsAllTypes.filter((r) => r.type === typeFilter)
    : _reactionsAllTypes.slice();
  renderReactions();
  updateReactionsToolbarState();
}

/**
 * Tải reactions: không gửi ?type= lên API (tránh data rỗng sai); có summary khi Meta không trả danh sách người.
 */
async function loadReactions() {
  if (!_selectedPost) return;
  const btn = $("btn-load-reactions");
  btn.disabled = true; btn.textContent = "Đang tải...";
  _reactionSummaryByType = null;
  try {
    const params = {
      fields: "id,name,picture.type(small),type",
      limit: "200",
    };
    const tok = _interactToken || _token;
    const data = await graphAPI(`/${_selectedPost.id}/reactions`, params, tok);
    const all = [...(data.data || [])];
    let next = data.paging?.cursors?.after;
    while (next && all.length < 2000) {
      const more = await graphAPI(`/${_selectedPost.id}/reactions`,
        { ...params, after: next, limit: "200" }, tok);
      all.push(...(more.data || []));
      next = more.paging?.cursors?.after;
      if (!(more.data?.length)) break;
    }
    _reactionsAllTypes = all;
    if (!all.length) {
      _reactionSummaryByType = await fetchPostReactionSummaries(_selectedPost.id, tok);
      if (!_reactionSummaryByType.total && !Object.keys(_reactionSummaryByType.byType).length) {
        _reactionSummaryByType = null;
      }
    }
    applyReactionFilterFromSelect();
    if (all.length) {
      showToast(`✓ Đã tải ${all.length} reactions`, "success");
    } else if (_reactionSummaryByType) {
      showToast(
        `⚠️ Không có danh sách người — hiển thị tổng/summary (${_reactionSummaryByType.total || "?"})`,
        "default"
      );
    } else {
      showToast("✓ 0 reactions", "success");
    }
  } catch (e) {
    showToast("❌ " + e.message, "error");
  } finally {
    btn.disabled = false; btn.textContent = "Tải reactions";
  }
}

function renderReactions() {
  const list = $("reactions-list");
  const typeFilter = getReactionTypeFilter();

  if (_reactionData.length) {
    list.innerHTML = _reactionData
      .map((r) => {
        const emoji = REACTION_EMOJI_MAP[r.type] || "❓";
        const pic = r.picture?.data?.url || r.pic || "";
        return `
      <div class="interact-item">
        ${pic ? `<img class="interact-avatar" src="${escHtml(pic)}" alt="" onerror="this.style.display='none'">` :
                `<div class="interact-avatar" style="display:flex;align-items:center;justify-content:center;font-size:16px">👤</div>`}
        <div class="interact-info">
          <div class="interact-name">${escHtml(r.name)}</div>
          <div class="interact-uid">${r.id}</div>
        </div>
        <div class="interact-reaction">${emoji}</div>
        <button class="btn btn-secondary btn-sm" style="padding:4px 8px;font-size:11px"
          onclick="navigator.clipboard.writeText('${r.id}').then(()=>showToast('✓ Copy UID!','success'))">Copy</button>
      </div>`;
      })
      .join("");
    return;
  }

  if (
    _reactionSummaryByType &&
    (_reactionSummaryByType.total > 0 ||
      Object.keys(_reactionSummaryByType.byType).length > 0)
  ) {
    const { total, byType } = _reactionSummaryByType;
    let entries = Object.entries(byType).sort((a, b) => b[1] - a[1]);
    if (typeFilter) {
      const c = byType[typeFilter];
      entries = typeof c === "number" && c > 0 ? [[typeFilter, c]] : [];
    }
    const rows = entries
      .map(([t, n]) => {
        const emoji = REACTION_EMOJI_MAP[t] || "";
        return `<div class="reaction-summary-row"><span class="r-sum-emoji">${emoji}</span><span class="r-sum-label">${escHtml(t)}</span><span class="r-sum-n">${n}</span></div>`;
      })
      .join("");
    const sumParts = Object.values(byType).reduce((a, b) => a + b, 0);
    const extra =
      total > 0 && sumParts === 0
        ? `<p class="reaction-summary-note">Không lấy được chi tiết theo loại; <strong>tổng reaction: ${total}</strong> (theo Meta).</p>`
        : total > 0 && sumParts > 0 && sumParts !== total
          ? `<p class="reaction-summary-note">Tổng theo loại (${sumParts}) có thể khác tổng summary (${total}) tùy phiên bản API.</p>`
          : "";
    const emptyFilter =
      typeFilter && !entries.length
        ? `<p class="reaction-summary-note">Bộ lọc <strong>${escHtml(typeFilter)}</strong>: 0 (theo summary).</p>`
        : "";
    list.innerHTML = `
      <div class="reaction-summary-panel">
        <p class="reaction-summary-lead">Meta <strong>không trả danh sách người</strong> qua <code>/reactions</code> với token/quyền hiện tại. Dưới đây là <strong>số liệu summary</strong> gần với facebook.com (không có UID/tên từng người).</p>
        ${total ? `<p class="reaction-summary-total">Tổng: <strong>${total}</strong></p>` : ""}
        ${rows ? `<div class="reaction-summary-rows">${rows}</div>` : ""}
        ${extra}
        ${emptyFilter}
      </div>`;
    return;
  }

  list.innerHTML = `<p style="color:#65676b;text-align:center;padding:16px">Không có reaction nào</p>`;
}

/** Tải bình luận của bài viết đang chọn */
async function loadComments() {
  if (!_selectedPost) return;
  const btn = $("btn-load-comments");
  btn.disabled = true; btn.textContent = "Đang tải...";
  try {
    const tok  = _interactToken || _token;
    const data = await graphAPI(`/${_selectedPost.id}/comments`, {
      fields: "id,from,message,created_time",
      limit: "200",
    }, tok);
    _commentData = data.data || [];
    let next = data.paging?.cursors?.after;
    while (next && _commentData.length < 2000) {
      const more = await graphAPI(`/${_selectedPost.id}/comments`,
        { fields: "id,from,message,created_time", limit: "200", after: next }, tok);
      _commentData.push(...(more.data || []));
      next = more.paging?.cursors?.after;
      if (!(more.data?.length)) break;
    }
    renderComments();
    $("btn-export-comments").disabled = !_commentData.length;
    const cnt = $("comments-count");
    cnt.textContent = `${_commentData.length} bình luận`; cnt.style.display = "inline";
    showToast(`✓ ${_commentData.length} bình luận`, "success");
  } catch(e) {
    showToast("❌ " + e.message, "error");
  } finally {
    btn.disabled = false; btn.textContent = "Tải bình luận";
  }
}

function renderComments() {
  const list = $("comments-list");
  if (!_commentData.length) {
    list.innerHTML = `<p style="color:#65676b;text-align:center;padding:16px">Không có bình luận nào</p>`;
    return;
  }
  list.innerHTML = _commentData.map(c => {
    const name = c.from?.name || "Ẩn danh";
    const uid  = c.from?.id   || "—";
    const date = c.created_time ? new Date(c.created_time).toLocaleString("vi-VN") : "";
    return `
      <div class="interact-item">
        <div class="interact-avatar" style="display:flex;align-items:center;justify-content:center;font-size:16px;background:#e4e6ea">👤</div>
        <div class="interact-info">
          <div class="interact-name">${escHtml(name)}</div>
          <div class="interact-uid">${uid}</div>
          <div class="interact-meta">${escHtml(c.message || "")} · ${date}</div>
        </div>
        <button class="btn btn-secondary btn-sm" style="padding:4px 8px;font-size:11px"
          onclick="navigator.clipboard.writeText('${uid}').then(()=>showToast('✓ Copy UID!','success'))">Copy</button>
      </div>`;
  }).join("");
}

function exportInteractCSV(data, type) {
  const bom = "\uFEFF";
  let rows;
  if (type === "reactions") {
    if (data.length) {
      rows = ["UID,Tên,Reaction", ...data.map(r =>
        `${r.id},"${(r.name||"").replace(/"/g,'""')}",${r.type}`)];
    } else if (_reactionSummaryByType) {
      const { total, byType } = _reactionSummaryByType;
      const lines = Object.entries(byType).map(([t, n]) => `${t},${n}`);
      rows = ["Loại,Số lượng", ...lines, `TOTAL_SUMMARY,${total}`];
    } else {
      rows = ["UID,Tên,Reaction"];
    }
  } else {
    rows = ["UID,Tên,Bình luận,Thời gian", ...data.map(c =>
      `${c.from?.id||""},"${(c.from?.name||"").replace(/"/g,'""')}","${(c.message||"").replace(/"/g,'""')}",${c.created_time||""}`)];
  }
  const blob = new Blob([bom + rows.join("\n")], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement("a"), { href: url, download: `fb_${type}_${Date.now()}.csv` });
  a.click(); URL.revokeObjectURL(url);
}

// ============================================================
// Tab: Nhắn tin theo UID — mở facebook.com/messages (thủ công)
// ============================================================

let _msgUidQueue = [];
let _msgUidQueueIndex = 0;

/** Trích các UID số (8–19 chữ số) từ văn bản dán */
function parseUidListFromPaste(raw) {
  const s = String(raw || "");
  const found = new Set();
  const re = /\d{8,19}/g;
  let m;
  while ((m = re.exec(s)) !== null) found.add(m[0]);
  return [...found];
}

function messengerChatUrl(uid) {
  return `https://www.facebook.com/messages/t/${encodeURIComponent(uid)}`;
}

function profileUrlFromUid(uid) {
  return `https://www.facebook.com/${encodeURIComponent(uid)}`;
}

function renderMessengerUidRows(uids) {
  const list = $("msg-uid-list");
  if (!uids.length) {
    list.innerHTML = `<p class="msg-empty">Không tìm thấy UID số (8–19 chữ số).</p>`;
    return;
  }
  list.innerHTML = uids
    .map(
      (uid) => `
    <div class="msg-uid-row">
      <code>${escHtml(uid)}</code>
      <button type="button" class="btn btn-primary btn-sm btn-msg-open" data-uid="${escHtml(uid)}">💬 Mở chat</button>
      <a class="btn btn-secondary btn-sm" href="${profileUrlFromUid(uid)}" target="_blank" rel="noopener noreferrer">Hồ sơ</a>
    </div>`
    )
    .join("");
  list.querySelectorAll(".btn-msg-open").forEach((btn) => {
    btn.addEventListener("click", () => {
      const uid = btn.getAttribute("data-uid");
      if (!uid) return;
      window.open(messengerChatUrl(uid), "_blank", "noopener,noreferrer");
    });
  });
}

function initMessenger() {
  $("btn-msg-parse")?.addEventListener("click", () => {
    const raw = $("msg-uid-input")?.value || "";
    const uids = parseUidListFromPaste(raw);
    _msgUidQueue = uids;
    _msgUidQueueIndex = 0;
    const st = $("msg-parse-status");
    if (uids.length) {
      st.textContent = `✓ Tìm thấy ${uids.length} UID — bấm « Mở chat » từng dòng hoặc « Mở chat UID tiếp theo ».`;
      st.classList.remove("hidden");
    } else {
      st.textContent = "";
      st.classList.add("hidden");
    }
    renderMessengerUidRows(uids);
  });

  $("btn-msg-copy-body")?.addEventListener("click", async () => {
    const t = ($("msg-body-input")?.value || "").trim();
    if (!t) {
      showToast("Ô « Nội dung tin nhắn » đang trống", "error");
      return;
    }
    await copyText(t, "Đã copy — dán vào Messenger (Ctrl+V)");
  });

  $("btn-msg-open-next")?.addEventListener("click", () => {
    if (!_msgUidQueue.length) {
      const uids = parseUidListFromPaste($("msg-uid-input")?.value || "");
      if (!uids.length) {
        showToast("Chưa có UID — dán và bấm « Phân tích UID »", "error");
        return;
      }
      _msgUidQueue = uids;
      _msgUidQueueIndex = 0;
    }
    if (_msgUidQueueIndex >= _msgUidQueue.length) {
      showToast("Đã mở hết danh sách — « Phân tích UID » để làm mới", "default");
      _msgUidQueueIndex = 0;
      return;
    }
    const uid = _msgUidQueue[_msgUidQueueIndex++];
    window.open(messengerChatUrl(uid), "_blank", "noopener,noreferrer");
    showToast(`Đã mở ${uid} (${_msgUidQueueIndex}/${_msgUidQueue.length})`, "success");
  });
}

function initInteractions() {
  $("btn-load-posts").addEventListener("click", loadPosts);

  $("btn-back-posts").addEventListener("click", () => {
    $("interact-panel").classList.add("hidden");
    $("posts-list").classList.remove("hidden");
    $("btn-load-posts").closest(".interact-header").classList.remove("hidden");
  });

  // Sub-tabs
  document.querySelectorAll(".interact-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".interact-tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".itab-content").forEach(c => c.classList.add("hidden"));
      tab.classList.add("active");
      $(`itab-${tab.dataset.itab}`)?.classList.remove("hidden");
    });
  });

  $("btn-load-reactions").addEventListener("click", loadReactions);
  $("reaction-filter-sel")?.addEventListener("change", () => {
    if (_reactionsAllTypes.length || _reactionSummaryByType) applyReactionFilterFromSelect();
  });
  $("btn-load-comments").addEventListener("click", loadComments);
  $("btn-export-reactions").addEventListener("click", () => exportInteractCSV(_reactionData, "reactions"));
  $("btn-export-comments").addEventListener("click",  () => exportInteractCSV(_commentData,  "comments"));
}

// Expose cho inline onclick
window.showToast = showToast;
