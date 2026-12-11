import { getPostId } from "./thread.js";

const DIALOG = '[role="dialog"]';
const EDITOR_IDS = ':is([data-testid="tweetTextarea_0"], [data-testid="postTextarea_0"])';
const POST_EDITOR = `${EDITOR_IDS}[contenteditable="true"], ${EDITOR_IDS} [contenteditable="true"]`;
const EDITOR = POST_EDITOR + ', [role="textbox"][contenteditable="true"]';
const SEND = '[data-testid="tweetButton"], [data-testid="postButton"]';
const INLINE_SEND = '[data-testid="tweetButtonInline"], [data-testid="postButtonInline"]';
const PAGE_SEND = `${SEND}, ${INLINE_SEND}`;
const TWEET = 'article[data-testid="tweet"]';
const MEDIA_INPUT = 'input[data-testid="fileInput"], input[type="file"][accept*="image"]';
const MEDIA_PREVIEW = '[data-testid="removeMedia"], [data-testid="mediaPreview"], ' +
  '[data-testid="attachments"] :is(img, button, [role="button"])';
const TOAST_LINKS = '[data-testid="toast"] a[href]';

const waitFor = async (find, timeout = 8000) => {
  const deadline = Date.now() + timeout;
  do {
    const result = find();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 80));
  } while (Date.now() < deadline);
  return null;
};

export const findPost = (id) => {
  for (const article of document.querySelectorAll(TWEET)) {
    const timestamp = article.querySelector("time")?.closest("a[href]");
    if (getPostId(timestamp?.getAttribute("href")) === id) return article;
  }
  return null;
};

const normalizeEditorText = (text) =>
  text.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n").trim();

const editorText = (editor) => {
  const blocks = [...editor.querySelectorAll('[data-block="true"]')];
  return normalizeEditorText(blocks.length
    ? blocks.map((block) => block.innerText).join("\n")
    : editor.innerText);
};

const isComposePage = () => location.pathname === "/compose/post";
const isVisible = (node) => node.getClientRects().length > 0 && !node.closest('[aria-hidden="true"]');

