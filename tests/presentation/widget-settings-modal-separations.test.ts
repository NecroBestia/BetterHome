import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ProjectRegistry } from "../../src/domain/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

function openRamosModal(
  config: Record<string, unknown>,
  knownTags: readonly string[] = ["clase", "ejercicios", "ramo/clase"],
) {
  const spec = widgetCatalog.get("ramos")!;
  const instance: WidgetInstance = {
    id: "ramos-1",
    type: "ramos",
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
    [],
    knownTags,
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

function save(content: HTMLElement): void {
  content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
}

function rows(content: HTMLElement): HTMLElement[] {
  return Array.from(content.querySelectorAll<HTMLElement>("[data-nv-separation]"));
}

function labels(content: HTMLElement): string[] {
  return rows(content).map(
    (row) => row.querySelector<HTMLInputElement>("[data-nv-separation-label]")!.value,
  );
}

function tags(content: HTMLElement): string[] {
  return rows(content).map(
    (row) => row.querySelector<HTMLInputElement>("[data-nv-separation-tags]")!.value,
  );
}

describe("WidgetSettingsModal (campo separations de ramos)", () => {
  it("renderiza etiquetas, tags, orden y sugerencias del vault", () => {
    const { content, modal } = openRamosModal({
      separations: [
        { label: "Clases", tags: ["clase"] },
        { label: "Ejercicios", tags: ["ejercicio", "guia"] },
        { label: "Contenido", tags: [] },
      ],
    });

    expect(labels(content)).toEqual(["Clases", "Ejercicios", "Contenido"]);
    expect(tags(content)).toEqual(["clase", "ejercicio, guia", ""]);

    const rowNodes = rows(content);
    expect(rowNodes).toHaveLength(3);
    expect(
      rowNodes[0]!.querySelector<HTMLButtonElement>("[data-nv-separation-up]")!.disabled,
    ).toBe(true);
    expect(
      rowNodes[0]!.querySelector<HTMLButtonElement>("[data-nv-separation-down]")!.disabled,
    ).toBe(false);
    expect(
      rowNodes[2]!.querySelector<HTMLButtonElement>("[data-nv-separation-up]")!.disabled,
    ).toBe(false);
    expect(
      rowNodes[2]!.querySelector<HTMLButtonElement>("[data-nv-separation-down]")!.disabled,
    ).toBe(true);

    const datalist = content.querySelector<HTMLDataListElement>("datalist");
    expect(datalist).not.toBeNull();
    expect(
      Array.from(datalist!.querySelectorAll("option")).map((option) => option.value),
    ).toEqual(["clase", "ejercicios", "ramo/clase"]);
    const tagsInput = rowNodes[0]!.querySelector<HTMLInputElement>("[data-nv-separation-tags]")!;
    expect(tagsInput.getAttribute("list")).toBe(datalist!.id);
    const separationsHost = content.querySelector(".nv-settings-form__separations")!;
    expect(
      separationsHost.querySelector(".nv-settings-form__hint")?.textContent,
    ).toContain("tags");
    modal.close();
  });

  it("agrega, edita, reordena, quita y guarda normalizado conservando el resto del config", () => {
    const { content, onSave } = openRamosModal({ base: "Otra/Academico", scope: "todos" });
    expect(labels(content)).toEqual(["Clases", "Contenido"]);

    content.querySelector<HTMLButtonElement>("[data-nv-separation-add]")!.click();
    expect(labels(content)).toEqual(["Clases", "Contenido", ""]);
    const added = rows(content)[2]!;
    setInput(
      added.querySelector<HTMLInputElement>("[data-nv-separation-label]")!,
      "Ejercicios",
    );
    setInput(
      added.querySelector<HTMLInputElement>("[data-nv-separation-tags]")!,
      " #Ejercicio, ejercicio, guia ",
    );

    rows(content)[2]!.querySelector<HTMLButtonElement>("[data-nv-separation-up]")!.click();
    rows(content)[1]!.querySelector<HTMLButtonElement>("[data-nv-separation-up]")!.click();
    expect(labels(content)).toEqual(["Ejercicios", "Clases", "Contenido"]);

    const contenidoRow = rows(content).find(
      (row) => row.querySelector<HTMLInputElement>("[data-nv-separation-label]")!.value === "Contenido",
    )!;
    contenidoRow.querySelector<HTMLButtonElement>("[data-nv-separation-remove]")!.click();
    expect(labels(content)).toEqual(["Ejercicios", "Clases"]);

    save(content);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          base: "Otra/Academico",
          scope: "todos",
          separations: [
            { label: "Ejercicios", tags: ["ejercicio", "guia"] },
            { label: "Clases", tags: ["clase"] },
          ],
        }),
      }),
    );
  });

  it("valida nombre vacío y lista vacía con error inline sin guardar", () => {
    const { content, onSave, modal } = openRamosModal({
      separations: [{ label: "Clases", tags: ["clase"] }],
    });

    content.querySelector<HTMLButtonElement>("[data-nv-separation-add]")!.click();
    save(content);
    const error = content.querySelector<HTMLElement>(".nv-settings-form__error")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("separación 2");
    expect(error.textContent).toContain("no tiene nombre");
    expect(onSave).not.toHaveBeenCalled();

    rows(content)[0]!.querySelector<HTMLButtonElement>("[data-nv-separation-remove]")!.click();
    rows(content)[0]!.querySelector<HTMLButtonElement>("[data-nv-separation-remove]")!.click();
    expect(content.querySelector(".nv-settings-form__blocks-empty")?.textContent).toBe(
      "Sin separaciones.",
    );
    save(content);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("al menos una separación");
    expect(onSave).not.toHaveBeenCalled();
    modal.close();
  });

  it("muestra el default cuando el config no trae separaciones", () => {
    const { content, modal } = openRamosModal({});
    expect(labels(content)).toEqual(["Clases", "Contenido"]);
    expect(tags(content)).toEqual(["clase", ""]);
    modal.close();
  });
});
