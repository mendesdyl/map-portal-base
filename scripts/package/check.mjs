#!/usr/bin/env node
// Checks a packed base, wherever it comes from: what is in it, how big it is, and that everything it promises is there.
//
//   node scripts/package/check.mjs <map-portal-base-x.y.z.tgz>
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isMain } from "./main.mjs";

/** A bigger package is no fault by itself: look at what came in, then raise these. */
const BUDGET = { kilobytes: 400, files: 340 };

/** Everything that may be in it. */
const ALLOWED = [
  /^(package\.json|README\.md|LICENSE|NOTICE)$/,
  /^lib\/(theme\.css|THIRD-PARTY-NOTICES)$/,
  /^lib\/(src|testing|build)\/[\w/-]+\.(js|d\.ts)$/,
  /^schemas\/\w+\.schema\.json$/,
  /^scripts\/(check|validate)-config\.mjs$/,
];
const REQUIRED = ["README.md", "LICENSE", "NOTICE", "lib/THIRD-PARTY-NOTICES"];

/** What is wrong with a package that has these files (path to text) and this size. */
export function problemsOf(files, bytes) {
  const problems = [];
  for (const file of files.keys())
    if (!ALLOWED.some((a) => a.test(file)) || /\btests?\b|\bfixtures?\b|\bdemo\b/.test(file))
      problems.push(`${file} does not belong in it`);
  const manifest = JSON.parse(files.get("package.json") ?? "{}");
  const promised = [
    ...REQUIRED,
    ...Object.values(manifest.exports ?? {}).flatMap((e) => (typeof e === "string" ? [e] : Object.values(e))),
    ...Object.values(manifest.bin ?? {}),
  ];
  for (const target of promised) {
    const [start, end] = target.replace("./", "").split("*");
    if (
      ![...files.keys()].some((f) =>
        end === undefined ? f === start : f.startsWith(start) && f.endsWith(end),
      )
    )
      problems.push(`${target} is missing`);
  }
  // A path on the machine that packed it.
  for (const [file, text] of files)
    if (/\/(Users|home)\/\w/.test(text)) problems.push(`${file} names a home folder`);
  // OpenLayers and Lit belong to the page: as dependencies, a portal could end up with two copies of one.
  for (const shared of ["ol", "lit"]) {
    if (manifest.dependencies?.[shared]) problems.push(`${shared} is a dependency: it must be a peer`);
    if (!manifest.peerDependencies?.[shared]) problems.push(`${shared} is not a peer dependency`);
  }
  if (bytes > BUDGET.kilobytes * 1024)
    problems.push(`${Math.ceil(bytes / 1024)} kB is over the budget of ${BUDGET.kilobytes} kB`);
  if (files.size > BUDGET.files) problems.push(`${files.size} files, more than the ${BUDGET.files} allowed`);
  return problems;
}

/** The files in a packed base, by their path in the package. */
export function unpack(tarball) {
  const dir = mkdtempSync(path.join(tmpdir(), "base-package-"));
  try {
    execFileSync("tar", ["-xzf", path.resolve(tarball), "-C", dir]);
    const top = path.join(dir, "package");
    return new Map(
      readdirSync(top, { recursive: true, withFileTypes: true })
        .filter((e) => !e.isDirectory())
        .map((e) => path.join(e.parentPath, e.name))
        .map((file) => [path.relative(top, file).split(path.sep).join("/"), readFileSync(file, "utf8")]),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  const [tarball] = process.argv.slice(2);
  if (!tarball) throw new Error("say which file: node scripts/package/check.mjs <tarball>");
  const files = unpack(tarball);
  const { size } = statSync(tarball);
  const problems = problemsOf(files, size);
  console.log(`${path.basename(tarball)}: ${files.size} files, ${Math.ceil(size / 1024)} kB`);
  for (const p of problems) console.error(`  - ${p}`);
  if (problems.length) process.exitCode = 1;
}