const findInlineComposer = (article, targetId) => {
  const column = article.closest('[data-testid="primaryColumn"]');
  if (!column) return null;

  for (const editor of column.querySelectorAll(POST_EDITOR)) {
    if (!isVisible(editor) || editor.closest(TWEET)) continue;
    const preceding = [...column.querySelectorAll(TWEET)].filter((post) =>
      post.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    if (preceding.at(-1) !== article) continue;

    for (let root = editor.parentElement; root && root !== column; root = root.parentElement) {
      if (root.querySelector(TWEET)) break;
      if (root.querySelector(INLINE_SEND)) {
        return {
          root,
          editor,
          isOpen: () => editor.isConnected && getPostId(location.pathname) === targetId,
          sendSelector: INLINE_SEND,
          inline: true,
        };
      }
    }
  }
  return null;
};

const handleFromLink = (link, post = false) => {
  if (!link || link.origin !== "https://x.com") return null;
  const pattern = post ? /^\/([a-z0-9_]{1,15})\/status\/\d+\/?$/i : /^\/([a-z0-9_]{1,15})\/?$/i;
  return pattern.exec(link.pathname)?.[1].toLowerCase() ?? null;
};

const handleFromAvatar = (root) => {
  const avatars = root?.querySelectorAll('[data-testid^="UserAvatar-Container-"]') ?? [];
  const handles = new Set();
  for (const avatar of avatars) {
    const handle = /^UserAvatar-Container-([a-z0-9_]{1,15})$/i.exec(avatar.dataset.testid)?.[1];
    if (handle) handles.add(handle.toLowerCase());
  }
  return handles.size === 1 ? handles.values().next().value : null;
};

export const isOwnPost = (article, targetId) => {
  if (!article) return false;
  const author = handleFromLink(article.querySelector("time")?.closest("a[href]"), true) ??
    handleFromLink(article.querySelector('[data-testid="User-Name"] a[href]'));
  if (!author) return false;

  const profile = handleFromLink(document.querySelector('a[data-testid="AppTabBar_Profile_Link"]'));
  const account = profile ?? handleFromAvatar(document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]'));
  if (account) return account === author;

  // Compact layouts can omit the account menu. The native reply composer has the signed-in avatar.
  const composer = findInlineComposer(article, targetId);
  for (let root = composer?.root; root && !root.querySelector(TWEET); root = root.parentElement) {
    const handle = handleFromAvatar(root);
    if (handle) return handle === author;
  }
  return false;
};

const findComposer = (targetId) => {
  const dialogs = [...document.querySelectorAll(DIALOG)];
  const dialog = dialogs.find((node) => [...node.querySelectorAll(EDITOR)].some(isVisible));
  if (isComposePage()) {
    // The narrow layout can put the submit button in a header outside the editor.
    const surface = dialog || document;
    const knownEditor = [...surface.querySelectorAll(POST_EDITOR)].find(isVisible);
    const textboxes = [...surface.querySelectorAll(EDITOR)].filter(isVisible);
    const editor = knownEditor ?? (textboxes.length === 1 ? textboxes[0] : null);
    if (editor) return { root: document, editor, isOpen: isComposePage, sendSelector: PAGE_SEND };
  }
  if (dialog && getPostId(location.pathname) === targetId) {
    const editor = [...dialog.querySelectorAll(EDITOR)].find(isVisible);
    return {
      root: dialog,
      editor,
      isOpen: () => dialog.isConnected && isVisible(editor) && getPostId(location.pathname) === targetId,
      sendSelector: SEND,
    };
  }
  return null;
};

const enterReplyText = async ({ editor, isOpen }, text, expected, onPasteRequired) => {
  const hasExpectedText = () => isOpen() && editor.isConnected && editorText(editor) === expected;
  editor.focus({ preventScroll: true });
  if (isOpen() && editor.contains(document.activeElement)) {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    editor.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData,
    }));

    let matchedAt;
    const settled = await waitFor(() => {
      if (!hasExpectedText()) {
        matchedAt = undefined;
        return false;
      }
      matchedAt ??= Date.now();
      return Date.now() - matchedAt >= 160;
    }, 1200);
    if (settled) return "ready";
  }

  if (!isOpen() || !editor.isConnected || !onPasteRequired) return "text_unconfirmed";
  let pasted = false;
  let cancelled = false;
  const onPaste = (event) => {
    pasted = event.isTrusted &&
      normalizeEditorText(event.clipboardData?.getData("text/plain") ?? "") === expected;
  };
  editor.addEventListener("paste", onPaste, true);
  const closeNotice = onPasteRequired(editor, () => { cancelled = true; });
  try {
    return await waitFor(() => {
      if (cancelled || !isOpen() || !editor.isConnected) return "cancelled";
      return pasted && hasExpectedText() ? "ready" : null;
    }, 90000) ?? "text_unconfirmed";
  } finally {
    editor.removeEventListener("paste", onPaste, true);
    closeNotice?.();
  }
};

