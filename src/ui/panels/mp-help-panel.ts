// Help: keyboard shortcuts, the site's own text and links (app.json `about`, `links`) and the build.
import { css, html, nothing } from "lit";
import { describeBuild, getBuildInfo, releaseUrl } from "../../core/buildInfo";
import { MpElement } from "../base";
import "./mp-display-settings";
import "./mp-help-extras";

export class MpHelpPanel extends MpElement {
  protected override watches(): boolean {
    return false;
  }

  override render() {
    const app = this.ctx.config.app;
    const build = getBuildInfo();
    return html`
      <mp-help-extras .ctx=${this.ctx}></mp-help-extras>
      <section>
        <h3>Display</h3>
        <mp-display-settings .ctx=${this.ctx}></mp-display-settings>
      </section>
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
    ...MpElement.styles,
    css`
      :host {
        display: block;
        padding: 0 18px 18px;
        font-size: 14px;
        line-height: 1.5;
      }
      h3 {
        font-size: 14px;
        font-weight: 700;
        margin: 16px 0 6px;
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
        font: 12px var(--mp-mono);
        padding: 1px 6px;
        border: 1px solid var(--mp-line);
        border-radius: 4px;
        background: var(--mp-well);
      }
      a {
        color: var(--mp-accent-ink);
      }
      /* Links are at least 24 px tall (44 px on touch screens) so they are easy to hit. */
      li a {
        display: inline-flex;
        align-items: center;
        min-block-size: 24px;
      }
      @media (pointer: coarse) {
        li a {
          min-block-size: 44px;
        }
      }
      .build {
        color: var(--mp-fg-muted);
        font-size: 13px;
      }
    `,
  ];
}

customElements.define("mp-help-panel", MpHelpPanel);
