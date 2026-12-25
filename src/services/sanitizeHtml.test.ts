import { describe, expect, it } from "vitest";
import { plainTextHtml, safeUrl, sanitizeHtml } from "./sanitizeHtml";

describe("safeUrl", () => {
  it("keeps http(s), upgrades http, drops a stray $, rejects everything else", () => {
    expect(safeUrl("https://a.test/x?y=1")).toBe("https://a.test/x?y=1");
    expect(safeUrl("http://www.charts.example/a.docx")).toBe("https://www.charts.example/a.docx");
    expect(safeUrl("$https://a.test/x")).toBe("https://a.test/x");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//a.test", "/rel", "", "mailto:a@b.c"])
      expect(safeUrl(bad)).toBeNull();
  });
});

describe("plainTextHtml", () => {
  it("escapes and keeps line breaks", () => {
    expect(plainTextHtml("a <b>\nc & d")).toBe("a &lt;b&gt;<br>c &amp; d");
  });
});

describe("sanitizeHtml", () => {
  // DOMPurify itself needs a real browser DOM (happy-dom's parser does not support its node walking), so
  // its output is asserted in e2e/feature-popup.spec.ts against a hostile KML description.
  it("escapes plain text instead of parsing it (no DOMPurify needed)", async () => {
    expect(await sanitizeHtml("1 < 2\nline")).toBe("1 &lt; 2<br>line");
  });

  it("never returns markup unsanitised when DOMPurify cannot run (no DOM here)", async () => {
    const out = await sanitizeHtml('<img src="https://a.test/x.png" onerror="alert(1)">');
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;img");
  });
});
