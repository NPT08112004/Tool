/**
 * interceptor.js — MAIN world, document_start
 * Hooks fetch; Threads uses fetch for GraphQL + REST. Parses bodies via __threadsUidJsonExtract.
 */
(function () {
  "use strict";

  var seenBatches = new Set();

  function isThreadsApiUrl(u) {
    if (!u) return false;
    return /threads\.(net|com)\/|i\.instagram\.com\//.test(String(u));
  }

  function getExtract() {
    return globalThis.__threadsUidJsonExtract;
  }

  function extractAndPost(text, source) {
    var ex = getExtract();
    if (!ex || !text || text.length < 10) return;

    var uids = ex.extractUidStringsFromJsonText(text) || [];
    var pairs = ex.extractPkUsernamePairs ? ex.extractPkUsernamePairs(text) || [] : [];
    var comments = ex.extractUserCommentsFromJsonText
      ? ex.extractUserCommentsFromJsonText(text) || []
      : [];

    if (!uids.length && !pairs.length && !comments.length) return;

    var uidsToSend = [];
    for (var i = 0; i < uids.length; i++) uidsToSend.push(uids[i]);

    var key = (
      uidsToSend.join(",") +
      "|" +
      JSON.stringify(pairs) +
      "|" +
      comments.length
    ).slice(0, 2000);
    if (seenBatches.has(key)) return;
    seenBatches.add(key);
    if (seenBatches.size > 2000) {
      seenBatches.clear();
    }

    window.postMessage(
      {
        type: "THREADS_UID_INTERCEPTED",
        uids: uidsToSend,
        pairs: pairs,
        comments: comments,
        source: source,
        ts: Date.now(),
      },
      "*"
    );
  }

  var MAX_BODY = 2_500_000;

  var _fetch = window.fetch;
  window.fetch = async function () {
    var res = await _fetch.apply(this, arguments);
    try {
      var u0 = arguments[0];
      var url =
        typeof u0 === "string"
          ? u0
          : u0 && u0.url
          ? u0.url
          : u0
          ? String(u0)
          : "";
      if (!isThreadsApiUrl(url)) return res;
      var ct = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
      if (ct && !/json|text\/plain|javascript/i.test(ct)) return res;
      var len = res.headers && res.headers.get && res.headers.get("content-length");
      if (len && Number(len) > MAX_BODY) return res;

      res
        .clone()
        .text()
        .then(function (text) {
          if (text.length > MAX_BODY) return;
          extractAndPost(text, "fetch");
        })
        .catch(function () {});
    } catch (_) {}
    return res;
  };
})();
