import type Addon from "../addon";
import { config } from "../../package.json";
import type { ContextDocument } from "../types";
import { getString } from "../utils/locale";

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
  params: { annotation?: { text?: string } };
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

  const selectionHandler = (event: ReaderEvent) => {
    const text = event.params.annotation?.text?.trim();
    if (!text) return;
    const button = event.doc.createElement("button");
    button.type = "button";
    button.textContent = getString("reader-selection-button");
    button.setAttribute(
      "style",
      [
        "appearance:none",
        "margin:4px",
        "padding:3px 8px",
        "border:1px solid var(--color-border50,#ccc)",
        "border-radius:5px",
        "background:var(--material-button,#fff)",
        "color:var(--fill-primary,#222)",
        "cursor:pointer",
        "font:inherit",
        "font-size:11px",
      ].join(";"),
    );
    button.addEventListener("click", () => {
      const target = addon.activeView() ?? addon.firstView();
      if (!target) return;
      target.show();
      void target.ask(getString("reader-selection-prompt", { args: { text } }));
    });
    event.append(button);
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
