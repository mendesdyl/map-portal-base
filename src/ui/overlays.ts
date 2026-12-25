// Mounts the notices banner (with the first-visit tour prompt) and the guided tour, but only when
// they have something to show, so their code is fetched on demand instead of with the first paint:
//   - mp-notices when a notice is active or the tour prompt is due (re-checked each minute, as a
//     notice can start while the page is open);
//   - mp-tour on the first "start tour" request (the Help button or the prompt).
import { activeNotices } from "../core/notices";
import { dismissedNotices } from "../services/noticeState";
import { START_TOUR_EVENT, startTour, tourSeen } from "../services/tourState";
import type { AppContext } from "./context";

type WithCtx = HTMLElement & { ctx?: AppContext };

function mount(tag: string, ctx: AppContext, before?: Element | null): void {
  const el = document.createElement(tag) as WithCtx;
  el.ctx = ctx;
  if (before) before.before(el);
  else document.body.append(el);
}

/** True when the banner has anything to show right now. */
export function noticesDue(ctx: AppContext, now = new Date()): boolean {
  const tour = ctx.config.tour;
  const prompt = Boolean(tour && tour.steps.length > 0 && !tourSeen());
  return prompt || activeNotices(ctx.config.notices?.notices ?? [], now, dismissedNotices()).length > 0;
}

/**
 * The banner comes before the shell in the DOM, so it is first in tab order like it is on screen.
 * `app` is the shell element it goes before.
 */
export function mountOverlays(ctx: AppContext, app: Element | null): void {
  let noticesLoaded = false;
  const loadNotices = () => {
    if (noticesLoaded || !noticesDue(ctx)) return;
    noticesLoaded = true;
    window.clearInterval(timer);
    void import("./mp-notices").then(() => mount("mp-notices", ctx, app));
  };
  const timer = window.setInterval(loadNotices, 60_000);
  loadNotices();

  const onStart = () => {
    window.removeEventListener(START_TOUR_EVENT, onStart);
    // mp-tour listens for the event once it is connected, so ask again when it is there.
    void import("./mp-tour").then(() => {
      mount("mp-tour", ctx);
      startTour();
    });
  };
  window.addEventListener(START_TOUR_EVENT, onStart);
}
