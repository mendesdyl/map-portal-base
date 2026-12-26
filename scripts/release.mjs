#!/usr/bin/env node
// The steps of a release. .github/workflows/release.yml runs them when a tag is pushed, and `dry-run` runs them all here.
// None of them publishes: that is one command at the end of the workflow, in the only job that may write.
//
//   node scripts/release.mjs verify [--tag v0.3.0] [--dry-run]   may this commit be released under this tag?
//   node scripts/release.mjs assets                              release/: the starter, the notes and the hashes
//   node scripts/release.mjs dry-run [--quick]                   everything but publishing; --quick skips the browser tests
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isMain } from "./package/main.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(root, "release");
const NAME = "mendesdyl/map-portal-base";
const REPO = `https://github.com/${NAME}`;
const STARTER = "map-portal-starter.tgz";

/** The version has one place, package.json. */
const versionOf = (dir = root) => JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")).version;
const tarballOf = (version) => `map-portal-base-${version}.tgz`;
/** Where a portal installs a version from. */
export const addressOf = (version) => `${REPO}/releases/download/v${version}/${tarballOf(version)}`;

const gitIn =
  (cwd) =>
  (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const isAncestor = (git, commit, of) => {
  try {
    git("merge-base", "--is-ancestor", commit, of);
    return true;
  } catch (e) {
    // 1 is git's "no". Anything else means that it does not know, such as a tag that was not fetched.
    if (e.status !== 1) throw e;
    return false;
  }
};

/** Why the commit that is checked out cannot be released as `tag`. */
export function problemsOf(tag, dir = root) {
  const version = versionOf(dir);
  const git = gitIn(dir);
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(version))
    problems.push(`the version in package.json is "${version}", not x.y.z`);
  if (tag !== `v${version}`) problems.push(`the tag is ${tag}, but package.json says ${version}`);
  if (!isAncestor(git, "HEAD", "origin/main"))
    problems.push(`the commit ${git("rev-parse", "--short", "HEAD")} is not on main`);
  return problems;
}

/** The tags of the releases on GitHub. Fails without an answer: "none" would mean that this is the first release. */
const releasesOnGitHub = () =>
  JSON.parse(
    execFileSync(
      "gh",
      ["release", "list", "--repo", NAME, "--exclude-drafts", "--limit", "1000", "--json", "tagName"],
      { encoding: "utf8" },
    ),
  ).map((release) => release.tagName);

/**
 * The release before `tag`: the newest of `releases` that this commit comes after. A tag alone does not count: when its
 * release failed, nobody was told of its changes, so they belong in the next notes.
 */
export function previousRelease(tag, releases, dir = root) {
  const git = gitIn(dir);
  return releases
    .filter((name) => /^v\d+\.\d+\.\d+$/.test(name) && name !== tag)
    .filter((name) => isAncestor(git, `refs/tags/${name}`, "HEAD"))
    .sort(new Intl.Collator("en", { numeric: true }).compare)
    .at(-1);
}

/** Subject and body of every commit after `from`, oldest first. */
export function commitsSince(from, dir = root) {
  return gitIn(dir)("log", "--no-merges", "--reverse", "--format=%s%x1f%b%x1e", `${from}..HEAD`)
    .split("\x1e")
    .map((commit) => commit.trim().split("\x1f"))
    .filter(([subject]) => subject)
    .map(([subject, body = ""]) => ({ subject, body }));
}

/** What the notes say of a commit: the kind of change, and how a portal moves with it when it breaks something. */
export function readCommit({ subject, body }) {
  const [, type, breaks, text = subject] = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/.exec(subject) ?? [];
  const told = /^BREAKING[ -]CHANGE: ([\s\S]+?)(?=\n\n|\n[\w-]+: |$(?![\s\S]))/m.exec(body)?.[1];
  return { type, text, move: told?.replace(/\s+/g, " ") ?? (breaks ? text : undefined) };
}

/** The text of a release. `commits` are those since `previous`, the release before; there is none before the first. */
export function notesOf({ version, sha256, previous, commits }) {
  const read = commits.map(readCommit);
  // An "@name" in a commit would send that person a message.
  const section = (title, lines) =>
    lines.length ? [`## ${title}`, "", ...lines.map((l) => `- ${l.replaceAll("@", "&#64;")}`), ""] : [];
  const texts = (type) => read.filter((c) => c.type === type).map((c) => c.text);
  return [
    ...(previous ? [] : ["The first release of Map Portal Base as a package.", ""]),
    "Install it in a portal, or update one:",
    "",
    "```sh",
    `pnpm add ${addressOf(version)}`,
    "```",
    "",
    `SHA-256 of the file: \`${sha256}\`. The portal's lockfile keeps a hash of its own and refuses any other file.`,
    "",
    ...section(
      "How to move",
      read.flatMap((c) => c.move ?? []),
    ),
    ...section("New", texts("feat")),
    ...section("Fixed", texts("fix")),
    `[All changes](${REPO}/${previous ? `compare/${previous}...` : "commits/"}v${version})`,
    "",
  ].join("\n");
}

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Puts beside the packed base in release/ what else belongs to a release, and gives the notes. */
function makeAssets() {
  const version = versionOf();
  const files = [tarballOf(version), STARTER].map((name) => path.join(OUT, name));
  const [tarball, starter] = files;
  gitIn(root)(
    "archive",
    "--format=tar.gz",
    "--prefix=my-portal/",
    `--output=${starter}`,
    "HEAD:templates/starter",
  );
  const sums = files.map((file) => `${sha256(file)}  ${path.basename(file)}\n`);
  writeFileSync(path.join(OUT, "SHA256SUMS"), sums.join(""));
  const previous = previousRelease(`v${version}`, releasesOnGitHub());
  const commits = previous ? commitsSince(previous) : [];
  const notes = notesOf({ version, sha256: sha256(tarball), previous, commits });
  writeFileSync(path.join(OUT, "notes.md"), notes);
  return notes;
}

function dryRun(quick) {
  const run = (command, ...args) => {
    console.log(`\n$ ${[command, ...args].join(" ")}`);
    execFileSync(command, args, { cwd: root, stdio: "inherit" });
  };
  const version = versionOf();
  const tarball = path.join("release", tarballOf(version));
  const problems = problemsOf(`v${version}`);
  run("pnpm", "validate:config");
  run("pnpm", "check");
  if (!quick) run("pnpm", "test:e2e");
  run("pnpm", "package");
  run("node", "scripts/package/check.mjs", tarball);
  run("node", "scripts/package/try-starter.mjs", tarball, "--browser");
  console.log(`\n--- release/notes.md ---\n${makeAssets()}---`);
  console.log(
    `Not done, only the workflow does it: gh release create v${version} with the files in release/.`,
  );
  if (quick) console.log("The base's own browser tests were left out (--quick).");
  for (const p of problems) console.log(`A real release would stop at the first step: ${p}.`);
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { tag: { type: "string" }, "dry-run": { type: "boolean" }, quick: { type: "boolean" } },
  });
  const [step] = positionals;
  if (step === "assets") return console.log(makeAssets());
  if (step === "dry-run") return dryRun(values.quick);
  if (step !== "verify") throw new Error("say which step: verify, assets or dry-run");
  const tag = values.tag ?? `v${versionOf()}`;
  const problems = problemsOf(tag);
  for (const p of problems)
    console.error(`${values["dry-run"] ? "A real release would stop" : "No release"}: ${p}`);
  if (!problems.length) console.log(`${tag} can be released from here`);
  else if (!values["dry-run"]) process.exitCode = 1;
}

if (isMain(import.meta.url)) main();
