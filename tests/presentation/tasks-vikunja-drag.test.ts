import { describe, expect, it, vi } from "vitest";
import type { VikunjaGateway } from "../../src/domain/ports";
import {
  DragTracker,
  enableCardDrag,
  enableColumnDrop,
} from "../../src/presentation/widgets/tasks-vikunja-drag";

function fire(element: HTMLElement, type: string): void {
  element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
}

function fakeGateway(): VikunjaGateway {
  return {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => []),
    createProject: vi.fn(async () => ({ id: 1, title: "P", hexColor: null })),
    listBoard: vi.fn(async () => ({ viewId: 8, buckets: [], tasks: [] })),
    moveTask: vi.fn(async () => {}),
    createTask: vi.fn(async () => {
      throw new Error("no implementado en el test");
    }),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
  };
}

describe("DragTracker", () => {
  it("start/end/take/clear", () => {
    const tracker = new DragTracker();
    expect(tracker.take()).toBeNull();
    tracker.start("t-1");
    expect(tracker.take()).toBe("t-1");
    expect(tracker.take()).toBeNull();
    tracker.start("t-2");
    tracker.end();
    expect(tracker.take()).toBeNull();
    tracker.start("t-3");
    tracker.clear();
    expect(tracker.take()).toBeNull();
  });
});

describe("enableCardDrag", () => {
  it("marca dragging y registra el id al arrastrar", () => {
    const tracker = new DragTracker();
    const card = document.createElement("article");
    enableCardDrag(card, "t-42", tracker);
    fire(card, "dragstart");
    expect(card.dataset.dragging).toBe("true");
    fire(card, "dragend");
    expect(card.dataset.dragging).toBeUndefined();
    expect(tracker.take()).toBeNull();
  });
});

describe("enableColumnDrop", () => {
  it("mueve la tarea al soltar en una columna válida y recarga", async () => {
    const tracker = new DragTracker();
    tracker.start("t-7");
    const vikunja = fakeGateway();
    const onSaved = vi.fn();
    const fail = vi.fn();
    const section = document.createElement("section");
    enableColumnDrop(section, tracker, {
      vikunja,
      bucketId: 11,
      viewId: 8,
      projectId: "7",
      writes: true,
      onSaved,
      fail,
    });

    fire(section, "drop");
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(vikunja.moveTask).toHaveBeenCalledWith({
      projectId: "7",
      viewId: 8,
      taskId: "t-7",
      bucketId: 11,
    });
    expect(fail).not.toHaveBeenCalled();
  });

  it("no mueve sin tarea arrastrada ni sin bucket destino", async () => {
    const vikunja = fakeGateway();
    const section = document.createElement("section");
    enableColumnDrop(section, new DragTracker(), {
      vikunja,
      bucketId: undefined,
      viewId: 8,
      projectId: "7",
      writes: true,
      onSaved: vi.fn(),
      fail: vi.fn(),
    });
    fire(section, "drop");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(vikunja.moveTask).not.toHaveBeenCalled();
  });

  it("reporta el fallo de moveTask vía fail", async () => {
    const tracker = new DragTracker();
    tracker.start("t-9");
    const vikunja = fakeGateway();
    vi.mocked(vikunja.moveTask).mockRejectedValueOnce(new Error("sin red"));
    const fail = vi.fn();
    const section = document.createElement("section");
    enableColumnDrop(section, tracker, {
      vikunja,
      bucketId: 10,
      viewId: 8,
      projectId: "7",
      writes: true,
      onSaved: vi.fn(),
      fail,
    });
    fire(section, "drop");
    await vi.waitFor(() => expect(fail).toHaveBeenCalledWith(new Error("sin red"), "No se pudo mover la tarea"));
  });
});
