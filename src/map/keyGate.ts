// Puts the user's key on layer requests for services that need one, and keeps the map in step when a key
// changes. No layer or service names here: config/services.json says which services need a key.
import { newUid } from "../core/actions";
import { chainLength, layerVia, serviceOf } from "../core/sourceChain";
import type { Store } from "../core/store";
import type { AppState, Config, LayerInstance, ServiceConfig } from "../core/types";
import { applyKey, type ServiceKeys } from "../services/serviceKeys";
import type { StatusBus } from "../services/status";
import type { LayerContext } from "./registry";

export interface KeyGateOptions {
  config: Config;
  store: Store<AppState>;
  keys: ServiceKeys;
  status: StatusBus;
  /** Open the form that asks for this service's key. */
  askForKey: (service: ServiceConfig) => void;
}

/** One "needs your own key" message per service, apart from the layers' loading messages. */
export const keyStatusUid = (serviceId: string) => `key:${serviceId}`;

export function createKeyGate({ config, store, keys, status, askForKey }: KeyGateOptions) {
  /** Layer uid -> service id, for the layers told that a key is missing. */
  const told = new Map<string, string>();

  const forget = (uid: string) => {
    const serviceId = told.get(uid);
    told.delete(uid);
    if (serviceId && ![...told.values()].includes(serviceId)) status.clearFor(keyStatusUid(serviceId));
  };

  /** True when any service that can draw the layer is `serviceId`. */
  const uses = (inst: LayerInstance, serviceId: string) => {
    const cfg = config.layers.get(inst.id);
    if (!cfg) return false;
    for (let i = 0; i < chainLength(cfg); i++)
      if (serviceOf(config, layerVia(cfg, i))?.id === serviceId) return true;
    return false;
  };

  const offKeys = keys.subscribe((serviceId) => {
    for (const [uid, id] of told) if (id === serviceId) forget(uid);
    // A new uid makes layerSync build the layer again, whatever its source type: nothing cached from the
    // old key survives, and a layer that had moved to a fallback starts from its own source again.
    store.update((s) => {
      if (!s.layers.some((l) => uses(l, serviceId))) return s;
      let selected = s.selected;
      const layers = s.layers.map((l) => {
        if (!uses(l, serviceId)) return l;
        const next = { ...l, uid: newUid() };
        if (s.selected === l.uid) selected = next.uid;
        return next;
      });
      return { ...s, layers, selected };
    });
  });

  const offStore = store.subscribe((next, prev) => {
    if (next.layers === prev.layers) return;
    for (const uid of told.keys()) if (!next.layers.some((l) => l.uid === uid)) forget(uid);
  });

  const withKey: NonNullable<LayerContext["withKey"]> = function (this: LayerContext, cfg, url, uid) {
    const service = serviceOf(config, cfg);
    if (!service?.key) return url;
    const key = keys.get(service.id);
    if (key) return applyKey(url, service, key);
    if (told.get(uid) !== service.id) {
      told.set(uid, service.id);
      status.push({
        level: "info",
        text: `${service.shortName ?? service.name} needs your own key`,
        uid: keyStatusUid(service.id),
        action: { label: "Add key", run: () => askForKey(service) },
      });
    }
    // Counted like a failed tile so another service can take over. Deferred: this runs mid-render.
    queueMicrotask(() => this.health?.(uid, "fail"));
    return undefined;
  };

  return {
    withKey,
    dispose() {
      offKeys();
      offStore();
    },
  };
}
