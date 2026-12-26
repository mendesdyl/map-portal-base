import { describe, expect, it, vi } from "vitest";
import { createStatusBus, isBrief } from "./status";

describe("status bus", () => {
  it("replaces a layer's previous message", () => {
    const b = createStatusBus();
    b.push({ level: "busy", text: "Loading", uid: "a" });
    b.push({ level: "info", text: "Displayed", uid: "a" });
    expect(b.list().map((e) => e.text)).toEqual(["Displayed"]);
  });
  it("caps entries and notifies", () => {
    const b = createStatusBus(2);
    const fn = vi.fn();
    b.subscribe(fn);
    b.push({ level: "info", text: "1" });
    b.push({ level: "info", text: "2" });
    const id = b.push({ level: "info", text: "3" });
    expect(b.list().map((e) => e.text)).toEqual(["2", "3"]);
    b.clear(id);
    expect(fn).toHaveBeenCalledTimes(4);
  });
  it("keeps a standing message apart: it takes nobody's place, and nobody takes its own", () => {
    const b = createStatusBus(2);
    const texts = () => b.list().map((e) => e.text);
    b.push({ level: "error", text: "1" });
    b.push({ level: "error", text: "2" });
    b.push({ level: "info", text: "standing", uid: "s", standing: true });
    expect(texts()).toEqual(["1", "2", "standing"]);
    for (const text of ["3", "4", "5"]) b.push({ level: "error", text });
    expect(texts()).toEqual(["standing", "4", "5"]);
    b.push({ level: "info", text: "standing still", uid: "s", standing: true });
    expect(texts()).toEqual(["4", "5", "standing still"]);
    b.clearFor("s");
    expect(texts()).toEqual(["4", "5"]);
  });
  it("never drops what a layer still says for the news of others: what goes away by itself goes first", () => {
    const b = createStatusBus(3);
    const texts = () => b.list().map((e) => e.text);
    b.push({ level: "error", text: "A failed", uid: "a" });
    b.push({ level: "busy", text: "Loading B", uid: "b" });
    b.push({ level: "info", text: "Key needed", uid: "k", action: { label: "Add key", run() {} } });
    b.push({ level: "error", text: "A button failed" });
    expect(texts(), "loading goes first").toEqual(["A failed", "Key needed", "A button failed"]);
    b.push({ level: "error", text: "Another button failed" });
    expect(texts(), "then what belongs to no layer").toEqual([
      "A failed",
      "Key needed",
      "Another button failed",
    ]);
    for (const uid of ["c", "d", "e", "f"]) b.push({ level: "error", text: `${uid} failed`, uid });
    expect(texts(), "every failure is there, also when there are more than the limit").toEqual([
      "A failed",
      "Key needed",
      ...["c", "d", "e", "f"].map((uid) => `${uid} failed`),
    ]);
    b.push({ level: "busy", text: "Loading B", uid: "b" });
    b.push({ level: "error", text: "A button failed" });
    expect(texts().at(-1), "the newest is shown, however many failures there are").toBe("A button failed");
    expect(texts()).not.toContain("Loading B");
  });
  it("a layer that fails in the same way again keeps its one message, where it is", () => {
    const b = createStatusBus();
    const id = b.push({ level: "error", text: "A failed", uid: "a" });
    b.push({ level: "error", text: "B failed", uid: "b" });
    const run = vi.fn();
    expect(b.push({ level: "error", text: "A failed", uid: "a", action: { label: "Try again", run } })).toBe(
      id,
    );
    expect(b.list().map((e) => e.text)).toEqual(["A failed", "B failed"]);
    b.list()[0]?.action?.run();
    expect(run, "with what the new one offers").toHaveBeenCalled();
    b.push({ level: "error", text: "A failed in another way", uid: "a" });
    expect(b.list().map((e) => e.text)).toEqual(["B failed", "A failed in another way"]);
  });
  it("clears by layer", () => {
    const b = createStatusBus();
    b.push({ level: "error", text: "x", uid: "a" });
    b.clearFor("a");
    expect(b.list()).toEqual([]);
  });

  it("what stays true does not pass by itself", () => {
    expect(isBrief({ level: "info", text: "done" })).toBe(true);
    expect(isBrief({ level: "info", text: "not all of it is shown", standing: true })).toBe(false);
  });
});
