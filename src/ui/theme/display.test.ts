import { describe, expect, it, vi } from "vitest";
import {
  createDisplay,
  DISPLAY_KEY,
  readChoice,
  resolveDisplay,
  type DisplayChoice,
  type SystemWishes,
} from "./display";

const follow: DisplayChoice = { colours: "system", surfaces: "system", motion: "system" };
const plain: SystemWishes = {
  lessTransparency: false,
  moreContrast: false,
  forcedColours: false,
  lessMotion: false,
  canBlur: true,
};

describe("resolveDisplay", () => {
  const surface = (choice: Partial<DisplayChoice>, system: Partial<SystemWishes>) =>
    resolveDisplay({ ...follow, ...choice }, { ...plain, ...system }, "system").surface;

  it("follows the system when nothing is chosen", () => {
    expect(resolveDisplay(follow, plain, "system")).toEqual({
      theme: null,
      surface: "glass",
      motion: "full",
    });
    expect(surface({}, { lessTransparency: true })).toBe("solid");
    expect(surface({}, { moreContrast: true })).toBe("contrast");
    expect(surface({}, { moreContrast: true, lessTransparency: true })).toBe("contrast");
    expect(resolveDisplay(follow, { ...plain, lessMotion: true }, "system").motion).toBe("still");
  });

  it("lets the user's choice win over the system", () => {
    expect(surface({ surfaces: "glass" }, { lessTransparency: true, moreContrast: true })).toBe("glass");
    expect(surface({ surfaces: "solid" }, { moreContrast: true })).toBe("solid");
    expect(surface({ surfaces: "contrast" }, {})).toBe("contrast");
    expect(
      resolveDisplay({ ...follow, motion: "full" }, { ...plain, lessMotion: true }, "system").motion,
    ).toBe("full");
    expect(resolveDisplay({ ...follow, motion: "still" }, plain, "system").motion).toBe("still");
    expect(resolveDisplay({ ...follow, colours: "light" }, plain, "system").theme).toBe("light");
  });

  it("never shows glass that the browser cannot blur", () => {
    expect(surface({}, { canBlur: false })).toBe("solid");
    expect(surface({ surfaces: "glass" }, { canBlur: false })).toBe("solid");
  });

  it("gives way to forced colours whatever is chosen", () => {
    expect(surface({ surfaces: "glass" }, { forcedColours: true })).toBe("contrast");
  });

  it("keeps the theme that the config settles", () => {
    expect(resolveDisplay({ ...follow, colours: "light" }, plain, "dark").theme).toBe("dark");
  });
});

describe("readChoice", () => {
  const stored = (text: string | null) => readChoice({ getItem: () => text });

  it("follows the system for whatever is missing, unknown or unreadable", () => {
    expect(readChoice(null)).toEqual(follow);
    for (const text of [null, "", "{", "null", "7", '{"surfaces":"mirror"}'])
      expect(stored(text)).toEqual(follow);
    expect(stored('{"surfaces":"solid","motion":3}')).toEqual({ ...follow, surfaces: "solid" });
  });
});

describe("createDisplay", () => {
  function setup(saved: string | null = null) {
    const matches = new Map<string, boolean>();
    const listeners = new Set<() => void>();
    const win = {
      matchMedia: (q: string) =>
        ({
          get matches() {
            return matches.get(q) ?? false;
          },
          addEventListener: (_: string, fn: () => void) => listeners.add(fn),
          removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
        }) as unknown as MediaQueryList,
      CSS: { supports: () => true },
    };
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    const kept = new Map<string, string>(saved === null ? [] : [[DISPLAY_KEY, saved]]);
    const storage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    };
    const system = (q: string, on: boolean) => {
      matches.set(q, on);
      [...listeners].forEach((fn) => fn());
    };
    return { root, kept, storage, system, listeners, display: createDisplay(root, storage, "system", win) };
  }

  it("puts the result on the portal's element and follows the system live", () => {
    const { root, system } = setup();
    expect(root.dataset).toEqual({ surface: "glass", motion: "full" });
    system("(prefers-reduced-transparency: reduce)", true);
    expect(root.dataset["surface"]).toBe("solid");
    system("(prefers-reduced-transparency: reduce)", false);
    expect(root.dataset["surface"]).toBe("glass");
  });

  it("keeps a choice, tells who listens, and goes back to the system", () => {
    const { root, kept, display } = setup();
    const heard = vi.fn();
    display.subscribe(heard);
    display.choose({ colours: "dark", surfaces: "contrast" });
    expect(root.dataset).toEqual({ theme: "dark", surface: "contrast", motion: "full" });
    expect(JSON.parse(kept.get(DISPLAY_KEY) ?? "")).toEqual({
      ...follow,
      colours: "dark",
      surfaces: "contrast",
    });
    expect(heard).toHaveBeenCalledTimes(1);
    display.choose({ colours: "system", surfaces: "system" });
    expect(root.dataset).toEqual({ surface: "glass", motion: "full" });
  });

  it("starts with the choice of last time", () => {
    expect(setup('{"motion":"still"}').root.dataset["motion"]).toBe("still");
  });

  it("holds the choice for the visit when the browser stores nothing", () => {
    const { root, storage, display } = setup();
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    display.choose({ surfaces: "solid" });
    expect(root.dataset["surface"]).toBe("solid");
  });

  it("stops listening when the portal goes", () => {
    const { display, listeners } = setup();
    display.dispose();
    expect(listeners.size).toBe(0);
  });
});
