import { assert } from "chai";
import { ZoteroService } from "../src/zotero/ZoteroService";

describe("ZoteroService", function () {
  let item: Zotero.Item;
  let itemID = 0;

  before(async function () {
    item = new Zotero.Item("book");
    item.setField("title", "ZoteroScribe service test");
    await item.saveTx();
    itemID = item.id;
  });

  after(async function () {
    if (itemID) await Zotero.Items.erase(itemID);
  });

  it("reads items and updates fields", async function () {
    const service = new ZoteroService();
    const loaded = await service.item(itemID);
    assert.isOk(loaded);
    assert.equal(loaded?.getField?.("title"), "ZoteroScribe service test");
    const result = await service.setItemFields(itemID, {
      title: "Updated title",
    });
    assert.deepEqual(result.fields, ["title"]);
    assert.equal(
      (await service.item(itemID))?.getField?.("title"),
      "Updated title",
    );
  });

  it("adds, replaces and clears tags", async function () {
    const service = new ZoteroService();
    await service.addTags([itemID], ["alpha", "beta"]);
    let tags = (await service.item(itemID))?.getTags?.().map((tag) => tag.tag);
    assert.includeMembers(tags ?? [], ["alpha", "beta"]);
    await service.replaceTagsBatch([{ itemId: itemID, tags: ["gamma"] }]);
    tags = (await service.item(itemID))?.getTags?.().map((tag) => tag.tag);
    assert.deepEqual(tags, ["gamma"]);
    await service.clearTags([itemID]);
    tags = (await service.item(itemID))?.getTags?.().map((tag) => tag.tag);
    assert.deepEqual(tags, []);
  });

  it("creates and moves collections", async function () {
    const service = new ZoteroService();
    const collection = await service.createCollection(
      "ZoteroScribe test collection",
    );
    assert.isOk(collection.id);
    const moved = await service.moveItemsToCollection([itemID], collection.id!);
    assert.deepEqual(moved.success, [itemID]);
    assert.isTrue(await service.trashCollection(collection.id!));
  });

  it("creates a standalone note", async function () {
    const service = new ZoteroService();
    const note = await service.createStandaloneNote("<p>note body</p>");
    assert.isOk(note?.id);
    assert.include(note?.getNote?.() ?? "", "note body");
    if (note?.id) await Zotero.Items.erase(note.id);
  });
});
