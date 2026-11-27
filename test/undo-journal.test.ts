import { assert } from "chai";
import { UndoJournal } from "../src/agent/UndoJournal";

describe("UndoJournal", function () {
  it("records compensating actions, reports pending state and applies them in reverse order", async function () {
    const journal = new UndoJournal();
    journal.beginRun();
    const applied: string[] = [];
    journal.record("field:1", async () => {
      applied.push("field");
    });
    journal.record("tag:2", async () => {
      applied.push("tag");
    });
    journal.closeRun();

    const pending = journal.recoveryState();
    assert.deepEqual(pending.targetKeys, ["field:1", "tag:2"]);
    assert.equal(pending.reasonCode, "undo-available");

    const undone = await journal.undo();
    assert.equal(undone.undone, 2);
    assert.deepEqual(applied, ["tag", "field"]);
    assert.equal(journal.recoveryState().reasonCode, "no-interrupted-write");
  });
});
