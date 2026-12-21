// Estado de columnas ocultas del tablero Vikunja (dominio puro).
// Extraído de `presentation/widgets/tasks-vikunja.ts` (issue 015).

/** Oculta (`hide: true`) o muestra una columna sin duplicados ni mutar la entrada. */
export function setHiddenColumn(
  hidden: readonly string[],
  title: string,
  hide: boolean,
): string[] {
  if (hide) {
    return hidden.includes(title) ? [...hidden] : [...hidden, title];
  }
  return hidden.filter((candidate) => candidate !== title);
}

/** Columnas ocultas que siguen presentes en el tablero (en el orden guardado). */
export function visibleHiddenColumns(
  hidden: readonly string[],
  presentTitles: readonly string[],
): string[] {
  return hidden.filter((title) => presentTitles.includes(title));
}
