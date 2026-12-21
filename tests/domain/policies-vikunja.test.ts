import { describe, expect, it, vi } from "vitest";
import {
  applyPendingOps,
  applyTaskPatch,
  boardFromVikunja,
  enqueuePendingOp,
  normalizeVikunjaBaseUrl,
  normalizeVikunjaColor,
  parseVikunjaBuckets,
  parseVikunjaProjects,
  parseVikunjaServerAddress,
  parseVikunjaTasks,
  priorityFromVikunja,
  projectProgress,
  statusFromBucket,
  vikunjaApiBase,
  type VikunjaTask,
} from "../../src/domain/policies/vikunja";

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 1,
    project_id: 7,
    bucket_id: 10,
    title: "Tarea",
    description: "",
    done: false,
    priority: 3,
    due_date: null,
    created: "2026-01-01T00:00:00Z",
    updated: "2026-01-02T00:00:00Z",
    position: 0,
    ...overrides,
  };
}

describe("parseVikunja*", () => {
  it("parsea proyectos, descartando inválidos", () => {
    expect(
      parseVikunjaProjects([
        { id: 1, title: "PAIEP" },
        { id: "x", title: "Malo" },
        { id: 2, title: "  " },
        null,
      ]),
    ).toEqual([{ id: 1, title: "PAIEP", hexColor: null }]);
    expect(parseVikunjaProjects({})).toEqual([]);
  });

  it("parseVikunjaProjects incluye hexColor validado", () => {
    expect(
      parseVikunjaProjects([
        { id: 1, title: "Con color", hex_color: "#4A90D9" },
        { id: 2, title: "Sin color", hex_color: "" },
        { id: 3, title: "Sin campo" },
        { id: 4, title: "Corto", hex_color: "abc" },
        { id: 5, title: "Invalido", hex_color: "red" },
      ]),
    ).toEqual([
      { id: 1, title: "Con color", hexColor: "#4a90d9" },
      { id: 2, title: "Sin color", hexColor: null },
      { id: 3, title: "Sin campo", hexColor: null },
      { id: 4, title: "Corto", hexColor: "#aabbcc" },
      { id: 5, title: "Invalido", hexColor: null },
    ]);
  });

  it("normalizeVikunjaColor normaliza colores válidos y rechaza el resto", () => {
    expect(normalizeVikunjaColor("#4A90D9")).toBe("#4a90d9");
    expect(normalizeVikunjaColor("45ff24")).toBe("#45ff24");
    expect(normalizeVikunjaColor("abc")).toBe("#aabbcc");
    expect(normalizeVikunjaColor("  #AbC  ")).toBe("#aabbcc");
    expect(normalizeVikunjaColor("")).toBeNull();
    expect(normalizeVikunjaColor("red")).toBeNull();
    expect(normalizeVikunjaColor("#ffff; color: red")).toBeNull();
    expect(normalizeVikunjaColor("#abcd")).toBeNull();
    expect(normalizeVikunjaColor(123)).toBeNull();
    expect(normalizeVikunjaColor(undefined)).toBeNull();
  });

  it("ordena buckets por position", () => {
    expect(
      parseVikunjaBuckets([
        { id: 2, title: "Doing", position: 1 },
        { id: 1, title: "To Do", position: 0 },
      ]),
    ).toEqual([
      { id: 1, title: "To Do", position: 0 },
      { id: 2, title: "Doing", position: 1 },
    ]);
  });

  it("trata la fecha centinela 0001-01-01 como sin fecha", () => {
    const [parsed] = parseVikunjaTasks([
      { id: 1, title: "X", due_date: "0001-01-01T00:00:00Z" },
    ]);
    expect(parsed!.due_date).toBeNull();
  });

  it("parsea tareas con defaults seguros", () => {
    const [parsed] = parseVikunjaTasks([
      { id: 9, title: "X", priority: 5, due_date: "2026-02-01T00:00:00Z" },
    ]);
    expect(parsed).toMatchObject({
      id: 9,
      project_id: 0,
      bucket_id: null,
      title: "X",
      done: false,
      priority: 5,
      due_date: "2026-02-01T00:00:00Z",
      position: 0,
    });
  });
});

