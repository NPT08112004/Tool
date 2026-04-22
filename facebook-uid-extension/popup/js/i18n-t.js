/** @module i18n helpers (locale lives on {@link S}). */
import { S } from "./state.js";

/** @param {string} key @param {Record<string, string|number>=} params */
export function t(key, params) {
  return window.FB_UID_I18N.t(S.locale, key, params);
}

/** @param {string} type */
export function pageTypeI18n(type) {
  return window.FB_UID_I18N.pageTypeLabel(S.locale, type);
}
