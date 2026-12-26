import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { inlineCss, notices, reachable, withExtension } from "./build.mjs";
import { problemsOf } from "./check.mjs";

describe("reachable", () => {
  const modules = new Map(
    Object.entries({
      "src/index.js":
        'import "./theme.css";\nimport { a } from "./a";\nexport { b } from "./ui/b";\nimport "ol/Map";\n',
      "src/a.js": 'export const a = () => import("./ui/late");\n',
      "src/ui/b.js": 'import { html } from "lit";\nexport * from "../kit";\n',
      "src/ui/late.js": "",
      "src/kit/index.js": 'const text = "./not/an/import";\n',
      "src/a.test.js": 'import "./a";\n',
      "src/index.d.ts": 'export type T = import("./types").T;\n',
      "src/types.d.ts": 'export { M } from "./m.ts";\n',
      "src/m.d.ts": "",
    }),
  );
  it("keeps what the entries lead to, and gives every address its file", () => {
    const kept = reachable(modules, ["src/index.js"], ".js");
    expect([...kept.keys()].sort()).toEqual([
      "src/a.js",
      "src/index.js",
      "src/kit/index.js",
      "src/ui/b.js",
      "src/ui/late.js",
    ]);
    expect(kept.get("src/index.js")).toBe(
      'import { a } from "./a.js";\nexport { b } from "./ui/b.js";\nimport "ol/Map.js";\n',
    );
    expect(kept.get("src/a.js")).toContain('import("./ui/late.js")');
    expect(kept.get("src/ui/b.js")).toBe('import { html } from "lit";\nexport * from "../kit/index.js";\n');
    expect(kept.get("src/kit/index.js")).toBe(modules.get("src/kit/index.js"));
  });
  it("follows types too", () => {
    const kept = reachable(modules, ["src/index.d.ts"], ".d.ts");
    expect(kept.get("src/index.d.ts")).toBe('export type T = import("./types.js").T;\n');
    expect(kept.get("src/types.d.ts")).toBe('export { M } from "./m.js";\n');
    expect(kept.has("src/m.d.ts")).toBe(true);
  });
  it("fails on an address that leads nowhere", () => {
    expect(() => reachable(new Map([["a.js", 'import "./b";']]), ["a.js"], ".js")).toThrow(
      '"./b" leads nowhere',
    );
  });
});

it("withExtension names the file, unless the package says what its short names mean", () => {
  expect(withExtension("ol")).toBe("ol");
  expect(withExtension("ol/layer/Vector")).toBe("ol/layer/Vector.js");
  expect(withExtension("ol/proj")).toBe("ol/proj.js"); // there is a folder of that name too
  expect(withExtension("lit/directives/live.js")).toBe("lit/directives/live.js");
});

describe("the style sheet", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "css-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it("has what it imports in it, in order", () => {
    writeFileSync(path.join(dir, "a.css"), '/* a */\n@import "ol/ol.css";\n@import "./b.css";\na {}\n');
    writeFileSync(path.join(dir, "b.css"), "b {}\n");
    const css = inlineCss(path.join(dir, "a.css"));
    expect(css).toMatch(/^\/\* a \*\/\n[\s\S]*\.ol-box[\s\S]*b \{\}\na \{\}\n$/);
    expect(inlineCss("src/theme.css")).not.toContain("@import");
  });
});

it("the notices have the licence of OpenLayers in full, whose styles are in the package", () => {
  const licence = readFileSync("node_modules/ol/LICENSE.md", "utf8");
  expect(licence).toContain("Redistributions in binary form must reproduce the above copyright notice");
  expect(notices()).toContain(licence);
});

describe("a packed base", () => {
  const manifest = {
    exports: {
      ".": { types: "./lib/src/index.d.ts", default: "./lib/src/index.js" },
      "./schemas/*": "./schemas/*",
    },
    bin: { check: "./scripts/check-config.mjs" },
    peerDependencies: { lit: "3", ol: "10" },
  };
  const files = (over = {}) =>
    new Map(
      Object.entries({
        "package.json": JSON.stringify(manifest),
        "README.md": "",
        LICENSE: "",
        NOTICE: "",
        "lib/THIRD-PARTY-NOTICES": "",
        "lib/src/index.js": "",
        "lib/src/index.d.ts": "",
        "schemas/app.schema.json": "",
        "scripts/check-config.mjs": "",
        ...over,
      }),
    );
  it("has everything that it promises, and nothing else", () => {
    expect(problemsOf(files(), 1000)).toEqual([]);
    const less = files();
    for (const file of [
      "lib/src/index.d.ts",
      "schemas/app.schema.json",
      "scripts/check-config.mjs",
      "NOTICE",
    ])
      less.delete(file);
    expect(problemsOf(less, 1000)).toEqual([
      "NOTICE is missing",
      "./lib/src/index.d.ts is missing",
      "./schemas/* is missing",
      "./scripts/check-config.mjs is missing",
    ]);
  });
  it.each([
    "lib/src/a.test.js",
    "lib/src/fixtures/a.js",
    "demo/main.ts",
    "e2e/visual/a.png",
    "lib/src/a.ts",
    ".env",
  ])("has no %s", (file) => {
    expect(problemsOf(files({ [file]: "" }), 1000)).toEqual([`${file} does not belong in it`]);
  });
  it("tells nobody where it was packed", () => {
    expect(problemsOf(files({ "lib/src/index.js": "// /Users/name/x" }), 1000)).toEqual([
      "lib/src/index.js names a home folder",
    ]);
  });
  it("leaves OpenLayers and Lit to the page", () => {
    const own = JSON.stringify({ ...manifest, dependencies: { ol: "10" }, peerDependencies: { lit: "3" } });
    expect(problemsOf(files({ "package.json": own }), 1000)).toEqual([
      "ol is a dependency: it must be a peer",
      "ol is not a peer dependency",
    ]);
  });
  it("keeps to its budget", () => {
    const many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`lib/src/m${i}.js`, ""]));
    expect(problemsOf(files(many), 1_000_000)).toEqual([
      "977 kB is over the budget of 400 kB",
      "409 files, more than the 340 allowed",
    ]);
  });
});

it("every file that defines an element counts as one with side effects, or a build would leave it out", () => {
  const { sideEffects } = JSON.parse(readFileSync("package.json", "utf8"));
  // The source (for the demo and BASE_SRC) and what is built from it.
  for (const folder of ["./src/ui/**", "./lib/src/ui/**"]) expect(sideEffects).toContain(folder);
  const defining = readdirSync("src", { recursive: true })
    .filter((file) => file.endsWith(".ts") && !/\.test\.ts$|^fixtures/.test(file))
    .filter((file) => readFileSync(path.join("src", file), "utf8").includes("customElements.define("));
  expect(defining.length).toBeGreaterThan(20);
  expect(defining.filter((file) => !file.startsWith("ui/"))).toEqual([]);
});