describe("statusFromBucket / priorityFromVikunja", () => {
  it("done manda sobre el bucket", () => {
    expect(statusFromBucket("To Do", true)).toBe("Done");
  });
  it("mapea títulos habituales de buckets", () => {
    expect(statusFromBucket("To Do", false)).toBe("To do");
    expect(statusFromBucket("In Progress", false)).toBe("Doing");
    expect(statusFromBucket("En curso", false)).toBe("Doing");
    expect(statusFromBucket("Ready", false)).toBe("Ready");
    expect(statusFromBucket("Review", false)).toBe("Ready");
    expect(statusFromBucket("Completed", false)).toBe("Done");
    expect(statusFromBucket("Backlog", false)).toBe("To do");
  });
  it("no confunde títulos negados o incompletos con Done", () => {
    const incompleteTitles = [
      "Por completar",
      "Sin completar",
      "Incompleto",
      "Incompleta",
      "Incomplete",
      "Not done",
      "Not completed",
      "No completado",
      "Sin terminar",
      "Por terminar",
      "Por hacer",
      "Unfinished",
      "Undone",
    ];
    for (const title of incompleteTitles) {
      expect(statusFromBucket(title, false), title).toBe("To do");
    }
  });
  it("reconoce títulos estándar de completado", () => {
    const doneTitles = [
      "Done",
      "Completed",
      "Complete",
      "Finished",
      "Terminated",
      "Completado",
      "Completada",
      "Terminado",
      "Terminada",
      "Hecha",
      "Hecho",
      "Realizada",
    ];
    for (const title of doneTitles) {
      expect(statusFromBucket(title, false), title).toBe("Done");
    }
  });
  it("no matchea 'complet' dentro de palabras no relacionadas", () => {
    expect(statusFromBucket("Complementos", false)).toBe("To do");
    expect(statusFromBucket("Completamente aparte", false)).toBe("To do");
  });
  it("mapea prioridades 0-5", () => {
    expect(priorityFromVikunja(0)).toBe("low");
    expect(priorityFromVikunja(2)).toBe("medium");
    expect(priorityFromVikunja(5)).toBe("high");
  });
});

describe("boardFromVikunja", () => {
  it("agrupa por bucket, ordena filas y mapea fechas", () => {
    const buckets = parseVikunjaBuckets([
      { id: 10, title: "To Do", position: 0 },
      { id: 11, title: "Done", position: 1 },
    ]);
    const tasks = parseVikunjaTasks([
      task({ id: 2, bucket_id: 10, title: "Segunda", position: 1, due_date: "2026-03-01T10:00:00Z" }),
      task({ id: 1, bucket_id: 10, title: "Primera", position: 0, priority: 5 }),
      task({ id: 3, bucket_id: 11, title: "Hecha", position: 0, done: true }),
      task({ id: 4, bucket_id: 99, title: "Huérfana", position: 0 }),
    ]);

    const board = boardFromVikunja(buckets, tasks);

    expect(board.map((column) => [column.label, column.rows.map((row) => row.title)])).toEqual([
      ["To Do", ["Primera", "Segunda"]],
      ["Done", ["Hecha"]],
      ["Sin columna", ["Huérfana"]],
    ]);
    expect(board[0]!.rows[0]).toMatchObject({
      task_id: "1",
      project_id: "7",
      task_status: "To do",
      priority: "high",
      deadline: null,
      completed: null,
    });
    expect(board[0]!.rows[1]!.deadline).toBe("2026-03-01");
    expect(board[1]!.rows[0]).toMatchObject({ task_status: "Done", completed: "2026-01-02" });
  });
});

