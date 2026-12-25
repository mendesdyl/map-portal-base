// Two portals side by side: the demo's own, on the address, and one with another config and other features.
import { pinsFeature } from "../../src/fixtures/pinsFeature";
import { layerTools, standardPanels, standardSources, startPortal, type Portal } from "../../src/index";

const mount = (id: string) => document.getElementById(id) as HTMLElement;

async function start(): Promise<void> {
  const one = await startPortal({
    mount: mount("one"),
    configUrl: "/config/",
    features: [standardSources(), standardPanels(), layerTools()],
  });
  const two = await startPortal({
    mount: mount("two"),
    configUrl: "/second/config/",
    id: "second",
    urlSync: false,
    features: [
      standardSources(),
      standardPanels({ omit: ["toolkit", "cart", "userdata"] }),
      layerTools({ omit: ["cart", "download"] }),
      pinsFeature(),
    ],
  });
  (window as unknown as { __portals: Portal[] }).__portals = [one, two];
}

void start();
