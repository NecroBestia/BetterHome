// IDs de los secretos de Vikunja en el almacén seguro del dispositivo
// (`app.secretStorage` en Obsidian). Solo letras minúsculas, números y guiones.

export const VIKUNJA_SECRET_IDS = {
  apiToken: "better-home-vikunja-api-token",
  cfAccessClientSecret: "better-home-vikunja-cf-client-secret",
} as const;
