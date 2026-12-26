import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressOf, commitsSince, notesOf, previousTag, problemsOf, readCommit } from "./release.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

it("the starter installs the version that package.json names", () => {
  const starter = JSON.parse(readFileSync("templates/starter/package.json", "utf8"));
  expect(starter.dependencies["map-portal-base"]).toBe(addressOf(version));
});

it("only the last job of the workflow may write, only for a tag, and it runs no code of the repository", () => {
  const workflow = readFileSync(".github/workflows/release.yml", "utf8");
  const [before, publish] = workflow.split(/^ {2}publish:$/m);
  expect(before).not.toMatch(/: write\b/);
  expect(before).toMatch(/^permissions:\n {2}contents: read$/m);
  expect(publish.match(/\w+: write\b/g)).toEqual(["contents: write"]);
  expect(publish).toMatch(/^ {4}if: github\.event_name == 'push'$/m);
  expect(publish).not.toMatch(/checkout|node |pnpm/);
  // Nothing else starts it than a tag or a hand.
  expect(/^on:\n([\s\S]+?)\n\n/m.exec(workflow)?.[1]).toBe('  push:\n    tags: ["v*"]\n  workflow_dispatch:');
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
    commit("feat: first");
    for (const tag of ["v0.9.0", "v0.10.0"]) {
      commit(`feat: for ${tag}`);
      git("tag", tag);
    }
    git("push", "-q", "origin", "main", "--tags");
    git("tag", "v0.99.0"); // never pushed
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

  it("can be released from main, under the tag of its version", () => {
    expect(problemsOf("v0.11.0", dir)).toEqual([]);
    expect(problemsOf("v0.12.0", dir)).toEqual(["the tag is v0.12.0, but package.json says 0.11.0"]);
    setVersion("0.11");
    expect(problemsOf("v0.11", dir)).toEqual(['the version in package.json is "0.11", not x.y.z']);
    setVersion("0.11.0");
  });
  it("cannot be released from a commit that is not on main", () => {
    git("checkout", "-q", "-b", "side");
    commit("feat: side");
    expect(problemsOf("v0.11.0", dir)).toEqual([expect.stringMatching(/^the commit \w+ is not on main$/)]);
    git("checkout", "-q", "main");
  });
  it("finds the release before it: by number, and only what is on GitHub", () => {
    expect(previousTag("v0.11.0", dir)).toBe("v0.10.0");
    expect(previousTag("v0.10.0", dir)).toBe("v0.9.0");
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
