import { afterEach, describe, expect, it, vi } from "vitest";
import type { WidgetServices } from "../../src/application/ports";
import type { VikunjaGateway } from "../../src/domain/ports";
import type { VikunjaProject, VikunjaTask } from "../../src/domain/policies/vikunja";
import type { WidgetInstance } from "../../src/domain/layout";
import type { WidgetContext } from "../../src/presentation/types";
import { createProjectsProgressWidget } from "../../src/presentation/widgets/projects-progress";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 1,
    project_id: 7,
    bucket_id: 10,
    title: "Tarea",
    description: "",
    done: false,
    priority: 2,
    due_date: null,
    created: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    position: 0,
    ...overrides,
  };
}

function makeGateway(overrides: Partial<VikunjaGateway> = {}): VikunjaGateway {
  return {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => [
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
      { id: 9, title: "Inbox", hexColor: null },
    ]),
    createProject: vi.fn(async () => ({ id: 10, title: "Nuevo", hexColor: null })),
    listBoard: vi.fn(async (projectId: string) => ({
      viewId: 8,
      buckets: [],
      tasks:
        projectId === "7"
          ? [
              task({ id: 1, done: true }),
              task({ id: 2, done: false, due_date: "2000-01-01T00:00:00Z" }),
              task({ id: 3, done: false, due_date: "2099-01-01T00:00:00Z" }),
              task({ id: 4, done: true }),
            ]
          : [task({ id: 5, done: true, project_id: 9 })],
    })),
    moveTask: vi.fn(async () => {}),
    createTask: vi.fn(async () => task()),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    ...overrides,
  };
}

