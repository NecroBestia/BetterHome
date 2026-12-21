import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ProjectRegistry } from "../../src/domain/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

function openBlocksModal(
  config: Record<string, unknown>,
  folders: readonly string[] = ["X", "Y", "Z"],
) {
  const spec = widgetCatalog.get("blocks")!;
  const instance: WidgetInstance = {
    id: "blocks-1",
    type: "blocks",
    x: 0,
    y: 0,
    w: 6,
    h: 4,
    config,
  };
  const projects = { list: vi.fn(() => []) } as unknown as ProjectRegistry;
  const onSave = vi.fn();
  const modal = new WidgetSettingsModal(
    {} as App,
    instance,
    spec,
    projects,
    onSave,
    vi.fn(),
    folders,
  );
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
  modal.onOpen();
  return { content, onSave, modal };
}

function setInput(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function pickFolder(content: HTMLElement, path: string): void {
  const node = Array.from(content.querySelectorAll<HTMLElement>("[data-nv-folder]")).find(
    (candidate) => candidate.dataset.nvFolder === path,
  );
  if (!node) throw new Error(`falta carpeta ${path} en el picker`);
  node.dispatchEvent(new Event("click", { bubbles: true }));
}

function save(content: HTMLElement): void {
  content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
}

describe("WidgetSettingsModal (campo blocks, picker gráfico)", () => {
  it("muestra las bases como chips con Cambiar y Quitar", () => {
    const { content, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X", "Y"], limit: 2 }],
    });

    expect(content.querySelectorAll(".nv-settings-form__blocks-base")).toHaveLength(2);
    expect(content.querySelectorAll("[data-nv-blocks-change-base]")).toHaveLength(2);
    expect(content.querySelectorAll("[data-nv-blocks-remove-base]")).toHaveLength(2);
    expect(content.querySelector("[data-nv-blocks-pick]")).not.toBeNull();
    modal.close();
  });

  it("muestra cada base como breadcrumb con Nombre y Orden arriba", () => {
    const { content, modal } = openBlocksModal({
      sections: [{ title: "Dibujo", bases: ["02. Areas/Personal/Dibujo"], limit: 5 }],
    });

    const base = content.querySelector(".nv-settings-form__blocks-base")!;
    expect(
      Array.from(base.querySelectorAll(".nv-settings-form__blocks-base-seg")).map(
        (seg) => seg.textContent,
      ),
    ).toEqual(["02. Areas", "Personal", "Dibujo"]);
    // setIcon es no-op en el mock de tests: se verifica el span ancla.
    expect(base.querySelector(".nv-settings-form__blocks-base-icon")).not.toBeNull();
    expect(content.querySelector(".nv-settings-form__blocks-field--title .nv-settings-form__blocks-field-label")!.textContent).toBe("Nombre");
    expect(content.querySelector(".nv-settings-form__blocks-field--limit .nv-settings-form__blocks-field-label")!.textContent).toBe("Orden");
    modal.close();
  });

  it("agrega una carpeta elegida en el picker y la guarda en sections", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector('[data-nv-blocks-pick="0"]')!.dispatchEvent(new Event("click"));
    expect(content.querySelector("[data-nv-folder-picker]")!.hasAttribute("hidden")).toBe(false);
    pickFolder(content, "Y");
    save(content);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      title: "",
      config: {
        sections: [{ title: "Custom", bases: ["X", "Y"], limit: 2 }],
        limit: 5,
        hideEmpty: true,
      },
    });
    modal.close();
  });

  it("no duplica una carpeta ya presente al elegirla de nuevo", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector('[data-nv-blocks-pick="0"]')!.dispatchEvent(new Event("click"));
    pickFolder(content, "X");
    save(content);

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ sections: [{ title: "Custom", bases: ["X"], limit: 2 }] }),
      }),
    );
    modal.close();
  });

  it("cambia una carpeta existente desde el picker", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector('[data-nv-blocks-change-base="0"]')!.dispatchEvent(new Event("click"));
    pickFolder(content, "Z");
    save(content);

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ sections: [{ title: "Custom", bases: ["Z"], limit: 2 }] }),
      }),
    );
    modal.close();
  });

  it("agrega una sección nueva, le elige una carpeta y la guarda", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector("[data-nv-blocks-add-section]")!.dispatchEvent(new Event("click"));
    const sections = content.querySelectorAll(".nv-settings-form__blocks-section");
    setInput(
      sections[1]!.querySelector(".nv-settings-form__blocks-title") as HTMLInputElement,
      "Nueva",
    );
    content.querySelector('[data-nv-blocks-pick="1"]')!.dispatchEvent(new Event("click"));
    pickFolder(content, "Z");
    save(content);

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          sections: [
            { title: "Custom", bases: ["X"], limit: 2 },
            { title: "Nueva", bases: ["Z"], limit: 5 },
          ],
        }),
      }),
    );
    modal.close();
  });

  it("quita una carpeta base y la guarda sin ella", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X", "Y"], limit: 2 }],
    });

    content.querySelector('[data-nv-blocks-remove-base="0"]')!.dispatchEvent(new Event("click"));
    save(content);

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ sections: [{ title: "Custom", bases: ["Y"], limit: 2 }] }),
      }),
    );
    modal.close();
  });

  it("no guarda si una sección queda sin título", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector("[data-nv-blocks-add-section]")!.dispatchEvent(new Event("click"));
    save(content);

    expect(onSave).not.toHaveBeenCalled();
    const error = content.querySelector(".nv-settings-form__error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("no tiene título");
    modal.close();
  });

  it("no guarda si hay títulos de sección repetidos (comparando sin espacios)", () => {
    const { content, onSave, modal } = openBlocksModal({
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
    });

    content.querySelector("[data-nv-blocks-add-section]")!.dispatchEvent(new Event("click"));
    const sections = content.querySelectorAll(".nv-settings-form__blocks-section");
    setInput(
      sections[1]!.querySelector(".nv-settings-form__blocks-title") as HTMLInputElement,
      "  Custom  ",
    );
    save(content);

    expect(onSave).not.toHaveBeenCalled();
    const error = content.querySelector(".nv-settings-form__error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("La sección “Custom” está repetida");
    modal.close();
  });
});
