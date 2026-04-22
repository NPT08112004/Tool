/**
 * Threads extension — service worker (MV3).
 * Mở tab thống kê sau khi content báo auto-scroll xong.
 */
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    console.info("[Threads UID] Installed v" + chrome.runtime.getManifest().version);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, _sendResponse) => {
  if (msg && msg.type === "THREADS_SCROLL_DONE") {
    const url = chrome.runtime.getURL(
      "pages/stats/stats.html?source=scroll&t=" + Date.now()
    );
    chrome.tabs.create({ url, active: true });
  }
  return false;
});
