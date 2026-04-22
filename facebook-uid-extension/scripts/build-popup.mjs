/**
 * One-shot: read legacy popup.js shape and emit modular popup.js + S/D renames.
 * Run: node scripts/build-popup.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const srcPath = path.join(root, "popup", "popup.js");
let s = fs.readFileSync(srcPath, "utf8");

if (s.includes('import { S } from "./js/state.js"')) {
  console.error(
    "popup/popup.js is already modular. To regenerate, restore popup/popup.js from git or from popup.legacy.js, then run again."
  );
  process.exit(1);
}

const liveIdx = s.indexOf("// ── Live update từ content script");
if (liveIdx === -1) throw new Error("Live update marker not found");
s = s.slice(liveIdx);

// Remove Quét mục tiêu DOM block + parseCommaList (now in dom.js + utils.js)
const qIdx = s.indexOf("// ── Quét mục tiêu ─");
const parseIdx = s.indexOf("function parseCommaList(raw)", qIdx);
const afterParse = s.indexOf("/** Chuẩn hoá URL bài Facebook", parseIdx);
if (qIdx === -1 || parseIdx === -1 || afterParse === -1) {
  throw new Error("Could not remove target/parseCommaList block");
}
s = s.slice(0, qIdx) + s.slice(afterParse);

// Remove local TARGET_PLACEHOLDER (in constants.js)
s = s.replace(
  /\n\/\/ Placeholder theo loại\nconst TARGET_PLACEHOLDER = \{[^}]+\};\n\n/,
  "\n"
);

// Remove duplicate sleep (import from utils)
s = s.replace(
  /\n\/\/ ── Helpers cho target scan ──[^\n]*\nfunction sleep\(ms\) \{ return new Promise\(r => setTimeout\(r, ms\)\); \}\n\n/,
  "\n// ── Helpers cho target scan ───────────────────────────────────────────────\n"
);

// Remove duplicate normalizeFilterText + filterPostCommentRowsByKeywords
s = s.replace(
  /\/\*\* Chỉ giữ BL có chứa[\s\S]*?function filterPostCommentRowsByKeywords\([^)]+\) \{[\s\S]*?\n\}\n\n/,
  ""
);

// Remove escHtml
s = s.replace(
  /function escHtml\(str\) \{[\s\S]*?^}\n\n/m,
  ""
);

// Remove downloadFile at EOF
s = s.replace(
  /function downloadFile\(content, filename, mime\) \{[\s\S]*?setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\);\n\}\n*$/,
  ""
);

// State: longest identifiers first
const statePairs = [
  ["lastActiveNegativeKeywordsComments", "S.lastActiveNegativeKeywordsComments"],
  ["lastActiveNegativeKeywordsPosts", "S.lastActiveNegativeKeywordsPosts"],
  ["lastActiveKeywordsComments", "S.lastActiveKeywordsComments"],
  ["lastActiveKeywordsPosts", "S.lastActiveKeywordsPosts"],
  ["lastPostCommentRows", "S.lastPostCommentRows"],
  ["lastKeywordCommentUids", "S.lastKeywordCommentUids"],
  ["lastKeywordPostLinks", "S.lastKeywordPostLinks"],
  ["scannedDbSnapshot", "S.scannedDbSnapshot"],
  ["scannedPersistTimer", "S.scannedPersistTimer"],
  ["lastScanContext", "S.lastScanContext"],
  ["lastStats", "S.lastStats"],
  ["reactionFilter", "S.reactionFilter"],
  ["currentTabId", "S.currentTabId"],
  ["myFacebookUid", "S.myFacebookUid"],
  ["tagTargetUid", "S.tagTargetUid"],
  ["customTags", "S.customTags"],
  ["userTags", "S.userTags"],
  ["selectedUids", "S.selectedUids"],
  ["activeTab", "S.activeTab"],
  ["isScrolling", "S.isScrolling"],
  ["pollTimer", "S.pollTimer"],
  ["filtered", "S.filtered"],
  ["allUsers", "S.allUsers"],
  ["tableSort", "S.tableSort"],
  ["locale", "S.locale"],
];

for (const [a, b] of statePairs) {
  s = s.replaceAll(new RegExp(`\\b${a}\\b`, "g"), b);
}

const domNames = [
  "autoScrollBtn", "scrollIcon", "scrollText", "scanBtn", "scanIcon", "scanText",
  "clearBtn", "exportCsvBtn", "exportJsonBtn", "exportAdsBtn", "exportTxtBtn",
  "copyAllBtn", "openProfilesBtn", "enrichBtn", "graphApiBtn", "saveBtn", "historyBtn",
  "statusEl", "progressWrap", "progressBar", "progressText", "statsBar", "reactionStats",
  "countBadge", "cntAll", "cntUid", "cntSlug", "cntTagged", "tableWrapper", "resultsBody",
  "guide", "pageInfo", "filterInput", "pageTypeBar", "pageTypeIcon", "pageTypeLabel",
  "scanMetaBar", "scanMetaText", "diagnosticsText", "selectAllBtn", "checkAllBox",
  "onlyNumericUidCb", "tagDropdown", "tagList", "tagInput", "tagAddBtn", "localeVi", "localeEn",
  "excludeSelfUidCb", "importJsonBtn", "importJsonInput", "hideScannedDupesCb",
  "clearScannedDbBtn", "viewScannedArchiveBtn", "scannedDbBadge",
  "mongoApiBaseInput", "mongoApiKeyInput", "syncMongoEnabledCb", "mongoSaveBtn", "mongoTestBtn",
  "keywordPostLinksPanel", "keywordPostLinksTitle", "keywordPostLinksList",
  "copyKeywordPostLinksBtn", "exportKeywordPostLinksTxtBtn",
  "keywordCommentUidsPanel", "keywordCommentUidsTitle", "keywordCommentUidsList",
  "copyKeywordCommentUidsBtn", "exportKeywordCommentUidsTxtBtn", "scanKeywordPostsBtn",
  "targetToggle", "targetArrow", "targetPanel", "targetType", "targetId", "targetPreview",
  "openTargetBtn", "keywordInputPosts", "postUrlCommentInput", "keywordInputComments",
  "negativeKeywordInputComments", "scanCommentByPostBtn", "scanCurrentPageCommentsBtn",
  "scanCurrentPageProgress", "keywordStatusPosts", "keywordStatusComments",
  "openDashboardBtn", "exportTeamTagsBtn", "importTeamTagsBtn", "importTeamTagsInput",
];

for (const name of domNames) {
  s = s.replaceAll(new RegExp(`\\b${name}\\b`, "g"), `D.${name}`);
}

const header = `/**
 * Popup main entry — orchestration, table render, and event wiring.
 * Feature slices: \`js/*.js\` (constants, state, DOM, i18n, Mongo sync, scanned DB, tags, utils).
 */
