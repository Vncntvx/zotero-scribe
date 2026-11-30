import type { ContextDocument } from "../types";
import { CitationService } from "../citation/CitationService";
import { ResultSetStore } from "./ResultSetStore";
import { logError } from "../utils/log";

interface ItemLike {
  id?: number;
  key?: string;
  libraryID?: number;
  isPDFAttachment?: () => boolean;
  isRegularItem?: () => boolean;
  isNote?: () => boolean;
  getDisplayTitle?: () => string;
  getField?: (field: string) => string;
  setField?: (field: string, value: string) => void;
  getNotes?: () => unknown;
  getAttachments?: () => unknown;
  getBestAttachment?: () => Promise<unknown>;
  getFilePathAsync?: () => Promise<string | false>;
  getAnnotations?: () => unknown;
  getTags?: () => Array<{ tag: string }>;
  parentItemID?: number;
  parentID?: number;
  setNote?: (html: string) => void;
  getNote?: () => string;
  addTag?: (tag: string) => void;
  removeTag?: (tag: string) => void;
  addRelatedItem?: (item: ItemLike) => void;
  removeRelatedItem?: (item: ItemLike) => void;
  relatedItems?: string[];
  deleted?: boolean;
  saveTx?: () => Promise<unknown>;
}

interface CollectionLike {
  id?: number;
  name?: string;
  libraryID?: number;
  parentID?: number;
  deleted?: boolean;
  saveTx?: () => Promise<unknown>;
  eraseTx?: () => Promise<unknown>;
  getChildItems?: (recursive?: boolean) => number[];
}

interface PDFTextResult {
  text?: string;
}

export interface ReaderContext {
  itemID?: number;
  title?: string;
  selection?: string;
}

/**
 * All Zotero domain access lives here. UI code never reaches into Zotero
 * internals directly, which keeps the chat and action layers replaceable.
 */
export class ZoteroService {
  public readonly citations = new CitationService();
  public readonly results = new ResultSetStore();

  public items2documents(items: ItemLike[]): ContextDocument[] {
    return items.slice(0, 32).map((item) => {
      const title = safe(() => item.getDisplayTitle?.(), "") || "Untitled";
      const authors = safe(() => item.getField?.("firstCreator"), "");
      const year = String(safe(() => item.getField?.("date"), "") ?? "").slice(
        0,
        4,
      );
      const publication = safe(() => item.getField?.("publicationTitle"), "");
      const doi = safe(() => item.getField?.("DOI"), "");
      const abstract = safe(() => item.getField?.("abstractNote"), "");
      const lines = [
        `Title: ${title}`,
        authors && `Authors: ${authors}`,
        year && `Year: ${year}`,
        publication && `Publication: ${publication}`,
        doi && `DOI: ${doi}`,
        abstract && `Abstract: ${abstract}`,
      ].filter(Boolean);
      return {
        pageContent: lines.join("\n").trim() || title,
        metadata: {
          type: "item",
          id: item.id,
          key: item.key,
          title,
          author: authors,
          year,
          publication,
          doi,
          libraryID: item.libraryID,
        },
      };
    });
  }

  public async pdf2documents(
    itemID: number,
    options: { startPageIndex?: number; endPageIndex?: number } = {},
  ): Promise<ContextDocument[]> {
    const text = await this.readPDFText(itemID);
    if (!text.trim()) return [];
    const pages = splitPages(text);
    const start = Math.max(0, options.startPageIndex ?? 0);
    const end = Math.max(start, options.endPageIndex ?? pages.length - 1);
    return pages.slice(start, end + 1).map((page, index) => ({
      pageContent: page.trim(),
      metadata: {
        type: "pdf",
        id: itemID,
        pageNumber: start + index + 1,
        title: this.itemTitle(itemID),
      },
    }));
  }

  public async getPDFPageCount(itemID: number): Promise<number> {
    const text = await this.readPDFText(itemID);
    return text.trim() ? splitPages(text).length : 0;
  }

  public async readPDFText(itemID: number): Promise<string> {
    try {
      const result = (await (
        Zotero as unknown as {
          PDFWorker: {
            getFullText: (id: number) => Promise<string | PDFTextResult>;
          };
        }
      ).PDFWorker.getFullText(itemID)) as string | PDFTextResult;
      return typeof result === "string" ? result : (result?.text ?? "");
    } catch (error) {
      logError("[ZoteroScribe] PDF text extraction failed", itemID, error);
      return "";
    }
  }

