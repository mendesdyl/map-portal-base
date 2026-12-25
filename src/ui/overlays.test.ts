import { describe, expect, it } from "vitest";
import { createNoticeState } from "../services/noticeState";
import { createTourState } from "../services/tourState";
import type { AppContext } from "./context";
import { noticesDue } from "./overlays";

const ctx = (over: { tour?: boolean; notices?: unknown[] }) =>
  ({
    config: {
      tour: over.tour ? { steps: [{ id: "a" }], prompt: {} } : undefined,
      notices: { notices: over.notices ?? [] },
    },
    notices: createNoticeState(null),
    tour: createTourState(null),
  }) as unknown as AppContext;

const notice = (extra: object = {}) => ({
  id: "n1",
  severity: "info",
  title: "t",
  text: "x",
  dismissible: true,
  ...extra,
});

describe("noticesDue (when the banner module is worth loading)", () => {
  it("is false with no notice and no tour prompt", () => {
    expect(noticesDue(ctx({}))).toBe(false);
  });
  it("is true for the first-visit tour prompt, false once the tour was seen", () => {
    const c = ctx({ tour: true });
    expect(noticesDue(c)).toBe(true);
    c.tour.markSeen();
    expect(noticesDue(c)).toBe(false);
  });
  it("is true for an active notice, false for an expired one", () => {
    const now = new Date("2026-03-02T12:00:00Z");
    expect(noticesDue(ctx({ notices: [notice({ end: "2026-03-02" })] }), now)).toBe(true);
    expect(noticesDue(ctx({ notices: [notice({ end: "2026-03-01" })] }), now)).toBe(false);
    const c = ctx({ notices: [notice()] });
    c.notices.dismiss("n1");
    expect(noticesDue(c, now)).toBe(false);
  });
});
