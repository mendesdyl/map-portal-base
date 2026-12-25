// Regression guard for every sub-daily product in config: its step and the tile asked for at a given slot.
// Adding a sub-daily layer fails the inventory test until it is listed here.
import { describe, expect, it } from "vitest";
import gridded from "../../../public/config/layers/gridded.json";
import imagery from "../../../public/config/layers/imagery.json";
import { isSubDaily, parseStep } from "../../core/steps";
import type { LayerConfig, TimeTemplate, XyzTimeSource } from "../../core/types";
import { layerWindow } from "../../time/layerWindow";
import { dayWindow, minuteWindow } from "../../time/window";
import { tileUrl } from "./xyzTimeParams";

const all = [...gridded.layers, ...imagery.layers] as unknown as LayerConfig[];
const timeOf = (l: LayerConfig) =>
  ("time" in l.source ? l.source.time : undefined) as TimeTemplate | undefined;
const subDaily = all.filter((l) => {
  const s = parseStep(timeOf(l)?.step ?? "");
  return s && isSubDaily(s);
});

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
    const at = new Date("2026-12-14T23:47:00Z");
    const shown = layerWindow(src.time, minuteWindow("2026-12-14T23:47Z", 1440), at);
    expect(shown).toEqual(minuteWindow("2026-12-14T23:40Z"));
    expect(tileUrl(src, shown, [2, 1, 1])).toContain("/2026-12-14T23:40:00Z/");
    const day = layerWindow(src.time, dayWindow("2026-12-14"), at);
    expect(tileUrl(src, day, [2, 1, 1])).toContain("T00:00:00Z/");
  });
});
