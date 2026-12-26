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
  }
  /* Only for what has no shape of its own: a panel that gets the focus keeps its corners. */
  :where(:focus-visible) {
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
    border-color: var(--mp-accent-mark);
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
    border: 1px solid var(--mp-well-line);
    border-radius: 9px;
    font-size: 11px;
    font-weight: 600;
    line-height: 16px;
    background: var(--mp-well);
    color: var(--mp-fg);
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
  /* The arrow is drawn here, as two short lines: the browser's own sits against the edge, whatever the padding. */
  select {
    appearance: none;
    padding-inline-end: 28px;
    background-image:
      linear-gradient(45deg, transparent 36%, currentColor 40% 60%, transparent 64%),
      linear-gradient(-45deg, transparent 36%, currentColor 40% 60%, transparent 64%);
    background-repeat: no-repeat;
    background-position:
      right 15px center,
      right 10px center;
    background-size: 6px 6px;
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
  input[type="range"] {
    accent-color: var(--mp-accent-mark);
    min-block-size: 24px;
  }
  /* Drawn here: the edge that a browser gives them is too weak on dark glass. */
  input:is([type="checkbox"], [type="radio"]) {
    appearance: none;
    display: inline-grid;
    place-content: center;
    flex: none;
    inline-size: 18px;
    block-size: 18px;
    margin: 0;
    border: 1.5px solid var(--mp-field-line);
    border-radius: 5px;
  }
  input[type="radio"] {
    border-radius: 50%;
  }
  input:is([type="checkbox"], [type="radio"]):checked {
    border-color: var(--mp-accent-mark);
    background: var(--mp-accent);
  }
  input:is([type="checkbox"], [type="radio"]):checked::before {
    content: "";
    inline-size: 8px;
    block-size: 8px;
    border-radius: 50%;
    background: var(--mp-on-accent);
  }
  input[type="checkbox"]:checked::before {
    inline-size: 6px;
    block-size: 11px;
    border: solid var(--mp-on-accent);
    border-width: 0 2px 2px 0;
    border-radius: 0;
    background: none;
    transform: translateY(-1px) rotate(45deg);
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
    input:is([type="checkbox"], [type="radio"]) {
      appearance: auto;
    }
    /* Our arrow is a background, and those go. */
    select {
      appearance: auto;
      background-image: none;
    }
  }
`;

export const sharedStyles: readonly CSSResult[] = [glassStyles, controlStyles];
