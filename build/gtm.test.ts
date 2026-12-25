import { describe, expect, it } from "vitest";
import type { IndexHtmlTransformHook } from "vite";
import {
  analyticsEnabled,
  gtmPlugin,
  noindexPlugin,
  pageTextPlugin,
  resolveChannel,
  resolveCommit,
} from "./gtm";

type Tags = { tag: string; attrs?: Record<string, unknown>; children?: unknown; injectTo?: string }[];

function transform(plugin: { transformIndexHtml?: unknown }): Tags | undefined {
  const hook = plugin.transformIndexHtml as IndexHtmlTransformHook;
  return (hook as unknown as () => Tags | undefined)();
}

describe("gtmPlugin", () => {
  it("injects the loader and bootstrap in the head and the noscript iframe after <body>", () => {
    const tags = transform(gtmPlugin({ gtmId: "GTM-ABC1234", enabled: true }))!;
    const head = tags.filter((t) => t.injectTo === "head-prepend");
    expect(head[0]?.attrs?.src).toBe("https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234");
    expect(String(head[1]?.children)).toContain("event: 'gtm.js'");
    expect(String(head[1]?.children)).toContain("gtm.start");
    const body = tags.filter((t) => t.injectTo === "body-prepend");
    expect(body).toHaveLength(1);
    expect(String(body[0]?.children)).toContain("ns.html?id=GTM-ABC1234");
  });
  it("does nothing with a null id or when disabled", () => {
    expect(transform(gtmPlugin({ gtmId: null, enabled: true }))).toBeUndefined();
    expect(transform(gtmPlugin({ gtmId: "GTM-ABC1234", enabled: false }))).toBeUndefined();
  });
  it("rejects an id that is not GTM-XXXX", () => {
    expect(() => transform(gtmPlugin({ gtmId: 'GTM-A"><script>', enabled: true }))).toThrow(/gtmId/);
    expect(() => transform(gtmPlugin({ gtmId: "gtm-abc", enabled: true }))).toThrow();
  });
});

describe("pageTextPlugin", () => {
  const fill = (app: { title: string; description?: string }, html: string) =>
    (pageTextPlugin(app).transformIndexHtml as unknown as { handler: (html: string) => string }).handler(
      html,
    );
  it("fills the title and description everywhere, escaped", () => {
    expect(
      fill(
        { title: "Sea & <Sky>", description: 'Maps "daily" $&' },
        '<title>%APP_TITLE%</title><meta content="%APP_DESCRIPTION%"><h1>%APP_TITLE%</h1>',
      ),
    ).toBe(
      '<title>Sea &amp; &lt;Sky&gt;</title><meta content="Maps &quot;daily&quot; $&amp;"><h1>Sea &amp; &lt;Sky&gt;</h1>',
    );
  });
  it("uses the title when there is no description", () => {
    expect(fill({ title: "Maps" }, "%APP_DESCRIPTION%")).toBe("Maps");
  });
});

describe("noindexPlugin", () => {
  it("adds robots noindex only when enabled", () => {
    expect(transform(noindexPlugin(true))?.[0]?.attrs).toEqual({ name: "robots", content: "noindex" });
    expect(transform(noindexPlugin(false))).toBeUndefined();
  });
});

describe("build metadata", () => {
  it("resolves the channel, defaulting to dev", () => {
    expect(resolveChannel("release")).toBe("release");
    expect(resolveChannel("next")).toBe("next");
    expect(resolveChannel(undefined)).toBe("dev");
    expect(resolveChannel("production")).toBe("dev");
  });
  it("enables analytics only for release builds unless forced", () => {
    expect(analyticsEnabled("release", {})).toBe(true);
    expect(analyticsEnabled("next", {})).toBe(false);
    expect(analyticsEnabled("dev", {})).toBe(false);
    expect(analyticsEnabled("dev", { ANALYTICS: "1" })).toBe(true);
    expect(analyticsEnabled("release", { ANALYTICS: "0" })).toBe(false);
  });
  it("prefers APP_COMMIT, then git, then GITHUB_SHA", () => {
    expect(resolveCommit({ APP_COMMIT: "abcdef123" }, () => "zzz")).toBe("abcdef1");
    expect(resolveCommit({}, () => "1234567\n")).toBe("1234567");
    expect(
      resolveCommit({ GITHUB_SHA: "fedcba9876" }, () => {
        throw new Error("no git");
      }),
    ).toBe("fedcba9");
    expect(
      resolveCommit({}, () => {
        throw new Error("no git");
      }),
    ).toBe("unknown");
  });
});
