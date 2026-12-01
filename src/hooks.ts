import { initLocale } from "./utils/locale";
import { logError } from "./utils/log";
import { config } from "../package.json";
import { installChatFeature } from "./features/ChatFeature";
import { installMenuFeature } from "./features/MenuFeature";
import { installReaderFeature } from "./features/ReaderFeature";
import {
  registerPreferencePane,
  registerPreferences,
} from "./features/PreferencesPane";
import type Addon from "./addon";
import { installConnectorServer } from "./connector/server";

let readerCleanup: (() => void) | undefined;
let connectorCleanup: (() => void) | undefined;

async function onStartup(): Promise<void> {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);
  initLocale();
  await registerPreferencePane();
  try {
    connectorCleanup = installConnectorServer();
  } catch (error) {
    logError("[ZoteroScribe] Connector server failed", error);
  }
  try {
    readerCleanup = installReaderFeature({ addon: addon as Addon });
  } catch (error) {
    logError("[ZoteroScribe] Reader integration failed", error);
  }
  for (const win of Zotero.getMainWindows()) {
    await onMainWindowLoad(win);
  }
  addon.data.initialized = true;
}

async function onShutdown(): Promise<void> {
  for (const [win, cleanup] of addon.data.cleanups) {
    try {
      cleanup();
    } catch (error) {
      logError("[ZoteroScribe] feature cleanup failed", win, error);
    }
  }
  addon.data.cleanups.clear();
  readerCleanup?.();
  readerCleanup = undefined;
  connectorCleanup?.();
  connectorCleanup = undefined;
  addon.data.alive = false;
  ztoolkit.unregisterAll();
  delete (Zotero as unknown as Record<string, unknown>)[config.addonInstance];
}

async function onMainWindowLoad(win: Window): Promise<void> {
  if (addon.data.cleanups.has(win)) return;
  const chatCleanup = installChatFeature({
    addon: addon as Addon,
    window: win,
  });
  let menuCleanup: (() => void) | undefined;
  try {
    menuCleanup = installMenuFeature({ addon: addon as Addon, window: win });
  } catch (error) {
    logError("[ZoteroScribe] menu feature failed", error);
  }
  const cleanup = () => {
    menuCleanup?.();
    chatCleanup();
  };
  addon.data.cleanups.set(win, cleanup);
}

async function onMainWindowUnload(win: Window): Promise<void> {
  const cleanup = addon.data.cleanups.get(win);
  if (!cleanup) return;
  addon.data.cleanups.delete(win);
  cleanup();
}

async function onNotify(
  _event: string,
  _type: string,
  _ids: Array<string | number>,
  _extraData: { [key: string]: unknown },
): Promise<void> {}

async function onPrefsEvent(
  type: string,
  data: { window: Window },
): Promise<void> {
  if (type === "load") await registerPreferences(data.window);
}

function onShortcuts(_type: string): void {}

function onDialogEvents(_type: string): void {}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onNotify,
  onPrefsEvent,
  onShortcuts,
  onDialogEvents,
};