  public selectedItems(): ItemLike[] {
    try {
      const pane = Zotero.getMainWindow()?.ZoteroPane;
      return (pane?.getSelectedItems?.() ?? []) as unknown as ItemLike[];
    } catch {
      return [];
    }
  }

  public selectedCollection(): CollectionLike | undefined {
    try {
      const pane = Zotero.getMainWindow()?.ZoteroPane;
      return (pane?.getSelectedCollection?.() ?? undefined) as
        CollectionLike | undefined;
    } catch {
      return undefined;
    }
  }

  public async libraryItems(limit = 2000): Promise<ItemLike[]> {
    try {
      const libraryID = Zotero.Libraries.userLibraryID;
      const raw = await Promise.resolve(
        Zotero.Items.getAll(libraryID, true) as unknown,
      );
      const items = Array.isArray(raw)
        ? (raw as ItemLike[])
        : raw && typeof raw === "object"
          ? (Object.values(raw) as ItemLike[])
          : [];
      return items.filter((item) => item.isRegularItem?.()).slice(0, limit);
    } catch {
      return [];
    }
  }

  public async createStandaloneNote(
    html: string,
    collectionID?: number,
  ): Promise<ItemLike | undefined> {
    const note = new Zotero.Item("note");
    note.setNote(html);
    note.addTag("Zotero Scribe");
    await note.saveTx();
    if (collectionID) {
      const writable = note as unknown as {
        addToCollection?: (id: number) => void;
        saveTx?: () => Promise<unknown>;
      };
      writable.addToCollection?.(collectionID);
      await writable.saveTx?.();
    }
    return note as unknown as ItemLike;
  }

  public async item(itemID: number): Promise<ItemLike | undefined> {
    try {
      return (await Zotero.Items.getAsync(itemID)) as unknown as
        ItemLike | undefined;
    } catch {
      return undefined;
    }
  }

  public async bestPDF(item: ItemLike): Promise<ItemLike | undefined> {
    if (item.isPDFAttachment?.()) return item;
    if (!item.isRegularItem?.()) return undefined;
    try {
      const attachment = (await item.getBestAttachment?.()) as
        ItemLike | undefined;
      return attachment?.isPDFAttachment?.() ? attachment : undefined;
    } catch {
      return undefined;
    }
  }

  public async contextForItems(items: ItemLike[]): Promise<ContextDocument[]> {
    const documents: ContextDocument[] = [];
    for (const item of items.slice(0, 12)) {
      const pdf = await this.bestPDF(item);
      if (pdf?.id) {
        try {
          const pageCount = await this.getPDFPageCount(pdf.id);
          const converted = await this.pdf2documents(pdf.id, {
            startPageIndex: 0,
            endPageIndex: Math.min(pageCount - 1, 29),
          });
          documents.push(...converted);
          continue;
        } catch {
          // Metadata is still useful when a PDF cannot be parsed.
        }
      }
      documents.push(...this.items2documents([item]));
    }
    return documents;
  }

  public async notesForItems(items: ItemLike[]): Promise<string> {
    const lines: string[] = [];
    for (const item of items) {
      const ids = (safe(() => item.getNotes?.(), []) ?? []) as number[];
      for (const id of ids) {
        const note = await this.item(id);
        const content = safe(() => note?.getField?.("note"), "");
        if (content) lines.push(stripHTML(content));
      }
      const direct = safe(() => item.getField?.("note"), "");
      if (direct) lines.push(stripHTML(direct));
    }
    return lines.join("\n\n").trim();
  }

  public async createNote(
    parent: ItemLike,
    html: string,
    tags: string[] = ["Zotero Scribe"],
  ): Promise<ItemLike | undefined> {
    const parentID =
      parent.isPDFAttachment?.() && parent.parentItemID
        ? parent.parentItemID
        : parent.parentID || parent.id;
    if (!parentID) return undefined;
    const note = new Zotero.Item("note");
    note.parentID = parentID;
    note.setNote(html);
    for (const tag of tags) note.addTag(tag);
    await note.saveTx();
    return note as unknown as ItemLike;
  }

