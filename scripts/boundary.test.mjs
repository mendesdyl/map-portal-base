// What keeps this a base: the code names no data provider, its folders depend on each other in one direction,
// and a portal brings and keeps everything itself. Each could slip past a review one small step at a time, so
// they are tests.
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

const isTest = (path) => /\.test\.(ts|mjs)$/.test(path);
const codeIn = (...paths) =>
  paths.flatMap(files).filter((p) => /\.ts$/.test(p) && !isTest(p) && !isFixture(p));

const parse = (path, text = readFileSync(path, "utf8")) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true);

/** Every module that a file names: imports (of types too), re-exports, `import()` and `import("…").Type`. */
function importsOf(file) {
  const found = [];
  const step = (node) => {
    const target =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : ts.isImportTypeNode(node)
            ? node.argument.literal
            : undefined;
    if (target) found.push({ to: target.text ?? target.getText(), line: lineOf(file, node) });
    ts.forEachChild(node, step);
  };
  step(file);
  return found;
}
const lineOf = (file, node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
/** "./a" as written in `path`, from the root: "src/core/a". */
const resolved = (path, to) => rel(join(dirname(path), to));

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
    const outside = sources.flatMap((path) =>
      importsOf(program.getSourceFile(path))
        .filter(({ to }) => !to.startsWith(".") || !PURE.includes(dirname(resolved(path, to))))
        .map(({ to, line }) => `${rel(path)}:${line} imports ${to}`),
    );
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

describe("dependencies go one way: features -> ui -> map -> services -> core, time, url", () => {
  const PURE = ["core", "time", "url"];
  /** What each folder may use, besides itself. A type import counts: it ties the folders just the same. */
  const MAY_USE = {
    services: { folders: PURE, not: /^(ol|lit)(\/|$)/ },
    map: { folders: ["services", ...PURE], not: /^lit(\/|$)/ },
    ui: { folders: ["map", "services", ...PURE], not: /^$/ },
    features: { folders: ["ui", "map", "services", ...PURE], not: /^$/ },
  };
  it.each(Object.entries(MAY_USE))("%s", (folder, { folders, not }) => {
    const paths = codeIn(`src/${folder}`);
    expect(paths.length).toBeGreaterThan(0);
    const wrong = paths.flatMap((path) =>
      importsOf(parse(path))
        .filter(({ to }) =>
          to.startsWith(".")
            ? ![folder, ...folders].includes(resolved(path, to).split("/")[1])
            : not.test(to),
        )
        .map(({ to, line }) => `${rel(path)}:${line} imports ${to}`),
    );
    expect(wrong).toEqual([]);
  });
});

describe("the demo is a portal like any other", () => {
  it("uses nothing of the base but its public entry", () => {
    const inside = codeIn("src/main.ts", "demo").flatMap((path) =>
      importsOf(parse(path))
        .map(({ to }) => resolved(path, to))
        .filter((to) => to !== "src/index" && !to.startsWith("demo/")),
    );
    expect(inside).toEqual([]);
  });
  it("is used by nothing of the base", () => {
    const back = codeIn("src")
      .filter((path) => rel(path) !== "src/main.ts")
      .flatMap((path) =>
        importsOf(parse(path))
          .filter(({ to }) => to.startsWith("."))
          .map(({ to }) => resolved(path, to))
          .filter((to) => to.startsWith("demo") || to === "src/main"),
      );
    expect(back).toEqual([]);
  });
});

describe("a portal keeps everything itself", () => {
  /**
   * What stays shared by every portal on a page. Each holds nothing of a portal: a cache by address (without
   * the user's key) or by the config object itself, a library loaded once, or a counter that only makes ids
   * unique.
   */
  const SHARED = [
    "src/core/actions.ts uidCounter",
    "src/core/sourceChain.ts resolved",
    "src/map/sources/repaintedTiles.ts raw",
    "src/services/gibsColormap.ts cache",
    "src/services/sanitizeHtml.ts purify",
    "src/services/serviceDescription.ts cache",
    "src/services/userDataStore.ts counter",
  ];

  /** What changes at module level in `file`, as "name" of the constant. */
  function mutables(file) {
    const found = [];
    const readonlyType = (t) =>
      Boolean(t) &&
      ((ts.isTypeOperatorNode(t) && t.operator === ts.SyntaxKind.ReadonlyKeyword) ||
        (ts.isTypeReferenceNode(t) && /^Readonly/.test(t.typeName.getText(file))));
    const changes = (e, type) => {
      if (ts.isAsExpression(e) || ts.isSatisfiesExpression(e)) {
        const constant = ts.isAsExpression(e) && e.type.getText(file) === "const";
        return !constant && !readonlyType(e.type) && changes(e.expression, type);
      }
      if (ts.isParenthesizedExpression(e)) return changes(e.expression, type);
      if (readonlyType(type)) return false;
      if (ts.isNewExpression(e) || ts.isArrayLiteralExpression(e) || ts.isObjectLiteralExpression(e))
        return true;
      return ts.isCallExpression(e) && /^(create|make|new)[A-Z]/.test(e.expression.getText(file));
    };
    for (const statement of file.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const { flags, declarations } = statement.declarationList;
      for (const d of declarations)
        if (!(flags & ts.NodeFlags.Const) || (d.initializer && changes(d.initializer, d.type)))
          found.push(d.name.getText(file));
    }
    return found;
  }

  it("knows shared state when it sees it", () => {
    const found = (text) => mutables(parse("a.ts", text));
    for (const text of [
      "let a = 1;",
      "export const a = new Map<string, number>();",
      "const a = [1];",
      "const a: Record<string, number> = {};",
      "const a = {} as Record<string, number>;",
      "const a = createStore();",
    ])
      expect(found(text), text).toEqual(["a"]);
    for (const text of [
      "const a = 1;",
      "const a = [1] as const;",
      "const a = { b: 1 } as const satisfies Record<string, number>;",
      "const a: readonly number[] = [1];",
      "const a: ReadonlySet<string> = new Set();",
      "const a = () => [1];",
      "function f() { let a = 1; return a; }",
    ])
      expect(found(text), text).toEqual([]);
  });

  it("no module-level state outside the list", () => {
    const found = codeIn("src").flatMap((path) =>
      mutables(parse(path)).map((name) => `${rel(path)} ${name}`),
    );
    expect(found.sort()).toEqual([...SHARED].sort());
  });

  it("no register* function: a feature registers through PortalApi", () => {
    const found = codeIn("src").flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(/export .*\bregister\w*/g)].map((m) => `${rel(path)} ${m[0]}`),
    );
    expect(found).toEqual([]);
  });

  it("no looking for its own elements in the page", () => {
    const found = codeIn("src")
      .filter((path) => rel(path) !== "src/main.ts")
      .flatMap((path) =>
        [...readFileSync(path, "utf8").matchAll(/\bdocument\.(querySelector|getElement)\w*/g)].map(
          (m) => `${rel(path)} ${m[0]}`,
        ),
      );
    expect(found).toEqual([]);
  });
});
