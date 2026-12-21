import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ProjectRegistry } from "../../src/domain/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

function openModal(instance: WidgetInstance, onSave: ReturnType<typeof vi.fn>) {
  const modal = new WidgetSettingsModal(
    {} as App,
    instance,
    widgetCatalog.get(instance.type),
    { list: vi.fn(() => []) } as unknown as ProjectRegistry,
    onSave,
    vi.fn(),
  );
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
  modal.onOpen();
  return { content, modal };
}

function titleInput(content: HTMLElement): HTMLInputElement {
  const input = content.querySelector<HTMLInputElement>("[data-nv-widget-title]");
  if (!input) throw new Error("falta el campo de título del widget");
  return input;
}

function save(content: HTMLElement): void {
  content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
}

describe("WidgetSettingsModal (título de la instancia)", () => {
  it("muestra el título actual y lo guarda con el resto de la configuración", () => {
    const onSave = vi.fn();
    const { content, modal } = openModal(
      { id: "tasks-1", type: "tasks", x: 0, y: 0, w: 4, h: 4, title: "Tablero de Vikunja", config: {} },
      onSave,
    );

    expect(titleInput(content).value).toBe("Tablero de Vikunja");
    titleInput(content).value = "Mi tablero";
    save(content);

    expect(onSave).toHaveBeenCalledWith({
      title: "Mi tablero",
      config: expect.objectContaining({ source: "local" }),
    });
    modal.close();
  });

  it("guardar con título vacío lo limpia (se usa el nombre del catálogo)", () => {
    const onSave = vi.fn();
    const { content, modal } = openModal(
      { id: "tasks-1", type: "tasks", x: 0, y: 0, w: 4, h: 4, title: "Tablero viejo", config: {} },
      onSave,
    );

    titleInput(content).value = "   ";
    save(content);

    expect(onSave).toHaveBeenCalledWith({ title: "", config: expect.any(Object) });
    modal.close();
  });

  it("sin título previo el campo queda vacío con el nombre del catálogo como placeholder", () => {
    const { content, modal } = openModal(
      { id: "stats-1", type: "stats", x: 0, y: 0, w: 4, h: 3, config: {} },
      vi.fn(),
    );
    expect(titleInput(content).value).toBe("");
    expect(titleInput(content).placeholder).toBe("Estadísticas");
    modal.close();
  });
});