  public async annotations(item: ItemLike): Promise<ItemLike[]> {
    const ids = (safe(() => item.getAnnotations?.(), []) ?? []) as number[];
    const annotations: ItemLike[] = [];
    for (const id of ids) {
      const annotation = await this.item(id);
      if (annotation) annotations.push(annotation);
    }
    return annotations;
  }

  public async search(query: string, limit = 20): Promise<ItemLike[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    try {
      const search = new Zotero.Search();
      search.addCondition("quicksearch", "contains", trimmed);
      const ids = (await search.search()) as number[];
      const items: ItemLike[] = [];
      for (const id of ids.slice(0, limit)) {
        const item = await this.item(id);
        if (item) items.push(item);
      }
      return items;
    } catch (error) {
      logError("[ZoteroScribe] search failed", error);
      return [];
    }
  }

  public advancedSearch(
    conditions: Array<{
      field: string;
      operator: string;
      value?: string;
    }>,
    options: {
      joinMode?: "all" | "any";
      libraryID?: number;
      limit?: number;
      sortField?: string;
      sortDirection?: "asc" | "desc";
    } = {},
  ): Promise<ItemLike[]> {
    try {
      const search = new Zotero.Search();
      if (options.libraryID) {
        (search as unknown as { libraryID: number }).libraryID =
          options.libraryID;
      }
      if (options.joinMode === "any") {
        (search as unknown as { joinMode: string }).joinMode = "any";
      }
      for (const condition of conditions) {
        (
          search.addCondition as (
            field: string,
            operator: string,
            value?: string,
          ) => void
        )(condition.field, condition.operator, condition.value ?? "");
      }
      return search.search().then(async (ids) => {
        const items: ItemLike[] = [];
        for (const id of (ids as number[]).slice(0, options.limit ?? 100)) {
          const item = await this.item(id);
          if (item) items.push(item);
        }
        if (options.sortField) {
          const direction = options.sortDirection === "desc" ? -1 : 1;
          items.sort((left, right) => {
            const leftValue = String(
              left.getField?.(options.sortField!) ??
                left.getDisplayTitle?.() ??
                "",
            );
            const rightValue = String(
              right.getField?.(options.sortField!) ??
                right.getDisplayTitle?.() ??
                "",
            );
            return leftValue.localeCompare(rightValue) * direction;
          });
        }
        return items;
      });
    } catch (error) {
      logError("[ZoteroScribe] advanced search failed", error);
      return Promise.resolve([]);
    }
  }

  public collections(
    libraryID = Zotero.Libraries.userLibraryID,
  ): CollectionLike[] {
    try {
      return (
        Zotero.Collections as unknown as {
          getCollections: (id: number) => CollectionLike[];
        }
      ).getCollections(libraryID);
    } catch {
      return [];
    }
  }

  public collection(id: number): CollectionLike | undefined {
    try {
      return (
        Zotero.Collections as unknown as {
          get: (id: number) => CollectionLike | false;
        }
      ).get(id) as CollectionLike | undefined;
    } catch {
      return undefined;
    }
  }

  public async createCollection(
    name: string,
    parentCollectionId?: number,
    libraryID = Zotero.Libraries.userLibraryID,
  ): Promise<CollectionLike> {
    const collection = new Zotero.Collection();
    const writable = collection as unknown as {
      libraryID: number;
      name: string;
      parentID?: number;
      saveTx: () => Promise<unknown>;
    };
    writable.libraryID = libraryID;
    writable.name = name;
    if (parentCollectionId) writable.parentID = parentCollectionId;
    await writable.saveTx();
    return collection as unknown as CollectionLike;
  }

  public async renameCollection(id: number, name: string): Promise<boolean> {
    const collection = this.collection(id);
    if (!collection) return false;
    (collection as unknown as { name: string }).name = name;
    await collection.saveTx?.();
    return true;
  }

  public async trashCollection(id: number): Promise<boolean> {
    const collection = this.collection(id);
    if (!collection) return false;
    (collection as unknown as { deleted: boolean }).deleted = true;
    await collection.saveTx?.();
    return true;
  }

