/**
 * Background Service Worker
 * - Facebook OAuth (login / logout / getToken)
 * - Graph API proxy (tránh CORS)
 */

const FACEBOOK_APP_ID = "1283749983710836";
const REDIRECT_URL    = chrome.identity.getRedirectURL("facebook");
const GRAPH_BASE      = "https://graph.facebook.com/v25.0";
const SCOPES = [
  "public_profile",
  "email",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
];

// ── OAuth helpers ─────────────────────────────────────────────────────────────
function buildAuthURL() {
  const params = new URLSearchParams({
    client_id:     FACEBOOK_APP_ID,
    redirect_uri:  REDIRECT_URL,
    response_type: "token",
    scope:         SCOPES.join(","),
    display:       "popup",
  });
  return `https://www.facebook.com/v25.0/dialog/oauth?${params.toString()}`;
}

function extractToken(redirectUrl) {
  if (!redirectUrl) return null;
  const hash   = redirectUrl.split("#")[1] || "";
  const query  = redirectUrl.split("?")[1] || "";
  const params = new URLSearchParams(hash || query);
  return params.get("access_token");
}

async function facebookLogin() {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: buildAuthURL(), interactive: true },
      (redirectUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message)); return;
        }
        const token = extractToken(redirectUrl);
        if (!token) { reject(new Error("Không lấy được access token")); return; }
        chrome.storage.local.set({
          fb_access_token:     token,
          fb_token_timestamp:  Date.now(),
        }, () => resolve(token));
      }
    );
  });
}

async function facebookLogout() {
  return new Promise(resolve =>
    chrome.storage.local.remove(
      ["fb_access_token", "fb_token_timestamp", "fb_user_info", "fb_page_token"],
      resolve
    )
  );
}

async function getStoredToken() {
  return new Promise(resolve => {
    chrome.storage.local.get(["fb_access_token", "fb_token_timestamp"], result => {
      if (!result.fb_access_token) { resolve(null); return; }
      const expired = Date.now() - (result.fb_token_timestamp || 0) > 50 * 86400 * 1000;
      resolve(expired ? null : result.fb_access_token);
    });
  });
}

// ── Graph API proxy ───────────────────────────────────────────────────────────
/**
 * msg.endpoint  — ví dụ "/me", "/me/accounts", "/{page-id}/feed"
 * msg.params    — object thêm vào query string (ngoài access_token)
 * msg.method    — "GET" | "POST" (mặc định GET)
 * msg.body      — object nếu POST
 * msg.token     — override token (tùy chọn)
 */
async function callGraphAPI(msg) {
  // Lấy token
  let token = msg.token;
  if (!token) {
    token = await getStoredToken();
    if (!token) throw new Error("Chưa đăng nhập. Vui lòng đăng nhập trước.");
  }

  const method   = (msg.method || "GET").toUpperCase();
  const endpoint = msg.endpoint.startsWith("/") ? msg.endpoint : "/" + msg.endpoint;
  const params   = new URLSearchParams({ access_token: token, ...(msg.params || {}) });
  const url      = `${GRAPH_BASE}${endpoint}?${params.toString()}`;

  const options = { method };
  if (method === "POST" && msg.body) {
    options.headers = { "Content-Type": "application/json" };
    options.body    = JSON.stringify(msg.body);
  }

  const res  = await fetch(url, options);
  const data = await res.json();
  if (data.error) throw new Error(`[${data.error.code}] ${data.error.message}`);
  return data;
}

// ── Batch helper: enrichUID ───────────────────────────────────────────────────
// Nhận mảng UID số → gọi batch Graph API → trả về { uid: { name, picture, ... } }
async function batchEnrichUIDs(uids, token) {
  if (!uids.length) return {};
  const batchSize = 50;
  const result    = {};

  for (let i = 0; i < uids.length; i += batchSize) {
    const chunk  = uids.slice(i, i + batchSize);
    const ids    = chunk.join(",");
    const params = new URLSearchParams({
      access_token: token,
      ids,
      fields: "id,name,picture.type(large)",
    });
    const res  = await fetch(`${GRAPH_BASE}/?${params}`);
    const data = await res.json();
    if (data.error) {
      const e = data.error;
      throw new Error(`[${e.code}] ${e.message}`);
    }
    Object.assign(result, data);
  }
  return result;
}

