// A feature of this portal's own: the source type "stations", a file with places and what was measured there. The map
// draws them, and a click near one shows its value. Its config is described in schemas/stations.source.schema.json.
import {
  answerOf,
  viewProjection,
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
/** How long the server may take, in milliseconds. After that it counts as not answering. */
const PATIENCE = 15_000;

const sourceOf = (cfg: LayerConfig) => cfg.source as unknown as StationsSource;

const isStation = (entry: unknown): entry is Station => {
  const { at, value } = Object(entry) as Partial<Station>;
  return Array.isArray(at) && at.length === 2 && [...at, value].every(Number.isFinite);
};

/**
 * The stations in a file, which may be none. Everything else is an error, one entry that cannot be read too: a map
 * without it would say that there is no station.
 */
async function readStations(url: string): Promise<Station[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { stations } = Object(await res.json()) as { stations?: unknown };
  if (!Array.isArray(stations)) throw new Error("the file has no list of stations");
  const wrong = stations.findIndex((entry) => !isStation(entry));
  if (wrong >= 0) throw new Error(`station ${wrong + 1} cannot be read`);
  return stations as Station[];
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
        let removed = false;
        ctx.status({ level: "busy", text: `Loading ${cfg.title}…`, uid: inst.uid });
        read(url)
          .then((all) => {
            const onMap = viewProjection(ctx.app);
            source.addFeatures(all.map(({ at }) => new OlFeature(new Point(fromLonLat(at, onMap)))));
            if (!removed) ctx.clearStatus?.(inst.uid);
          })
          // Last, so that it also hears of an error in the lines above.
          .catch((e: unknown) => {
            if (!removed)
              ctx.status({ level: "error", text: `${cfg.title}: ${whyNoAnswer(e)}`, uid: inst.uid });
          });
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
          dispose() {
            removed = true;
            ctx.clearStatus?.(inst.uid);
          },
        };
      });

      api.identify({
        id: "stations",
        gives: "value",
        applies: (cfg) => cfg.source.type === "stations",
        // Three outcomes, never mixed up: a value, none near here, or an error. When this throws, the popup says that
        // the service did not answer, and why.
        async identify({ app, cfg, lonLat, resolution }) {
          // `resolution` is in metres, and the map may count in degrees.
          const onMap = viewProjection(app);
          const metres = onMap.getMetersPerUnit() ?? 1;
          const [x = 0, y = 0] = fromLonLat(lonLat, onMap);
          const near = (await read(sourceOf(cfg).url))
            .map(({ at, value }) => {
              const [sx = 0, sy = 0] = fromLonLat(at, onMap);
              return { value, pixels: (Math.hypot(sx - x, sy - y) * metres) / resolution };
            })
            .filter(({ pixels }) => pixels <= NEAR)
            .sort((a, b) => a.pixels - b.pixels);
          return answerOf<PointValue>(near.slice(0, 1).map(({ value }) => ({ value })));
        },
      });
    },
  };
}
