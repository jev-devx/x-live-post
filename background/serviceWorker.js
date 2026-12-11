const log = {
  warn: (...a) => console.warn("[XLP][SW]", ...a),
  error: (...a) => console.error("[XLP][SW]", ...a),
};

const RUNTIME_PREFIX = "xlpRuntime:";
const RUNTIME_BASE_PREFIX = "xlpRuntimeBase:";

const isXUrl = (url) =>
  typeof url === "string" && url.startsWith("https://x.com/");
const isHttpUrl = (url) => /^https?:\/\//.test(url || "");

const runtimeKeyForTab = (tabId) => `${RUNTIME_PREFIX}${tabId}`;
const runtimeBaseKeyForTab = (tabId) => `${RUNTIME_BASE_PREFIX}${tabId}`;

/** URLだけで判定できる最低限 runtime（popup向け base） */
const computeRuntimeFromUrl = (url) => {
  if (!isXUrl(url)) {
    return {
      suspended: true,
      suspendReason: "unsupported",
      pageType: "unsupported",
    };
  }
  if (/^https:\/\/x\.com\/(?:[a-z0-9_]+\/status|i\/web\/status)\/\d+\/?(?:[?#]|$)/i.test(url)) {
    return { suspended: false, suspendReason: null, pageType: "x-post" };
  }
  return { suspended: true, suspendReason: "non-post", pageType: "x" };
};

/** base runtime は URL 由来として常に更新（detail は content が上書きする想定） */
const writeRuntimeBaseForTabFromUrl = async (tabId, url) => {
  const key = runtimeBaseKeyForTab(tabId);
  const rt = computeRuntimeFromUrl(url);
  await chrome.storage.session.set({ [key]: rt });
  return rt;
};

/** detail runtime は content 由来として常に上書きOK */
const writeRuntimeDetailForTabFromContent = (tabId, payload, sendResponse) => {
  const key = tabId != null ? runtimeKeyForTab(tabId) : "xlpRuntime";

  chrome.storage.session.set({ [key]: payload }, () => {
    const err = chrome.runtime.lastError;
    if (err) sendResponse?.({ ok: false, error: err.message });
    else sendResponse?.({ ok: true });
  });
};

// --------------------
// icon (imageData cache)
// --------------------

const ICON_CACHE = { enabled: null, disabled: null };

const iconPathMap = (disabled) =>
  disabled
    ? {
        16: "icons/icon16-disabled.png",
        32: "icons/icon32-disabled.png",
        48: "icons/icon48-disabled.png",
        128: "icons/icon128-disabled.png",
      }
    : {
        16: "icons/icon16.png",
        32: "icons/icon32.png",
        48: "icons/icon48.png",
        128: "icons/icon128.png",
      };

const loadIconImageData = async (pathMap) => {
  const out = {};
  for (const [sizeStr, relPath] of Object.entries(pathMap)) {
    const size = Number(sizeStr);

    const res = await fetch(chrome.runtime.getURL(relPath));
    if (!res.ok) throw new Error(`fetch failed: ${relPath} -> ${res.status}`);

    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);

    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(bmp, 0, 0, size, size);

    out[size] = ctx.getImageData(0, 0, size, size);
    bmp.close?.();
  }
  return out;
};

const ensureIconCache = async () => {
  ICON_CACHE.enabled ??= await loadIconImageData(iconPathMap(false));
  ICON_CACHE.disabled ??= await loadIconImageData(iconPathMap(true));
};

// --------------------
// tab state update
// --------------------

const updateTabState = async (tabId, url) => {
  if (tabId == null) return;
  if (!isHttpUrl(url)) return;

  try {
    await writeRuntimeBaseForTabFromUrl(tabId, url);
  } catch (e) {
    log.warn("writeRuntimeBaseForTabFromUrl failed:", e, { tabId, url });
  }

  const disabled = !isXUrl(url);

  try {
    await ensureIconCache();
    await chrome.action.setIcon({
      tabId,
      imageData: disabled ? ICON_CACHE.disabled : ICON_CACHE.enabled,
    });
  } catch (e) {
    log.warn("setIcon(imageData) failed:", e, { tabId, url, disabled });
  }
};

// debounce for noisy events
const timers = new Map();
const scheduleUpdate = (tabId, url) => {
  clearTimeout(timers.get(tabId));
  timers.set(
    tabId,
    setTimeout(() => updateTabState(tabId, url), 60),
  );
};

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    scheduleUpdate(tabId, tab?.url ?? "");
  } catch {}
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  const url = info.url ?? tab?.url;
  if (!url) return;
  scheduleUpdate(tabId, url);
});

const refreshAllTabs = async () => {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.id) continue;
    if (!isHttpUrl(t.url)) continue;
    scheduleUpdate(t.id, t.url ?? "");
  }
};

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await ensureIconCache();
  } catch {}
  await refreshAllTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    await ensureIconCache();
  } catch {}
  await refreshAllTabs();
});

// --------------------
// messages from content
// --------------------

const threadKeyForTab = (tabId) => `xlpThread:${tabId}`;

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(threadKeyForTab(tabId)).catch(log.warn);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender?.tab?.id;

  if (msg?.type === "XLP_LOAD_THREAD" || msg?.type === "XLP_SAVE_THREAD") {
    if (tabId == null || sender.frameId !== 0 || !isXUrl(sender.url)) return;
    const key = threadKeyForTab(tabId);
    const operation = msg.type === "XLP_LOAD_THREAD"
      ? chrome.storage.session.get(key).then((value) => value[key] ?? null)
      : chrome.storage.session.set({ [key]: msg.thread });
    operation.then(
      (thread) => sendResponse({ ok: true, thread }),
      () => sendResponse({ ok: false }),
    );
    return true;
  }

  if (msg?.type === "XLP_SET_RUNTIME") {
    writeRuntimeDetailForTabFromContent(tabId, msg.payload, sendResponse);
    return true; // async response
  }

  if (!tabId) return;

  if (msg?.type === "XLP_INSERT_CSS") {
    chrome.scripting.insertCSS({
      target: { tabId },
      files: ["dist/content.css"],
    });
    return;
  }

  if (msg?.type === "XLP_REMOVE_CSS") {
    chrome.scripting.removeCSS({
      target: { tabId },
      files: ["dist/content.css"],
    });
    return;
  }
});
