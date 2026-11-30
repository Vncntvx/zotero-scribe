import { BasicTool } from "zotero-plugin-toolkit";
import Addon from "./addon";
import { config } from "../package.json";
import { installBuiltinActions } from "./modules/actions";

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
(globalThis as Record<string, unknown>).__ZOTEROSCRIBE_BUILTIN_ACTIONS__ = {
  install: installBuiltinActions,
};

function defineGlobal(name: string, getter?: () => unknown): void {
  Object.defineProperty(_globalThis, name, {
    get() {
      return getter ? getter() : basicTool.getGlobal(name);
    },
  });
}
