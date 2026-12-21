// Modal de renombre de un lienzo. Usa BaseModal (Obsidian) pero delega la
// validación al `CanvasBook`: acá solo se muestra el error inline.

import type { App } from "obsidian";
import type { CanvasBook, CanvasSummary } from "../../application/ports";
import { associateLabel, BaseModal, el } from "../ui/modal";

export class CanvasNameModal extends BaseModal {
  constructor(
    app: App,
    private readonly book: CanvasBook,
    private readonly canvas: CanvasSummary,
  ) {
    super(app);
  }

  protected getTitleText(): string {
    return "Renombrar lienzo";
  }

  protected render(container: HTMLElement): void {
    const form = el("form", "nv-settings-form");
    const row = el("div", "nv-settings-form__row");
    const label = el("label", "nv-settings-form__label", "Nombre del lienzo");
    const input = el("input", "nv-settings-form__input");
    input.type = "text";
    input.value = this.canvas.name;
    input.autocomplete = "off";
    associateLabel(label, input);
    row.append(label, input);

    const error = el("div", "nv-settings-form__error");
    error.setAttribute("role", "alert");
    error.hidden = true;

    const actions = el("div", "nv-settings-form__actions");
    const cancel = el("button", "nv-rename__cancel", "Cancelar");
    cancel.type = "button";
    cancel.addEventListener("click", () => this.close());
    const submit = el("button", "nv-settings-form__save", "Guardar");
    submit.type = "submit";
    actions.append(cancel, submit);

    form.append(row, error, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.save(input.value, error);
    });
    container.appendChild(form);
    input.focus();
    input.select();
  }

  private async save(name: string, error: HTMLElement): Promise<void> {
    try {
      await this.book.rename(this.canvas.id, name);
      this.close();
    } catch (failure) {
      error.textContent = failure instanceof Error ? failure.message : String(failure);
      error.hidden = false;
    }
  }
}
