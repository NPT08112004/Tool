/**
 * VI / EN strings for the Threads extension popup.
 */
(function (global) {
  "use strict";

  var LOCALE_KEY = "threadsUiLocale";
  var DEFAULT = "vi";

  var S = {
    vi: {
      title: "Threads UID",
      tagline: "Lấy pk từ API + @username từ DOM (read-only, local).",
      tabNeedThreads: "Mở tab threads.net rồi bấm làm tươi.",
      btnScanDom: "Quét @ trên trang",
      btnScroll: "Bắt đầu auto-scroll",
      btnStop: "Dừng scroll",
      btnClear: "Xóa danh sách",
      btnExportCsv: "CSV",
      btnExportJson: "JSON",
      filterPh: "Lọc: pk, @, tên…",
      colId: "ID / PK",
      colUser: "Username",
      colName: "Tên (DOM)",
      colVerified: "Có PK",
      colSources: "Nguồn",
      empty: "Chưa có bản ghi. Lướt feed hoặc mở profile; pk sẽ đến từ mạng.",
      count: "Số mục: {n}",
      pageType: "Trang: {t}",
      sectionComments: "Bình luận trong bài (thread)",
      subComments:
        "Gộp từ JSON mạng + quét DOM. Mở trang bài (URL có /post/) rồi bấm quét.",
      phCommentKw: "Lọc theo từ khóa (trong nội dung BL)…",
      btnScanComments: "Quét bình luận (cuộn + DOM)",
      btnClearComments: "Xóa bảng BL",
      btnExportCommentCsv: "CSV bình luận",
      colIdShort: "ID",
      colPk: "PK",
      colSnips: "Số đoạn",
      colTextPreview: "Nội dung (gộp)",
      emptyComments: "Chưa có bình luận. Ở trang bài, bấm quét hoặc lướt để API tải reply.",
      btnOpenStats: "Thống kê (tab mới)",
    },
    en: {
      title: "Threads UID",
      tagline: "pk from network + @handles from DOM (read-only, local).",
      tabNeedThreads: "Open a threads.net tab, then refresh.",
      btnScanDom: "Scan @ on page",
      btnScroll: "Start auto-scroll",
      btnStop: "Stop scroll",
      btnClear: "Clear list",
      btnExportCsv: "CSV",
      btnExportJson: "JSON",
      filterPh: "Filter: pk, @, name…",
      colId: "ID / PK",
      colUser: "Username",
      colName: "Name (DOM)",
      colVerified: "Has PK",
      colSources: "Sources",
      empty: "No records yet. Browse feed or a profile; pks come from network.",
      count: "Rows: {n}",
      pageType: "Page: {t}",
      sectionComments: "Comments in this thread",
      subComments:
        "From network JSON + DOM. Open a post page (/post/) then run scan.",
      phCommentKw: "Filter by keyword (in comment text)…",
      btnScanComments: "Scan comments (scroll + DOM)",
      btnClearComments: "Clear comment table",
      btnExportCommentCsv: "Comment CSV",
      colIdShort: "ID",
      colPk: "PK",
      colSnips: "Snippets",
      colTextPreview: "Combined text",
      emptyComments: "No comments yet. On a post, scan or scroll so replies load.",
      btnOpenStats: "Stats (new tab)",
    },
  };

  function getLocale() {
    try {
      return localStorage.getItem(LOCALE_KEY) || DEFAULT;
    } catch (e) {
      return DEFAULT;
    }
  }

  function setLocale(loc) {
    if (S[loc]) {
      try {
        localStorage.setItem(LOCALE_KEY, loc);
      } catch (e) {}
    }
  }

  function t(key, rep) {
    var loc = getLocale();
    var bag = S[loc] || S[DEFAULT];
    var s = bag[key] != null ? bag[key] : key;
    if (rep && typeof s === "string") {
      s = s.replace(/\{(\w+)\}/g, function (_, a) {
        return rep[a] != null ? String(rep[a]) : "";
      });
    }
    return s;
  }

  function applyDom(root) {
    if (!root) return;
    var w = root.querySelectorAll("[data-i18n]");
    for (var i = 0; i < w.length; i++) {
      var el = w[i];
      var k = el.getAttribute("data-i18n");
      if (k) el.textContent = t(k);
    }
  }

  global.ThreadsI18n = { t, getLocale, setLocale, applyDom, LOCALE_KEY };
})(typeof self !== "undefined" ? self : this);
