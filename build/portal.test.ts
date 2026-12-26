import { describe, expect, it } from "vitest";
import { problemIn, sourceOf } from "./portal.ts";

describe("sourceOf", () => {
  it("asks for one copy of what the base and a portal share", () => {
    expect(sourceOf(undefined)).toEqual({ resolve: { dedupe: ["ol", "lit"] } });
  });
  it("puts the source of the base in the place of its package", () => {
    const { resolve, server } = sourceOf(".", process.cwd());
    expect(resolve?.dedupe).toEqual(["ol", "lit"]);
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
