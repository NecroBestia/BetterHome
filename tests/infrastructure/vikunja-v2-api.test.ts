import { describe, expect, it, vi } from "vitest";
import {
  VikunjaHttpSession,
  type HttpRequest,
  type HttpTransport,
} from "../../src/infrastructure/vikunja/http";
import { VikunjaV2Api } from "../../src/infrastructure/vikunja/v2-api";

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

const API = "https://vikunja.example.com/api/v2";

function v2ApiWith(
  transport: HttpTransport,
  settings: {
    baseUrl?: string;
    apiToken?: string;
    cfAccessClientId?: string;
    cfAccessClientSecret?: string;
  } = {},
) {
  const session = new VikunjaHttpSession({
    settings: () => ({
      vikunja: {
        baseUrl: settings.baseUrl ?? "https://vikunja.example.com",
        apiToken: settings.apiToken ?? "token-123",
        cfAccessClientId: settings.cfAccessClientId ?? "",
        cfAccessClientSecret: settings.cfAccessClientSecret ?? "", cacheInVault: true,
      },
    }),
    transport,
  });
  return new VikunjaV2Api(session, API);
}

describe("VikunjaV2Api", () => {
  it("testConnection usa /projects con el envelope v2 y exige JSON", async () => {
    const ok = fakeTransport(() => ({ status: 200, json: { items: [], total: 0 } }));
    await expect(v2ApiWith(ok.transport).testConnection()).resolves.toBe(true);
    expect(ok.calls[0]!.url).toBe(`${API}/projects?page=1&per_page=1`);

    const html = fakeTransport(() => ({ status: 200, json: null }));
    await expect(v2ApiWith(html.transport).testConnection()).resolves.toBe(false);

    const unauthorized = fakeTransport(() => ({ status: 401, json: { message: "bad token" } }));
    await expect(v2ApiWith(unauthorized.transport).testConnection()).resolves.toBe(false);
  });

  it("listProjects llama /projects con Bearer, desarrolla items y parsea", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 200,
      json: {
        items: [{ id: 1, title: "PAIEP", hex_color: "#4A90D9" }],
        total: 1,
        total_pages: 1,
      },
    }));

    expect(await v2ApiWith(transport).listProjects()).toEqual([
      { id: 1, title: "PAIEP", hexColor: "#4a90d9" },
    ]);
    expect(calls[0]).toEqual({
      method: "GET",
      url: `${API}/projects?page=1&per_page=100`,
      headers: { Authorization: "Bearer token-123" },
    });
  });

  it("listProjects pagina usando total_pages del cuerpo", async () => {
    const { transport, calls } = fakeTransport((request) => {
      const page = new URL(request.url).searchParams.get("page");
      if (page === "1") {
        return {
          status: 200,
          json: {
            items: [{ id: 1, title: "Uno", hex_color: "abc" }],
            total_pages: 2,
          },
        };
      }
      return {
        status: 200,
        json: {
          items: [{ id: 2, title: "Dos", hex_color: "45ff24" }],
          total_pages: 2,
        },
      };
    });

    expect(await v2ApiWith(transport).listProjects()).toEqual([
      { id: 1, title: "Uno", hexColor: "#aabbcc" },
      { id: 2, title: "Dos", hexColor: "#45ff24" },
    ]);
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects?page=1&per_page=100`,
      `${API}/projects?page=2&per_page=100`,
    ]);
  });

  it("listProjects usa total como fallback y corta en página corta", async () => {
    const { transport, calls } = fakeTransport((request) => {
      const page = new URL(request.url).searchParams.get("page");
      if (page === "1") {
        return { status: 200, json: { items: [{ id: 1, title: "Uno" }], total: 2 } };
      }
      return { status: 200, json: { items: [{ id: 2, title: "Dos" }], total: 2 } };
    });

    expect(await v2ApiWith(transport).listProjects()).toHaveLength(2);
    expect(calls).toHaveLength(2);

    const short = fakeTransport(() => ({
      status: 200,
      json: { items: [{ id: 1, title: "Uno" }] },
    }));
    expect(await v2ApiWith(short.transport).listProjects()).toEqual([
      { id: 1, title: "Uno", hexColor: null },
    ]);
    expect(short.calls).toHaveLength(1);
  });

  it("createProject hace POST /projects y devuelve el proyecto parseado", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 12, title: "Nuevo proyecto", hex_color: "45ff24" },
    }));

    const project = await v2ApiWith(transport).createProject({
      title: "Nuevo proyecto",
      description: "Detalle",
    });

    expect(calls[0]).toMatchObject({
      method: "POST",
      url: `${API}/projects`,
      body: { title: "Nuevo proyecto", description: "Detalle" },
    });
    expect(project).toEqual({ id: 12, title: "Nuevo proyecto", hexColor: "#45ff24" });
  });

  it("createProject sin hex_color devuelve hexColor null", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 13, title: "Sin color" },
    }));

    expect(await v2ApiWith(transport).createProject({ title: "Sin color" })).toEqual({
      id: 13,
      title: "Sin color",
      hexColor: null,
    });
    expect(calls[0]!.body).toEqual({ title: "Sin color" });
  });

  it("createProject con hexColor envía hex_color sin # y devuelve el color normalizado", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 14, title: "Colorido", hex_color: "ff8800" },
    }));

    const project = await v2ApiWith(transport).createProject({
      title: "Colorido",
      hexColor: "#FF8800",
    });

    expect(calls[0]!.body).toEqual({ title: "Colorido", hex_color: "ff8800" });
    expect(project).toEqual({ id: 14, title: "Colorido", hexColor: "#ff8800" });
  });

  it("listBuckets obtiene la vista Kanban y TODOS los buckets (incluidos vacíos)", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: {
            items: [
              { id: 5, view_kind: "list", position: 100 },
              { id: 8, view_kind: "kanban", position: 400 },
            ],
            total_pages: 1,
          },
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets?")) {
        return {
          status: 200,
          json: {
            items: [
              { id: 11, title: "Done", position: 1 },
              { id: 10, title: "Backlog", position: 0 },
              { id: 12, title: "Vacía", position: 2 },
            ],
            total_pages: 1,
          },
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    expect(await v2ApiWith(transport).listBuckets("7")).toEqual({
      viewId: 8,
      buckets: [
        { id: 10, title: "Backlog", position: 0 },
        { id: 11, title: "Done", position: 1 },
        { id: 12, title: "Vacía", position: 2 },
      ],
    });
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects/7/views?page=1&per_page=100`,
      `${API}/projects/7/views/8/buckets?page=1&per_page=100`,
    ]);
  });

  it("listBoard lee views y buckets/tasks v2 con tareas anidadas", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: {
            items: [
              { id: 5, view_kind: "list", position: 100 },
              { id: 8, view_kind: "kanban", position: 400 },
            ],
            total_pages: 1,
          },
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets/tasks?")) {
        return {
          status: 200,
          json: {
            items: [
              {
                id: 10,
                title: "Backlog",
                position: 0,
                tasks: [
                  { id: 5, project_id: 7, bucket_id: 10, title: "Tarea", position: 0 },
                ],
              },
              { id: 11, title: "Done", position: 1, tasks: null },
            ],
            total: 2,
          },
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const board = await v2ApiWith(transport).listBoard("7");

    expect(board.viewId).toBe(8);
    expect(board.buckets).toEqual([
      { id: 10, title: "Backlog", position: 0 },
      { id: 11, title: "Done", position: 1 },
    ]);
    expect(board.tasks).toHaveLength(1);
    expect(board.tasks[0]).toMatchObject({ id: 5, bucket_id: 10, title: "Tarea" });
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects/7/views?page=1&per_page=100`,
      `${API}/projects/7/views/8/buckets/tasks?page=1&per_page=100`,
    ]);
  });

  it("listBoard cae a tasks?expand=buckets y suma los buckets vacíos del catálogo", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: {
            items: [{ id: 8, view_kind: "kanban", position: 0 }],
            total_pages: 1,
          },
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets/tasks?")) {
        return {
          status: 401,
          json: { code: 11, message: "missing, malformed, expired or otherwise invalid token provided" },
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets?")) {
        return {
          status: 200,
          json: {
            items: [
              { id: 10, title: "Backlog", position: 0 },
              { id: 12, title: "Vacía", position: 2 },
            ],
            total_pages: 1,
          },
        };
      }
      if (request.url.includes("/projects/7/tasks?")) {
        expect(request.url).toBe(
          `${API}/projects/7/tasks?expand=buckets&page=1&per_page=100`,
        );
        return {
          status: 200,
          json: {
            items: [
              {
                id: 5,
                project_id: 7,
                title: "Con bucket",
                bucket_id: 0,
                buckets: [
                  { id: 10, title: "Backlog", project_view_id: 8, position: 0 },
                  { id: 99, title: "Otra vista", project_view_id: 9, position: 0 },
                ],
              },
              { id: 6, project_id: 7, title: "Sin bucket", bucket_id: 0 },
            ],
            total_pages: 1,
          },
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const board = await v2ApiWith(transport).listBoard("7");

    expect(board.viewId).toBe(8);
    expect(board.buckets).toEqual([
      { id: 10, title: "Backlog", position: 0 },
      { id: 12, title: "Vacía", position: 2 },
    ]);
    expect(board.tasks.map((task) => [task.id, task.bucket_id])).toEqual([
      [5, 10],
      [6, null],
    ]);
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects/7/views?page=1&per_page=100`,
      `${API}/projects/7/views/8/buckets/tasks?page=1&per_page=100`,
      `${API}/projects/7/tasks?expand=buckets&page=1&per_page=100`,
      `${API}/projects/7/views?page=1&per_page=100`,
      `${API}/projects/7/views/8/buckets?page=1&per_page=100`,
    ]);
  });

  it("listBoard sin vista Kanban devuelve las tareas del proyecto y viewId null", async () => {
    const { transport } = fakeTransport((request) => {
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: { items: [{ id: 5, view_kind: "list", position: 0 }], total_pages: 1 },
        };
      }
      return {
        status: 200,
        json: {
          items: [{ id: 5, project_id: 7, title: "Suelta", position: 0 }],
          total_pages: 1,
        },
      };
    });

    const board = await v2ApiWith(transport).listBoard("7");
    expect(board.viewId).toBeNull();
    expect(board.buckets).toEqual([]);
    expect(board.tasks[0]!.title).toBe("Suelta");
  });

  it("listBoard pagina también las tareas del proyecto sin vista Kanban", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: { items: [{ id: 5, view_kind: "list", position: 0 }], total_pages: 1 },
        };
      }
      if (new URL(request.url).searchParams.get("page") === "1") {
        return {
          status: 200,
          json: {
            items: [{ id: 5, project_id: 7, title: "Primera", position: 0 }],
            total_pages: 2,
          },
        };
      }
      return {
        status: 200,
        json: {
          items: [{ id: 6, project_id: 7, title: "Segunda", position: 1 }],
          total_pages: 2,
        },
      };
    });

    const board = await v2ApiWith(transport).listBoard("7");
    expect(board.tasks.map((task) => task.title)).toEqual(["Primera", "Segunda"]);
    expect(calls.map((call) => call.url)).toEqual([
      `${API}/projects/7/views?page=1&per_page=100`,
      `${API}/projects/7/tasks?page=1&per_page=100`,
      `${API}/projects/7/tasks?page=2&per_page=100`,
    ]);
  });

  it("moveTask usa PUT .../buckets/{bucket}/tasks con task_id", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, json: {} }));

    await v2ApiWith(transport).moveTask({
      projectId: "7",
      viewId: 8,
      taskId: "5",
      bucketId: 11,
    });

    expect(calls[0]).toEqual({
      method: "PUT",
      url: `${API}/projects/7/views/8/buckets/11/tasks`,
      headers: { Authorization: "Bearer token-123" },
      body: { task_id: 5 },
    });
  });

  it("updateTask hace PATCH parcial con merge-patch, sin leer la tarea antes", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 200,
      json: { id: 5, title: "Nuevo título" },
    }));

    await v2ApiWith(transport).updateTask("5", {
      title: "Nuevo título",
      description: "Detalle",
      priority: 4,
      dueDate: "2026-12-31",
      done: true,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      method: "PATCH",
      url: `${API}/tasks/5`,
      headers: {
        Authorization: "Bearer token-123",
        "Content-Type": "application/merge-patch+json",
      },
      body: {
        title: "Nuevo título",
        description: "Detalle",
        priority: 4,
        done: true,
        due_date: "2026-12-31T12:00:00Z",
      },
    });
  });

  it("updateTask solo con done envía solo done y no toca otros campos", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 200,
      json: { id: 5, done: true },
    }));

    await v2ApiWith(transport).updateTask("5", { done: true });

    expect(calls[0]!.body).toEqual({ done: true });
  });

  it("updateTask con dueDate null usa el tiempo cero de Vikunja y omite parches vacíos", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 200,
      json: { id: 5 },
    }));
    await v2ApiWith(transport).updateTask("5", { dueDate: null });
    expect(calls[0]!.body).toEqual({ due_date: "0001-01-01T00:00:00Z" });

    await v2ApiWith(transport).updateTask("5", {});
    expect(calls).toHaveLength(1);
  });

  it("deleteTask acepta el 204 sin cuerpo de v2", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 204, json: null }));
    await expect(v2ApiWith(transport).deleteTask("5")).resolves.toBeUndefined();
    expect(calls[0]).toEqual({
      method: "DELETE",
      url: `${API}/tasks/5`,
      headers: { Authorization: "Bearer token-123" },
    });
  });

  it("createTask hace POST al proyecto con el draft completo y devuelve la tarea parseada", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 42, project_id: 7, bucket_id: 10, title: "Nueva" },
    }));

    const task = await v2ApiWith(transport).createTask("7", {
      title: "Nueva",
      description: "Con detalle",
      priority: 3,
      dueDate: "2026-11-30",
      bucketId: 10,
    });

    expect(calls[0]).toMatchObject({
      method: "POST",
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
    expect(task.id).toBe(42);
  });

  it("createBucket hace POST a buckets de la vista con title y position", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 201,
      json: { id: 15, title: "Ready", position: 2 },
    }));

    const bucket = await v2ApiWith(transport).createBucket("7", 8, "Ready", 2);

    expect(calls[0]).toEqual({
      method: "POST",
      url: `${API}/projects/7/views/8/buckets`,
      headers: { Authorization: "Bearer token-123" },
      body: { title: "Ready", position: 2 },
    });
    expect(bucket).toEqual({ id: 15, title: "Ready", position: 2 });
  });

  it("envía los headers de Cloudflare Access cuando hay service token", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 200,
      json: { items: [], total_pages: 1 },
    }));
    const api = v2ApiWith(transport, {
      cfAccessClientId: "cf-id",
      cfAccessClientSecret: "cf-secret",
    });

    await api.listProjects();

    expect(calls[0]!.headers).toEqual({
      Authorization: "Bearer token-123",
      "CF-Access-Client-Id": "cf-id",
      "CF-Access-Client-Secret": "cf-secret",
    });
  });

  it("un 200 sin JSON lanza error explicativo", async () => {
    const { transport } = fakeTransport(() => ({ status: 200, json: null }));
    await expect(v2ApiWith(transport).listProjects()).rejects.toThrow(/no es JSON/);
  });

  it("lanza ante status no 2xx e incluye detail de problem+json", async () => {
    const failing = v2ApiWith(
      fakeTransport(() => ({ status: 401, json: { message: "bad token" } })).transport,
    );
    await expect(failing.listProjects()).rejects.toThrow(/401/);
    await expect(failing.listProjects()).rejects.toThrow(/permisos/);

    const invalid = v2ApiWith(
      fakeTransport(() => ({ status: 422, json: { detail: "title is required" } })).transport,
    );
    await expect(invalid.createProject({ title: "" })).rejects.toThrow(/422: title is required/);
  });
});
