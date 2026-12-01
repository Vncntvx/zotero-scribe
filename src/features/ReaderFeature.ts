import type Addon from "../addon";
import { config } from "../../package.json";
import type { ContextDocument } from "../types";
import { getString } from "../utils/locale";
import { getPref } from "../utils/prefs";

interface FeatureContext {
  addon: Addon;
}

type ReaderEvent = {
  reader: {
    itemID?: number;
    _title?: string;
    _iframeWindow?: Window;
  };
  doc: Document;
  params: {
    annotation?: { text?: string };
    originalEvent?: { altKey?: boolean };
  };
  append: (...nodes: Array<Node | string>) => void;
};

let activeCleanup: (() => void) | undefined;

/**
 * Reader integration: a toolbar button opens an item-scoped chat, and selection
 * popups can send selected text directly to the panel.
 */
export function installReaderFeature({ addon }: FeatureContext): () => void {
  if (activeCleanup) return () => {};
  const toolbarHandler = (event: ReaderEvent) => {
    const button = event.doc.createElement("button");
    button.type = "button";
    button.title = getString("reader-toolbar-title");
    button.setAttribute(
      "style",
      [
        "appearance:none",
        "border:0",
        "background:transparent",
        "padding:4px 6px",
        "cursor:pointer",
        "border-radius:4px",
        "color:var(--fill-secondary)",
        "font:inherit",
      ].join(";"),
    );
    button.textContent = getString("reader-toolbar-button");
    button.addEventListener("click", async () => {
      const target = addon.activeView() ?? addon.firstView();
      if (!target) return;
      target.show();
      const meet = addon.data.meets.get(target.window);
      const documents: ContextDocument[] = [];
      if (meet && event.reader.itemID) {
        documents.push(
          ...(await meet.Zotero.pdf2documents(event.reader.itemID, {
            startPageIndex: 0,
            endPageIndex: 29,
          }).catch(() => [])),
        );
      }
      await target.ask(
        getString("reader-summary-prompt", {
          args: { title: event.reader._title ?? "" },
        }),
        documents,
      );
    });
    event.append(button);
  };

  const selections = new Map<string, string[]>();
  const selectionHandler = (event: ReaderEvent) => {
    if (getPref("UI.reader") === false) return;
    const text = event.params.annotation?.text?.trim();
    if (!text) return;
    const key = String(event.reader.itemID ?? event.reader._title ?? "reader");
    const alt = Boolean(event.params.originalEvent?.altKey);
    if (getPref("reader.continuousSelection.enable") === true && alt) {
      const list = selections.get(key) ?? [];
      list.push(text);
      selections.set(key, list);
      const chip = event.doc.createElement("button");
      chip.type = "button";
      chip.textContent = `已收集 ${list.length} 段，提问`;
      styleSelectionButton(chip, true);
      chip.addEventListener("click", () => {
        const target = addon.activeView() ?? addon.firstView();
        if (!target) return;
        target.show();
        const prompt = getString("reader-selection-prompt");
        const excerpts = list
          .map((item, index) => `[片段 ${index + 1}] ${item}`)
          .join("\n\n");
        selections.delete(key);
        void target.ask(`${prompt}\n\n${excerpts}`);
      });
      event.append(chip);
      return;
    }
    const prompts = readQuickPrompts();
    for (const entry of prompts.slice(0, 4)) {
      const button = event.doc.createElement("button");
      button.type = "button";
      button.textContent = entry.name;
      styleSelectionButton(button);
      button.addEventListener("click", () => {
        const target = addon.activeView() ?? addon.firstView();
        if (!target) return;
        target.show();
        void target.ask(`${entry.text}\n\n${text}`);
      });
      event.append(button);
    }
  };

  Zotero.Reader.registerEventListener(
    "renderToolbar",
    toolbarHandler as never,
    config.addonID,
  );
  Zotero.Reader.registerEventListener(
    "renderTextSelectionPopup",
    selectionHandler as never,
    config.addonID,
  );

  const cleanup = () => {
    Zotero.Reader.unregisterEventListener(
      "renderToolbar",
      toolbarHandler as never,
    );
    Zotero.Reader.unregisterEventListener(
      "renderTextSelectionPopup",
      selectionHandler as never,
    );
    if (activeCleanup === cleanup) activeCleanup = undefined;
  };
  activeCleanup = cleanup;
  return cleanup;
}

function styleSelectionButton(
  button: HTMLButtonElement,
  primary = false,
): void {
  button.setAttribute(
    "style",
    [
      "appearance:none",
      "margin:4px",
      "padding:3px 8px",
      "border:1px solid var(--color-border50,#ccc)",
      "border-radius:5px",
      `background:${primary ? "var(--accent-blue,#2563eb)" : "var(--material-button,#fff)"}`,
      `color:${primary ? "#fff" : "var(--fill-primary,#222)"}`,
      "cursor:pointer",
      "font:inherit",
      "font-size:11px",
    ].join(";"),
  );
}

function readQuickPrompts(): Array<{ name: string; text: string }> {
  const raw = String(getPref("prompt.text") ?? "[]");
  try {
    const parsed = JSON.parse(raw) as Array<{ name?: string; text?: string }>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => typeof entry?.name === "string" && entry.name.trim())
      .map((entry) => ({
        name: String(entry.name),
        text: String(entry.text ?? ""),
      }))
      .filter((entry) => entry.text.trim());
  } catch {
    return [];
  }
}
