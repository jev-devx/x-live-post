import { ensureMainDock, removeMainDock } from "./mainDock.js";
import { getPostId } from "./thread.js";

export const ensureDockForRoute = () => {
  if (location.hostname !== "x.com") {
    removeAllDocks();
    return;
  }

  // Keep the draft mounted while X's full-screen composer is open.
  const composing = location.pathname.startsWith("/compose");
  document.documentElement.toggleAttribute("data-xlp-composing", composing);
  if (composing) return;

  if (getPostId(location.pathname)) ensureMainDock();
  else removeMainDock();
};

export const removeAllDocks = () => {
  document.documentElement.removeAttribute("data-xlp-composing");
  removeMainDock();
};
