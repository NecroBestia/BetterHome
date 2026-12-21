import { describe, expect, it, vi } from "vitest";
import {
  VikunjaHttpSession,
  type HttpRequest,
  type HttpTransport,
} from "../../src/infrastructure/vikunja/http";

function fakeTransport() {
  const calls: HttpRequest[] = [];
  const transport: HttpTransport = {
    request: vi.fn(async (request: HttpRequest) => {
      calls.push(request);
      return { status: 200, json: { ok: true } };
    }),
  };
  return { transport, calls };
}

function sessionWith(transport: HttpTransport, apiToken = "token-123") {
  return new VikunjaHttpSession({
    settings: () => ({
      vikunja: {
        baseUrl: "https://vikunja.example.com",
        apiToken,
        cfAccessClientId: "cf-id",
        cfAccessClientSecret: "cf-secret",
        cacheInVault: true,
      },
    }),
    transport,
  });
}

describe("VikunjaHttpSession.send — esquema seguro", () => {
  it("rechaza http:// remoto sin llamar al transporte ni adjuntar el token", async () => {
    const { transport, calls } = fakeTransport();
    await expect(
      sessionWith(transport).send("http://vikunja.example.com/api/v2", "GET", "/projects"),
    ).rejects.toThrow(/https/);
    expect(calls).toHaveLength(0);
  });

  it("rechaza URL sin esquema sin llamar al transporte", async () => {
    const { transport, calls } = fakeTransport();
    await expect(
      sessionWith(transport).send("vikunja.example.com/api/v2", "GET", "/projects"),
    ).rejects.toThrow(/https/);
    expect(calls).toHaveLength(0);
  });

  it("permite http:// en loopback y https:// remoto, adjuntando los headers", async () => {
    const { transport, calls } = fakeTransport();
    await sessionWith(transport).send("http://localhost:8080/api/v2", "GET", "/projects");
    await sessionWith(transport).send("https://vikunja.example.com/api/v2", "GET", "/projects");
    expect(calls.map((call) => call.url)).toEqual([
      "http://localhost:8080/api/v2/projects",
      "https://vikunja.example.com/api/v2/projects",
    ]);
    expect(calls[0]!.headers).toMatchObject({
      Authorization: "Bearer token-123",
      "CF-Access-Client-Secret": "cf-secret",
    });
  });

  it("probe sobre http:// remoto devuelve status 0 sin llamar al transporte", async () => {
    const { transport, calls } = fakeTransport();
    await expect(
      sessionWith(transport).probe("http://vikunja.example.com/api/v2", "/info"),
    ).resolves.toEqual({ status: 0, json: null });
    expect(calls).toHaveLength(0);
  });

  it("hasCredentials es falso con http:// remoto", () => {
    const { transport } = fakeTransport();
    const session = new VikunjaHttpSession({
      settings: () => ({
        vikunja: {
          baseUrl: "http://vikunja.example.com",
          apiToken: "token-123",
          cfAccessClientId: "",
          cfAccessClientSecret: "", cacheInVault: true,
        },
      }),
      transport,
    });
    expect(session.hasCredentials()).toBe(false);
  });
});
