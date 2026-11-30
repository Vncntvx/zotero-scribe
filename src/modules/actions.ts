interface ActionItem {
  id?: number;
  getDisplayTitle?: () => string;
  getField?: (field: string) => string;
  getNote?: () => string;
  isPDFAttachment?: () => boolean;
  isRegularItem?: () => boolean;
  getBestAttachment?: () => Promise<ActionItem | null | undefined>;
}

interface ContextDocument {
  pageContent?: string;
  metadata?: { id?: number; title?: string };
}

interface MeetZotero {
  items2documents?: (items: ActionItem[]) => ContextDocument[];
  pdf2documents?: (
    itemID: number,
    options?: { startPageIndex?: number; endPageIndex?: number },
  ) => Promise<ContextDocument[]>;
  getPDFPageCount?: (itemID: number) => Promise<number>;
}

interface ChatViews {
  ask?: (
    prompt: string,
    documents?: ContextDocument[],
    images?: unknown[],
  ) => Promise<unknown>;
  show?: () => void;
}

interface MeetLike {
  Global?: {
    views?: ChatViews;
    builtinActions?: Record<string, unknown>;
  };
  Zotero?: MeetZotero;
}

interface InstallContext {
  addon: unknown;
  window: Window;
}

const MAX_ITEMS = 12;
const MAX_PDF_PAGES = 30;

function selectedTitles(items: ActionItem[]): string {
  return items
    .map((item) => {
      try {
        return item.getDisplayTitle?.() || item.getField?.("title") || "";
      } catch {
        return "";
      }
    })
    .filter(Boolean)
    .join("\n");
}

async function pdfID(item: ActionItem): Promise<number | undefined> {
  if (item.isPDFAttachment?.()) return item.id;
  if (item.isRegularItem?.() && item.getBestAttachment) {
    const attachment = await item.getBestAttachment();
    if (attachment?.isPDFAttachment?.()) return attachment.id;
  }
  return undefined;
}

async function contextDocuments(
  meet: MeetLike,
  items: ActionItem[],
): Promise<ContextDocument[]> {
  const api = meet.Zotero;
  if (!api) return [];
  const documents: ContextDocument[] = [];
  for (const item of items.slice(0, MAX_ITEMS)) {
    try {
      const id = await pdfID(item);
      if (id !== undefined && api.pdf2documents) {
        let pageCount: number | undefined;
        try {
          pageCount = await api.getPDFPageCount?.(id);
        } catch {
          pageCount = undefined;
        }
        const options =
          pageCount && pageCount > 0
            ? {
                startPageIndex: 0,
                endPageIndex: Math.min(pageCount - 1, MAX_PDF_PAGES - 1),
              }
            : undefined;
        const converted = await api.pdf2documents(id, options);
        if (converted.length) {
          documents.push(...converted);
          continue;
        }
      }
      if (api.items2documents) {
        documents.push(...api.items2documents([item]));
      }
    } catch {
      // One unreadable attachment must not abort the whole action.
      if (api.items2documents) {
        try {
          documents.push(...api.items2documents([item]));
        } catch {
          // Leave this item out when even metadata conversion fails.
        }
      }
    }
  }
  return documents;
}

function noteContext(items: ActionItem[]): string {
  const notes = items
    .filter((item) => typeof item.getNote === "function")
    .map((item) => {
      try {
        return String(item.getNote?.() || "")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  return notes.join("\n\n");
}

export const BUILTIN_ACTIONS_MARKER = "builtin-actions";

/**
 * Built-in replacements for the former protected actions.
 *
 * They run through the regular chat view, attach the selected items' PDF
 * context, and need no entitlement, activation or encrypted module.
 * Registering them per main window mirrors the lifecycle of the chat runtime.
 */
export function installBuiltinActions({ window }: InstallContext): () => void {
  const meet = (window as Window & { Meet?: MeetLike }).Meet;
  if (!meet?.Global) {
    throw new Error("Chat runtime is not ready for built-in actions.");
  }
  const views = meet.Global.views;
  const ask = async (prompt: string, items: ActionItem[]) => {
    if (!views || typeof views.ask !== "function") {
      throw new Error("Chat view is not ready.");
    }
    try {
      views.show?.();
    } catch {
      // Showing the panel is best-effort; asking still works when hidden.
    }
    const documents = await contextDocuments(meet, items);
    return views.ask(prompt, documents, []);
  };

  const builtinActions = {
    generateAIOutlines: (items: ActionItem[]) =>
      ask(
        "请为以下文献生成结构化阅读大纲，按章节列出核心论点、方法与结论；引用原文时保留可定位的句子：\n\n" +
          selectedTitles(items),
        items,
      ),
    generateAIFilledNotes: (items: ActionItem[]) => {
      const notes = noteContext(items);
      return ask(
        "请根据所选文献和笔记内容补全阅读笔记，区分已有内容与新增内容，不要编造原文没有的结论：\n\n" +
          selectedTitles(items) +
          (notes ? `\n\n已有笔记：\n${notes}` : ""),
        items,
      );
    },
    generateAIAnnotations: (items: ActionItem[]) =>
      ask(
        "请针对以下文献给出可定位的标注建议。每条建议必须包含原文逐字句子、标注理由和颜色；只输出可验证的原文句子：\n\n" +
          selectedTitles(items),
        items,
      ),
    generatePDFCanvases: (items: ActionItem[]) =>
      ask(
        "请生成文献鸟瞰：主题、方法谱系、主要争议与关联文献建议；以结构化 Markdown 输出：\n\n" +
          selectedTitles(items),
        items,
      ),
  };

  meet.Global.builtinActions = builtinActions;
  Object.defineProperty(builtinActions, "builtinActions", {
    value: BUILTIN_ACTIONS_MARKER,
    enumerable: false,
  });
  return () => {
    if (meet.Global?.builtinActions === builtinActions) {
      meet.Global.builtinActions = undefined;
    }
  };
}
