// Política de detección de ramos académicos. Dominio puro: sin Obsidian ni DOM.
// Port de `_state/detect.js` + `_state/utils.js` del dashboard legacy,
// adaptado a `VaultPage` y al layout compartido congelado.
//
// Complejidad: un solo pase sobre `pages` agrupando por ramo (Map por clave
// `semestre/ramo`), en vez de un `visible.filter(belongsTo)` por ramo
// (O(k·n), O(n²) si hay ~1 página por ramo). Cada página se clasifica una vez
// en su separación (por tags, en orden) y se acumula en el grupo que
// corresponda. El resto son recorridos O(1) por página y un ordenamiento por
// grupo: O(n log n) en el peor caso y O(n) cuando los buckets vienen de
// recientes.
import type { HomeLayout } from "../layout";
import type {
  ManualRamo,
  PageRef,
  RamoCard,
  RamoGroup,
  RamoSeparation,
  RamoStatus,
  VaultPage,
} from "../model";

export type RamoScope = "reciente" | "todos";

/**
 * Separaciones por defecto: reproducen el agrupado histórico (Clases por tag
 * `clase` o heurística legacy, y Contenido con las notas restantes).
 */
export const DEFAULT_RAMO_SEPARATIONS: readonly RamoSeparation[] = [
  { label: "Clases", tags: ["clase"] },
  { label: "Contenido", tags: [] },
];

/** Copia mutable de las separaciones por defecto (para defaults de schema). */
export function defaultRamoSeparations(): RamoSeparation[] {
  return DEFAULT_RAMO_SEPARATIONS.map((separation) => ({
    label: separation.label,
    tags: [...separation.tags],
  }));
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim().toLowerCase();
}

/** Tags normalizados (sin `#`, minúsculas, únicos) desde un string o lista. */
export function normalizeRamoTags(raw: unknown): string[] {
  const found: string[] = [];
  const push = (value: unknown): void => {
    if (typeof value !== "string") return;
    for (const piece of value.split(/[,\s]+/)) {
      const tag = normalizeTag(piece);
      if (tag !== "") found.push(tag);
    }
  };
  if (Array.isArray(raw)) for (const value of raw) push(value);
  else push(raw);
  return [...new Set(found)];
}

/**
 * Normaliza separaciones de config: descarta entradas sin etiqueta, recorta
 * etiquetas y tags, deduplica tags; si no queda ninguna, devuelve las default.
 */
export function normalizeRamoSeparations(raw: unknown): RamoSeparation[] {
  if (!Array.isArray(raw)) return defaultRamoSeparations();
  const result: RamoSeparation[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as { label?: unknown; tags?: unknown };
    const label = typeof record.label === "string" ? record.label.trim() : "";
    if (label === "") continue;
    result.push({ label, tags: normalizeRamoTags(record.tags) });
  }
  return result.length > 0 ? result : defaultRamoSeparations();
}

/** Efectivas: agrega la separación implícita «Otros» si no hay resto explícito. */
function effectiveSeparations(raw: readonly RamoSeparation[] | undefined): RamoSeparation[] {
  const normalized = normalizeRamoSeparations(raw);
  return normalized.some((separation) => separation.tags.length === 0)
    ? normalized
    : [...normalized, { label: "Otros", tags: [] }];
}

interface RamoInfo {
  semestre: string;
  ramo: string;
}

interface GroupAccumulator {
  separation: RamoSeparation;
  /** Páginas ya acotadas por `limit` (desde recientes o desde el fallback). */
  pages: PageRef[];
  paths: Set<string>;
  /** Candidatos del fallback, clasificados una sola vez en el pase único. */
  candidates: VaultPage[];
}

interface Accumulator {
  ramo: string;
  semestre: string;
  status: RamoStatus;
  pinned: boolean;
  mejorIdx: number;
  /** Un bucket por separación efectiva (mismo orden); el último es el resto. */
  groups: GroupAccumulator[];
  /** Todas las páginas del ramo, en orden de `visible` (clave: path). */
  pages: Map<string, VaultPage>;
  /** Máximo de mtime, acumulado en el pase único. */
  maxMtime: number;
  /** Solo los grupos registrados se emiten; los demás son candidatos. */
  registered: boolean;
}

// `dashboard.academic_n` / `min_archivos` del schema legacy.
const DEFAULT_LIMIT = 5;
const MIN_ARCHIVOS = 1;
const FORCED_IDX = -1;
const SIN_RECENT_IDX = Number.MAX_SAFE_INTEGER;

