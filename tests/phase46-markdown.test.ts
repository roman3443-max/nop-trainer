import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderMarkdownLite } from "../src/lib/markdown";

describe("Phase 4.6 — markdown rendering for course pages", () => {
  it("renders headings, lists, paragraphs and responsive tables instead of raw markdown", () => {
    const html = renderMarkdownLite("## Команда\n\n- Ирина\n- Денис\n\n**Факт**\n\n| МП | Факт |\n| --- | --- |\n| Ирина | 1 650 |");
    expect(html).toContain("<h2>Команда</h2>");
    expect(html).toContain("<ul><li>Ирина</li><li>Денис</li></ul>");
    expect(html).toContain("markdown-table-wrap");
    expect(html).toContain("<table>");
    expect(html).toContain("<th>МП</th>");
    expect(html).toContain("<td>Ирина</td>");
    expect(html).not.toContain("| МП |");
  });

  it("normalizes CRLF legend markdown and escapes raw HTML", () => {
    const legend = readFileSync("content/legend.md", "utf8");
    const html = renderMarkdownLite(legend);
    expect(html).toContain("markdown-table-wrap");
    expect(html).toContain("<strong>Сергей Викторович Лебедев</strong>");
    expect(html).not.toContain("| --- |");
    expect(renderMarkdownLite("<script>alert(1)</script>")).toContain("&lt;script&gt;");
  });
});