describe("projectProgress", () => {
  it("calcula total, hechas, porcentaje, atrasadas y próxima fecha", () => {
    const tasks = [
      task({ id: 1, done: true, due_date: "2026-01-01T00:00:00Z" }),
      task({ id: 2, done: false, due_date: "2026-12-10T00:00:00Z" }),
      task({ id: 3, done: false, due_date: "2026-12-25T00:00:00Z" }),
      task({ id: 4, done: false, due_date: "2026-12-30T00:00:00Z" }),
      task({ id: 5, done: false, due_date: null }),
      task({ id: 6, done: false, due_date: "0001-01-01T00:00:00Z" }),
    ];

    expect(projectProgress(tasks, "2026-12-20")).toEqual({
      total: 6,
      done: 1,
      percent: 17,
      overdue: 1,
      nextDue: "2026-12-10",
    });
  });

  it("sin tareas devuelve ceros y sin próxima fecha", () => {
    expect(projectProgress([], "2026-12-20")).toEqual({
      total: 0,
      done: 0,
      percent: 0,
      overdue: 0,
      nextDue: null,
    });
  });

  it("todas hechas da 100% y no cuenta vencidas", () => {
    const tasks = [task({ id: 1, done: true, due_date: "2026-01-01T00:00:00Z" })];
    expect(projectProgress(tasks, "2026-12-20")).toEqual({
      total: 1,
      done: 1,
      percent: 100,
      overdue: 0,
      nextDue: null,
    });
  });

  it("usa la fecha local del calendario cuando no se pasa today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 23, 30, 0));
    try {
      const tasks = [
        task({ id: 1, done: false, due_date: "2026-12-19T12:00:00Z" }),
        task({ id: 2, done: false, due_date: "2026-12-20T12:00:00Z" }),
        task({ id: 3, done: false, due_date: "2026-12-21T12:00:00Z" }),
      ];
      const progress = projectProgress(tasks);
      expect(progress.overdue).toBe(1);
      expect(progress.nextDue).toBe("2026-12-19");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("cola offline (pending ops)", () => {
  it("coalesce updates y moves del mismo recurso y respeta creates temporales", () => {
    let ops = enqueuePendingOp([], {
      id: "u1",
      projectId: 1,
      type: "update",
      taskId: 5,
      patch: { title: "A" },
    });
    ops = enqueuePendingOp(ops, {
      id: "u2",
      projectId: 1,
      type: "update",
      taskId: 5,
      patch: { priority: 4 },
    });
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ type: "update", patch: { title: "A", priority: 4 } });

    let created = enqueuePendingOp([], {
      id: "c1",
      projectId: 1,
      type: "create",
      tempId: -1,
      draft: { title: "Nueva", bucketId: 10 },
    });
    created = enqueuePendingOp(created, {
      id: "u3",
      projectId: 1,
      type: "update",
      taskId: -1,
      patch: { title: "Editada" },
    });
    created = enqueuePendingOp(created, {
      id: "m1",
      projectId: 1,
      type: "move",
      taskId: -1,
      viewId: 8,
      bucketId: 11,
    });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      type: "create",
      draft: { title: "Editada", bucketId: 11 },
    });
  });

  it("aplica patch, move, delete y create sobre las tareas locales", () => {
    const base = [task({ id: 1, title: "A" }), task({ id: 2, title: "B" })];
    const ops = [
      { id: "u", projectId: 7, type: "update", taskId: 1, patch: { title: "A2", done: true, dueDate: "2026-12-31" } },
      { id: "m", projectId: 7, type: "move", taskId: 2, viewId: 8, bucketId: 11 },
      { id: "c", projectId: 7, type: "create", tempId: -1, draft: { title: "C", bucketId: 10, priority: 3 } },
      { id: "d", projectId: 7, type: "delete", taskId: 2 },
    ] as const;

    const result = applyPendingOps(base, ops);
    expect(result.map((t) => [t.id, t.title])).toEqual([
      [1, "A2"],
      [-1, "C"],
    ]);
    expect(result[0]).toMatchObject({ done: true, due_date: "2026-12-31T12:00:00Z" });
    expect(result[1]).toMatchObject({ bucket_id: 10, priority: 3, project_id: 7 });
    expect(applyTaskPatch(task({ id: 3 }), { dueDate: null }).due_date).toBeNull();
    expect(applyTaskPatch(task({ id: 3 }), { dueDate: "2026-12-31" }).due_date).toBe(
      "2026-12-31T12:00:00Z",
    );
  });

  it("conserva el orden de creación de varios creates pendientes", () => {
    const ops = [
      { id: "c1", projectId: 7, type: "create", tempId: -1, draft: { title: "Primera", bucketId: 10 } },
      { id: "c2", projectId: 7, type: "create", tempId: -2, draft: { title: "Segunda", bucketId: 10 } },
    ] as const;
    const result = applyPendingOps([task({ id: 1, position: 5 })], ops);
    const sorted = [...result].sort((a, b) => a.position - b.position || a.id - b.id);
    expect(sorted.map((t) => t.title)).toEqual(["Tarea", "Primera", "Segunda"]);
    const first = result.find((t) => t.id === -1)!;
    const second = result.find((t) => t.id === -2)!;
    expect(first.position).toBeGreaterThan(5);
    expect(first.position).toBeLessThan(second.position);
  });

  it("no fusiona ni muta creates bloqueadas al encolar update/move/delete", () => {
    const created = enqueuePendingOp([], {
      id: "c1",
      projectId: 1,
      type: "create",
      tempId: -1,
      draft: { title: "Nueva", bucketId: 10 },
    });
    const locked = new Set(["c1"]);

    const afterUpdate = enqueuePendingOp(
      created,
      { id: "u1", projectId: 1, type: "update", taskId: -1, patch: { title: "Editada" } },
      locked,
    );
    expect(afterUpdate).toHaveLength(2);
    expect(afterUpdate[0]).toBe(created[0]);
    expect(afterUpdate[0]).toMatchObject({ type: "create", draft: { title: "Nueva" } });
    expect(afterUpdate[1]).toMatchObject({
      type: "update",
      taskId: -1,
      patch: { title: "Editada" },
    });

    const afterMove = enqueuePendingOp(
      created,
      { id: "m1", projectId: 1, type: "move", taskId: -1, viewId: 8, bucketId: 11 },
      locked,
    );
    expect(afterMove).toHaveLength(2);
    expect(afterMove[0]).toBe(created[0]);
    expect(afterMove[0]).toMatchObject({ type: "create", draft: { bucketId: 10 } });
    expect(afterMove[1]).toMatchObject({ type: "move", taskId: -1, bucketId: 11 });

    const afterDelete = enqueuePendingOp(
      created,
      { id: "d1", projectId: 1, type: "delete", taskId: -1 },
      locked,
    );
    expect(afterDelete).toHaveLength(2);
    expect(afterDelete[0]).toBe(created[0]);
    expect(afterDelete[1]).toMatchObject({ type: "delete", taskId: -1 });
  });

  it("no fusiona ni elimina updates/moves bloqueados", () => {
    const updates = enqueuePendingOp([], {
      id: "u1",
      projectId: 1,
      type: "update",
      taskId: 5,
      patch: { title: "A" },
    });
    const lockedUpdate = new Set(["u1"]);
    const appendedUpdate = enqueuePendingOp(
      updates,
      { id: "u2", projectId: 1, type: "update", taskId: 5, patch: { priority: 4 } },
      lockedUpdate,
    );
    expect(appendedUpdate).toHaveLength(2);
    expect(appendedUpdate[0]).toBe(updates[0]);
    expect(appendedUpdate[0]).toMatchObject({ type: "update", patch: { title: "A" } });
    expect(appendedUpdate[1]).toMatchObject({
      type: "update",
      taskId: 5,
      patch: { priority: 4 },
    });

    const afterDelete = enqueuePendingOp(
      updates,
      { id: "d1", projectId: 1, type: "delete", taskId: 5 },
      lockedUpdate,
    );
    expect(afterDelete).toHaveLength(2);
    expect(afterDelete[0]).toBe(updates[0]);
    expect(afterDelete[1]).toMatchObject({ type: "delete", taskId: 5 });

    const moves = enqueuePendingOp([], {
      id: "m1",
      projectId: 1,
      type: "move",
      taskId: 5,
      viewId: 8,
      bucketId: 11,
    });
    const lockedMove = new Set(["m1"]);
    const appendedMove = enqueuePendingOp(
      moves,
      { id: "m2", projectId: 1, type: "move", taskId: 5, viewId: 8, bucketId: 12 },
      lockedMove,
    );
    expect(appendedMove).toHaveLength(2);
    expect(appendedMove[0]).toBe(moves[0]);
    expect(appendedMove[0]).toMatchObject({ type: "move", bucketId: 11 });
    expect(appendedMove[1]).toMatchObject({ type: "move", bucketId: 12 });
  });
});

