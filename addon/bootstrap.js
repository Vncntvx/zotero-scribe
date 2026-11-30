/** Bootstrap entry for the supported Zotero 10 runtime. */

var chromeHandle;

function install(data, reason) {}

async function startup({ rootURI }, reason) {
  // Updates reuse the XPI path. Drop this archive's cached reader before the
  // bundle is loaded so code and packaged assets come from the same XPI.
  if (rootURI.startsWith("jar:")) {
    const xpiFile = Services.io
      .newURI(rootURI)
      .QueryInterface(Components.interfaces.nsIJARURI)
      .JARFile.QueryInterface(Components.interfaces.nsIFileURL).file;
    Services.obs.notifyObservers(xpiFile, "flush-cache-entry");
  }

  var aomStartup = Components.classes[
    "@mozilla.org/addons/addon-manager-startup;1"
  ].getService(Components.interfaces.amIAddonManagerStartup);
  var manifestURI = Services.io.newURI(rootURI + "manifest.json");
  chromeHandle = aomStartup.registerChrome(manifestURI, [
    ["content", "__addonRef__", rootURI + "content/"],
  ]);

  /**
   * Global variables for plugin code.
   * The `_globalThis` is the global root variable of the plugin sandbox environment
   * and all child variables assigned to it is globally accessible.
   * See `src/index.ts` for details.
   */
  const ctx = {
    rootURI,
    // Keep the hidden-window fallback available after macOS closes the last
    // main window while the plugin sandbox and its cleanup callbacks survive.
    Services,
  };
  ctx._globalThis = ctx;

  // Script bytecode has a separate URI-keyed cache. Flushing the XPI alone
  // would otherwise let a stale bundle survive an update.
  Services.scriptloader.loadSubScriptWithOptions(
    `${rootURI}/content/scripts/__addonRef__.js`,
    { target: ctx, ignoreCache: true },
  );
  // Match the Zotero bootstrap/template lifecycle contract: startup must
  // resolve only after the plugin's UI is initialized. Returning early here
  // creates races between Zotero's add-on state and our menus/preferences.
  await Zotero.__addonInstance__.hooks.onStartup();
}

async function onMainWindowLoad({ window }, reason) {
  // Match the Zotero bootstrap/template lifecycle contract: the window
  // manager waits until feature startup has settled before using the window.
  await Zotero.__addonInstance__?.hooks.onMainWindowLoad(window);
}

async function onMainWindowUnload({ window }, reason) {
  await Zotero.__addonInstance__?.hooks.onMainWindowUnload(window);
}

async function shutdown({ rootURI }, reason) {
  // Let the process exit handle final teardown on application shutdown. On
  // disable/uninstall, run the full plugin cleanup before dropping chrome.
  if (reason === APP_SHUTDOWN) return;
  await Zotero.__addonInstance__?.hooks.onShutdown();

  // Cc["@mozilla.org/intl/stringbundle;1"]
  //   .getService(Components.interfaces.nsIStringBundleService)
  //   .flushBundles();

  // Cu.unload(`${rootURI}/content/scripts/__addonRef__.js`);
  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

async function uninstall(data, reason) {}
