// Styles shared by every shadow root: the surfaces (theme/glass.ts) and the controls on them. The colours and sizes
// are custom properties of the portal's element (theme/tokens.css), which reach into shadow roots.
import { css, type CSSResult } from "lit";
import { glassStyles } from "./theme/glass";

const controlStyles = css`
  :host {
    box-sizing: border-box;
    font: var(--mp-font);
    color: var(--mp-fg);
  }
  *,
  *::before,
  *::after {
    box-sizing: inherit;
  }
  button,
  input,
  select {
    font: inherit;
    color: inherit;
  }
  button {
    background: none;
    border: 0;
    cursor: pointer;
    padding: 0;
  }
  a {
    color: var(--mp-accent-ink);
  }
  :focus-visible {
    outline: 2px solid var(--mp-focus);
    outline-offset: 2px;
    border-radius: 6px;
  }
  .icon-btn {
    display: inline-grid;
    place-items: center;
    flex: none;
    inline-size: var(--mp-btn);
    block-size: var(--mp-btn);
    border-radius: 50%;
    color: var(--mp-fg);
  }
  .icon-btn:hover {
    background: var(--mp-hover);
  }
  .icon-btn[aria-pressed="true"],
  .icon-btn[aria-expanded="true"] {
    background: var(--mp-pill);
    color: var(--mp-on-pill);
  }
  .icon-btn:focus-visible {
    outline-offset: -2px;
    border-radius: 50%;
  }
  /* On the pill the ring would vanish into it. */
  .icon-btn:is([aria-pressed="true"], [aria-expanded="true"]):focus-visible {
    outline-offset: 1px;
  }
  .icon-btn:disabled,
  .btn:disabled {
    opacity: 0.45;
    cursor: default;
  }
  svg.icon {
    inline-size: 21px;
    block-size: 21px;
    fill: currentColor;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-block-size: 36px;
    padding: 6px 15px;
    border: 1px solid var(--mp-line);
    border-radius: var(--mp-r-round);
    background: var(--mp-hover);
    font-weight: 600;
  }
  .btn:not(:disabled):hover {
    border-color: var(--mp-field-line);
  }
  .btn:focus-visible {
    border-radius: var(--mp-r-round);
  }
  .btn.primary {
    background: var(--mp-accent);
    color: var(--mp-on-accent);
    border-color: transparent;
  }
  .visually-hidden {
    position: absolute !important;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .muted {
    color: var(--mp-fg-muted);
  }
  .badge {
    display: inline-block;
    padding: 0 7px;
    border-radius: var(--mp-r-round);
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
    background: var(--mp-well);
    color: var(--mp-fg-muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .badge.test {
    background: var(--mp-warn-bg);
    color: var(--mp-warn);
  }
  .badge.unavailable {
    background: var(--mp-error-bg);
    color: var(--mp-error);
  }
  input[type="search"],
  input[type="text"],
  input[type="date"],
  input[type="number"],
  select {
    background: var(--mp-well);
    border: 1px solid var(--mp-field-line);
    border-radius: var(--mp-r-field);
    padding: 6px 11px;
    min-block-size: 36px;
  }
  input::placeholder {
    color: var(--mp-fg-muted);
    opacity: 1;
  }
  /* The list of a select is drawn by the system: it gets opaque colours. */
  option {
    background: var(--mp-tint);
    color: var(--mp-fg);
  }
  input:is([type="range"], [type="checkbox"], [type="radio"]) {
    accent-color: var(--mp-accent);
  }
  input[type="range"] {
    min-block-size: 24px;
  }
  @media (pointer: coarse) {
    input[type="range"] {
      min-block-size: 44px;
    }
  }
  /* The system's colours replace ours, so what is chosen needs one that still differs. */
  @media (forced-colors: active) {
    .icon-btn:is([aria-pressed="true"], [aria-expanded="true"]),
    .btn.primary {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
    .btn,
    .badge {
      border: 1px solid ButtonBorder;
    }
  }
`;

export const sharedStyles: readonly CSSResult[] = [glassStyles, controlStyles];
