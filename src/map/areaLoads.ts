// The features of a service that is asked for one area at a time. The map asks for what is in view each time it draws,
// so without a memory what failed is asked for again at once, many times a second. Here the pauses grow, layers at the
// same server take turns (services/turns.ts), and after a few tries the layer says that it failed and offers to try
// again. Everything is asked for by the map drawing, so a layer that is not drawn asks for nothing.
import { containsExtent, type Extent } from "ol/extent";
import type Feature from "ol/Feature";
import type { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { nowTimeUtc } from "../core/dates";
import { fetchWithin, whyNoAnswer } from "../services/request";
import type { StatusMessage } from "../services/status";
import { mayPass, PAUSES_MS, retryAfter, type Turns } from "../services/turns";
import { createLayerData, type DataAt } from "./layerData";

/** After it gave up, a map that is moved asks once more, but not sooner than this. */
const REST_MS = PAUSES_MS.at(-1) ?? 0;
/** A shorter wait is not worth naming the time. */
const NAMED_WAIT_MS = 10_000;

/** The service answered with a status that is an error. */
export class ServiceError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs = 0,
  ) {
    super(`HTTP ${status}`);
  }
}

/** Its message is what the user reads. */
class Unreachable extends Error {}

/** For a click. */
const why = (e: unknown) => whyNoAnswer(e).replace(/\.\)$/, ")");

interface Answered {
  features: Feature[];
  /** The service left some out: it sends no more at once. */
  part: boolean;
}

export interface AreaLoadsOptions {
  title: string;
  uid: string;
  /** Where to ask for an area. */
  address(extent: Extent, resolution: number, projection: Projection): string;
  /** What is in an answer. Throws when it is an error, or something else than features. */
  read(answer: string, projection: Projection): Answered;
  /** Says in whole sentences why the server cannot be reached; else it is "could not load" and what the browser says. */
  unreachable?: (e: unknown, url: string) => string;
  /** How long it may stay silent. */
  limitMs: number;
  turns: Turns;
  status: (msg: StatusMessage) => void;
  clearStatus: (uid: string) => void;
}

export interface AreaLoads {
  source: VectorSource;
  dataAt: DataAt;
  /** The layer is shown or hidden. One that comes back has all its tries again. */
  show(visible: boolean): void;
  /**
   * OpenLayers draws the layer, or leaves it out, as outside its zoom range. One that is left out shows no part of
   * anything.
   */
  draws(on: boolean): void;
  /** Stops everything. The source goes too. */
  dispose(): void;
}

/** A part of the map that was asked for, or that was in view when nothing could be asked. */
interface Area {
  extent: Extent;
  resolution: number;
  state: "asked" | "there" | "part" | "failed";
  /** How many features came. */
  count: number;
}