const RAMO_STATUSES: ReadonlySet<RamoStatus> = new Set([
  "activo",
  "pausado",
  "completado",
  "archivado",
]);

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mtimeOf(page: VaultPage): number {
  return Number.isFinite(page.mtime) ? page.mtime : 0;
}

function refOf(page: VaultPage): PageRef {
  return { path: page.path, name: page.basename };
}

function isExcluded(page: VaultPage, exclusions: ReadonlySet<string>): boolean {
  return page.tags.some((tag) => exclusions.has(normalizeTag(tag)));
}

/** Info desde frontmatter (`ramo` + `semestre`); null si falta alguna. */
function frontmatterInfo(page: VaultPage, layout: HomeLayout): RamoInfo | null {
  const ramo = text(page.frontmatter[layout.props.ramo]);
  const semestre = text(page.frontmatter[layout.props.semestre]);
  return ramo !== null && semestre !== null ? { ramo, semestre } : null;
}

/** Info desde la carpeta `<academic>/<semestre>/<ramo>`; null si no aplica. */
function folderInfo(page: VaultPage, academicPrefix: string): RamoInfo | null {
  if (!page.folder.startsWith(academicPrefix)) return null;
  const parts = page.folder
    .slice(academicPrefix.length)
    .split("/")
    .filter((part) => part.length > 0);
  if (parts.length < 2) return null;
  return { semestre: parts[0]!, ramo: parts[1]! };
}

/** Info "prioritizada": frontmatter si está completo, si no, carpeta. */
function priorityInfo(
  page: VaultPage,
  layout: HomeLayout,
  academicPrefix: string,
): RamoInfo | null {
  return frontmatterInfo(page, layout) ?? folderInfo(page, academicPrefix);
}

