// Styles shared by every shadow root. Design tokens are CSS custom properties on :root (theme.css),
// which inherit into shadow DOM.
import { css } from "lit";

export const sharedStyles = css`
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
  :focus-visible {
    outline: 2px solid var(--mp-focus);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .icon-btn {
    display: inline-grid;
    place-items: center;
    inline-size: 36px;
    block-size: 36px;
    border-radius: 8px;
    color: var(--mp-fg-muted);
  }
  .icon-btn:hover {
    background: var(--mp-hover);
    color: var(--mp-fg);
  }
  .icon-btn[aria-pressed="true"],
  .icon-btn[aria-expanded="true"] {
    background: var(--mp-accent-bg);
    color: var(--mp-accent);
  }
  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  svg.icon {
    inline-size: 20px;
    block-size: 20px;
    fill: currentColor;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 8px;
    background: var(--mp-surface-2);
    border: 1px solid var(--mp-border);
  }
  .btn:hover {
    background: var(--mp-hover);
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
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 18px;
    background: var(--mp-surface-3);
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
    background: var(--mp-surface-2);
    border: 1px solid var(--mp-border);
    border-radius: 8px;
    padding: 6px 10px;
    min-block-size: 36px;
  }
  input[type="range"] {
    accent-color: var(--mp-accent);
    min-block-size: 24px;
  }
  @media (pointer: coarse), (max-width: 640px) {
    input[type="range"] {
      min-block-size: 44px;
    }
  }
`;
