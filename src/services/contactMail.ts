// A "mailto:" link to the data provider's help desk with the facts they need already filled in (layer, date,
// what this site found). Pure. It never holds anything about the user.
import type { ContactConfig } from "../core/types";

export interface MailFacts {
  title: string;
  layerId: string;
  /** The selected day or window, as shown ("22 Dec 2026"). */
  date: string;
  /** What this site found, one sentence. */
  finding: string;
  /** "NASA GIBS: 2002-06-01 to 2026-09-06", one per service that has data. */
  dates?: string[];
  /** This page, with the layer and date selected. */
  pageUrl: string;
}

export function contactMail(contact: ContactConfig, f: MailFacts): string {
  const lines = [
    "Hello,",
    "",
    "I have a question about this layer:",
    "",
    `Layer: ${f.title} (${f.layerId})`,
    `Date selected: ${f.date}`,
    `What I see: ${f.finding}`,
    ...(f.dates?.length ? [`Data found elsewhere: ${f.dates.join("; ")}`] : []),
    `Page: ${f.pageUrl}`,
    "",
    "My question: ",
    "",
  ];
  const q = `subject=${encodeURIComponent(`Data availability: ${f.title}`)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
  return `mailto:${contact.email}?${q}`;
}