// ── Target Scan Coordinator ───────────────────────────────────────────────────
// startTargetScan: mở tab trong nền (active:false) → popup giữ nguyên
// → popup tự poll tab.status + retry startScroll trực tiếp

// ── Global UID Store ──────────────────────────────────────────────────────────
// Lưu trữ UID qua các phiên làm việc khác nhau
const STORE_KEY = "fb_uid_global_store";

async function getGlobalStore() {
  return new Promise(resolve => {
    chrome.storage.local.get(STORE_KEY, result => {
      resolve(result[STORE_KEY] || {});
    });
  });
}

async function saveToGlobalStore(users) {
  // users: mảng object { id, name, avatar, reaction, score, leadStatus, source, url }
  const store = await getGlobalStore();
  let added = 0;
  users.forEach(u => {
    const key = u.id;
    if (!key) return;
    if (!store[key]) {
      store[key] = { ...u, firstSeen: Date.now() };
      added++;
    } else {
      // Cập nhật thông tin còn thiếu
      if (!store[key].name   && u.name)   store[key].name   = u.name;
      if (!store[key].avatar && u.avatar) store[key].avatar = u.avatar;
      if ((u.score ?? 0) > (store[key].score ?? 0)) {
        store[key].score      = u.score;
        store[key].leadStatus = u.leadStatus;
        store[key].reaction   = u.reaction;
      }
      store[key].lastSeen = Date.now();
    }
  });
  await new Promise(resolve => chrome.storage.local.set({ [STORE_KEY]: store }, resolve));
  return { added, total: Object.keys(store).length };
}

async function markContacted(uid) {
  const store = await getGlobalStore();
  if (store[uid]) {
    store[uid].contacted    = true;
    store[uid].contactedAt  = Date.now();
    await new Promise(resolve => chrome.storage.local.set({ [STORE_KEY]: store }, resolve));
  }
  return { ok: true };
}

async function clearGlobalStore() {
  await new Promise(resolve => chrome.storage.local.remove(STORE_KEY, resolve));
  return { ok: true };
}

// ── Message listener ──────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {

  // --- OAuth ---
  if (msg.action === "login") {
    facebookLogin()
      .then(token => sendResponse({ success: true, token }))
      .catch(err  => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (msg.action === "logout") {
    facebookLogout()
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (msg.action === "getToken") {
    getStoredToken()
      .then(token => sendResponse({ token }))
      .catch(()   => sendResponse({ token: null }));
    return true;
  }

  // --- Graph API ---
  if (msg.action === "graphApi") {
    callGraphAPI(msg)
      .then(data => sendResponse({ ok: true, data }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  // --- Batch enrich UIDs ---
  if (msg.action === "enrichUIDs") {
    getStoredToken().then(token => {
      if (!token) { sendResponse({ ok: false, error: "Chưa đăng nhập" }); return; }
      batchEnrichUIDs(msg.uids || [], token)
        .then(data => sendResponse({ ok: true, data }))
        .catch(err => sendResponse({ ok: false, error: err.message }));
    });
    return true;
  }

  // --- Target scan: mở URL trong nền (active:false → popup KHÔNG đóng) ---
  if (msg.action === "startTargetScan") {
    chrome.tabs.create({ url: msg.url, active: false }, (tab) => {
      sendResponse({ ok: true, tabId: tab.id });
    });
    return true;
  }

  // --- Live update relay (từ content → popup) ---
  if (msg.action === "liveUpdate") {
    chrome.runtime.sendMessage(msg).catch(() => {});
  }

  // --- Global UID Store ---
  if (msg.action === "saveToStore") {
    saveToGlobalStore(msg.users || [])
      .then(r => sendResponse({ ok: true, ...r }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.action === "getStore") {
    getGlobalStore()
      .then(store => sendResponse({ ok: true, data: Object.values(store) }))
      .catch(err  => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.action === "markContacted") {
    markContacted(msg.uid)
      .then(r  => sendResponse(r))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.action === "clearStore") {
    clearGlobalStore()
      .then(r  => sendResponse(r))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
