import { config } from "../../package.json";
import type Addon from "../addon";
import type { MeetApi } from "../core/Meet";
import { openStandaloneChat } from "./StandaloneWindow";
import { getString } from "../utils/locale";
import { getPref } from "../utils/prefs";

interface FeatureContext {
  addon: Addon;
  window: Window;
}

/**
 * Item and Tools menus. Each command delegates to the chat view and Zotero
 * context service; no menu handler contains its own prompt transport.
 */
export function installMenuFeature({
  addon,
  window,
}: FeatureContext): () => void {
  const doc = window.document;
  const host = doc.querySelector("#zotero-itemmenu");
  const tools = doc.querySelector("#menu_ToolsPopup");
  const created: Element[] = [];
  const observers = new Map<symbol, Element[]>();
  const meet = (window as Window & { Meet?: MeetApi }).Meet;
  const builtinActions = meet?.Global?.builtinActions as
    | Record<string, (items: unknown[]) => Promise<unknown> | unknown>
    | undefined;

  const runBuiltin = async (name: string) => {
    const action = builtinActions?.[name];
    if (!action || !meet?.Zotero) return;
    const items = meet.Zotero.selectedItems();
    await action(items);
  };

  const askSelected = async (prompt: string) => {
    const meet = (window as Window & { Meet?: MeetApi }).Meet;
    const view = addon.data.views.get(window);
    if (!meet || !view) return;
    view.show();
    const items = meet.Zotero.selectedItems();
    const documents = await meet.Zotero.contextForItems(items);
    await view.ask(prompt, documents, []);
  };

  if (host) {
    const menu = doc.createXULElement("menu");
    menu.id = "zoteroscribe-itemmenu";
    menu.setAttribute("label", getString("menu-title"));
    const popup = doc.createXULElement("menupopup");
    popup.id = "zoteroscribe-itemmenu-popup";
    const entries: Array<
      [string, string, () => Promise<void> | void, string?]
    > = [
      [
        getString("menu-open-chat"),
        "zoteroscribe-menu-open-chat",
        () => addon.data.views.get(window)?.show(),
      ],
      [
        getString("menu-standalone"),
        "zoteroscribe-menu-standalone",
        () => {
          openStandaloneChat(addon);
        },
      ],
      [
        getString("menu-summarize"),
        "zoteroscribe-menu-summarize",
        () =>
          askSelected(
            "请总结所选文献的研究问题、方法、主要结论与局限；按文献分节输出。",
          ),
      ],
      [
        getString("menu-translate"),
        "zoteroscribe-menu-translate",
        () =>
          askSelected("请把所选文献的摘要翻译为简体中文，保留术语和引用编号。"),
      ],
      [
        getString("menu-outline"),
        "zoteroscribe-menu-outline",
        () => runBuiltin("generateAIOutlines"),
        "AIOutline.enable",
      ],
      [
        getString("menu-ai-annotation"),
        "zoteroscribe-menu-annotation",
        () => runBuiltin("generateAIAnnotations"),
        "AIAnnotation.enable",
      ],
      [
        getString("menu-literature-overview"),
        "zoteroscribe-menu-overview",
        () => runBuiltin("generatePDFCanvases"),
        "obsidianCanvas.enable",
      ],
      [
        getString("menu-ai-notes"),
        "zoteroscribe-menu-notes",
        () => runBuiltin("generateAIFilledNotes"),
      ],
    ];
    const featureItems = new Map<string, HTMLElement[]>();
    for (const [label, id, action, pref] of entries) {
      const item = doc.createXULElement("menuitem") as HTMLElement;
      item.id = id;
      item.setAttribute("label", label);
      if (pref) {
        item.hidden = getPref(pref) === false;
        const list = featureItems.get(pref) ?? [];
        list.push(item);
        featureItems.set(pref, list);
      }
      item.addEventListener("command", () => void action());
      popup.appendChild(item);
      created.push(item);
    }
    for (const [pref, items] of featureItems) {
      const key = `${config.prefsPrefix}.${pref}`;
      const handler = () => {
        const enabled = getPref(pref) !== false;
        for (const item of items) item.hidden = !enabled;
      };
      const symbol = Zotero.Prefs.registerObserver(key, handler, true);
      observers.set(symbol, items);
    }
    menu.appendChild(popup);
    host.appendChild(menu);
    created.push(menu);
  }

  if (tools) {
    const item = doc.createXULElement("menuitem");
    item.id = "zoteroscribe-tools-open-chat";
    item.setAttribute("label", getString("tools-open-chat"));
    item.addEventListener("command", () =>
      addon.data.views.get(window)?.toggle(),
    );
    tools.appendChild(item);
    created.push(item);
  }

  return () => {
    for (const symbol of observers.keys()) {
      Zotero.Prefs.unregisterObserver(symbol);
    }
    for (const node of created) node.remove();
  };
}
