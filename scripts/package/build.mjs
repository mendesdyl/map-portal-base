#!/usr/bin/env node
// Builds lib/, the code that the package ships: one readable ES module per source module, its types, and the theme.
//
//   node scripts/package/build.mjs
//
// TypeScript writes the modules one by one, so nothing is bundled into them: OpenLayers and Lit stay imports, and the
// portal's own build decides what it needs. Two things are done to what it writes. Every address gets its file
// extension ("./store" becomes "./store.js", "ol/Map" becomes "ol/Map.js"), which Node and strict TypeScript settings
// need. And only what an entry point leads to is kept, so that no test and no fixture can slip in.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { isMain } from "./main.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** The modules behind the `exports` of package.json. */
export const ENTRIES = ["src/index.ts", "testing/index.ts", "build/vite.ts"];
const THEME = "src/theme.css";

/** Every place in a module that names another one: imports, re-exports, `import()` and `import("…").Type`. */
function addressesIn(file) {
  const found = [];
  const visit = (node) => {
    const address =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : ts.isImportTypeNode(node)
            ? node.argument.literal
            : undefined;
    if (address && ts.isStringLiteral(address)) found.push({ node, address });
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** "ol/Map" as "ol/Map.js", for a package that has no `exports` of its own to look the short name up in. */
export function withExtension(address, exists = existsSync) {
  const [, name, rest] = /^((?:@[^/]+\/)?[^/]+)(?:\/(.+))?$/.exec(address) ?? [];
  if (!rest || path.extname(rest)) return address;
  const folder = path.join(root, "node_modules", name);
  return exists(path.join(folder, `${rest}.js`)) ? `${address}.js` : address;
}

/**
 * The modules that `entries` lead to, each with full addresses in it. `modules` has the text of each by its path, and
 * `ending` is ".js" or ".d.ts". An import of a style sheet is taken out: the theme is an entry point of its own.
 */
export function reachable(modules, entries, ending) {
  const kept = new Map();
  const queue = [...entries];
  while (queue.length) {
    const at = queue.pop();
    if (kept.has(at)) continue;
    const text = modules.get(at);
    if (text === undefined) throw new Error(`${at} is missing`);
    const file = ts.createSourceFile(at, text, ts.ScriptTarget.ESNext, true);
    let out = text;
    // From the last to the first, so that a change does not move the places before it.
    for (const { node, address } of addressesIn(file).sort((a, b) => b.address.pos - a.address.pos)) {
      const name = address.text;
      if (name.endsWith(".css")) {
        out = out.slice(0, node.getStart(file)) + out.slice(node.end).replace(/^\r?\n/, "");
        continue;
      }
      let full = withExtension(name);
      if (name.startsWith(".")) {
        const target = path.posix.join(path.posix.dirname(at), name).replace(/\.[jt]s$/, "");
        const found = [target, `${target}/index`].find((t) => modules.has(t + ending));
        if (!found) throw new Error(`${at}: "${name}" leads nowhere`);
        queue.push(found + ending);
        full = path.posix.relative(path.posix.dirname(at), `${found}.js`).replace(/^(?!\.)/, "./");
      }
      out = `${out.slice(0, address.getStart(file) + 1)}${full}${out.slice(address.end - 1)}`;
    }
    kept.set(at, out);
  }
  return kept;
}

/** A style sheet with what it imports put in its place. */
export function inlineCss(file) {
  return readFileSync(file, "utf8").replace(/^@import "([^"]+)";\n?/gm, (_, name) =>
    inlineCss(
      name.startsWith(".") ? path.join(path.dirname(file), name) : path.join(root, "node_modules", name),
    ),
  );
}

function compile() {
  const { config } = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
  const { options } = ts.convertCompilerOptionsFromJson(
    { ...config.compilerOptions, noEmit: false, declaration: true, rewriteRelativeImportExtensions: true },
    root,
  );
  const program = ts.createProgram(
    [...ENTRIES, "src/env.d.ts"].map((e) => path.join(root, e)),
    {
      ...options,
      rootDir: root,
      outDir: root,
    },
  );
  const modules = new Map();
  const { diagnostics } = program.emit(undefined, (file, text) =>
    modules.set(path.relative(root, file).split(path.sep).join("/"), text),
  );
  const problems = [...ts.getPreEmitDiagnostics(program), ...diagnostics];
  if (problems.length)
    throw new Error(
      ts.formatDiagnostics(problems, {
        getCanonicalFileName: (f) => f,
        getCurrentDirectory: () => root,
        getNewLine: () => "\n",
      }),
    );
  return modules;
}

/** Whose work is inside the package itself, with the licences that ask to come along. */
export const notices = () => `This package contains work of others:

- lib/theme.css begins with the style sheet of OpenLayers (https://openlayers.org/), under the licence below.
- lib/src/ui/icons.js has shapes of Material Icons (https://github.com/google/material-design-icons), under the
  Apache License 2.0, which is in the file LICENSE.

The packages that it needs (see NOTICE) are installed beside it, each with its own licence file. A site that is built
from them contains their code, so publish their notices with it.

--- OpenLayers ---

${readFileSync(path.join(root, "node_modules/ol/LICENSE.md"), "utf8")}`;

export function build(out = path.join(root, "lib")) {
  const modules = compile();
  const files = new Map([
    [path.basename(THEME), inlineCss(path.join(root, THEME))],
    ["THIRD-PARTY-NOTICES", notices()],
  ]);
  for (const ending of [".js", ".d.ts"]) {
    const entries = ENTRIES.map((e) => e.replace(/\.ts$/, ending));
    for (const [at, text] of reachable(modules, entries, ending)) files.set(at, text);
  }
  rmSync(out, { recursive: true, force: true });
  for (const [at, text] of files) {
    const to = path.join(out, at);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, text);
  }
  return files.size;
}

if (isMain(import.meta.url)) console.log(`lib/: ${build()} files`);
