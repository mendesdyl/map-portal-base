// Mounts the notices banner (with the first-visit tour prompt) and the guided tour, but only when
// they have something to show, so their code is fetched on demand instead of with the first paint:
//   - mp-notices when a notice is active or the tour prompt is due (re-checked each minute, as a
//     notice can start while the page is open);
//   - mp-tour on the first "start tour" request (the Help button or the prompt).
import { activeNotices } from "../core/notices";
import type { AppContext } from "./context";

/** True when the banner has anything to show right now. */
export function noticesDue(
  { config, notices, tour }: Pick<AppContext, "config" | "notices" | "tour">,
  now = new Date(),
): boolean {
  const prompt = Boolean(config.tour && config.tour.steps.length > 0 && !tour.seen());
  return prompt || activeNotices(config.notices?.notices ?? [], now, notices.dismissed()).length > 0;
}

/**
 * The banner comes before the shell in the DOM, so it is first in tab order like it is on screen.
 * `app` is the shell element it goes before. Returns what stops the watching.
 */
export function mountOverlays(ctx: AppContext, app: Element): () => void {
  const { root, signal } = ctx.scope;
  const mount = (tag: string, put: (el: Element) => void) => {
    if (signal.aborted) return; // the portal went while the module loaded
    put(Object.assign(document.createElement(tag), { ctx }));
  };

  const loadNotices = () => {
    if (!noticesDue(ctx)) return;
    window.clearInterval(timer);
    void import("./mp-notices").then(() => mount("mp-notices", (el) => app.before(el)));
  };
  const timer = window.setInterval(loadNotices, 60_000);
  loadNotices();

  const offStart = ctx.tour.onStart(() => {
    offStart();
    // mp-tour listens once it is on the page, so ask again when it is there.
    void import("./mp-tour").then(() => {
      mount("mp-tour", (el) => root.append(el));
      ctx.tour.start();
    });
  });
  return () => {
    window.clearInterval(timer);
    offStart();
  };
}
