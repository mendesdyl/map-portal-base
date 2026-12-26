// Says when a layer on the map shows less than the window that is asked for, and what it shows instead: on its card
// and in the legend for as long as that is so (`shownText`), and for a layer that takes a window also with a message
// that offers the length it can show. One message for all of them, beside the ones about what went wrong.
import { setWhen, updateLayer } from "../core/actions";
import { dayOf, timeOf } from "../core/dates";
import { timeTemplate } from "../core/steps";
import type { Store } from "../core/store";
import type { AppState, Config, LayerConfig, LayerInstance, When } from "../core/types";
import { showsAll } from "../time/layerWindow";
import { lengthOf, lengthText, resizeWindow, sameWhen, whenText } from "../time/window";
import type { ActiveSources } from "./activeSources";
import type { StatusBus } from "./status";

const KEY = "window-length";

type Shown = Pick<ActiveSources, "cfgFor" | "shown">;

/** What a layer shows when that is less than it is asked for, or another length; else null. */
function misfit(cfg: LayerConfig, inst: LayerInstance, state: AppState, active: Shown): When | null {
  const shown = active.shown(cfg, inst, state);
  const all = [cfg, active.cfgFor(cfg, inst)].every((c) =>
    showsAll(timeTemplate(c.source), inst.when ?? state.when, shown),
  );
  return all ? null : shown;
}

/** The window to put beside a layer's name: of a pinned one always, else only when it is not the portal's. */
export function shownText(
  cfg: LayerConfig,
  inst: LayerInstance,
  state: AppState,
  active: Shown,
): string | null {
  const when = inst.when ? active.shown(cfg, inst, state) : misfit(cfg, inst, state, active);
  return when && whenText(when);
}

/**
 * "24 hours" alone reads like the day in the date bar, and they end at another time. The date is left out when it is the
 * last one in the date bar: in a low portal a longer message takes the place of that bar.
 */
function withEnd(w: When, bar: When): string {
  if (w.unit === "day") return lengthText(w);
  const date = dayOf(w.end) === dayOf(bar.end) ? "" : `${dayOf(w.end)} `;
  return `${lengthText(w)} to ${date}${timeOf(w.end)} UTC`;
}

/** Keeps the message up to date with the state and with what the map draws. Start it after the map. */
export function watchWindowLengths(
  store: Store<AppState>,
  config: Config,
  status: Pick<StatusBus, "push" | "clearFor" | "list">,
  active: Shown & Pick<ActiveSources, "subscribe">,
): () => void {
  /** The lengths it was said about. For another end of the same lengths, a dismissed message does not come back. */
  let said = "";
  const check = () => {
    const state = store.get();
    const all = state.layers.flatMap((inst) => {
      const cfg = config.layers.get(inst.id);
      // A layer that takes no window has no length to choose.
      if (!cfg || !inst.visible || !timeTemplate(cfg.source)?.window) return [];
      const shown = misfit(cfg, inst, state, active);
      return shown ? [{ inst, title: cfg.title, asked: inst.when ?? state.when, shown }] : [];
    });
    const about = all.map((m) => `${m.title} ${lengthText(m.shown)} ${lengthText(m.asked)}`).join("|");
    const text = all
      .map((m) => `${m.title} shows ${withEnd(m.shown, state.when)}, not ${lengthText(m.asked)}.`)
      .join(" ");
    const now = status.list().find((e) => e.uid === KEY);
    if (about === said && (!now || now.text === text)) return;
    said = about;
    const [first] = all;
    if (!first) return status.clearFor(KEY);
    const { inst, shown } = first;
    // Only the length: the window may have moved since this was said.
    const cut = (w: When) => resizeWindow(w, shown.unit, lengthOf(shown));
    status.push({
      level: "info",
      uid: KEY,
      standing: true,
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
