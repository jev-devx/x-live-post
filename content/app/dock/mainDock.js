import { settings } from "../../shared/state.js";
import { findPost, isOwnPost, openPostInApp, postReply } from "./composeBridge.js";
import { prepareReply, extractTags, getPostId, loadThread, postUrl, saveThread } from "./thread.js";

export const MAIN_ID = "xlp-main-dock-root";
const LIMIT = 280;
const COMPOSE_NOTICE_ID = "xlp-compose-notice";

let posting = false;
let cancelReplyFocus;
let disposeDockLayout;
let queuedImage;

const setQueuedImage = (targetId, file) => {
  queuedImage = file ? { targetId, file } : undefined;
};

const errors = {
  dialog_open: "Xで開いている画面を閉じてから、もう一度お試しください。",
  target_missing: "返信先の投稿と返信ボタンを確認できませんでした。",
  no_composer: "Xの返信欄を開けませんでした。",
  native_draft: "Xの返信欄に下書きがあります。内容を確認してから再開してください。",
  text_unconfirmed: "Xの返信欄で本文を確認できませんでした。",
  not_submitted: "送信前にXの返信欄が切り替わりました。下書きを残しました。",
  composer_unavailable: "Xの返信欄で送信できません。入力内容やXの表示を確認してください。",
  image_preview_unavailable: "画像のプレビューを表示できませんでした。",
  image_unavailable: "Xの返信欄で画像を確認できませんでした。画像は保持しています。",
  unconfirmed: "送信結果を確認できません。Xで投稿状況を確認し、次の返信先を指定してください。",
};

const showComposeNotice = (message, text, { editor, cancel } = {}) => {
  const fullscreen = location.pathname === "/compose/post";
  if (!fullscreen && !text && !cancel) return;
  const notice = document.createElement("aside");
  notice.id = COMPOSE_NOTICE_ID;
  const detail = document.createElement("div");
  detail.setAttribute("role", "alert");
  detail.textContent = `XLP \u2014 ${message}`;
  const back = document.createElement("button");
  back.type = "button";
  back.className = "xlp-thread-button";
  back.textContent = "\u5b9f\u6cc1\u306e\u4e0b\u66f8\u304d\u306b\u623b\u308b";
  back.addEventListener("click", () => {
    cancel?.();
    notice.remove();
    if (fullscreen && location.pathname === "/compose/post") history.back();
  });
  const actions = document.createElement("div");
  actions.className = "xlp-compose-notice-actions";
  if (text) {
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "xlp-thread-button";
    copy.textContent = "本文をコピー";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        if (editor?.isConnected) {
          editor.focus();
          const selection = window.getSelection();
          if (selection && editor.contains(document.activeElement)) {
            const range = document.createRange();
            range.selectNodeContents(editor);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
        detail.textContent = "タグ込みの本文をコピーしました。Xの返信欄に貼り付けてください。";
      } catch {
        detail.textContent = "本文をコピーできませんでした。";
      }
    });
    actions.append(copy);
  }
  if (!fullscreen) {
    back.textContent = "閉じる";
  }
  actions.append(back);
  notice.append(detail, actions);
  document.getElementById(COMPOSE_NOTICE_ID)?.remove();
  document.body.append(notice);
  return () => notice.remove();
};

const focusReplyEditor = (dock, pageId) => {
  const editor = dock.querySelector("#xlp-post");
  const interaction = new AbortController();
  let timer;
  let attempts = 0;
  let postReady = false;

  const cancel = () => {
    clearTimeout(timer);
    interaction.abort();
  };
  const finish = () => {
    cancel();
    const thread = loadThread();
    if (thread.focusTargetId !== pageId) return;
    saveThread({ ...thread, focusTargetId: null }).catch((error) => {
      console.warn("[XLP] Could not clear the editor focus request", error);
    });
  };
  const tryFocus = () => {
    if (!dock.isConnected || getPostId(location.pathname) !== pageId) {
      cancel();
      return;
    }
    attempts++;
    // X can mount its post and restore focus after the extension mounts.
    const ready = !editor.disabled && (Boolean(findPost(pageId)) || attempts >= 12);
    if (ready && document.activeElement !== editor) editor.focus({ preventScroll: true });
    if ((ready && postReady) || attempts >= 13) {
      finish();
      return;
    }
    postReady = ready;
    timer = setTimeout(tryFocus, 100);
  };
  const options = { capture: true, signal: interaction.signal };
  window.addEventListener("pointerdown", finish, options);
  window.addEventListener("keydown", finish, options);
  timer = setTimeout(tryFocus, 100);
  return cancel;
};

