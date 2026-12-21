import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { AddWidgetModal } from "../../src/presentation/canvas/add-widget-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

function openModal() {
  const onSelect = vi.fn();
  const modal = new AddWidgetModal({} as App, widgetCatalog, onSelect);
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
  modal.onOpen();
  document.body.appendChild(content);
  return { modal, content, onSelect };
}

function search(content: HTMLElement): HTMLInputElement {
  return content.querySelector(".nv-add-widget__search") as HTMLInputElement;
}

function items(content: HTMLElement): HTMLButtonElement[] {
  return Array.from(content.querySelectorAll<HTMLButtonElement>(".nv-add-widget__item"));
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("AddWidgetModal", () => {
  it("muestra el catálogo con buscador, lupa, pie y contador", () => {
    const { content, modal } = openModal();

    expect(content.querySelector(".nv-add-widget__search-icon")).not.toBeNull();
    expect(items(content)).toHaveLength(10);
    expect(content.querySelector(".nv-add-widget__hint")?.textContent).toContain("Enter");
    expect(content.querySelector(".nv-add-widget__count")?.textContent).toBe("10 accesorios");
    modal.close();
  });

  it("filtra por nombre o descripción y actualiza el contador", () => {
    const { content, modal } = openModal();
    const input = search(content);
    input.value = "zzz";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(items(content).filter((item) => !item.hidden)).toHaveLength(0);
    expect(content.querySelector(".nv-add-widget__empty")?.hasAttribute("hidden")).toBe(false);

    input.value = "vikunja";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const visible = items(content).filter((item) => !item.hidden);
    expect(visible).toHaveLength(1);
    expect(content.querySelector(".nv-add-widget__count")?.textContent).toBe("1 de 10");
    expect(content.querySelector(".nv-add-widget__empty")?.hasAttribute("hidden")).toBe(true);
    modal.close();
  });

  it("las flechas recorren los resultados y Enter en el buscador elige el primero", () => {
    const { content, onSelect, modal } = openModal();
    const input = search(content);

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(items(content)[0]);

    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    expect(document.activeElement).toBe(items(content)[1]);

    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
    expect(document.activeElement).toBe(items(content)[0]);

    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(widgetCatalog.list()[0]!.type);
    modal.close();
  });

  it("al hacer clic elige el accesorio", () => {
    const { content, onSelect, modal } = openModal();
    const blocks = items(content).find((item) => item.dataset.type === "blocks")!;
    blocks.click();
    expect(onSelect).toHaveBeenCalledWith("blocks");
    modal.close();
  });
});
