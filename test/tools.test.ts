import { assert } from "chai";
import { ToolRegistry } from "../src/agent/tools";
import { ZoteroService } from "../src/zotero/ZoteroService";

const expectedTools = [
  "getAnchoredSelection",
  "describeTool",
  "calculate",
  "recallMemory",
  "saveMemory",
  "translateItemAbstracts",
  "fetchWebPage",
  "searchRelatedLiterature",
  "renderMindMap",
  "getResultSetPage",
  "suggestTagsForItems",
  "applyTagSuggestionDraft",
  "verifyRecoveryState",
  "chooseLocalFiles",
  "listLocalFiles",
  "importLocalAttachment",
  "readLocalFile",
  "hybridSearchLibrary",
  "advancedSearchLibrary",
  "findDuplicateItems",
  "searchPdfText",
  "extractPdfPages",
  "getPdfEvidence",
  "analyzePdfPage",
  "openPdf",
  "closeReaderTab",
  "undoAgentRun",
  "createCollection",
  "moveItemsToCollection",
  "ensureCollectionAndMoveItems",
  "renameCollection",
  "trashCollection",
  "addTags",
  "setItemFieldsBatch",
  "setItemFields",
  "formatItemShortTitles",
  "removeTags",
  "addTagsBatch",
  "replaceTagsBatch",
  "clearTags",
  "addRelatedItems",
  "removeRelatedItems",
  "createNote",
  "createNotesBatch",
  "appendToNote",
  "updateNote",
  "editNote",
  "addAnnotation",
  "addAnnotationsBatch",
  "updateAnnotation",
  "removeAnnotation",
  "trashItems",
];

describe("agent tools", function () {
  const registry = new ToolRegistry(new ZoteroService());

  it("registers the complete original tool surface", function () {
    assert.equal(registry.tools.length, 52);
    assert.deepEqual(
      registry.tools.map((tool) => tool.name),
      expectedTools,
    );
    assert.equal(registry.schema().length, 52);
  });

  it("evaluates bounded expressions", async function () {
    const result = JSON.parse(
      await registry.execute("calculate", { expression: "mean(1, 2, 3)" }),
    ) as { value: number };
    assert.equal(result.value, 2);
  });

  it("describes an individual tool schema", async function () {
    const result = JSON.parse(
      await registry.execute("describeTool", { name: "analyzePdfPage" }),
    ) as { success: boolean; inputSchema: { required: string[] } };
    assert.isTrue(result.success);
    assert.include(result.inputSchema.required, "attachmentId");
  });

  it("captures a run context and renders a rich mind map", async function () {
    registry.beginRun();
    const selection = JSON.parse(
      await registry.execute("getAnchoredSelection", {}),
    ) as { success: boolean; itemIds: number[] };
    assert.isTrue(selection.success);
    assert.isArray(selection.itemIds);

    const mindmap = JSON.parse(
      await registry.execute("renderMindMap", {
        title: "Test map",
        root: { label: "Root", children: [{ label: "Child" }] },
      }),
    ) as {
      richOutput: { version: number; blocks: Array<{ kind: string }> };
      text: string;
    };
    assert.equal(mindmap.richOutput.version, 1);
    assert.equal(mindmap.richOutput.blocks[0].kind, "mindmap");
    assert.include(mindmap.text, "Child");
    registry.endRun();
  });

  it("reads and writes the canonical memory note", async function () {
    const recall = JSON.parse(await registry.execute("recallMemory", {})) as {
      success: boolean;
      noteId?: number;
    };
    assert.isTrue(recall.success);
    assert.isOk(recall.noteId);
    const save = JSON.parse(
      await registry.execute("saveMemory", {
        section: "Session Log",
        text: "ZoteroScribe tool test entry",
      }),
    ) as { success: boolean; changed: boolean };
    assert.isTrue(save.success);
    const after = JSON.parse(
      await registry.execute("recallMemory", { query: "tool test" }),
    ) as { text: string };
    assert.include(after.text, "ZoteroScribe tool test entry");
    if (recall.noteId) await Zotero.Items.erase(recall.noteId);
  });

  it("rejects unknown tools explicitly", async function () {
    const result = JSON.parse(await registry.execute("doesNotExist", {})) as {
      error: string;
    };
    assert.match(result.error, /Unknown tool/);
  });
});
