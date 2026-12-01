import { calculate as evaluateExpression } from "./Calculator";
import { TagSuggestionDrafts } from "./TagSuggestionDrafts";
import { TranslationDrafts } from "./TranslationDrafts";
import { UndoJournal } from "./UndoJournal";
import { OpenAIClient } from "../llm/OpenAIClient";
import {
  LiteratureService,
  type LiteratureSource,
} from "../literature/LiteratureService";
import { MemoryStore, type MemorySection } from "../memory/MemoryStore";
import { WebPageService } from "../web/WebPageService";
import { EmbeddingIndex } from "../rag/EmbeddingIndex";
import { EmbeddingClient } from "../rag/EmbeddingClient";
import { getPref } from "../utils/prefs";
import { VisionService } from "../vision/VisionService";
import { LocalFileService } from "../zotero/LocalFileService";
import type { ZoteroService } from "../zotero/ZoteroService";

export interface AgentTool {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
  write?: boolean;
  risk?: "read-only" | "write" | "destructive-safe";
  execute(args: Record<string, unknown>): Promise<string>;
}

interface ItemLike {
  id?: number;
  key?: string;
  getDisplayTitle?: () => string;
  getField?: (field: string) => string;
  setField?: (field: string, value: string) => void;
  isRegularItem?: () => boolean;
  isPDFAttachment?: () => boolean;
  getTags?: () => Array<{ tag: string }>;
  addTag?: (tag: string) => void;
  removeTag?: (tag: string) => void;
  getNote?: () => string;
  setNote?: (html: string) => void;
  saveTx?: () => Promise<unknown>;
  deleted?: boolean;
}

interface RunContext {
  selectedItems: Array<Record<string, unknown>>;
  selectedIds: number[];
  selectedText: string;
  reader: {
    itemID?: number;
    title?: string;
    selection?: string;
  };
  collectionId?: number;
  collectionItemIds: number[];
}

interface ToolOptions {
  client?: OpenAIClient;
  localFiles?: LocalFileService;
  memory?: MemoryStore;
  undo?: UndoJournal;
  translations?: TranslationDrafts;
  tagSuggestions?: TagSuggestionDrafts;
}

/**
 * Complete Agent tool surface. Each tool is a real application operation backed
 * by a domain service; the registry only wires schemas to those operations.
 */
export class ToolRegistry {
  public readonly tools: AgentTool[];
  private readonly client: OpenAIClient;
  private readonly localFiles: LocalFileService;
  private readonly memory: MemoryStore;
  private readonly undo: UndoJournal;
  private readonly translations: TranslationDrafts;
  private readonly tagSuggestions: TagSuggestionDrafts;
  private readonly literature = new LiteratureService();
  private readonly web = new WebPageService();
  private readonly embeddings = new EmbeddingIndex();
  private readonly embeddingClient = new EmbeddingClient();
  private readonly vision: VisionService;
  private runContext: RunContext = {
    selectedItems: [],
    selectedIds: [],
    selectedText: "",
    reader: {},
    collectionItemIds: [],
  };

  constructor(
    private readonly zotero: ZoteroService,
    options: ToolOptions = {},
  ) {
    this.client = options.client ?? new OpenAIClient();
    this.localFiles = options.localFiles ?? new LocalFileService();
    this.memory = options.memory ?? new MemoryStore();
    this.undo = options.undo ?? new UndoJournal();
    this.translations = options.translations ?? new TranslationDrafts();
    this.tagSuggestions = options.tagSuggestions ?? new TagSuggestionDrafts();
    this.vision = new VisionService(zotero, zotero.citations);
    this.tools = [
      this.getAnchoredSelectionTool(),
      this.describeTool(),
      this.calculateTool(),
      this.recallMemoryTool(),
      this.saveMemoryTool(),
      this.translateItemAbstractsTool(),
      this.fetchWebPageTool(),
      this.searchRelatedLiteratureTool(),
      this.renderMindMapTool(),
      this.getResultSetPageTool(),
      this.suggestTagsForItemsTool(),
      this.applyTagSuggestionDraftTool(),
      this.verifyRecoveryStateTool(),
      this.chooseLocalFilesTool(),
      this.listLocalFilesTool(),
      this.importLocalAttachmentTool(),
      this.readLocalFileTool(),
      this.hybridSearchLibraryTool(),
      this.advancedSearchLibraryTool(),
      this.findDuplicateItemsTool(),
      this.searchPdfTextTool(),
      this.extractPdfPagesTool(),
      this.getPdfEvidenceTool(),
      this.analyzePdfPageTool(),
      this.openPdfTool(),
      this.closeReaderTabTool(),
      this.undoAgentRunTool(),
      this.createCollectionTool(),
      this.moveItemsToCollectionTool(),
      this.ensureCollectionAndMoveItemsTool(),
      this.renameCollectionTool(),
      this.trashCollectionTool(),
      this.addTagsTool(),
      this.setItemFieldsBatchTool(),
      this.setItemFieldsTool(),
      this.formatItemShortTitlesTool(),
      this.removeTagsTool(),
      this.addTagsBatchTool(),
      this.replaceTagsBatchTool(),
      this.clearTagsTool(),
      this.addRelatedItemsTool(),
      this.removeRelatedItemsTool(),
      this.createNoteTool(),
      this.createNotesBatchTool(),
      this.appendToNoteTool(),
      this.updateNoteTool(),
      this.editNoteTool(),
      this.addAnnotationTool(),
      this.addAnnotationsBatchTool(),
      this.updateAnnotationTool(),
      this.removeAnnotationTool(),
      this.trashItemsTool(),
    ];
  }

  public beginRun(): void {
    const selected = this.zotero.selectedItems();
    const reader = this.zotero.readerContext();
    const collection = this.zotero.selectedCollection();
    this.runContext = {
      selectedItems: selected.map((item) => summarizeItem(item)),
      selectedIds: selected.map((item) => item.id).filter(Boolean) as number[],
      selectedText: reader.selection ?? "",
      reader,
      collectionId: collection?.id,
      collectionItemIds: (collection?.getChildItems?.(true) ?? []).slice(
        0,
        200,
      ),
    };
    this.undo.beginRun();
  }

  public endRun(): void {
    this.undo.closeRun();
  }

