/**
 * Safe HTML: escape text, wrap keyword matches in <strong class="kw-hit">.
 * Keywords compared as NFC + lowercase (same idea as content.js).
 */
(function (global) {
  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeSearchText(s) {
    try {
      return String(s).normalize("NFC").trim().toLowerCase();
    } catch {
      return String(s).trim().toLowerCase();
    }
  }

  /**
   * @param {string} text
   * @param {string[]} keywordsRaw
   * @returns {string} HTML safe for innerHTML
   */
  function highlightKeywordsInText(text, keywordsRaw) {
    const display = String(text ?? "").normalize("NFC");
    const arr = Array.isArray(keywordsRaw) ? keywordsRaw : [];
    const normKeywords = [...new Set(arr.map(normalizeSearchText).filter(Boolean))];
    if (!normKeywords.length) return escHtml(display);

    const lower = display.toLowerCase();
    const ranges = [];
    for (const nk of normKeywords) {
      if (!nk) continue;
      let from = 0;
      while (from <= lower.length) {
        const i = lower.indexOf(nk, from);
        if (i === -1) break;
        ranges.push([i, i + nk.length]);
        from = i + Math.max(nk.length, 1);
      }
    }
    if (!ranges.length) return escHtml(display);

    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of ranges) {
      if (e <= s) continue;
      if (!merged.length || s > merged[merged.length - 1][1]) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }

    let html = "";
    let pos = 0;
    for (const [s, e] of merged) {
      html += escHtml(display.slice(pos, s)) + '<strong class="kw-hit">' + escHtml(display.slice(s, e)) + "</strong>";
      pos = e;
    }
    html += escHtml(display.slice(pos));
    return html;
  }

  global.FB_UID_HIGHLIGHT = { highlightKeywordsInText, normalizeSearchText, escHtml };
})(typeof window !== "undefined" ? window : self);
