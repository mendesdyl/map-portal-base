// The demo with a timeline in the place of the date bar. "#at once" and the like let it fail, see timelineFeature.ts.
import { timelineFeature, type Fault } from "../../src/fixtures/timelineFeature";
import { layerTools, standardPanels, standardSources, startPortal } from "../../src/index";

await startPortal({
  mount: document.getElementById("portal") as HTMLElement,
  configUrl: "/config/",
  features: [
    standardSources(),
    standardPanels(),
    layerTools(),
    timelineFeature((decodeURIComponent(location.hash.slice(1)) || undefined) as Fault | undefined),
  ],
});
