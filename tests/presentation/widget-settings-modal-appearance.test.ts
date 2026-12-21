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

function save(content: HTMLElement): void {
  content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
}

describe("WidgetSettingsModal (apariencia)", () => {
  it("guarda header oculto, densidad compacta, acento e icono", () => {
    const onSave = vi.fn();
    const { content, modal } = openModal(
      { id: "stats-1", type: "stats", x: 0, y: 0, w: 4, h: 3, config: {} },
      onSave,
    );

    (content.querySelector<HTMLInputElement>("[data-nv-appearance-header]")!).checked = false;
    (content.querySelector<HTMLSelectElement>("[data-nv-appearance-density]")!).value = "compact";
    (content.querySelector<HTMLInputElement>("[data-nv-appearance-accent]")!).value = "#ff8800";
    (content.querySelector<HTMLInputElement>("[data-nv-appearance-icon]")!).value = "gauge";
    save(content);

    expect(onSave).toHaveBeenCalledWith({
      title: "",
      appearance: { showHeader: false, density: "compact", accent: "#ff8800", icon: "gauge" },
      config: expect.any(Object),
    });
    modal.close();
  });

  it("valores por defecto limpian la apariencia (undefined)", () => {
    const onSave = vi.fn();
    const { content, modal } = openModal(
      {
        id: "stats-1",
        type: "stats",
        x: 0,
        y: 0,
        w: 4,
        h: 3,
        config: {},
        appearance: { density: "compact", accent: "#ff8800" },
      },
      onSave,
    );

    expect(
      (content.querySelector<HTMLInputElement>("[data-nv-appearance-header]")!).checked,
    ).toBe(true);
    expect((content.querySelector<HTMLSelectElement>("[data-nv-appearance-density]")!).value).toBe(
      "compact",
    );
    expect((content.querySelector<HTMLInputElement>("[data-nv-appearance-accent]")!).value).toBe(
      "#ff8800",
    );
    // Volver a los defaults debe limpiar la apariencia persistida.
    (content.querySelector<HTMLSelectElement>("[data-nv-appearance-density]")!).value = "comfortable";
    (content.querySelector<HTMLInputElement>("[data-nv-appearance-accent]")!).value = "";
    save(content);

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ appearance: undefined }),
    );
    modal.close();
  });

  it("rechaza un acento que no es hex y no guarda", () => {
    const onSave = vi.fn();
    const { content, modal } = openModal(
      { id: "stats-1", type: "stats", x: 0, y: 0, w: 4, h: 3, config: {} },
      onSave,
    );
    (content.querySelector<HTMLInputElement>("[data-nv-appearance-accent]")!).value = "rojo";
    save(content);
    expect(onSave).not.toHaveBeenCalled();
    expect((content.querySelector(".nv-settings-form__error") as HTMLElement).textContent).toContain(
      "acento",
    );
    modal.close();
  });
});
