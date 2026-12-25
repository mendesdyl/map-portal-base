// Runtime availability of a layer, beyond the static `status` in config: a provider answers for one source
// type (e.g. "is the snapshot file there?"), and the layer list disables layers it gives a reason for.
// A provider that fails says nothing about the layer, so the layer stays on offer: when it cannot be shown after
// all, it says so itself once it is on the map.
import type { AppConfig, LayerConfig, When } from "../core/types";
import { createReporter } from "./report";
import type { SnapshotClient } from "./snapshots";

export interface AvailabilityEnv {
  app: AppConfig;
  snapshots: SnapshotClient;
  /** The portal's window. The layer list asks again when it changes. */
  when: When;
}

export interface AvailabilityProvider {
  /** Config `source.type` it answers for. */
  type: string;
  /** Returns a human-readable reason when the layer cannot be shown, else null. */
  check(cfg: LayerConfig, env: AvailabilityEnv): string | null | Promise<string | null>;
}

export async function checkAvailability(
  provider: AvailabilityProvider | undefined,
  cfg: LayerConfig,
  env: AvailabilityEnv,
  report = createReporter(),
): Promise<string | null> {
  if (!provider) return null;
  try {
    return await provider.check(cfg, env);
  } catch (e) {
    report(`The availability check for "${provider.type}"`, e);
    return null;
  }
}
