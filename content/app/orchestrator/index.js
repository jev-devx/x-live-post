import { getPostId } from "../dock/thread.js";
import { settings } from "../../shared/state.js";
import { ensureDockForRoute, removeAllDocks } from "../dock/index.js";

export const createOrchestrator = () => {
  let applied = false;

  const getRouteInfo = () => {
    const isX = location.hostname === "x.com";
    return { isX, isPost: Boolean(getPostId(location.pathname)) };
  };

  const publishRuntime = () => {
    const { isX, isPost } = getRouteInfo();
    const active = isX && isPost;
    try {
      chrome.runtime.sendMessage({
        type: "XLP_SET_RUNTIME",
        payload: {
          pageType: !isX ? "unsupported" : isPost ? "x-post" : "x",
          suspended: !settings.enabled || !active,
          suspendReason: !isX ? "unsupported" : !settings.enabled ? "disabled" : !active ? "non-post" : null,
        },
      });
    } catch {}
  };

  const apply = () => {
    const { isX } = getRouteInfo();
    if (!settings.enabled) return;
    if (!isX) return;

    if (!applied) {
      applied = true;
      try {
        chrome.runtime.sendMessage({ type: "XLP_INSERT_CSS" });
      } catch {}
    }

    ensureDockForRoute();
    publishRuntime();
  };

  const restore = () => {
    if (!applied) {
      publishRuntime();
      return;
    }

    applied = false;

    removeAllDocks();

    try {
      chrome.runtime.sendMessage({ type: "XLP_REMOVE_CSS" });
    } catch {}

    publishRuntime();
  };

  const sync = () => {
    const { isX } = getRouteInfo();
    const ok = settings.enabled && isX;

    if (ok) apply();
    else restore();
  };

  return { apply, restore, sync, publishRuntime };
};
