/**
 * uid-json-extract.js — MAIN world, document_start (before interceptor.js)
 * Threads/Instagram JSON: focus on "pk" and related *_pk fields, plus Relay global ids.
 */
(function (global) {
  "use strict";

  var TH_FIELD_NAMES = [
    "pk",
    "id",
    "owner_pk",
    "user_pk",
    "original_author_pk",
    "viewer_pk",
    "thread_owner_pk",
  ];

  function uniq(arr) {
    var s = new Set();
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (s.has(arr[i])) continue;
      s.add(arr[i]);
      out.push(arr[i]);
    }
    return out;
  }
  TH_FIELD_NAMES = uniq(TH_FIELD_NAMES);

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  var STRING_FIELD_RE = (function () {
    var keys = TH_FIELD_NAMES.map(function (n) {
      return '"' + escapeRegex(n) + '"';
    });
    return new RegExp(
      "(?:" + keys.join("|") + ")\\s*:\\s*\"(\\d{6,20})\"",
      "g"
    );
  })();

  var NUMERIC_FIELD_RE = (function () {
    var keys = TH_FIELD_NAMES.map(function (n) {
      return '"' + escapeRegex(n) + '"';
    });
    return new RegExp(
      "(?:" + keys.join("|") + ")\\s*:\\s*(\\d{6,20})(?=\\s*[,}\\]])",
      "g"
    );
  })();

  /** Any "pk" key with quoted digits (broad pass). */
  var PK_BROAD_RE = /"pk"\s*:\s*"(\d{6,20})"/g;

  var TYPED_GLOBAL_RE = /"(?:id|user_id|pk)"\s*:\s*"(?:User|Profile|IXUser|XDTUser|ProfileUser):(\d{6,20})"/gi;

  var RELAY_CANDIDATE_RE = /"id"\s*:\s*"([^"]{8,200})"/g;

  function isLikelyNumericEntityId(uid) {
    return /^\d{6,20}$/.test(uid);
  }

  function tryDecodeRelayGlobalId(idStr) {
    if (!idStr || idStr.length < 8) return null;
    if (/^\d+$/.test(idStr)) return null;
    if (!/^[A-Za-z0-9+/=_-]+$/.test(idStr)) return null;
    try {
      var normalized = idStr.replace(/-/g, "+").replace(/_/g, "/");
      var mod4 = normalized.length % 4;
      if (mod4 === 1) return null;
      if (mod4 === 2) normalized += "==";
      else if (mod4 === 3) normalized += "=";
      var dec = atob(normalized);
      var m = /^(?:User|IXUser|Profile|ProfileUser|XDTUser):(\d{6,20})$/.exec(
        dec
      );
      return m ? m[1] : null;
    } catch (e) {
      return null;
    }
  }

  function stripTransportPrefix(raw) {
    var t = raw;
    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    t = t.trimStart();
    if (t.startsWith("for (;;);")) t = t.slice(9).trimStart();
    else if (t.startsWith("while(1);")) t = t.slice(9).trimStart();
    return t;
  }

  function walkParsedJson(root, seenSet, outArr) {
    if (!root || typeof root !== "object") return;
    var stack = [root];
    var iters = 0;
    while (stack.length && ++iters < 100000) {
      var node = stack.pop();
      if (Array.isArray(node)) {
        var lim = Math.min(node.length, 2000);
        for (var ai = 0; ai < lim; ai++) {
          if (node[ai] && typeof node[ai] === "object") stack.push(node[ai]);
        }
        continue;
      }
      var keys = Object.keys(node);
      for (var ki = 0; ki < keys.length; ki++) {
        var k = keys[ki];
        var v = node[k];
        if (k === "pk" || (k.length > 3 && k.slice(-3) === "_pk")) {
          var sv = typeof v === "string" ? v : (typeof v === "number" ? String(Math.floor(v)) : null);
          if (sv && isLikelyNumericEntityId(sv) && !seenSet.has(sv)) {
            seenSet.add(sv);
            outArr.push(sv);
          }
        } else if (k === "id" && (typeof v === "string" || typeof v === "number")) {
          var sid = String(v);
          if (isLikelyNumericEntityId(sid) && !seenSet.has(sid)) {
            seenSet.add(sid);
            outArr.push(sid);
          }
        }
        if (v && typeof v === "object") stack.push(v);
      }
    }
  }

  /**
   * @param {string} text
   * @returns {string[]}
   */
  function extractUidStringsFromJsonText(text) {
    if (!text || text.length < 8) return [];

    var t = stripTransportPrefix(text);
    var first = t.trimStart()[0];
    if (first !== "{" && first !== "[") return [];

    var seen = new Set();
    var out = [];

    function add(uid) {
      if (!uid || !isLikelyNumericEntityId(uid)) return;
      if (seen.has(uid)) return;
      seen.add(uid);
      out.push(uid);
    }

    var m;
    STRING_FIELD_RE.lastIndex = 0;
    while ((m = STRING_FIELD_RE.exec(t)) !== null) {
      add(m[1]);
    }
    NUMERIC_FIELD_RE.lastIndex = 0;
    while ((m = NUMERIC_FIELD_RE.exec(t)) !== null) {
      add(m[1]);
    }
    PK_BROAD_RE.lastIndex = 0;
    while ((m = PK_BROAD_RE.exec(t)) !== null) {
      add(m[1]);
    }
    TYPED_GLOBAL_RE.lastIndex = 0;
    while ((m = TYPED_GLOBAL_RE.exec(t)) !== null) {
      add(m[1]);
    }
    RELAY_CANDIDATE_RE.lastIndex = 0;
    while ((m = RELAY_CANDIDATE_RE.exec(t)) !== null) {
      var relay = tryDecodeRelayGlobalId(m[1]);
      if (relay) add(relay);
    }

    if (t.length < 400000) {
      try {
        var parsed = JSON.parse(t);
        walkParsedJson(parsed, seen, out);
      } catch (_) {}
    }

    return out;
  }

  /**
   * Heuristic: pk and username in same response window (improves @slug → pk merge).
   * @param {string} text
   * @returns {{ pk: string, username: string }[]}
   */
  function extractPkUsernamePairs(text) {
    if (!text || text.length < 20) return [];
    var out = [];
    var seen = new Set();
    var re =
      /"pk"\s*:\s*"(\d{6,20})"[\s\S]{0,1200}?"username"\s*:\s*"([^"\\]+)"/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var key = m[1] + ":" + m[2].toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ pk: m[1], username: m[2] });
    }
    re = /"username"\s*:\s*"([^"\\]+)"[\s\S]{0,1200}?"pk"\s*:\s*"(\d{6,20})"/g;
    while ((m = re.exec(text)) !== null) {
      var key2 = m[2] + ":" + m[1].toLowerCase();
      if (seen.has(key2)) continue;
      seen.add(key2);
      out.push({ pk: m[2], username: m[1] });
    }
    return out;
  }

  /**
   * JSON walk: tìm cặp { user: {pk,…}, text } thường thấy trong response comment/reply Threads/IG.
   * @param {string} text
   * @returns {{ pk: string, username: string, text: string }[]}
   */
  function extractUserCommentsFromJsonText(text) {
    if (!text || text.length < 20) return [];
    var t = text;
    var first = t.trimStart()[0];
    if (first !== "{" && first !== "[") return [];
    if (t.length > 1_200_000) return [];

    var out = [];
    var seen = new Set();

    function add(pk, un, body) {
      if (!body || !String(body).trim()) return;
      if (!/^\d{6,20}$/.test(String(pk))) return;
      var key = String(pk) + "\n" + String(body).slice(0, 200);
      if (seen.has(key)) return;
      seen.add(key);
      if (out.length > 500) return;
      out.push({
        pk: String(pk),
        username: (un && String(un)) || "",
        text: String(body).replace(/\s+/g, " ").trim().slice(0, 4000),
      });
    }

    function isUserish(o) {
      if (!o || typeof o !== "object") return null;
      var pk = o.pk;
      if (pk == null) return null;
      var s = String(pk);
      if (!/^\d{6,20}$/.test(s)) return null;
      return {
        pk: s,
        username: o.username != null ? String(o.username) : "",
      };
    }

    function walk(node, d) {
      if (d > 14 || out.length >= 500) return;
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) walk(node[i], d + 1);
        return;
      }

      var u = node.user;
      if (!u) u = node.sender;
      if (!u) u = node.author;
      var info = isUserish(u);
      if (info) {
        var body =
          (typeof node.text === "string" && node.text) ||
          (typeof node.body === "string" && node.body) ||
          (typeof node.comment_text === "string" && node.comment_text) ||
          "";
        if (body) add(info.pk, info.username, body);
      }

      for (var k in node) {
        if (Object.prototype.hasOwnProperty.call(node, k)) {
          var v = node[k];
          if (v && typeof v === "object") walk(v, d + 1);
        }
      }
    }

    try {
      var parsed = JSON.parse(t);
      walk(parsed, 0);
    } catch (e) {
      return out;
    }
    return out;
  }

  global.__threadsUidJsonExtract = {
    extractUidStringsFromJsonText: extractUidStringsFromJsonText,
    extractPkUsernamePairs: extractPkUsernamePairs,
    extractUserCommentsFromJsonText: extractUserCommentsFromJsonText,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
