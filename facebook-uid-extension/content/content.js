/**
 * content.js — quét UID + reaction type + tự cuộn dialog/trang
 * v2: thêm lead scoring, network intercept receiver, keyword detection
 *
 * Facebook đổi DOM thường xuyên — gom selector ở một chỗ để cập nhật / tắt từng nhóm dễ hơn.
 */
const FB_SELECTORS = {
  /** Dialog reaction / modal có nhiều link profile */
  dialog: '[role="dialog"]',
  /** Tab loại reaction trong dialog */
  reactionTab: '[role="tab"], [role="option"]',
  reactionBtnFallback: "div[role='button'], button",
  /** Link profile trong trang / dialog */
  anchorHref: "a[href]",
  /**
   * Chỉ nội dung bài (post story) — không khớp text trong thread bình luận UFI.
   * Dùng với runKeywordScan(..., "posts").
   */
  postKeywordCandidates: [
    '[role="article"] div[data-ad-preview="message"] [dir="auto"]',
    '[role="article"] div[data-ad-comet-preview="message"] [dir="auto"]',
    'div[data-ad-preview="message"] [dir="auto"]',
    '[data-ad-comet-preview="message"] [dir="auto"]',
    '[role="article"] [role="presentation"] [dir="auto"]',
    '[role="article"] [role="presentation"] span[data-text="true"]',
  ],
  /**
   * Root khối nội dung bài — khớp trên toàn bộ text (tránh sót khi FB tách span).
   */
  postMessageRoot: [
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]',
  ],
  /**
   * Root khối nội dung một bình luận (FB đổi UFI / testid theo thời gian).
   */
  commentBodyRoot: [
    '[data-testid="UFI2Comment/body"]',
    '[data-testid="UFIComment/body"]',
    '[data-testid*="Comment/body"]',
  ],
  /**
   * Chỉ bình luận — runKeywordScan(..., "comments").
   */
  commentKeywordOnlyCandidates: [
    '[data-testid="UFI2Comment/body"] [dir="auto"]',
    '[data-testid="UFI2Comment/body"] span[data-text="true"]',
    '[data-testid*="Comment/body"] [dir="auto"]',
    '[data-testid*="Comment/body"] span[data-text="true"]',
  ],
  /** @deprecated Gộp cũ — giữ để tham chiếu; quét từ khóa dùng post vs comment riêng */
  commentTextCandidates: [
    '[data-testid="UFI2Comment/body"] [dir="auto"]',
    'div[data-ad-preview="message"] [dir="auto"]',
    '[data-ad-comet-preview="message"] [dir="auto"]',
    '[role="article"] div[data-ad-preview="message"] [dir="auto"]',
    '[role="article"] div[data-ad-comet-preview="message"] [dir="auto"]',
    '[role="article"] span[dir="auto"]',
    '[role="article"] div[dir="auto"]',
    '.x1lliihq span[dir="auto"]',
    '[data-visualcompletion="ignore-dynamic"] span[dir="auto"]',
  ],
  commentContainerHint: '[role="article"], li, [data-testid*="comment"], [data-testid*="ufi"]',
  /** Quét scroll trong dialog: tạm dùng * (FB không có class ổn định) — chỉnh ở đây nếu cần tối ưu */
  dialogScrollWalk: "*",
  /** Vùng nội dung chính — feed thường cuộn trong div con, không phải window */
  pageMain: '[role="main"]',
  /** Feed timeline (khi có) — ưu tiên tìm container cuộn bên trong */
  feedRoot: '[role="feed"]',
  /**
   * Root DOM ưu tiên theo PageContext — thử lần lượt; Facebook đổi pagelet → cập nhật tại đây.
   * @type {Record<string, string[]>}
   */
  contextRoots: {
    GROUP: [
      'div[data-pagelet="GroupMembersFeed"]',
      '[data-pagelet="GroupMembersFeed"]',
      '[data-pagelet*="GroupMembers"]',
      '[data-pagelet="GroupMembersSection"]',
      '[data-pagelet*="group"]',
    ],
    EVENT: [
      'div[data-pagelet="EventCollabPage"]',
      '[data-pagelet="EventCollabPage"]',
      '[data-pagelet*="EventCollab"]',
      '[data-pagelet="EventGuests"]',
      '[data-pagelet*="Event"]',
    ],
    PAGE: [
      '[data-pagelet="ProfileAppSection_0"]',
      '[data-pagelet="ProfileAppSection"]',
      '[data-pagelet="PageFollowers"]',
      '[data-pagelet="PageCommunityFeed"]',
      '[data-pagelet="ProfileTimeline"]',
      '[data-pagelet="ProfileComet"]',
      '[data-pagelet="PageProfile"]',
    ],
    PROFILE: [
      '[data-pagelet="FriendsList"]',
      '[data-pagelet="ProfileTimeline"]',
      '[data-pagelet="ProfileAppSection"]',
      '[data-pagelet="ProfileComet"]',
    ],
    FEED: [
      '[role="feed"]',
      '[data-pagelet="Feed"]',
      '[data-pagelet="HomeFeed"]',
    ],
    UNKNOWN: [],
  },
};

/** Phân loại route cao cấp — dùng chọn selector + scroll root (khác detectPageType chi tiết). */
const PageContext = Object.freeze({
  PROFILE: "PROFILE",
  GROUP: "GROUP",
  EVENT: "EVENT",
  PAGE: "PAGE",
  FEED: "FEED",
  UNKNOWN: "UNKNOWN",
});

/** Tăng khi đổi logic quét để file JSON export biết phiên bản schema */
const SCANNER_LOGIC_VERSION = "23";

const db = new Map(); // key → { id, name, verified, url, avatar, source, reaction, score, leadStatus }

/** Index tên (normalized) → key @slug (chỉ cho unverified entries) — dùng cross-key dedup. */
const nameToSlugKey = new Map();

let lastScanMeta = {
  fullScanAt: null,
  lastPass: null,
  anchorCount: 0,
  keywordMatchesLast: 0,
};

/** Ưu tiên nguồn khi gộp cùng UID (reaction &gt; BL &gt; page &gt; import). */
const SOURCE_PRIORITY = {
  reaction: 50,
  keyword_comment: 40,
  fetch: 38,
  xhr: 38,
  page: 20,
  import_json: 10,
};
function pickHigherSource(a, b) {
  const pa = SOURCE_PRIORITY[a] ?? 0;
  const pb = SOURCE_PRIORITY[b] ?? 0;
  return pb > pa ? b : a;
}
function mergeSourcesSeen(ex, incomingSource) {
  if (!incomingSource) return;
  if (!Array.isArray(ex.sourcesSeen)) ex.sourcesSeen = ex.source ? [ex.source] : [];
  if (!ex.sourcesSeen.includes(incomingSource)) ex.sourcesSeen.push(incomingSource);
  ex.source = pickHigherSource(ex.source || "page", incomingSource);
}

// Skip re-processing the same <a>+href after a scan (major perf win on Facebook).
let scanGen = 0;
const anchorScanState = new WeakMap(); // HTMLAnchorElement → { gen, href }

function anchorAlreadyScanned(a, hrefAttr) {
  const s = anchorScanState.get(a);
  return s && s.gen === scanGen && s.href === hrefAttr;
}
function markAnchorScanned(a, hrefAttr) {
  anchorScanState.set(a, { gen: scanGen, href: hrefAttr });
}

/** NFC + lowercase + gộp khoảng trắng — khớp từ khóa tiếng Việt ổn định hơn. */
function normalizeSearchText(s) {
  try {
    return String(s)
      .normalize("NFC")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  } catch {
    return String(s)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }
}

/**
 * Khối body bình luận (FB đổi data-testid).
 * @param {Element | null} el
 * @returns {Element | null}
 */
