import { BasicTool } from "zotero-plugin-toolkit";
import Addon from "./addon";
import { config } from "../package.json";
import { installProActions } from "./modules/pro";

const basicTool = new BasicTool();

// @ts-expect-error - Plugin instance is not typed
if (!basicTool.getGlobal("Zotero")[config.addonInstance]) {
  _globalThis.addon = new Addon();
  defineGlobal("ztoolkit", () => _globalThis.addon.data.ztoolkit);
  // @ts-expect-error - Plugin instance is not typed
  Zotero[config.addonInstance] = addon;
}

// The runtime registers one feature per main window; it resolves this registry
// when that feature starts, after the chat runtime is ready.
(globalThis as Record<string, unknown>).__ZOTEROGPT_PRO_ACTIONS__ = {
  install: installProActions,
};

function defineGlobal(name: string, getter?: () => unknown): void {
  Object.defineProperty(_globalThis, name, {
    get() {
      return getter ? getter() : basicTool.getGlobal(name);
    },
  });
}
