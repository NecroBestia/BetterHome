// Tipos de presentación: contratos entre el canvas y los accesorios.

import type { WidgetServices } from "../application/ports";
import type { WidgetInstance } from "../domain/layout";
import type { WidgetSpec } from "../domain/model";

/** Contexto que recibe un accesorio al ser montado. */
export interface WidgetContext {
  services: WidgetServices;
  instance: WidgetInstance;
  saveConfig(patch: Record<string, unknown>): Promise<void>;
}

/** Handle devuelto por un accesorio montado. */
export interface WidgetHandle {
  element: HTMLElement;
  dispose(): void;
}

/** Definición de un accesorio: specs + fábrica (la fábrica vive en presentación). */
export interface WidgetDefinition extends WidgetSpec {
  create(context: WidgetContext): WidgetHandle;
}

/** Fábrica usada por el canvas; permite inyectar definiciones en tests. */
export type WidgetRenderer = (instance: WidgetInstance) => WidgetHandle;
