// Page title and description, Google Tag Manager injection and build metadata for vite.config.ts. Node-only: never imported by src/.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

export type Channel = "release" | "next" | "dev";

export const GTM_ID = /^GTM-[A-Z0-9]+$/;

/** APP_CHANNEL is set by the deploy workflow; anything else (local dev, e2e) is "dev". */
export function resolveChannel(value: string | undefined): Channel {
  return value === "release" || value === "next" ? value : "dev";
}

/** Short commit of the checkout being built; GITHUB_SHA is only a fallback because it names main, not a release tag. */
export function resolveCommit(env: NodeJS.ProcessEnv, git: () => string = gitShortSha): string {
  if (env.APP_COMMIT) return env.APP_COMMIT.slice(0, 7);
  try {
    const sha = git().trim();
    if (sha) return sha;
  } catch {
    // not a git checkout
  }
  return env.GITHUB_SHA ? env.GITHUB_SHA.slice(0, 7) : "unknown";
}

function gitShortSha(): string {
  return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString();
}

export function readVersion(packageJsonPath = "package.json"): string {
  return (JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version: string }).version;
}

/** GTM only on the public release site, unless ANALYTICS=1 forces it (to test the snippet). */
export function analyticsEnabled(channel: Channel, env: NodeJS.ProcessEnv): boolean {
  return env.ANALYTICS === "1" || (channel === "release" && env.ANALYTICS !== "0");
}

/**
 * Injects the GTM snippet into index.html. `gtmId` comes from public/config/app.json (analytics.gtmId);
 * null or `enabled: false` leaves the page untouched. An id that does not look like GTM-XXXX throws.
 */
export function gtmPlugin(opts: { gtmId: string | null; enabled: boolean }): Plugin {
  return {
    name: "cw-gtm",
    transformIndexHtml() {
      const id = opts.gtmId;
      if (!opts.enabled || !id) return;
      if (!GTM_ID.test(id)) throw new Error(`analytics.gtmId "${id}" does not match ${GTM_ID}`);
      return [
        {
          tag: "script",
          attrs: { async: true, src: `https://www.googletagmanager.com/gtm.js?id=${id}` },
          injectTo: "head-prepend",
        },
        {
          tag: "script",
          children:
            "window.dataLayer = window.dataLayer || [];\nfunction gtag(){dataLayer.push(arguments);}\ngtag('js', new Date());\ndataLayer.push({'gtm.start': new Date().getTime(), event: 'gtm.js'});",
          injectTo: "head-prepend",
        },
        {
          tag: "noscript",
          children: `<iframe src="https://www.googletagmanager.com/ns.html?id=${id}" height="0" width="0" style="display:none;visibility:hidden"></iframe>`,
          injectTo: "body-prepend",
        },
      ];
    },
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Fills %APP_TITLE% and %APP_DESCRIPTION% in index.html from app.json, so they are there before any script runs. */
export function pageTextPlugin(app: { title: string; description?: string }): Plugin {
  const text = { TITLE: app.title, DESCRIPTION: app.description ?? app.title };
  return {
    name: "cw-page-text",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html.replace(/%APP_(TITLE|DESCRIPTION)%/g, (_, k: keyof typeof text) => escapeHtml(text[k])),
    },
  };
}

/** The "next" preview must not be indexed. */
export function noindexPlugin(enabled: boolean): Plugin {
  return {
    name: "cw-noindex",
    transformIndexHtml() {
      if (!enabled) return;
      return [{ tag: "meta", attrs: { name: "robots", content: "noindex" }, injectTo: "head-prepend" }];
    },
  };
}
