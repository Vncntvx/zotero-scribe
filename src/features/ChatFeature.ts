import type Addon from "../addon";
import { ChatView } from "../chat/ChatView";
import { createMeet } from "../core/Meet";
import { installBuiltinActions } from "../modules/actions";
import ZoteroScribePlainAgent from "../agent";
import { ZoteroService } from "../zotero/ZoteroService";

interface FeatureContext {
  addon: Addon;
  window: Window;
}

/**
 * Main-window chat feature. It wires the view, Meet facade, agent and built-in
 * actions together and returns a cleanup function for window unload.
 */
export function installChatFeature({
  addon,
  window,
}: FeatureContext): () => void {
  const zotero = new ZoteroService();
  const agent = new ZoteroScribePlainAgent({ zotero });
  const views = new ChatView({
    window,
    namespace: `${addon.data.config.addonRef}/chat-history`,
    agent,
  });
  const meet = createMeet(views, zotero, {
    BetterNotes: {},
  });
  (window as Window & { Meet?: typeof meet }).Meet = meet;
  addon.data.views.set(window, views);
  addon.data.meets.set(window, meet);
  const disposeActions = installBuiltinActions({ addon, window });
  const cleanup = () => {
    disposeActions();
    views.dispose();
    addon.data.views.delete(window);
    addon.data.meets.delete(window);
    addon.data.cleanups.delete(window);
    delete (window as Window & { Meet?: typeof meet }).Meet;
  };
  addon.data.cleanups.set(window, cleanup);
  return cleanup;
}