import {
  STORAGE_KEY,
  TAGS_KEY,
  SCANNED_UIDS_KEY,
  SCANNED_HIDE_PREF_KEY,
  MONGO_SYNC_KEY,
  DASHBOARD_SNAPSHOT_KEY,
  COMMENT_STATS_SNAPSHOT_KEY,
  TEAM_TAGS_SCHEMA,
  REACTION_EMOJI,
  PAGE_TYPE_INFO,
  PREDEFINED_TAGS,
  TARGET_PLACEHOLDER,
} from "./js/constants.js";
import { S } from "./js/state.js";
import { D } from "./js/dom.js";
import { t, pageTypeI18n } from "./js/i18n-t.js";
import { showStatus } from "./js/ui-status.js";
import {
  escHtml,
  downloadFile,
  parseCommaList,
  sleep,
  tagClass,
  filterPostCommentRowsByKeywords,
} from "./js/utils.js";
import {
  loadMongoSyncForm,
  saveMongoSyncForm,
  ensureMongoHostPermission,
  normalizeMongoApiBase,
} from "./js/mongo-api.js";
import {
  loadScannedDbSnapshot,
  refreshScannedDiskCountBadge,
  schedulePersistScannedFromResults,
} from "./js/scanned-db.js";
import { loadTags, saveTags } from "./js/tags.js";

async function clearScannedDatabase() {
  await chrome.storage.local.remove(SCANNED_UIDS_KEY);
  S.scannedDbSnapshot = {};
  await refreshScannedDiskCountBadge();
  renderAll();
  showStatus(t("scannedDbCleared"), "info");
}

`;

const out = header + s.trimStart() + "\n";
const backup = path.join(root, "popup.legacy.js");
if (!fs.existsSync(backup)) {
  fs.copyFileSync(path.join(root, "popup", "popup.js"), backup);
  console.log("Backed up to popup.legacy.js (first run only)");
}
fs.writeFileSync(path.join(root, "popup", "popup.js"), out);
console.log("Wrote popup/popup.js (" + out.split("\n").length + " lines)");
