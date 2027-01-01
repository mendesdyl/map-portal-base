import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build, createServer } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mapPortal, problemIn, sourceOf } from "./portal.ts";

describe("sourceOf", () => {
  it("asks for one copy of what the base and a portal share", () => {
    expect(sourceOf(undefined)).toEqual({ resolve: { dedupe: ["ol", "lit", "map-portal-base"] } });
  });
  it("puts the source of the base in the place of its package", () => {
    const { resolve, server } = sourceOf(".", process.cwd());
    expect(resolve?.dedupe).toEqual(["ol", "lit", "map-portal-base"]);
    expect(server?.fs?.allow).toContain(process.cwd());
    const alias = resolve?.alias as { find: RegExp; replacement: string }[];
    const to = (name: string) =>
      alias
        .filter(({ find }) => find.test(name))
        .map(({ replacement }) => replacement.slice(process.cwd().length));
    expect(to("map-portal-base")).toEqual(["/src/index.ts"]);
    expect(to("map-portal-base/theme.css")).toEqual(["/src/theme.css"]);
    expect(to("map-portal-base/testing")).toEqual(["/testing/index.ts"]);
    expect(to("map-portal-base-extra")).toEqual([]);
  });
  it("says so when the base is not there", () => {
    expect(() => sourceOf("src", process.cwd())).toThrow(/BASE_SRC: there is no src\/index\.ts in .*src$/);
  });
});

describe("problemIn", () => {
  const PAGE = [
    "/site/node_modules/.pnpm/map-portal-base@1/node_modules/map-portal-base/lib/src/startPortal.js",
    "/site/node_modules/.pnpm/map-portal-base@1/node_modules/map-portal-base/lib/theme.css",
    "/site/node_modules/.pnpm/ol@10.11.0/node_modules/ol/Map.js",
    "/site/node_modules/.pnpm/ol@10.11.0/node_modules/ol/layer/Vector.js",
    "/site/node_modules/.pnpm/lit-html@3.3.3/node_modules/lit-html/lit-html.js",
    "/site/node_modules/ol-extras/Map.js",
    "\0vite/preload-helper.js",
  ];
  it("is fine with one copy of each and the theme", () => {
    expect(problemIn(PAGE)).toBeUndefined();
    expect(problemIn(["/site/src/other.ts"])).toBeUndefined();
  });
  it.each([
    ["ol", "/base/node_modules/.pnpm/ol@10.11.0/node_modules/ol/Feature.js"],
    [
      "map-portal-base",
      "/feature/node_modules/.pnpm/map-portal-base@2/node_modules/map-portal-base/lib/src/index.js",
    ],
    ["lit-html", "C:\\base\\node_modules\\lit-html\\lit-html.js"],
  ])("finds a second copy of %s", (name, module) => {
    const problem = problemIn([...PAGE, module]);
    expect(problem).toContain(`two copies of ${name} in one page`);
    expect(problem?.match(/\/node_modules\//g)?.length).toBeGreaterThan(1);
  });
  it("misses the theme of a portal", () => {
    expect(problemIn(PAGE.filter((id) => !id.endsWith(".css")))).toContain(
      'import "map-portal-base/theme.css"',
    );
  });
});

describe("a portal with a feature package that has a base of its own", () => {
  let dir = "";
  const write = (file: string, text: string) => {
    const to = path.join(dir, file);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, text);
  };
  /** A package whose one module says `text`. */
  const pack = (at: string, name: string, text: string) => {
    write(`${at}/package.json`, JSON.stringify({ name, version: "1.0.0", type: "module", main: "index.js" }));
    write(`${at}/index.js`, text);
  };
  const base = (at: string, whose: string) =>
    pack(
      `${at}/node_modules/map-portal-base`,
      "map-portal-base",
      `export const copy = "the copy of ${whose}";`,
    );
  const USES = 'export { copy as used } from "map-portal-base";';
  const config = () => ({
    root: path.join(dir, "portal"),
    configFile: false as const,
    logLevel: "silent" as const,
    plugins: [mapPortal({ config: path.join(dir, "portal/public/config") })],
  });
  /** All script of the built page. */
  async function built(): Promise<string> {
    const result = await build({ ...config(), build: { write: false, minify: false } });
    const { output } = [result].flat()[0] as { output: { code?: string }[] };
    return output.map((file) => file.code ?? "").join("");
  }
  /** All script that a browser gets from the dev server. */
  async function served(): Promise<string> {
    const server = await createServer({
      ...config(),
      cacheDir: path.join(dir, "cache"),
      server: { middlewareMode: true, ws: false },
    });
    const got = new Map<string, string>();
    const get = async (url: string): Promise<void> => {
      if (got.has(url)) return;
      got.set(url, "");
      const code = (await server.environments.client.transformRequest(url))?.code ?? "";
      got.set(url, code);
      for (const [, next = ""] of code.matchAll(/from\s*"(\/[^"]+)"/g)) await get(next);
    };
    try {
      await get("/main.js");
      return [...got.values()].join("");
    } finally {
      await server.close();
    }
  }

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "copies-")));
    base("portal", "the portal");
    write("portal/public/config/app.json", JSON.stringify({ title: "Portal" }));
    write("portal/index.html", '<script type="module" src="/main.js"></script>');
    write(
      "portal/main.js",
      'import { copy } from "map-portal-base";\nimport { used } from "feature";\ndocument.title = copy + used;',
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const linked = (text = USES) => {
    pack("feature", "feature", text);
    base("feature", "the feature");
    symlinkSync(path.join(dir, "feature"), path.join(dir, "portal/node_modules/feature"), "dir");
  };
  const installed = () => {
    pack("portal/node_modules/feature", "feature", USES);
    base("portal/node_modules/feature", "the feature");
  };
  it.each([
    ["linked", "the built page", linked, built],
    ["linked", "the dev server", linked, served],
    ["installed", "the built page", installed, built],
    ["installed", "the dev server", installed, served],
  ])("%s: %s has only the portal's base", async (_, _where, add, script) => {
    add();
    const text = await script();
    expect(text).toContain("the copy of the portal");
    expect(text).not.toContain("the copy of the feature");
  });
  it("does not build when a second copy gets in after all", async () => {
    linked('export { copy as used } from "./node_modules/map-portal-base/index.js";');
    await expect(built()).rejects.toThrow("two copies of map-portal-base in one page");
  });
});
