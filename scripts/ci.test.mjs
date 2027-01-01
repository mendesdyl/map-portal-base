// The job `check` decides whether a pull request may be merged. Nothing may slip past it.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import playwright from "../playwright.config";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
/** The text of each job, by its key. */
const jobs = new Map(
  ci
    .slice(ci.indexOf("\njobs:\n") + "\njobs:\n".length)
    .split(/^(?= {2}\w[\w-]*:\n)/m)
    .flatMap((text) => {
      const name = /^ {2}([\w-]+):\n/.exec(text)?.[1];
      return name ? [[name, text]] : [];
    }),
);
const check = jobs.get("check") ?? "";

describe("the job check", () => {
  it("has that name, and waits for every other job", () => {
    expect(check).toMatch(/^ {4}name: check$/m);
    const needs = /^ {4}needs: \[(.+)\]$/m.exec(check)?.[1].split(", ");
    expect(needs?.sort()).toEqual([...jobs.keys()].filter((name) => name !== "check").sort());
    expect(needs?.length).toBeGreaterThan(2);
  });
  it("runs whatever became of them", () => {
    expect(check).toMatch(/^ {4}if: always\(\)$/m);
    expect(ci).not.toContain("continue-on-error");
  });

  /** Runs the step of the job, as GitHub does, for jobs that ended like this. */
  function decide(...results) {
    const script = /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(check)?.[1].replace(/^ {10}/gm, "");
    const needs = Object.fromEntries(results.map((result, i) => [`job${i}`, { result, outputs: {} }]));
    return spawnSync("bash", ["-e", "-c", script], {
      env: { ...process.env, NEEDS: JSON.stringify(needs) },
      encoding: "utf8",
    }).status;
  }
  it("is green only when all of them succeeded", () => {
    expect(decide("success", "success")).toBe(0);
    for (const bad of ["failure", "cancelled", "skipped", ""]) {
      expect(decide("success", bad, "success"), bad).not.toBe(0);
      expect(decide(bad), bad).not.toBe(0);
    }
    expect(decide()).not.toBe(0);
  });
});

it("a command that fails, or that did not run, turns its job red", () => {
  const release = readFileSync(".github/workflows/release.yml", "utf8");
  const others = ci.replace(check, "");
  const commands = [...(others + release).matchAll(/- run: (.*)$/gm)].map(([, command]) => command);
  expect(commands.length).toBeGreaterThan(20);
  // "pnpm test || true" is green, and so is "pnpm test; echo done". Of a pipe only the last part counts.
  for (const command of commands) expect(command).not.toMatch(/[|;&]/);
  // A step that is left out is green too. Only what comes after a failure may have a condition.
  const conditions = [...others.matchAll(/^ +if: (.+)$/gm)].map(([, condition]) => condition);
  for (const condition of conditions) expect(condition).toMatch(/^failure\(\)/);
});

it("every browser test runs in one of the jobs", () => {
  const commands = [...ci.matchAll(/((?:--project \w+ ?)+)(?:--shard (\d+)\/(\d+))?$/gm)];
  const parts = Map.groupBy(commands, ([, projects]) => projects);
  const projects = [...parts.keys()].flatMap((key) => key.match(/(?<=--project )\w+/g));
  expect(projects.sort()).toEqual((playwright.projects ?? []).map((p) => p.name).sort());
  for (const [key, group] of parts) {
    const count = Number(group[0]?.[3] ?? 1);
    const all = Array.from({ length: count }, (_, i) => i + 1);
    expect(
      group.map(([, , part, of]) => [Number(part ?? 1), Number(of ?? 1)]),
      key,
    ).toEqual(all.map((part) => [part, count]));
  }
});
