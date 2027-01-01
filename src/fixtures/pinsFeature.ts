// A feature for tests only, with a source type of its own, written as a portal would: it imports the public
// entry and OpenLayers. Its layers hold their points in the config, so nothing is fetched.
import OlFeature from "ol/Feature";
import { Point } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import { fromLonLat } from "ol/proj";
import VectorSource from "ol/source/Vector";
import {
  answerOf,
  viewProjection,
  type Feature,
  type LayerConfig,
  type LayerInstance,
  type LayerSource,
  type LonLat,
  type PanelElement,
  type PointValue,
} from "../index";

/** Matches pins.source.schema.json. */
interface PinsSource {
  type: "pins";
  pins: { at: LonLat; value: number }[];
  color?: string;
  /** Pretend the service is down when it is asked for a value. */
  broken?: boolean;
}

const pinsOf = (source: LayerSource) => source as unknown as PinsSource;
/** Pins below this value are left out: `l=<id>:min=5` in the address. */
const minimum = (inst: LayerInstance) => Number(inst.extra?.["min"] ?? Number.NEGATIVE_INFINITY);
const shown = (cfg: LayerConfig, inst: LayerInstance) =>
  pinsOf(cfg.source).pins.filter((p) => p.value >= minimum(inst));

class PinsPanel extends HTMLElement implements PanelElement {
  connectedCallback(): void {
    this.textContent = "About the pins";
  }
}

export function pinsFeature(): Feature {
  return {
    id: "pins",
    setup(api) {
      api.source("pins", (cfg, inst, _when, { app }) => {
        const source = new VectorSource();
        const place = (at: LonLat) => new Point(fromLonLat(at, viewProjection(app)));
        const draw = (i: LayerInstance) => {
          source.clear();
          source.addFeatures(shown(cfg, i).map((p) => new OlFeature(place(p.at))));
        };
        draw(inst);
        return {
          layer: new VectorLayer({
            source,
            style: { "circle-radius": 6, "circle-fill-color": pinsOf(cfg.source).color ?? "#ff0000" },
          }),
          update: draw,
          // The pins are in the config, so they are always there.
          dataAt: () => undefined,
        };
      });
      api.legend("pins", ({ cfg, inst }) => ({ caption: `${shown(cfg, inst).length} pins` }));
      api.identify({
        id: "pins",
        gives: "value",
        applies: (cfg) => cfg.source.type === "pins",
        identify({ cfg, inst, lonLat: [lon, lat] }) {
          if (pinsOf(cfg.source).broken) throw new Error("HTTP 503");
          const near = shown(cfg, inst).filter(({ at }) => Math.hypot(at[0] - lon, at[1] - lat) < 1);
          return answerOf<PointValue>(near.map(({ value }) => ({ value })));
        },
      });
      api.urlField({
        key: "min",
        encode: (inst) => inst.extra?.["min"],
        decode: (v) => (Number.isFinite(Number(v)) ? { extra: { min: v } } : null),
      });
      api.tool({
        id: "pins-hide",
        label: "Hide every pin",
        icon: "place",
        key: "h",
        run: ({ store, config }) =>
          store.update((s) => ({
            ...s,
            layers: s.layers.filter((l) => config.layers.get(l.id)?.source.type !== "pins"),
          })),
      });
      api.panel({
        id: "pins",
        label: "Pins",
        icon: "place",
        tag: "test-pins-panel",
        order: 50,
        load: async () => {
          if (!customElements.get("test-pins-panel")) customElements.define("test-pins-panel", PinsPanel);
        },
      });
    },
  };
}