/** Ramos manuales normalizados: recortados, sin duplicados por `semestre/ramo`. */
function normalizeManual(raw: readonly ManualRamo[] | undefined): ManualRamo[] {
  const seen = new Set<string>();
  const manual: ManualRamo[] = [];
  for (const entry of raw ?? []) {
    const ramo = entry.ramo.trim();
    const semestre = entry.semestre.trim();
    if (ramo === "" || semestre === "") continue;
    const key = `${semestre}/${ramo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    manual.push({
      ramo,
      semestre,
      folders: [
        ...new Set(
          entry.folders
            .map((folder) => folder.trim().replace(/^\/+|\/+$/g, ""))
            .filter((folder) => folder !== ""),
        ),
      ],
    });
  }
  return manual;
}

function inFolder(page: VaultPage, folder: string): boolean {
  const normalized = page.folder.replace(/^\/+|\/+$/g, "");
  return normalized === folder || normalized.startsWith(`${folder}/`);
}

/**
 * Todos los ramos a los que pertenece la página según `belongsTo` del
 * port original: carpeta académica O frontmatter, más las carpetas de los
 * ramos manuales. Pueden ser 0, 1 o más (si carpeta y frontmatter apuntan
 * a ramos distintos, o la página cae en varias carpetas manuales).
 */
function candidateInfos(
  page: VaultPage,
  layout: HomeLayout,
  academicPrefix: string,
  manual: readonly ManualRamo[],
): RamoInfo[] {
  const byKey = new Map<string, RamoInfo>();
  const add = (info: RamoInfo | null): void => {
    if (info) byKey.set(`${info.semestre}/${info.ramo}`, info);
  };
  add(folderInfo(page, academicPrefix));
  add(frontmatterInfo(page, layout));
  for (const entry of manual) {
    if (entry.folders.some((folder) => inFolder(page, folder))) {
      add({ semestre: entry.semestre, ramo: entry.ramo });
    }
  }
  return [...byKey.values()];
}

/**
 * Heurística histórica de clase: se mantiene como alias del tag `clase` para
 * que las separaciones por tag sigan reconociendo las notas de siempre
 * (carpeta `Clases`, prefijo `Clase `, `type: clase`, basename `clase`).
 */
function esClaseLegacy(
  page: VaultPage,
  layout: HomeLayout,
  claseFolderNames: ReadonlySet<string>,
): boolean {
  if (page.frontmatter[layout.props.type] === layout.types.clase) return true;

  for (const segment of page.folder.split("/")) {
    if (claseFolderNames.has(segment.trim().toLowerCase())) return true;
  }

  const prefix = layout.heuristics.clase_filename_prefix;
  if (prefix && (page.name.startsWith(prefix) || page.basename.startsWith(prefix))) {
    return true;
  }
  return page.basename.toLowerCase() === "clase";
}

function pageTagsFor(page: VaultPage, legacyClass: boolean): ReadonlySet<string> {
  const tags = new Set(normalizeRamoTags(page.tags));
  if (legacyClass) tags.add("clase");
  return tags;
}

/** Un tag padre (`ramo`) cubre sus sub-tags (`ramo/clase`). */
function tagMatches(ruleTag: string, pageTags: ReadonlySet<string>): boolean {
  for (const pageTag of pageTags) {
    if (pageTag === ruleTag || pageTag.startsWith(`${ruleTag}/`)) return true;
  }
  return false;
}

/** Primera separación que coincide; las de `tags: []` atrapan el resto. */
function groupIndexFor(
  pageTags: ReadonlySet<string>,
  separations: readonly RamoSeparation[],
): number {
  for (let index = 0; index < separations.length; index += 1) {
    const separation = separations[index]!;
    if (separation.tags.length === 0) return index;
    if (separation.tags.some((tag) => tagMatches(tag, pageTags))) return index;
  }
  // `effectiveSeparations` garantiza al menos una separación resto al final.
  return separations.length - 1;
}

function statusOf(name: string, layout: HomeLayout): RamoStatus {
  const status = layout.ramos.status[name];
  return status !== undefined && RAMO_STATUSES.has(status) ? status : "activo";
}

function addToBucket(
  acc: Accumulator,
  page: VaultPage,
  groupIndex: number,
  limit: number,
): void {
  const group = acc.groups[groupIndex];
  if (!group || group.pages.length >= limit || group.paths.has(page.path)) return;
  group.pages.push(refOf(page));
  group.paths.add(page.path);
}

function topByMtime(pages: VaultPage[], limit: number): VaultPage[] {
  // `sort` de JS es estable: los empates conservan el orden de `visible`.
  return [...pages].sort((a, b) => mtimeOf(b) - mtimeOf(a)).slice(0, limit);
}

function academicPrefixFor(
  layout: HomeLayout,
  override: string | undefined,
): string {
  const chosen =
    typeof override === "string" && override.trim() !== ""
      ? override.trim()
      : (layout.paths.academic ?? "");
  const normalized = chosen.replace(/^\/+|\/+$/g, "");
  return normalized === "" ? "/" : `${normalized}/`;
}

/**
 * Detecta ramos a partir del catálogo de páginas, el layout compartido y el
 * historial de recientes. `reciente` replica el Home legacy (recientes +
 * fijados + con estado); `todos` incluye además cada ramo detectado.
 * `limit` acota las páginas de cada separación por ramo; valores no enteros
 * o < 1 usan 5. `separations` define las columnas (por tags, en orden); sin
 * valor usa Clases/Contenido.
 */
export function detectRamos(
  pages: readonly VaultPage[],
  layout: HomeLayout,
  recents: readonly string[],
  scope: RamoScope,
  limit: number = DEFAULT_LIMIT,
  academicBase?: string,
  separations?: readonly RamoSeparation[],
): RamoCard[] {
  const bucketLimit = Number.isInteger(limit) && limit >= 1 ? limit : DEFAULT_LIMIT;
  const manual = normalizeManual(layout.ramos.manual);
  const pinned = new Set(layout.ramos.pinned);
  const exclusions = new Set(layout.exclusions.tags.map(normalizeTag));
  const claseFolderNames = new Set(
    layout.heuristics.clase_folder_names.map((name) => name.trim().toLowerCase()),
  );
  const academicPrefix = academicPrefixFor(layout, academicBase);
  const activeSeparations = effectiveSeparations(separations);

  // Pase único: agrupa cada página visible en sus ramos (0 a 2), la clasifica
  // una vez en su separación y acumula candidatos y mtime máximo por grupo.
  const groups = new Map<string, Accumulator>();
  const priorityInfos = new Map<string, RamoInfo>();
  const firstPriorityByRamo = new Map<string, Accumulator>();
  const byPath = new Map<string, VaultPage>();
  const groupIndexByPath = new Map<string, number>();

  const groupFor = (info: RamoInfo): Accumulator => {
    const key = `${info.semestre}/${info.ramo}`;
    let acc = groups.get(key);
    if (!acc) {
      acc = {
        ramo: info.ramo,
        semestre: info.semestre,
        status: statusOf(info.ramo, layout),
        pinned: pinned.has(info.ramo),
        mejorIdx: SIN_RECENT_IDX,
        groups: activeSeparations.map((separation) => ({
          separation: { label: separation.label, tags: [...separation.tags] },
          pages: [],
          paths: new Set(),
          candidates: [],
        })),
        pages: new Map(),
        maxMtime: 0,
        registered: false,
      };
      groups.set(key, acc);
    }
    return acc;
  };

  for (const page of pages) {
    if (isExcluded(page, exclusions)) continue;
    byPath.set(page.path, page);
    const legacyClass = esClaseLegacy(page, layout, claseFolderNames);
    const pageTags = pageTagsFor(page, legacyClass);
    const groupIndex = groupIndexFor(pageTags, activeSeparations);
    groupIndexByPath.set(page.path, groupIndex);

    const priority = priorityInfo(page, layout, academicPrefix);
    if (priority) {
      priorityInfos.set(`${priority.semestre}/${priority.ramo}`, priority);
      const acc = groupFor(priority);
      if (!firstPriorityByRamo.has(priority.ramo)) {
        firstPriorityByRamo.set(priority.ramo, acc);
      }
    }
    for (const info of candidateInfos(page, layout, academicPrefix, manual)) {
      const acc = groupFor(info);
      acc.pages.set(page.path, page);
      acc.groups[groupIndex]!.candidates.push(page);
      acc.maxMtime = Math.max(acc.maxMtime, mtimeOf(page));
    }
  }

  function register(acc: Accumulator, mejorIdx: number): void {
    acc.registered = true;
    if (mejorIdx < acc.mejorIdx) acc.mejorIdx = mejorIdx;
  }

  // Fijados y ramos con estado se fuerzan aunque no estén entre los recientes.
  // La primera página visible (orden de `visible`) cuya info prioritaria
  // coincide por nombre de ramo, igual que el barrido original.
  for (const nombre of new Set([
    ...layout.ramos.pinned,
    ...Object.keys(layout.ramos.status),
  ])) {
    const acc = firstPriorityByRamo.get(nombre);
    if (acc) register(acc, FORCED_IDX);
  }

  let idx = 0;
  for (const path of recents) {
    const page = byPath.get(path);
    if (page) {
      const info = priorityInfo(page, layout, academicPrefix);
      if (info) {
        const acc = groupFor(info);
        register(acc, idx);
        addToBucket(acc, page, groupIndexByPath.get(page.path) ?? 0, bucketLimit);
      }
    }
    idx += 1;
  }

  // Los manuales se fuerzan como los fijados/con estado, aunque no estén en
  // recientes ni se detecten por heurística. Sin páginas quedan fuera por
  // el filtro de `MIN_ARCHIVOS` de abajo.
  for (const entry of manual) {
    const acc = groups.get(`${entry.semestre}/${entry.ramo}`);
    if (acc && acc.pages.size > 0) register(acc, FORCED_IDX);
  }

  if (scope === "todos") {
    for (const info of priorityInfos.values()) register(groupFor(info), SIN_RECENT_IDX);
  }

  return [...groups.values()]
    .filter((acc) => acc.registered)
    .map((acc) => {
      acc.groups.forEach((group, groupIndex) => {
        if (group.pages.length === 0) {
          for (const page of topByMtime(group.candidates, bucketLimit)) {
            addToBucket(acc, page, groupIndex, bucketLimit);
          }
        }
      });
      return acc;
    })
    .filter((acc) => acc.pages.size >= MIN_ARCHIVOS)
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.mejorIdx !== b.mejorIdx) return a.mejorIdx - b.mejorIdx;
      const mtimeDiff = b.maxMtime - a.maxMtime;
      if (mtimeDiff !== 0) return mtimeDiff;
      return a.ramo.localeCompare(b.ramo) || a.semestre.localeCompare(b.semestre);
    })
    .map((acc): RamoCard => {
      const color = layout.ramos.colors?.[acc.ramo];
      const validColor =
        typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)
          ? color.toLowerCase()
          : undefined;
      const groups: RamoGroup[] = acc.groups.map((group) => ({
        label: group.separation.label,
        tags: [...group.separation.tags],
        pages: group.pages,
      }));
      return {
        ramo: acc.ramo,
        semestre: acc.semestre,
        status: acc.status,
        pinned: acc.pinned,
        ...(validColor ? { color: validColor } : {}),
        groups,
        pages: [...acc.pages.values()].map(refOf),
        mtime: acc.maxMtime,
      };
    });
}
