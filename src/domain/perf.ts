// Medición de etapas de arranque para diagnóstico (solo con `debug` activo).
// Puro: el reloj y el destino de los mensajes se inyectan.

export interface PerfLogger {
  /** Registra una etapa sin imprimir (marca para el próximo `lap`). */
  mark(stage: string): void;
  /** Imprime el tiempo desde la marca anterior (o desde el inicio) y el total. */
  lap(stage: string): void;
}

export function createPerfLogger(
  enabled: boolean,
  log: (message: string) => void,
  now: () => number = () => performance.now(),
): PerfLogger {
  const start = now();
  let previous = start;
  return {
    mark(stage: string): void {
      if (!enabled) return;
      previous = now();
      void stage;
    },
    lap(stage: string): void {
      if (!enabled) return;
      const at = now();
      log(`[better-home:perf] ${stage}: ${Math.round(at - previous)}ms (total ${Math.round(at - start)}ms)`);
      previous = at;
    },
  };
}
