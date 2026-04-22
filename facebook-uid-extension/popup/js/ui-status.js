/** @module Status line in the popup footer. */
import { D } from "./dom.js";

export function showStatus(msg, type = "info") {
  D.statusEl.textContent = msg;
  D.statusEl.className   = `status ${type}`;
  D.statusEl.classList.remove("hidden");
}
