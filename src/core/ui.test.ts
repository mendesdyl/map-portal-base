import { describe, expect, it } from "vitest";
import {
  DEFAULT_WINDOW,
  normaliseActiveHeightFraction,
  normaliseCollapseHeight,
  normalisePanelFraction,
  normalisePanelHeightFraction,
  panelMaxCss,
  panelMaxHeightCss,
  resolveFeaturePopup,
  resolvePointFrame,
  resolveUi,
  resolveWindow,
  themeAttribute,
} from "./ui";

describe("resolveUi", () => {
  it("defaults to no panel and the system theme", () => {
    expect(resolveUi({})).toEqual({
      defaultPanel: null,
      theme: "system",
      dateStripDays: 5,
      maxPanelFraction: 2 / 3,
      maxPanelHeightFraction: 0.6,
      legendStartCollapsed: true,
      activeLayersStartExpanded: false,
      activeLayersMaxHeightFraction: 0.5,
      dateBarCollapseHeight: 420,
      windows: {},
    });
  });
  it("reads the configured panel and theme", () => {
    expect(resolveUi({ ui: { defaultPanel: "layers", theme: "light" } })).toEqual({
      defaultPanel: "layers",
      theme: "light",
      dateStripDays: 5,
      maxPanelFraction: 2 / 3,
      maxPanelHeightFraction: 0.6,
      legendStartCollapsed: true,
      activeLayersStartExpanded: false,
      activeLayersMaxHeightFraction: 0.5,
      dateBarCollapseHeight: 420,
      windows: {},
    });
  });
  it("reads ui.dateStrip.days: odd, 3 to 15, default 5", () => {
    const days = (n: unknown) => resolveUi({ ui: { dateStrip: { days: n as number } } }).dateStripDays;
    expect(resolveUi({ ui: { dateStrip: {} } }).dateStripDays).toBe(5);
    expect(days(7)).toBe(7);
    expect(days(3)).toBe(3);
    expect(days(1)).toBe(3);
    expect(days(6)).toBe(5);
    expect(days(99)).toBe(15);
    expect(days("x")).toBe(5);
    expect(days(Number.NaN)).toBe(5);
  });
  it("reads ui.maxPanelWidth as a fraction, 0.3 to 1, default 2/3", () => {
    expect(resolveUi({ ui: { maxPanelWidth: 0.5 } }).maxPanelFraction).toBe(0.5);
    expect(normalisePanelFraction(5)).toBe(1);
    expect(normalisePanelFraction(0.01)).toBe(0.3);
    expect(normalisePanelFraction("x")).toBe(2 / 3);
    expect(panelMaxCss(2 / 3)).toBe("66.667vw");
    expect(panelMaxCss(0.5)).toBe("50vw");
  });
  it("reads ui.maxPanelHeight as a fraction, 0.3 to 1, default 0.6", () => {
    expect(resolveUi({ ui: { maxPanelHeight: 0.5 } }).maxPanelHeightFraction).toBe(0.5);
    expect(normalisePanelHeightFraction(5)).toBe(1);
    expect(normalisePanelHeightFraction(0.01)).toBe(0.3);
    expect(normalisePanelHeightFraction("x")).toBe(0.6);
    expect(panelMaxHeightCss(0.6)).toBe("60vh");
    expect(panelMaxHeightCss(0.5)).toBe("50vh");
  });
  it("reads ui.legend.startCollapsed, default true", () => {
    expect(resolveUi({ ui: { legend: { startCollapsed: false } } }).legendStartCollapsed).toBe(false);
    expect(resolveUi({ ui: { legend: {} } }).legendStartCollapsed).toBe(true);
    expect(resolveUi({}).legendStartCollapsed).toBe(true);
  });
  it("ignores an unknown theme", () => {
    expect(resolveUi({ ui: { theme: "sepia" as never } }).theme).toBe("system");
  });
});

describe("themeAttribute", () => {
  it("leaves the attribute off for system and forces dark or light", () => {
    expect(themeAttribute("system")).toBeNull();
    expect(themeAttribute("dark")).toBe("dark");
    expect(themeAttribute("light")).toBe("light");
  });
});

