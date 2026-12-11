import { loadSettings, saveSettings } from "../content/shared/storage.js";

(async () => {
  const enabledEl = document.getElementById("enabled");
  const openHomeEl = document.getElementById("openHome");

  const render = (s) => {
    enabledEl.checked = !!s.enabled;
    // 好みで：OFFなら導線もOFFにする（嫌ならこの2行消す）
    openHomeEl.disabled = !s.enabled;
  };

  const s = await loadSettings();
  render(s);

  enabledEl.addEventListener("change", async () => {
    const next = await saveSettings({ enabled: enabledEl.checked, privacyAccepted: enabledEl.checked || s.privacyAccepted === true });
    render(next);
  });

  openHomeEl.addEventListener("click", async () => {
    const url = "https://x.com/home";
    chrome.tabs.create({ url });
    window.close();
  });
})();
