// The grey rounded pill used for date ranges ("2002-09-01 to 2016-12-31", "Latest: 12 Dec 2026").
// Drawn by mp-date-tag, in the layer list and the "On the map" cards. Colours: theme.css --mp-tag-*.
import { css } from "lit";

export const dateTagStyles = css`
  .date-tag {
    display: block;
    inline-size: fit-content;
    max-inline-size: 100%;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--mp-tag-bg);
    color: var(--mp-tag-fg);
    font-size: 11px;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
`;