export const postReply = async ({ targetId, text, image, beforeSend, canSend, onPasteRequired }) => {
  if (document.querySelector(DIALOG)) return { reason: "dialog_open" };
  const article = findPost(targetId);
  const reply = article?.querySelector('[data-testid="reply"]');
  if (!reply || getPostId(location.pathname) !== targetId) {
    return { reason: "target_missing" };
  }

  let composer = findInlineComposer(article, targetId);
  if (!composer) {
    reply.click();
    composer = await waitFor(() => findComposer(targetId));
  }
  if (!composer) return { reason: "no_composer" };

  const { root, editor, inline } = composer;
  const expected = normalizeEditorText(text);
  // Preserve any native X draft already present in the composer.
  if (editorText(editor) || root.querySelector(MEDIA_PREVIEW)) {
    return { reason: "native_draft" };
  }
  if (text) {
    const result = await enterReplyText(composer, text, expected, onPasteRequired);
    if (result !== "ready") return { reason: result };
  }
  if (image) {
    const input = await waitFor(() => root.querySelector(MEDIA_INPUT), 2500);
    if (!input) return { reason: "image_unavailable" };
    const transfer = new DataTransfer();
    transfer.items.add(image);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    if (!(await waitFor(() => root.querySelector(MEDIA_PREVIEW), 6000))) {
      return { reason: "image_unavailable" };
    }
  }

  const currentComposer = () => inline
    ? findInlineComposer(findPost(targetId) ?? article, targetId)
    : composer;
  const readyButton = () => {
    const active = currentComposer();
    if (!active?.isOpen() || !active.editor.isConnected || editorText(active.editor) !== expected) return null;
    if (image && !active.root.querySelector(MEDIA_PREVIEW)) return null;
    const controls = [...active.root.querySelectorAll(active.sendSelector)];
    const button = controls.find((candidate) =>
      isVisible(candidate) && !candidate.disabled && candidate.getAttribute("aria-disabled") !== "true",
    );
    if (button) return button;
    if (!inline && isComposePage()) {
      return [...active.root.querySelectorAll('button, [role="button"]')].find((candidate) =>
        isVisible(candidate) && !candidate.disabled && candidate.getAttribute("aria-disabled") !== "true" &&
        /^(返信|Reply)$/i.test(candidate.textContent.trim()),
      );
    }
    return null;
  };
  const ready = await waitFor(readyButton, 6500);
  if (!ready) {
    const active = currentComposer();
    if (image && !active?.root.querySelector(MEDIA_PREVIEW)) return { reason: "image_unavailable" };
    if (active?.editor && editorText(active.editor) !== expected) return { reason: "text_unconfirmed" };
    return { reason: "composer_unavailable" };
  }

  // Record the pending draft before triggering X's submit button.
  await beforeSend();
  const button = readyButton();
  if (!button || !canSend()) return { reason: "not_submitted" };

  const postLink = (node) => node.querySelector("time")?.closest("a[href]");
  const knownPosts = new Set([...document.querySelectorAll(TWEET)].map((node) => getPostId(postLink(node)?.href)));
  const oldIds = new Set([...document.querySelectorAll(TOAST_LINKS)].map((link) => getPostId(link.href)));
  const author = handleFromLink(postLink(article), true) ??
    handleFromLink(article.querySelector('[data-testid="User-Name"] a[href]'));
  button.click();

  const next = await waitFor(() => {
    const target = findPost(targetId);
    const column = target?.closest('[data-testid="primaryColumn"]');
    if (!target || !column || !author) return null;
    const active = currentComposer();
    if (active?.isOpen() && (!inline || editorText(active.editor) || active.root.querySelector(MEDIA_PREVIEW))) return null;
    const anchor = active?.inline ? active.root : target;
    const candidate = [...column.querySelectorAll(TWEET)].find((node) =>
      (anchor.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !knownPosts.has(getPostId(postLink(node)?.href)),
    );
    const permalink = candidate && postLink(candidate);
    const id = getPostId(permalink?.href);
    const candidateText = candidate?.querySelector('[data-testid="tweetText"]')?.innerText ?? "";
    if (!id || id === targetId || oldIds.has(id) || handleFromLink(permalink, true) !== author ||
        normalizeEditorText(candidateText) !== expected ||
        (image && !candidate.querySelector('[data-testid="tweetPhoto"] img'))) return null;

    const link = [...document.querySelectorAll(TOAST_LINKS)].find((node) => getPostId(node.href) === id);
    return link ? { nextId: id, nextLink: link } : null;
  }, 12000);

  return next ?? { reason: "unconfirmed" };
};

// Give X's link handler the click, then cancel browser navigation if X didn't handle it.
export const openPostInApp = (link) => {
  if (!link?.isConnected) return;
  const blockReload = (event) => {
    if (event.target === link) event.preventDefault();
  };
  window.addEventListener("click", blockReload);
  try {
    link.click();
  } finally {
    window.removeEventListener("click", blockReload);
  }
};