function closestCommentBody(el) {
  if (!el || el.nodeType !== 1) return null;
  const sels = [
    '[data-testid="UFI2Comment/body"]',
    '[data-testid="UFIComment/body"]',
    '[data-testid*="Comment/body"]',
  ];
  for (const s of sels) {
    try {
      const c = el.closest(s);
      if (c) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/**
 * Vùng thread bình luận UFI (ô viết BL, danh sách BL) — không tính là nội dung bài.
 * Bài trạng thái nền màu / text lớn thường nằm NGOÀI data-ad-preview và ngoài UFI.
 */
function isInsideCommentUfi(el) {
  if (!el || el.nodeType !== 1) return false;
  if (closestCommentBody(el)) return true;
  try {
    return !!el.closest('[data-testid*="UFI2Comment"], [data-testid*="UFI2Comment/root"]');
  } catch {
    return false;
  }
}

// ── Lead Scoring ──────────────────────────────────────────────────────────────
const HOT_KEYWORDS = [
  'học phí','visa','đăng ký','tư vấn','bao nhiêu','chi phí','điều kiện',
  'ausbildung','tiếng đức','học nghề','muốn đi','xin học','apply',
  'euro','eur','định cư','b1','b2','lương','germany','đức','học bổng',
  'daad','apprenticeship','berufsschule','zulassung',
];

const REACTION_SCORE = { LOVE:4, WOW:4, CARE:3, HAHA:2, LIKE:1, SAD:1, ANGRY:0, ALL:1 };

function calcScore(reaction, commentText, source) {
  let score = REACTION_SCORE[reaction] ?? 1;

  // Keyword trong comment → cộng điểm lớn
  if (commentText) {
    const lower = commentText.toLowerCase();
    const hits  = HOT_KEYWORDS.filter(kw => lower.includes(kw)).length;
    score += hits * 5;
  }

  // Network intercept = dữ liệu chắc chắn hơn DOM
  if (source === 'fetch' || source === 'xhr') score += 1;

  return score;
}

function leadStatus(score) {
  if (score >= 9)  return 'HOT';
  if (score >= 4)  return 'WARM';
  return 'COLD';
}

// ── Loại reaction ─────────────────────────────────────────────────────────────
const REACTION_MAP = {
  "like": "LIKE", "thích": "LIKE", "👍": "LIKE",
  "love": "LOVE", "yêu": "LOVE", "❤": "LOVE", "😍": "LOVE",
  "haha": "HAHA", "😆": "HAHA", "😂": "HAHA",
  "wow":  "WOW",  "😮": "WOW",  "😯": "WOW",
  "sad":  "SAD",  "buồn": "SAD","😢": "SAD",  "😥": "SAD",
  "angry":"ANGRY","tức": "ANGRY","😡": "ANGRY","😠": "ANGRY",
  "care": "CARE", "🤗": "CARE",
};
const REACTION_EMOJI = {
  LIKE: "👍", LOVE: "❤️", HAHA: "😆", WOW: "😮",
  SAD: "😢", ANGRY: "😡", CARE: "🤗", ALL: "😍",
};

function getActiveReactionType(dialog) {
  if (!dialog) return "ALL";
  // Facebook dùng role="tab" cho các tab reaction
  const tabs = dialog.querySelectorAll(FB_SELECTORS.reactionTab);
  for (const tab of tabs) {
    const selected = tab.getAttribute("aria-selected") ||
                     tab.getAttribute("aria-checked");
    if (selected !== "true") continue;
    const text = tab.textContent.toLowerCase();
    for (const [key, val] of Object.entries(REACTION_MAP)) {
      if (text.includes(key)) return val;
    }
    return "ALL";
  }
  // Fallback: tìm nút active bằng style
  const allBtns = dialog.querySelectorAll(FB_SELECTORS.reactionBtnFallback);
  for (const btn of allBtns) {
    const text = btn.textContent.toLowerCase();
    const style = window.getComputedStyle(btn);
    if (style.fontWeight === "700" || style.fontWeight === "bold") {
      for (const [key, val] of Object.entries(REACTION_MAP)) {
        if (text.includes(key)) return val;
      }
    }
  }
  return "ALL";
}

// ── Phát hiện loại trang ──────────────────────────────────────────────────────
function detectPageType() {
  const p = location.pathname;
  if (/\/friends\/requests/.test(p))                 return "friend_requests";
  if (/\/friends\/suggestions/.test(p))               return "friend_suggestions";
  if (/\/friends\/labels\//.test(p))                return "friends_labels";
  if (/\/friends/.test(p))                           return "friends";
  if (/\/groups\/[^/]+\/members/.test(p))            return "group_members";
  if (/\/groups\//.test(p))                          return "group";
  if (/\/events\/[^/]+\/(going|interested)/.test(p)) return "event_attendees";
  if (/\/events\//.test(p))                          return "event";
  if (/\/followers/.test(p))                         return "followers";
  if (/\/following/.test(p))                         return "following";
  if (/\/people\//.test(p))                          return "people";
  if (/\/watch(\/|$)/.test(p))                       return "watch";
  if (/\/reel(\/|s\/)/i.test(p))                     return "reels";
  if (/\/marketplace(\/|$)/.test(p))                return "marketplace";
  if (/\/search(\/|$)/.test(p))                      return "search";
  if (/\/photos\//.test(p))                          return "photo";
  if (/\/posts\//.test(p))                           return "post";
  return "other";
}

/**
 * Route-aware context cho chọn selector / vùng quét (pathname + query sk).
 * Khác detectPageType(): enum gọn cho FB_SELECTORS.contextRoots.
 */
function detectPageContext() {
  const path = location.pathname || "";
  const p = path.replace(/\/+$/, "") || "/";
  const sk = (() => {
    try {
      return (new URLSearchParams(location.search).get("sk") || "").toLowerCase();
    } catch {
      return "";
    }
  })();

  if (p === "/" || p === "/home") return PageContext.FEED;
  if (/\/groups\//i.test(path)) return PageContext.GROUP;
  if (/\/events\//i.test(path)) return PageContext.EVENT;
  if (/\/(pages\/|pg\/)/i.test(path)) return PageContext.PAGE;
  if (/^\/profile\.php/i.test(path)) return PageContext.PROFILE;
  if (/^\/friends(\/|$)/i.test(p) || /^\/people\//i.test(path)) return PageContext.PROFILE;
  if (/^\/[^/]+\/friends\b/i.test(path)) return PageContext.PROFILE;
  if (/^\/[^/]+\/(followers|following)\b/i.test(path)) return PageContext.PAGE;
  if (/^\/[^/]+\/(community|reviews|shop|videos|live|events)\b/i.test(path)) return PageContext.PAGE;
  if (/^\/[^/]+\/(about|mentions|posts|photos)\b/i.test(path)) return PageContext.PROFILE;
  if (sk === "followers" || sk === "following" || sk === "community") return PageContext.PAGE;

  if (p !== "/" && /^\/[^/]+$/.test(p)) return PageContext.PROFILE;

  return PageContext.UNKNOWN;
}

/**
 * Chọn element gốc để querySelector anchor — thử từng selector theo context.
 * Trả về null nếu không khớp (caller dùng pageMain / body).
 */
function resolveScanRoot(pageContext) {
  const keys = FB_SELECTORS.contextRoots[pageContext];
  const list = Array.isArray(keys) && keys.length ? keys : FB_SELECTORS.contextRoots.UNKNOWN;
  const linkHint =
    'a[href*="facebook.com"], a[href^="/"], a[href*="profile.php"], a[href*="/user/"]';

  for (const sel of list) {
    try {
      const el = document.querySelector(sel);
      if (!el || el.nodeType !== 1) continue;
      if (el.querySelector(linkHint)) return el;
      if (el.scrollHeight > 280 || el.querySelector("a[href]")) return el;
    } catch {
      /* selector không hợp lệ */
    }
  }
  return null;
}

/** Root cho quét full-page link + đếm anchor (sau reaction dialog). */
function getPageScanScope() {
  const ctx = detectPageContext();
  return (
    resolveScanRoot(ctx) ||
    document.querySelector(FB_SELECTORS.feedRoot) ||
    document.querySelector(FB_SELECTORS.pageMain) ||
    document.body ||
    document.documentElement
  );
}

// ── Tìm reaction dialog (CHỈ theo nhãn — heuristic “nhiều link” hay nhận nhầm modal khác → không cuộn feed)
function findReactionDialog() {
  const dialogs = document.querySelectorAll(FB_SELECTORS.dialog);
  for (const d of dialogs) {
    const label = (d.getAttribute("aria-label") || "").toLowerCase();
    const labelled = (() => {
      const id = d.getAttribute("aria-labelledby");
      if (!id) return "";
      return id
        .split(/\s+/)
        .map((sid) => document.getElementById(sid)?.textContent || "")
        .join(" ")
        .toLowerCase();
    })();
    const hay = `${label} ${labelled}`;
    if (
      hay.includes("react") ||
      hay.includes("thích") ||
      hay.includes("cảm xúc") ||
      hay.includes("reaction") ||
      hay.includes("people who reacted") ||
      hay.includes("people who liked") ||
      hay.includes("people who shared") ||
      hay.includes("people who commented") ||
      hay.includes("all reactions") ||
      hay.includes("love") ||
      hay.includes("gostou") ||
      hay.includes("reacciones") ||
      hay.includes("shared this") ||
      hay.includes("đã chia sẻ") ||
      hay.includes("đã bình luận")
    ) {
      return d;
    }
  }
  return null;
}

/** Comet hay dùng overflow-y: hidden trên cột cuộn — vẫn đặt scrollTop được. */
function isElementVerticallyScrollable(el) {
  if (!el || el.nodeType !== 1) return false;
  const delta = el.scrollHeight - el.clientHeight;
  if (delta < 40) return false;
  const st = window.getComputedStyle(el);
  const oy = st.overflowY;
  const ox = st.overflow;
  if (oy === "auto" || oy === "scroll" || oy === "overlay") return true;
  if (oy === "hidden" && delta > 45) return true;
  if ((ox === "auto" || ox === "scroll") && delta > 45) return true;
  return false;
}

function findScrollableInDialog(dialog) {
  if (!dialog) return null;
  let best = null, bestH = 0;
  for (const el of dialog.querySelectorAll(FB_SELECTORS.dialogScrollWalk)) {
    if (el.scrollHeight > el.clientHeight + 40 && isElementVerticallyScrollable(el)) {
      if (el.scrollHeight > bestH) {
        bestH = el.scrollHeight;
        best = el;
      }
    }
  }
  return best || dialog;
}

/**
 * Modal xem bài (lightbox) — nền feed bị khóa; chỉ cuộn được trong dialog.
 * Ưu tiên dialog thêm sau (thường là layer trên cùng), bỏ qua modal reaction.
 */
function findPostLightboxDialog() {
  const dialogs = [...document.querySelectorAll(FB_SELECTORS.dialog)].reverse();
  for (const d of dialogs) {
    if (isCssHidden(d)) continue;
    const rect = d.getBoundingClientRect();
    if (rect.width < 260 || rect.height < 180) continue;
    /** Modal reaction thường không có [role=article] bài đăng — tránh nhầm bằng điều kiện này. */
    if (!d.querySelector('[role="article"]')) continue;
    return d;
  }
  return null;
}

/** Nhiều khối overflow trong dialog (Comet hay lồng div) — lấy top theo delta scroll. */
function findScrollableDivsInDialog(dialog, maxPick = 10) {
  if (!dialog) return [];
  const scored = [];
  let cnt = 0;
  for (const el of dialog.querySelectorAll("div")) {
    if (++cnt > 8000) break;
    const delta = el.scrollHeight - el.clientHeight;
    if (delta < 50) continue;
    if (!isElementVerticallyScrollable(el)) continue;
    if (el.clientWidth < 100) continue;
    scored.push({ el, delta });
  }
  scored.sort((a, b) => b.delta - a.delta);
  return scored.slice(0, maxPick).map((x) => x.el);
}

/**
 * Facebook feed / danh sách: scroll thật nằm trong div overflow bên trong [role="main"],
 * window.scrollBy thường không tác dụng → phải tìm phần tử có scrollHeight lớn nhất.
 */
function findPageScrollRoot() {
  const ctx = detectPageContext();
  const contextRoot = resolveScanRoot(ctx);

  const scanRoots = [
    contextRoot,
    document.querySelector(FB_SELECTORS.feedRoot),
    document.querySelector(FB_SELECTORS.pageMain),
  ].filter(Boolean);

  let best = null;
  let bestDelta = 0;

  for (const container of scanRoots) {
    if (!container || container.nodeType !== 1) continue;
    let n = 0;
    const pool = container.querySelectorAll(":scope div");
    for (const el of pool) {
      if (++n > 12000) break;
      if (!isElementVerticallyScrollable(el)) continue;
      const delta = el.scrollHeight - el.clientHeight;
      if (delta < 80) continue;
      if (el.clientWidth < 150) continue;
      if (delta > bestDelta) {
        bestDelta = delta;
        best = el;
      }
    }
  }

  if (best) return best;

  const mainOnly = document.querySelector(FB_SELECTORS.pageMain);
  if (mainOnly && isElementVerticallyScrollable(mainOnly)) return mainOnly;

  const se = document.scrollingElement;
  if (se && se.scrollHeight > se.clientHeight + 40) return se;
  return document.documentElement;
}

function getScrollMetrics(el) {
  if (!el) return { scrollTop: 0, scrollHeight: 0, clientHeight: 0 };
  if (el === window) {
    const doc = document.documentElement;
    const st = window.scrollY ?? doc.scrollTop ?? 0;
    const sh = Math.max(document.body?.scrollHeight || 0, doc.scrollHeight || 0);
    return { scrollTop: st, scrollHeight: sh, clientHeight: window.innerHeight };
  }
  return {
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  };
}

/**
 * Cuộn: scrollBy → scrollTop → wheel (Comet đôi khi chỉ phản ứng một trong ba).
 * Trả về độ dịch chuyển thực tế.
 */
function applyScrollTopDelta(el, delta) {
  if (!el || el === window) {
    const before = window.scrollY || document.documentElement.scrollTop || 0;
    window.scrollBy({ top: delta, left: 0, behavior: "auto" });
    let after = window.scrollY || document.documentElement.scrollTop || 0;
    if (after - before < 2) {
      document.documentElement.scrollTop = before + delta;
      document.body.scrollTop = before + delta;
      after = window.scrollY || document.documentElement.scrollTop || 0;
    }
    return after - before;
  }
  if (typeof el.scrollTop !== "number") return 0;
  if (el.scrollHeight <= el.clientHeight + 5) return 0;
  const before = el.scrollTop;
  const max = el.scrollHeight - el.clientHeight;
  const target = Math.min(before + delta, max);
  try {
    el.scrollBy({ top: delta, left: 0, behavior: "auto" });
  } catch {
    el.scrollTop = target;
  }
  let moved = el.scrollTop - before;
  if (moved < 2) {
    el.scrollTop = target;
    moved = el.scrollTop - before;
  }
  if (moved < 2) {
    try {
      el.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaY: delta,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        })
      );
    } catch {
      /* ignore */
    }
    moved = el.scrollTop - before;
  }
  return moved;
}

/**
 * Thử lần lượt các root phổ biến cho đến khi scrollTop / window thay đổi.
 * Trả về phần tử nên dùng cho các tick tiếp theo.
 */
function scrollPageDownFirstWorking(stepPx) {
  const tried = new Set();
  const list = [];

  const push = (x) => {
    if (x && x.nodeType === 1 && !tried.has(x)) {
      tried.add(x);
      list.push(x);
    }
  };

  const lb = findPostLightboxDialog();
  if (lb) {
    const inner = findScrollableInDialog(lb);
    if (inner) push(inner);
    for (const el of findScrollableDivsInDialog(lb, 8)) push(el);
    push(lb);
  }

  push(resolveScanRoot(detectPageContext()));
  push(document.querySelector(FB_SELECTORS.feedRoot));
  const main = document.querySelector(FB_SELECTORS.pageMain);
  if (main) {
    for (const el of main.querySelectorAll(":scope > div")) push(el);
  }
  push(findPageScrollRoot());
  push(document.scrollingElement);
  push(document.documentElement);
  push(document.body);

  for (const el of list) {
    const moved = applyScrollTopDelta(el, stepPx);
    if (moved > 2) return el;
  }
  applyScrollTopDelta(null, stepPx);
  const se = document.scrollingElement;
  if (se && (window.scrollY > 2 || se.scrollTop > 2)) return se;
  return document.documentElement;
}

/** Cache ngắn: mỗi burst gọi scrollPostCommentsPane nhiều lần — tránh query 10k div lặp lại. */
let mainScrollableDivCache = { at: 0, list: /** @type {Element[]} */ ([]) };

/**
 * Các div overflow cao nhất trong [role="main"] — permalink nhóm thường cuộn ở đây, không phải window.
 */
function getTopScrollableDivsInMain(maxPick = 10) {
  const now = Date.now();
  if (mainScrollableDivCache.list.length && now - mainScrollableDivCache.at < 450) {
    return mainScrollableDivCache.list;
  }
  const main = document.querySelector('[role="main"]');
  if (!main) {
    mainScrollableDivCache = { at: now, list: [] };
    return [];
  }
  const scored = [];
  let cnt = 0;
  for (const el of main.querySelectorAll("div")) {
    if (++cnt > 12000) break;
    if (!isElementVerticallyScrollable(el)) continue;
    const delta = el.scrollHeight - el.clientHeight;
    if (delta < 50) continue;
    if (el.clientWidth < 120) continue;
    scored.push({ el, delta });
  }
  scored.sort((a, b) => b.delta - a.delta);
  const list = scored.slice(0, maxPick).map((x) => x.el);
  mainScrollableDivCache = { at: now, list };
  return list;
}

/** Một số layout Comet chỉ phản ứng wheel, không đổi scrollTop trực tiếp. */
function dispatchWheelOnScrollTargets(deltaY) {
  const base = {
    bubbles: true,
    cancelable: true,
    deltaY,
    deltaMode: WheelEvent.DOM_DELTA_PIXEL,
  };
  const lbDlg = findPostLightboxDialog();
  if (lbDlg) {
    try {
      lbDlg.dispatchEvent(new WheelEvent("wheel", base));
    } catch {
      /* ignore */
    }
    const innerLb = findScrollableInDialog(lbDlg);
    if (innerLb) {
      try {
        innerLb.dispatchEvent(
          new WheelEvent("wheel", { ...base, deltaY: deltaY * 1.12 })
        );
      } catch {
        /* ignore */
      }
    }
    for (const el of findScrollableDivsInDialog(lbDlg, 5)) {
      try {
        el.dispatchEvent(
          new WheelEvent("wheel", { ...base, deltaY: deltaY * 1.08 })
        );
      } catch {
        /* ignore */
      }
    }
  }
  try {
    window.dispatchEvent(new WheelEvent("wheel", base));
  } catch {
    /* ignore */
  }
  const main = document.querySelector('[role="main"]');
  if (main) {
    try {
      main.dispatchEvent(new WheelEvent("wheel", base));
    } catch {
      /* ignore */
    }
    for (const el of getTopScrollableDivsInMain(6)) {
      try {
        el.dispatchEvent(
          new WheelEvent("wheel", { ...base, deltaY: deltaY * 1.06 })
        );
      } catch {
        /* ignore */
      }
    }
    const arts = main.querySelectorAll('[role="article"]');
    const last = arts.length ? arts[arts.length - 1] : null;
    if (last) {
      try {
        last.dispatchEvent(
          new WheelEvent("wheel", { ...base, deltaY: deltaY * 1.15 })
        );
      } catch {
        /* ignore */
      }
    }
  }
}

// ── Skip nav/sidebar ──────────────────────────────────────────────────────────
/** Bỏ complementary để quét thêm link trong cột phải (Gợi ý kết bạn, nhóm gợi ý…). */
const SKIP_ROLES = new Set(["navigation", "banner", "search"]);
const SKIP_TAGS  = new Set(["NAV","HEADER","FOOTER","ASIDE"]);
function isInSkippedArea(el) {
  let n = el.parentElement;
  while (n && n !== document.body) {
    if (SKIP_TAGS.has(n.tagName)) return true;
    const r = n.getAttribute("role");
    if (r && SKIP_ROLES.has(r)) return true;
    if (n.getAttribute("aria-label") === "Facebook") return true;
    n = n.parentElement;
  }
  return false;
}
function isCssHidden(el) {
  const s = window.getComputedStyle(el);
  return s.display === "none" || s.visibility === "hidden";
}

// ── Trích tên & avatar ────────────────────────────────────────────────────────
function extractName(a) {
  const fns = [
    () => a.getAttribute("aria-label"),
    () => a.querySelector("img[alt]")?.getAttribute("alt"),
    () => [...a.querySelectorAll("span")].map(s=>s.textContent.trim()).find(validName),
    () => a.textContent.trim(),
    () => {
      const card = a.closest("li,[data-visualcompletion],[role='listitem']");
      return card ? [...card.querySelectorAll("span")].map(s=>s.textContent.trim()).find(validName) : "";
    },
  ];
  for (const fn of fns) { try { const t=fn(); if(validName(t)) return t.trim(); } catch{} }
  return "";
}
function extractAvatar(a) {
  const img = a.querySelector("img[src]") ||
    a.closest("li,[data-visualcompletion],[role='listitem']")?.querySelector("img[src]");
  return img?.src || "";
}
function validName(t) {
  return t && t.length > 1 && t.length < 80 && !/^\d+$/.test(t);
}

// ── Path hệ thống ─────────────────────────────────────────────────────────────
const SYSTEM = /^\/(groups|pages|events|marketplace|gaming|watch|login|help|settings|notifications|messages|stories|reels|video|photos|ads|business|privacy|terms|policies|hashtag|search|explore|saved|friends\/(?:requests|suggestions|birthdays))\b/i;

/**
 * Link profile đầu tiên trong comment (thường là tác giả BL).
 * @returns {{ id: string, verified: boolean, name: string } | null}
 */
function parseProfileFromAnchor(a) {
  if (!a || typeof a.getAttribute !== "function") return null;
  if (isCssHidden(a)) return null;
  let href = a.getAttribute("href") || "";
  if (href.startsWith("/")) href = location.origin + href;
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!url.hostname.includes("facebook.com")) return null;
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const name = extractName(a);

  if (pathname === "/profile.php") {
    const uid = url.searchParams.get("id");
    if (uid && /^\d{6,}$/.test(uid)) return { id: uid, verified: true, name };
    return null;
  }
  const guM = pathname.match(/^\/groups\/[^/]+\/user\/(\d+)/i);
  if (guM) return { id: guM[1], verified: true, name };
  const peopleM = pathname.match(/^\/people\/[^/]+\/(\d{8,})\/?$/i);
  if (peopleM) return { id: peopleM[1], verified: true, name };
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length !== 1 || SYSTEM.test(pathname)) return null;
  const slug = parts[0];
  if (/^\d{10,}$/.test(slug)) return { id: slug, verified: true, name };
  if (slug.length < 3) return null;
  if (!name) return null;
  return { id: slug, verified: false, name };
}

/**
 * Thu toàn bộ BL đang hiển thị: mỗi dòng = UID + nội dung comment (theo link bài).
 * @returns {Array<{ uid: string, name: string, commentText: string }>}
 */
/** Cuộn tới khối BL để FB render node (permalink / nhóm). */
function scrollCommentsIntoView() {
  try {
    const lb = findPostLightboxDialog();
    const scope = lb || document;
    const ufi =
      (lb &&
        (lb.querySelector('[data-testid*="UFI2Comment"]') ||
          lb.querySelector('[data-testid*="UFIComment"]'))) ||
      scope.querySelector('[data-testid*="UFI2Comment"]') ||
      scope.querySelector('[data-testid*="UFIComment"]') ||
      scope.querySelector('[data-testid*="Comment"]') ||
      scope.querySelector('[aria-label*="Comment" i]');
    if (ufi) {
      ufi.scrollIntoView({ block: "center", behavior: "auto" });
      return;
    }
    const main = lb || document.querySelector('[role="main"]');
    const arts = main?.querySelectorAll('[role="article"]');
    if (arts && arts.length) {
      arts[arts.length - 1].scrollIntoView({ block: "end", behavior: "auto" });
    }
  } catch {
    /* ignore */
  }
}

/** Các ô scroll quanh thread BL (FB thường đặt overflow trên div cha). */
function findScrollableParentsNearComments() {
  const seeds = new Set();
  document
    .querySelectorAll(
      '[data-testid*="UFI2Comment"], [data-testid*="UFIComment"], [data-testid*="comment"]'
    )
    .forEach((n) => seeds.add(n));
  const main = document.querySelector('[role="main"]');
  if (main) {
    let n = 0;
    for (const art of main.querySelectorAll('[role="article"]')) {
      if (++n > 120) break;
      seeds.add(art);
    }
  }
  const lb = findPostLightboxDialog();
  if (lb) {
    lb
      .querySelectorAll(
        '[data-testid*="UFI2Comment"], [data-testid*="UFIComment"], [data-testid*="comment"]'
      )
      .forEach((n) => seeds.add(n));
    let na = 0;
    for (const art of lb.querySelectorAll('[role="article"]')) {
      if (++na > 40) break;
      seeds.add(art);
    }
  }
  const seen = new Set();
  const out = [];
  for (const seed of seeds) {
    let el = seed;
    for (let d = 0; d < 14 && el; d++) {
      const sh = el.scrollHeight;
      const ch = el.clientHeight;
      if (sh <= ch + 24) {
        el = el.parentElement;
        continue;
      }
      if (isElementVerticallyScrollable(el)) {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      }
      el = el.parentElement;
    }
  }
  return out;
}

/** Bấm “Xem thêm / View more comments” nếu có — FB lazy-load thêm BL. */
function clickExpandCommentsIfPresent() {
  try {
    const main =
      findPostLightboxDialog() ||
      document.querySelector('[role="main"]') ||
      document.body;
    const clickable = document.querySelectorAll(
      '[role="button"], [role="presentation"], span, div, a'
    );
    for (const el of clickable) {
      if (!main.contains(el)) continue;
      const t = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 100) continue;
      if (
        /^view more comments/i.test(t) ||
        /^view all comments/i.test(t) ||
        /^see more comments/i.test(t) ||
        /^see all comments/i.test(t) ||
        /^view previous comments/i.test(t) ||
        /^view\s+\d+\s+comments?$/i.test(t) ||
        /^hiện thêm bình luận/i.test(t) ||
        /^xem thêm bình luận/i.test(t) ||
        /^xem tất cả bình luận/i.test(t) ||
        /^xem các bình luận/i.test(t) ||
        /^xem\s+\d+\s+bình luận/i.test(t) ||
        /^more comments$/i.test(t) ||
        /^\d+\s+bình luận$/i.test(t) ||
        /^\d+\s+comments?$/i.test(t)
      ) {
        const btn = el.closest('[role="button"]') || el.closest("a") || el;
        btn.click();
        return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

/** Một nhịp cuộn mạnh: giống feed (scrollPageDownFirstWorking) + div overflow trong main + wheel. */
function scrollPostCommentsPane() {
  try {
    const step = 920;
    /** Bước 0: bài trong modal/lightbox — cuộn trong dialog, không phải window. */
    const lbPane = findPostLightboxDialog();
    if (lbPane) {
      const innerPane = findScrollableInDialog(lbPane) || lbPane;
      applyScrollTopDelta(innerPane, step + 100);
      for (const el of findScrollableDivsInDialog(lbPane, 12)) {
        applyScrollTopDelta(el, step);
      }
    }
    /** Bước 1: tìm đúng phần tử đang cuộn được (feed đã dùng cơ chế này). */
    scrollPageDownFirstWorking(step + 140);
    scrollPageDownFirstWorking(step);

    /** Bước 2: permalink / nhóm — cột chính thường là div overflow sâu trong [role="main"]. */
    for (const el of getTopScrollableDivsInMain(10)) {
      applyScrollTopDelta(el, step);
    }

    const pageRoot = findPageScrollRoot();
    applyScrollTopDelta(pageRoot, step);
    applyScrollTopDelta(document.scrollingElement, step + 40);

    for (const el of findScrollableParentsNearComments()) {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.min(el.scrollTop + Math.min(step + 40, 900), max);
    }

    scrollCommentsIntoView();

    const anchor =
      document.querySelector('[data-testid*="UFI2Comment/root"]') ||
      document.querySelector('[data-testid*="UFI2Comment"]') ||
      document.querySelector('[data-testid*="UFIComment"]');
    if (anchor) {
      let el = anchor;
      for (let i = 0; i < 18 && el; i++) {
        if (isElementVerticallyScrollable(el)) {
          applyScrollTopDelta(el, step);
          break;
        }
        el = el.parentElement;
      }
      anchor.scrollIntoView({ block: "end", behavior: "auto" });
    } else {
      const main = document.querySelector('[role="main"]');
      main?.scrollIntoView({ block: "end", behavior: "auto" });
      applyScrollTopDelta(document.scrollingElement, 720);
      applyScrollTopDelta(findPageScrollRoot(), 640);
    }

    dispatchWheelOnScrollTargets(step);

    clickExpandCommentsIfPresent();
  } catch {
    /* ignore */
  }
}

/**
 * Nhiều nhịp cuộn trong một lần gọi, có yield giữa mỗi nhịp để browser kịp render BL mới.
 * Đồng bộ 18 lần liên tiếp không yield → Facebook không render node mới → miss BL.
 */
async function scrollPostCommentsBurst() {
  mainScrollableDivCache = { at: 0, list: [] };
  for (let i = 0; i < 20; i++) {
    scrollPostCommentsPane();
    if (i % 2 === 0) clickExpandCommentsIfPresent();
    // Yield cho browser render content mới giữa các nhịp scroll
    await new Promise((r) => setTimeout(r, 72));
  }
}

/**
 * Phương pháp 0 (CHÍNH): Không phụ thuộc data-testid — hoạt động với Facebook Comet 2024-2025.
 *
 * Nguyên tắc:
 * - Facebook luôn đặt text người dùng trong element có dir="auto"
 * - Comment containers là: <li>, [role="article"] lồng, hoặc div có link profile + text
 * - Tránh lấy nội dung bài viết (data-ad-preview) và navigation
 */
function extractPostCommentRowsGeneric() {
  const root = document.querySelector('[role="main"]') || document.body;
  const rows = [];
  const seen = new Set();
  const seenContainers = new WeakSet();
  const POST_BODY = '[data-ad-preview="message"],[data-ad-comet-preview="message"]';

  function tryContainer(el) {
    if (!el || el.nodeType !== 1) return;
    if (seenContainers.has(el)) return;
    seenContainers.add(el);
    if (isCssHidden(el) || isInSkippedArea(el)) return;
    if (el.querySelector(POST_BODY)) return; // bỏ container chứa bài viết

    // Lấy text dài nhất từ [dir="auto"] không nằm trong comment lồng bên trong
    let commentText = "";
    for (const textEl of el.querySelectorAll('[dir="auto"]')) {
      // Bỏ qua nếu textEl nằm trong li/article con (comment reply)
      let p = textEl.parentElement;
      let depth = 0;
      let inNested = false;
      while (p && p !== el && depth < 12) {
        const tag = p.tagName;
        const role = p.getAttribute?.("role") || "";
        if (tag === "LI" || role === "article" || role === "listitem") {
          inNested = true;
          break;
        }
        p = p.parentElement;
        depth++;
      }
      if (inNested) continue;
      const t = (textEl.innerText || textEl.textContent || "").trim();
      if (t.length > 1 && t.length <= 4000 && t.length > commentText.length) commentText = t;
    }
    if (commentText.length < 2) return;

    // Tìm link profile tác giả (anchor đầu tiên khớp parseProfileFromAnchor)
    let uid = null, name = "";
    for (const a of el.querySelectorAll("a[href]")) {
      const prof = parseProfileFromAnchor(a);
      if (prof) {
        uid = prof.verified ? prof.id : `@${prof.id}`;
        name = String(prof.name || "").slice(0, 200);
        break;
      }
    }
    if (!uid) return;

    const normText = commentText.replace(/\s+/g, " ");
    const key = `${uid}|${normText.slice(0, 120)}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ uid, name, commentText: normText.slice(0, 2000) });
  }

  let count = 0;

  // Pass A: Nested [role="article"] — Comet (bài có comments = article lồng article)
  for (const art of root.querySelectorAll('[role="article"]')) {
    if (rows.length >= 3000) break;
    if (!art.parentElement?.closest('[role="article"]')) continue; // bỏ bài viết top-level
    if (++count > 10000) break;
    tryContainer(art);
  }

  // Pass B: <li> và [role="listitem"] — Feed + Group comment list
  if (rows.length < 30) {
    count = 0;
    for (const li of root.querySelectorAll('li,[role="listitem"]')) {
      if (rows.length >= 3000) break;
      if (++count > 10000) break;
      if (li.querySelector(POST_BODY)) continue;
      tryContainer(li);
    }
  }

  // Pass C: div có aria-label chứa "comment" (ít phổ biến nhưng xuất hiện trong một số layout)
  if (rows.length < 30) {
    for (const el of root.querySelectorAll(
      '[aria-label*="comment" i],[aria-label*="bình luận" i],[data-testid*="comment"],[data-testid*="Comment"]'
    )) {
      if (rows.length >= 3000) break;
      tryContainer(el);
    }
  }

  return rows;
}

/** Cách 1: data-testid UFI / Comment/body (bản cũ). */
function extractPostCommentRowsFromDomFromSelectors() {
  const rows = [];
  const seenContainers = new WeakSet(); // track comment-level containers, không phải text spans

  // Chỉ selector container BL (không lấy span/dir=auto nội tuyến — gây miss UID và duplicate text)
  const containerSels = [
    '[data-testid="UFI2Comment/body"]',
    '[data-testid="UFIComment/body"]',
    '[data-testid*="Comment/body"]',
    '[data-testid*="comment_body"]',
    '[data-testid*="CommentBody"]',
  ];
  // Selector fallback cho Comet mới (không có UFI2Comment/body): lấy text element bên trong wrapper
  // Tách riêng để xác định scope anchor chính xác hơn
  const cometWrapperSels = [
    '[data-testid*="CometUFIComment"]',
  ];

  function processCommentNode(body, anchorScope) {
    if (seenContainers.has(body)) return;
    seenContainers.add(body);
    if (isCssHidden(body) || isInSkippedArea(body)) return;
    // Dùng innerText (giống phương thức 2+3) để whitespace nhất quán với dedup key
    const rawText = (body.innerText || body.textContent || "").trim().replace(/\s+/g, " ");
    if (rawText.length < 2) return;
    const scope = anchorScope || body.closest("li") ||
      body.closest("[data-testid*='comment']") ||
      body.closest('[role="article"]') ||
      body.parentElement || body;
    let anchorList = [...scope.querySelectorAll(FB_SELECTORS.anchorHref)];
    if (!anchorList.length) anchorList = [...scope.querySelectorAll('a[href*="facebook.com"]')];
    const art = body.closest('[role="article"]');
    if (!anchorList.length && art) anchorList = [...art.querySelectorAll('a[href*="facebook.com"]')];
    let uid = null;
    let name = "";
    for (const a of anchorList) {
      const prof = parseProfileFromAnchor(a);
      if (prof) {
        uid = prof.verified ? prof.id : `@${prof.id}`;
        name = String(prof.name || "").slice(0, 200);
        break;
      }
    }
    if (!uid) return;
    rows.push({ uid, name, commentText: rawText.slice(0, 2000) });
  }

  // Pass 1: container UFI2 (legacy + current)
  for (const sel of containerSels) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (el && el.nodeType === 1) processCommentNode(el, null);
      });
    } catch { /* ignore */ }
    if (rows.length >= 2000) break;
  }

  // Pass 2: Comet wrapper — lấy text node bên trong, scope anchor = toàn wrapper
  if (rows.length < 2000) {
    for (const wsel of cometWrapperSels) {
      try {
        document.querySelectorAll(wsel).forEach((wrapper) => {
          if (!wrapper || wrapper.nodeType !== 1) return;
          if (seenContainers.has(wrapper)) return;
          // Tìm text element đầu tiên trong wrapper làm body text
          const textEl = wrapper.querySelector('[dir="auto"]') ||
                         wrapper.querySelector('span[data-text="true"]') ||
                         wrapper;
          processCommentNode(textEl, wrapper);
        });
      } catch { /* ignore */ }
      if (rows.length >= 2000) break;
    }
  }

  return rows;
}

/**
 * Cách 2: Comet / nhóm — BL thường là [role="article"] lồng trong article bài viết,
 * không có data-testid UFI2Comment.
 */
function extractPostCommentRowsFromDomNestedArticles() {
  const rows = [];
  const main = document.querySelector('[role="main"]');
  if (!main) return rows;

  const seen = new Set();
  for (const art of main.querySelectorAll('[role="article"]')) {
    if (!main.contains(art)) continue;
    const parentArt = art.parentElement?.closest?.("[role=\"article\"]");
    if (!parentArt || parentArt === art) continue;
    if (isCssHidden(art) || isInSkippedArea(art)) continue;
    if (art.closest('[role="complementary"]')) continue;
    if (
      art.querySelector(
        '[data-ad-preview="message"], [data-ad-comet-preview="message"]',
      )
    ) {
      continue;
    }
    const rawText = (art.innerText || "").trim().replace(/\s+/g, " ");
    if (rawText.length < 2 || rawText.length > 4000) continue;

    const anchorList = [...art.querySelectorAll('a[href*="facebook.com"]')];
    let uid = null;
    let name = "";
    for (const a of anchorList) {
      const prof = parseProfileFromAnchor(a);
      if (prof) {
        uid = prof.verified ? prof.id : `@${prof.id}`;
        name = String(prof.name || "").slice(0, 200);
        break;
      }
    }
    if (!uid) continue;
    const key = `${uid}|${rawText.slice(0, 200)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ uid, name, commentText: rawText.slice(0, 2000) });
    if (rows.length >= 2000) break;
  }
  return rows;
}

function extractPostCommentRowsFromDom() {
  const seen = new Set();
  const merged = [];
  const add = (r) => {
    // Normalize whitespace trước khi tạo key → tránh miss dedup giữa 3 phương pháp
    const normText = String(r.commentText || "").replace(/\s+/g, " ").trim();
    const k = `${String(r.uid)}|${normText.slice(0, 160)}`;
    if (seen.has(k)) return;
    seen.add(k);
    merged.push({ ...r, commentText: normText });
  };
  for (const r of extractPostCommentRowsFromDomFromSelectors()) add(r);
  for (const r of extractPostCommentRowsFromDomNestedArticles()) add(r);
  if (merged.length < 8) {
    for (const r of extractPostCommentRowsFromDomListItems()) add(r);
  }
  // Phương pháp 0 (generic — không phụ thuộc data-testid): bổ sung khi các phương pháp trên bỏ sót.
  if (merged.length < 50) {
    for (const r of extractPostCommentRowsGeneric()) add(r);
  }
  return merged;
}

/** Cách 3: listitem (Comet list) trong main — khi không có article lồng. */
function extractPostCommentRowsFromDomListItems() {
  const rows = [];
  const main = document.querySelector('[role="main"]');
  if (!main) return rows;
  const seen = new Set();
  for (const li of main.querySelectorAll('[role="listitem"]')) {
    if (isCssHidden(li) || isInSkippedArea(li)) continue;
    if (li.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]')) continue;
    const rawText = (li.innerText || "").trim().replace(/\s+/g, " ");
    if (rawText.length < 2 || rawText.length > 3500) continue;
    let uid = null;
    let name = "";
    for (const a of li.querySelectorAll('a[href*="facebook.com"]')) {
      const prof = parseProfileFromAnchor(a);
      if (prof) {
        uid = prof.verified ? prof.id : `@${prof.id}`;
        name = String(prof.name || "").slice(0, 200);
        break;
      }
    }
    if (!uid) continue;
    const key = `${uid}|${rawText.slice(0, 180)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ uid, name, commentText: rawText.slice(0, 2000) });
    if (rows.length >= 2000) break;
  }
  return rows;
}

// ── Cookie c_user (UID tài khoản đang đăng nhập — dùng popup lọc “Ẩn tôi”) ───
function readLoggedInUidFromCookie() {
  const m = document.cookie.match(/(?:^|;\s*)c_user=(\d+)/);
  return m ? m[1] : null;
}

/** Tối đa số bài ghi nhận từ quét keyword (tránh phình DB). */
const MAX_KEYWORD_POST_HITS = 40;

function normalizeFbHref(href) {
  try {
    const u = new URL(href);
    if (!u.hostname.toLowerCase().includes("facebook.com")) return "";
    u.searchParams.delete("fbclid");
    return u.href;
  } catch {
    return "";
  }
}

function hrefLooksLikeStoryHref(absHref) {
  try {
    const h = new URL(absHref).href.toLowerCase();
    if (/\/groups\/[^/]+\/user\//i.test(h)) return false;
    if (/\/marketplace\//i.test(h)) return false;
    if (/\/messages\//i.test(h)) return false;
    return (
      /\/posts\//i.test(h) ||
      /\/groups\/[^/]+\/posts\//i.test(h) ||
      /\/permalink\//i.test(h) ||
      /[?&]story_fbid=/i.test(h) ||
      /\/videos\/\d+/i.test(h) ||
      /\/reel\/\d+/i.test(h) ||
      /\/photo\.php\?fbid=/i.test(h) ||
      /\/share\/p\//i.test(h) ||
      /\/photos\/[^\s/]+\/\d+/i.test(h)
    );
  } catch {
    return false;
  }
}

/**
 * Từ phần tử text comment, đi lên các [role="article"] để tìm link bài (feed / nhóm).
 * Chỉ dùng DOM đang hiển thị — không gọi API.
 */
function findPostContextForCommentEl(commentTextEl) {
  let art = commentTextEl.closest('[role="article"]');
  const visited = new WeakSet();
  while (art && !visited.has(art)) {
    visited.add(art);
    const sel =
      'a[href*="/posts/"],a[href*="/permalink/"],a[href*="story_fbid"],a[href*="/videos/"],a[href*="/reel/"],a[href*="photo.php?fbid"],a[href*="/groups/"][href*="/posts/"]';
    for (const a of art.querySelectorAll(sel)) {
      let h = a.getAttribute("href") || "";
      if (h.startsWith("/")) h = location.origin + h;
      const nh = normalizeFbHref(h);
      if (!nh || !hrefLooksLikeStoryHref(nh)) continue;
      const title = (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 200);
      return { postUrl: nh, postTitle: title };
    }
    art = art.parentElement?.closest?.("[role=\"article\"]") || null;
  }
  return { postUrl: "", postTitle: "" };
}

/** Khi không đi lên được article / không có link trong article — thử trong container (bài + BL). */
function findPostUrlFromContainer(container) {
  if (!container) return { postUrl: "", postTitle: "" };
  const sel =
    'a[href*="/posts/"],a[href*="/permalink/"],a[href*="story_fbid"],a[href*="/groups/"][href*="/posts/"],a[href*="/videos/"],a[href*="/reel/"]';
  for (const a of container.querySelectorAll(sel)) {
    let h = a.getAttribute("href") || "";
    if (h.startsWith("/")) h = location.origin + h;
    const nh = normalizeFbHref(h);
    if (!nh || !hrefLooksLikeStoryHref(nh)) continue;
    const title = (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 200);
    return { postUrl: nh, postTitle: title };
  }
  return { postUrl: "", postTitle: "" };
}

/** Danh sách link bài dedupe (phiên từ khóa hiện tại) — đưa ra popup / export. */
let keywordMatchedPostLinks = [];
/** UID / @slug người bình luận khớp từ khóa (chế độ quét bình luận). */
let keywordMatchedCommentUids = [];
/** BL theo link bài: mỗi dòng UID + nội dung comment (extractPostComments). */
let postCommentExtractRows = [];

function resetKeywordPostLinkIndex() {
  keywordMatchedPostLinks = [];
}

function resetKeywordCommentUidIndex() {
  keywordMatchedCommentUids = [];
}

function resetKeywordScanResults() {
  resetKeywordPostLinkIndex();
  resetKeywordCommentUidIndex();
}

function recordKeywordCommentUid(rec) {
  if (!rec || rec.uid == null) return;
  const uid = String(rec.uid).trim();
  if (!uid) return;
  if (keywordMatchedCommentUids.some((x) => x.uid === uid)) return;
  if (keywordMatchedCommentUids.length >= 500) return;
  keywordMatchedCommentUids.push({
    uid,
    name: String(rec.name || "").slice(0, 200),
    snippet: String(rec.snippet || "").slice(0, 400),
  });
}

function recordKeywordPostLink(hit) {
  if (!hit || !hit.url) return;
  const url = normalizeFbHref(hit.url);
  if (!url) return;
  if (keywordMatchedPostLinks.some((x) => x.url === url)) return;
  if (keywordMatchedPostLinks.length >= 200) return;
  keywordMatchedPostLinks.push({
    url,
    title: String(hit.title || "").slice(0, 200),
    preview: String(hit.preview || "").slice(0, 400),
  });
}

function mergeKeywordPostContext(ex, data) {
  const hits = data.keywordPostHits;
  if (hits && hits.length) {
    if (!ex.keywordPostHits) ex.keywordPostHits = [];
    for (const hit of hits) {
      if (!hit || !hit.url) continue;
      if (!ex.keywordPostHits.some((x) => x.url === hit.url)) {
        if (ex.keywordPostHits.length < MAX_KEYWORD_POST_HITS) {
          ex.keywordPostHits.push({
            url: hit.url,
            title: String(hit.title || "").slice(0, 200),
            preview: String(hit.preview || "").slice(0, 400),
          });
        }
      }
    }
  }
  if (data.commentText && data.source === "keyword_comment") {
    const sn = String(data.commentText).trim().slice(0, 500);
    if (sn) {
      if (!ex.keywordCommentSnippets) ex.keywordCommentSnippets = [];
      if (!ex.keywordCommentSnippets.some((x) => x === sn) && ex.keywordCommentSnippets.length < 12) {
        ex.keywordCommentSnippets.push(sn);
      }
    }
  }
}

// ── Thêm vào DB ───────────────────────────────────────────────────────────────
function addUser(key, data) {
  if (!key) return false;
  let sc = calcScore(data.reaction || "ALL", data.commentText || null, data.source || "page");
  if (data.source === "import_json" && typeof data.score === "number") {
    sc = Math.max(sc, data.score);
  }
  const ls = leadStatus(sc);
  const now = Date.now();
  const fromUrl = window.location.href;
  const fromCtx = detectPageContext();
  const fromName = document.title || "";

  if (db.has(key)) {
    const ex = db.get(key);
    mergeSourcesSeen(ex, data.source);
    if (!ex.name   && data.name)   ex.name   = data.name;
    if (!ex.avatar && data.avatar) ex.avatar = data.avatar;
    if (!ex.verified && data.verified) Object.assign(ex, data);
    // Cập nhật reaction nếu cụ thể hơn
    if (data.reaction && data.reaction !== "ALL" && ex.reaction === "ALL") {
      ex.reaction = data.reaction;
    }
    if (sc > (ex.score ?? 0)) {
      ex.score = sc;
      ex.leadStatus = ls;
    }
    if (data.url && !ex.url) ex.url = data.url;
    ex.lastSeenAt = now;
    // Gộp danh sách URL nguồn (tối đa 10)
    if (!Array.isArray(ex.scannedFromUrls)) {
      ex.scannedFromUrls = ex.scannedFromUrl ? [ex.scannedFromUrl] : [];
    }
    if (ex.scannedFromUrls.length < 10 && !ex.scannedFromUrls.includes(fromUrl)) {
      ex.scannedFromUrls.push(fromUrl);
    }
    mergeKeywordPostContext(ex, data);
    return false;
  }

  // ── Cross-key dedup: numeric UID vs @slug ─────────────────────────────────
  // Khi nhận verified numeric UID + tên → kiểm tra xem đã có @slug cùng tên chưa.
  if (data.verified && data.name && /^\d{6,}$/.test(key)) {
    const normName = normalizeSearchText(data.name);
    // Chỉ merge nếu tên đủ dài (≥6 ký tự) để tránh tên thông thường quá ngắn
    if (normName.length >= 6) {
      const slugKey = nameToSlugKey.get(normName);
      if (slugKey && db.has(slugKey)) {
        const slugEntry = db.get(slugKey);
        // Xoá entry cũ và index
        db.delete(slugKey);
        nameToSlugKey.delete(normName);
        // Tạo entry mới với numeric key, gộp dữ liệu
        const merged = {
          ...slugEntry,
          ...data,
          id: key,
          verified: true,
          score: Math.max(slugEntry.score ?? 0, sc),
          leadStatus: leadStatus(Math.max(slugEntry.score ?? 0, sc)),
          firstSeenAt: slugEntry.firstSeenAt ?? now,
          lastSeenAt: now,
          scannedFromUrl: slugEntry.scannedFromUrl || fromUrl,
          scannedFromUrls: [...new Set([...(slugEntry.scannedFromUrls || []), fromUrl])].slice(0, 10),
          scannedFromContext: slugEntry.scannedFromContext || fromCtx,
          scannedFromName: slugEntry.scannedFromName || fromName,
          sourcesSeen: [...new Set([...(slugEntry.sourcesSeen || []), data.source || "page"])],
          source: pickHigherSource(slugEntry.source || "page", data.source || "page"),
        };
        db.set(key, merged);
        return false;
      }
    }
  }

  const src0 = data.source || "page";
  const newEntry = {
    id: key,
    reaction: "ALL",
    score: sc,
    leadStatus: ls,
    sourcesSeen: src0 ? [src0] : [],
    firstSeenAt: now,
    lastSeenAt: now,
    scannedFromUrl: fromUrl,
    scannedFromUrls: [fromUrl],
    scannedFromContext: fromCtx,
    scannedFromName: fromName,
    ...data,
    source: src0,
  };
  db.set(key, newEntry);

  // Đánh index tên cho @slug entries (unverified) để dedup về sau
  if (!data.verified && key.startsWith("@") && data.name) {
    const normName = normalizeSearchText(data.name);
    if (normName.length >= 6 && !nameToSlugKey.has(normName)) {
      nameToSlugKey.set(normName, key);
    }
  }

  return true;
}

/** Gộp một dòng từ file export JSON (schema fb_uid_export@v1). */
function mergeFromImportRecord(rec) {
  if (!rec || rec.id == null || String(rec.id).trim() === "") return "skip";
  const sid = String(rec.id).trim();
  let key;
  let rowId;
  if (rec.verified && /^\d{6,}$/.test(sid)) {
    key = sid;
    rowId = sid;
  } else {
    const slug = sid.replace(/^@/, "");
    if (slug.length < 2) return "skip";
    key = "@" + slug;
    rowId = slug;
  }
  const payload = {
    id: rowId,
    name: rec.name || "",
    verified: !!rec.verified,
    url: rec.url || (rec.verified ? `https://www.facebook.com/profile.php?id=${rowId}` : `https://www.facebook.com/${rowId}`),
    avatar: rec.avatar || "",
    reaction: rec.reaction || "ALL",
    source: "import_json",
  };
  if (typeof rec.score === "number") payload.score = rec.score;
  if (rec.leadStatus) payload.leadStatus = rec.leadStatus;
  if (Array.isArray(rec.sourcesSeen) && rec.sourcesSeen.length) {
    payload.sourcesSeen = rec.sourcesSeen.slice(0, 20);
    payload.source = rec.source || rec.sourcesSeen[0] || "import_json";
  }
  if (Array.isArray(rec.keywordPostHits) && rec.keywordPostHits.length) {
    payload.keywordPostHits = rec.keywordPostHits.slice(0, MAX_KEYWORD_POST_HITS);
  }
  if (Array.isArray(rec.keywordCommentSnippets) && rec.keywordCommentSnippets.length) {
    payload.keywordCommentSnippets = rec.keywordCommentSnippets.slice(0, 12);
  }
  const added = addUser(key, payload);
  return added ? "added" : "merged";
}

// ── Nhận UID từ interceptor.js (MAIN world) ───────────────────────────────────
window.addEventListener("message", (e) => {
  if (e.source !== window) return;
  if (e.data?.type !== "FB_UID_INTERCEPTED") return;
  const { uids, source } = e.data;
  uids.forEach(uid => {
    addUser(uid, {
      id: uid, verified: true, source,
      reaction: "ALL",
      url: `https://www.facebook.com/profile.php?id=${uid}`,
    });
  });
});

// ── Quét links ────────────────────────────────────────────────────────────────
/** @param {Record<string, unknown>=} extra Gộp vào payload addUser (vd. keywordPostHits, commentText). */
function scanLinks(links, source, reaction, extra = null) {
  const x = extra && typeof extra === "object" ? extra : null;
  /** Quét BL chạy sau quét full — anchor đã mark thì trước đây bị bỏ qua hết → phải bỏ memo. */
  const useAnchorMemo = source !== "keyword_comment";
  links.forEach((a) => {
    if (isCssHidden(a)) return;
    const hrefAttr = a.getAttribute("href") || "";
    if (useAnchorMemo && anchorAlreadyScanned(a, hrefAttr)) return;

    let href = hrefAttr;
    if (href.startsWith("/")) href = location.origin + href;
    let url;
    try {
      url = new URL(href);
    } catch {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    if (!url.hostname.includes("facebook.com")) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/profile.php") {
      const uid = url.searchParams.get("id");
      if (uid && /^\d{6,}$/.test(uid))
        addUser(uid, { id:uid, name:extractName(a), verified:true, reaction,
          url:`https://www.facebook.com/profile.php?id=${uid}`,
          avatar:extractAvatar(a), source, ...(x || {}) });
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    const guM = pathname.match(/^\/groups\/[^/]+\/user\/(\d+)/i);
    if (guM) {
      addUser(guM[1], { id:guM[1], name:extractName(a), verified:true, reaction,
        url:`https://www.facebook.com/profile.php?id=${guM[1]}`,
        avatar:extractAvatar(a), source, ...(x || {}) });
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    /** /groups/{numericId} — numeric group ID link; skip (không phải profile user) */
    if (/^\/groups\/\d{6,}(\/|$)/i.test(pathname)) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    /** /events/{numericId} — numeric event ID link; skip (không phải profile user) */
    if (/^\/events\/\d{6,}(\/|$)/i.test(pathname)) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    /** /people/Name/615512345678901234/ — ID dạng số dài */
    const peopleM = pathname.match(/^\/people\/[^/]+\/(\d{6,})\/?$/i);
    if (peopleM) {
      const uid = peopleM[1];
      addUser(uid, { id: uid, name: extractName(a), verified: true, reaction,
        url: `https://www.facebook.com/profile.php?id=${uid}`,
        avatar: extractAvatar(a), source, ...(x || {}) });
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    const parts = pathname.split("/").filter(Boolean);
    if (parts.length !== 1 || SYSTEM.test(pathname)) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    const slug = parts[0];
    /** Đường dẫn chỉ số: /100012345678901 — UID profile (FB đôi khi render thế) */
    if (/^\d{10,}$/.test(slug)) {
      addUser(slug, { id: slug, name: extractName(a), verified: true, reaction,
        url: `https://www.facebook.com/profile.php?id=${slug}`,
        avatar: extractAvatar(a), source, ...(x || {}) });
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    if (slug.length < 3) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    const name = extractName(a);
    if (!name) {
      if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
      return;
    }
    addUser("@"+slug, { id:slug, name, verified:false, reaction,
      url:`https://www.facebook.com/${slug}`,
      avatar:extractAvatar(a), source, ...(x || {}) });
    if (useAnchorMemo) markAnchorScanned(a, hrefAttr);
  });
}

// ── Keyword state (hai luồng độc lập: bài viết vs bình luận) ─────────────────
let activeKeywordsPosts = [];
let activeNegativeKeywordsPosts = [];
let activeKeywordsComments = [];
let activeNegativeKeywordsComments = [];

const KeywordScanMode = Object.freeze({
  POSTS: "posts",
  COMMENTS: "comments",
});

/** Tóm tắt chế độ từ khóa đang bật (meta / popup). */
function keywordModesSummary() {
  const p = activeKeywordsPosts.length;
  const c = activeKeywordsComments.length;
  if (p && c) return "posts+comments";
  if (p) return "posts";
  if (c) return "comments";
  return "";
}

/**
 * Thu hẹp vùng quét keyword: tránh [role="article"] = cả bài + cả thread → mọi UID cùng 1 đoạn text.
 * Ưu tiên 1 comment (UFI2) hoặc khối nội dung bài (data-ad-preview message).
 */
function narrowKeywordCommentContainer(textEl) {
  const ufiBody = closestCommentBody(textEl);
  if (ufiBody) {
    const li = ufiBody.closest("li");
    if (li) return li;
    const ufiRoot =
      ufiBody.closest("[data-testid*='UFI2Comment']") || ufiBody.closest("[data-testid*='UFI']");
    return ufiRoot || ufiBody;
  }
  const adMsg = textEl.closest(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  if (adMsg) return adMsg;
  return textEl.closest(FB_SELECTORS.commentContainerHint);
}

/** Chỉ khối bình luận — không nhận nội dung bài. */
function narrowKeywordCommentOnlyContainer(textEl) {
  const ufiBody = closestCommentBody(textEl);
  if (!ufiBody) return null;
  const li = ufiBody.closest("li");
  if (li) return li;
  const ufiRoot =
    ufiBody.closest("[data-testid*='UFI2Comment']") || ufiBody.closest("[data-testid*='UFI']");
  return ufiRoot || ufiBody;
}

/** Chỉ khối nội dung bài — loại trừ text trong UFI. */
function narrowKeywordPostOnlyContainer(textEl) {
  if (closestCommentBody(textEl)) return null;
  if (isInsideCommentUfi(textEl)) return null;
  if (textEl.matches?.('[data-ad-preview="message"], [data-ad-comet-preview="message"]')) {
    return textEl;
  }
  const adMsg = textEl.closest(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  if (adMsg) return adMsg;

  const art = textEl.closest('[role="article"]');
  if (!art) return null;
  return art;
}

function gatherKeywordCandidates(mode) {
  const seen = new Set();
  const out = [];
  const push = (el) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    out.push(el);
  };

  if (mode === KeywordScanMode.POSTS) {
    (FB_SELECTORS.postMessageRoot || []).forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => push(el));
      } catch {
        /* ignore */
      }
    });
    FB_SELECTORS.postKeywordCandidates.forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => push(el));
      } catch {
        /* ignore */
      }
    });
    const main = document.querySelector(FB_SELECTORS.pageMain);
    if (main) {
      let cap = 0;
      for (const el of main.querySelectorAll(
        'div[dir="auto"], span[dir="auto"], span[data-text="true"]'
      )) {
        if (++cap > 20000) break;
        if (seen.has(el)) continue;
        const inPost = el.closest(
          '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
        );
        if (!inPost) continue;
        if (closestCommentBody(el)) continue;
        const raw = el.textContent;
        if (!raw || !raw.trim()) continue;
        if (raw.length > 5000) continue;
        push(el);
      }
      for (const art of main.querySelectorAll('[role="article"]')) {
        let capArt = 0;
        for (const el of art.querySelectorAll(
          'div[dir="auto"], span[dir="auto"], span[data-text="true"]'
        )) {
          if (++capArt > 1200) break;
          if (seen.has(el)) continue;
          if (isInsideCommentUfi(el)) continue;
          const raw = el.textContent;
          if (!raw || !raw.trim()) continue;
          if (raw.length > 5000) continue;
          push(el);
        }
      }
    }
  } else {
    (FB_SELECTORS.commentBodyRoot || []).forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => push(el));
      } catch {
        /* ignore */
      }
    });
    FB_SELECTORS.commentKeywordOnlyCandidates.forEach((sel) => {
      try {
        document.querySelectorAll(sel).forEach((el) => push(el));
      } catch {
        /* ignore */
      }
    });
    const main = document.querySelector(FB_SELECTORS.pageMain);
    if (main) {
      let cap = 0;
      for (const el of main.querySelectorAll(
        'div[dir="auto"], span[dir="auto"], span[data-text="true"]'
      )) {
        if (++cap > 20000) break;
        if (seen.has(el)) continue;
        if (!closestCommentBody(el)) continue;
        const raw = el.textContent;
        if (!raw || !raw.trim()) continue;
        if (raw.length > 5000) continue;
        push(el);
      }
    }
  }
  return out;
}

/**
 * Text phần bài (story) — bỏ khối UFI bình luận để không gộp chữ trong BL vào quét bài.
 */
function postStoryPlainText(articleEl) {
  if (!articleEl || articleEl.nodeType !== 1) return "";
  try {
    const clone = articleEl.cloneNode(true);
    clone.querySelectorAll('[data-testid*="UFI2Comment"], [data-testid*="UFI2Comment/root"]').forEach((n) => {
      n.remove();
    });
    clone.querySelectorAll('[data-testid*="Comment/body"]').forEach((n) => n.remove());
    return clone.textContent || "";
  } catch {
    return articleEl.textContent || "";
  }
}

function textForPostKeywordContainer(container, storyCache) {
  if (container.getAttribute?.("role") === "article") {
    if (storyCache && storyCache.has(container)) return storyCache.get(container);
    const t = postStoryPlainText(container);
    if (storyCache) storyCache.set(container, t);
    return t;
  }
  return container.textContent || "";
}

/** Link trong phần bài — loại anchor nằm trong thread BL. */
function anchorLinksForPostKeyword(container) {
  const out = [];
  try {
    container.querySelectorAll(FB_SELECTORS.anchorHref).forEach((a) => {
      if (!isInsideCommentUfi(a)) out.push(a);
    });
  } catch {
    /* ignore */
  }
  return out;
}

/**
 * @param {string[]} keywords
 * @param {"posts"|"comments"} mode
 * @param {string[]} negativeKeywords — từ loại áp cho đúng luồng (bài / BL).
 */
function runKeywordScan(keywords, mode, negativeKeywords) {
  if (!keywords || !keywords.length) return 0;
  const m = mode === KeywordScanMode.POSTS ? KeywordScanMode.POSTS : KeywordScanMode.COMMENTS;
  const normKw = [...new Set(keywords.map(normalizeSearchText).filter(Boolean))];
  if (!normKw.length) return 0;
  const neg = Array.isArray(negativeKeywords)
    ? [...new Set(negativeKeywords.map(normalizeSearchText).filter(Boolean))]
    : [];
  let matched = 0;
  /** Một lần đếm / một container (tránh trùng khi vừa quét root vừa quét span con). */
  const containerCounted = new WeakSet();
  /** Cache text story (bỏ UFI) khi container là [role=article] — tránh clone lặp. */
  const postStoryTextCache = new WeakMap();

  const candidates = gatherKeywordCandidates(m);

  candidates.forEach((el) => {
    if (isInSkippedArea(el)) return;
    const container =
      m === KeywordScanMode.POSTS
        ? narrowKeywordPostOnlyContainer(el)
        : narrowKeywordCommentOnlyContainer(el);
    if (!container) return;
    if (isInSkippedArea(container) || isCssHidden(container)) return;
    if (containerCounted.has(container)) return;

    const rawForMatch =
      m === KeywordScanMode.POSTS
        ? textForPostKeywordContainer(container, postStoryTextCache)
        : container.textContent || "";
    const fullText = normalizeSearchText(rawForMatch);
    if (fullText.length < 1) return;
    if (!normKw.some((kw) => fullText.includes(kw))) return;
    if (neg.length && neg.some((nk) => nk && fullText.includes(nk))) {
      return;
    }

    containerCounted.add(container);
    matched++;

    const text = fullText;
    const links =
      m === KeywordScanMode.POSTS
        ? anchorLinksForPostKeyword(container)
        : [...container.querySelectorAll(FB_SELECTORS.anchorHref)];
    let ctx = findPostContextForCommentEl(el);
    if (!ctx.postUrl) {
      const alt = findPostUrlFromContainer(container);
      if (alt.postUrl) ctx = alt;
    }
    const hits = [];
    if (ctx.postUrl) {
      hits.push({
        url: ctx.postUrl,
        title: ctx.postTitle || "",
        preview: text.slice(0, 400),
      });
    }
    if (m === KeywordScanMode.POSTS) {
      hits.forEach((h) => recordKeywordPostLink(h));
    }
    const kwExtra = {
      commentText: text,
      ...(hits.length ? { keywordPostHits: hits } : {}),
    };
    scanLinks(links, "keyword_comment", "ALL", kwExtra);

    if (m === KeywordScanMode.COMMENTS) {
      for (const a of links) {
        const prof = parseProfileFromAnchor(a);
        if (prof) {
          recordKeywordCommentUid({
            uid: prof.verified ? prof.id : `@${prof.id}`,
            name: prof.name,
            snippet: text.slice(0, 400),
          });
          break;
        }
      }
    }

    links.forEach((a) => {
      let href = a.getAttribute("href") || "";
      if (href.startsWith("/")) href = location.origin + href;
      try {
        const u = new URL(href);
        const p = u.pathname.replace(/\/+$/, "");
        let key = null;
        if (p === "/profile.php") {
          const uid = u.searchParams.get("id");
          if (uid && /^\d{6,}$/.test(uid)) key = uid;
        } else {
          const guM = p.match(/^\/groups\/[^/]+\/user\/(\d+)/i);
          if (guM) key = guM[1];
          else {
            const parts = p.split("/").filter(Boolean);
            if (parts.length === 1 && !SYSTEM.test(p)) key = "@" + parts[0];
          }
        }
        if (key && db.has(key)) {
          const entry = db.get(key);
          mergeKeywordPostContext(entry, kwExtra);
          const sc = calcScore(entry.reaction || "ALL", text, "keyword_comment");
          if (sc > (entry.score || 0)) {
            entry.score = sc;
            entry.leadStatus = leadStatus(sc);
          }
        }
      } catch {
        /* ignore */
      }
    });
  });

  return matched;
}

/** @deprecated Dùng runKeywordScan(keywords, "comments", activeNegativeKeywordsComments) */
function scanCommentsByKeyword(keywords) {
  return runKeywordScan(keywords, KeywordScanMode.COMMENTS, activeNegativeKeywordsComments);
}

// ── Quét chính ───────────────────────────────────────────────────────────────
function scanReactionDialogLinks() {
  const dialog = findReactionDialog();
  if (dialog) {
    const reaction = getActiveReactionType(dialog);
    scanLinks([...dialog.querySelectorAll(FB_SELECTORS.anchorHref)], "reaction", reaction);
  }
}

function scanAllPageLinks() {
  const root = getPageScanScope();
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll(FB_SELECTORS.anchorHref).forEach((a) => {
    if (!isInSkippedArea(a)) scanLinks([a], "page", "ALL");
  });
}

function anchorsFromMutationRoots(roots) {
  if (!roots.length) return [];
  const out = [];
  const seen = new Set();
  for (const root of roots) {
    if (root.nodeType !== 1) continue;
    if (typeof root.matches === "function" && root.matches(FB_SELECTORS.anchorHref) && !seen.has(root)) {
      seen.add(root);
      out.push(root);
    }
    if (typeof root.querySelectorAll === "function") {
      root.querySelectorAll(FB_SELECTORS.anchorHref).forEach((a) => {
        if (!seen.has(a)) {
          seen.add(a);
          out.push(a);
        }
      });
    }
  }
  return out;
}

/** Chỉ quét link trong subtree vừa được DOM thêm vào (nhẹ hơn rất nhiều so với quét cả trang). */
function scanIncrementalFromRoots(roots) {
  scanReactionDialogLinks();
  for (const a of anchorsFromMutationRoots(roots)) {
    if (!isInSkippedArea(a)) scanLinks([a], "page", "ALL");
  }
  if (activeKeywordsPosts.length) {
    runKeywordScan(activeKeywordsPosts, KeywordScanMode.POSTS, activeNegativeKeywordsPosts);
  }
  if (activeKeywordsComments.length) {
    runKeywordScan(activeKeywordsComments, KeywordScanMode.COMMENTS, activeNegativeKeywordsComments);
  }
}

/**
 * @param {{ full?: boolean }} [options]
 * full=true: quét mọi thẻ a (dùng khi người dùng bấm Quét / getResults / lần đầu).
 * full=false: chỉ dialog reaction + keyword + anchor từ mutation (khi đang tự cuộn).
 */
function scan(options = {}) {
  const full = options.full !== false;
  scanReactionDialogLinks();
  if (full) {
    scanAllPageLinks();
    let anchorCount = 0;
    const scope = getPageScanScope();
    try {
      anchorCount = scope.querySelectorAll(FB_SELECTORS.anchorHref).length;
    } catch {
      anchorCount = 0;
    }
    const pageContext = detectPageContext();
    lastScanMeta = {
      fullScanAt: Date.now(),
      lastPass: "full",
      scannerVersion: SCANNER_LOGIC_VERSION,
      pageContext,
      anchorCount,
      keywordMatchesLast: lastScanMeta.keywordMatchesLast || 0,
    };
  } else {
    lastScanMeta = {
      ...lastScanMeta,
      lastPass: "light",
      lastLightScanAt: Date.now(),
      pageContext: detectPageContext(),
      keywordScanMode: keywordModesSummary(),
    };
  }
  let kwMatches = 0;
  if (!options.skipKeywords) {
    if (activeKeywordsPosts.length) {
      kwMatches += runKeywordScan(
        activeKeywordsPosts,
        KeywordScanMode.POSTS,
        activeNegativeKeywordsPosts
      );
    }
    if (activeKeywordsComments.length) {
      kwMatches += runKeywordScan(
        activeKeywordsComments,
        KeywordScanMode.COMMENTS,
        activeNegativeKeywordsComments
      );
    }
    lastScanMeta.keywordMatchesLast = kwMatches;
  }
  lastScanMeta.negKeywordCount =
    activeNegativeKeywordsPosts.length + activeNegativeKeywordsComments.length;
  lastScanMeta.keywordScanMode = keywordModesSummary();
}

// ── Reaction stats ────────────────────────────────────────────────────────────
function getReactionStats() {
  const stats = { LIKE:0, LOVE:0, HAHA:0, WOW:0, SAD:0, ANGRY:0, CARE:0, ALL:0 };
  db.forEach(u => { if (stats[u.reaction] !== undefined) stats[u.reaction]++; });
  return stats;
}

// ── Auto-scroll ───────────────────────────────────────────────────────────────
let scrolling = false, scrollTimer = null, lastHeight = 0, stuckCount = 0;
let lastHeavyPageScanAt = 0;
const HEAVY_PAGE_SCAN_INTERVAL_MS = 3500;
/** Cắt tự cuộn sau thời gian tối đa (tránh chạy vô hạn nếu feed không tải thêm). */
const MAX_AUTO_SCROLL_MS = 25 * 60 * 1000;
let scrollSessionStart = 0;
/** Khi cuộn giữa trang không đổi vị trí nhiều lần — bỏ lock để tìm lại root cuộn. */
let lastStagnationScrollTop = -1;
let stagnationRounds = 0;
/** Khi không phải dialog: giữ phần tử đã cuộn được để các tick sau không đổi target. */
let lockedScrollEl = null;

function getScrollTarget() {
  const d = findReactionDialog();
  if (d) {
    const inner = findScrollableInDialog(d) || d;
    return { el: inner, isDialog: true };
  }
  if (
    lockedScrollEl &&
    document.contains(lockedScrollEl) &&
    lockedScrollEl.scrollHeight > lockedScrollEl.clientHeight + 20
  ) {
    return { el: lockedScrollEl, isDialog: false };
  }
  return { el: findPageScrollRoot(), isDialog: false };
}

function doScroll() {
  if (!scrolling) return;
  if (scrollSessionStart > 0 && Date.now() - scrollSessionStart > MAX_AUTO_SCROLL_MS) {
    stopScroll(true);
    return;
  }
  const d = findReactionDialog();
  const stepPage = 850;
  const stepDlg = 500;

  if (d) {
    lockedScrollEl = null;
    const inner = findScrollableInDialog(d) || d;
    applyScrollTopDelta(inner, stepDlg);
  } else {
    let moved = 0;
    if (lockedScrollEl && document.contains(lockedScrollEl)) {
      moved = applyScrollTopDelta(lockedScrollEl, stepPage);
    }
    if (moved < 4) {
      lockedScrollEl = scrollPageDownFirstWorking(stepPage);
    }
  }

  scrollTimer = setTimeout(() => {
    if (!scrolling) return;
    const now = Date.now();
    const runFull =
      now - lastHeavyPageScanAt >= HEAVY_PAGE_SCAN_INTERVAL_MS;
    if (runFull) lastHeavyPageScanAt = now;
    scan(runFull ? { full: true } : { full: false });

    const { el: elNow, isDialog: idNow } = getScrollTarget();
    const { scrollTop, scrollHeight: newH, clientHeight: clientH } = getScrollMetrics(elNow);
    const atBottom = scrollTop + clientH >= newH - 100;
    const progress = Math.min(Math.round((scrollTop / Math.max(newH - clientH, 1)) * 100), 100);

    if (!idNow && !atBottom) {
      if (lastStagnationScrollTop > -1 && Math.abs(scrollTop - lastStagnationScrollTop) < 4) {
        stagnationRounds++;
        if (stagnationRounds >= 10) {
          lockedScrollEl = null;
          stagnationRounds = 0;
          lastHeavyPageScanAt = 0;
        }
      } else {
        stagnationRounds = 0;
      }
      lastStagnationScrollTop = scrollTop;
    } else {
      stagnationRounds = 0;
      lastStagnationScrollTop = -1;
    }

    chrome.runtime.sendMessage({
      action: "liveUpdate",
      count: db.size,
      progress,
      scrolling: true,
      isDialog: idNow,
      stats: getReactionStats(),
    }).catch(() => {});

    if (atBottom) {
      if (newH === lastHeight) {
        stuckCount++;
        if (stuckCount >= 5) {
          stopScroll(true);
          return;
        }
      } else stuckCount = 0;
      lastHeight = newH;
      scrollTimer = setTimeout(doScroll, 1100);
    } else {
      lastHeight = newH;
      stuckCount = 0;
      scrollTimer = setTimeout(doScroll, 500);
    }
  }, 420);
}

function stopScroll(done=false) {
  scrolling = false;
  clearTimeout(scrollTimer);
  scrollSessionStart = 0;
  stagnationRounds = 0;
  lastStagnationScrollTop = -1;
  lockedScrollEl = null;
  chrome.runtime.sendMessage({
    action:"liveUpdate", count:db.size, progress:100,
    scrolling:false, done, stats: getReactionStats(),
  }).catch(()=>{});
}

// ── MutationObserver (incremental: chỉ subtree mới, tránh querySelectorAll toàn trang mỗi 300ms)
let pendingMutationRoots = [];
let mutTimer = null;
const domMutObserver = new MutationObserver((records) => {
  for (const r of records) {
    r.addedNodes.forEach((n) => {
      if (n.nodeType === 1) pendingMutationRoots.push(n);
    });
  }
  clearTimeout(mutTimer);
  mutTimer = setTimeout(() => {
    const roots = pendingMutationRoots;
    pendingMutationRoots = [];
    if (roots.length) scanIncrementalFromRoots(roots);
  }, 300);
});
let domMutObserverAttached = false;
function attachDomMutationObserver() {
  if (domMutObserverAttached) return;
  const root = document.body || document.documentElement;
  if (!root) {
    document.addEventListener("DOMContentLoaded", attachDomMutationObserver, { once: true });
    return;
  }
  domMutObserver.observe(root, { childList: true, subtree: true });
  domMutObserverAttached = true;
}
attachDomMutationObserver();

// ── Overlay thống kê BL (cùng tab Facebook) ───────────────────────────────────
const STATS_OVERLAY_ID = "fb-uid-stats-overlay-root";

function removeStatsOverlay() {
  document.getElementById(STATS_OVERLAY_ID)?.remove();
}

function injectStatsOverlay() {
  removeStatsOverlay();
  const root = document.createElement("div");
  root.id = STATS_OVERLAY_ID;
  root.style.cssText =
    "position:fixed;inset:0;z-index:2147483646;background:rgba(10,12,18,0.55);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Thống kê bình luận");

  const panel = document.createElement("div");
  panel.style.cssText =
    "position:relative;width:min(960px,100%);height:min(92vh,900px);max-height:100%;border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.5);background:#0c1016;";

  const iframe = document.createElement("iframe");
  iframe.src = chrome.runtime.getURL(
    `pages/comment-stats/comment-stats.html?embed=1&t=${Date.now()}`
  );
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;";
  iframe.title = "Thống kê bình luận";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "×";
  closeBtn.setAttribute("aria-label", "Đóng");
  closeBtn.style.cssText =
    "position:absolute;top:8px;right:8px;z-index:2;width:38px;height:38px;border:none;border-radius:8px;background:#2a3544;color:#fff;font-size:22px;line-height:1;cursor:pointer;";
  closeBtn.addEventListener("click", removeStatsOverlay);

  root.addEventListener("click", (e) => {
    if (e.target === root) removeStatsOverlay();
  });

  panel.appendChild(iframe);
  panel.appendChild(closeBtn);
  root.appendChild(panel);
  document.documentElement.appendChild(root);
}

if (!window.__fbUidStatsOverlayMsg) {
  window.__fbUidStatsOverlayMsg = true;
  window.addEventListener("message", (ev) => {
    if (!String(ev.origin || "").startsWith("chrome-extension://")) return;
    if (ev.data?.type === "fb-uid-stats-overlay-close") {
      removeStatsOverlay();
    }
  });
}

// ── Message handler ───────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg.action === "getResults") {
    const emptyStats = { LIKE: 0, LOVE: 0, HAHA: 0, WOW: 0, SAD: 0, ANGRY: 0, CARE: 0, ALL: 0 };
    try {
      scan({ full: true });
      const dialog = findReactionDialog();
      sendResponse({
        users: Array.from(db.values()),
        url: location.href, title: document.title,
        pageType: detectPageType(),
        pageContext: detectPageContext(),
        scrolling,
        hasDialog: !!dialog,
        dialogLabel: dialog?.getAttribute("aria-label") || "",
        stats: getReactionStats(),
        scanMeta: { ...lastScanMeta },
        myUid: readLoggedInUidFromCookie(),
        activeKeywordsPosts: [...activeKeywordsPosts],
        activeNegativeKeywordsPosts: [...activeNegativeKeywordsPosts],
        activeKeywordsComments: [...activeKeywordsComments],
        activeNegativeKeywordsComments: [...activeNegativeKeywordsComments],
        keywordScanMode: keywordModesSummary(),
        keywordPostLinks: keywordMatchedPostLinks.slice(),
        keywordCommentUids: keywordMatchedCommentUids.slice(),
        postCommentRows: postCommentExtractRows.slice(),
      });
    } catch (e) {
      let stats = emptyStats;
      try {
        stats = getReactionStats();
      } catch {
        /* ignore */
      }
      sendResponse({
        users: [],
        url: location.href || "",
        title: document.title || "",
        pageType: detectPageType(),
        pageContext: detectPageContext(),
        scrolling: !!scrolling,
        hasDialog: false,
        dialogLabel: "",
        stats,
        scanMeta: { ...lastScanMeta, scanError: String(e && e.message ? e.message : e) },
        myUid: readLoggedInUidFromCookie(),
        activeKeywordsPosts: [...activeKeywordsPosts],
        activeNegativeKeywordsPosts: [...activeNegativeKeywordsPosts],
        activeKeywordsComments: [...activeKeywordsComments],
        activeNegativeKeywordsComments: [...activeNegativeKeywordsComments],
        keywordScanMode: keywordModesSummary(),
        keywordPostLinks: keywordMatchedPostLinks.slice(),
        keywordCommentUids: keywordMatchedCommentUids.slice(),
        postCommentRows: postCommentExtractRows.slice(),
      });
    }
    return false;
  }
  if (msg.action === "startScroll") {
    if (!scrolling) {
      lockedScrollEl = null;
      scrolling = true;
      stuckCount = 0;
      lastHeavyPageScanAt = 0;
      stagnationRounds = 0;
      lastStagnationScrollTop = -1;
      scrollSessionStart = Date.now();
      const { el } = getScrollTarget();
      lastHeight = getScrollMetrics(el).scrollHeight;
      doScroll();
    }
    sendResponse({ ok: true });
    return false;
  }
  if (msg.action === "stopScroll") {
    stopScroll(false);
    sendResponse({ ok: true });
    return false;
  }
  if (msg.action === "scrollPostCommentsPane") {
    try {
      scrollPostCommentsPane();
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    return false;
  }
  if (msg.action === "scrollPostCommentsBurst") {
    scrollPostCommentsBurst()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message ? e.message : e) }));
    return true; // async response
  }
  if (msg.action === "preparePostCommentScan") {
    try {
      removeStatsOverlay();
      stopScroll(false);
      lockedScrollEl = null;
      mainScrollableDivCache = { at: 0, list: [] };
      postCommentExtractRows = [];
      stagnationRounds = 0;
      lastStagnationScrollTop = -1;
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    return false;
  }
  if (msg.action === "showCommentStatsOverlay") {
    try {
      injectStatsOverlay();
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
    }
    return false;
  }
  if (msg.action === "extractPostComments") {
    try {
      scrollCommentsIntoView();
      postCommentExtractRows = extractPostCommentRowsFromDom();
      sendResponse({
        ok: true,
        count: postCommentExtractRows.length,
        rows: postCommentExtractRows.slice(),
      });
    } catch (e) {
      sendResponse({
        ok: false,
        count: 0,
        rows: [],
        error: String(e && e.message ? e.message : e),
      });
    }
    return false;
  }
  if (msg.action === "clear") {
    db.clear();
    activeKeywordsPosts = [];
    activeNegativeKeywordsPosts = [];
    activeKeywordsComments = [];
    activeNegativeKeywordsComments = [];
    postCommentExtractRows = [];
    resetKeywordScanResults();
    scanGen++;
    lastScanMeta = {
      fullScanAt: null,
      lastPass: null,
      anchorCount: 0,
      keywordMatchesLast: 0,
    };
    sendResponse({ ok: true });
    return false;
  }
  if (msg.action === "setKeywords") {
    const mode =
      msg.mode === KeywordScanMode.POSTS ? KeywordScanMode.POSTS : KeywordScanMode.COMMENTS;
    const kws = (msg.keywords || []).map(normalizeSearchText).filter(Boolean);
    const neg = (msg.negativeKeywords || []).map(normalizeSearchText).filter(Boolean);
    if (mode === KeywordScanMode.POSTS) {
      activeKeywordsPosts = kws;
      activeNegativeKeywordsPosts = neg;
      resetKeywordPostLinkIndex();
    } else {
      activeKeywordsComments = kws;
      activeNegativeKeywordsComments = neg;
      resetKeywordCommentUidIndex();
    }
    scan({ full: true, skipKeywords: true });
    const matched = kws.length ? runKeywordScan(kws, mode, neg) : 0;
    lastScanMeta = {
      ...lastScanMeta,
      keywordMatchesLast: matched,
      negKeywordCount:
        activeNegativeKeywordsPosts.length + activeNegativeKeywordsComments.length,
      keywordScanMode: keywordModesSummary(),
    };
    sendResponse({
      ok: true,
      matched,
      keywords: kws,
      negativeKeywords: neg,
      mode,
    });
    return false;
  }
  if (msg.action === "importUsers") {
    const records = Array.isArray(msg.records) ? msg.records : [];
    let added = 0;
    let merged = 0;
    let skipped = 0;
    for (const rec of records) {
      const r = mergeFromImportRecord(rec);
      if (r === "added") added++;
      else if (r === "merged") merged++;
      else skipped++;
    }
    scan({ full: true, skipKeywords: true });
    sendResponse({ ok: true, added, merged, skipped, total: db.size });
    return false;
  }
});

try {
  scan({ full: true });
} catch {
  /* ignore — scan will run again on getResults / scroll */
}

// (auto-start được điều khiển từ popup.js qua startScroll message)
