import type { HomeContext } from "../../../application/ports";
import { VikunjaMigrationService } from "../../../application/vikunja-migration-service";
import { VIKUNJA_SECRET_IDS } from "../../../domain/vikunja-secrets";
import { runVikunjaMigration } from "../../../migrations/vikunja-command";
import { associateLabel, el } from "../../ui/modal";

const SECURE_PLACEHOLDER = "Guardado en almacén seguro (escribí uno nuevo para reemplazarlo)";

/** Sección Vikunja: URL de la instancia y token de API (preferencias locales). */
export function renderVikunja(container: HTMLElement, context: HomeContext): void {
  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Vikunja"));
  const secrets = context.secrets;
  const secure = Boolean(secrets?.available());
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      secure
        ? "Conexión con la API de Vikunja para el tablero Kanban. El token se genera en Vikunja → Perfil → API tokens (con permisos de proyectos, vistas, tareas y buckets Kanban). La URL puede incluir /api/v1, /api/v2, otra versión futura o ninguna; el formato se detecta automáticamente. El token y el Client Secret de Cloudflare Access se guardan en el almacén seguro de Obsidian (encriptados en disco); en data.json de este dispositivo solo quedan la URL, el Client ID y la caché offline."
        : "Conexión con la API de Vikunja para el tablero Kanban. El token se genera en Vikunja → Perfil → API tokens (con permisos de proyectos, vistas, tareas y buckets Kanban). La URL puede incluir /api/v1, /api/v2, otra versión futura o ninguna; el formato se detecta automáticamente. El token y las credenciales de Cloudflare Access se guardan en texto plano en data.json de este dispositivo: no sincronices .obsidian/ ni compartas ese archivo.",
    ),
  );
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Caché offline: con la opción activada se guardan proyectos, tableros y pending.json (cambios sin sincronizar) en 99. Meta/home/vikunja/ dentro del vault, así que viajan con la sincronización del vault. Desactivarla delega todo en la API sin escribir en el vault; un pending.json ya existente queda intacto hasta reactivarla.",
    ),
  );

  const settings = context.device.get().vikunja;
  const status = el("div", "nv-settings__hint");
  status.dataset.nvVikunjaStatus = "";
  status.hidden = true;

  const showStatus = (message: string): void => {
    status.hidden = false;
    status.textContent = message;
  };

  const hasSecret = (id: string): boolean => {
    if (!secure || !secrets) return false;
    const value = secrets.get(id);
    return typeof value === "string" && value !== "";
  };

  const storeSecret = (
    id: string,
    input: HTMLInputElement,
    label: string,
  ): boolean => {
    if (!secrets) return false;
    try {
      secrets.set(id, input.value);
    } catch (error: unknown) {
      showStatus(
        `No se pudo guardar ${label} en el almacén seguro de Obsidian: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
    input.value = "";
    return true;
  };

  const addRow = (labelText: string, control: HTMLElement, name: string): void => {
    const row = el("div", "nv-settings__row");
    const label = el("label", "nv-settings__label", labelText);
    associateLabel(label, control);
    control.dataset.nvSetting = name;
    row.append(label, control);
    section.appendChild(row);
  };

  const baseUrl = el("input", "nv-settings__input");
  baseUrl.type = "url";
  baseUrl.value = settings.baseUrl;
  baseUrl.placeholder = "https://vikunja.example.com";
  baseUrl.addEventListener("change", () => {
    void context.device.update({ vikunja: readVikunja() });
  });
  addRow("URL de la instancia", baseUrl, "vikunja:baseUrl");

  const token = el("input", "nv-settings__input");
  token.type = "password";
  token.autocomplete = "off";
  token.value = secure ? "" : settings.apiToken;
  token.placeholder =
    secure && hasSecret(VIKUNJA_SECRET_IDS.apiToken)
      ? SECURE_PLACEHOLDER
      : "Token de API";
  token.addEventListener("change", () => {
    if (secure) {
      if (!storeSecret(VIKUNJA_SECRET_IDS.apiToken, token, "el token de API")) return;
      token.placeholder = hasSecret(VIKUNJA_SECRET_IDS.apiToken)
        ? SECURE_PLACEHOLDER
        : "Token de API";
    }
    void context.device.update({ vikunja: readVikunja() });
  });
  addRow("Token de API", token, "vikunja:apiToken");

  const readVikunja = (): typeof settings => ({
    baseUrl: baseUrl.value,
    apiToken: secure ? "" : token.value,
    cfAccessClientId: cfClientId.value,
    cfAccessClientSecret: secure ? "" : cfClientSecret.value,
    cacheInVault: cacheInVault.checked,
  });

  const cfClientId = el("input", "nv-settings__input");
  cfClientId.type = "text";
  cfClientId.value = settings.cfAccessClientId;
  cfClientId.placeholder = "Client ID del service token";
  cfClientId.addEventListener("change", () => {
    void context.device.update({ vikunja: readVikunja() });
  });
  addRow("Cloudflare Access: Client ID (opcional)", cfClientId, "vikunja:cfAccessClientId");

  const cfClientSecret = el("input", "nv-settings__input");
  cfClientSecret.type = "password";
  cfClientSecret.autocomplete = "off";
  cfClientSecret.value = secure ? "" : settings.cfAccessClientSecret;
  cfClientSecret.placeholder =
    secure && hasSecret(VIKUNJA_SECRET_IDS.cfAccessClientSecret)
      ? SECURE_PLACEHOLDER
      : "Client Secret del service token";
  cfClientSecret.addEventListener("change", () => {
    if (secure) {
      if (
        !storeSecret(
          VIKUNJA_SECRET_IDS.cfAccessClientSecret,
          cfClientSecret,
          "el Client Secret de Cloudflare Access",
        )
      ) {
        return;
      }
      cfClientSecret.placeholder = hasSecret(VIKUNJA_SECRET_IDS.cfAccessClientSecret)
        ? SECURE_PLACEHOLDER
        : "Client Secret del service token";
    }
    void context.device.update({ vikunja: readVikunja() });
  });
  addRow("Cloudflare Access: Client Secret (opcional)", cfClientSecret, "vikunja:cfAccessClientSecret");

  const cacheInVault = el("input", "nv-settings__input");
  cacheInVault.type = "checkbox";
  cacheInVault.checked = settings.cacheInVault;
  cacheInVault.addEventListener("change", () => {
    void context.device.update({ vikunja: readVikunja() });
  });
  addRow("Caché offline en el vault (99. Meta/home/vikunja/)", cacheInVault, "vikunja:cacheInVault");

  const test = el("button", "nv-settings__button", "Probar conexión");
  test.type = "button";
  test.dataset.nvAction = "vikunja-test";
  test.addEventListener("click", () => {
    status.hidden = false;
    status.textContent = "Probando…";
    void context.vikunja
      .testConnection()
      .then((ok) => {
        status.textContent = ok ? "Conexión correcta." : "No se pudo conectar (revisá URL y token).";
      })
      .catch((error: unknown) => {
        status.textContent = `Error: ${error instanceof Error ? error.message : String(error)}`;
      });
  });
  section.append(test, status);

  // Migración one-shot de los proyectos locales (layout + Tasks.md).
  section.appendChild(el("h4", "nv-settings__subtitle", "Migración local"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Crea en Vikunja los proyectos del layout local con sus tareas de Tasks.md (idempotente: no duplica lo ya migrado).",
    ),
  );
  const migrate = el("button", "nv-settings__button", "Migrar proyectos locales a Vikunja");
  migrate.type = "button";
  migrate.dataset.nvAction = "vikunja-migrate-local";
  migrate.addEventListener("click", () => {
    const service = new VikunjaMigrationService({
      layout: context.layout,
      vault: context.vault,
      vikunja: context.vikunja,
    });
    void runVikunjaMigration(service, context.notifier);
  });
  section.appendChild(migrate);
  container.appendChild(section);
}
