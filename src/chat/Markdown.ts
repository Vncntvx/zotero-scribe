/**
 * Small, dependency-free Markdown renderer for the chat surface. It covers
 * the constructs that appear in LLM answers while escaping all raw HTML:
 * headings, fenced code, lists, blockquotes, emphasis, inline code, links and
 * display/inline math placeholders.
 */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const language = line.replace(/^\s*```/, "").trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index] ?? "")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      html.push(
        `<pre class="zgp-code"><code${
          language ? ` data-language="${escapeHTML(language)}"` : ""
        }>${escapeHTML(code.join("\n"))}</code></pre>`,
      );
      continue;
    }
    if (/^\s*(#{1,4})\s+/.test(line)) {
      const level = line.match(/^\s*(#{1,4})\s+/)?.[1]?.length ?? 1;
      html.push(
        `<h${level}>${inline(line.replace(/^\s*#+\s+/, ""))}</h${level}>`,
      );
      index += 1;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index] ?? "")) {
        quote.push((lines[index] ?? "").replace(/^\s*>\s?/, ""));
        index += 1;
      }
      html.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (
        index < lines.length &&
        (ordered
          ? /^\s*\d+\.\s+/.test(lines[index] ?? "")
          : /^\s*[-*+]\s+/.test(lines[index] ?? ""))
      ) {
        items.push(
          `<li>${inline(
            (lines[index] ?? "").replace(/^\s*(?:[-*+]|\d+\.)\s+/, ""),
          )}</li>`,
        );
        index += 1;
      }
      html.push(
        ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`,
      );
      continue;
    }
    if (/^\s*(---+|___+)\s*$/.test(line)) {
      html.push("<hr />");
      index += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index]?.trim() &&
      !/^\s*```/.test(lines[index] ?? "") &&
      !/^\s*(#{1,4})\s+/.test(lines[index] ?? "") &&
      !/^\s*>/.test(lines[index] ?? "") &&
      !/^\s*[-*+]\s+/.test(lines[index] ?? "") &&
      !/^\s*\d+\.\s+/.test(lines[index] ?? "")
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    html.push(`<p>${inline(paragraph.join(" "))}</p>`);
  }
  return html.join("\n");
}

function inline(source: string): string {
  let result = escapeHTML(source);
  result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
  result = result.replace(
    /\$\$([^$]+)\$\$/g,
    '<span class="zgp-math">$1</span>',
  );
  result = result.replace(
    /(^|[^$])\$([^$\n]+)\$/g,
    '$1<span class="zgp-math">$2</span>',
  );
  result = result.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt, url) => {
    const safe = safeURL(url);
    return safe
      ? `<img alt="${alt}" src="${safe}" class="zgp-image" />`
      : escapeHTML(alt);
  });
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label, url) => {
    const safe = safeURL(url);
    return safe
      ? `<a href="${safe}" target="_blank" rel="noreferrer">${label}</a>`
      : label;
  });
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return result;
}

function safeURL(url: string): string | undefined {
  const trimmed = url.trim().replace(/^<|>$/g, "");
  if (!/^(https?:|mailto:|#)/i.test(trimmed)) return undefined;
  return escapeHTML(trimmed);
}

export function escapeHTML(source: string): string {
  return source
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
