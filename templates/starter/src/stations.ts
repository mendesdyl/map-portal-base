// A feature of this portal's own: the source type "stations", a file with places and what was measured there. The map
// draws them, and a click near one shows its value. Its config is described in schemas/stations.source.schema.json.
import {
  answerOf,
  whyNoAnswer,
  type Feature,
  type LayerConfig,
  type LonLat,
  type PointValue,
} from "map-portal-base";
import OlFeature from "ol/Feature";
import { Point } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import { fromLonLat } from "ol/proj";
import VectorSource from "ol/source/Vector";

interface StationsSource {
  type: "stations";
  url: string;
  color: string;
}
interface Station {
  at: LonLat;
  value: number;
}

/** How near a click must be, in pixels. */
const NEAR = 14;

const sourceOf = (cfg: LayerConfig) => cfg.source as unknown as StationsSource;

async function readStations(url: string): Promise<Station[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { stations: Station[] }).stations;
}

export function stations(): Feature {
  return {
    id: "stations",
    setup(api) {
      // The map and a click need the same file, so it is asked for once. One that failed is asked for again.
      const files = new Map<string, Promise<Station[]>>();
      const read = (url: string) => {
        const file = files.get(url) ?? readStations(url);
        files.set(url, file);
        file.catch(() => files.delete(url));
        return file;
      };

      api.source("stations", (cfg, inst, _when, ctx) => {
        const { url, color } = sourceOf(cfg);
        const source = new VectorSource({ attributions: cfg.attribution });
        read(url).then(
          (all) => source.addFeatures(all.map(({ at }) => new OlFeature(new Point(fromLonLat(at))))),
          (e: unknown) =>
            ctx.status({ level: "error", text: `${cfg.title}: ${whyNoAnswer(e)}`, uid: inst.uid }),
        );
        return {
          layer: new VectorLayer({
            source,
            style: {
              "circle-radius": 7,
              "circle-fill-color": color,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
            },
          }),
          update() {}, // nothing here depends on the date
          dispose: () => ctx.clearStatus?.(inst.uid),
        };
      });

      api.identify({
        id: "stations",
        gives: "value",
        applies: (cfg) => cfg.source.type === "stations",
        // Three outcomes, never mixed up: a value, none near here, or an error. When this throws, the popup says that
        // the service did not answer, and why.
        async identify({ cfg, lonLat, resolution }) {
          const [x = 0, y = 0] = fromLonLat(lonLat);
          const near = (await read(sourceOf(cfg).url))
            .map(({ at, value }) => {
              const [sx = 0, sy = 0] = fromLonLat(at);
              return { value, pixels: Math.hypot(sx - x, sy - y) / resolution };
            })
            .filter(({ pixels }) => pixels <= NEAR)
            .sort((a, b) => a.pixels - b.pixels);
          return answerOf<PointValue>(near.slice(0, 1).map(({ value }) => ({ value })));
        },
      });
    },
  };
}
