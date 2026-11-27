import {
  BasicTool,
  makeHelperTool,
  ProgressWindowHelper,
  UITool,
  unregister,
} from "zotero-plugin-toolkit";
import { config } from "../../package.json";

export { createZToolkit };

function createZToolkit() {
  const toolkit = new ZoteroToolkit();
  toolkit.basicOptions.log.prefix = `[${config.addonName}]`;
  toolkit.basicOptions.log.disableConsole = __env__ === "production";
  toolkit.UI.basicOptions.ui.enableElementJSONLog = __env__ === "development";
  toolkit.UI.basicOptions.ui.enableElementDOMLog = __env__ === "development";
  toolkit.basicOptions.api.pluginID = config.addonID;
  toolkit.ProgressWindow.setIconURI(
    "default",
    `chrome://${config.addonRef}/content/icons/favicon.png`,
  );
  return toolkit;
}

/**
 * Minimal toolkit surface used by this plugin. Keeping the helper list explicit
 * makes the runtime dependency visible and avoids bundling unused modules.
 */
class ZoteroToolkit extends BasicTool {
  UI: UITool;
  ProgressWindow: typeof ProgressWindowHelper;

  constructor() {
    super();
    this.UI = new UITool(this);
    this.ProgressWindow = makeHelperTool(ProgressWindowHelper, this);
  }

  unregisterAll(): void {
    unregister(this);
  }
}
