// Regression guard for every sub-daily product in config: its step and the tile asked for at a given slot.
// Adding a sub-daily layer fails the inventory test until it is listed here.
import { describe, expect, it } from "vitest";
import gridded from "../../../public/config/layers/gridded.json";
import imagery from "../../../public/config/layers/imagery.json";
import { isSubDaily, parseStep } from "../../core/steps";
import type { AppState, LayerConfig, LayerInstance, TimeTemplate, XyzTimeSource } from "../../core/types";
import { slotFor, tileUrl } from "./xyzTimeParams";

const all = [...gridded.layers, ...imagery.layers] as unknown as LayerConfig[];
const timeOf = (l: LayerConfig) =>
  ("time" in l.source ? l.source.time : undefined) as TimeTemplate | undefined;
const subDaily = all.filter((l) => {
  const s = parseStep(timeOf(l)?.step ?? "");
  return s && isSubDaily(s);
});
const st = (date: string, time: string | null) => ({ date, time }) as unknown as AppState;
const inst = (id: string): LayerInstance => ({ uid: id, id, opacity: 1, visible: true });

/** id → step */
const INVENTORY: Record<string, string> = { "geocolor-east": "PT10M" };

describe("sub-daily inventory", () => {
  it("lists exactly the sub-daily layers in config", () => {
    expect(Object.fromEntries(subDaily.map((l) => [l.id, timeOf(l)!.step]))).toEqual(INVENTORY);
  });
  it("every sub-daily layer has a lag so a default slot can be computed", () => {
    for (const l of subDaily) expect(timeOf(l)!.lagMinutes, l.id).toBeGreaterThan(0);
  });
  it.each(Object.keys(INVENTORY))("%s asks for the tiles of the snapped slot", (id) => {
    const src = all.find((l) => l.id === id)!.source as XyzTimeSource;
    const slot = slotFor(src, inst(id), st("2026-12-14", "23:47"));
    expect(slot).toEqual({ date: "2026-12-14", time: "23:40" });
    expect(tileUrl(src, slot, [2, 1, 1])).toContain("/2026-12-14T23:40:00Z/");
    expect(tileUrl(src, slotFor(src, inst(id), st("2026-12-14", null)), [2, 1, 1])).toContain("T00:00:00Z/");
  });
});
