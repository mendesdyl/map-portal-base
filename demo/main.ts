// The demo: the base's own features and one of its own, on the page's address.
import { liveReaders } from "../demo/liveReaders";
import { layerTools, standardPanels, standardSources, startPortal } from "./index";

async function start(): Promise<void> {
  const mount = document.getElementById("portal");
  if (!mount) throw new Error("#portal element missing");
  const portal = await startPortal({
    mount,
    configUrl: `${import.meta.env.BASE_URL}config/`,
    features: [standardSources(), standardPanels(), layerTools(), liveReaders()],
  });
  // Test and debugging hook (read-only use, see e2e/).
  (window as unknown as { __mp: typeof portal.ctx }).__mp = portal.ctx;
}

start().catch((e: unknown) => {
  console.error(e);
  const p = document.createElement("p");
  p.setAttribute("role", "alert");
  p.style.cssText = "position:fixed;inset:40% 0 auto;text-align:center";
  p.textContent = `The portal failed to start: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(p);
});
