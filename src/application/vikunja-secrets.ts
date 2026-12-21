// Resolución y migración de secretos de Vikunja entre data.json (legacy) y el
// almacén seguro del dispositivo. Aplicación pura sobre puertos.

import type { DeviceSettings } from "../domain/device-settings";
import type {
  DeepPartial,
  DeviceSettingsRepository,
  SecretStore,
} from "../domain/ports";
import { VIKUNJA_SECRET_IDS } from "../domain/vikunja-secrets";

/**
 * Devuelve los `DeviceSettings` con el token y el Client Secret resueltos desde
 * el almacén seguro. Sin almacén disponible, conserva los valores legacy.
 */
export function resolveVikunjaSettings(
  settings: DeviceSettings,
  secrets: SecretStore | undefined,
): DeviceSettings {
  if (!secrets?.available()) return settings;
  return {
    ...settings,
    vikunja: {
      ...settings.vikunja,
      apiToken: secrets.get(VIKUNJA_SECRET_IDS.apiToken) ?? "",
      cfAccessClientSecret:
        secrets.get(VIKUNJA_SECRET_IDS.cfAccessClientSecret) ?? "",
    },
  };
}

/**
 * Migra secretos en texto plano de data.json al almacén seguro y los limpia
 * del archivo (solo si la escritura en el almacén funcionó). Devuelve `true`
 * si limpió algún valor legacy.
 */
export async function migrateVikunjaSecrets(
  device: Pick<DeviceSettingsRepository, "get" | "update">,
  secrets: SecretStore,
): Promise<boolean> {
  if (!secrets.available()) return false;
  const current = device.get().vikunja;
  const clear: { apiToken?: string; cfAccessClientSecret?: string } = {};
  let changed = false;
  for (const [field, id] of [
    ["apiToken", VIKUNJA_SECRET_IDS.apiToken],
    ["cfAccessClientSecret", VIKUNJA_SECRET_IDS.cfAccessClientSecret],
  ] as const) {
    const plaintext = current[field];
    if (plaintext === "") continue;
    const stored = secrets.get(id);
    if (stored === null || stored === "") {
      try {
        secrets.set(id, plaintext);
      } catch {
        // Si el almacén seguro falla, se conserva el valor legacy para no
        // perder el token.
        continue;
      }
    }
    clear[field] = "";
    changed = true;
  }
  if (!changed) return false;
  await device.update({ vikunja: clear } satisfies DeepPartial<DeviceSettings>);
  return true;
}
