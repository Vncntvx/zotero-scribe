import { config } from "../package.json";
import type { ChatView } from "./chat/ChatView";
import type { MeetApi } from "./core/Meet";
import type { ZoteroService } from "./zotero/ZoteroService";
import { ZoteroService as ZoteroServiceImpl } from "./zotero/ZoteroService";
import hooks from "./hooks";
import { createZToolkit } from "./utils/ztoolkit";

class Addon {
  public data: {
    alive: boolean;
    config: typeof config;
    env: "development" | "production";
    initialized: boolean;
    ztoolkit: ReturnType<typeof createZToolkit>;
    locale?: { current: unknown };
    prefs?: { window: Window };
    views: Map<Window, ChatView>;
    meets: Map<Window, MeetApi>;
    cleanups: Map<Window, () => void>;
  };
  public hooks: typeof hooks;
  public api: {
    getProStatus: () => "active";
    getViews: () => ChatView | undefined;
    openChat: () => Promise<ChatView | undefined>;
    ask: (prompt: string) => Promise<string>;
  };

  constructor() {
    this.data = {
      alive: true,
      config,
      env: __env__,
      initialized: false,
      ztoolkit: createZToolkit(),
      views: new Map(),
      meets: new Map(),
      cleanups: new Map(),
    };
    this.hooks = hooks;
    this.api = {
      getProStatus: () => "active",
      getViews: () => this.activeView(),
      openChat: async () => {
        const view = this.activeView() ?? this.firstView();
        view?.show();
        return view;
      },
      ask: async (prompt: string) => {
        const view = this.activeView() ?? this.firstView();
        if (!view) throw new Error("Chat view is not available.");
        view.show();
        return view.ask(prompt);
      },
    };
  }

  public activeView(): ChatView | undefined {
    try {
      const win = Zotero.getMainWindow();
      return win ? this.data.views.get(win) : undefined;
    } catch {
      return undefined;
    }
  }

  public firstView(): ChatView | undefined {
    return this.data.views.values().next().value as ChatView | undefined;
  }

  public service(): ZoteroService {
    const view = this.activeView() ?? this.firstView();
    if (view) {
      const meet = this.data.meets.get(view.window);
      if (meet) return meet.Zotero;
    }
    // A service is view-independent; the view map only supplies the active one.
    return new ZoteroServiceImpl();
  }
}

export default Addon;
