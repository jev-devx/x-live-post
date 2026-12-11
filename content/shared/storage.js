import { DEFAULT_SETTINGS } from "./setting.js";

const KEY = "xlpSettings";
const LEGACY_KEY = "xlphSettings";

const effectiveSettings = (settings) => ({
  ...DEFAULT_SETTINGS,
  ...settings,
  enabled: settings?.enabled === true && settings?.privacyAccepted === true,
});

export const loadSettings = async () => {
  const values = await chrome.storage.sync.get([KEY, LEGACY_KEY]);
  return effectiveSettings(values[KEY] ?? values[LEGACY_KEY]);
};

export const saveSettings = async (patch) => {
  const cur = await loadSettings();
  const next = { ...cur, ...patch };
  await chrome.storage.sync.set({ [KEY]: next });
  return next;
};

export const onSettingsChanged = (fn) => {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (!changes[KEY]) return;
    const next = changes[KEY].newValue || {};
    fn?.(effectiveSettings(next));
  });
};
