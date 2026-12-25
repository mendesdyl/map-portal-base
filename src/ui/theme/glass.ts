// The one look of everything that floats on the map. The tokens are in tokens.css.
//
//   .glass  a panel, capsule or card: tinted, blurred, with an edge and a shadow. Each one costs a blur for every
//           frame in which the map moves, so there are few, and never one inside another: a filter inside a
//           filter only sees its parent. Parts of a surface use --mp-well, --mp-hover and --mp-line.
//   .veil   a line of text straight on the map (credits, coordinates): the same tint, denser, without blur.
//   .tip    a tooltip: small, short-lived and opaque.
//
// The look is drawn by ::before. An element with a filter of its own would hold the fixed positions of what is
// inside (menus, tooltips) and clip its own shadow when it scrolls. So two rules for a .glass element:
//   - it does not scroll and does not clip; what scrolls is an element inside it;
//   - it has no opacity, filter, mask or clip-path, and neither has anything round it, not even while it moves in:
//     each of these takes the map away from behind the glass.
import { css } from "lit";

export const glassStyles = css`
  .glass,
  .veil {
    position: relative;
    isolation: isolate;
    border-radius: var(--mp-r-card);
    color: var(--mp-fg);
  }
  .glass::before,
  .veil::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    box-sizing: border-box;
    border: var(--mp-edge-w) solid var(--mp-edge);
    border-radius: inherit;
    pointer-events: none;
  }
  .glass::before {
    background: var(--mp-glass);
    backdrop-filter: var(--mp-glass-filter);
    box-shadow: var(--mp-shadow);
  }
  .veil::before {
    background: var(--mp-veil);
  }
  .tip {
    padding: 5px 11px;
    border: 1px solid var(--mp-tip-edge);
    border-radius: var(--mp-r-tip);
    background: var(--mp-tip-bg);
    color: var(--mp-tip-fg);
    font-size: 12.5px;
    line-height: 1.38;
  }
  @media (forced-colors: active) {
    .glass::before,
    .veil::before,
    .tip {
      border: 1px solid CanvasText;
      background: Canvas;
      backdrop-filter: none;
    }
  }
`;
