// "Email the data desk about this layer": a mailto link with the layer's facts filled in (app.json `contact`).
import { html, nothing, type TemplateResult } from "lit";
import type { LayerCoverage } from "../core/coverage";
import type { LayerConfig } from "../core/types";
import { contactMail } from "../services/contactMail";
import { finding, serviceLines } from "../services/coverageText";
import { formatDay } from "../services/latestDates";
import { whenText } from "../time/window";
import type { AppContext } from "./context";

export function contactLink(
  ctx: AppContext,
  cfg: LayerConfig,
  c: LayerCoverage,
): TemplateResult | typeof nothing {
  const contact = ctx.config.app.contact;
  if (!contact) return nothing;
  const href = contactMail(contact, {
    title: cfg.title,
    layerId: cfg.id,
    date: whenText(c.when, formatDay),
    finding: finding(ctx.config, cfg, c),
    dates: serviceLines(ctx.config, cfg, c)
      .filter((l) => !l.down)
      .map((l) => `${l.name}: ${l.dates}`),
    pageUrl: window.location.href,
  });
  return html`<p>
    Questions about this data? <a href=${href}>Email ${contact.name}</a>
    <span class="address">(${contact.email})</span>
  </p>`;
}
