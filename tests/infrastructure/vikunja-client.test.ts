import { describe, expect, it, vi } from "vitest";
import { VikunjaClient, type HttpRequest, type HttpTransport } from "../../src/infrastructure/vikunja/client";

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

function clientWith(
  transport: HttpTransport,
  settings: {
    baseUrl: string;
    apiToken: string;
    cfAccessClientId?: string;
    cfAccessClientSecret?: string;
  } = {
    baseUrl: "https://vikunja.example.com/api/v2",
    apiToken: "token-123",
  },
) {
  return new VikunjaClient({
    settings: () => ({
      vikunja: {
        cfAccessClientId: "",
        cfAccessClientSecret: "", cacheInVault: true,
        ...settings,
      },
    }),
    transport,
  });
}

function v2Info(url: string) {
  return {
    $schema: `${url}/schemas/VikunjaInfos.json`,
    version: "2.9.1",
    frontend_url: "https://vikunja.example.com",
  };
}

function v1Info() {
  return { version: "0.24.0", frontend_url: "https://vikunja.example.com" };
}

describe("VikunjaClient (detección de dialecto API)", () => {
  it("configured exige URL y token sin hacer pedidos", () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, json: {} }));
    expect(clientWith(transport).configured()).toBe(true);
    expect(
      clientWith(transport, { baseUrl: "", apiToken: "x" }).configured(),
    ).toBe(false);
    expect(
      clientWith(transport, { baseUrl: "https://x", apiToken: " " }).configured(),
    ).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("detecta v2 por /api/v2/info ($schema), usa el adaptador REST y cachea la detección", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
      }
      if (request.url.includes("/api/v2/projects?")) {
        return {
          status: 200,
          json: { items: [{ id: 1, title: "PAIEP" }], total_pages: 1 },
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport);
    await client.listProjects();
    await client.listProjects();

    expect(calls.filter((call) => call.url.endsWith("/info"))).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://vikunja.example.com/api/v2/info");
    expect(calls.some((call) => call.url.includes("/api/v2/projects?page=1"))).toBe(true);
  });

  it("respeta /api/v1 si el servidor responde formato v1", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v1/info")) {
        return { status: 200, json: v1Info() };
      }
      if (request.url.includes("/api/v1/projects?")) {
        return { status: 200, json: [{ id: 1, title: "Legacy" }] };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport, {
      baseUrl: "https://vikunja.example.com/api/v1",
      apiToken: "token-123",
    });
    expect(await client.listProjects()).toEqual([
      { id: 1, title: "Legacy", hexColor: null },
    ]);
    expect(calls[0]!.url).toBe("https://vikunja.example.com/api/v1/info");
    expect(calls[1]!.url).toBe(
      "https://vikunja.example.com/api/v1/projects?page=1&per_page=100",
    );
  });

  it("si la URL no incluye versión prueba v2 primero sin reescribir la config", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
      }
      if (request.url.includes("/api/v2/projects?")) {
        return { status: 200, json: { items: [], total_pages: 1 } };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport, {
      baseUrl: "https://vikunja.example.com/",
      apiToken: "token-123",
    });
    await client.listProjects();
    expect(calls[0]!.url).toBe("https://vikunja.example.com/api/v2/info");
  });

  it("una versión futura explícita (/api/v3) con formato Huma usa el dialecto REST v2", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v3/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v3") };
      }
      if (request.url.includes("/api/v3/projects?")) {
        return { status: 200, json: { items: [{ id: 3, title: "Futuro" }], total_pages: 1 } };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport, {
      baseUrl: "https://vikunja.example.com/api/v3",
      apiToken: "token-123",
    });
    expect(await client.listProjects()).toEqual([
      { id: 3, title: "Futuro", hexColor: null },
    ]);
    expect(calls.map((call) => call.url)).toEqual([
      "https://vikunja.example.com/api/v3/info",
      "https://vikunja.example.com/api/v3/projects?page=1&per_page=100",
    ]);
  });

  it("si la versión explícita no responde (p. ej. /api/v1 bloqueada) cae a v2", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v1/info")) {
        return { status: 200, json: null };
      }
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
      }
      return { status: 200, json: { items: [], total_pages: 1 } };
    });

    const client = clientWith(transport, {
      baseUrl: "https://vikunja.example.com/api/v1",
      apiToken: "token-123",
    });
    expect(await client.listProjects()).toEqual([]);
    expect(calls.slice(0, 3).map((call) => call.url)).toEqual([
      "https://vikunja.example.com/api/v1/info",
      "https://vikunja.example.com/api/v1/openapi.json",
      "https://vikunja.example.com/api/v2/info",
    ]);
  });

  it("si /info no sirve prueba /openapi.json para reconocer el dialecto REST", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: null };
      }
      if (request.url.endsWith("/api/v2/openapi.json")) {
        return { status: 200, json: { openapi: "3.1.0", paths: {} } };
      }
      return { status: 200, json: { items: [], total_pages: 1 } };
    });

    const client = clientWith(transport);
    await client.listProjects();
    expect(calls[1]!.url).toBe("https://vikunja.example.com/api/v2/openapi.json");
  });

  it("testConnection devuelve false si no se detecta ningún dialecto y lanza al operar", async () => {
    const { transport } = fakeTransport(() => ({ status: 404, json: { message: "Not Found" } }));
    const client = clientWith(transport);
    await expect(client.testConnection()).resolves.toBe(false);
    await expect(client.listProjects()).rejects.toThrow(/No se pudo detectar la API de Vikunja/);
  });

  it("testConnection con http:// remoto devuelve false sin enviar el token", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, json: { $schema: "x" } }));
    const client = clientWith(transport, {
      baseUrl: "http://vikunja.example.com/api/v2",
      apiToken: "token-123",
    });
    expect(client.configured()).toBe(false);
    await expect(client.testConnection()).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("prefetchBuckets calienta los buckets por proyecto y listBoard fusiona columnas vacías", async () => {
    const { transport, calls } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
      }
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: { items: [{ id: 8, view_kind: "kanban", position: 0 }], total_pages: 1 },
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
      if (request.url.includes("/projects/7/views/8/buckets/tasks?")) {
        return {
          status: 200,
          json: {
            items: [
              {
                id: 10,
                title: "Backlog",
                position: 0,
                tasks: [{ id: 5, project_id: 7, bucket_id: 10, title: "Tarea" }],
              },
            ],
            total: 1,
          },
        };
      }
      if (request.url.includes("/projects/9/views?")) {
        return {
          status: 200,
          json: { items: [{ id: 20, view_kind: "kanban", position: 0 }], total_pages: 1 },
        };
      }
      if (request.url.includes("/projects/9/views/20/buckets?")) {
        return {
          status: 200,
          json: { items: [{ id: 21, title: "Solo", position: 0 }], total_pages: 1 },
        };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport);
    await client.prefetchBuckets(["7", "9"]);
    expect(
      calls.some((call) => call.url.includes("/projects/7/views/8/buckets?page=1")),
    ).toBe(true);
    expect(
      calls.some((call) => call.url.includes("/projects/9/views/20/buckets?page=1")),
    ).toBe(true);

    const board = await client.listBoard("7");
    expect(board.buckets).toEqual([
      { id: 10, title: "Backlog", position: 0 },
      { id: 12, title: "Vacía", position: 2 },
    ]);
    expect(board.tasks.map((task) => [task.id, task.bucket_id])).toEqual([[5, 10]]);
  });

  it("prefetchBuckets limita a 2 los proyectos en paralelo y completa todos", async () => {
    const started: string[] = [];
    let active = 0;
    let maxActive = 0;
    const gates: Array<() => void> = [];
    const transport: HttpTransport = {
      request: vi.fn(async (request: HttpRequest) => {
        if (request.url.endsWith("/api/v2/info")) {
          return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
        }
        const match = /\/projects\/(\d+)\/views\?/.exec(request.url);
        if (match) {
          const id = match[1]!;
          started.push(id);
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise<void>((resolve) => gates.push(resolve));
          active -= 1;
          return {
            status: 200,
            json: {
              items: [{ id: 100 + Number(id), view_kind: "kanban", position: 0 }],
              total_pages: 1,
            },
          };
        }
        if (request.url.includes("/buckets?")) {
          return {
            status: 200,
            json: { items: [{ id: 1, title: "Backlog", position: 0 }], total_pages: 1 },
          };
        }
        return { status: 404, json: { message: "Not Found" } };
      }),
    };
    const client = clientWith(transport);
    const prefetch = client.prefetchBuckets(["1", "2", "3", "4"]);

    await vi.waitFor(() => expect(started).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual(["1", "2"]);
    expect(maxActive).toBe(2);

    const releaseOne = (): void => {
      gates.shift()?.();
    };
    releaseOne();
    await vi.waitFor(() => expect(started).toContain("3"));
    expect(maxActive).toBeLessThanOrEqual(2);

    for (let i = 0; i < 20 && started.length < 4; i += 1) {
      releaseOne();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    while (gates.length > 0) releaseOne();
    await prefetch;

    expect([...started].sort()).toEqual(["1", "2", "3", "4"]);
    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it("createBucket actualiza el catálogo cacheado de columnas", async () => {
    const { transport } = fakeTransport((request) => {
      if (request.url.endsWith("/api/v2/info")) {
        return { status: 200, json: v2Info("https://vikunja.example.com/api/v2") };
      }
      if (request.url.includes("/projects/7/views?")) {
        return {
          status: 200,
          json: { items: [{ id: 8, view_kind: "kanban", position: 0 }], total_pages: 1 },
        };
      }
      if (request.url.endsWith("/projects/7/views/8/buckets") && request.method === "POST") {
        return { status: 201, json: { id: 13, title: "Nueva", position: 3 } };
      }
      if (request.url.includes("/projects/7/views/8/buckets?")) {
        return {
          status: 200,
          json: { items: [{ id: 10, title: "Backlog", position: 0 }], total_pages: 1 },
        };
      }
      if (request.url.includes("/projects/7/views/8/buckets/tasks?")) {
        return { status: 200, json: { items: [], total: 0 } };
      }
      return { status: 404, json: { message: "Not Found" } };
    });

    const client = clientWith(transport);
    await client.prefetchBuckets(["7"]);
    const created = await client.createBucket("7", 8, "Nueva", 3);
    expect(created).toEqual({ id: 13, title: "Nueva", position: 3 });

    const board = await client.listBoard("7");
    expect(board.buckets).toEqual([
      { id: 10, title: "Backlog", position: 0 },
      { id: 13, title: "Nueva", position: 3 },
    ]);
  });
});
