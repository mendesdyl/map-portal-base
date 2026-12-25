import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lightMarkdown, loadDescription, parseStac, parseWorldviewHtml } from "./serviceDescription";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const WV = "https://worldview.example/config/metadata/layers/a/b.html";

describe("Worldview text", () => {
  it("keeps the fragment", () => {
    expect(parseWorldviewHtml(fixture("description-worldview.html"), WV).html).toContain("GHRSST");
  });
  it("rejects the 200 'Page not found' page and an empty answer", () => {
    expect(() => parseWorldviewHtml(fixture("description-worldview-notfound.html"), WV)).toThrow();
    expect(() => parseWorldviewHtml("  ", WV)).toThrow();
  });
  it("resolves relative addresses against the source and leaves others", () => {
    const { html } = parseWorldviewHtml(
      '<a href="../c.html">c</a><img src="/i.png"><a href="#x">x</a><a href="mailto:a@b.c">m</a>',
      WV,
    );
    expect(html).toContain('href="https://worldview.example/config/metadata/layers/c.html"');
    expect(html).toContain('src="https://worldview.example/i.png"');
    expect(html).toContain('href="#x"');
    expect(html).toContain('href="mailto:a@b.c"');
  });
});

describe("STAC product", () => {
  it("reads title, text, DOI, licence and extents", () => {
    const d = parseStac(JSON.parse(fixture("description-stac.json")));
    expect(d.title).toBe("Global Ocean OSTIA Sea Surface Temperature and Sea Ice Analysis");
    expect(d.html).toContain("<p>");
    expect(d.links.map((l) => l.url)).toEqual([
      "https://doi.org/10.48670/moi-00165",
      "https://marine.copernicus.eu/user-corner/service-commitments-and-licence",
    ]);
    expect(d.coverage.start).toBe("2007-01-01");
    expect(d.coverage.extent?.[0]).toBeCloseTo(-179.975);
  });
  it("renders light Markdown without letting markup through", () => {
    expect(lightMarkdown("**Hi** <script>x</script>\n\n* [a](https://a.test/x)\n* https://b.test/y.")).toBe(
      '<p><strong>Hi</strong> &lt;script&gt;x&lt;/script&gt;</p><ul><li><a href="https://a.test/x">a</a></li>' +
        '<li><a href="https://b.test/y">https://b.test/y</a>.</li></ul>',
    );
    expect(() => parseStac({})).toThrow();
  });
});

describe("loading", () => {
  it("caches successful answers only", async () => {
    const desc = { format: "worldview-html" as const, url: "https://cache.test/a.html" };
    let calls = 0;
    const get = (ok: boolean) => async () => {
      calls += 1;
      return new Response(ok ? "plain words" : "", { status: ok ? 200 : 500 });
    };
    await expect(loadDescription(desc, undefined, get(false))).rejects.toThrow("500");
    await expect(loadDescription(desc, undefined, get(true))).resolves.toMatchObject({ html: "plain words" });
    await loadDescription(desc, undefined, get(true));
    expect(calls).toBe(2);
  });
});
