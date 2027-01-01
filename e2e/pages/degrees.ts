// A portal whose map is drawn in EPSG:4326. Its config comes from the test (e2e/fixtures/degrees.ts).
import { pinsFeature } from "../../src/fixtures/pinsFeature";
import { layerTools, standardPanels, standardSources, startPortal } from "../../src/index";

await startPortal({
  mount: document.getElementById("portal") as HTMLElement,
  configUrl: "/degrees/config/",
  features: [standardSources(), standardPanels(), layerTools(), pinsFeature()],
});
