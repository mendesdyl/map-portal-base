import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressOf, commitsSince, notesOf, previousRelease, problemsOf, readCommit } from "./release.mjs";

const { version, packageManager } = JSON.parse(readFileSync("package.json", "utf8"));

describe("the starter", () => {
  const starter = JSON.parse(readFileSync("templates/starter/package.json", "utf8"));
  it("installs the version that package.json names", () => {
    expect(starter.dependencies["map-portal-base"]).toBe(addressOf(version));
  });
  it("has a licence, for it is handed out on its own too", () => {
    expect(readFileSync("templates/starter/LICENSE", "utf8")).toBe(readFileSync("LICENSE", "utf8"));
  });
  it.each(["README.md", "CONTRIBUTING.md", "templates/starter/README.md"])(
    "%s names the pnpm that is used, and nothing that Node 25 and later leave out",
    (file) => {
      const text = readFileSync(file, "utf8");
      expect(starter.packageManager).toBe(packageManager);
      const major = /^pnpm@(\d+)\./.exec(packageManager)?.[1];
      expect(new Set(text.match(/npx pnpm[\w.@]*/g))).toEqual(new Set([`npx pnpm@${major}`]));
      expect(text).not.toMatch(/corepack/i);
    },
  );
});

describe("the workflow", () => {
  const workflow = readFileSync(".github/workflows/release.yml", "utf8");
  const [before, publish] = workflow.split(/^ {2}publish:$/m);
  /** The condition under which a command runs. */
  const conditionOf = (command) =>
    workflow.split(`- run: ${command}\n`)[1]?.match(/^ {8}if: (.+)$/m)?.[1] ?? "never found";

  it("starts with a tag, or by hand as a dry run", () => {
    expect(/^on:\n([\s\S]+?)\n\n/m.exec(workflow)?.[1]).toBe(
      '  push:\n    tags: ["v*"]\n  workflow_dispatch:',
    );
    expect(conditionOf('node scripts/release.mjs verify --tag "$GITHUB_REF_NAME"')).toBe(
      "github.event_name == 'push'",
    );
    expect(conditionOf("node scripts/release.mjs verify --dry-run")).toBe("github.event_name != 'push'");
  });
  it("does one thing after the other: verify, every check, the files, the release", () => {
    const needs = [...workflow.matchAll(/^ {2}(\w+):\n(?: {4}name: .+\n)?(?: {4}needs: (.+)\n)?/gm)];
    expect(needs.map(([, job, first]) => [job, first]).slice(-4)).toEqual([
      ["verify", undefined],
      ["checks", "verify"],
      ["assets", "checks"],
      ["publish", "assets"],
    ]);
    expect(before).toContain("uses: ./.github/workflows/ci.yml");
  });
  it("writes only in the last job, only for a tag, and runs no code of the repository there", () => {
    expect(before).not.toMatch(/: write\b/);
    expect(before).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(publish.match(/\w+: write\b/g)).toEqual(["contents: write"]);
    expect(publish).toMatch(/^ {4}if: github\.event_name == 'push'$/m);
    expect(publish).not.toMatch(/checkout|node |pnpm/);
  });
  it("compares the files with their hashes before it makes the release", () => {
    expect([...publish.matchAll(/- run: (\S+ \S+ \S+)/g)].map(([, command]) => command)).toEqual([
      "sha256sum --check --strict",
      "gh release create",
    ]);
  });
});

