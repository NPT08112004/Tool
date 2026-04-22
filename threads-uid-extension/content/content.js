/**
 * content.js — isolated world, document_idle
 * Receives UIDs from MAIN (postMessage), scans DOM for @usernames, merges, persists to storage.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "threadsExtractV1";
  var COMMENT_STORE_KEY = "threadsThreadCommentsV1";
  var PERSIST_MS = 400;
  var PERSIST_C_MS = 400;

  /** @type {Map<string, object>} */
  var records = new Map();
  /** @type {Map<string, { pk: string|null, username: string|null, texts: string[] }>} */
  var commenters = new Map();
  var persistCTimer = null;
  var persistTimer = null;
  var scrolling = false;
  var scrollStuck = 0;
  var lastScrollHeight = 0;
  var scrollSession = 0;

  function detectPageType() {
    var p = location.pathname || "/";
    if (/^\/@[^/]+\/followers\/?$/.test(p)) return "followers";
    if (/^\/@[^/]+\/following\/?$/.test(p)) return "following";
    if (/\/post\//.test(p)) return "thread_post";
    if (/^\/@[\w.]{1,64}\/?$/.test(p)) return "profile";
    if (p.indexOf("/search") === 0) return "search";
    if (p.indexOf("/explore") === 0) return "explore";
    if (p === "/" || /^\/(home|feed)\/?$/.test(p)) return "feed";
    if (p.indexOf("/tags/") === 0 || p.indexOf("/hashtag/") === 0) return "hashtag";
    return "other";
  }

  var TH = {
    profileAnchor: 'a[href^="/@"]',
    mainScrollable: '[role="main"]',
  };

  function cleanSlug(s) {
    return (s || "").replace(/^@/, "").replace(/\/$/, "");
  }

  function slugId(slug) {
    return "@" + cleanSlug(slug);
  }

  function mergeRecordsFromState(arr) {
    records.clear();
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (r && r.id) records.set(r.id, normalizeRecord(r));
    }
  }

  function normalizeRecord(r) {
    return {
      id: r.id,
      pk: r.pk != null ? String(r.pk) : null,
      username: r.username != null ? String(r.username) : null,
      name: r.name != null ? String(r.name) : "",
      verified: !!r.verified,
      sources: Array.isArray(r.sources) ? r.sources.slice() : [],
    };
  }

  function addSource(rec, s) {
    if (rec.sources.indexOf(s) < 0) rec.sources.push(s);
  }

  function applyPairs(pairs) {
    if (!pairs || !pairs.length) return;
    for (var i = 0; i < pairs.length; i++) {
      var p = pairs[i];
      if (!p || !p.pk) continue;
      var pk = String(p.pk);
      var un = cleanSlug(p.username || "");
      if (!/^\d{6,20}$/.test(pk)) continue;
      if (!un) {
        addPkOnly(pk, "pair");
        continue;
      }
      var sid = slugId(un);
      if (records.has(sid)) {
        var old = records.get(sid);
        records.delete(sid);
        var merged = {
          id: pk,
          pk: pk,
          username: un,
          name: old.name || "",
          verified: true,
          sources: (old.sources || []).concat(["dom", "pair"]),
        };
        records.set(pk, merged);
      } else if (records.has(pk)) {
        var e = records.get(pk);
        e.username = un;
        e.verified = true;
        addSource(e, "pair");
      } else {
        records.set(pk, {
          id: pk,
          pk: pk,
          username: un,
          name: "",
          verified: true,
          sources: ["pair"],
        });
      }
    }
  }

  function addPkOnly(pk, source) {
    if (!/^\d{6,20}$/.test(pk)) return;
    if (records.has(pk)) {
      addSource(records.get(pk), source);
      return;
    }
    records.set(pk, {
      id: pk,
      pk: pk,
      username: null,
      name: "",
      verified: true,
      sources: [source],
    });
  }

  function applyUids(uids) {
    if (!uids || !uids.length) return;
    for (var i = 0; i < uids.length; i++) {
      addPkOnly(String(uids[i]), "network");
    }
  }

  function extractNameFromLink(a) {
    var t =
      a.getAttribute("aria-label") ||
      (a.textContent && a.textContent.trim()) ||
      "";
    if (t.length > 100) t = t.slice(0, 100);
    return t;
  }

  function parseProfileFromAnchor(a) {
    var href = a.getAttribute("href") || "";
    var m = href.match(/^\/@([A-Za-z0-9._]{1,64})(?:\/|$)/);
    if (!m) return null;
    var username = m[1];
    if (!username) return null;
    return {
      id: "@" + username,
      pk: null,
      username: username,
      name: extractNameFromLink(a) || "",
      verified: false,
      sources: ["dom"],
    };
  }

  function scanDomOnce() {
    var nodes = document.querySelectorAll(TH.profileAnchor);
    for (var i = 0; i < nodes.length; i++) {
      var rec = parseProfileFromAnchor(nodes[i]);
      if (!rec) continue;
      if (records.has(rec.id)) {
        var ex = records.get(rec.id);
        if (rec.name && !ex.name) ex.name = rec.name;
        addSource(ex, "dom");
      } else {
        records.set(rec.id, rec);
      }
    }
  }

  function findThreadsScrollRoot() {
    var main = document.querySelector('[role="main"]');
    if (main) {
      var st = window.getComputedStyle(main);
      if (st.overflowY === "auto" || st.overflowY === "scroll") {
        return main;
      }
      for (var c = 0; c < main.children.length; c++) {
        var ch = main.children[c];
        if (ch && ch.scrollHeight > window.innerHeight * 1.2) {
          return ch;
        }
      }
    }
    if (document.documentElement.scrollHeight > window.innerHeight) {
      return document.scrollingElement || document.documentElement;
    }
    return null;
  }

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function scrollStateHeight(root) {
    if (!root) return document.documentElement.scrollHeight;
    if (root === document.body || root === document.documentElement) {
      return document.documentElement.scrollHeight;
    }
    return root.scrollHeight;
  }

  function scrollStateTop(root) {
    if (!root) return window.scrollY;
    if (root === document.body || root === document.documentElement) {
      return window.scrollY;
    }
    return root.scrollTop;
  }

  function scrollByStep(root, step) {
    if (!root) {
      window.scrollBy(0, step);
    } else if (root === document.body || root === document.documentElement) {
      window.scrollBy({ top: step, left: 0, behavior: "auto" });
    } else {
      root.scrollBy({ top: step, left: 0, behavior: "auto" });
    }
  }

  async function runAutoScrollLoop(sid) {
    var step = 700;
    scrollStuck = 0;
    lastScrollHeight = 0;
    while (scrolling && scrollSession === sid) {
      var root = findThreadsScrollRoot();
      var newH = scrollStateHeight(root);
      if (newH === lastScrollHeight) scrollStuck += 1;
      else {
        scrollStuck = 0;
        lastScrollHeight = newH;
      }
      scrollByStep(root, step);
      await sleep(550);
      scanDomOnce();
      if (detectPageType() === "thread_post") scanThreadCommentsFromDom();
      schedulePersist();
      scheduleCommentPersist();
      if (scrollStuck >= 7) {
        if (scrolling) {
          try {
            chrome.runtime.sendMessage({
              type: "THREADS_SCROLL_DONE",
            });
          } catch (e) {}
        }
        scrolling = false;
        break;
      }
    }
  }

  function toPlain() {
    var out = [];
    records.forEach(function (v) {
      out.push(v);
    });
    out.sort(function (a, b) {
      return String(a.id).localeCompare(String(b.id), "en");
    });
    return out;
  }

  function schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      persistTimer = null;
      var payload = {
        v: 1,
        pageType: detectPageType(),
        href: location.href,
        updatedAt: Date.now(),
        records: toPlain(),
      };
      try {
        chrome.storage.local.set(
          (function () {
            var o = {};
            o[STORAGE_KEY] = payload;
            return o;
          })()
        );
      } catch (e) {}
    }, PERSIST_MS);
  }

  function mergeCommentersFromState(arr) {
    commenters.clear();
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (!r || !r.id) continue;
      var texts = Array.isArray(r.texts) ? r.texts.slice() : [];
      commenters.set(r.id, {
        pk: r.pk != null ? String(r.pk) : null,
        username: r.username != null ? String(r.username) : null,
        texts: texts,
      });
    }
  }

  function addCommentEntry(pk, username, text) {
    if (!text || !String(text).trim()) return;
    text = String(text).replace(/\s+/g, " ").trim().slice(0, 4000);
    var hasPk = pk && /^\d{6,20}$/.test(String(pk));
    var un = username ? cleanSlug(username) : null;

    function mergeTexts(dst, t0) {
      if (dst.texts.indexOf(t0) < 0) dst.texts.push(t0);
    }

    if (hasPk) {
      var pks = String(pk);
      if (un) {
        var skey = "@" + un;
        if (commenters.has(skey) && !commenters.has(pks)) {
          var moved = commenters.get(skey);
          commenters.delete(skey);
          moved.pk = pks;
          moved.username = un;
          mergeTexts(moved, text);
          commenters.set(pks, moved);
          return;
        }
      }
      if (!commenters.has(pks)) {
        commenters.set(pks, { pk: pks, username: un, texts: [text] });
        return;
      }
      var ex2 = commenters.get(pks);
      mergeTexts(ex2, text);
      if (un && !ex2.username) ex2.username = un;
    } else if (un) {
      var k = "@" + un;
      if (!commenters.has(k)) {
        commenters.set(k, { pk: null, username: un, texts: [text] });
        return;
      }
      var ex3 = commenters.get(k);
      mergeTexts(ex3, text);
    }
  }

  function applyCommentItemsFromNetwork(items) {
    if (!items || !items.length) return;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.text) continue;
      addCommentEntry(it.pk, it.username || null, it.text);
    }
  }

  function scanThreadCommentsFromDom() {
    if (detectPageType() !== "thread_post") return 0;
    var articles = document.querySelectorAll(
      'main [role="article"], [role="main"] [role="article"]'
    );
    if (articles.length < 1) {
      articles = document.querySelectorAll('article, [data-pressable-container]');
    }
    var n = 0;
    var start = articles.length > 1 ? 1 : 0;
    for (var a = start; a < articles.length; a++) {
      var ar = articles[a];
      if (!ar) continue;
      var link = ar.querySelector('a[href^="/@"]');
      if (!link) continue;
      var m = (link.getAttribute("href") || "").match(/^\/@([A-Za-z0-9._]{1,64})/);
      if (!m) continue;
      var un = m[1];
      var full = (ar.innerText || ar.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
      if (full.length < 2) continue;
      addCommentEntry(null, un, full);
      n += 1;
    }
    return n;
  }

  function commentersToPlain() {
    var out = [];
    commenters.forEach(function (v, k) {
      out.push({
        id: k,
        pk: v.pk,
        username: v.username,
        textCount: v.texts ? v.texts.length : 0,
        texts: (v.texts || []).slice(),
      });
    });
    out.sort(function (a, b) {
      return String(a.id).localeCompare(String(b.id), "en");
    });
    return out;
  }

  function scheduleCommentPersist() {
    if (persistCTimer) clearTimeout(persistCTimer);
    persistCTimer = setTimeout(function () {
      persistCTimer = null;
      var payload = {
        v: 1,
        pageType: detectPageType(),
        postHref: location.href,
        updatedAt: Date.now(),
        users: commentersToPlain(),
      };
      try {
        var o = {};
        o[COMMENT_STORE_KEY] = payload;
        chrome.storage.local.set(o);
      } catch (e) {}
    }, PERSIST_C_MS);
  }

  function loadState(cb) {
    try {
      chrome.storage.local.get([STORAGE_KEY, COMMENT_STORE_KEY], function (got) {
        var raw = got[STORAGE_KEY];
        if (raw && Array.isArray(raw.records)) {
          mergeRecordsFromState(raw.records);
        }
        var cr = got[COMMENT_STORE_KEY];
        if (cr && Array.isArray(cr.users)) {
          mergeCommentersFromState(cr.users);
        }
        if (cb) cb();
      });
    } catch (e) {
      if (cb) cb();
    }
  }

  async function runCommentScanWithScroll() {
    for (var i = 0; i < 7; i++) {
      scanThreadCommentsFromDom();
      var r0 = findThreadsScrollRoot();
      scrollByStep(r0, 520);
      await sleep(450);
    }
    scanThreadCommentsFromDom();
    scheduleCommentPersist();
  }

  window.addEventListener("message", function (e) {
    if (e.source !== window) return;
    var d = e.data;
    if (!d || d.type !== "THREADS_UID_INTERCEPTED") return;
    applyUids(d.uids);
    if (d.pairs && d.pairs.length) applyPairs(d.pairs);
    if (d.comments && d.comments.length) applyCommentItemsFromNetwork(d.comments);
    schedulePersist();
    scheduleCommentPersist();
  });

  try {
    chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
      if (!msg || !msg.type) return;
      if (msg.type === "THREADS_PING") {
        sendResponse({
          ok: true,
          pageType: detectPageType(),
          count: records.size,
        });
        return true;
      }
      if (msg.type === "THREADS_GET_PAGE_INFO") {
        sendResponse({
          pageType: detectPageType(),
          href: location.href,
          count: records.size,
          commenters: commenters.size,
        });
        return true;
      }
      if (msg.type === "THREADS_RUN_COMMENT_SCAN") {
        if (detectPageType() === "thread_post") {
          scanThreadCommentsFromDom();
          runCommentScanWithScroll();
        } else {
          scanDomOnce();
        }
        scheduleCommentPersist();
        sendResponse({ ok: true, commenters: commenters.size });
        return true;
      }
      if (msg.type === "THREADS_START_SCROLL") {
        if (!scrolling) {
          scrolling = true;
          scrollSession += 1;
          var sid = scrollSession;
          runAutoScrollLoop(sid);
        }
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "THREADS_STOP_SCROLL") {
        scrolling = false;
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "THREADS_RUN_DOM_SCAN") {
        scanDomOnce();
        if (detectPageType() === "thread_post") {
          scanThreadCommentsFromDom();
          scheduleCommentPersist();
        }
        schedulePersist();
        sendResponse({ ok: true, count: records.size });
        return true;
      }
      if (msg.type === "THREADS_CLEAR_ALL") {
        scrolling = false;
        records.clear();
        commenters.clear();
        try {
          chrome.storage.local.remove([STORAGE_KEY, COMMENT_STORE_KEY]);
        } catch (e) {}
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "THREADS_CLEAR_COMMENTS") {
        commenters.clear();
        try {
          var o2 = {};
          o2[COMMENT_STORE_KEY] = { v: 1, postHref: location.href, updatedAt: Date.now(), users: [] };
          chrome.storage.local.set(o2);
        } catch (e) {}
        sendResponse({ ok: true });
        return true;
      }
      return false;
    });
  } catch (e) {}

  loadState(function () {
    scanDomOnce();
    if (detectPageType() === "thread_post") scanThreadCommentsFromDom();
    schedulePersist();
    scheduleCommentPersist();
  });
})();