function makeContext(
  gateway: VikunjaGateway,
  config: Record<string, unknown> = {},
): { context: WidgetContext; notifierError: ReturnType<typeof vi.fn> } {
  const instance: WidgetInstance = {
    id: "progress-1",
    type: "progress",
    x: 0,
    y: 0,
    w: 6,
    h: 4,
    config,
  };
  const notifierError = vi.fn();
  const context = {
    services: {
      vikunja: gateway,
      workspace: { openFile: vi.fn() },
      notifier: { error: notifierError, info: vi.fn() },
    } as unknown as WidgetServices,
    instance,
    saveConfig: vi.fn(async () => {}),
  } as WidgetContext;
  return { context, notifierError };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("createProjectsProgressWidget", () => {
  it("muestra una tarjeta por proyecto con barra, conteo, próxima fecha y atrasadas", async () => {
    const gateway = makeGateway();
    const { context } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);
    document.body.appendChild(handle.element);
    await flush();

    const cards = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-progress__card"));
    expect(cards.map((card) => card.dataset.nvProject)).toEqual(["7", "9"]);

    const paiep = cards[0]!;
    expect(paiep.querySelector(".nv-progress__name")?.textContent).toBe("PAIEP");
    expect(paiep.querySelector(".nv-progress__percent")?.textContent).toBe("50%");
    expect(paiep.querySelector(".nv-progress__count")?.textContent).toBe("2 de 4 tareas");
    expect(paiep.querySelector(".nv-progress__due")?.textContent).toBe("Próxima: 2000-01-01");
    expect(paiep.querySelector(".nv-progress__overdue")?.textContent).toBe("1 atrasada");
    const bar = paiep.querySelector(".nv-progress__bar") as HTMLElement;
    expect(bar.getAttribute("role")).toBe("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    expect((paiep.querySelector(".nv-progress__fill") as HTMLElement).style.width).toBe("50%");

    const inbox = cards[1]!;
    expect(inbox.querySelector(".nv-progress__percent")?.textContent).toBe("100%");
    expect(inbox.querySelector(".nv-progress__fill")?.getAttribute("data-complete")).toBe("true");
    expect(inbox.querySelector(".nv-progress__due")).toBeNull();
    handle.dispose();
  });

  it("respeta config.limit y no pide tableros de más", async () => {
    const gateway = makeGateway();
    const { context } = makeContext(gateway, { limit: 1 });
    const handle = createProjectsProgressWidget(context);
    await flush();

    expect(handle.element.querySelectorAll(".nv-progress__card")).toHaveLength(1);
    expect(gateway.listBoard).toHaveBeenCalledTimes(1);
    expect(gateway.listBoard).toHaveBeenCalledWith("7");
    handle.dispose();
  });

  it("sin configurar avisa y no llama a la API", async () => {
    const gateway = makeGateway({ configured: vi.fn(() => false) });
    const { context } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);
    await flush();

    expect(handle.element.textContent).toContain("no configurado");
    expect(gateway.listProjects).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("muestra el error sin romper el widget y notifica una vez", async () => {
    const gateway = makeGateway({
      listProjects: vi.fn(async () => {
        throw new Error("token rechazado");
      }),
    });
    const { context, notifierError } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);
    await flush();

    expect(handle.element.textContent).toContain("token rechazado");
    expect(notifierError).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it("una recarga pedida durante una carga en curso se ejecuta al terminar", async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const listProjects = vi.fn(async () => {
      calls += 1;
      if (calls === 1) await gate;
      return [
        { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
        { id: 9, title: "Inbox", hexColor: null },
      ];
    });
    const gateway = makeGateway({ listProjects });
    const { context } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);
    document.body.appendChild(handle.element);
    await flush();
    expect(listProjects).toHaveBeenCalledTimes(1);

    (handle.element.querySelector(".nv-progress__refresh") as HTMLButtonElement).click();
    await flush();
    await flush();
    // La primera carga sigue en curso: la recarga quedó pendiente, no perdida.
    expect(listProjects).toHaveBeenCalledTimes(1);

    releaseFirst();
    await flush();
    await flush();
    await flush();

    expect(listProjects).toHaveBeenCalledTimes(2);
    expect(handle.element.querySelectorAll(".nv-progress__card")).toHaveLength(2);
    handle.dispose();
  });

  it("no notifica errores si el widget se desmontó antes de que rechace la carga", async () => {
    let rejectProjects!: (error: Error) => void;
    const pending = new Promise<VikunjaProject[]>((_resolve, reject) => {
      rejectProjects = reject;
    });
    const listProjects = vi.fn(() => pending);
    const gateway = makeGateway({ listProjects });
    const { context, notifierError } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);

    handle.dispose();
    rejectProjects(new Error("tarde"));
    await flush();
    await flush();

    expect(notifierError).not.toHaveBeenCalled();
  });

  it("Actualizar recarga y dispose limpia", async () => {
    const gateway = makeGateway();
    const { context } = makeContext(gateway);
    const handle = createProjectsProgressWidget(context);
    document.body.appendChild(handle.element);
    await flush();
    expect(gateway.listProjects).toHaveBeenCalledTimes(1);

    (handle.element.querySelector(".nv-progress__refresh") as HTMLButtonElement).click();
    await flush();
    expect(gateway.listProjects).toHaveBeenCalledTimes(2);

    handle.dispose();
    expect(document.body.contains(handle.element)).toBe(false);
  });

  it("ordena por avance, oculta completados y permite ocultar metadatos", async () => {
    const gateway = makeGateway();
    const full = makeContext(gateway, {
      limit: 10,
      sort: "progress",
      hideCompletedProjects: true,
      showCounts: false,
      showNextDue: false,
      showOverdue: false,
    });
    const handle = createProjectsProgressWidget(full.context);
    document.body.appendChild(handle.element);
    await flush();

    const cards = Array.from(
      handle.element.querySelectorAll<HTMLElement>(".nv-progress__card"),
    );
    expect(cards.map((card) => card.dataset.nvProject)).toEqual(["7"]);
    expect(handle.element.querySelector(".nv-progress__meta")).toBeNull();
    expect(handle.element.querySelector(".nv-progress__count")).toBeNull();
    handle.dispose();
  });
});
