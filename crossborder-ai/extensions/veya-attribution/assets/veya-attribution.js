(() => {
  "use strict";

  const clickParam = "veya_click_id";
  const storageKey = "veya_attribution";
  const retentionMs = 7 * 24 * 60 * 60 * 1000;

  function readStoredClick() {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return "";
      const parsed = JSON.parse(raw);
      if (!parsed.click_id || Number(parsed.expires_at || 0) <= Date.now()) {
        window.localStorage.removeItem(storageKey);
        return "";
      }
      return String(parsed.click_id);
    } catch {
      return "";
    }
  }

  function storeClick(clickId) {
    if (!clickId) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          click_id: clickId,
          expires_at: Date.now() + retentionMs,
        }),
      );
    } catch {
      // 隐私模式下 localStorage 不可用时，本次页面仍继续处理。
    }
  }

  async function writeCartAttribute(clickId) {
    if (!clickId) return;
    try {
      const body = new URLSearchParams();
      body.set("attributes[veya_click_id]", clickId);
      await fetch("/cart/update.js", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        credentials: "same-origin",
        body: body.toString(),
      });
    } catch {
      // 购物车同步失败不应阻塞买家购物流程。
    }
  }

  function initialize() {
    const params = new URLSearchParams(window.location.search);
    const incoming = String(params.get(clickParam) || "").trim();
    if (incoming) storeClick(incoming);
    const clickId = incoming || readStoredClick();
    if (clickId) writeCartAttribute(clickId);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