describe("a repository with releases", () => {
  let dir;
  let hub;
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false", ...args],
      {
        cwd: dir,
        stdio: "pipe",
      },
    );
  const commit = (message) => git("commit", "--allow-empty", "-m", message);
  const setVersion = (v) => writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: v }));

  beforeAll(() => {
    hub = mkdtempSync(path.join(tmpdir(), "hub-"));
    dir = mkdtempSync(path.join(tmpdir(), "release-"));
    execFileSync("git", ["init", "-q", "--bare", hub]);
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", hub);
    mkdirSync(path.join(dir, "templates/starter"), { recursive: true });
    writeFileSync(path.join(dir, "templates/starter/README.md"), "# My portal\n");
    git("add", "templates");
    commit("feat: first");
    for (const tag of ["v0.9.0", "v0.10.0"]) {
      commit(`feat: for ${tag}`);
      git("tag", tag);
    }
    git("checkout", "-q", "-b", "side");
    commit("fix: side");
    git("tag", "v0.10.1");
    git("checkout", "-q", "main");
    commit("fix: after");
    commit("feat(map)!: new\n\nBREAKING CHANGE: rename a\nto b.\n\nCo-Authored-By: x <x@example.org>");
    git("push", "-q", "origin", "main");
    git("fetch", "-q");
    setVersion("0.11.0");
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(hub, { recursive: true, force: true });
  });

  /** The script itself, with this repository as its own. `gh` is what GitHub's command says. */
  function run(step, ...args) {
    for (const file of ["release.mjs", "package/main.mjs"])
      cpSync(path.join("scripts", file), path.join(dir, "scripts", file));
    return spawnSync(process.execPath, ["scripts/release.mjs", step, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, PATH: `${path.join(dir, "bin")}:${process.env.PATH}` },
    });
  }
  function gh(script) {
    mkdirSync(path.join(dir, "bin"), { recursive: true });
    writeFileSync(path.join(dir, "bin/gh"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }

  it("can be released from main, under the tag of its version", () => {
    expect(problemsOf("v0.11.0", dir)).toEqual([]);
    expect(problemsOf("v0.12.0", dir)).toEqual(["the tag is v0.12.0, but package.json says 0.11.0"]);
    setVersion("0.11");
    expect(problemsOf("v0.11", dir)).toEqual(['the version in package.json is "0.11", not x.y.z']);
    setVersion("0.11.0");
  });
  it("cannot be released from a commit that is not on main", () => {
    git("checkout", "-q", "side");
    expect(problemsOf("v0.11.0", dir)).toEqual([expect.stringMatching(/^the commit \w+ is not on main$/)]);
    git("checkout", "-q", "main");
  });
  it("stops the workflow with an error, and a dry run without one", () => {
    const verify = (...args) => run("verify", ...args);
    expect(verify("--tag", "v0.11.0")).toMatchObject({ status: 0, stderr: "" });
    expect(verify("--tag", "v0.12.0")).toMatchObject({
      status: 1,
      stderr: "No release: the tag is v0.12.0, but package.json says 0.11.0\n",
    });
    expect(verify("--tag", "v0.12.0", "--dry-run")).toMatchObject({
      status: 0,
      stderr: expect.stringMatching(/^A real release would stop: the tag/),
    });
    git("checkout", "-q", "side");
    expect(verify("--tag", "v0.11.0").status).toBe(1);
    git("checkout", "-q", "main");
  });
  it("finds the release before it by number", () => {
    const releases = ["v0.10.0", "v0.9.0", "nightly"];
    expect(previousRelease("v0.11.0", releases, dir)).toBe("v0.10.0");
    expect(previousRelease("v0.11.0", [...releases, "v0.11.0"], dir)).toBe("v0.10.0");
    expect(previousRelease("v0.10.0", releases, dir)).toBe("v0.9.0");
    expect(previousRelease("v0.11.0", [], dir)).toBeUndefined();
  });
  it("takes no tag for a release: the notes after one that failed have its changes too", () => {
    const previous = previousRelease("v0.11.0", ["v0.9.0"], dir);
    expect(previous).toBe("v0.9.0");
    expect(commitsSince(previous, dir).map(({ subject }) => subject)).toContain("feat: for v0.10.0");
  });
  it("leaves out a release that this commit does not come after, and stops at one whose tag is not here", () => {
    expect(previousRelease("v0.11.0", ["v0.10.0", "v0.10.1"], dir)).toBe("v0.10.0"); // v0.10.1 is on side
    expect(() => previousRelease("v0.11.0", ["v0.10.0", "v0.10.9"], dir)).toThrow("v0.10.9");
  });
  it("makes the files of a release, with notes since the last one that GitHub has", () => {
    mkdirSync(path.join(dir, "release"), { recursive: true });
    writeFileSync(path.join(dir, "release/map-portal-base-0.11.0.tgz"), "packed");
    gh(`echo '[{"tagName":"v0.9.0"}]'`);
    expect(run("assets")).toMatchObject({ status: 0, stderr: "" });
    const made = (name) => readFileSync(path.join(dir, "release", name), "utf8");
    expect(made("notes.md")).toContain("- for v0.10.0\n");
    expect(made("notes.md")).toContain("/compare/v0.9.0...v0.11.0");
    expect(made("SHA256SUMS")).toMatch(
      /^[0-9a-f]{64} {2}map-portal-base-0\.11\.0\.tgz\n[0-9a-f]{64} {2}map-portal-starter\.tgz\n$/,
    );
    // No answer is not "there was no release".
    gh("echo 'HTTP 502' >&2; exit 1");
    expect(run("assets").status).toBe(1);
  });
  it("reads the commits since", () => {
    expect(commitsSince("v0.10.0", dir).map(readCommit)).toEqual([
      { type: "fix", text: "after", move: undefined },
      { type: "feat", text: "new", move: "rename a to b." },
    ]);
  });
});

describe("the notes", () => {
  const notes = (over) =>
    notesOf({ version: "0.4.0", sha256: "abc", previous: "v0.3.0", commits: [], ...over });
  it("say how to install it, what is new, and how to move", () => {
    const text = notes({
      commits: [
        { subject: "feat(api)!: tools take a scope", body: "" },
        { subject: "fix: thanks @someone", body: "" },
        { subject: "test: more", body: "" },
      ],
    });
    expect(text).toContain(`pnpm add ${addressOf("0.4.0")}`);
    expect(text).toContain("`abc`");
    expect(text).toContain("## How to move\n\n- tools take a scope\n");
    expect(text).toContain("## New\n\n- tools take a scope\n");
    expect(text).toContain("## Fixed\n\n- thanks &#64;someone\n");
    expect(text).not.toContain("more");
    expect(text).toContain("/compare/v0.3.0...v0.4.0");
  });
  it("of the first release list no commits", () => {
    const text = notes({ previous: undefined });
    expect(text).toContain("The first release");
    expect(text).not.toContain("##");
  });
});