  public async moveItemsToCollection(
    itemIds: number[],
    collectionId: number,
    move = false,
    fromCollectionId?: number,
  ): Promise<{
    success: number[];
    failed: Array<{ itemId: number; error: string }>;
  }> {
    const success: number[] = [];
    const failed: Array<{ itemId: number; error: string }> = [];
    for (const itemId of [...new Set(itemIds)]) {
      try {
        const item = await this.item(itemId);
        if (!item) throw new Error(`Item ${itemId} not found`);
        const writable = item as unknown as {
          addToCollection: (id: number) => void;
          removeFromCollection?: (id: number) => void;
          saveTx: () => Promise<unknown>;
        };
        if (move && fromCollectionId) {
          writable.removeFromCollection?.(fromCollectionId);
        }
        writable.addToCollection(collectionId);
        await writable.saveTx();
        success.push(itemId);
      } catch (error) {
        failed.push({
          itemId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { success, failed };
  }

  public async ensureCollectionAndMoveItems(
    itemIds: number[],
    name: string,
    options: {
      parentCollectionId?: number;
      libraryID?: number;
      move?: boolean;
      fromCollectionId?: number;
    } = {},
  ): Promise<{
    collectionId: number;
    result: Awaited<ReturnType<ZoteroService["moveItemsToCollection"]>>;
  }> {
    const existing = this.collections(options.libraryID).find(
      (collection) =>
        collection.name === name &&
        (options.parentCollectionId
          ? collection.parentID === options.parentCollectionId
          : true),
    );
    const collection =
      existing ??
      (await this.createCollection(
        name,
        options.parentCollectionId,
        options.libraryID,
      ));
    if (!collection.id) throw new Error("New collection has no id.");
    return {
      collectionId: collection.id,
      result: await this.moveItemsToCollection(
        itemIds,
        collection.id,
        options.move,
        options.fromCollectionId,
      ),
    };
  }

  public async setItemFields(
    itemId: number,
    fields: Record<string, string>,
  ): Promise<{ itemId: number; fields: string[] }> {
    const item = await this.item(itemId);
    if (!item) throw new Error(`Item ${itemId} not found`);
    const applied: string[] = [];
    for (const [field, value] of Object.entries(fields)) {
      if (typeof item.setField !== "function") {
        throw new Error("Item does not support field updates.");
      }
      item.setField(field, String(value));
      applied.push(field);
    }
    await item.saveTx?.();
    return { itemId, fields: applied };
  }

  public async formatShortTitles(
    itemIds: number[],
    separator = " ",
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const itemId of itemIds) {
      const item = await this.item(itemId);
      if (!item) continue;
      const creator = safe(() => item.getField?.("firstCreator"), "") ?? "";
      const year = String(safe(() => item.getField?.("date"), "") ?? "").slice(
        0,
        4,
      );
      const surname = creator.split(",")[0]?.trim() || creator.trim();
      if (!surname && !year) continue;
      await this.setItemFields(itemId, {
        shortTitle: [surname, year].filter(Boolean).join(separator),
      });
      changed.push(itemId);
    }
    return changed;
  }

  public async addTags(itemIds: number[], tags: string[]): Promise<number[]> {
    return this.changeTags(itemIds, tags, "add");
  }

  public async removeTags(
    itemIds: number[],
    tags: string[],
  ): Promise<number[]> {
    return this.changeTags(itemIds, tags, "remove");
  }

  public async clearTags(itemIds: number[]): Promise<number> {
    let count = 0;
    for (const itemId of itemIds) {
      const item = await this.item(itemId);
      if (!item?.getTags) continue;
      for (const tag of item.getTags()) item.removeTag?.(tag.tag);
      await item.saveTx?.();
      count += 1;
    }
    return count;
  }

  private async changeTags(
    itemIds: number[],
    tags: string[],
    mode: "add" | "remove",
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const itemId of itemIds) {
      const item = await this.item(itemId);
      if (!item) continue;
      for (const tag of tags) {
        if (mode === "add") item.addTag?.(tag);
        else item.removeTag?.(tag);
      }
      await item.saveTx?.();
      changed.push(itemId);
    }
    return changed;
  }

  public async addTagsBatch(
    entries: Array<{ itemId: number; tags: string[] }>,
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const entry of entries) {
      changed.push(...(await this.addTags([entry.itemId], entry.tags)));
    }
    return changed;
  }

  public async replaceTagsBatch(
    entries: Array<{ itemId: number; tags: string[] }>,
    preservePrefixes: string[] = [],
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const entry of entries) {
      const item = await this.item(entry.itemId);
      if (!item) continue;
      const preserved = (item.getTags?.() ?? [])
        .map((tag) => tag.tag)
        .filter((tag) =>
          preservePrefixes.some((prefix) => tag.startsWith(prefix)),
        );
      for (const tag of item.getTags?.() ?? []) item.removeTag?.(tag.tag);
      for (const tag of [...preserved, ...entry.tags]) item.addTag?.(tag);
      await item.saveTx?.();
      changed.push(entry.itemId);
    }
    return changed;
  }

