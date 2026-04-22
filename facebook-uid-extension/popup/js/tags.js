/** @module Tag labels (storage). */
import { TAGS_KEY } from "./constants.js";
import { S } from "./state.js";

export async function loadTags() {
  const data = await chrome.storage.local.get(TAGS_KEY);
  const saved = data[TAGS_KEY] || {};
  S.userTags   = saved.map    || {};
  S.customTags = saved.custom || [];
}

export async function saveTags() {
  await chrome.storage.local.set({ [TAGS_KEY]: { map: S.userTags, custom: S.customTags } });
}
