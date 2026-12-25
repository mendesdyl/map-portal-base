// "Email the data desk about this layer": a mailto link with the layer's facts filled in (app.json `contact`).
import { html, nothing, type TemplateResult } from "lit";
import type { IsoDate, LayerConfig } from "../core/types";
import { contactMail } from "../services/contactMail";
import { finding, serviceLines } from "../services/coverageText";
import { formatDay } from "../services/latestDates";
import type { AppContext } from "./context";

export function contactLink(
  ctx: AppContext,
  cfg: LayerConfig,
  date: IsoDate,
): TemplateResult | typeof nothing {
  const contact = ctx.config.app.contact;
  if (!contact) return nothing;
  const c = ctx.coverage.of(cfg, date);
  const href = contactMail(contact, {
    title: cfg.title,
    layerId: cfg.id,
    date: formatDay(date),
    finding: finding(ctx.config, cfg, c, date),
    dates: serviceLines(ctx.config, cfg, c, date)
      .filter((l) => !l.down)
      .map((l) => `${l.name}: ${l.dates}`),
    pageUrl: window.location.href,
  });
  return html`<p>
    Questions about this data? <a href=${href}>Email ${contact.name}</a>
    <span class="address">(${contact.email})</span>
  </p>`;
}