  public async addRelatedItems(
    entries: Array<{ itemId: number; relatedItemId: number }>,
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const entry of entries) {
      const left = await this.item(entry.itemId);
      const right = await this.item(entry.relatedItemId);
      if (!left || !right) continue;
      left.addRelatedItem?.(right);
      right.addRelatedItem?.(left);
      await left.saveTx?.();
      await right.saveTx?.();
      changed.push(entry.itemId);
    }
    return changed;
  }

  public async removeRelatedItems(
    entries: Array<{ itemId: number; relatedItemId: number }>,
  ): Promise<number[]> {
    const changed: number[] = [];
    for (const entry of entries) {
      const left = await this.item(entry.itemId);
      const right = await this.item(entry.relatedItemId);
      if (!left || !right) continue;
      left.removeRelatedItem?.(right);
      right.removeRelatedItem?.(left);
      await left.saveTx?.();
      await right.saveTx?.();
      changed.push(entry.itemId);
    }
    return changed;
  }

  public async trashItems(itemIds: number[]): Promise<number[]> {
    const changed: number[] = [];
    for (const itemId of itemIds) {
      const item = await this.item(itemId);
      if (!item || item.deleted) continue;
      (item as unknown as { deleted: boolean }).deleted = true;
      await item.saveTx?.();
      changed.push(itemId);
    }
    return changed;
  }

  public async note(noteId: number): Promise<ItemLike | undefined> {
    return this.item(noteId);
  }

  public async appendToNote(noteId: number, content: string): Promise<boolean> {
    const note = await this.note(noteId);
    if (!note?.getNote || !note.setNote) return false;
    note.setNote(`${note.getNote()}<p>${markdownToHTML(content)}</p>`);
    await note.saveTx?.();
    return true;
  }

  public async updateNote(
    noteId: number,
    content: string,
    options: { replaceRichContent?: boolean; title?: string } = {},
  ): Promise<boolean> {
    const note = await this.note(noteId);
    if (!note?.setNote) return false;
    const html = options.replaceRichContent ? content : markdownToHTML(content);
    note.setNote(html);
    await note.saveTx?.();
    return true;
  }

  public async editNote(
    noteId: number,
    edits: {
      deleteLines?: Array<string | number>;
      deleteSections?: string[];
      replacements?: Array<{ old: string; new: string }>;
    },
  ): Promise<boolean> {
    const note = await this.note(noteId);
    if (!note?.getNote || !note.setNote) return false;
    let html = note.getNote();
    for (const section of edits.deleteSections ?? []) {
      const pattern = new RegExp(
        `<h[1-6][^>]*>${escapeRegExp(section)}</h[1-6]>[\\s\\S]*?(?=<h[1-6]|$)`,
        "i",
      );
      html = html.replace(pattern, "");
    }
    for (const line of edits.deleteLines ?? []) {
      if (typeof line === "string") {
        html = html.replace(new RegExp(escapeRegExp(line), "g"), "");
      }
    }
    for (const replacement of edits.replacements ?? []) {
      html = html.split(replacement.old).join(markdownToHTML(replacement.new));
    }
    note.setNote(html);
    await note.saveTx?.();
    return true;
  }

  public async addAnnotation(options: {
    attachmentId: number;
    text: string;
    color?: string;
    comment?: string;
    tags?: string[];
    page?: number;
    pageIndex?: number;
    rects?: number[][];
  }): Promise<ItemLike> {
    const annotation = new Zotero.Item("annotation");
    const writable = annotation as unknown as {
      parentItemID: number;
      annotationType: string;
      annotationText: string;
      annotationComment?: string;
      annotationColor?: string;
      annotationPageLabel?: string;
      annotationSortIndex?: string;
      annotationPosition: string;
      addTag?: (tag: string) => void;
      saveTx: () => Promise<unknown>;
    };
    writable.parentItemID = options.attachmentId;
    writable.annotationType = "highlight";
    writable.annotationText = options.text;
    if (options.comment) writable.annotationComment = options.comment;
    if (options.color) writable.annotationColor = options.color;
    writable.annotationPageLabel = String(options.page ?? 1);
    writable.annotationSortIndex = `${String(options.page ?? 1).padStart(5, "0")}|000000`;
    writable.annotationPosition = JSON.stringify({
      pageIndex: options.pageIndex ?? Math.max(0, (options.page ?? 1) - 1),
      rects: options.rects ?? [],
    });
    for (const tag of options.tags ?? []) writable.addTag?.(tag);
    await writable.saveTx();
    return annotation as unknown as ItemLike;
  }

  public async addAnnotationsBatch(
    entries: Array<Parameters<ZoteroService["addAnnotation"]>[0]>,
  ): Promise<ItemLike[]> {
    const created: ItemLike[] = [];
    for (const entry of entries) {
      created.push(await this.addAnnotation(entry));
    }
    return created;
  }

  public async updateAnnotation(
    annotationId: number,
    fields: {
      text?: string;
      color?: string;
      comment?: string;
      tags?: string[];
    },
  ): Promise<boolean> {
    const annotation = await this.item(annotationId);
    if (!annotation) return false;
    const writable = annotation as unknown as {
      annotationText?: string;
      annotationColor?: string;
      annotationComment?: string;
      getTags?: () => Array<{ tag: string }>;
      addTag?: (tag: string) => void;
      removeTag?: (tag: string) => void;
      saveTx?: () => Promise<unknown>;
    };
    if (fields.text !== undefined) writable.annotationText = fields.text;
    if (fields.color !== undefined) writable.annotationColor = fields.color;
    if (fields.comment !== undefined)
      writable.annotationComment = fields.comment;
    if (fields.tags) {
      for (const tag of writable.getTags?.() ?? [])
        writable.removeTag?.(tag.tag);
      for (const tag of fields.tags) writable.addTag?.(tag);
    }
    await writable.saveTx?.();
    return true;
  }

  public async removeAnnotation(annotationId: number): Promise<boolean> {
    const annotation = await this.item(annotationId);
    if (!annotation) return false;
    (annotation as unknown as { deleted: boolean }).deleted = true;
    await annotation.saveTx?.();
    return true;
  }

  public async searchPdfText(
    attachmentId: number,
    query: string,
    maxResults = 6,
  ): Promise<Array<Record<string, unknown>>> {
    const documents = await this.pdf2documents(attachmentId);
    const needle = query.trim().toLowerCase();
    if (!needle) throw new Error("A non-empty PDF search query is required.");
    const results: Array<Record<string, unknown>> = [];
    for (const document of documents) {
      const text = String(document.pageContent ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const position = text.toLowerCase().indexOf(needle);
      if (position < 0) continue;
      const snippet = text.slice(
        Math.max(0, position - 220),
        Math.min(text.length, position + needle.length + 320),
      );
      const citation = this.citations.register({
        attachmentId,
        page: Number(document.metadata?.pageNumber ?? 0) || undefined,
        quote: snippet,
        title: this.itemTitle(attachmentId),
      });
      results.push({
        attachmentId,
        page: document.metadata?.pageNumber,
        snippet,
        citationMarker: citation.marker,
      });
      if (results.length >= Math.max(1, Math.min(20, maxResults))) break;
    }
    return results;
  }

  public async extractPdfPages(
    attachmentId: number,
    startPage = 1,
    endPage = 2,
  ): Promise<Array<Record<string, unknown>>> {
    const documents = await this.pdf2documents(attachmentId, {
      startPageIndex: Math.max(0, startPage - 1),
      endPageIndex: Math.max(startPage - 1, endPage - 1),
    });
    return documents.map((document) => {
      const citation = this.citations.register({
        attachmentId,
        page: Number(document.metadata?.pageNumber ?? 0) || undefined,
        quote: document.pageContent.slice(0, 800),
        title: this.itemTitle(attachmentId),
      });
      return {
        ...document,
        citationMarker: citation.marker,
      };
    });
  }

  public async getPdfEvidence(
    attachmentId: number,
    pageLabel?: string,
  ): Promise<Record<string, unknown>> {
    const documents = await this.pdf2documents(attachmentId);
    const pageCount = documents.length;
    const requested = pageLabel
      ? documents.find(
          (document) => String(document.metadata?.pageNumber) === pageLabel,
        )
      : undefined;
    return {
      attachmentId,
      pageCount,
      pageLabels: documents.map((document) =>
        String(document.metadata?.pageNumber ?? ""),
      ),
      requestedPageLabel: pageLabel,
      resolvedPhysicalPage: requested?.metadata?.pageNumber,
      pageLabelUnique: Boolean(requested),
    };
  }

  public async openPdf(attachmentId: number, page?: number): Promise<boolean> {
    const item = await this.item(attachmentId);
    const pdf = item?.isRegularItem?.() ? await this.bestPDF(item) : item;
    if (!pdf?.id) return false;
    await Zotero.Reader.open(
      pdf.id,
      page ? { position: { pageIndex: page - 1 } } : {},
    );
    return true;
  }

  public async closeReaderTab(tabID?: string): Promise<boolean> {
    const tabs = (
      globalThis as unknown as {
        Zotero_Tabs?: {
          _tabs?: Array<{ tabID: string; type?: string; itemID?: number }>;
          selectedID?: string;
          close?: (id: string) => void;
        };
      }
    ).Zotero_Tabs;
    if (!tabs?._tabs?.length) return false;
    const targetID = tabID || tabs.selectedID || "";
    const target = tabs._tabs.find((tab) => tab.tabID === targetID);
    if (!target) return false;
    if (tabID && target.type && target.type !== "reader") return false;
    tabs.close?.(target.tabID);
    return !tabs._tabs?.some((tab) => tab.tabID === target.tabID);
  }

  public async findDuplicateItems(
    itemIds: number[],
    limit = 50,
  ): Promise<number[][]> {
    const groups = new Map<string, number[]>();
    for (const itemId of itemIds.slice(0, limit)) {
      const item = await this.item(itemId);
      if (!item) continue;
      const doi = safe(() => item.getField?.("DOI"), "")
        ?.trim()
        .toLowerCase();
      const title = safe(() => item.getField?.("title"), "")
        ?.trim()
        .toLowerCase();
      const key = doi ? `doi:${doi}` : `title:${title}`;
      if (!key.endsWith(":"))
        groups.set(key, [...(groups.get(key) ?? []), itemId]);
    }
    return [...groups.values()].filter((group) => group.length > 1);
  }

  public readerContext(): ReaderContext {
    try {
      const reader = Zotero.Reader.getActiveReader();
      if (!reader) return {};
      const selection =
        reader._iframeWindow?.getSelection?.()?.toString() ?? "";
      return {
        itemID: reader.itemID,
        title: reader._title,
        selection: selection.trim(),
      };
    } catch {
      return {};
    }
  }

  public itemTitle(itemID: number): string {
    try {
      const item = Zotero.Items.get(itemID) as unknown as ItemLike | false;
      return item ? (item.getDisplayTitle?.() ?? "") : "";
    } catch {
      return "";
    }
  }
}

function splitPages(text: string): string[] {
  const formFeedPages = text.split(/\f+/).filter((page) => page.trim());
  if (formFeedPages.length > 1) return formFeedPages;
  const paragraphs = text.split(/\n{2,}/).filter((part) => part.trim());
  if (!paragraphs.length) return [text];
  const pages: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current.length + paragraph.length > 6000 && current) {
      pages.push(current);
      current = "";
    }
    current += `${paragraph}\n\n`;
  }
  if (current.trim()) pages.push(current);
  return pages.length ? pages : [text];
}

function stripHTML(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function safe<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function markdownToHTML(markdown: string): string {
  const escaped = markdown
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br />")}</p>`)
    .join("");
}
