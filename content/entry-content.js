import "./styles/content.css";

import { loadSettings, onSettingsChanged } from "./shared/storage.js";
import { applySettings, settings } from "./shared/state.js";
import { ensureDockForRoute } from "./app/dock/index.js";
import { getPostId, initializeThread } from "./app/dock/thread.js";
import { createOrchestrator } from "./app/orchestrator/index.js";

(() => {
  const orc = createOrchestrator();

  let threadReady = false;
  const applyState = async () => {
    if (settings.enabled && !threadReady) {
      try {
        await initializeThread();
        threadReady = true;
      } catch (error) {
        console.error("[XLP] Could not load the thread", error);
        return;
      }
    }
    orc.sync();
  };

  (async () => {
    applySettings(await loadSettings());
    await applyState();
  })();

  onSettingsChanged((nextAll) => {
    applySettings(nextAll);
    void applyState();
  });

  // XはSPA遷移が多いのでURL変化を拾う（軽量）
  let lastHref = location.href;
  const obs = new MutationObserver(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      applyState();
    } else if (threadReady && settings.enabled && getPostId(location.pathname)) {
      ensureDockForRoute();
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "data-testid"] });
})();
