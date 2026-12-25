// Help: keyboard shortcuts, the site's own text and links (app.json `about`, `links`) and the build.
import { css, html, nothing } from "lit";
import { describeBuild, getBuildInfo, releaseUrl } from "../../core/buildInfo";
import { CwElement } from "../base";
import "./cw-help-extras";

export class CwHelpPanel extends CwElement {
  protected override watches(): boolean {
    return false;
  }

  override render() {
    const app = this.ctx.config.app;
    const build = getBuildInfo();
    return html`
      <cw-help-extras .ctx=${this.ctx}></cw-help-extras>
      <section>
        <h3>Keyboard</h3>
        <dl>
          <dt><kbd>l</kbd></dt>
          <dd>Layers</dd>
          <dt><kbd>a</kbd></dt>
          <dd>Active layers</dd>
          <dt><kbd>b</kbd></dt>
          <dd>Basemaps</dd>
          <dt><kbd>?</kbd></dt>
          <dd>Help</dd>
          <dt><kbd>[</kbd> <kbd>]</kbd></dt>
          <dd>Previous / next date (by the active layers' native step)</dd>
          <dt><kbd>Esc</kbd></dt>
          <dd>Close the panel</dd>
          <dt>Arrows, <kbd>+</kbd> <kbd>-</kbd></dt>
          <dd>Pan and zoom when the map has focus</dd>
        </dl>
      </section>
      <section>
        <h3>About</h3>
        ${app.about ? html`<p>${app.about}</p>` : nothing}
        <ul>
          ${app.links.map((l) => html`<li><a href=${l.url} target="_blank" rel="noopener">${l.name}</a></li>`)}
        </ul>
        <p class="build" data-testid="build-info">
          ${describeBuild(build)}${
            build.channel === "next"
              ? html`. <a href=${releaseUrl(import.meta.env.BASE_URL)}>Open the released site</a>`
              : ""
          }
        </p>
      </section>
    `;
  }

  static override styles = [
    ...CwElement.styles,
    css`
      :host {
        display: block;
        padding: 8px 16px 16px;
        font-size: 14px;
        line-height: 1.5;
      }
      h3 {
        font-size: 13px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--cw-fg-muted);
        margin: 16px 0 8px;
      }
      dl {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 6px 12px;
        margin: 0;
      }
      dd {
        margin: 0;
      }
      kbd {
        font: 12px var(--cw-mono);
        padding: 1px 6px;
        border: 1px solid var(--cw-border);
        border-radius: 4px;
        background: var(--cw-surface-2);
      }
      a {
        color: var(--cw-accent);
      }
      /* Links are at least 24 px tall (44 px on touch screens) so they are easy to hit. */
      li a {
        display: inline-flex;
        align-items: center;
        min-block-size: 24px;
      }
      @media (pointer: coarse), (max-width: 640px) {
        li a {
          min-block-size: 44px;
        }
      }
      .build {
        color: var(--cw-fg-muted);
        font-size: 13px;
      }
    `,
  ];
}

customElements.define("cw-help-panel", CwHelpPanel);
