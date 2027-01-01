import { layerTools, standardPanels, standardSources, startPortal } from "map-portal-base";
import "map-portal-base/theme.css";
import { stations } from "./stations";

const mount = document.getElementById("portal") as HTMLElement;

startPortal({
  mount,
  configUrl: `${import.meta.env.BASE_URL}config/`,
  // What the portal is made of: the parts of the base, and its own.
  features: [standardSources(), standardPanels(), layerTools(), stations()],
}).catch((e: unknown) => {
  console.error(e);
  mount.setAttribute("role", "alert");
  mount.textContent = e instanceof Error ? e.message : String(e);
});
