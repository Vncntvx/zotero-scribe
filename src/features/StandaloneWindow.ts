import type Addon from "../addon";
import { installChatFeature } from "./ChatFeature";

const WINDOW_TYPE = "zoterogpt-standalone";

/**
 * Opens the dedicated chat window using the same ChatView component as the
 * in-window panel. Only the shell differs; state and actions are shared.
 */
export function openStandaloneChat(addon: Addon): Window | undefined {
  const parent = Zotero.getMainWindow();
  if (!parent) return undefined;
  const existing = Services.wm.getMostRecentWindow(WINDOW_TYPE) as unknown as
    Window | undefined;
  if (existing && !existing.closed) {
    existing.focus();
    return existing;
  }
  const loadLock = Zotero.Promise.defer();
  const dialog = parent.openDialog(
    "chrome://zoterogpt/content/standalone.xhtml",
    WINDOW_TYPE,
    "chrome,centerscreen,resizable=yes,width=1100,height=760",
    {
      loadLock,
      onLoad: (win: Window) => {
        const cleanup = installChatFeature({ addon, window: win });
        addon.data.views.get(win)?.show();
        win.addEventListener("unload", cleanup, { once: true });
      },
    },
  ) as Window | undefined;
  return dialog;
}
