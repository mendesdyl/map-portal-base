// The form for the user's own service key: a modal <dialog> (focus trap, Esc). The key goes to
// services/serviceKeys.ts and nowhere else; it is never put back into the field or the page.
import { LitElement, css, html, nothing } from "lit";
import type { ServiceConfig } from "../../core/types";
import { maskKey, type ServiceKeys } from "../../services/serviceKeys";
import type { AppContext } from "../context";
import { icon } from "../icons";
import { sharedStyles } from "../styles";

export class MpKeyDialog extends LitElement {
  static override properties = {
    service: { attribute: false },
    keys: { attribute: false },
    reveal: { state: true },
    error: { state: true },
    notice: { state: true },
  };
  declare service: ServiceConfig;
  declare keys: ServiceKeys;
  declare reveal: boolean;
  declare error: string;
  declare notice: string;
  /** What had focus before the dialog opened. */
  opener: HTMLElement | null = null;
  /** Gets the focus when the opener is gone. */
  mapElement: HTMLElement | null = null;

  constructor() {
    super();
    this.reveal = false;
    this.error = "";
    this.notice = "";
  }

  async show(): Promise<void> {
    await this.updateComplete;
    const d = this.renderRoot.querySelector("dialog");
    if (d && !d.open) d.showModal();
    this.input?.focus();
  }

  private get input() {
    return this.renderRoot.querySelector("input");
  }

  private close = () => {
    this.renderRoot.querySelector("dialog")?.close();
  };

  private closed = () => {
    this.remove();
    // The button that opened this may be gone (the status message is cleared once a key is saved).
    const back = this.opener?.isConnected ? this.opener : this.mapElement;
    back?.focus();
  };

  private save(e: Event): void {
    e.preventDefault();
    const res = this.keys.set(this.service, this.input?.value ?? "");
    this.notice = "";
    if (!res.ok) {
      this.error =
        res.error === "empty"
          ? "Paste your key first."
          : `This does not look like a valid ${this.service.key?.label}. Check that you copied all of it.`;
      this.input?.focus();
      return;
    }
    this.error = "";
    if (res.persisted) return this.close();
    if (this.input) this.input.value = "";
    this.notice =
      "This browser would not save the key (storage is blocked or full). It works until you close this tab.";
  }

  private removeKey(): void {
    const { persisted } = this.keys.remove(this.service.id);
    if (persisted) return this.close();
    this.error = "";
    this.notice =
      "Removed for this tab, but the browser would not change its storage. Clear this site's data to be sure.";
    this.requestUpdate();
  }

  override render() {
    const key = this.service.key;
    if (!key) return nothing;
    const saved = this.keys.get(this.service.id);
    return html`<dialog
      class="glass"
      aria-labelledby="key-title"
      @close=${this.closed}
      @keydown=${(e: KeyboardEvent) => {
        // Typing and Esc stay in here: the app has single-letter shortcuts and closes its drawer on Esc.
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          this.close();
        }
      }}
      @click=${(e: MouseEvent) => {
        if (e.target === e.currentTarget) this.close(); // backdrop
      }}
    >
      <div class="box">
        <header>
          <h2 id="key-title">${this.service.name}: your key</h2>
          <button type="button" class="icon-btn" aria-label="Close" title="Close" @click=${this.close}>
            ${icon("close")}
          </button>
        </header>
        ${key.help ? html`<p>${key.help}</p>` : nothing}
        <p>
          <a href=${key.helpUrl} target="_blank" rel="noopener noreferrer"
            >Get a key<span class="visually-hidden"> (opens in a new tab)</span></a
          >
        </p>
        <form novalidate @submit=${this.save}>
          <label for="key-input">${key.label}</label>
          <div class="row">
            <input
              id="key-input"
              type=${this.reveal ? "text" : "password"}
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              aria-describedby="key-error key-saved key-where"
              aria-invalid=${this.error ? "true" : "false"}
            />
            <button
              type="button"
              class="btn"
              aria-pressed=${this.reveal}
              @click=${() => (this.reveal = !this.reveal)}
            >
              Show key
            </button>
          </div>
          <p id="key-error" class="error" role="alert">${this.error}</p>
          <p id="key-saved" class="muted">
            ${saved ? `Saved: ${maskKey(saved)}. A new key replaces it.` : nothing}
          </p>
          <p id="key-where" class="muted">
            Saved only in this browser on this device. It is sent only to ${key.hosts.join(", ")}. Anyone
            using this browser profile can read it.
          </p>
          <p role="status">${this.notice}</p>
          <div class="actions">
            <button type="submit" class="btn primary">Save</button>
            ${
              saved
                ? html`<button type="button" class="btn" @click=${this.removeKey}>Remove</button>`
                : nothing
            }
            <button type="button" class="btn" @click=${this.close}>Cancel</button>
          </div>
        </form>
      </div>
    </dialog>`;
  }

  static override styles = [
    ...sharedStyles,
    css`
      /* Modal, so in the top layer: this belongs to the window and not to the portal. What is in it scrolls. */
      dialog {
        position: fixed;
        inline-size: min(480px, calc(100vw - 24px));
        max-block-size: calc(100dvh - 24px);
        padding: 0;
        border: 0;
        background: none;
        overflow: visible;
        line-height: 1.5;
      }
      dialog[open] {
        display: flex;
        flex-direction: column;
      }
      dialog::backdrop {
        background: var(--mp-dim);
      }
      /* Fills the dialog, so a click on its padding is not taken for a backdrop click. */
      .box {
        min-block-size: 0;
        overflow: auto;
        padding: 18px 20px 20px;
      }
      header {
        display: flex;
        align-items: start;
        gap: 8px;
      }
      h2 {
        flex: 1;
        margin: 0 0 8px;
        font-size: 18px;
        font-weight: 700;
      }
      p {
        margin: 0 0 8px;
      }
      p:empty {
        margin: 0;
      }
      label {
        display: block;
        font-weight: 600;
        margin-block-end: 4px;
      }
      .row {
        display: flex;
        gap: 8px;
        margin-block-end: 8px;
      }
      input {
        flex: 1;
        min-inline-size: 0;
        min-block-size: 36px;
        padding: 6px 11px;
        background: var(--mp-well);
        border: 1px solid var(--mp-field-line);
        border-radius: var(--mp-r-field);
      }
      .btn[aria-pressed="true"] {
        background: var(--mp-accent-bg);
        border-color: var(--mp-accent-mark);
      }
      .error {
        color: var(--mp-error);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      a {
        color: var(--mp-accent-ink);
      }
      @media (pointer: coarse) {
        .btn,
        input {
          min-block-size: 44px;
        }
        .icon-btn {
          inline-size: 44px;
          block-size: 44px;
        }
      }
    `,
  ];
}

customElements.define("mp-key-dialog", MpKeyDialog);

/** The element that really has focus, looking into shadow roots. */
function focused(): HTMLElement | null {
  let el = document.activeElement as HTMLElement | null;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
  return el;
}

export function openKeyDialog({ keys, map, scope }: AppContext, service: ServiceConfig): void {
  if (scope.signal.aborted) return; // the portal went while this module loaded
  scope.root.querySelector("mp-key-dialog")?.remove();
  const el = document.createElement("mp-key-dialog") as MpKeyDialog;
  el.keys = keys;
  el.service = service;
  el.opener = focused();
  el.mapElement = map.map.getTargetElement() ?? null;
  scope.root.append(el);
  void el.show();
}
