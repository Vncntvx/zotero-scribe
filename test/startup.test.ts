import { assert } from "chai";
import { config } from "../package.json";

type BuiltInActions = Record<string, (...args: unknown[]) => unknown>;

describe("startup", function () {
  it("should have plugin instance defined", function () {
    assert.isNotEmpty(Zotero[config.addonInstance]);
  });

  it("should expose built-in AI actions without entitlement", function () {
    const win = Zotero.getMainWindows()[0] as Window & {
      Meet?: { Global?: { builtinActions?: BuiltInActions } };
    };
    const actions = win?.Meet?.Global?.builtinActions;
    assert.isOk(actions, "built-in actions are not registered");
    for (const name of [
      "generateAIOutlines",
      "generateAIFilledNotes",
      "generateAIAnnotations",
      "generatePDFCanvases",
    ]) {
      assert.isFunction(actions?.[name], `${name} is missing`);
    }
  });

  it("should register the preferences pane", function () {
    const panes = Zotero.PreferencePanes.pluginPanes;
    assert.isOk(
      panes.some((pane) => pane.pluginID === config.addonID),
      "preferences pane is not registered",
    );
  });

  it("should render the preferences pane", async function () {
    this.timeout(10000);
    const pane = Zotero.PreferencePanes.pluginPanes.find(
      (pane) => pane.pluginID === config.addonID,
    );
    assert.isOk(pane, "preferences pane is not registered");
    const win = (Zotero.Utilities as any).Internal.openPreferences(
      pane!.id,
    ) as Window & { Zotero_Preferences: any };
    if (!win.Zotero_Preferences) {
      await new Promise<void>((resolve) =>
        win.addEventListener("load", () => resolve(), { once: true }),
      );
    }
    await win.Zotero_Preferences.waitForPaneSelect();
    const container = win.Zotero_Preferences.panes.get(pane!.id)
      .container as HTMLElement;
    assert.isOk(
      container.querySelector("#zotero-prefpane-zoteroscribe"),
      "preferences pane content is empty",
    );
    for (const selector of [
      "#gpt-api-input",
      "#gpt-api-full-url",
      "#test-connectivity",
      "#zoteroscribe-table-container",
      "#gpt-chat-storage-directory",
      "#zs-agent-permission",
      "#save-setting",
      "#test-all-connectivity",
      "#gpt-embed-api-input",
      "#gpt-embed-model-input",
      "#gpt-tab-embeddings",
      "#gpt-tab-other-params",
      "#gpt-tab-connector",
      "#gpt-tab-agent",
      "#gpt-tab-outline",
      "#gpt-tab-annotation",
      "#gpt-tab-canvas",
      "#gpt-tab-sidepanel",
      "#gpt-tab-reader",
      "#gpt-tab-prompts",
      "#gpt-tab-usage-api",
    ]) {
      assert.isOk(
        container.querySelector(selector),
        `preferences control is missing: ${selector}`,
      );
    }
    const endpoint = container.querySelector(
      "#gpt-api-input",
    ) as HTMLInputElement;
    const originalEndpoint = endpoint.value;
    endpoint.value = "https://example.invalid/v1/chat/completions";
    endpoint.dispatchEvent(new win.Event("input", { bubbles: true }));
    assert.equal(
      Zotero.Prefs.get(`${config.prefsPrefix}.api`, true),
      "https://example.invalid/v1/chat/completions",
      "preferences input is not bound to its preference",
    );
    endpoint.value = originalEndpoint;
    endpoint.dispatchEvent(new win.Event("input", { bubbles: true }));
    const fullUrl = container.querySelector(
      "#gpt-api-full-url",
    ) as HTMLInputElement;
    const originalFullUrl = fullUrl.checked;
    fullUrl.checked = !originalFullUrl;
    fullUrl.dispatchEvent(new win.Event("change", { bubbles: true }));
    assert.equal(
      Zotero.Prefs.get(`${config.prefsPrefix}.api.urlMode`, true),
      !originalFullUrl ? "full" : "base",
      "Full URL switch is not bound to api.urlMode",
    );
    fullUrl.checked = originalFullUrl;
    fullUrl.dispatchEvent(new win.Event("change", { bubbles: true }));
    const embeddingTab = container.querySelector(
      '[data-target="gpt-tab-embeddings"]',
    ) as HTMLButtonElement;
    embeddingTab.click();
    assert.equal(
      (container.querySelector("#gpt-tab-embeddings") as HTMLElement).style
        .display,
      "block",
      "embedding tab did not activate its panel",
    );
    assert.equal(
      (container.querySelector("#gpt-temperature-value") as HTMLElement)
        .textContent,
      "0.7",
      "temperature display duplicated its value",
    );
    assert.equal(
      (
        container.querySelector(
          "#gpt-embedding-batch-size-value",
        ) as HTMLElement
      ).textContent,
      "50",
      "embedding batch size display duplicated its value",
    );
    assert.equal(
      (container.querySelector("#test-connectivity") as HTMLElement)
        .textContent,
      "Test vector",
      "test button did not follow the embedding tab",
    );
    assert.isAtLeast(
      container.querySelectorAll(".zs-prompt-table tbody tr").length,
      1,
      "quick-prompt table did not render its defaults",
    );
    const instance = Zotero[config.addonInstance] as unknown as {
      data: { prefs?: { window?: Window } };
    };
    assert.equal(
      instance.data.prefs?.window,
      win,
      "preferences controller did not receive the load event",
    );
    win.close();
  });

  it("should initialize the agent chat views", function () {
    const win = Zotero.getMainWindows()[0] as Window & {
      Meet?: {
        Global?: {
          views?: {
            ask?: (...args: unknown[]) => unknown;
            show?: () => void;
            setText?: (text: string) => void;
          };
        };
        Zotero?: {
          items2documents?: (...args: unknown[]) => unknown;
          pdf2documents?: (...args: unknown[]) => unknown;
        };
      };
    };
    const views = win?.Meet?.Global?.views;
    assert.isOk(views, "agent chat views are not initialized");
    assert.isFunction(views?.ask, "agent chat view is missing ask()");
    assert.isFunction(views?.show, "agent chat view is missing show()");
    assert.isFunction(views?.setText, "agent chat view is missing setText()");
    assert.isOk(win?.Meet?.Zotero, "Meet.Zotero domain service is missing");
    assert.isFunction(
      win?.Meet?.Zotero?.items2documents,
      "items2documents is missing",
    );
    assert.isFunction(
      win?.Meet?.Zotero?.pdf2documents,
      "pdf2documents is missing",
    );
    assert.isOk(
      win?.document.getElementById("zoteroscribe-panel"),
      "chat panel was not mounted",
    );
    const api = Zotero[config.addonInstance]?.api as {
      getViews?: () => unknown;
      openChat?: () => Promise<unknown>;
    };
    assert.isOk(api.getViews?.(), "getViews() did not return a view");
    assert.isFunction(api.openChat, "openChat() is missing");
  });
});
