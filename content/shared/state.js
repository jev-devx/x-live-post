import { DEFAULT_SETTINGS } from "./setting.js";

export const settings = structuredClone(DEFAULT_SETTINGS);

export const applySettings = (patch) => {
  if (!patch || typeof patch !== "object") return;
  Object.assign(settings, patch);
};
