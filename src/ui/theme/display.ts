// How a portal looks and moves: what its user chose, else what the system asks for. The result stands on the
// portal's element (data-theme, data-surface, data-motion), where tokens.css reads it. The choice is kept per portal.
import type { ThemeMode } from "../../core/types";
import type { PortalStorage } from "../../services/storage";

export const DISPLAY_KEY = "mp.display.v1";

const OPTIONS = {
  colours: ["system", "light", "dark"],
  surfaces: ["system", "glass", "solid", "contrast"],
  motion: ["system", "full", "still"],
} as const;

/** What the user can set. "system" follows the settings of the system or the browser, live. */
export type DisplayChoice = { -readonly [K in keyof typeof OPTIONS]: (typeof OPTIONS)[K][number] };

export interface DisplayState {
  /** Null: CSS follows the system. */
  theme: "light" | "dark" | null;
  surface: "glass" | "solid" | "contrast";
  motion: "full" | "still";
}

/** What the system asks for, and what the browser can do. */
export interface SystemWishes {
  lessTransparency: boolean;
  moreContrast: boolean;
  forcedColours: boolean;
  lessMotion: boolean;
  canBlur: boolean;
}

export interface Display {
  choice(): Readonly<DisplayChoice>;
  choose(patch: Partial<DisplayChoice>): void;
  now(): Readonly<DisplayState>;
  /** The portal's config settles light or dark, so there is nothing to choose. */
  readonly themeFixed: boolean;
  /** Told when the choice or the result changes. */
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

const FOLLOW: Readonly<DisplayChoice> = { colours: "system", surfaces: "system", motion: "system" };

/** The stored choice; whatever is missing or unknown follows the system. */
export function readChoice(storage: Pick<PortalStorage, "getItem"> | null): DisplayChoice {
  const choice = { ...FOLLOW };
  try {
    const saved: unknown = JSON.parse(storage?.getItem(DISPLAY_KEY) ?? "{}");
    if (saved && typeof saved === "object")
      for (const key of Object.keys(OPTIONS) as (keyof DisplayChoice)[]) {
        const value = (saved as Record<string, unknown>)[key];
        if ((OPTIONS[key] as readonly unknown[]).includes(value)) Object.assign(choice, { [key]: value });
      }
  } catch {
    // Unreadable: follow the system.
  }
  return choice;
}

export function resolveDisplay(choice: DisplayChoice, system: SystemWishes, fixed: ThemeMode): DisplayState {
  const theme = fixed === "system" ? choice.colours : fixed;
  const surface = (): DisplayState["surface"] => {
    if (system.forcedColours) return "contrast";
    if (choice.surfaces === "system" && system.moreContrast) return "contrast";
    if (choice.surfaces === "system" && system.lessTransparency) return "solid";
    const wish = choice.surfaces === "system" ? "glass" : choice.surfaces;
    // Without the blur, text would stand straight on the map's detail.
    return wish === "glass" && !system.canBlur ? "solid" : wish;
  };
  return {
    theme: theme === "system" ? null : theme,
    surface: surface(),
    motion: choice.motion === "system" ? (system.lessMotion ? "still" : "full") : choice.motion,
  };
}

const QUERIES = {
  lessTransparency: "(prefers-reduced-transparency: reduce)",
  moreContrast: "(prefers-contrast: more)",
  forcedColours: "(forced-colors: active)",
  lessMotion: "(prefers-reduced-motion: reduce)",
} as const;

export function createDisplay(
  root: HTMLElement,
  storage: Pick<PortalStorage, "getItem" | "setItem"> | null,
  fixed: ThemeMode,
  win: Pick<Window, "matchMedia"> & { CSS?: Pick<typeof CSS, "supports"> } = window,
): Display {
  // A browser that does not know a query says it does not match.
  const media = Object.entries(QUERIES).map(([name, q]) => [name, win.matchMedia(q)] as const);
  const canBlur = win.CSS?.supports("backdrop-filter", "blur(1px)") ?? false;
  const wishes = () =>
    ({
      ...Object.fromEntries(media.map(([name, m]) => [name, m.matches])),
      canBlur,
    }) as unknown as SystemWishes;

  let choice = readChoice(storage);
  let state: DisplayState;
  const fns = new Set<() => void>();
  const apply = () => {
    state = resolveDisplay(choice, wishes(), fixed);
    if (state.theme) root.dataset["theme"] = state.theme;
    else delete root.dataset["theme"];
    root.dataset["surface"] = state.surface;
    root.dataset["motion"] = state.motion;
    fns.forEach((f) => f());
  };
  apply();
  media.forEach(([, m]) => m.addEventListener("change", apply));
  return {
    choice: () => choice,
    choose(patch) {
      choice = { ...choice, ...patch };
      try {
        storage?.setItem(DISPLAY_KEY, JSON.stringify(choice));
      } catch {
        // Storage is full or blocked: the choice holds until the page closes.
      }
      apply();
    },
    now: () => state,
    themeFixed: fixed !== "system",
    subscribe(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
    dispose() {
      media.forEach(([, m]) => m.removeEventListener("change", apply));
      fns.clear();
    },
  };
}
