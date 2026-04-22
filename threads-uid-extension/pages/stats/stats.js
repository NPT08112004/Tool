/**
 * Trang thống kê Threads — layout & hành vi tương tự Facebook comment-stats.
 * Nguồn: chrome.storage threadsThreadCommentsV1 + threadsExtractV1 (strip UID).
 */
(function () {
  "use strict";

  var CKS = "threadsThreadCommentsV1";
  var SK = "threadsExtractV1";
  /** Lưu PK đã nhắn (toàn cục trong extension, local). */
  var MESSAGED_SK = "threadsMessagedUidsV1";
  var BACKUP_SCHEMA = "threadsMessagedUidsBackupV1";
  var backupStatusTimer = null;

  var state = {
    users: [],
    postHref: "",
    updatedAt: null,
    recordCount: 0,
    pageType: "",
    pageHref: "",
  };

  var allRows = [];
  /** @type {Record<string, { at: number }>} */
  var messagedPks = {};

  function readMessagedPks(raw) {
    if (!raw || typeof raw !== "object") return {};
    var p = raw.pks;
    if (!p || typeof p !== "object") return {};
    return p;
  }

  function isMessagedPk(pk) {
    var k = String(pk || "").trim();
    if (!k || k === "(unknown)") return false;
    return !!messagedPks[k];
  }

  function persistMessaged() {
    chrome.storage.local.set({ [MESSAGED_SK]: { v: 1, pks: messagedPks } });
  }

  function mergePksObjects(current, incoming) {
    var out = {};
    var k;
    for (k in current) {
      if (!Object.prototype.hasOwnProperty.call(current, k)) continue;
      var ck = String(k).trim();
      if (!ck) continue;
      var ca = current[k] && current[k].at != null ? Number(current[k].at) : 0;
      if (isNaN(ca)) ca = 0;
      out[ck] = { at: ca };
    }
    for (k in incoming) {
      if (!Object.prototype.hasOwnProperty.call(incoming, k)) continue;
      var ik = String(k).trim();
      if (!ik) continue;
      var na = incoming[k] && incoming[k].at != null ? Number(incoming[k].at) : Date.now();
      if (isNaN(na)) na = Date.now();
      var oa = out[ik] && out[ik].at != null ? Number(out[ik].at) : 0;
      if (isNaN(oa)) oa = 0;
      if (!out[ik] || na >= oa) out[ik] = { at: na };
    }
    return out;
  }

  function parseMessagedImportJson(text) {
    var data = JSON.parse(text);
    var pks = data.pks;
    if (!pks || typeof pks !== "object") {
      throw new Error("File JSON thiếu trường pks hợp lệ.");
    }
    var out = {};
    for (var k in pks) {
      if (!Object.prototype.hasOwnProperty.call(pks, k)) continue;
      var ik = String(k).trim();
      if (!ik) continue;
      var meta = pks[k];
      var at = meta && typeof meta === "object" && meta.at != null ? Number(meta.at) : Date.now();
      if (isNaN(at)) at = Date.now();
      out[ik] = { at: at };
    }
    return out;
  }

  function setBackupStatus(msg, isErr) {
    var el = document.getElementById("tsBackupStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("is-ok", !!msg && !isErr);
    el.classList.toggle("is-err", !!msg && !!isErr);
    if (!msg) {
      el.classList.remove("is-ok", "is-err");
      return;
    }
    if (backupStatusTimer) clearTimeout(backupStatusTimer);
    backupStatusTimer = setTimeout(function () {
      el.textContent = "";
      el.classList.remove("is-ok", "is-err");
      backupStatusTimer = null;
    }, 5000);
  }

  function exportMessagedJsonBackup() {
    var payload = {
      schema: BACKUP_SCHEMA,
      extension: "threads-uid-extension",
      v: 1,
      exportedAt: Date.now(),
      pks: messagedPks,
    };
    var json = JSON.stringify(payload, null, 2);
    downloadFile(json, "threads_da_nhan_" + Date.now() + ".json", "application/json;charset=utf-8");
    setBackupStatus("Đã tải file JSON (" + Object.keys(messagedPks).length + " PK).", false);
  }

  function applyMessagedImport(imported, mode) {
    if (mode === "replace") messagedPks = imported;
    else messagedPks = mergePksObjects(messagedPks, imported);
    persistMessaged();
    render(allRows);
  }

  function toggleMessagedPk(pk) {
    var k = String(pk || "").trim();
    if (!k || k === "(unknown)") return;
    if (messagedPks[k]) delete messagedPks[k];
    else messagedPks[k] = { at: Date.now() };
    persistMessaged();
    render(allRows);
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sourceFromQuery() {
    return new URLSearchParams(location.search || "").get("source") || "";
  }

  /** @param {Array} users từ threadsThreadCommentsV1 */
  function flattenRows(users) {
    var rows = [];
    if (!Array.isArray(users)) return rows;
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      if (!u) continue;
      var uid = u.pk != null && String(u.pk).trim() !== "" ? String(u.pk) : String(u.id || "");
      var name = u.username ? "@" + u.username : "—";
      var texts = Array.isArray(u.texts) ? u.texts : [];
      if (texts.length) {
        for (var j = 0; j < texts.length; j++) {
          var t = String(texts[j] || "").trim();
          if (!t) continue;
          rows.push({ uid: uid, name: name, commentText: t });
        }
      }
    }
    return rows;
  }

  function groupByUid(rows) {
    var order = [];
    var map = new Map();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var k = r.uid || "(unknown)";
      if (!map.has(k)) {
        map.set(k, { uid: r.uid, name: r.name, comments: [] });
        order.push(k);
      }
      var g = map.get(k);
      if (r.name && r.name !== "—" && (!g.name || g.name === "—")) g.name = r.name;
      g.comments.push(r.commentText);
    }
    var out = [];
    for (var o = 0; o < order.length; o++) {
      out.push(map.get(order[o]));
    }
    return out;
  }

  function rowMatchesFilter(r, q) {
    if (!q) return true;
    var hay = (r.uid + " " + r.name + " " + r.commentText).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function loadData() {
    var errEl = document.getElementById("tsError");
    var sub = document.getElementById("tsSubtitle");
    try {
      if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) {
        throw new Error("Chỉ mở trang này từ extension (chrome-extension://…).");
      }
      chrome.storage.local.get([CKS, SK, MESSAGED_SK], function (data) {
        if (chrome.runtime && chrome.runtime.lastError) {
          if (errEl) {
            errEl.textContent = chrome.runtime.lastError.message;
            errEl.classList.remove("hidden");
          }
          return;
        }
        if (errEl) {
          errEl.textContent = "";
          errEl.classList.add("hidden");
        }

        var c = data[CKS] || null;
        var p = data[SK] || null;
        messagedPks = readMessagedPks(data[MESSAGED_SK]);

        state.users = (c && c.users) || [];
        state.postHref = (c && c.postHref) || "";
        state.updatedAt = (c && c.updatedAt) || null;
        state.recordCount = p && Array.isArray(p.records) ? p.records.length : 0;
        state.pageType = (p && p.pageType) || "";
        state.pageHref = (p && p.href) || "";

        allRows = flattenRows(state.users);

        var src = sourceFromQuery();
        if (sub) {
          var parts = [];
          if (src === "scroll") {
            parts.push("Mở sau khi auto-scroll kết thúc.");
          }
          if (state.postHref) parts.push(state.postHref.split("?")[0]);
          if (state.updatedAt) {
            try {
              parts.push(new Date(state.updatedAt).toLocaleString("vi-VN"));
            } catch (e) {}
          }
          sub.textContent = parts.length ? parts.join(" · ") : "Dữ liệu từ bộ nhớ local (popup + quét bài).";
        }

        render(allRows);
      });
    } catch (e) {
      if (errEl) {
        errEl.textContent = String(e && e.message ? e.message : e);
        errEl.classList.remove("hidden");
      }
    }
  }

  function render(rows) {
    var q = (document.getElementById("tsFilter") && document.getElementById("tsFilter").value || "")
      .trim()
      .toLowerCase();
    var hideM = !!(document.getElementById("tsHideMessaged") && document.getElementById("tsHideMessaged").checked);
    var work = rows.slice();
    if (hideM) {
      work = work.filter(function (r) {
        return !isMessagedPk(r.uid);
      });
    }
    var filtered = q
      ? work.filter(function (r) {
          return rowMatchesFilter(r, q);
        })
      : work.slice();

    var emptyEl = document.getElementById("tsEmpty");
    var kpis = document.getElementById("tsKpis");
    var body = document.getElementById("tsBodyDetail");
    var grouped = document.getElementById("tsGrouped");
    var fc = document.getElementById("tsFilterCount");
    var metaBanner = document.getElementById("tsMetaBanner");
    var strip = document.getElementById("tsStrip");

    if (metaBanner) {
      metaBanner.classList.remove("hidden");
      var band =
        "<strong>Threads · local</strong> · " +
        rows.length +
        " dòng bình luận · " +
        new Set(rows.map(function (r) {
          return r.uid;
        })).size +
        " người (theo UID/PK)";
      if (state.postHref) {
        band += " · <strong>Bài:</strong> " + escHtml(state.postHref.split("?")[0].slice(0, 120));
      }
      metaBanner.innerHTML = band;
    }

    if (strip) {
      if (state.recordCount > 0 || state.pageHref) {
        strip.classList.remove("hidden");
        strip.innerHTML =
          "UID / @ đã quét (popup): <strong>" +
          state.recordCount +
          "</strong> mục" +
          (state.pageType ? " · Loại trang: <strong>" + escHtml(state.pageType) + "</strong>" : "") +
          (state.pageHref
            ? " · " + escHtml(String(state.pageHref).split("?")[0].slice(0, 80))
            : "");
      } else {
        strip.classList.add("hidden");
        strip.innerHTML = "";
      }
    }

    if (emptyEl) {
      emptyEl.classList.toggle("hidden", rows.length > 0);
    }

    if (fc) {
      if (rows.length && !work.length) {
        fc.textContent = "Không còn dòng (đã ẩn hết người đã nhắn?)";
      } else {
        fc.textContent = q ? filtered.length + " / " + work.length + " dòng" : work.length + " dòng";
      }
    }

    var uniq = new Set(rows.map(function (r) {
      return r.uid || "";
    }));
    var messagedInView = 0;
    uniq.forEach(function (uid) {
      if (uid && isMessagedPk(uid)) messagedInView++;
    });
    if (kpis) {
      kpis.innerHTML = "";
      var k1 = document.createElement("div");
      k1.className = "cs-kpi";
      k1.innerHTML =
        '<div class="cs-kpi-val">' + rows.length + "</div><div class=\"cs-kpi-lbl\">Bình luận</div>";
      var k2 = document.createElement("div");
      k2.className = "cs-kpi";
      k2.innerHTML =
        '<div class="cs-kpi-val">' + uniq.size + "</div><div class=\"cs-kpi-lbl\">Người khác nhau</div>";
      var k3 = document.createElement("div");
      k3.className = "cs-kpi";
      k3.innerHTML =
        '<div class="cs-kpi-val">' +
        state.recordCount +
        "</div><div class=\"cs-kpi-lbl\">Mục UID (popup)</div>";
      var k4 = document.createElement("div");
      k4.className = "cs-kpi";
      k4.innerHTML =
        '<div class="cs-kpi-val">' +
        messagedInView +
        "</div><div class=\"cs-kpi-lbl\">Đã nhắn (trong bài)</div>";
      kpis.append(k1, k2, k3, k4);
    }

    if (!body) return;
    body.replaceChildren();
    var frag = document.createDocumentFragment();
    for (var i = 0; i < filtered.length; i++) {
      var r = filtered[i];
      var tr = document.createElement("tr");
      var done = isMessagedPk(r.uid);
      if (done) tr.classList.add("ts-row-messaged");
      var btnLabel = done ? "Đã nhắn · bỏ dấu" : "Đánh dấu đã nhắn";
      var pkAttr = escHtml(String(r.uid || "").replace(/"/g, "&quot;"));
      tr.innerHTML =
        "<td>" +
        (i + 1) +
        "</td><td class=\"uid-mono\">" +
        escHtml(r.uid) +
        "</td><td>" +
        escHtml(r.name) +
        "</td><td class=\"cs-cell-comment\">" +
        escHtml(r.commentText) +
        '</td><td class="ts-col-msg"><button type="button" class="btn btn-sm ts-msg-toggle' +
        (done ? " is-done" : "") +
        '" data-pk="' +
        pkAttr +
        '">' +
        btnLabel +
        "</button></td>";
      frag.appendChild(tr);
    }
    body.appendChild(frag);

    if (grouped) {
      grouped.replaceChildren();
      var groups = groupByUid(work);
      var fragG = document.createDocumentFragment();
      for (var g = 0; g < groups.length; g++) {
        var item = groups[g];
        if (q) {
          var headMatch = (item.uid + " " + item.name).toLowerCase().indexOf(q) >= 0;
          var anyC = false;
          for (var c = 0; c < item.comments.length; c++) {
            if (item.comments[c].toLowerCase().indexOf(q) >= 0) {
              anyC = true;
              break;
            }
          }
          if (!headMatch && !anyC) continue;
        }
        var card = document.createElement("div");
        card.className = "cs-uid-card";
        var gDone = isMessagedPk(item.uid);
        if (gDone) card.classList.add("ts-card-messaged");
        var gBtnLabel = gDone ? "Đã nhắn · bỏ dấu" : "Đánh dấu đã nhắn";
        var gPkAttr = escHtml(String(item.uid || "").replace(/"/g, "&quot;"));
        var head = document.createElement("div");
        head.className = "cs-uid-head";
        head.innerHTML =
          '<span class="cs-uid-mono">' +
          escHtml(item.uid) +
          "</span><span class=\"cs-uid-name\">" +
          escHtml(item.name || "—") +
          '</span><span class="cs-uid-count">' +
          item.comments.length +
          " bình luận</span>" +
          '<button type="button" class="btn btn-sm ts-msg-toggle' +
          (gDone ? " is-done" : "") +
          '" data-pk="' +
          gPkAttr +
          '">' +
          gBtnLabel +
          "</button>";
        var ul = document.createElement("ul");
        ul.className = "cs-uid-comments";
        for (var ci = 0; ci < item.comments.length; ci++) {
          var ctext = item.comments[ci];
          if (q && (item.uid + " " + item.name + " " + ctext).toLowerCase().indexOf(q) < 0) {
            if (
              (item.uid + " " + item.name).toLowerCase().indexOf(q) < 0 &&
              ctext.toLowerCase().indexOf(q) < 0
            ) {
              continue;
            }
          }
          var li = document.createElement("li");
          li.textContent = ctext;
          ul.appendChild(li);
        }
        card.append(head, ul);
        fragG.appendChild(card);
      }
      grouped.appendChild(fragG);
    }
  }

  function downloadFile(content, filename, mime) {
    var blob = new Blob([content], { type: mime });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
    }, 2000);
  }

  function exportCsv() {
    if (!allRows.length) return;
    var bom = "\ufeff";
    var header = "STT,UID,Tên,Nội dung bình luận,Da_nhan";
    var lines = allRows.map(function (r, i) {
      var uid = String(r.uid).replace(/"/g, '""');
      var name = String(r.name).replace(/"/g, '""');
      var ct = String(r.commentText).replace(/"/g, '""');
      var dn = isMessagedPk(r.uid) ? "1" : "0";
      return (i + 1) + ',"' + uid + '","' + name + '","' + ct + '","' + dn + '"';
    });
    downloadFile(bom + [header].concat(lines).join("\n"), "threads_comment_stats_" + Date.now() + ".csv", "text/csv;charset=utf-8");
  }

  async function copyTsv() {
    if (!allRows.length) return;
    var text = allRows
      .map(function (r) {
        return [r.uid, r.name, r.commentText, isMessagedPk(r.uid) ? "1" : "0"].join("\t");
      })
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      var btn = document.getElementById("tsCopyTsv");
      var o = btn && btn.textContent;
      if (btn) btn.textContent = "Đã copy!";
      setTimeout(function () {
        if (btn) btn.textContent = o || "Copy TSV";
      }, 1500);
    } catch (e) {}
  }

  document.getElementById("tsReload") && document.getElementById("tsReload").addEventListener("click", loadData);
  document.getElementById("tsExportCsv") && document.getElementById("tsExportCsv").addEventListener("click", exportCsv);
  document.getElementById("tsCopyTsv") && document.getElementById("tsCopyTsv").addEventListener("click", copyTsv);
  document.getElementById("tsFilter") && document.getElementById("tsFilter").addEventListener("input", function () {
    render(allRows);
  });
  document.getElementById("tsHideMessaged") &&
    document.getElementById("tsHideMessaged").addEventListener("change", function () {
      render(allRows);
    });
  document.getElementById("tsClearMessaged") &&
    document.getElementById("tsClearMessaged").addEventListener("click", function () {
      var n = Object.keys(messagedPks).length;
      if (!n) return;
      if (!confirm("Xóa toàn bộ đánh dấu \"đã nhắn\" (" + n + " PK)?")) return;
      messagedPks = {};
      persistMessaged();
      render(allRows);
    });

  document.getElementById("tsBodyDetail") &&
    document.getElementById("tsBodyDetail").addEventListener("click", function (e) {
      var btn = e.target && e.target.closest && e.target.closest(".ts-msg-toggle");
      if (!btn) return;
      var pk = btn.getAttribute("data-pk");
      if (pk) toggleMessagedPk(pk);
    });
  document.getElementById("tsGrouped") &&
    document.getElementById("tsGrouped").addEventListener("click", function (e) {
      var btn = e.target && e.target.closest && e.target.closest(".ts-msg-toggle");
      if (!btn) return;
      var pk = btn.getAttribute("data-pk");
      if (pk) toggleMessagedPk(pk);
    });

  (function setupMessagedBackupUi() {
    var fileEl = document.getElementById("tsImportMessagedFile");
    var mode = "merge";

    document.getElementById("tsExportMessagedJson") &&
      document.getElementById("tsExportMessagedJson").addEventListener("click", function () {
        exportMessagedJsonBackup();
      });

    function openImport(nextMode) {
      mode = nextMode;
      if (fileEl) {
        fileEl.value = "";
        fileEl.click();
      }
    }

    document.getElementById("tsImportMessagedMerge") &&
      document.getElementById("tsImportMessagedMerge").addEventListener("click", function () {
        openImport("merge");
      });
    document.getElementById("tsImportMessagedReplace") &&
      document.getElementById("tsImportMessagedReplace").addEventListener("click", function () {
        openImport("replace");
      });

    if (!fileEl) return;
    fileEl.addEventListener("change", function () {
      var f = fileEl.files && fileEl.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = parseMessagedImportJson(String(reader.result || ""));
          var n = Object.keys(imported).length;
          if (mode === "merge" && n === 0) {
            setBackupStatus("File không chứa PK nào — không thay đổi.", true);
            return;
          }
          if (mode === "replace") {
            if (n === 0) {
              if (!confirm("File không có PK nào. Thay thế danh sách hiện tại bằng rỗng?")) return;
            } else if (!confirm("Thay thế toàn bộ danh sách đã nhắn bằng " + n + " PK từ file?")) {
              return;
            }
          } else if (!confirm("Gộp " + n + " PK từ file vào danh sách hiện tại?")) {
            return;
          }
          applyMessagedImport(imported, mode);
          setBackupStatus(
            mode === "merge" ? "Đã gộp xong. Tổng " + Object.keys(messagedPks).length + " PK." : "Đã thay thế. " + n + " PK.",
            false
          );
        } catch (e) {
          setBackupStatus(String((e && e.message) || e), true);
        }
      };
      reader.onerror = function () {
        setBackupStatus("Không đọc được file.", true);
      };
      reader.readAsText(f, "utf-8");
    });
  })();

  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      if (changes[CKS] || changes[SK]) loadData();
      else if (changes[MESSAGED_SK]) {
        messagedPks = readMessagedPks(changes[MESSAGED_SK].newValue);
        render(allRows);
      }
    });
  }

  loadData();
})();
