import { describe, expect, it, vi } from "vitest";
import type { CanvasController } from "../../src/application/ports";
import { DEFAULT_GRID, type WidgetInstance } from "../../src/domain/layout";
import { WidgetFrame } from "../../src/presentation/canvas/widget-frame";

function makeFrame(instance: WidgetInstance): WidgetFrame {
  const canvas = {
    layout: () => ({ grid: DEFAULT_GRID }),
  } as unknown as CanvasController;
  return new WidgetFrame({
    instance,
    definition: undefined,
    services: {} as never,
    canvas,
    getWidth: () => 1200,
    stacked: false,
    onConfigure: vi.fn(),
    onDuplicate: vi.fn(),
    onRemove: vi.fn(),
  });
}

const base: WidgetInstance = { id: "w-1", type: "stats", x: 0, y: 0, w: 6, h: 3, config: {} };

describe("WidgetFrame (apariencia)", () => {
  it("aplica densidad, header oculto y acento como clase y CSS variable", () => {
    const frame = makeFrame({
      ...base,
      appearance: { showHeader: false, density: "compact", accent: "#ff8800" },
    });
    expect(frame.element.classList.contains("nv-widget-frame--compact")).toBe(true);
    expect(frame.element.style.getPropertyValue("--nv-widget-accent")).toBe("#ff8800");
    expect(frame.element.classList.contains("nv-widget-frame--header-hidden")).toBe(true);
    expect(frame.element.querySelector(".nv-widget-frame__title")?.hasAttribute("hidden")).toBe(true);
    expect(frame.element.querySelector(".nv-widget-frame__menu-button")).not.toBeNull();
  });

  it("update() refleja cambios de apariencia sin remontar", () => {
    const frame = makeFrame(base);
    expect(frame.element.classList.contains("nv-widget-frame--compact")).toBe(false);
    frame.update({ ...base, appearance: { density: "compact" } }, false);
    expect(frame.element.classList.contains("nv-widget-frame--compact")).toBe(true);
    expect(frame.element.style.getPropertyValue("--nv-widget-accent")).toBe("");
  });
});
