import { describe, expect, it, vi } from "vitest";
import {
  VikunjaHttpSession,
  type HttpRequest,
  type HttpTransport,
} from "../../src/infrastructure/vikunja/http";
import { VikunjaV1Api } from "../../src/infrastructure/vikunja/v1-api";

function fakeTransport(
  handler: (request: HttpRequest) => {
    status: number;
    json: unknown;
    headers?: Record<string, string>;
  },
) {
  const calls: HttpRequest[] = [];
  const transport: HttpTransport = {
    request: vi.fn(async (request: HttpRequest) => {
      calls.push(request);
      return handler(request);
    }),
  };
  return { transport, calls };
}

const API = "https://vikunja.example.com/api/v1";

function v1ApiWith(transport: HttpTransport) {
  const session = new VikunjaHttpSession({
    settings: () => ({
      vikunja: {
        baseUrl: "https://vikunja.example.com/api/v1",
        apiToken: "token-123",
        cfAccessClientId: "",
        cfAccessClientSecret: "", cacheInVault: true,
      },
    }),
    transport,
  });
  return new VikunjaV1Api(session, API);
}

describe("VikunjaV1Api", () => {
  it("testConnection exige un array JSON en /projects", async () => {
    const ok = fakeTransport(() => ({ status: 200, json: [] }));
    await expect(v1ApiWith(ok.transport).testConnection()).resolves.toBe(true);
    expect(ok.calls[0]!.url).toBe(`${API}/projects`);

    const html = fakeTransport(() => ({ status: 200, json: null }));
    await expect(v1ApiWith(html.transport).testConnection()).resolves.toBe(false);
  });

  it("listProjects lee arrays y pagina con x-pagination-total-pages", async () => {
    const { transport, calls } = fakeTransport((request) => {
      const page = new URL(request.url).searchParams.get("page");
      if (page === "1") {
        return {
          status: 200,
          json: [{ id: 1, title: "Uno", hex_color: "abc" }],
          headers: { "x-pagination-total-pages": "2" },
        };
      }
      return {
        status: 200,
        json: [{ id: 2, title: "Dos", hex_color: "#45ff24" }],
        headers: { "x-pagination-total-pages": "2" },
      };
    });

    expect(await v1ApiWith(transport).listProjects()).toEqual([
      { id: 1, title: "Uno", hexColor: "#aabbcc" },
      { id: 2, title: "Dos", hexColor: "#45ff24" },
    ]);
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects?page=1&per_page=100`,
      `${API}/projects?page=2&per_page=100`,
    ]);
  });

  it("createProject usa PUT /projects y envía hex_color si se indica", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 12, title: "Nuevo", hex_color: "ff8800" },
    }));
    expect(
      await v1ApiWith(transport).createProject({ title: "Nuevo", hexColor: "#ff8800" }),
    ).toEqual({
      id: 12,
      title: "Nuevo",
      hexColor: "#ff8800",
    });
    expect(calls[0]).toMatchObject({
      method: "PUT",
      url: `${API}/projects`,
      body: { title: "Nuevo", hex_color: "ff8800" },
    });
  });

  it("listBuckets obtiene la vista Kanban y todos los buckets", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/projects/7/views")) {
        return {
          status: 200,
          json: [
            { id: 5, view_kind: "list", position: 100 },
            { id: 8, view_kind: "kanban", position: 400 },
          ],
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets?")) {
        return {
          status: 200,
          json: [
            { id: 11, title: "Done", position: 1 },
            { id: 10, title: "Backlog", position: 0 },
          ],
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    expect(await v1ApiWith(transport).listBuckets("7")).toEqual({
      viewId: 8,
      buckets: [
        { id: 10, title: "Backlog", position: 0 },
        { id: 11, title: "Done", position: 1 },
      ],
    });
    expect(calls[0]!.url).toBe(`${API}/projects/7/views`);
    expect(calls[1]!.url).toBe(`${API}/projects/7/views/8/buckets?page=1&per_page=100`);
  });

  it("listBoard usa los buckets con tareas anidadas de la vista Kanban y suma vacíos", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/projects/7/views")) {
        return {
          status: 200,
          json: [{ id: 8, view_kind: "kanban", position: 0 }],
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets?")) {
        return {
          status: 200,
          json: [
            { id: 10, title: "Backlog", position: 0 },
            { id: 12, title: "Vacía", position: 2 },
          ],
        };
      }
      if (request.url.includes("/projects/7/views/8/tasks?")) {
        return {
          status: 200,
          json: [
            {
              id: 10,
              title: "Backlog",
              position: 0,
              tasks: [
                { id: 5, project_id: 7, bucket_id: 10, title: "Tarea", position: 0 },
              ],
            },
          ],
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const board = await v1ApiWith(transport).listBoard("7");
    expect(board.viewId).toBe(8);
    expect(board.buckets).toEqual([
      { id: 10, title: "Backlog", position: 0 },
      { id: 12, title: "Vacía", position: 2 },
    ]);
    expect(board.tasks[0]).toMatchObject({ id: 5, bucket_id: 10 });
    expect(calls.map((call) => call.url)).toContain(
      `${API}/projects/7/views/8/tasks?page=1&per_page=100`,
    );
  });

  it("listBoard sin vista Kanban devuelve las tareas del proyecto", async () => {
    const { transport } = fakeTransport((request) => {
      if (request.url.endsWith("/projects/7/views")) {
        return { status: 200, json: [{ id: 5, view_kind: "list", position: 0 }] };
      }
      return {
        status: 200,
        json: [{ id: 5, project_id: 7, title: "Suelta", position: 0 }],
      };
    });

    const board = await v1ApiWith(transport).listBoard("7");
    expect(board.viewId).toBeNull();
    expect(board.buckets).toEqual([]);
    expect(board.tasks[0]!.title).toBe("Suelta");
  });

  it("moveTask usa POST con task_id/bucket_id/view", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, json: {} }));
    await v1ApiWith(transport).moveTask({
      projectId: "7",
      viewId: 8,
      taskId: "5",
      bucketId: 11,
    });
    expect(calls[0]).toEqual({
      method: "POST",
      url: `${API}/projects/7/views/8/buckets/11/tasks`,
      headers: { Authorization: "Bearer token-123" },
      body: { task_id: 5, bucket_id: 11, project_view_id: 8 },
    });
  });

  const EXISTING_TASK = {
    id: 5,
    project_id: 7,
    bucket_id: 10,
    title: "Vieja",
    description: "Descripción vieja",
    priority: 1,
    done: false,
    due_date: "2026-01-15T12:00:00Z",
  };

  function updateTransport() {
    return fakeTransport((request) => {
      if (request.method === "GET" && request.url.endsWith("/tasks/5")) {
        return { status: 200, json: EXISTING_TASK };
      }
      return { status: 200, json: {} };
    });
  }

  it("updateTask lee la tarea, fusiona el parche y hace POST con el cuerpo completo", async () => {
    const { transport, calls } = updateTransport();
    await v1ApiWith(transport).updateTask("5", {
      title: "Nuevo título",
      description: "Detalle",
      priority: 4,
      dueDate: "2026-12-31",
      done: true,
    });
    expect(calls[0]).toEqual({
      method: "GET",
      url: `${API}/tasks/5`,
      headers: { Authorization: "Bearer token-123" },
    });
    expect(calls[1]).toEqual({
      method: "POST",
      url: `${API}/tasks/5`,
      headers: { Authorization: "Bearer token-123" },
      body: {
        ...EXISTING_TASK,
        title: "Nuevo título",
        description: "Detalle",
        priority: 4,
        done: true,
        due_date: "2026-12-31T12:00:00Z",
      },
    });
  });

  it("updateTask solo con done preserva el resto y dueDate null usa tiempo cero", async () => {
    const { transport, calls } = updateTransport();
    await v1ApiWith(transport).updateTask("5", { done: true });
    expect(calls[1]!.body).toEqual({ ...EXISTING_TASK, done: true });

    await v1ApiWith(transport).updateTask("5", { dueDate: null });
    expect(calls[3]!.body).toEqual({
      ...EXISTING_TASK,
      due_date: "0001-01-01T00:00:00Z",
    });
  });

  it("deleteTask hace DELETE y acepta 200 con cuerpo", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, json: { message: "ok" } }));
    await v1ApiWith(transport).deleteTask("5");
    expect(calls[0]).toMatchObject({ method: "DELETE", url: `${API}/tasks/5` });
  });

  it("createTask hace PUT al proyecto con el draft completo", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 42, project_id: 7, bucket_id: 10, title: "Nueva" },
    }));
    await v1ApiWith(transport).createTask("7", {
      title: "Nueva",
      description: "Con detalle",
      priority: 3,
      dueDate: "2026-11-30",
      bucketId: 10,
    });
    expect(calls[0]).toMatchObject({
      method: "PUT",
      url: `${API}/projects/7/tasks`,
      body: {
        title: "Nueva",
        project_id: 7,
        bucket_id: 10,
        description: "Con detalle",
        priority: 3,
        due_date: "2026-11-30T12:00:00Z",
      },
    });
  });

  it("createBucket hace PUT con project_view_id y position", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 15, title: "Ready", position: 2 },
    }));
    const bucket = await v1ApiWith(transport).createBucket("7", 8, "Ready", 2);
    expect(calls[0]).toEqual({
      method: "PUT",
      url: `${API}/projects/7/views/8/buckets`,
      headers: { Authorization: "Bearer token-123" },
      body: { title: "Ready", project_view_id: 8, position: 2 },
    });
    expect(bucket).toEqual({ id: 15, title: "Ready", position: 2 });
  });
});
