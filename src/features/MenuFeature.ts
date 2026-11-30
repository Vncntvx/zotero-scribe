import type Addon from "../addon";
import type { MeetApi } from "../core/Meet";
import { openStandaloneChat } from "./StandaloneWindow";
import { getString } from "../utils/locale";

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
    const entries: Array<[string, string, () => Promise<void> | void]> = [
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
        () =>
          askSelected(
            "请为所选文献生成结构化阅读大纲，列出核心论点、证据、方法与可延伸问题。",
          ),
      ],
    ];
    for (const [label, id, action] of entries) {
      const item = doc.createXULElement("menuitem");
      item.id = id;
      item.setAttribute("label", label);
      item.addEventListener("command", () => void action());
      popup.appendChild(item);
      created.push(item);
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
    for (const node of created) node.remove();
  };
}