describe("resolveWindow", () => {
  it("falls back to the defaults for an unknown id or no ui block", () => {
    expect(resolveWindow({}, "x")).toEqual(DEFAULT_WINDOW);
    expect(resolveWindow({ ui: { windows: {} } }, "x")).toEqual(DEFAULT_WINDOW);
  });
  it("reads a configured window and fills the rest from the defaults", () => {
    const app = {
      ui: {
        windows: {
          timeseries: {
            width: 600,
            height: 500,
            minWidth: 300,
            phoneHeight: "70vh",
            anchor: "center" as const,
          },
        },
      },
    };
    expect(resolveWindow(app, "timeseries")).toEqual({
      ...DEFAULT_WINDOW,
      width: 600,
      height: 500,
      minWidth: 300,
      phoneHeight: "70vh",
      anchor: "center",
    });
    expect(resolveWindow(app, "other")).toEqual(DEFAULT_WINDOW);
  });
  it("rejects bad values and keeps min sizes within the size", () => {
    const w = resolveWindow(
      {
        ui: {
          windows: {
            a: {
              width: -4,
              height: "x" as never,
              minWidth: 900,
              phoneHeight: "tall",
              anchor: "up" as never,
              x: 12.4,
            },
          },
        },
      },
      "a",
    );
    expect(w.height).toBe(DEFAULT_WINDOW.height);
    expect(w.minWidth).toBe(900);
    expect(w.width).toBe(900);
    expect(w.phoneHeight).toBe("60vh");
    expect(w.anchor).toBe("right");
    expect(w.x).toBe(12);
    expect(w.y).toBeNull();
  });
  it("reads the drawer anchor and its gap", () => {
    const w = resolveWindow({ ui: { windows: { p: { anchor: "drawer", gap: 12.4 } } } }, "p");
    expect(w.anchor).toBe("drawer");
    expect(w.gap).toBe(12);
    expect(resolveWindow({ ui: { windows: { p: { anchor: "drawer", gap: -3 } } } }, "p").gap).toBe(
      DEFAULT_WINDOW.gap,
    );
  });
  it("resolveUi lists every configured window", () => {
    const ui = resolveUi({ ui: { windows: { palette: { width: 700 } } } });
    expect(ui.windows.palette?.width).toBe(700);
  });
});

describe("date bar collapse height", () => {
  it("defaults to 420, accepts 0 to turn it off, and clamps junk", () => {
    expect(normaliseCollapseHeight(undefined)).toBe(420);
    expect(normaliseCollapseHeight(0)).toBe(0);
    expect(normaliseCollapseHeight(500.4)).toBe(500);
    expect(normaliseCollapseHeight(-5)).toBe(0);
    expect(normaliseCollapseHeight("x")).toBe(420);
  });
  it("is read from app.json ui.dateBar", () => {
    expect(resolveUi({ ui: { dateBar: { collapseBelowHeight: 300 } } }).dateBarCollapseHeight).toBe(300);
    expect(resolveUi({}).dateBarCollapseHeight).toBe(420);
  });
});

describe("ui.activeLayers", () => {
  it("defaults to collapsed with half the drawer height", () => {
    const u = resolveUi({});
    expect(u.activeLayersStartExpanded).toBe(false);
    expect(u.activeLayersMaxHeightFraction).toBe(0.5);
  });
  it("reads startExpanded and maxHeight", () => {
    const u = resolveUi({ ui: { activeLayers: { startExpanded: true, maxHeight: 0.35 } } } as never);
    expect(u.activeLayersStartExpanded).toBe(true);
    expect(u.activeLayersMaxHeightFraction).toBe(0.35);
  });
  it("clamps the height fraction to 0.2..1 and ignores junk", () => {
    expect(normaliseActiveHeightFraction(0.05)).toBe(0.2);
    expect(normaliseActiveHeightFraction(3)).toBe(1);
    expect(normaliseActiveHeightFraction("x")).toBe(0.5);
    expect(normaliseActiveHeightFraction(Number.NaN)).toBe(0.5);
  });
});

describe("resolvePointFrame", () => {
  it("defaults when ui.pointFrame is missing or invalid", () => {
    const d = {
      maxFrames: 3,
      height: 86,
      cropTop: 121,
      cropLeft: 8,
      popupWidth: 480,
      slowAfterMs: 8000,
    };
    expect(resolvePointFrame({})).toEqual(d);
    expect(
      resolvePointFrame({
        ui: { pointFrame: { maxFrames: -1, height: 0, popupWidth: NaN, cropTop: -5, cropLeft: NaN } },
      }),
    ).toEqual(d);
  });
  it("takes valid values, and 0 frames turns them off", () => {
    expect(
      resolvePointFrame({
        ui: {
          pointFrame: {
            maxFrames: 0,
            height: 120,
            popupWidth: 500,
            slowAfterMs: 3000,
            cropTop: 0,
            cropLeft: 12,
          },
        },
      }),
    ).toEqual({
      maxFrames: 0,
      height: 120,
      cropTop: 0,
      cropLeft: 12,
      popupWidth: 500,
      slowAfterMs: 3000,
    });
  });
});

describe("resolveFeaturePopup", () => {
  it("defaults, and takes the frame width when the popup width is missing", () => {
    expect(resolveFeaturePopup({})).toEqual({ width: 480, queryWaitMs: 3000 });
    expect(resolveFeaturePopup({ ui: { featurePopup: { width: NaN } } })).toEqual({
      width: 480,
      queryWaitMs: 3000,
    });
  });
  it("takes valid values", () => {
    expect(resolveFeaturePopup({ ui: { featurePopup: { width: 400, queryWaitMs: 1000 } } })).toEqual({
      width: 400,
      queryWaitMs: 1000,
    });
  });
});