const mountPostDock = (dock, article, column) => {
  const resize = new ResizeObserver(updateReservedSpace);

  function updateReservedSpace() {
    if (dock.dataset.xlpLayout === "compact") {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      column.style.setProperty("--xlp-composer-height", `${height}px`);
    } else {
      column.style.removeProperty("--xlp-composer-height");
    }
  }

  const placeDock = () => {
    if (!dock.isConnected) return;
    const active = dock.dataset.active === "true";
    const layout = !active ? "inline" : window.innerWidth >= 720 ? "split" : "compact";
    const focused = dock.contains(document.activeElement) ? document.activeElement : null;
    dock.dataset.xlpLayout = layout;
    column.toggleAttribute("data-xlp-compact-column", layout === "compact");
    if (layout === "compact") {
      // Mount outside X's stacking context so its floating layers cannot cover the controls.
      if (dock.parentElement !== document.body) document.body.append(dock);
    } else if (layout === "split") {
      if (column.previousElementSibling !== dock) column.before(dock);
    } else if (article.isConnected && article.nextElementSibling !== dock) {
      article.after(dock);
    }
    updateReservedSpace();
    if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
  };

  article.after(dock);
  resize.observe(dock);
  window.addEventListener("resize", placeDock);
  dock.addEventListener("xlp:target-change", placeDock);
  placeDock();

  return () => {
    resize.disconnect();
    window.removeEventListener("resize", placeDock);
    dock.removeEventListener("xlp:target-change", placeDock);
    column.style.removeProperty("--xlp-composer-height");
    column.removeAttribute("data-xlp-compact-column");
    dock.remove();
  };
};

