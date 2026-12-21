// Detección del dialecto de API de Vikunja a partir de la URL ingresada.
// Pide `/info` (existe en v1 y v2+) y decide qué adaptador usar; si la API
// futura conserva el formato Huma/REST de v2, el adaptador v2 la atiende.

import { isRecord } from "./api";
import type { VikunjaHttpSession } from "./http";

export type VikunjaApiFormat = "v1" | "v2";

/**
 * Sondea una base `/api/vN` concreta:
 * - `/info` con `$schema` (Huma) → dialecto REST v2+.
 * - `/info` con `version` sin `$schema` → dialecto legacy v1.
 * - fallback `/openapi.json` OpenAPI 3.x → dialecto REST v2+.
 */
export async function probeVikunjaApiFormat(
  http: VikunjaHttpSession,
  baseUrl: string,
): Promise<VikunjaApiFormat | null> {
  const info = await http.probe(baseUrl, "/info");
  if (info.status >= 200 && info.status < 300 && isRecord(info.json)) {
    const schema = info.json.$schema;
    if (typeof schema === "string" && schema.trim() !== "") return "v2";
    if ("version" in info.json) return "v1";
  }
  const spec = await http.probe(baseUrl, "/openapi.json");
  if (spec.status >= 200 && spec.status < 300 && isRecord(spec.json)) {
    const openapi = spec.json.openapi;
    if (
      typeof openapi === "string" &&
      openapi.startsWith("3.") &&
      isRecord(spec.json.paths)
    ) {
      return "v2";
    }
  }
  return null;
}
