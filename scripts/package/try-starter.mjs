#!/usr/bin/env node
// Tries a packed base the way a new portal uses it: a copy of templates/starter, outside this repository, installs the
// file and runs its own checks.
//
//   node scripts/package/try-starter.mjs <map-portal-base-x.y.z.tgz> [--browser] [--keep]
//
// --browser runs the starter's browser tests too: on the package, and once more on this folder's source (BASE_SRC).
// --keep leaves the copy where it is, to look at.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../..", import.meta.url));
const NAME = "map-portal-base";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { browser: { type: "boolean" }, keep: { type: "boolean" } },
});
const [file] = positionals;
if (!file) throw new Error("say which file: node scripts/package/try-starter.mjs <tarball>");
const tarball = path.resolve(file);

const dir = mkdtempSync(path.join(tmpdir(), "starter-"));
const run = (command, args, env = {}) => {
  console.log(
    `\n$ ${[command, ...args].join(" ")}${env.BASE_SRC ? "   (on the source, with BASE_SRC)" : ""}`,
  );
  execFileSync(command, args, { cwd: dir, stdio: "inherit", env: { ...process.env, ...env } });
};

try {
  cpSync(path.join(root, "templates/starter"), dir, {
    recursive: true,
    filter: (from) => !/[/\\](node_modules|dist|test-results|playwright-report)$/.test(from),
  });
  const manifest = path.join(dir, "package.json");
  const json = JSON.parse(readFileSync(manifest, "utf8"));
  json.dependencies[NAME] = `file:${tarball}`;
  writeFileSync(manifest, JSON.stringify(json, null, 2));
  // The same versions of everything else as here, so that a new one elsewhere cannot turn this red.
  copyFileSync(path.join(root, "pnpm-lock.yaml"), path.join(dir, "pnpm-lock.yaml"));
  run("pnpm", ["install", "--no-frozen-lockfile"]);

  const { exports } = JSON.parse(readFileSync(path.join(dir, "node_modules", NAME, "package.json"), "utf8"));
  const modules = Object.entries(exports).flatMap(([entry, to]) =>
    to.default ? [entry.replace(".", NAME)] : [],
  );
  run("node", [
    "--input-type=module",
    "-e",
    modules.map((m) => `await import(${JSON.stringify(m)});`).join(""),
  ]);

  run("pnpm", ["check"]);
  if (values.browser) {
    run("pnpm", ["test:e2e"]);
    run("pnpm", ["test:e2e"], { BASE_SRC: root });
  } else run("pnpm", ["build"]);
  console.log(`\nThe starter works with ${path.basename(tarball)}.`);
} finally {
  if (values.keep) console.log(`The copy is in ${dir}`);
  else rmSync(dir, { recursive: true, force: true });
}
