// For the tests of a portal, never for the portal itself. In a browser test (Playwright): `openPortal` with a mocked
// network. In a unit test: `clickAt`, and `createRegistry` to look at everything a feature brings.
export { clickAt } from "./click";
export { CORS, mockNetwork, type MockedNetwork, type NetworkAnswer } from "./network";
export { openPortal, portalState, waitForRender } from "./page";
export { makePng } from "./png";
export { createRegistry, type Registry } from "../src/ui/registry";
