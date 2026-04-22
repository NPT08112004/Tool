/**
 * Keyword highlight in text (filter helper). NFC + casefold not required for MVP.
 */
(function (global) {
  "use strict";

  function esc(s) {
    if (!s) return "";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * @param {string} text
   * @param {string} q space-separated tokens; all must match (AND)
   * @returns {string} safe HTML
   */
  function highlightFilter(text, q) {
    var plain = String(text || "");
    if (!q || !q.trim()) return esc(plain);
    var parts = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return esc(plain);
    var low = plain.toLowerCase();
    for (var i = 0; i < parts.length; i++) {
      if (low.indexOf(parts[i]) < 0) return esc(plain);
    }
    return '<mark class="hl-match">' + esc(plain) + "</mark>";
  }

  global.ThreadsHighlight = { highlightFilter, esc };
})(typeof self !== "undefined" ? self : this);
