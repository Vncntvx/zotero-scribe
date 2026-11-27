import { assert } from "chai";
import { renderMarkdown } from "../src/chat/Markdown";

describe("chat Markdown", function () {
  it("renders headings, emphasis, links and code without raw HTML", function () {
    const html = renderMarkdown(
      [
        "# 标题",
        "",
        "**粗体** 与 *斜体*，[链接](https://example.com)。",
        "",
        "```ts",
        "const x = 1;",
        "```",
      ].join("\n"),
    );
    assert.include(html, "<h1>标题</h1>");
    assert.include(html, "<strong>粗体</strong>");
    assert.include(html, "<em>斜体</em>");
    assert.include(html, 'href="https://example.com"');
    assert.include(html, "const x = 1;");
  });

  it("escapes script tags and rejects unsafe link protocols", function () {
    const html = renderMarkdown(
      '<script>alert("x")</script> [bad](javascript:alert(1))',
    );
    assert.notInclude(html, "<script>");
    assert.include(html, "&lt;script&gt;");
    assert.notInclude(html, "javascript:alert");
  });
});
