// Capa HTTP común a todos los dialectos de la API de Vikunja (v1, v2, …).
// Solo esta capa conoce `requestUrl` de Obsidian; el transporte es inyectable.

import { requestUrl } from "obsidian";
import type { DeviceSettings } from "../../domain/device-settings";
import { parseVikunjaServerAddress } from "../../domain/policies/vikunja";

export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface HttpResponse {
  status: number;
  json: unknown;
  headers?: Record<string, string>;
}

export interface HttpTransport {
  request(request: HttpRequest): Promise<HttpResponse>;
}

export interface VikunjaHttpOptions {
  body?: unknown;
  headers?: Record<string, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Transporte real sobre `requestUrl` (sin CORS, con cookies deshabilitadas). */
export class ObsidianRequestUrlTransport implements HttpTransport {
  async request({ method, url, headers, body }: HttpRequest): Promise<HttpResponse> {
    const response = await requestUrl({
      url,
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      throw: false,
    });
    let json: unknown = null;
    try {
      json = response.json;
    } catch {
      json = null;
    }
    return { status: response.status, json, headers: response.headers ?? {} };
  }
}

/** Sesión autenticada contra una instancia: headers, CF Access y errores. */
export class VikunjaHttpSession {
  constructor(
    private readonly deps: {
      /** Preferencias frescas en cada llamada (el token puede cambiar). */
      settings: () => Pick<DeviceSettings, "vikunja">;
      transport?: HttpTransport;
    },
  ) {}

  settings(): DeviceSettings["vikunja"] {
    return this.deps.settings().vikunja;
  }

  hasCredentials(): boolean {
    const vikunja = this.settings();
    return parseVikunjaServerAddress(vikunja.baseUrl) !== null && vikunja.apiToken.trim() !== "";
  }

  /** Envía una petición cruda sin interpretar status ni cuerpo. */
  async send(
    baseUrl: string,
    method: HttpRequest["method"],
    path: string,
    options: VikunjaHttpOptions = {},
  ): Promise<HttpResponse> {
    // Defensa en profundidad: nunca adjuntar el token ni los headers de
    // Cloudflare Access a una URL sin esquema seguro, aunque el llamador no
    // haya pasado por parseVikunjaServerAddress.
    if (parseVikunjaServerAddress(baseUrl) === null) {
      throw new Error(
        "Vikunja: la URL debe usar https:// (http:// solo está permitido en localhost, 127.0.0.1 o ::1).",
      );
    }
    const vikunja = this.settings();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${vikunja.apiToken.trim()}`,
      ...(options.headers ?? {}),
    };
    // Detrás de Cloudflare Access el token de Vikunja no basta: Access exige
    // su propio service token en estos headers (si no se usa, quedan ausentes).
    if (vikunja.cfAccessClientId.trim() !== "" && vikunja.cfAccessClientSecret.trim() !== "") {
      headers["CF-Access-Client-Id"] = vikunja.cfAccessClientId.trim();
      headers["CF-Access-Client-Secret"] = vikunja.cfAccessClientSecret.trim();
    }
    const transport = this.deps.transport ?? new ObsidianRequestUrlTransport();
    return transport.request({
      method,
      url: `${baseUrl}${path}`,
      headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
    });
  }

  /** Petición de sondeo: nunca lanza; devuelve status 0 si falla la red. */
  async probe(baseUrl: string, path: string): Promise<{ status: number; json: unknown }> {
    try {
      const response = await this.send(baseUrl, "GET", path);
      return { status: response.status, json: response.json };
    } catch {
      return { status: 0, json: null };
    }
  }

  async requestRaw(
    baseUrl: string,
    method: HttpRequest["method"],
    path: string,
    options: VikunjaHttpOptions = {},
  ): Promise<{ json: unknown; headers: Record<string, string> }> {
    const response = await this.send(baseUrl, method, path, options);
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 401 || response.status === 403) {
        throw new Error(
          `Vikunja ${response.status}: credenciales rechazadas o el token no tiene permisos para esta operación (token de API o Cloudflare Access).`,
        );
      }
      const record = isRecord(response.json) ? response.json : null;
      const rawDetail = record
        ? record.detail ?? record.message ?? record.title ?? record.error
        : undefined;
      const detail = typeof rawDetail === "string" ? rawDetail : "";
      throw new Error(`Vikunja ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    // v2 responde 204 sin cuerpo en DELETE.
    if (response.status === 204 || response.status === 205) {
      return { json: null, headers: response.headers ?? {} };
    }
    if (response.json === null || response.json === undefined) {
      // 200 con cuerpo no-JSON (HTML de Cloudflare Access o de un proxy):
      // la API de Vikunja nunca responde así.
      throw new Error(
        "La respuesta de Vikunja no es JSON (¿Cloudflare Access bloqueando la API? Revisá el service token).",
      );
    }
    return { json: response.json, headers: response.headers ?? {} };
  }

  async request(
    baseUrl: string,
    method: HttpRequest["method"],
    path: string,
    options: VikunjaHttpOptions = {},
  ): Promise<unknown> {
    return (await this.requestRaw(baseUrl, method, path, options)).json;
  }
}
