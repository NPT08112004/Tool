/**
 * interceptor.js — chạy trong MAIN world (document_start)
 * Chặn fetch + XHR của Facebook → lấy UID từ JSON response
 * Gửi về content.js qua window.postMessage
 *
 * Logic trích xuất: uid-json-extract.js (regex + Relay id, số không quote…)
 */
(function () {
  'use strict';

  var FB_URL_RE = /facebook\.com|fbcdn\.net/;

  /** UID đã bắt trong phiên này (tránh spam message giữa nhiều response) */
  var seen = new Set();

  function extractUIDs(text, source) {
    if (!text || text.length < 10) return;

    var extract = globalThis.__fbUidJsonExtract && globalThis.__fbUidJsonExtract.extractUidStringsFromJsonText;
    if (!extract) return;

    var candidates = extract(text);
    if (!candidates || !candidates.length) return;

    var uids = [];
    for (var i = 0; i < candidates.length; i++) {
      var uid = candidates[i];
      if (!seen.has(uid)) {
        seen.add(uid);
        uids.push(uid);
      }
    }

    if (uids.length > 0) {
      window.postMessage({
        type: 'FB_UID_INTERCEPTED',
        uids: uids,
        source: source,
        ts: Date.now(),
      }, '*');
    }
  }

  var MAX_BODY_CHARS = 2_500_000;

  var _fetch = window.fetch;
  window.fetch = async function () {
    var args = arguments;
    var res = await _fetch.apply(this, args);

    try {
      var url = typeof args[0] === 'string'
        ? args[0]
        : (args[0] && args[0].url ? args[0].url : '');

      if (!FB_URL_RE.test(url)) return res;

      var ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
      if (ct && !/json|text\/plain|javascript/i.test(ct)) return res;

      var len = res.headers && res.headers.get && res.headers.get('content-length');
      if (len && Number(len) > MAX_BODY_CHARS) return res;

      res.clone().text().then(function (text) {
        if (text.length > MAX_BODY_CHARS) return;
        extractUIDs(text, 'fetch');
      }).catch(function () {});
    } catch (_) {}

    return res;
  };

  var _xhrOpen = XMLHttpRequest.prototype.open;
  var _xhrSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    this._fbUrl = url || '';
    return _xhrOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    var self = this;
    if (FB_URL_RE.test(self._fbUrl)) {
      self.addEventListener('load', function () {
        try {
          var text = self.responseText;
          if (!text || text.length > MAX_BODY_CHARS) return;
          extractUIDs(text, 'xhr');
        } catch (_) {}
      });
    }
    return _xhrSend.apply(this, arguments);
  };

})();