  public schema(): unknown[] {
    return this.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  public isWrite(name: string): boolean {
    return Boolean(this.tools.find((tool) => tool.name === name)?.write);
  }

  public async execute(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const tool = this.tools.find((candidate) => candidate.name === name);
    if (!tool) return JSON.stringify({ error: `Unknown tool: ${name}` });
    try {
      return await tool.execute(args);
    } catch (error) {
      return JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private schemaTool(
    name: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[] = [],
    options: {
      write?: boolean;
      risk?: AgentTool["risk"];
    } = {},
  ): AgentTool {
    return {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        ...(required.length ? { required } : {}),
        additionalProperties: false,
      },
      ...options,
      execute: (args) => this.executeTool(name, args),
    };
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const handler = this.handlers[name];
    if (!handler) throw new Error(`No implementation for ${name}.`);
    return JSON.stringify(await handler(args));
  }

  private readonly handlers: Record<
    string,
    (args: Record<string, unknown>) => Promise<unknown>
  > = {
    getAnchoredSelection: async () => ({
      success: true,
      items: this.runContext.selectedItems,
      itemIds: this.runContext.selectedIds,
      reader: this.runContext.reader,
      selectedText: this.runContext.selectedText,
      selection: this.runContext.selectedText,
      collectionId: this.runContext.collectionId,
      collectionItemIds: this.runContext.collectionItemIds,
    }),
    describeTool: async (args) => {
      const requested = String(args.name ?? "");
      const tool = this.tools.find((candidate) => candidate.name === requested);
      if (!tool) throw new Error(`Unknown tool: ${requested}`);
      return {
        success: true,
        name: tool.name,
        description: tool.description,
        inputSchema: tool.parameters,
        outputSchema: { type: "object", additionalProperties: true },
        risk: tool.risk ?? (tool.write ? "write" : "read-only"),
        idempotent: !tool.write,
        parallel: tool.name === "renderMindMap" ? "single" : "allowed",
        write: Boolean(tool.write),
      };
    },
    calculate: async (args) => {
      const expression = String(args.expression ?? "");
      return { expression, value: evaluateExpression(expression) };
    },
    recallMemory: async (args) => this.memory.recall(String(args.query ?? "")),
    saveMemory: async (args) => {
      const section = String(args.section ?? "Session Log") as MemorySection;
      if (
        ![
          "User Preferences",
          "Core Research Context",
          "Key Insights",
          "Session Log",
        ].includes(section)
      ) {
        throw new Error(`Unknown memory section: ${section}`);
      }
      const snapshot = await this.memory.snapshot();
      const result = await this.memory.save(section, String(args.text ?? ""));
      if (result.changed && result.noteId) {
        this.recordUndo(`memory:${result.noteId}`, async () => {
          await this.memory.restore(snapshot.html, result.noteId);
        });
      }
      return { ...result, section };
    },
    translateItemAbstracts: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const entries = [];
      for (const itemId of itemIds.slice(0, 10)) {
        const item = await this.zotero.item(itemId);
        const abstract = String(item?.getField?.("abstractNote") ?? "").trim();
        if (!abstract) continue;
        const translated = await this.client.complete([
          {
            role: "user",
            content:
              "Translate the following academic abstract into concise Chinese. " +
              "Preserve technical terms and do not add interpretation. Return only the translation.\n\n" +
              abstract,
          },
        ]);
        entries.push({
          itemId,
          field: "abstractNote",
          original: abstract,
          translated: translated.trim(),
        });
      }
      const draftId = this.translations.create(entries);
      return {
        success: true,
        draftId,
        itemIds: entries.map((entry) => entry.itemId),
        count: entries.length,
        previews: entries.map((entry) => ({
          itemId: entry.itemId,
          translated: entry.translated.slice(0, 180),
        })),
      };
    },
    fetchWebPage: async (args) => ({
      success: true,
      ...(await this.web.fetch(
        String(args.url ?? ""),
        Number(args.maxChars ?? 12000),
      )),
    }),
    searchRelatedLiterature: async (args) => {
      const result = await this.literature.search(String(args.query ?? ""), {
        limit: Number(args.limit ?? 10),
        sources: (Array.isArray(args.sources)
          ? args.sources
          : ["crossref", "openalex"]) as LiteratureSource[],
        includeAbstract: args.includeAbstract !== false,
      });
      return {
        success: true,
        query: result.query,
        items: result.records,
        records: result.records,
        requests: result.requests,
        verifiedRequestCount: result.requests.filter((request) => request.ok)
          .length,
        totalRequestCount: result.requests.length,
      };
    },
    renderMindMap: async (args) => {
      const title = String(args.title ?? "Mind map");
      const root = sanitizeMindMap(args.root, 0);
      return {
        success: true,
        title,
        root,
        text: `${title}\n${outlineMindMap(root, 0).join("\n")}`.trim(),
        richOutput: {
          version: 1,
          blocks: [
            {
              id: "mindmap-1",
              kind: "mindmap",
              ...(title ? { title } : {}),
              root,
            },
          ],
        },
      };
    },
    getResultSetPage: async (args) => {
      const page = this.zotero.results.page(
        String(args.resultSetId ?? ""),
        Number(args.offset ?? 0),
        Number(args.limit ?? 50),
      );
      const rows = await this.summarizeIds(page.itemIds);
      return { ...page, rows };
    },
    suggestTagsForItems: async (args) => {
      const itemIds =
        args.collectionScope === true &&
        this.runContext.collectionItemIds.length
          ? this.runContext.collectionItemIds
          : await this.resolveItemIds(args, true);
      const suggestions = [];
      for (const itemId of itemIds.slice(0, 8)) {
        const item = await this.zotero.item(itemId);
        if (!item) continue;
        const title = String(item.getDisplayTitle?.() ?? "");
        const abstract = String(item.getField?.("abstractNote") ?? "");
        const generated = await this.suggestTags(title, abstract);
        suggestions.push({ itemId, tags: generated, reason: "title/abstract" });
      }
      const draftId = this.tagSuggestions.create(suggestions);
      return {
        success: true,
        draftId,
        entries: suggestions.map((entry) => ({
          itemId: entry.itemId,
          tags: entry.tags,
        })),
      };
    },
    applyTagSuggestionDraft: async () => {
      const draft = this.tagSuggestions.latest();
      if (!draft) throw new Error("No tag suggestion draft is available.");
      const entries = [];
      for (const entry of draft.entries) {
        const before = await this.tagsOf(entry.itemId);
        await this.zotero.addTags([entry.itemId], entry.tags);
        this.recordUndo(`tags:${entry.itemId}`, async () => {
          await this.restoreTags(entry.itemId, before);
        });
        entries.push({ itemId: entry.itemId, tags: entry.tags });
      }
      return {
        success: true,
        draftId: draft.id,
        entries,
        added: entries.length,
      };
    },
    verifyRecoveryState: async () => {
      const state = this.undo.recoveryState();
      return {
        version: 1,
        status: state.status,
        targetKeys: state.targetKeys,
        reasonCode: state.reasonCode,
        runId: state.runId,
      };
    },
    chooseLocalFiles: async (args) =>
      this.localFiles.choose(args.kind === "folder" ? "folder" : "files"),
    listLocalFiles: async (args) =>
      this.localFiles.list(String(args.scopeId ?? ""), {
        directoryId: optionalString(args.directoryId),
        query: optionalString(args.query),
        recursive: args.recursive === true,
        offset: Number(args.offset ?? 0),
        limit: Number(args.limit ?? 50),
      }),
    importLocalAttachment: async (args) => {
      const result = await this.localFiles.importAttachment(
        String(args.scopeId ?? ""),
        String(args.fileId ?? ""),
        Number(args.parentItemId ?? 0),
        optionalString(args.title),
      );
      if (result.attachmentId) {
        const attachmentId = result.attachmentId;
        this.recordUndo(`attachment:${attachmentId}`, async () => {
          const attachment = await this.zotero.item(attachmentId);
          if (attachment) {
            (attachment as unknown as { deleted: boolean }).deleted = true;
            await attachment.saveTx?.();
          }
        });
      }
      return {
        ...result,
        parentItemId: Number(args.parentItemId ?? 0),
      };
    },
    readLocalFile: async (args) =>
      this.localFiles.read(
        String(args.scopeId ?? ""),
        String(args.fileId ?? ""),
        {
          offset: Number(args.offset ?? 0),
          maxChars: Number(args.maxChars ?? 12000),
          startPage: Number(args.startPage ?? 1),
          endPage: Number(args.endPage ?? 1),
        },
      ),
    hybridSearchLibrary: async (args) => {
      const query = String(args.query ?? "").trim();
      if (!query) throw new Error("A query is required.");
      const strategy = String(getPref("rag.strategy") ?? "normal");
      const includeSemantic =
        typeof args.includeSemantic === "boolean"
          ? args.includeSemantic
          : strategy === "hybrid";
      const includeKeyword = args.includeKeyword !== false;
      if (!includeSemantic && !includeKeyword) {
        throw new Error("Enable semantic search, keyword search, or both.");
      }
      const relatedNumber = Number(getPref("relatedNumber") ?? 20);
      const topK = clampNumber(Number(args.topK ?? relatedNumber), 1, 30);
      const scores = new Map<number, number>();
      let semanticCount = 0;
      let keywordCount = 0;
      if (includeSemantic) {
        const items = await this.zotero.libraryItems(500);
        const documents = items.map((item) => ({
          id: Number(item.id),
          text: `${item.getDisplayTitle?.() ?? ""} ${item.getField?.("abstractNote") ?? ""}`,
          title: item.getDisplayTitle?.(),
        }));
        try {
          const vectors = await this.embeddingClient.embed(
            documents.map((document) => document.text),
          );
          this.embeddings.buildFromVectors(documents, vectors);
          const semantic = this.embeddings.searchVector(
            await this.embeddingClient.embed([query]).then((rows) => rows[0]),
            topK,
          );
          semanticCount = semantic.length;
          for (const hit of semantic) scores.set(hit.id, hit.score);
        } catch {
          this.embeddings.build(documents);
          const semantic = this.embeddings.search(query, topK);
          semanticCount = semantic.length;
          for (const hit of semantic) scores.set(hit.id, hit.score);
        }
      }
      if (includeKeyword) {
        const keyword = await this.zotero.search(
          query,
          Number(args.limit ?? topK),
        );
        keywordCount = keyword.length;
        for (const item of keyword) {
          if (item.id)
            scores.set(item.id, Math.max(scores.get(item.id) ?? 0, 0.35));
        }
      }
      const limit = clampNumber(Number(args.limit ?? topK), 1, 50);
      const finalIds = [...scores.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
      const resultSetId = this.zotero.results.create(
        finalIds,
        `Hybrid: ${query}`,
      );
      return {
        success: true,
        query,
        resultSetId,
        itemIds: finalIds,
        items: await this.summarizeIds(finalIds),
        semanticCount,
        keywordCount,
      };
    },
    advancedSearchLibrary: async (args) => {
      const conditions = Array.isArray(args.conditions)
        ? (args.conditions as Array<{
            field?: string;
            operator?: string;
            value?: string;
          }>)
        : [];
      if (!conditions.length)
        throw new Error("At least one condition is required.");
      const items = await this.zotero.advancedSearch(
        conditions.map((condition) => ({
          field: String(condition.field ?? ""),
          operator: String(condition.operator ?? "contains"),
          value: optionalString(condition.value),
        })),
        {
          joinMode: args.joinMode === "any" ? "any" : "all",
          libraryID: Number(args.libraryID ?? 0) || undefined,
          limit: Number(args.limit ?? 100),
          sortField: optionalString(args.sortField),
          sortDirection: args.sortDirection === "desc" ? "desc" : "asc",
        },
      );
      const ids = items.map((item) => item.id).filter(Boolean) as number[];
      const resultSetId = this.zotero.results.create(ids, "Advanced search");
      return {
        success: true,
        resultSetId,
        itemIds: ids,
        items: items.map((item) => summarizeItem(item)),
      };
    },
    findDuplicateItems: async (args) => {
      const explicit = Array.isArray(args.itemIds)
        ? args.itemIds.map((value) => Number(value)).filter(Boolean)
        : [];
      const libraryIds =
        !explicit.length && !optionalString(args.resultSetId)
          ? ((
              await this.zotero.libraryItems(
                Math.max(50, Number(args.limit ?? 50) * 10),
              )
            )
              .map((item) => item.id)
              .filter(Boolean) as number[])
          : [];
      const ids = explicit.length
        ? explicit
        : libraryIds.length
          ? libraryIds
          : await this.resolveItemIds(args, true);
      const groups = await this.zotero.findDuplicateItems(
        ids,
        Number(args.limit ?? 50),
      );
      const candidateItemIds = [...new Set(groups.flat())];
      return { success: true, candidateItemIds, groups };
    },
    searchPdfText: async (args) => ({
      success: true,
      attachmentId: Number(args.attachmentId ?? 0),
      query: String(args.query ?? ""),
      results: await this.zotero.searchPdfText(
        Number(args.attachmentId ?? 0),
        String(args.query ?? ""),
        Number(args.maxResults ?? 6),
      ),
    }),
    extractPdfPages: async (args) => {
      const startPage = Math.max(1, Number(args.startPage ?? 1));
      const endPage = Math.max(startPage, Number(args.endPage ?? startPage));
      const maxChars = Math.max(
        200,
        Math.min(16000, Number(args.maxCharsPerPage ?? 6000)),
      );
      const offset = Math.max(0, Number(args.offset ?? 0));
      const pages = await this.zotero.extractPdfPages(
        Number(args.attachmentId ?? 0),
        startPage,
        endPage,
      );
      return {
        success: true,
        attachmentId: Number(args.attachmentId ?? 0),
        pages: pages.map((page) => ({
          ...page,
          pageContent: String(page.pageContent ?? "").slice(
            offset,
            offset + maxChars,
          ),
          truncated: String(page.pageContent ?? "").length > offset + maxChars,
        })),
      };
    },
    getPdfEvidence: async (args) =>
      this.zotero.getPdfEvidence(
        Number(args.attachmentId ?? 0),
        optionalString(args.pageLabel),
      ),
    analyzePdfPage: async (args) => {
      const attachmentId = Number(args.attachmentId ?? 0);
      let page = Number(args.page ?? 0);
      const pageLabel = optionalString(args.pageLabel);
      if (!page && pageLabel) {
        const evidence = await this.zotero.getPdfEvidence(
          attachmentId,
          pageLabel,
        );
        page = Number(evidence.resolvedPhysicalPage ?? 1);
      }
      if (!page) page = 1;
      const analysis = await this.vision.analyzePage(
        attachmentId,
        page,
        String(args.question ?? "Describe the key evidence on this page."),
      );
      return { success: true, ...analysis };
    },
    openPdf: async (args) => ({
      success: await this.zotero.openPdf(
        Number(args.attachmentId ?? 0),
        Number(args.page ?? 0) || undefined,
      ),
      attachmentId: Number(args.attachmentId ?? 0),
    }),
    closeReaderTab: async (args) => {
      const reader = Zotero.Reader.getActiveReader();
      const itemID = reader?.itemID;
      const tabID = optionalString(args.tabID);
      const closed = await this.zotero.closeReaderTab(tabID);
      if (closed && itemID) {
        this.recordUndo(`reader:${itemID}`, async () => {
          await this.zotero.openPdf(itemID);
        });
      }
      return { success: closed, closed, tabID: tabID ?? null };
    },
    undoAgentRun: async (args) =>
      this.undo.undo(Number(args.runId ?? 0) || undefined),
    createCollection: async (args) => {
      const collection = await this.zotero.createCollection(
        String(args.name ?? ""),
        Number(args.parentCollectionId ?? 0) || undefined,
        Number(args.libraryID ?? Zotero.Libraries.userLibraryID),
      );
      const collectionId = Number(collection.id ?? 0);
      if (collectionId) {
        this.recordUndo(`collection:${collectionId}`, async () => {
          await this.zotero.trashCollection(collectionId);
        });
      }
      return {
        success: Boolean(collection),
        collectionId,
        name: collection.name,
        created: 1,
      };
    },
    moveItemsToCollection: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const collectionId = Number(args.collectionId ?? 0);
      const move = args.move === true;
      const fromCollectionId = Number(args.fromCollectionId ?? 0) || undefined;
      const result = await this.zotero.moveItemsToCollection(
        itemIds,
        collectionId,
        move,
        fromCollectionId,
      );
      for (const itemId of result.success) {
        this.recordUndo(`collection:${collectionId}:${itemId}`, async () => {
          if (move && fromCollectionId) {
            await this.zotero.moveItemsToCollection(
              [itemId],
              fromCollectionId,
              true,
              collectionId,
            );
          } else {
            await this.zotero.moveItemsToCollection(
              [itemId],
              collectionId,
              true,
            );
          }
        });
      }
      return {
        success: result.success,
        failed: result.failed,
        itemIds: result.success,
        moved: result.success.length,
        collectionId,
      };
    },
    ensureCollectionAndMoveItems: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const existing = this.zotero
        .collections(Number(args.libraryID ?? Zotero.Libraries.userLibraryID))
        .find(
          (collection) =>
            collection.name === String(args.name ?? "") &&
            (Number(args.parentCollectionId ?? 0)
              ? collection.parentID === Number(args.parentCollectionId)
              : true),
        );
      const result = await this.zotero.ensureCollectionAndMoveItems(
        itemIds,
        String(args.name ?? ""),
        {
          parentCollectionId: Number(args.parentCollectionId ?? 0) || undefined,
          libraryID: Number(args.libraryID ?? 0) || undefined,
          move: args.move === true,
          fromCollectionId: Number(args.fromCollectionId ?? 0) || undefined,
        },
      );
      if (!existing && result.collectionId) {
        const collectionId = result.collectionId;
        this.recordUndo(`collection:${collectionId}`, async () => {
          await this.zotero.trashCollection(collectionId);
        });
      }
      return {
        success: result.result.success,
        failed: result.result.failed,
        itemIds: result.result.success,
        collectionId: result.collectionId,
        created: existing ? 0 : 1,
      };
    },
    renameCollection: async (args) => {
      const collectionId = Number(args.collectionId ?? 0);
      const previous = this.zotero.collection(collectionId)?.name ?? "";
      const renamed = await this.zotero.renameCollection(
        collectionId,
        String(args.name ?? ""),
      );
      if (renamed) {
        this.recordUndo(`rename:${collectionId}`, async () => {
          await this.zotero.renameCollection(collectionId, previous);
        });
      }
      return { success: renamed, collectionId, name: String(args.name ?? "") };
    },
    trashCollection: async (args) => {
      const collectionId = Number(args.collectionId ?? 0);
      const trashed = await this.zotero.trashCollection(collectionId);
      if (trashed) {
        this.recordUndo(`trash-collection:${collectionId}`, async () => {
          const collection = this.zotero.collection(collectionId);
          if (collection) {
            (collection as unknown as { deleted: boolean }).deleted = false;
            await collection.saveTx?.();
          }
        });
      }
      return { success: trashed, collectionId };
    },
    addTags: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const tags = tagList(args.tags);
      const before = new Map<number, string[]>();
      for (const itemId of itemIds)
        before.set(itemId, await this.tagsOf(itemId));
      await this.zotero.addTags(itemIds, tags);
      for (const itemId of itemIds) {
        this.recordUndo(`tags:${itemId}`, async () => {
          await this.restoreTags(itemId, before.get(itemId) ?? []);
        });
      }
      return {
        success: itemIds,
        itemIds,
        added: itemIds.length * tags.length,
        removed: 0,
        failed: [],
        skipped: [],
      };
    },
    setItemFieldsBatch: async (args) => {
      const entries = Array.isArray(args.entries)
        ? (args.entries as Array<{
            itemId?: number;
            fields?: Record<string, string>;
          }>)
        : [];
      const fromDraft = optionalString(args.translationDraftId);
      const draftEntries = fromDraft
        ? this.translations.asFields(fromDraft)
        : [];
      const merged = entries.length
        ? entries.map((entry) => ({
            itemId: Number(entry.itemId ?? 0),
            fields: entry.fields ?? {},
          }))
        : draftEntries;
      if (!merged.length) throw new Error("No field entries were provided.");
      const created: number[] = [];
      for (const entry of merged) {
        if (!entry.itemId) continue;
        const item = await this.zotero.item(entry.itemId);
        if (!item) continue;
        const previous: Record<string, string> = {};
        for (const field of Object.keys(entry.fields)) {
          previous[field] = String(item.getField?.(field) ?? "");
        }
        await this.zotero.setItemFields(entry.itemId, entry.fields);
        this.recordUndo(`fields:${entry.itemId}`, async () => {
          await this.zotero.setItemFields(entry.itemId, previous);
        });
        created.push(entry.itemId);
      }
      return {
        success: created.length,
        created: created.length,
        updated: created.length,
        itemIds: created,
        failed: [],
        skipped: [],
      };
    },
    setItemFields: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const fields = stringRecord(args.fields);
      if (!Object.keys(fields).length)
        throw new Error("No fields were provided.");
      const updated: number[] = [];
      for (const itemId of itemIds) {
        const item = await this.zotero.item(itemId);
        if (!item) continue;
        const previous: Record<string, string> = {};
        for (const field of Object.keys(fields)) {
          previous[field] = String(item.getField?.(field) ?? "");
        }
        await this.zotero.setItemFields(itemId, fields);
        this.recordUndo(`fields:${itemId}`, async () => {
          await this.zotero.setItemFields(itemId, previous);
        });
        updated.push(itemId);
      }
      return {
        success: updated.length,
        updated,
        itemIds,
        failed: [],
        skipped: [],
      };
    },
    formatItemShortTitles: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const before = new Map<number, string>();
      for (const itemId of itemIds) {
        const item = await this.zotero.item(itemId);
        before.set(itemId, String(item?.getField?.("shortTitle") ?? ""));
      }
      const changed = await this.zotero.formatShortTitles(
        itemIds,
        String(args.separator ?? " "),
      );
      for (const itemId of changed) {
        this.recordUndo(`short-title:${itemId}`, async () => {
          await this.zotero.setItemFields(itemId, {
            shortTitle: before.get(itemId) ?? "",
          });
        });
      }
      return {
        success: changed.length,
        itemIds: changed,
        failed: [],
        skipped: [],
      };
    },
    removeTags: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const tags = tagList(args.tags);
      const before = new Map<number, string[]>();
      for (const itemId of itemIds)
        before.set(itemId, await this.tagsOf(itemId));
      await this.zotero.removeTags(itemIds, tags);
      for (const itemId of itemIds) {
        this.recordUndo(`tags:${itemId}`, async () => {
          await this.restoreTags(itemId, before.get(itemId) ?? []);
        });
      }
      return {
        success: itemIds,
        itemIds,
        added: 0,
        removed: itemIds.length,
        failed: [],
        skipped: [],
      };
    },
    addTagsBatch: async (args) => {
      const entries = recordEntries(args.entries);
      const itemIds = [];
      for (const entry of entries) {
        const id = Number(entry.itemId ?? 0);
        if (!id) continue;
        const tags = tagList(entry.tags);
        const before = await this.tagsOf(id);
        await this.zotero.addTagsBatch([{ itemId: id, tags }]);
        this.recordUndo(`tags:${id}`, async () => {
          await this.restoreTags(id, before);
        });
        itemIds.push(id);
      }
      return {
        success: itemIds,
        itemIds,
        added: itemIds.length,
        removed: 0,
        failed: [],
        skipped: [],
      };
    },
    replaceTagsBatch: async (args) => {
      const entries = recordEntries(args.entries);
      const itemIds = [];
      for (const entry of entries) {
        const id = Number(entry.itemId ?? 0);
        if (!id) continue;
        const before = await this.tagsOf(id);
        await this.zotero.replaceTagsBatch(
          [{ itemId: id, tags: tagList(entry.tags) }],
          tagList(args.preserveTagPrefixes),
        );
        this.recordUndo(`tags:${id}`, async () => {
          await this.restoreTags(id, before);
        });
        itemIds.push(id);
      }
      return {
        success: itemIds,
        itemIds,
        added: itemIds.length,
        removed: 0,
        failed: [],
        skipped: [],
      };
    },
    clearTags: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      for (const itemId of itemIds) {
        const before = await this.tagsOf(itemId);
        this.recordUndo(`tags:${itemId}`, async () => {
          await this.restoreTags(itemId, before);
        });
      }
      const cleared = await this.zotero.clearTags(itemIds);
      return { cleared, itemIds };
    },
    addRelatedItems: async (args) => {
      const entries = pairEntries(args.entries);
      const changed = await this.zotero.addRelatedItems(entries);
      for (const entry of entries) {
        this.recordUndo(
          `related:${entry.itemId}:${entry.relatedItemId}`,
          async () => {
            await this.zotero.removeRelatedItems([entry]);
          },
        );
      }
      return { success: changed, failed: [], skipped: [], itemIds: changed };
    },
    removeRelatedItems: async (args) => {
      const entries = pairEntries(args.entries);
      const changed = await this.zotero.removeRelatedItems(entries);
      for (const entry of entries) {
        this.recordUndo(
          `related:${entry.itemId}:${entry.relatedItemId}`,
          async () => {
            await this.zotero.addRelatedItems([entry]);
          },
        );
      }
      return { success: changed, failed: [], skipped: [], itemIds: changed };
    },
    createNote: async (args) => {
      const parentItemId = Number(args.parentItemId ?? 0) || undefined;
      const collectionID = Number(args.collectionID ?? 0) || undefined;
      const note = await this.createNoteRecord(
        String(args.content ?? ""),
        parentItemId,
        collectionID,
        optionalString(args.title),
      );
      return {
        success: Boolean(note),
        created: note ? 1 : 0,
        updated: 0,
        noteId: note?.id,
        failed: [],
        skipped: [],
      };
    },
    createNotesBatch: async (args) => {
      const entries = Array.isArray(args.entries)
        ? (args.entries as Array<Record<string, unknown>>)
        : [];
      const created: number[] = [];
      const failed = [];
      for (const entry of entries) {
        try {
          const note = await this.createNoteRecord(
            String(entry.content ?? ""),
            Number(entry.parentItemId ?? 0) || undefined,
            Number(entry.collectionID ?? 0) || undefined,
            optionalString(entry.title),
          );
          if (note?.id) created.push(note.id);
        } catch (error) {
          failed.push({
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return {
        success: created.length,
        created: created.length,
        updated: 0,
        noteIds: created,
        failed,
        skipped: [],
      };
    },
    appendToNote: async (args) => {
      const noteId = Number(args.noteId ?? 0);
      const note = await this.zotero.note(noteId);
      const previous = note?.getNote?.() ?? "";
      const changed = await this.zotero.appendToNote(
        noteId,
        String(args.content ?? ""),
      );
      if (changed) {
        this.recordUndo(`note:${noteId}`, async () => {
          await this.zotero.updateNote(noteId, previous, {
            replaceRichContent: true,
          });
        });
      }
      return { success: changed, created: 0, updated: changed ? 1 : 0, noteId };
    },
    updateNote: async (args) => {
      const noteId = Number(args.noteId ?? 0);
      const note = await this.zotero.note(noteId);
      const previous = note?.getNote?.() ?? "";
      const changed = await this.zotero.updateNote(
        noteId,
        String(args.content ?? ""),
        {
          replaceRichContent: args.replaceRichContent === true,
          title: optionalString(args.title),
        },
      );
      if (changed) {
        this.recordUndo(`note:${noteId}`, async () => {
          await this.zotero.updateNote(noteId, previous, {
            replaceRichContent: true,
          });
        });
      }
      return { success: changed, created: 0, updated: changed ? 1 : 0, noteId };
    },
    editNote: async (args) => {
      const noteId = Number(args.noteId ?? 0);
      const note = await this.zotero.note(noteId);
      const previous = note?.getNote?.() ?? "";
      const changed = await this.zotero.editNote(noteId, {
        deleteLines: Array.isArray(args.deleteLines)
          ? (args.deleteLines as Array<string | number>)
          : [],
        deleteSections: tagList(args.deleteSections),
        replacements: Array.isArray(args.replacements)
          ? (args.replacements as Array<{ old: string; new: string }>).map(
              (entry) => ({
                old: String(entry.old ?? ""),
                new: String(entry.new ?? ""),
              }),
            )
          : [],
      });
      if (changed) {
        this.recordUndo(`note:${noteId}`, async () => {
          await this.zotero.updateNote(noteId, previous, {
            replaceRichContent: true,
          });
        });
      }
      return { success: changed, created: 0, updated: changed ? 1 : 0, noteId };
    },
    addAnnotation: async (args) => {
      const annotation = await this.zotero.addAnnotation({
        attachmentId: Number(args.attachmentId ?? 0),
        text: String(args.text ?? ""),
        color: optionalString(args.color),
        comment: optionalString(args.comment),
        tags: tagList(args.tags),
        page: Number(args.page ?? 0) || undefined,
        pageIndex: Number(args.pageIndex ?? 0) || undefined,
        rects: rectList(args.rects),
      });
      if (annotation.id) {
        this.recordUndo(`annotation:${annotation.id}`, async () => {
          await this.zotero.removeAnnotation(annotation.id!);
        });
      }
      return {
        success: true,
        created: 1,
        updated: 0,
        annotationId: annotation.id,
        failed: [],
        skipped: [],
      };
    },
    addAnnotationsBatch: async (args) => {
      const entries = Array.isArray(args.entries)
        ? (args.entries as Array<Record<string, unknown>>)
        : [];
      const created = [];
      for (const entry of entries) {
        const annotation = await this.zotero.addAnnotation({
          attachmentId: Number(entry.attachmentId ?? 0),
          text: String(entry.text ?? ""),
          color: optionalString(entry.color),
          comment: optionalString(entry.comment),
          tags: tagList(entry.tags),
          page: Number(entry.page ?? 0) || undefined,
          pageIndex: Number(entry.pageIndex ?? 0) || undefined,
          rects: rectList(entry.rects),
        });
        if (annotation.id) {
          const id = annotation.id;
          this.recordUndo(`annotation:${id}`, async () => {
            await this.zotero.removeAnnotation(id);
          });
          created.push(id);
        }
      }
      return { success: created.length, created, failed: [], skipped: [] };
    },
    updateAnnotation: async (args) => {
      const annotationId = Number(args.annotationId ?? 0);
      const changed = await this.zotero.updateAnnotation(annotationId, {
        text: optionalString(args.text),
        color: optionalString(args.color),
        comment: optionalString(args.comment),
        tags: Array.isArray(args.tags) ? tagList(args.tags) : undefined,
      });
      return {
        success: changed,
        created: 0,
        updated: changed ? 1 : 0,
        annotationId,
      };
    },
    removeAnnotation: async (args) => {
      const annotationId = Number(args.annotationId ?? 0);
      const removed = await this.zotero.removeAnnotation(annotationId);
      if (removed) {
        this.recordUndo(`annotation-trash:${annotationId}`, async () => {
          const annotation = await this.zotero.item(annotationId);
          if (annotation) {
            (annotation as unknown as { deleted: boolean }).deleted = false;
            await annotation.saveTx?.();
          }
        });
      }
      return { success: removed, created: 0, updated: 0, annotationId };
    },
    trashItems: async (args) => {
      const itemIds = await this.resolveItemIds(args, true);
      const trashed = await this.zotero.trashItems(itemIds);
      for (const itemId of trashed) {
        this.recordUndo(`trash-item:${itemId}`, async () => {
          const item = await this.zotero.item(itemId);
          if (item) {
            (item as unknown as { deleted: boolean }).deleted = false;
            await item.saveTx?.();
          }
        });
      }
      return {
        trashed: trashed.length,
        count: trashed.length,
        success: trashed,
        itemIds: trashed,
        failed: [],
        skipped: [],
      };
    },
  };

  private async resolveItemIds(
    args: Record<string, unknown>,
    required: boolean,
  ): Promise<number[]> {
    const explicit = Array.isArray(args.itemIds)
      ? args.itemIds.map((value) => Number(value)).filter(Boolean)
      : [];
    if (explicit.length) return [...new Set(explicit)];
    const resultSetId = optionalString(args.resultSetId);
    if (resultSetId) {
      const set = this.zotero.results.get(resultSetId);
      if (!set) throw new Error(`Unknown result set: ${resultSetId}`);
      return set.ids;
    }
    if (this.runContext.selectedIds.length) return this.runContext.selectedIds;
    if (required)
      throw new Error(
        "No target item IDs were provided and nothing is selected.",
      );
    return [];
  }

  private async summarizeIds(
    ids: number[],
  ): Promise<Array<Record<string, unknown>>> {
    const rows = [];
    for (const id of ids) {
      const item = await this.zotero.item(id);
      if (item) rows.push(summarizeItem(item));
    }
    return rows;
  }

  private async tagsOf(itemId: number): Promise<string[]> {
    const item = await this.zotero.item(itemId);
    return (item?.getTags?.() ?? []).map((tag) => tag.tag);
  }

  private async restoreTags(itemId: number, tags: string[]): Promise<void> {
    await this.zotero.clearTags([itemId]);
    if (tags.length) await this.zotero.addTags([itemId], tags);
  }

  private async suggestTags(
    title: string,
    abstract: string,
  ): Promise<string[]> {
    try {
      const answer = await this.client.complete([
        {
          role: "user",
          content:
            "Propose 3-5 short Zotero tags for this paper. Return only a JSON array of strings, no prose.\n\n" +
            `Title: ${title}\nAbstract: ${abstract.slice(0, 1200)}`,
        },
      ]);
      const parsed = JSON.parse(answer) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .map((tag) => String(tag).trim())
          .filter(Boolean)
          .slice(0, 5);
      }
    } catch {
      // Fall through to deterministic keywords.
    }
    const words =
      `${title} ${abstract}`.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [];
    return [...new Set(words)].slice(0, 5);
  }

  private async createNoteRecord(
    content: string,
    parentItemId?: number,
    collectionID?: number,
    title?: string,
  ): Promise<ItemLike | undefined> {
    const html = title
      ? `<h1>${escapeHTML(title)}</h1>${markdownToHTML(content)}`
      : markdownToHTML(content);
    const note = parentItemId
      ? await this.zotero.createNote(
          (await this.zotero.item(parentItemId)) as ItemLike,
          html,
        )
      : await this.zotero.createStandaloneNote(html, collectionID);
    if (note?.id) {
      const noteId = note.id;
      this.recordUndo(`note:${noteId}`, async () => {
        await this.zotero.trashItems([noteId]);
      });
    }
    return note;
  }

  private recordUndo(label: string, undo: () => Promise<void>): void {
    this.undo.record(label, undo);
  }

  // Tool definitions are grouped by domain below. The sections are declarative:
  // schemas live next to the behavior they describe, and implementation lives in
  // the handlers map above.

  private getAnchoredSelectionTool(): AgentTool {
    return this.schemaTool(
      "getAnchoredSelection",
      "Return the frozen selection, Reader PDF and selected text captured at run start.",
      {},
    );
  }

  private describeTool(): AgentTool {
    return this.schemaTool(
      "describeTool",
      "Return the complete input schema and metadata for one registered tool.",
      { name: { type: "string", description: "Registered tool name." } },
      ["name"],
    );
  }

  private calculateTool(): AgentTool {
    return this.schemaTool(
      "calculate",
      "Evaluate a bounded arithmetic or statistics expression.",
      { expression: { type: "string" } },
      ["expression"],
    );
  }

  private recallMemoryTool(): AgentTool {
    return this.schemaTool(
      "recallMemory",
      "Read the current Agent memory note, optionally filtered by text.",
      { query: { type: "string" } },
    );
  }

  private saveMemoryTool(): AgentTool {
    return this.schemaTool(
      "saveMemory",
      "Save text to a canonical Agent memory section. Requires approval.",
      {
        section: {
          type: "string",
          enum: [
            "User Preferences",
            "Core Research Context",
            "Key Insights",
            "Session Log",
          ],
        },
        text: { type: "string" },
      },
      ["section", "text"],
      { write: true, risk: "write" },
    );
  }

  private translateItemAbstractsTool(): AgentTool {
    return this.schemaTool(
      "translateItemAbstracts",
      "Translate item abstracts into Chinese and create a reusable translation draft.",
      { itemIds: idsSchema(), resultSetId: resultSetSchema() },
      [],
    );
  }

  private fetchWebPageTool(): AgentTool {
    return this.schemaTool(
      "fetchWebPage",
      "Fetch one public HTTPS page as bounded text with verification metadata.",
      { url: { type: "string" }, maxChars: { type: "number" } },
      ["url"],
    );
  }

  private searchRelatedLiteratureTool(): AgentTool {
    return this.schemaTool(
      "searchRelatedLiterature",
      "Search public scholarly metadata providers for related literature.",
      {
        query: { type: "string" },
        limit: { type: "number" },
        sources: {
          type: "array",
          items: {
            type: "string",
            enum: [
              "crossref",
              "openalex",
              "semantic-scholar",
              "europe-pmc",
              "datacite",
              "sciverse",
            ],
          },
        },
        includeAbstract: { type: "boolean" },
      },
      ["query"],
    );
  }

  private renderMindMapTool(): AgentTool {
    return this.schemaTool(
      "renderMindMap",
      "Return a sanitized mind-map tree and a plain-text outline.",
      {
        title: { type: "string" },
        root: { type: "object", additionalProperties: true },
      },
      ["root"],
    );
  }

  private getResultSetPageTool(): AgentTool {
    return this.schemaTool(
      "getResultSetPage",
      "Read one bounded metadata page from a durable result set.",
      {
        resultSetId: { type: "string" },
        offset: { type: "number" },
        limit: { type: "number" },
      },
      ["resultSetId"],
    );
  }

  private suggestTagsForItemsTool(): AgentTool {
    return this.schemaTool(
      "suggestTagsForItems",
      "Suggest tags for items without writing; returns a draft id.",
      { itemIds: idsSchema(), collectionScope: { type: "boolean" } },
    );
  }

  private applyTagSuggestionDraftTool(): AgentTool {
    return this.schemaTool(
      "applyTagSuggestionDraft",
      "Apply the latest tag suggestion draft. Requires approval.",
      {},
      [],
      { write: true, risk: "write" },
    );
  }

  private verifyRecoveryStateTool(): AgentTool {
    return this.schemaTool(
      "verifyRecoveryState",
      "Verify recovery state after an interrupted non-idempotent write.",
      {},
    );
  }

  private chooseLocalFilesTool(): AgentTool {
    return this.schemaTool(
      "chooseLocalFiles",
      "Open a native picker and grant access to files or one folder for this run.",
      { kind: { type: "string", enum: ["files", "folder"] } },
      ["kind"],
    );
  }

  private listLocalFilesTool(): AgentTool {
    return this.schemaTool(
      "listLocalFiles",
      "List files inside a user-selected local-file scope.",
      {
        scopeId: { type: "string" },
        directoryId: { type: "string" },
        query: { type: "string" },
        recursive: { type: "boolean" },
        offset: { type: "number" },
        limit: { type: "number" },
      },
      ["scopeId"],
    );
  }

  private importLocalAttachmentTool(): AgentTool {
    return this.schemaTool(
      "importLocalAttachment",
      "Copy one user-granted local file into Zotero storage as an attachment.",
      {
        scopeId: { type: "string" },
        fileId: { type: "string" },
        parentItemId: { type: "number" },
        title: { type: "string" },
      },
      ["scopeId", "fileId", "parentItemId"],
      { write: true, risk: "write" },
    );
  }

  private readLocalFileTool(): AgentTool {
    return this.schemaTool(
      "readLocalFile",
      "Read a user-granted text or PDF file by scope and file id.",
      {
        scopeId: { type: "string" },
        fileId: { type: "string" },
        offset: { type: "number" },
        maxChars: { type: "number" },
        startPage: { type: "number" },
        endPage: { type: "number" },
      },
      ["scopeId", "fileId"],
    );
  }

  private hybridSearchLibraryTool(): AgentTool {
    return this.schemaTool(
      "hybridSearchLibrary",
      "Combine local semantic embeddings with keyword search in the library.",
      {
        query: { type: "string" },
        topK: { type: "number" },
        limit: { type: "number" },
        includeSemantic: { type: "boolean" },
        includeKeyword: { type: "boolean" },
      },
      ["query"],
    );
  }

  private advancedSearchLibraryTool(): AgentTool {
    return this.schemaTool(
      "advancedSearchLibrary",
      "Run a structured Zotero search with typed conditions.",
      {
        conditions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              field: { type: "string" },
              operator: { type: "string" },
              value: { type: "string" },
            },
            required: ["field", "operator"],
            additionalProperties: false,
          },
        },
        joinMode: { type: "string", enum: ["all", "any"] },
        libraryID: { type: "number" },
        limit: { type: "number" },
        sortField: {
          type: "string",
          enum: [
            "date",
            "title",
            "dateAdded",
            "dateModified",
            "callNumber",
            "creators",
          ],
        },
        sortDirection: { type: "string", enum: ["asc", "desc"] },
      },
      ["conditions"],
    );
  }

  private findDuplicateItemsTool(): AgentTool {
    return this.schemaTool(
      "findDuplicateItems",
      "Find likely duplicate items by DOI or normalized title.",
      {
        itemIds: idsSchema(),
        libraryID: { type: "number" },
        limit: { type: "number" },
      },
    );
  }

  private searchPdfTextTool(): AgentTool {
    return this.schemaTool(
      "searchPdfText",
      "Search a PDF attachment's text and return citation markers.",
      {
        attachmentId: { type: "number" },
        query: { type: "string" },
        maxResults: { type: "number" },
      },
      ["attachmentId", "query"],
    );
  }

  private extractPdfPagesTool(): AgentTool {
    return this.schemaTool(
      "extractPdfPages",
      "Extract a bounded page range from a PDF with citation markers.",
      {
        attachmentId: { type: "number" },
        startPage: { type: "number" },
        endPage: { type: "number" },
        offset: { type: "number" },
        maxCharsPerPage: { type: "number" },
      },
      ["attachmentId"],
    );
  }

  private getPdfEvidenceTool(): AgentTool {
    return this.schemaTool(
      "getPdfEvidence",
      "Inspect PDF page count, page labels and physical page resolution.",
      { attachmentId: { type: "number" }, pageLabel: { type: "string" } },
      ["attachmentId"],
    );
  }

  private analyzePdfPageTool(): AgentTool {
    return this.schemaTool(
      "analyzePdfPage",
      "Render and analyze one PDF page with a persisted citation marker.",
      {
        attachmentId: { type: "number" },
        page: { type: "number" },
        pageLabel: { type: "string" },
        question: { type: "string" },
      },
      ["attachmentId", "question"],
    );
  }

  private openPdfTool(): AgentTool {
    return this.schemaTool(
      "openPdf",
      "Open a PDF attachment in the current Zotero Reader.",
      { attachmentId: { type: "number" }, page: { type: "number" } },
      ["attachmentId"],
    );
  }

  private closeReaderTabTool(): AgentTool {
    return this.schemaTool(
      "closeReaderTab",
      "Close one verified Zotero Reader tab and record an Undo that reopens it.",
      { tabID: { type: "string" } },
      [],
      { write: true, risk: "write" },
    );
  }

  private undoAgentRunTool(): AgentTool {
    return this.schemaTool(
      "undoAgentRun",
      "Undo all reversible writes recorded for a completed Agent run.",
      { runId: { type: "number" } },
      [],
      { write: true, risk: "write" },
    );
  }

  private createCollectionTool(): AgentTool {
    return this.schemaTool(
      "createCollection",
      "Create one Zotero collection, optionally below another collection.",
      {
        name: { type: "string" },
        parentCollectionId: { type: "number" },
        libraryID: { type: "number" },
      },
      ["name"],
      { write: true, risk: "write" },
    );
  }

  private moveItemsToCollectionTool(): AgentTool {
    return this.schemaTool(
      "moveItemsToCollection",
      "Move or copy items into a collection with an undo path.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        collectionId: { type: "number" },
        move: { type: "boolean" },
        fromCollectionId: { type: "number" },
        allowLargeBatch: { type: "boolean" },
      },
      ["collectionId"],
      { write: true, risk: "write" },
    );
  }

  private ensureCollectionAndMoveItemsTool(): AgentTool {
    return this.schemaTool(
      "ensureCollectionAndMoveItems",
      "Find or create a collection and move items into it.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        name: { type: "string" },
        parentCollectionId: { type: "number" },
        libraryID: { type: "number" },
        move: { type: "boolean" },
        fromCollectionId: { type: "number" },
        allowLargeBatch: { type: "boolean" },
      },
      ["name"],
      { write: true, risk: "write" },
    );
  }

  private renameCollectionTool(): AgentTool {
    return this.schemaTool(
      "renameCollection",
      "Rename one collection and record its previous name for Undo.",
      { collectionId: { type: "number" }, name: { type: "string" } },
      ["collectionId", "name"],
      { write: true, risk: "write" },
    );
  }

  private trashCollectionTool(): AgentTool {
    return this.schemaTool(
      "trashCollection",
      "Move one collection to Trash without permanent deletion.",
      { collectionId: { type: "number" } },
      ["collectionId"],
      { write: true, risk: "destructive-safe" },
    );
  }

  private addTagsTool(): AgentTool {
    return this.schemaTool(
      "addTags",
      "Add tags to one or more items.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        tags: tagsSchema(),
      },
      ["tags"],
      { write: true, risk: "write" },
    );
  }

  private setItemFieldsBatchTool(): AgentTool {
    return this.schemaTool(
      "setItemFieldsBatch",
      "Set validated bibliographic fields on a batch of items or a translation draft.",
      {
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              itemId: { type: "number" },
              fields: {
                type: "object",
                additionalProperties: { type: "string" },
              },
            },
            required: ["itemId", "fields"],
            additionalProperties: false,
          },
        },
        translationDraftId: { type: "string" },
        allowLargeBatch: { type: "boolean" },
      },
      [],
      { write: true, risk: "write" },
    );
  }

  private setItemFieldsTool(): AgentTool {
    return this.schemaTool(
      "setItemFields",
      "Set the same validated fields on explicit or result-set items.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        fields: { type: "object", additionalProperties: { type: "string" } },
        allowLargeBatch: { type: "boolean" },
      },
      ["fields"],
      { write: true, risk: "write" },
    );
  }

  private formatItemShortTitlesTool(): AgentTool {
    return this.schemaTool(
      "formatItemShortTitles",
      "Set each item's shortTitle from first creator surname and year.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        separator: { type: "string" },
        allowLargeBatch: { type: "boolean" },
      },
      [],
      { write: true, risk: "write" },
    );
  }

  private removeTagsTool(): AgentTool {
    return this.schemaTool(
      "removeTags",
      "Remove tags from one or more items.",
      {
        itemIds: idsSchema(),
        resultSetId: resultSetSchema(),
        tags: tagsSchema(),
      },
      ["tags"],
      { write: true, risk: "write" },
    );
  }

  private addTagsBatchTool(): AgentTool {
    return this.schemaTool(
      "addTagsBatch",
      "Add different tags to different items in one batch.",
      { entries: tagEntriesSchema() },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private replaceTagsBatchTool(): AgentTool {
    return this.schemaTool(
      "replaceTagsBatch",
      "Replace tags on multiple items while preserving requested prefixes.",
      {
        entries: tagEntriesSchema(),
        preserveTagPrefixes: tagsSchema(),
        allowLargeBatch: { type: "boolean" },
      },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private clearTagsTool(): AgentTool {
    return this.schemaTool(
      "clearTags",
      "Clear all tags from explicit items with Undo coverage.",
      { itemIds: idsSchema() },
      ["itemIds"],
      { write: true, risk: "write" },
    );
  }

  private addRelatedItemsTool(): AgentTool {
    return this.schemaTool(
      "addRelatedItems",
      "Add bidirectional Related links for explicit item pairs.",
      { entries: pairEntriesSchema() },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private removeRelatedItemsTool(): AgentTool {
    return this.schemaTool(
      "removeRelatedItems",
      "Remove bidirectional Related links for explicit item pairs.",
      { entries: pairEntriesSchema() },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private createNoteTool(): AgentTool {
    return this.schemaTool(
      "createNote",
      "Create a child or standalone Zotero note.",
      {
        parentItemId: { type: "number" },
        collectionID: { type: "number" },
        content: { type: "string" },
        title: { type: "string" },
      },
      ["content"],
      { write: true, risk: "write" },
    );
  }

  private createNotesBatchTool(): AgentTool {
    return this.schemaTool(
      "createNotesBatch",
      "Create notes in a batch with per-note targets and content.",
      { entries: noteEntriesSchema() },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private appendToNoteTool(): AgentTool {
    return this.schemaTool(
      "appendToNote",
      "Append content to an existing note after recording its previous content.",
      { noteId: { type: "number" }, content: { type: "string" } },
      ["noteId", "content"],
      { write: true, risk: "write" },
    );
  }

  private updateNoteTool(): AgentTool {
    return this.schemaTool(
      "updateNote",
      "Replace or update an existing note with undo coverage.",
      {
        noteId: { type: "number" },
        content: { type: "string" },
        title: { type: "string" },
        replaceRichContent: { type: "boolean" },
      },
      ["noteId", "content"],
      { write: true, risk: "write" },
    );
  }

  private editNoteTool(): AgentTool {
    return this.schemaTool(
      "editNote",
      "Edit an existing note through line, section or replacement edits.",
      {
        noteId: { type: "number" },
        deleteLines: {
          type: "array",
          items: { oneOf: [{ type: "string" }, { type: "number" }] },
        },
        deleteSections: tagsSchema(),
        replacements: {
          type: "array",
          items: {
            type: "object",
            properties: { old: { type: "string" }, new: { type: "string" } },
            required: ["old", "new"],
            additionalProperties: false,
          },
        },
      },
      ["noteId"],
      { write: true, risk: "write" },
    );
  }

  private addAnnotationTool(): AgentTool {
    return this.schemaTool(
      "addAnnotation",
      "Create one PDF highlight annotation.",
      {
        attachmentId: { type: "number" },
        text: { type: "string" },
        color: { type: "string" },
        comment: { type: "string" },
        tags: tagsSchema(),
        page: { type: "number" },
        pageIndex: { type: "number" },
        rects: {
          type: "array",
          items: { type: "array", items: { type: "number" } },
        },
      },
      ["attachmentId", "text"],
      { write: true, risk: "write" },
    );
  }

  private addAnnotationsBatchTool(): AgentTool {
    return this.schemaTool(
      "addAnnotationsBatch",
      "Create PDF annotations in a batch.",
      {
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              attachmentId: { type: "number" },
              text: { type: "string" },
              color: { type: "string" },
              comment: { type: "string" },
              tags: tagsSchema(),
              page: { type: "number" },
              pageIndex: { type: "number" },
              rects: {
                type: "array",
                items: { type: "array", items: { type: "number" } },
              },
            },
            required: ["attachmentId", "text"],
            additionalProperties: false,
          },
        },
      },
      ["entries"],
      { write: true, risk: "write" },
    );
  }

  private updateAnnotationTool(): AgentTool {
    return this.schemaTool(
      "updateAnnotation",
      "Update a supported field on an existing PDF annotation.",
      {
        annotationId: { type: "number" },
        text: { type: "string" },
        color: { type: "string" },
        comment: { type: "string" },
        tags: tagsSchema(),
      },
      ["annotationId"],
      { write: true, risk: "write" },
    );
  }

  private removeAnnotationTool(): AgentTool {
    return this.schemaTool(
      "removeAnnotation",
      "Remove an existing PDF annotation through an undo-aware path.",
      { annotationId: { type: "number" } },
      ["annotationId"],
      { write: true, risk: "destructive-safe" },
    );
  }

  private trashItemsTool(): AgentTool {
    return this.schemaTool(
      "trashItems",
      "Move explicit or result-set items to Trash without permanent deletion.",
      { itemIds: idsSchema(), resultSetId: resultSetSchema() },
      [],
      { write: true, risk: "destructive-safe" },
    );
  }
}

function optionalString(value: unknown): string | undefined {
  const text = String(value ?? "").trim();
  return text || undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, String(entry ?? "")]),
  );
}

function tagList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
}

function rectList(value: unknown): number[][] | undefined {
  return Array.isArray(value)
    ? value
        .map((rect) =>
          Array.isArray(rect)
            ? rect
                .map((number) => Number(number))
                .filter((number) => Number.isFinite(number))
            : [],
        )
        .filter((rect) => rect.length >= 4)
    : undefined;
}

function recordEntries(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
}

function pairEntries(
  value: unknown,
): Array<{ itemId: number; relatedItemId: number }> {
  return recordEntries(value)
    .map((entry) => ({
      itemId: Number(entry.itemId ?? 0),
      relatedItemId: Number(entry.relatedItemId ?? 0),
    }))
    .filter((entry) => entry.itemId && entry.relatedItemId);
}

function summarizeItem(item: ItemLike): Record<string, unknown> {
  return {
    id: item.id,
    key: item.key,
    title: item.getDisplayTitle?.() ?? "",
    creator: item.getField?.("firstCreator") ?? "",
    year: String(item.getField?.("date") ?? "").slice(0, 4),
    abstract: item.getField?.("abstractNote") ?? "",
    regular: item.isRegularItem?.() ?? false,
    pdf: item.isPDFAttachment?.() ?? false,
  };
}

function idsSchema(): Record<string, unknown> {
  return {
    type: "array",
    items: { type: "number" },
    description: "Zotero item IDs captured for this run",
  };
}

function resultSetSchema(): Record<string, unknown> {
  return {
    type: "string",
    description: "A result-set id returned by a typed search in this run",
  };
}

function tagsSchema(): Record<string, unknown> {
  return { type: "array", items: { type: "string" } };
}

function tagEntriesSchema(): Record<string, unknown> {
  return {
    type: "array",
    items: {
      type: "object",
      properties: { itemId: { type: "number" }, tags: tagsSchema() },
      required: ["itemId", "tags"],
      additionalProperties: false,
    },
  };
}

function pairEntriesSchema(): Record<string, unknown> {
  return {
    type: "array",
    items: {
      type: "object",
      properties: {
        itemId: { type: "number" },
        relatedItemId: { type: "number" },
      },
      required: ["itemId", "relatedItemId"],
      additionalProperties: false,
    },
  };
}

function noteEntriesSchema(): Record<string, unknown> {
  return {
    type: "array",
    items: {
      type: "object",
      properties: {
        parentItemId: { type: "number" },
        collectionID: { type: "number" },
        title: { type: "string" },
        content: { type: "string" },
      },
      required: ["content"],
      additionalProperties: false,
    },
  };
}

function sanitizeMindMap(
  root: unknown,
  depth: number,
): Record<string, unknown> {
  const source = (isRecord(root) ? root : {}) as Record<string, unknown>;
  const children =
    Array.isArray(source.children) && depth < 8
      ? source.children
          .slice(0, 12)
          .map((child) => sanitizeMindMap(child, depth + 1))
      : [];
  return {
    label: String(source.label ?? "").slice(0, 300),
    ...(source.note || source.description
      ? { note: String(source.note ?? source.description).slice(0, 2000) }
      : {}),
    ...(children.length ? { children } : {}),
  };
}

function outlineMindMap(
  node: Record<string, unknown>,
  depth: number,
): string[] {
  const lines = [
    `${"  ".repeat(depth)}- ${String(node.label ?? "")}`,
    ...(node.note ? [`${"  ".repeat(depth + 1)}${String(node.note)}`] : []),
  ];
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) {
    lines.push(...outlineMindMap(child as Record<string, unknown>, depth + 1));
  }
  return lines;
}

function escapeHTML(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markdownToHTML(markdown: string): string {
  const escaped = escapeHTML(markdown);
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
