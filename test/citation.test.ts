import { assert } from "chai";
import { CitationService } from "../src/citation/CitationService";

describe("CitationService", function () {
  it("registers evidence markers and exposes the compatible registry facade", function () {
    const citations = new CitationService();
    const record = citations.register({
      itemId: 1,
      attachmentId: 2,
      page: 3,
      quote: "quoted evidence",
      title: "Paper",
    });
    assert.match(record.marker, /^zgp-/);
    assert.equal(citations.get(record.marker)?.quote, "quoted evidence");
    assert.match(citations.footnotes(), /quoted evidence/);

    const para = citations.registry.registerParaDoc(7, {
      quote: "paragraph evidence",
    });
    assert.equal(para?.marker, "[para-7]");
    assert.equal(citations.registry.getByParaN(7)?.quote, "paragraph evidence");
    const container = {};
    citations.registry.setContainerScope(container, "reader-1");
    assert.equal(
      citations.registry.getScopeForContainer(container),
      "reader-1",
    );
  });
});
