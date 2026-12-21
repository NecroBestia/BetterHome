import { Modal } from "obsidian";

/** Base común para los modales del plugin. */
export abstract class BaseModal extends Modal {
  protected abstract getTitleText(): string;
  protected abstract render(container: HTMLElement): void;

  onOpen(): void {
    this.modalEl.classList.add("nv-modal-shell");
    this.titleEl.setText(this.getTitleText());
    this.contentEl.empty();
    this.contentEl.classList.add("nv-modal");
    this.render(this.contentEl as HTMLElement);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Elemento con texto y clases, usado por los modales y los settings. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let fieldSequence = 0;

/** Asocia una etiqueta con su control (click en el texto enfoca el input). */
export function associateLabel(label: HTMLLabelElement, control: HTMLElement): void {
  fieldSequence += 1;
  const id = `nv-field-${fieldSequence}`;
  control.id = id;
  label.htmlFor = id;
}
