import twitter from "twitter-text";

const SESSION_KEY = "xlp:thread";
const STATUS_PATH = /^\/(?:[a-z0-9_]+\/status|i\/web\/status)\/(\d+)\/?$/i;

export const getPostId = (value) => {
  if (!value) return null;
  try {
    const url = new URL(value, "https://x.com");
    if (url.origin !== "https://x.com") return null;
    return STATUS_PATH.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
};

export const postUrl = (id) => `/i/web/status/${id}`;

export const extractTags = (text) => twitter.extractHashtags(text);

export const prepareReply = (body, tags, hasImage = false) => {
  const text = body.trim();
  const present = new Set(extractTags(text).map((tag) => tag.toLowerCase()));
  const missing = [];
  for (const tag of extractTags(tags)) {
    const key = tag.toLowerCase();
    if (present.has(key)) continue;
    present.add(key);
    missing.push(`#${tag}`);
  }
  // The leading separator reserves its share of the limit even before typing.
  const payload = (hasImage && !text ? missing : [text, ...missing]).join(" ");
  const parsed = twitter.parseTweet(payload);
  return {
    text: text || hasImage ? payload : "",
    weightedLength: parsed.weightedLength,
    valid: (Boolean(text) || hasImage) && (payload ? parsed.valid : hasImage),
  };
};

let currentThread = {};
let loadingThread;

export const initializeThread = () => {
  loadingThread ??= (async () => {
    const response = await chrome.runtime.sendMessage({ type: "XLP_LOAD_THREAD" });
    if (!response?.ok) throw new Error("Could not load XLP thread");
    const legacyKeys = [SESSION_KEY, "xlph:thread"];
    if (response.thread) {
      currentThread = response.thread;
    } else {
      const raw = legacyKeys.map((key) => sessionStorage.getItem(key)).find(Boolean);
      if (raw) {
        try {
          currentThread = JSON.parse(raw) ?? {};
        } catch {
          currentThread = {};
        }
        await saveThread(currentThread);
      }
    }
    for (const key of legacyKeys) sessionStorage.removeItem(key);
  })().catch((error) => {
    loadingThread = undefined;
    throw error;
  });
  return loadingThread;
};

export const loadThread = () => currentThread;

export const saveThread = (thread) => {
  currentThread = thread;
  return chrome.runtime.sendMessage({ type: "XLP_SAVE_THREAD", thread }).then((response) => {
    if (!response?.ok) throw new Error("Could not save XLP thread");
  });
};
