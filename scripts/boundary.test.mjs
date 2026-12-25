// What keeps this a base: the code names no data provider, and its pure folders stay pure. Both would pass
// a review one small step at a time, so they are tests.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const rel = (path) => relative(root, path).split(sep).join("/");

function files(path) {
  const full = join(root, path);
  if (!statSync(full).isDirectory()) return [full];
  return readdirSync(full, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

const isFixture = (path) => rel(path).includes("/fixtures/");

/** Provider names. "firms" is not in "confirms" or "affirms". */
const PROVIDERS = /noaa|coastwatch|(?<!con|af)firms|erddap|thredds|copernicus|cmems|nesdis/i;

describe("provider names", () => {
  it("knows a provider's name when it sees one", () => {
    for (const text of [
      "VIIRS_NOAA20",
      "CoastWatch",
      "FIRMS",
      "/erddap/",
      "thredds-wms",
      "Copernicus",
      "CMEMS",
    ])
      expect(PROVIDERS.test(text), text).toBe(true);
    for (const text of ["it confirms the choice", "Affirms", "no aapt"])
      expect(PROVIDERS.test(text), text).toBe(false);
  });

  // Names of data sets (VIIRS_NOAA20) belong in config and in fixtures, wording in config.
  it("are nowhere in the code", () => {
    const found = ["src", "schemas", "build", "index.html"]
      .flatMap(files)
      .filter((path) => !isFixture(path))
      .flatMap((path) => [
        ...(PROVIDERS.test(rel(path)) ? [`${rel(path)} (file name)`] : []),
        ...readFileSync(path, "utf8")
          .split("\n")
          .flatMap((line, i) => (PROVIDERS.test(line) ? [`${rel(path)}:${i + 1} ${line.trim()}`] : [])),
      ]);
    expect(found).toEqual([]);
  });
});

describe("core, time and url are pure", () => {
  const PURE = ["src/core", "src/time", "src/url"];
  const sources = PURE.flatMap(files).filter((path) => /(?<!\.test)\.ts$/.test(path) && !isFixture(path));
  /** Declared by the DOM library, but part of every JavaScript runtime. */
  const EVERYWHERE = new Set(["URL", "URLSearchParams", "AbortSignal", "AbortController", "fetch"]);

  const program = ts.createProgram(sources, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  /** Calls `visit` with every node of the pure files, its place ("src/core/a.ts:3") and its file. */
  const walk = (visit) => {
    for (const path of sources) {
      const file = program.getSourceFile(path);
      const step = (node) => {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
        visit(node, `${rel(path)}:${line + 1}`, path);
        ts.forEachChild(node, step);
      };
      step(file);
    }
  };

  it("import nothing but each other", () => {
    expect(sources.length).toBeGreaterThan(10);
    const outside = [];
    walk((node, where, path) => {
      const target =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : ts.isImportTypeNode(node)
              ? node.argument.literal
              : undefined;
      if (!target) return;
      const to = target.text ?? target.getText();
      const folder = rel(join(dirname(path), to))
        .split("/")
        .slice(0, 2)
        .join("/");
      if (!to.startsWith(".") || !PURE.includes(folder)) outside.push(`${where} imports ${to}`);
    });
    expect(outside).toEqual([]);
  });

  it("use nothing of the DOM", () => {
    const used = [];
    walk((node, where) => {
      if (!ts.isIdentifier(node) || EVERYWHERE.has(node.text)) return;
      // A member of something allowed (`url.searchParams`) is fine; what counts is where a chain starts.
      // `globalThis.document` starts at the DOM all the same.
      const member = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
      if (member && node.parent.expression.getText() !== "globalThis") return;
      const declared = checker.getSymbolAtLocation(node)?.declarations ?? [];
      if (
        declared.length &&
        declared.every((d) => /\/lib\.dom[^/]*\.d\.ts$/.test(d.getSourceFile().fileName))
      )
        used.push(`${where} uses ${node.text}`);
    });
    expect(used).toEqual([]);
  });
});