const renderDock = (pageId) => {
  let thread = loadThread();
  const persist = (patch) => {
    const next = { ...loadThread(), ...patch };
    thread = next;
    return saveThread(next);
  };

  const root = document.createElement("section");
  root.id = MAIN_ID;
  root.setAttribute("aria-labelledby", "xlp-thread-title");
  const platform = navigator.userAgentData?.platform || navigator.platform;
  const shortcut = /mac/i.test(platform) ? "⌘+Enter" : "Ctrl+Enter";
  root.innerHTML = `
    <div class="xlp-thread-toolbar">
      <h2 id="xlp-thread-title">実況スレッド</h2>
      <div class="xlp-thread-actions">
        <button id="xlp-select-target" class="xlp-thread-button xlp-thread-button--primary" type="button" hidden></button>
        <a id="xlp-target-link" class="xlp-thread-button" hidden>最新の返信を開く</a>
      </div>
    </div>
    <div id="xlp-thread-info"></div>
    <div id="xlp-reply-fields" hidden>
      <textarea id="xlp-post" rows="9" aria-label="実況本文" placeholder="実況内容を入力&#10;（画像はスクショのペーストのみ・1枚まで）"></textarea>
      <div id="xlp-image-preview" hidden>
        <button id="xlp-image-trigger" type="button" class="xlp-thread-button"
                aria-label="添付画像を拡大プレビュー" hidden>
          <canvas id="xlp-image" aria-hidden="true"></canvas>
        </button>
        <div id="xlp-image-popover" popover="manual">
          <canvas id="xlp-image-full" role="img" aria-label="添付画像の拡大プレビュー"></canvas>
        </div>
        <button id="xlp-remove-image" type="button" class="xlp-thread-button">画像を削除</button>
      </div>
      <div class="xlp-thread-footer">
        <label class="xlp-tag-field">
          <span>タグ</span>
          <input id="xlp-tags" placeholder="#実況タグ" spellcheck="false">
        </label>
        <span id="xlp-count"></span>
        <kbd class="xlp-thread-shortcut">${shortcut}</kbd>
        <button id="xlp-send" class="xlp-thread-button xlp-thread-button--primary" type="button">スレッドに投稿</button>
      </div>
    </div>
    <div id="xlp-status" role="status"></div>
  `;

  const get = (id) => root.querySelector(`#xlp-${id}`);
  const info = get("thread-info");
  const link = get("target-link");
  const selectTarget = get("select-target");
  const fields = get("reply-fields");
  const tags = get("tags");
  const post = get("post");
  const send = get("send");
  const preview = get("image-preview");
  const previewTrigger = get("image-trigger");
  const previewImage = get("image");
  const fullImage = get("image-full");
  const imagePopover = get("image-popover");
  const removeImage = get("remove-image");
  const getImage = () => queuedImage?.targetId === pageId ? queuedImage : null;
  const count = get("count");
  const status = get("status");
  const showError = (reason, recoveryText) => {
    status.dataset.tone = "error";
    status.textContent = errors[reason] || "実況の状態を保存できませんでした。";
    showComposeNotice(status.textContent, recoveryText);
  };

  const hidePreview = () => {
    if (imagePopover.matches(":popover-open")) imagePopover.hidePopover();
  };
  const showPreview = () => {
    if (!previewTrigger.hidden && !imagePopover.matches(":popover-open")) imagePopover.showPopover();
  };
  previewTrigger.addEventListener("pointerenter", showPreview);
  previewTrigger.addEventListener("pointerleave", hidePreview);
  previewTrigger.addEventListener("focus", showPreview);
  previewTrigger.addEventListener("blur", hidePreview);
  previewTrigger.addEventListener("click", showPreview);
  previewTrigger.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hidePreview();
  });

  let renderedImage;
  const updateImagePreview = async (image) => {
    if (renderedImage === image) return;
    renderedImage = image;
    hidePreview();
    previewTrigger.hidden = true;
    if (!image) return;

    try {
      const bitmap = await createImageBitmap(image.file);
      try {
        if (renderedImage !== image) return;
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        fullImage.width = Math.max(1, Math.round(bitmap.width * scale));
        fullImage.height = Math.max(1, Math.round(bitmap.height * scale));
        fullImage.getContext("2d").drawImage(bitmap, 0, 0, fullImage.width, fullImage.height);
        const thumbnailScale = 96 / Math.max(fullImage.width, fullImage.height);
        previewImage.width = Math.max(1, Math.round(fullImage.width * thumbnailScale));
        previewImage.height = Math.max(1, Math.round(fullImage.height * thumbnailScale));
        previewImage.getContext("2d").drawImage(fullImage, 0, 0, previewImage.width, previewImage.height);
        previewTrigger.hidden = false;
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (renderedImage === image && root.isConnected) {
        console.warn("[XLP] Could not decode the image preview", error);
        showError("image_preview_unavailable");
      }
    }
  };

  tags.value = thread.tags || "";
  post.value = thread.draft || "";

  const update = () => {
    const onTarget = pageId === thread.targetId;
    const image = getImage();
    const { weightedLength, valid } = prepareReply(post.value, tags.value, Boolean(image));
    preview.hidden = !image;
    void updateImagePreview(image);
    removeImage.disabled = posting;
    fields.hidden = !onTarget;
    tags.disabled = posting;
    post.disabled = posting;
    selectTarget.hidden = onTarget && !thread.pending;
    selectTarget.disabled = posting;
    selectTarget.textContent = thread.pending
      ? "投稿状況を確認済み・この投稿を次の返信先にする"
      : "この投稿をベースに実況を始める";
    link.hidden = !thread.targetId || onTarget;
    if (!link.hidden) {
      link.href = getPostId(thread.targetPath) === thread.targetId
        ? thread.targetPath
        : postUrl(thread.targetId);
    }
    info.textContent = thread.pending
      ? "Xで投稿状況を確認してください。"
      : "";
    count.textContent = `${weightedLength}/${LIMIT}`;
    count.classList.toggle("is-over", weightedLength > LIMIT);
    send.disabled = posting || !onTarget || thread.pending || !valid;
    if (root.dataset.active !== String(onTarget)) {
      root.dataset.active = String(onTarget);
      root.dispatchEvent(new Event("xlp:target-change"));
    }
  };

  selectTarget.addEventListener("click", async () => {
    if (posting || getPostId(location.pathname) !== pageId) return;
    const article = findPost(pageId);
    if (!isOwnPost(article, pageId)) {
      showError("target_missing");
      return;
    }

    const postText = article.querySelector('[data-testid="tweetText"]')?.textContent || "";
    const baseTags = extractTags(postText).map((tag) => `#${tag}`).join(" ");
    try {
      await persist({
        targetId: pageId,
        targetPath: location.pathname,
        focusTargetId: null,
        tags: thread.pending ? thread.tags : baseTags,
        pending: false,
      });
      tags.value = thread.tags || "";
      status.textContent = "";
      update();
      post.focus({ preventScroll: true });
    } catch {
      showError();
    }
  });

  for (const input of [tags, post]) {
    input.addEventListener("input", async () => {
      try {
        await persist({ tags: tags.value, draft: post.value });
      } catch {
        showError();
      }
      update();
    });
  }

  send.addEventListener("click", async () => {
    const image = getImage();
    const { text, valid } = prepareReply(post.value, tags.value, Boolean(image));
    if (posting || thread.pending || !valid ||
        pageId !== thread.targetId || getPostId(location.pathname) !== pageId ||
        !isOwnPost(findPost(pageId), pageId)) return;

    posting = true;
    document.getElementById(COMPOSE_NOTICE_ID)?.remove();
    let nextLink;
    delete status.dataset.tone;
    status.textContent = "Xの返信欄を準備中…";
    update();
    try {
      await persist({ tags: tags.value, draft: post.value });
      const result = await postReply({
        targetId: pageId,
        text,
        image: image?.file,
        onPasteRequired: (editor, cancel) => showComposeNotice(
          "Xの返信欄に本文を貼り付けると送信を再開します。",
          text,
          { editor, cancel },
        ),
        canSend: () => settings.enabled,
        beforeSend: () => {
          if (!settings.enabled) throw new Error("XLP was disabled");
          status.textContent = "投稿結果を確認中…";
          return persist({ pending: true, tags: tags.value, draft: post.value });
        },
      });
      if (result.nextId) {
        if (image && queuedImage === image) setQueuedImage();
        await persist({
          pending: false,
          targetId: result.nextId,
          focusTargetId: result.nextId,
          targetPath: new URL(result.nextLink.href).pathname,
          draft: "",
        });
        post.value = "";
        status.textContent = "返信を投稿しました。";
        if (getPostId(location.pathname) === pageId) {
          nextLink = result.nextLink;
        }
      } else if (result.reason === "cancelled") {
        status.textContent = "";
      } else {
        if (result.reason === "not_submitted") await persist({ pending: false });
        showError(result.reason, result.reason === "unconfirmed" ? undefined : text);
      }
    } catch (error) {
      console.error("[XLP] Reply failed", error);
      showError(thread.pending ? "unconfirmed" : undefined, thread.pending ? undefined : text);
    } finally {
      posting = false;
      update();
      if (!root.isConnected && settings.enabled && getPostId(location.pathname)) {
        removeMainDock();
        ensureMainDock();
      }
    }
    if (nextLink) openPostInApp(nextLink);
  });

  post.addEventListener("paste", (event) => {
    const image = Array.from(event.clipboardData?.files || []).find((file) => file.type.startsWith("image/"));
    if (!image || posting || pageId !== thread.targetId) return;
    event.preventDefault();
    setQueuedImage(pageId, image);
    update();
  });
  removeImage.addEventListener("click", () => {
    if (posting || !getImage()) return;
    setQueuedImage();
    update();
    post.focus({ preventScroll: true });
  });

  post.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      event.preventDefault();
      send.click();
    }
  });
  update();
  return root;
};

export const ensureMainDock = () => {
  const pageId = getPostId(location.pathname);
  if (!settings.enabled || !pageId) return;
  const route = location.pathname + location.search;
  const existing = document.getElementById(MAIN_ID);
  const column = document.querySelector('[data-testid="primaryColumn"]');
  // X can render the page shell before it hydrates the actual reply target.
  const article = column && findPost(pageId);
  if (!isOwnPost(article, pageId)) {
    if (existing) removeMainDock();
    return;
  }
  if (existing?.dataset.route === route) return;
  removeMainDock();

  const dock = renderDock(pageId);
  dock.dataset.route = route;
  disposeDockLayout = mountPostDock(dock, article, column);
  if (loadThread().focusTargetId === pageId) {
    cancelReplyFocus = focusReplyEditor(dock, pageId);
  }
};

export const removeMainDock = () => {
  document.getElementById(COMPOSE_NOTICE_ID)?.remove();
  cancelReplyFocus?.();
  cancelReplyFocus = undefined;
  disposeDockLayout?.();
  disposeDockLayout = undefined;
  document.getElementById(MAIN_ID)?.remove();
};
