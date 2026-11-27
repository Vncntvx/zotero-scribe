import { assert } from "chai";
import { config } from "../package.json";

type BuiltInActions = Record<string, (...args: unknown[]) => unknown>;

describe("startup", function () {
  it("should have plugin instance defined", function () {
    assert.isNotEmpty(Zotero[config.addonInstance]);
  });

  it("should expose built-in GPT actions without entitlement", function () {
    const win = Zotero.getMainWindows()[0] as Window & {
      Meet?: { Global?: { proActions?: BuiltInActions } };
    };
    const actions = win?.Meet?.Global?.proActions;
    assert.isOk(actions, "built-in actions are not registered");
    for (const name of [
      "generateAIOutlines",
      "generateAIFilledNotes",
      "generateAIAnnotations",
      "generatePDFCanvases",
    ]) {
      assert.isFunction(actions?.[name], `${name} is missing`);
    }
    const api = Zotero[config.addonInstance]?.api as {
      getProStatus: () => string;
    };
    assert.equal(api.getProStatus(), "active");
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
      win?.document.getElementById("zoterogpt-panel"),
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
