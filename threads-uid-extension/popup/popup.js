/**
 * Popup: reads chrome.storage, drives content script, exports CSV/JSON.
 */
(function () {
  "use strict";

  var SK = "threadsExtractV1";
  var CKS = "threadsThreadCommentsV1";

  function byId(id) {
    return document.getElementById(id);
  }

  function isThreadsUrl(href) {
    if (!href) return false;
    return /https?:\/\/(www\.)?threads\.(net|com)(\/|$)/.test(href);
  }

  function applyI18n() {
    if (window.ThreadsI18n) {
      ThreadsI18n.applyDom(document);
      var loc = ThreadsI18n.getLocale();
      document.querySelectorAll(".loc").forEach(function (b) {
        var isActive = b.getAttribute("data-locale") === loc;
        b.classList.toggle("active", isActive);
        b.setAttribute("aria-pressed", isActive ? "true" : "false");
      });
    }
    var f = byId("filter");
    if (f && window.ThreadsI18n) f.placeholder = ThreadsI18n.t("filterPh");
    var fc = byId("filterComment");
    if (fc && window.ThreadsI18n) fc.placeholder = ThreadsI18n.t("phCommentKw");
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
    }, 2000);
  }

  function rowHtml(rec, q) {
    var id = (rec && rec.id) || "";
    var username = (rec && rec.username) || "—";
    var name = (rec && rec.name) || "—";
    var verified = rec && rec.verified ? "✓" : "—";
    var sources = (rec && rec.sources && rec.sources.join) ? rec.sources.join(", ") : "";
    if (window.ThreadsHighlight && q && q.trim()) {
      return (
        "<tr><td>" +
        ThreadsHighlight.highlightFilter(String(id), q) +
        "</td><td>" +
        ThreadsHighlight.highlightFilter(String(username), q) +
        "</td><td>" +
        ThreadsHighlight.highlightFilter(String(name), q) +
        "</td><td>" +
        esc(verified) +
        "</td><td class=\"cell-src\">" +
        ThreadsHighlight.highlightFilter(sources, q) +
        "</td></tr>"
      );
    }
    return (
      "<tr><td>" +
      esc(String(id)) +
      "</td><td>" +
      esc(String(username)) +
      "</td><td>" +
      esc(String(name)) +
      "</td><td>" +
      esc(verified) +
      "</td><td class=\"cell-src\">" +
      esc(sources) +
      "</td></tr>"
    );
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  var allRecords = [];
  var lastPageType = "";
  var commentUsers = [];
  var lastPostHref = "";

  function filterRecords(list, q) {
    if (!q || !q.trim()) return list.slice();
    var t = q.toLowerCase().trim();
    return list.filter(function (r) {
      var s =
        (r.id || "") +
        " " +
        (r.username || "") +
        " " +
        (r.name || "") +
        " " +
        (r.sources || []).join(" ");
      return s.toLowerCase().indexOf(t) >= 0;
    });
  }

  function filterCommentRows(list, q) {
    if (!q || !q.trim()) return list.slice();
    var t = q.toLowerCase().trim();
    return list.filter(function (u) {
      var s =
        (u.id || "") +
        " " +
        (u.pk || "") +
        " " +
        (u.username || "");
      (u.texts || []).forEach(function (x) {
        s += " " + (x || "");
      });
      return s.toLowerCase().indexOf(t) >= 0;
    });
  }

  function previewCombined(texts) {
    var j = (texts || []).join(" | ");
    if (j.length > 500) return j.slice(0, 500) + "…";
    return j;
  }

  function rowComment(u, q) {
    var id = (u && u.id) || "—";
    var pk = (u && (u.pk != null && u.pk !== "")) ? String(u.pk) : "—";
    var un = (u && u.username) || "—";
    var n = (u && u.texts && u.texts.length) || (u && u.textCount) || 0;
    var pr = previewCombined((u && u.texts) || []);
    if (q && q.trim() && window.ThreadsHighlight) {
      return (
        "<tr><td>" +
        ThreadsHighlight.highlightFilter(String(id), q) +
        "</td><td>" +
        ThreadsHighlight.highlightFilter(String(pk), q) +
        "</td><td>" +
        ThreadsHighlight.highlightFilter(String(un), q) +
        "</td><td>" +
        esc(String(n)) +
        "</td><td class=\"cell-txt\">" +
        ThreadsHighlight.highlightFilter(String(pr), q) +
        "</td></tr>"
      );
    }
    return (
      "<tr><td>" +
      esc(String(id)) +
      "</td><td>" +
      esc(String(pk)) +
      "</td><td>" +
      esc(String(un)) +
      "</td><td>" +
      esc(String(n)) +
      "</td><td class=\"cell-txt\">" +
      esc(String(pr)) +
      "</td></tr>"
    );
  }

  function renderComments() {
    var q = (byId("filterComment") && byId("filterComment").value) || "";
    var list = filterCommentRows(commentUsers, q);
    var tbody = byId("tbodyComments");
    var empty = byId("emptyComments");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (!list.length) {
      if (empty) empty.hidden = false;
    } else {
      if (empty) empty.hidden = true;
      var html = [];
      for (var i = 0; i < list.length; i++) {
        html.push(rowComment(list[i], q));
      }
      tbody.innerHTML = html.join("");
    }
    var mc = byId("metaComments");
    if (mc && window.ThreadsI18n) {
      mc.textContent = ThreadsI18n.t("count", { n: list.length });
    }
  }

  function render() {
    var q = (byId("filter") && byId("filter").value) || "";
    var list = filterRecords(allRecords, q);
    var tbody = byId("tbody");
    var empty = byId("empty");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (!list.length) {
      empty.hidden = false;
    } else {
      empty.hidden = true;
      var html = [];
      for (var i = 0; i < list.length; i++) {
        html.push(rowHtml(list[i], q));
      }
      tbody.innerHTML = html.join("");
    }
    var m = byId("meta");
    if (m && window.ThreadsI18n) {
      m.textContent =
        ThreadsI18n.t("count", { n: allRecords.length }) +
        " · " +
        ThreadsI18n.t("pageType", { t: lastPageType || "—" });
    }
  }

  function loadState() {
    try {
      chrome.storage.local.get([SK, CKS], function (got) {
        var p = got[SK];
        allRecords = (p && p.records) || [];
        lastPageType = (p && p.pageType) || "";
        var c = got[CKS];
        commentUsers = (c && c.users) || [];
        lastPostHref = (c && c.postHref) || "";
        if (p && p.href) {
          if (!isThreadsUrl(p.href)) {
            if (byId("ctxHint") && window.ThreadsI18n) {
              byId("ctxHint").textContent = ThreadsI18n.t("tabNeedThreads");
            }
          } else {
            if (byId("ctxHint")) byId("ctxHint").textContent = "";
          }
        }
        applyI18n();
        render();
        renderComments();
        pingTab();
      });
    } catch (e) {
      allRecords = [];
      commentUsers = [];
      render();
      renderComments();
    }
  }

  function pingTab() {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (!tabs || !tabs[0] || !isThreadsUrl(tabs[0].url)) {
          if (byId("ctxHint") && window.ThreadsI18n) {
            byId("ctxHint").textContent = ThreadsI18n.t("tabNeedThreads");
          }
          return;
        }
        if (byId("ctxHint")) byId("ctxHint").textContent = "";
        chrome.tabs.sendMessage(tabs[0].id, { type: "THREADS_GET_PAGE_INFO" }, function (r) {
          if (chrome.runtime.lastError) return;
          if (r) {
            lastPageType = r.pageType || lastPageType;
            render();
            renderComments();
          }
        });
      });
    } catch (e) {}
  }

  function sendToActiveTab(msg) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (!tabs || !tabs[0] || !isThreadsUrl(tabs[0].url)) {
        if (byId("ctxHint") && window.ThreadsI18n) {
          byId("ctxHint").textContent = ThreadsI18n.t("tabNeedThreads");
        }
        return;
      }
      chrome.tabs.sendMessage(tabs[0].id, msg, function () {
        if (chrome.runtime.lastError) {
          if (byId("ctxHint") && window.ThreadsI18n) {
            byId("ctxHint").textContent = ThreadsI18n.t("tabNeedThreads");
          }
        } else {
          if (byId("ctxHint")) byId("ctxHint").textContent = "";
        }
        setTimeout(loadState, 500);
        setTimeout(loadState, 3200);
      });
    });
  }

  function exportCsv() {
    var row = function (a) {
      return a
        .map(function (c) {
          return '"' + String(c).replace(/"/g, '""') + '"';
        })
        .join(",");
    };
    var lines = [
      row(["id", "pk", "username", "name", "verified", "sources"]),
    ];
    for (var i = 0; i < allRecords.length; i++) {
      var r = allRecords[i];
      lines.push(
        row([
          r.id || "",
          r.pk != null ? r.pk : r.id,
          r.username != null ? r.username : "",
          r.name || "",
          r.verified ? "true" : "false",
          (r.sources && r.sources.join) ? r.sources.join(";") : "",
        ])
      );
    }
    var bom = "\ufeff";
    download("threads-uid-" + Date.now() + ".csv", bom + lines.join("\n"), "text/csv;charset=utf-8");
  }

  function exportJson() {
    download(
      "threads-uid-" + Date.now() + ".json",
      JSON.stringify(
        { exportedAt: Date.now(), count: allRecords.length, records: allRecords },
        null,
        2
      ),
      "application/json"
    );
  }

  function clearAll() {
    allRecords = [];
    commentUsers = [];
    render();
    renderComments();
    try {
      chrome.storage.local.remove([SK, CKS], function () {
        try {
          chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            if (!tabs || !tabs[0] || !isThreadsUrl(tabs[0].url)) return;
            chrome.tabs.sendMessage(tabs[0].id, { type: "THREADS_CLEAR_ALL" });
          });
        } catch (e) {}
      });
    } catch (e) {}
  }

  function clearCommentsOnly() {
    commentUsers = [];
    renderComments();
    try {
      chrome.storage.local.remove(CKS, function () {
        try {
          chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            if (!tabs || !tabs[0] || !isThreadsUrl(tabs[0].url)) return;
            chrome.tabs.sendMessage(tabs[0].id, { type: "THREADS_CLEAR_COMMENTS" });
          });
        } catch (e) {}
      });
    } catch (e) {}
  }

  function exportCommentsCsv() {
    var row = function (a) {
      return a
        .map(function (c) {
          return '"' + String(c).replace(/"/g, '""') + '"';
        })
        .join(",");
    };
    var lines = [row(["id", "pk", "username", "text", "index"])];
    for (var i = 0; i < commentUsers.length; i++) {
      var u = commentUsers[i];
      var texts = (u && u.texts) || [];
      if (texts.length) {
        for (var j = 0; j < texts.length; j++) {
          lines.push(
            row([u.id || "", u.pk != null ? u.pk : "", u.username || "", texts[j], j + 1])
          );
        }
      } else {
        lines.push(row([u.id || "", u.pk != null ? u.pk : "", u.username || "", "", 0]));
      }
    }
    var bom = "\ufeff";
    download(
      "threads-comments-" + Date.now() + ".csv",
      bom + lines.join("\n"),
      "text/csv;charset=utf-8"
    );
  }

  function openStatsInTab() {
    try {
      var url = chrome.runtime.getURL("pages/stats/stats.html");
      chrome.tabs.create({ url: url, active: true });
    } catch (e) {}
  }

  document.addEventListener("DOMContentLoaded", function () {
    applyI18n();
    loadState();

    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== "local") return;
        if (changes[SK]) {
          var nv = changes[SK].newValue;
          if (nv && Array.isArray(nv.records)) {
            allRecords = nv.records;
            lastPageType = nv.pageType || lastPageType;
            render();
          }
        }
        if (changes[CKS]) {
          var cv = changes[CKS].newValue;
          if (cv && Array.isArray(cv.users)) {
            commentUsers = cv.users;
            lastPostHref = cv.postHref || lastPostHref;
            renderComments();
          }
        }
      });
    } catch (e) {}

    document.querySelectorAll(".loc").forEach(function (b) {
      b.addEventListener("click", function () {
        var loc = b.getAttribute("data-locale");
        if (loc && window.ThreadsI18n) {
          ThreadsI18n.setLocale(loc);
          applyI18n();
          render();
        }
      });
    });

    byId("filter").addEventListener("input", function () {
      render();
    });
    byId("filterComment").addEventListener("input", function () {
      renderComments();
    });
    byId("btnScan").addEventListener("click", function () {
      sendToActiveTab({ type: "THREADS_RUN_DOM_SCAN" });
    });
    byId("btnScroll").addEventListener("click", function () {
      sendToActiveTab({ type: "THREADS_START_SCROLL" });
    });
    byId("btnStop").addEventListener("click", function () {
      sendToActiveTab({ type: "THREADS_STOP_SCROLL" });
    });
    byId("btnClear").addEventListener("click", function () {
      clearAll();
    });
    byId("btnCsv").addEventListener("click", exportCsv);
    byId("btnJson").addEventListener("click", exportJson);
    byId("btnScanComments").addEventListener("click", function () {
      sendToActiveTab({ type: "THREADS_RUN_COMMENT_SCAN" });
    });
    byId("btnClearComments").addEventListener("click", function () {
      clearCommentsOnly();
    });
    byId("btnCsvComments").addEventListener("click", exportCommentsCsv);
    if (byId("btnOpenStats")) {
      byId("btnOpenStats").addEventListener("click", openStatsInTab);
    }
  });
})();
