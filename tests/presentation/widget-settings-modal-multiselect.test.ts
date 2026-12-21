import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ProjectRegistry } from "../../src/domain/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

describe("WidgetSettingsModal (campo multiselect)", () => {
  it("renderiza las opciones de metrics, respeta la selección y guarda solo las marcadas", () => {
    const spec = widgetCatalog.get("stats")!;
    const instance: WidgetInstance = {
      id: "stats-1",
      type: "stats",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
      config: { metrics: ["total", "pinned"], extra: "se-preserva" },
    };
    const onSave = vi.fn();
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      onSave,
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    const options = Array.from(
      content.querySelectorAll<HTMLInputElement>(".nv-settings-form__multi-option input"),
    );
    expect(options).toHaveLength(6);
    expect(options.filter((input) => input.checked).map((input) => input.value)).toEqual([
      "total",
      "pinned",
    ]);

    const closed = options.find((input) => input.value === "closed")!;
    closed.checked = true;
    const total = options.find((input) => input.value === "total")!;
    total.checked = false;
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));

    expect(onSave).toHaveBeenCalledWith({
      title: "",
      config: {
        academicBase: "",
        dailyBase: "",
        metrics: ["pinned", "closed"],
        extra: "se-preserva",
      },
    });
    modal.close();
  });

  it("guarda un array vacío si se deselecciona todo", () => {
    const spec = widgetCatalog.get("stats")!;
    const instance: WidgetInstance = {
      id: "stats-2",
      type: "stats",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
      config: { metrics: ["total"] },
    };
    const onSave = vi.fn();
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      onSave,
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    for (const input of Array.from(
      content.querySelectorAll<HTMLInputElement>(".nv-settings-form__multi-option input"),
    )) {
      input.checked = false;
    }
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ config: expect.objectContaining({ metrics: [] }) }),
    );
    modal.close();
  });

  it("usa el default del campo si la config guardada no es un array", () => {
    const spec = widgetCatalog.get("stats")!;
    const instance: WidgetInstance = {
      id: "stats-3",
      type: "stats",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
      config: { metrics: "total" as unknown as string[] },
    };
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      vi.fn(),
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    const checked = Array.from(
      content.querySelectorAll<HTMLInputElement>(".nv-settings-form__multi-option input"),
    ).filter((input) => input.checked);
    expect(checked).toHaveLength(6);
    modal.close();
  });

  it("aplica placeholder y min/max a campos text/number", () => {
    const spec = widgetCatalog.get("tasks")!;
    const instance: WidgetInstance = {
      id: "tasks-1",
      type: "tasks",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: {},
    };
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      vi.fn(),
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    const numberInputs = Array.from(
      content.querySelectorAll<HTMLInputElement>('input[type="number"]'),
    );
    expect(numberInputs[0]?.min).toBe("5");
    expect(numberInputs[0]?.max).toBe("3600");
    modal.close();
  });
});
