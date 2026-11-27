import { assert } from "chai";
import { installProActions } from "../src/modules/pro";

describe("built-in GPT actions", function () {
  it("attaches selected PDF context and registers without entitlement", async function () {
    const state: { pages?: unknown } = {};
    const calls: Array<{
      prompt: string;
      documents: unknown[];
      pages: unknown;
    }> = [];
    const pdfDocuments = [{ pageContent: "PDF body", metadata: { id: 42 } }];
    const window = {
      Meet: {
        Global: {
          views: {
            show() {},
            async ask(prompt: string, documents: unknown[]) {
              calls.push({
                prompt,
                documents,
                pages: state.pages,
              });
              return "answer";
            },
          },
        },
        Zotero: {
          items2documents: () => [{ pageContent: "metadata" }],
          getPDFPageCount: async () => 3,
          pdf2documents: async (
            _id: number,
            options: { startPageIndex: number; endPageIndex: number },
          ) => {
            state.pages = options;
            return pdfDocuments;
          },
        },
      },
    };
    const dispose = installProActions({
      window: window as unknown as Window,
      addon: {},
    });
    const actions = window.Meet.Global.proActions as Record<
      string,
      (items: unknown[]) => Promise<unknown>
    >;
    assert.isFunction(actions.generatePDFCanvases);
    await actions.generatePDFCanvases([
      {
        id: 42,
        getDisplayTitle: () => "Paper",
        isPDFAttachment: () => true,
      },
    ]);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].documents, pdfDocuments);
    assert.deepEqual(calls[0].pages, { startPageIndex: 0, endPageIndex: 2 });
    assert.include(calls[0].prompt, "Paper");
    dispose();
    assert.isUndefined(window.Meet.Global.proActions);
  });
});
