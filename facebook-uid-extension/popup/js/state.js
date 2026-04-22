/** @module Mutable popup state (one namespace to avoid 20+ `let` globals). */

/**
 * @typedef {Object} ScanContext
 * @property {string} url
 * @property {string} title
 * @property {string} pageType
 * @property {string} pageContext
 * @property {string} keywordScanMode
 * @property {unknown} scanMeta
 */

export const S = {
  /** @type {"vi"|"en"} */
  locale: "vi",
  myFacebookUid: null,
  tableSort: { key: null, dir: "asc" },

  allUsers: /** @type {unknown[]} */ ([]),
  filtered: /** @type {unknown[]} */ ([]),
  activeTab: "all",
  isScrolling: false,
  currentTabId: /** @type {number|null} */ (null),
  pollTimer: /** @type {ReturnType<typeof setInterval>|null} */ (null),
  reactionFilter: /** @type {string|null} */ (null),
  selectedUids: new Set(),
  tagTargetUid: /** @type {string|null} */ (null),
  userTags: /** @type {Record<string, string[]>} */ ({}),
  customTags: /** @type {string[]} */ ([]),
  lastStats: /** @type {Record<string, number>} */ ({}),
  lastScanContext: /** @type {ScanContext} */ ({
    url: "",
    title: "",
    pageType: "",
    pageContext: "",
    keywordScanMode: "",
    scanMeta: null,
  }),
  lastActiveKeywordsPosts: /** @type {string[]} */ ([]),
  lastActiveNegativeKeywordsPosts: /** @type {string[]} */ ([]),
  lastActiveKeywordsComments: /** @type {string[]} */ ([]),
  lastActiveNegativeKeywordsComments: /** @type {string[]} */ ([]),
  lastKeywordPostLinks: /** @type {unknown[]} */ ([]),
  lastKeywordCommentUids: /** @type {unknown[]} */ ([]),
  lastPostCommentRows: /** @type {unknown[]} */ ([]),
  scannedDbSnapshot: /** @type {Record<string, number>} */ ({}),
  scannedPersistTimer: /** @type {ReturnType<typeof setTimeout>|null} */ (null),
};