describe("normalizeVikunjaBaseUrl / parseVikunjaServerAddress", () => {
  it("respeta la URL y su versión, solo quita espacios y slashes finales", () => {
    expect(normalizeVikunjaBaseUrl("https://vikunja.example.com/")).toBe(
      "https://vikunja.example.com",
    );
    expect(normalizeVikunjaBaseUrl("https://vikunja.example.com/api/v1/")).toBe(
      "https://vikunja.example.com/api/v1",
    );
    expect(normalizeVikunjaBaseUrl("https://vikunja.example.com/api/v2/")).toBe(
      "https://vikunja.example.com/api/v2",
    );
    expect(normalizeVikunjaBaseUrl("https://vikunja.example.com/api/v4/")).toBe(
      "https://vikunja.example.com/api/v4",
    );
    expect(normalizeVikunjaBaseUrl("  ")).toBe("");
  });

  it("separa origen y versión explícita (/api/v1, /api/v2, /api/v4…)", () => {
    expect(parseVikunjaServerAddress("https://vikunja.example.com/")).toEqual({
      originPath: "https://vikunja.example.com",
      version: null,
    });
    expect(parseVikunjaServerAddress("https://vikunja.example.com/api/v1/")).toEqual({
      originPath: "https://vikunja.example.com",
      version: 1,
    });
    expect(parseVikunjaServerAddress("https://vikunja.example.com/sub/api/v4")).toEqual({
      originPath: "https://vikunja.example.com/sub",
      version: 4,
    });
    expect(parseVikunjaServerAddress("  ")).toBeNull();
    expect(parseVikunjaServerAddress("/api/v2")).toBeNull();
  });

  it("rechaza http:// remoto y URL sin esquema; permite https:// y http:// solo en loopback", () => {
    // http:// remoto: el token y los headers CF Access irían en claro.
    expect(parseVikunjaServerAddress("http://vikunja.example.com")).toBeNull();
    expect(parseVikunjaServerAddress("http://vikunja.example.com/api/v2")).toBeNull();
    expect(parseVikunjaServerAddress("HTTP://vikunja.example.com")).toBeNull();
    // Red privada: también en claro; no basta con no ser pública.
    expect(parseVikunjaServerAddress("http://192.168.1.10:8080")).toBeNull();
    expect(parseVikunjaServerAddress("http://10.0.0.5")).toBeNull();
    // Sufijos que imitan loopback sin serlo.
    expect(parseVikunjaServerAddress("http://localhost.evil.com")).toBeNull();
    expect(parseVikunjaServerAddress("http://127.0.0.1.evil.com")).toBeNull();
    // Sin esquema u otros esquemas: no son URLs absolutas http(s).
    expect(parseVikunjaServerAddress("vikunja.example.com")).toBeNull();
    expect(parseVikunjaServerAddress("vikunja.example.com/api/v2")).toBeNull();
    expect(parseVikunjaServerAddress("ftp://vikunja.example.com")).toBeNull();
    expect(parseVikunjaServerAddress("https://")).toBeNull();
    // https:// remoto sí es válido.
    expect(parseVikunjaServerAddress("https://vikunja.example.com/api/v1")).toEqual({
      originPath: "https://vikunja.example.com",
      version: 1,
    });
    // http:// en loopback (self-hosted local) sí es válido, con puerto y versión.
    expect(parseVikunjaServerAddress("http://localhost:8080")).toEqual({
      originPath: "http://localhost:8080",
      version: null,
    });
    expect(parseVikunjaServerAddress("http://127.0.0.1:8080/api/v1")).toEqual({
      originPath: "http://127.0.0.1:8080",
      version: 1,
    });
    expect(parseVikunjaServerAddress("http://[::1]:8080")).toEqual({
      originPath: "http://[::1]:8080",
      version: null,
    });
  });

  it("vikunjaApiBase arma la base de una versión concreta", () => {
    expect(vikunjaApiBase("https://vikunja.example.com/", 2)).toBe(
      "https://vikunja.example.com/api/v2",
    );
    expect(vikunjaApiBase("https://vikunja.example.com/sub", 5)).toBe(
      "https://vikunja.example.com/sub/api/v5",
    );
  });
});
