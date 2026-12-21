import { afterEach, describe, expect, it, vi } from "vitest";
import type { DailyNotes } from "../../src/domain/ports";
import type { WidgetContext } from "../../src/presentation/types";
import { createTodayWidget } from "../../src/presentation/widgets/today";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function makeContext(overrides: Partial<DailyNotes> = {}) {
  const openToday = vi.fn(async (): Promise<void> => {});
  const daily: DailyNotes = {
    todayDay: () => "2026-12-13",
    todayPath: () => "daily/2026-12-13.md",
    ensure: async () => "daily/2026-12-13.md",
    openToday,
    ...overrides,
  };
  const saveConfig = vi.fn(async (): Promise<void> => {});
  const context: WidgetContext = {
    services: { daily } as unknown as WidgetContext["services"],
    instance: {
      id: "today-1",
      type: "today",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
      config: {},
    },
    saveConfig,
  };
  return { context, openToday, saveConfig };
}

describe("TodayWidget", () => {
  it("muestra el botón con la fecha de hoy y no escribe configuración", () => {
    const { context, saveConfig } = makeContext();
    const handle = createTodayWidget(context);
    expect(handle.element.classList.contains("nv-today-widget")).toBe(true);
    expect(handle.element.classList.contains("nv-today")).toBe(false);
    const button = handle.element.querySelector(".nv-today__open");
    expect(button).not.toBeNull();
    expect(button?.textContent).toBe("Abrir nota de hoy · 2026-12-13");
    expect(handle.element.querySelector(".nv-today__error")).toBeNull();
    expect(saveConfig).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("respeta label y showDate del config", () => {
    const { context } = makeContext();
    context.instance.config = { label: "Estudiar ahora", showDate: false };
    const handle = createTodayWidget(context);
    const button = handle.element.querySelector("button.nv-today__open") as HTMLButtonElement;
    expect(button.textContent).toBe("Estudiar ahora");
    expect(handle.element.querySelector(".nv-today__date")).toBeNull();
    handle.dispose();
  });

  it("click en el botón llama a openToday", async () => {
    const { context, openToday } = makeContext();
    const handle = createTodayWidget(context);
    const button = handle.element.querySelector("button.nv-today__open") as HTMLButtonElement;
    button.click();
    await flush();
    expect(openToday).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it("un rechazo de openToday muestra el error inline dentro del accesorio", async () => {
    const { context } = makeContext({
      openToday: vi.fn(async () => {
        throw new Error("No se pudo abrir la nota");
      }),
    });
    const handle = createTodayWidget(context);
    const button = handle.element.querySelector("button.nv-today__open") as HTMLButtonElement;
    button.click();
    await flush();
    const error = handle.element.querySelector(".nv-today__error");
    expect(error).not.toBeNull();
    expect(error?.textContent).toContain("No se pudo abrir la nota");
    handle.dispose();
  });

  it("actualiza la fecha cuando cambia el día y limpia el intervalo al disponer", () => {
    vi.useFakeTimers();
    let day = "2026-12-13";
    const { context } = makeContext({ todayDay: () => day });
    const handle = createTodayWidget(context);
    const date = handle.element.querySelector(".nv-today__date") as HTMLElement;
    expect(date.textContent).toBe("2026-12-13");

    day = "2026-12-14";
    vi.advanceTimersByTime(60_000);
    expect(date.textContent).toBe("2026-12-14");

    handle.dispose();
    day = "2026-12-15";
    vi.advanceTimersByTime(60_000 * 3);
    expect(date.textContent).toBe("2026-12-14");
  });

  it("actualiza la fecha al volver a ser visible y deja de escuchar tras dispose", () => {
    let day = "2026-12-13";
    const { context } = makeContext({ todayDay: () => day });
    const handle = createTodayWidget(context);
    const date = handle.element.querySelector(".nv-today__date") as HTMLElement;

    day = "2026-12-14";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(date.textContent).toBe("2026-12-14");

    handle.dispose();
    day = "2026-12-15";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(date.textContent).toBe("2026-12-14");
  });

  it("dispose quita el DOM y desvincula el listener", () => {
    const { context, openToday } = makeContext();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const handle = createTodayWidget(context);
    host.appendChild(handle.element);
    const button = handle.element.querySelector("button.nv-today__open") as HTMLButtonElement;

    handle.dispose();
    expect(host.contains(handle.element)).toBe(false);
    button.click();
    expect(openToday).not.toHaveBeenCalled();
    expect(() => handle.dispose()).not.toThrow();
    host.remove();
  });
});
