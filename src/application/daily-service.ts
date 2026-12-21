// Servicio de notas diarias: aplicación pura. No conoce Obsidian, el DOM ni la
// infraestructura. `DailyNotesGateway` es el único dueño de resolver la fuente
// (core o fallback manual) y de crear/abrir la nota; este servicio solo decide
// cuándo el core deshabilitado impide actuar y notifica los fallos.

import type {
  Clock,
  DailyNotes,
  DailyNotesGateway,
  DeviceSettingsRepository,
  Notifier,
} from "../domain/ports";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class DailyService implements DailyNotes {
  constructor(
    private readonly settings: DeviceSettingsRepository,
    private readonly gateway: DailyNotesGateway,
    private readonly clock: Clock,
    private readonly notifier: Notifier,
  ) {}

  todayDay(): string {
    return this.clock.today();
  }

  todayPath(): string {
    // Igual en ambos modos: el gateway conoce la ruta de core o su fallback
    // manual. Si no puede resolverla, no hay ruta que reportar.
    return this.gateway.todayPath() ?? "";
  }

  async ensure(day: string): Promise<string | null> {
    if (this.settings.get().daily.useCorePlugin && this.gateway.todayPath() === null) {
      this.notifier.error(
        "Daily Notes (core) deshabilitado: actívalo o cambia a modo manual.",
      );
      return null;
    }
    try {
      const path = await this.gateway.ensure(day);
      if (path === null) this.notifier.error("No se pudo crear la nota diaria.");
      return path;
    } catch (error) {
      this.notifier.error(`No se pudo crear la nota diaria: ${errorMessage(error)}`);
      return null;
    }
  }

  async openToday(): Promise<void> {
    const path = await this.ensure(this.todayDay());
    if (path === null) return;
    try {
      await this.gateway.open(path);
    } catch (error) {
      this.notifier.error(`No se pudo abrir la nota diaria: ${errorMessage(error)}`);
    }
  }
}
