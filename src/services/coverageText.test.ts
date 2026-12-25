import { describe, expect, it } from "vitest";
import { layerCoverage as coverageAt, type CoverageFacts } from "../core/coverage";
import type { Config, LayerConfig, When } from "../core/types";
import { contactMail } from "./contactMail";
import { finding, serviceLines, tagText, whyNoData } from "./coverageText";
import { dayWindow } from "../time/window";

const config = {
  app: { hosts: { "own.example": { service: "own" } } },
  services: new Map([
    ["own", { id: "own", name: "Own data server", shortName: "Own Server", url: "https://own.example/" }],
    [
      "backup",
      { id: "backup", name: "Backup map service", shortName: "Backup Maps", url: "https://backup.example/" },
    ],
    ["gibs", { id: "gibs", name: "NASA GIBS", url: "https://gibs.example/" }],
  ]),
} as unknown as Pick<Config, "app" | "services">;
const backup = {
  service: "backup",
  product: "Weekly heat potential",
  source: { type: "arcgis-image", url: "https://backup.example/T/ImageServer/exportImage" },
  start: "1993-01-04",
  end: "2026-09-06",
};
const layer = (over: object = {}) =>
  ({
    id: "heat",
    title: "Heat content",
    status: "active",
    source: { type: "arcgis-image", url: "https://own.example/OHC/exportImage" },
    ...over,
  }) as unknown as LayerConfig;
const layerCoverage = (l: LayerConfig, facts: CoverageFacts, when: When) =>
  coverageAt(l, facts, when, new Date("2026-12-23T12:00:00Z"));
const own = { start: "2024-01-15", latest: "2026-12-13" };
const down = { state: "removed", detail: "HTTP 404", since: "2026-12-16" } as const;
const say = (l: LayerConfig, facts: CoverageFacts, date = "2026-12-22") =>
  finding(config, l, layerCoverage(l, facts, dayWindow(date)));

describe("finding", () => {
  it("names the service that is out and the backup that is left", () => {
    expect(say(layer({ fallbacks: [backup] }), { down })).toBe(
      "Own Server is unavailable for this layer at the moment. Only the backup Backup Maps has data. No data for 22 Dec 2026.",
    );
    const two = layer({ fallbacks: [backup, { ...backup, service: "gibs" }] });
    expect(say(two, { down }, "2020-01-01")).toBe(
      "Own Server is unavailable for this layer at the moment. Only the backups Backup Maps and NASA GIBS have data.",
    );
  });
  it("only mentions the day when every service works", () => {
    expect(say(layer(), { own })).toBe("No data for 22 Dec 2026.");
    expect(say(layer({ status: "ended" }), { own }, "2026-12-01")).toBe("This product has ended.");
  });
  it("says when nothing is left", () => {
    expect(say(layer(), { down })).toBe(
      "Own Server is unavailable for this layer at the moment, and no other service has its data.",
    );
  });
});

describe("tagText", () => {
  const tag = (l: LayerConfig, facts: CoverageFacts) =>
    tagText(l, layerCoverage(l, facts, dayWindow("2026-12-22")));
  it("writes the range with 'to'", () => {
    expect(tag(layer(), { own })).toEqual({
      text: "2024-01-15 to 2026-12-13",
      label: "Dates with data: 2024-01-15 to 2026-12-13",
    });
  });
  it("tells a screen reader that the product ended, and names a layer without data", () => {
    expect(tag(layer({ status: "ended" }), { own }).label).toBe(
      "Product ended. Dates with data: 2024-01-15 to 2026-12-13",
    );
    expect(tag(layer({ status: "ended" }), {})).toEqual({ text: "Ended", label: "Product ended" });
    expect(tag(layer(), { down }).text).toBe("No data available");
  });
});

describe("serviceLines", () => {
  it("lists every service with its dates and whether it has the day", () => {
    const l = layer({ fallbacks: [backup] });
    expect(serviceLines(config, l, layerCoverage(l, { down }, dayWindow("2026-09-01")))).toEqual([
      { index: 0, name: "Own Server", dates: "Unavailable at the last check", down: true, covers: false },
      {
        index: 1,
        name: "Backup Maps",
        product: "Weekly heat potential",
        dates: "1993-01-04 to 2026-09-06",
        down: false,
        covers: true,
      },
    ]);
  });
});

describe("whyNoData", () => {
  const why = (state: "removed" | "empty" | "error", detail?: string) => {
    const l = layer();
    const d = { state, since: "2026-12-16", ...(detail ? { detail } : {}) };
    return whyNoData(config, l, layerCoverage(l, { down: d }, dayWindow("2026-12-22")));
  };
  it("says what the server answered and since when", () => {
    expect(why("removed", "HTTP 404")[0]).toBe(
      'Own Server no longer has this layer\'s folder: it answers "not found" (HTTP 404). The site first saw this on 16 Dec 2026.',
    );
    expect(why("error", "HTTP 500")[0]).toContain("answers every request for a map with an error (HTTP 500)");
    expect(why("empty")[0]).toContain("no data files in it");
  });
  it("explains the red icon and that it can recover", () => {
    const text = why("removed").join(" ");
    expect(text).toContain("icon is red");
    expect(text).toContain("returns to normal");
  });
});

describe("contactMail", () => {
  const contact = {
    name: "the data desk",
    email: "help@own.example",
    url: "https://own.example/contact",
  };
  it("fills in what the help desk asks for, safely encoded", () => {
    const href = contactMail(contact, {
      title: "Heat & salt? (Atlantic)",
      layerId: "heat",
      date: "22 Dec 2026",
      finding: "No data for 22 Dec 2026.",
      dates: ["Backup Maps: 1993-01-04 to 2026-09-06"],
      pageUrl: "https://site.example/?layers=heat&date=2026-12-22",
    });
    expect(
      href.startsWith("mailto:help@own.example?subject=Data%20availability%3A%20Heat%20%26%20salt"),
    ).toBe(true);
    const q = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    const body = q.get("body")!;
    expect(body).toContain("Layer: Heat & salt? (Atlantic) (heat)\r\n");
    expect(body).toContain("Data found elsewhere: Backup Maps: 1993-01-04 to 2026-09-06\r\n");
    expect(body).toContain("Page: https://site.example/?layers=heat&date=2026-12-22\r\n");
  });
  it("leaves out the file lines when the layer has no file for the day", () => {
    const href = contactMail(contact, { title: "A", layerId: "a", date: "d", finding: "f", pageUrl: "p" });
    expect(decodeURIComponent(href)).not.toContain("File");
  });
});