export function createAreaLoads(o: AreaLoadsOptions): AreaLoads {
  const data = createLayerData();
  const gone = new AbortController();
  let areas: Area[] = [];
  /** What the map showed when it was last drawn: more than one area where the date line is in view. */
  let view: Area[] = [];
  let drawing = false;
  /** Failures in a row. Those of areas that were asked for together are one. */
  let tries = 0;
  /** Nothing is asked before this. */
  let notBefore = 0;
  /** What is wrong, for the message and for a click, until something arrives. */
  let problem: { text: string; reason: string } | null = null;
  let gaveUp = false;
  let shown = true;
  let drawn = true;
  let told = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const message = (): Omit<StatusMessage, "uid"> | null => {
    if (problem && view.some(({ state }) => state === "asked" || state === "failed")) {
      const text = `${o.title}: ${problem.text}`;
      if (gaveUp) return { level: "error", text, action: { label: "Try again", run: startAgain } };
      const named = notBefore - Date.now() > NAMED_WAIT_MS;
      const until = nowTimeUtc(new Date(notBefore + 59_999)); // never too early
      const next = named ? `The server asks for a pause until ${until} UTC.` : "Trying again…";
      return { level: "error", text: `${text.replace(/\.$/, "")}. ${next}` };
    }
    if (view.some(({ state }) => state === "asked")) return { level: "busy", text: `Loading ${o.title}…` };
    const part = shown && drawn ? view.find(({ state }) => state === "part") : undefined;
    return part
      ? {
          level: "info",
          standing: true, // it stays true: gone, what is drawn would look complete
          text: `${o.title}: showing the first ${part.count} features here; zoom in for the rest`,
        }
      : null;
  };
  /** Says how the layer is doing where the map is now, when that has changed. */
  const tell = () => {
    if (gone.signal.aborted) return;
    const msg = message();
    if ((msg?.text ?? "") === told) return;
    told = msg?.text ?? "";
    if (msg) o.status({ ...msg, uid: o.uid });
    else o.clearStatus(o.uid);
  };
  const see = (area: Area) => {
    if (!drawing) {
      drawing = true;
      view = [];
      queueMicrotask(() => {
        drawing = false;
        tell();
      });
    }
    view.push(area);
  };

  const wake = (at: number) => {
    notBefore = at;
    clearTimeout(timer);
    timer = setTimeout(() => source.changed(), at - Date.now());
  };
  /** What failed does not count any more. */
  const forget = () => {
    tries = notBefore = 0;
    gaveUp = false;
    problem = null;
  };
  const startAgain = () => {
    forget();
    areas = areas.filter(({ state }) => state !== "failed");
    told = "";
    o.clearStatus(o.uid);
    source.changed();
  };
  const failed = (url: string, e: unknown) => {
    const { status, retryAfterMs = 0 } = e instanceof ServiceError ? e : { status: undefined };
    const { message } = e as Error;
    problem = { text: e instanceof Unreachable ? message : `could not load (${message})`, reason: why(e) };
    if (retryAfterMs) o.turns.hold(url, retryAfterMs);
    const pause = PAUSES_MS[tries++];
    gaveUp = pause === undefined || !mayPass(status);
    if (gaveUp || pause === undefined) notBefore = Date.now() + REST_MS;
    else wake(o.turns.next(url, pause));
  };

  const ask = async (url: string, projection: Projection) => {
    const { res, bytes } = await fetchWithin(o.limitMs, url, gone.signal).catch((e: unknown) => {
      throw o.unreachable && e instanceof TypeError ? new Unreachable(o.unreachable(e, url)) : e;
    });
    if (!res.ok) throw new ServiceError(res.status, retryAfter(res.headers));
    return o.read(new TextDecoder().decode(await bytes()), projection);
  };

  /** Whether to ask for an area that the map wants to draw. */
  const wants = (extent: Extent, resolution: number, projection: Projection): boolean => {
    const around = areas.filter((a) => containsExtent(a.extent, extent));
    const known =
      around.find(({ state }) => state === "there") ??
      around.find(({ state }) => state === "asked") ??
      // Closer in there may be room for the rest.
      around.find((a) => a.state === "part" && resolution >= a.resolution);
    if (known) {
      see(known);
      return false;
    }
    // Closer in, a service may manage what was too much for it.
    const lost = around.find((a) => a.state === "failed" && resolution >= a.resolution);
    const held = o.turns.heldUntil(o.address(extent, resolution, projection));
    if (held > Date.now() && !gaveUp) {
      problem ??= { text: "waiting", reason: "the server asks for a pause" };
      if (held > notBefore) wake(held);
    }
    if (Date.now() >= Math.max(notBefore, held) && !(gaveUp && lost)) return true;
    if (lost) see(lost);
    else {
      const area: Area = { extent: extent.slice(), resolution, state: "failed", count: 0 };
      areas.push(area);
      data.load(area.extent).failed(problem?.reason ?? "");
      told = ""; // another place: it is said again, also when the message was closed
      see(area);
    }
    return false;
  };

  const source = new VectorSource({
    strategy(extent, resolution, projection) {
      if (gone.signal.aborted || !wants(extent, resolution, projection)) return [];
      // OpenLayers keeps a list of its own, which knows nothing of failures. `areas` is the one that counts.
      source.removeLoadedExtent([-Infinity, -Infinity, Infinity, Infinity]);
      return [extent];
    },
    // Not an async function: OpenLayers would take the promise for the features.
    loader(extent, resolution, projection, success, failure) {
      const area: Area = { extent: extent.slice(), resolution, state: "asked", count: 0 };
      areas = areas.filter((a) => a.state !== "failed" || !containsExtent(extent, a.extent));
      areas.push(area);
      if (gaveUp) told = ""; // another place: if that fails too, it is said again
      see(area);
      const here = data.load(area.extent);
      const url = o.address(extent, resolution, projection);
      const before = tries;
      ask(url, projection)
        .then(({ features, part }) => {
          if (gone.signal.aborted) return;
          // OpenLayers leaves out what it has by its id. What has none came again.
          const again = new Set<Feature>();
          source.forEachFeatureIntersectingExtent(extent, (f) => {
            if (f.getId() === undefined) again.add(f);
          });
          source.removeFeatures([...again]);
          source.addFeatures(features);
          area.state = part ? "part" : "there";
          area.count = features.length;
          if (part) {
            here.failed(`only the first ${features.length} features here are shown`);
            source.changed(); // the map may have come closer meanwhile
          } else here.done();
          if (tries === before) forget();
          success?.(features);
        })
        .catch((e: unknown) => {
          if (gone.signal.aborted) return;
          area.state = "failed";
          if (tries === before) failed(url, e);
          here.failed(why(e));
          failure?.();
        })
        .finally(tell);
    },
  });

  return {
    source,
    dataAt: data.dataAt,
    show(visible) {
      const back = visible && !shown;
      shown = visible;
      if (back && problem) startAgain();
      else if (!visible) tell();
    },
    draws(on) {
      if (on === drawn) return;
      drawn = on;
      // Not at once: this is called while the map draws.
      queueMicrotask(tell);
    },
    dispose() {
      gone.abort();
      clearTimeout(timer);
      data.dispose();
      o.clearStatus(o.uid);
      source.dispose();
    },
  };
}
