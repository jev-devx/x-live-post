## Privacy Policy - XLP - X Live Post

**Effective date:** 2026-12-12

### Purpose and data use

XLP helps you compose replies to your own posts on X. On x.com, it reads the displayed account handle, post URLs, post text, hashtags, and reply interface to identify your own post, prepare your reply, and check the published result.

The extension processes text and hashtags you enter and an image you explicitly paste. When you choose to post in XLP, the extension prepares the reply in X's editor and submits it using X's Reply button. X handles data placed in its editor and any post you submit under [X's Privacy Policy](https://x.com/en/privacy). The extension does not read your X password or authentication tokens.

The extension checks tab URLs to show its active icon on X and a gray icon elsewhere. It does not store a list of the URLs you visit. The extension does not send this information or your drafts to the developer, use analytics or advertising, or sell user data. If you use **Copy text** during recovery, XLP writes the prepared reply to your clipboard after you click that button.

### Storage and retention

- The enabled setting and privacy acknowledgement use Chrome's extension settings storage. Chrome can sync these settings across your devices if sync is enabled.
- Draft text, tags, reply target, and send status are kept per tab in Chrome's extension-only session storage. This state is cleared when the tab closes or the browser session ends. After a reply is verified, XLP clears the corresponding draft and advances the reply target.
- A pasted screenshot is kept in extension memory until it is removed, replaced, successfully posted, or the page is unloaded. XLP does not write the image to its storage.
- On first use after updating, XLP migrates any existing XLP draft from the X page's session storage into extension storage and removes the old entries. Existing drafts saved on X itself are managed by X.

### Permissions

| Permission | Purpose |
| --- | --- |
| `storage` | Store preferences and per-tab draft state. |
| `tabs` | Read tab URLs to distinguish x.com from other sites and update the toolbar icon when the active tab or page changes. |
| `scripting` | Apply and remove XLP's styles on X. |
| Access to `https://x.com/*` | Display the reply interface and interact with the native X reply editor. |

XLP's use of data complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including its Limited Use requirements.

For privacy questions, contact the developer through [GitHub Issues](https://github.com/jev-devx/x-live-post/issues). Please do not include private drafts or screenshots in a public issue.
