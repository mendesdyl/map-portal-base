// Says when a layer on the map cannot show the length of the window that is asked for, and what it shows instead.
// One message for all of them: the status bar holds a few, and none of these may push an error off it.
import { fallbackAt } from "../core/sourceChain";
import { setWhen, updateLayer } from "../core/actions";
import { isSubDaily, parseStep, timeTemplate } from "../core/steps";
import type { Store } from "../core/store";
import type { AppState, Config, LayerConfig, LayerInstance, TimeTemplate, When } from "../core/types";
import { layerWindow } from "../time/layerWindow";
import { lengthOf, lengthText, MIN_MINUTES, resizeWindow, sameWhen } from "../time/window";
import type { ActiveSources } from "./activeSources";
import type { StatusBus } from "./status";

const KEY = "window-length";

/** What a service shows, as lengths: one day or one slot, unless its config has more. */
function lengths(time: TimeTemplate | undefined): TimeTemplate {
  if (time?.window) return time;
  const step = time ? parseStep(time.step) : null;
  const one = { min: 1, max: 1 };
  const slot = { min: MIN_MINUTES, max: MIN_MINUTES };
  return { step: "P1D", ...time, window: step && isSubDaily(step) ? { minute: slot } : { day: one } };
}

interface Misfit {
  inst: LayerInstance;
  title: string;
  asked: When;
  shown: When;
}

/** What a layer shows when that is not the length asked for. A layer that takes no window has none to miss. */
function misfit(cfg: LayerConfig, inst: LayerInstance, index: number, state: AppState): Misfit | null {
  if (!inst.visible || !timeTemplate(cfg.source)?.window) return null;
  const asked = inst.when ?? state.when;
  const source = fallbackAt(cfg, index)?.source ?? cfg.source;
  const { when: shown, exact } = layerWindow(lengths(timeTemplate(source)), asked);
  return exact ? null : { inst, title: cfg.title, asked, shown };
}

/** Keeps the message up to date with the state and with the service that draws each layer. */
export function watchWindowLengths(
  store: Store<AppState>,
  config: Config,
  status: Pick<StatusBus, "push" | "clearFor">,
  active: Pick<ActiveSources, "get" | "subscribe">,
): () => void {
  let said = "";
  const check = () => {
    const state = store.get();
    const all = state.layers.flatMap((inst) => {
      const cfg = config.layers.get(inst.id);
      return (cfg && misfit(cfg, inst, active.get(inst.uid).index, state)) || [];
    });
    const text = all
      .map((m) => `${m.title} shows ${lengthText(m.shown)}, not ${lengthText(m.asked)}.`)
      .join(" ");
    if (text === said) return;
    said = text;
    const [first] = all;
    if (!first) return status.clearFor(KEY);
    const { inst, shown } = first;
    // Only the length: the window may have moved since this was said.
    const cut = (w: When) => resizeWindow(w, shown.unit, lengthOf(shown));
    status.push({
      level: "info",
      uid: KEY,
      text,
      action: {
        label: `Use ${lengthText(shown)}`,
        run: () =>
          store.update((s) => {
            const pin = s.layers.find((l) => l.uid === inst.uid)?.when;
            return pin ? updateLayer(s, inst.uid, { when: cut(pin) }) : setWhen(s, cut(s.when));
          }),
      },
    });
  };
  const offStore = store.subscribe((next, prev) => {
    if (next.layers !== prev.layers || !sameWhen(next.when, prev.when)) check();
  });
  const offActive = active.subscribe(check);
  check();
  return () => {
    offStore();
    offActive();
  };
}
