// The version pill of a layer. Pass the resolved config (layerVia), so a stand-in shows its own.
import { css, html, nothing, type TemplateResult } from "lit";
import type { LayerConfig } from "../core/types";
import { versionTag } from "../core/versionTag";

export function renderVersionTag(cfg: LayerConfig): TemplateResult | typeof nothing {
  const tag = versionTag(cfg);
  if (!tag) return nothing;
  return html`<span class="version" title=${tag.label}
    ><span aria-hidden="true">${tag.text}</span><span class="visually-hidden">${tag.label}</span></span
  >`;
}

/** Add to the stylesheet list of any component that renders the tag. */
export const versionTagStyles = css`
  .version {
    display: inline-block;
    justify-self: start;
    padding: 0 6px;
    border: 1px solid var(--mp-border);
    border-radius: 999px;
    font-size: 11px;
    line-height: 16px;
    color: var(--mp-fg-muted);
    white-space: nowrap;
  }
`;
