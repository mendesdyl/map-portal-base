// The Vite plugin of a portal. Node only: never imported by src/.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin, UserConfig } from "vite";
import {
  analyticsEnabled,
  gtmPlugin,
  noindexPlugin,
  pageTextPlugin,
  readVersion,
  resolveChannel,
  resolveCommit,
} from "./gtm.ts";

const NAME = "map-portal-base";
/** Packages that a portal shares with its features, which may come from packages of their own. Two copies break a page. */
const SHARED = ["ol", "lit", NAME];

export interface MapPortalOptions {
  /** The folder with app.json. Its title and description go into %APP_TITLE% and %APP_DESCRIPTION% of index.html. */
  config?: string;
}

export function mapPortal({ config = "public/config" }: MapPortalOptions = {}): Plugin[] {
  const { env } = process;
  // APP_CHANNEL is "release" or "next" when a site is published; anything else is "dev".
  const channel = resolveChannel(env.APP_CHANNEL);
  const app = JSON.parse(readFileSync(path.join(config, "app.json"), "utf8")) as {
    title: string;
    description?: string;
    analytics?: { gtmId: string | null };
  };
  return [
    {
      name: "mp-base",
      config: () => ({
        define: {
          __APP_VERSION__: JSON.stringify(readVersion() ?? "0.0.0"),
          __APP_COMMIT__: JSON.stringify(resolveCommit(env)),
          __APP_CHANNEL__: JSON.stringify(channel),
        },
        ...sourceOf(env.BASE_SRC),
      }),
      configResolved({ logger }) {
        if (env.BASE_SRC)
          logger.warn(`${NAME} comes from the source in ${env.BASE_SRC}, not from its package`);
      },
      buildEnd(error) {
        if (error) return;
        const problem = problemIn([...this.getModuleIds()]);
        if (problem) this.error(problem);
      },
    },
    pageTextPlugin(app),
    gtmPlugin({ gtmId: app.analytics?.gtmId ?? null, enabled: analyticsEnabled(channel, env) }),
    noindexPlugin(channel === "next"),
  ];
}

/** One copy of what is shared, and with `BASE_SRC` the source of the base in the place of its package. */
export function sourceOf(from: string | undefined, root = process.cwd()): UserConfig {
  const dedupe = [...SHARED];
  if (!from) return { resolve: { dedupe } };
  const base = path.resolve(root, from);
  const alias = Object.entries({
    "": "src/index.ts",
    "/theme.css": "src/theme.css",
    "/testing": "testing/index.ts",
  }).map(([entry, file]) => {
    const replacement = path.join(base, file);
    if (!existsSync(replacement)) throw new Error(`BASE_SRC: there is no ${file} in ${base}`);
    return { find: new RegExp(`^${NAME}${entry.replace(".", "\\.")}$`), replacement };
  });
  return { resolve: { dedupe, alias }, server: { fs: { allow: [root, base] } } };
}

/** What is wrong with a built page that has these modules, or nothing. */
export function problemIn(modules: readonly string[]): string | undefined {
  for (const name of [NAME, "ol", "lit-html", "@lit/reactive-element"]) {
    const copies = new Set(
      modules.flatMap(
        (id) => new RegExp(`^(.*/node_modules/${name})/`).exec(id.replaceAll("\\", "/"))?.[1] ?? [],
      ),
    );
    if (copies.size > 1)
      return (
        `two copies of ${name} in one page, which breaks quietly:\n  ${[...copies].join("\n  ")}\n` +
        `Give the portal's package.json one version of ${SHARED.map((n) => `"${n}"`).join(", ")}, and let the packages ` +
        `of its features ask for them as peer dependencies.`
      );
  }
  if (
    modules.some((id) => /\/startPortal\.[jt]s$/.test(id)) &&
    !modules.some((id) => /\/theme\.css$/.test(id))
  )
    return `the portal has no styles: add import "${NAME}/theme.css" beside startPortal`;
  return undefined;
}
