// Registro de accesorios. Solo specs para el catálogo; la fábrica queda en presentación.

import type { WidgetCatalog } from "../../application/ports";
import type { ConfigField } from "../../domain/model";
import { defaultRamoSeparations } from "../../domain/policies/ramos";
import type { WidgetDefinition } from "../types";
import { createBlocksWidget } from "./blocks";
import { createPhotoWidget, DEFAULT_PHOTO_FOLDER } from "./photo";
import { createPinnedNotesWidget } from "./pinned-notes";
import { createProjectsProgressWidget } from "./projects-progress";
import { createRamosWidget } from "./ramos";
import { createRecentWidget } from "./recent";
import { createStatsWidget } from "./stats";
import { createTasksWidget } from "./tasks";
import { createTodayWidget } from "./today";
import { createWeekWidget } from "./week";

const tasksConfig: ConfigField[] = [
  {
    key: "source",
    label: "Fuente del tablero",
    type: "select",
    options: [
      { value: "local", label: "Local (Tasks.md)" },
      { value: "vikunja", label: "Vikunja (API)" },
    ],
    default: "local",
  },
  { key: "projectId", label: "Proyecto", type: "project", default: null },
  {
    key: "tasksFile",
    label: "Archivo de tareas (local)",
    type: "file",
    default: "",
    extensions: ["md"],
    hint: "Elegí un .md existente para leer el tablero directo, sin registrar proyecto ni crear archivos. Vacío = usar el proyecto registrado.",
  },
  {
    key: "view",
    label: "Vista inicial",
    type: "select",
    options: [
      { value: "today", label: "Hoy" },
      { value: "project", label: "Proyecto" },
      { value: "global", label: "Global" },
    ],
    default: "today",
  },
  {
    key: "initialFilter",
    label: "Filtro inicial",
    type: "select",
    options: [
      { value: "all", label: "Sin filtro" },
      { value: "urgent", label: "Urgente" },
      { value: "overdue", label: "Atrasada" },
    ],
    default: "all",
  },
  {
    key: "hideCompleted",
    label: "Ocultar tareas completadas",
    type: "checkbox",
    default: false,
  },
  {
    key: "refreshSeconds",
    label: "Refresco automático (segundos)",
    type: "number",
    default: 30,
    min: 5,
    max: 3600,
  },
];

const recentConfig: ConfigField[] = [
  {
    key: "base",
    label: "Carpeta base",
    type: "folder",
    default: "",
  },
  { key: "limit", label: "Límite", type: "number", default: 8, min: 1, max: 200 },
  { key: "showPath", label: "Mostrar carpeta", type: "checkbox", default: false },
];

const todayConfig: ConfigField[] = [
  {
    key: "label",
    label: "Texto del botón",
    type: "text",
    default: "Abrir nota de hoy",
    placeholder: "Abrir nota de hoy",
  },
  { key: "showDate", label: "Mostrar fecha", type: "checkbox", default: true },
];

const ramosConfig: ConfigField[] = [
  {
    key: "base",
    label: "Carpeta de ramos",
    type: "folder",
    default: "",
    hint: "Vacío = usar la carpeta académica del layout.",
  },
  {
    key: "scope",
    label: "Alcance",
    type: "select",
    options: [
      { value: "reciente", label: "Reciente" },
      { value: "todos", label: "Todos" },
    ],
    default: "reciente",
  },
  { key: "limit", label: "Límite por columna", type: "number", default: 5, min: 1, max: 100 },
  {
    key: "semester",
    label: "Semestre (vacío = todos)",
    type: "text",
    default: "",
    placeholder: "Todos los semestres",
  },
  {
    key: "statusFilter",
    label: "Estado",
    type: "select",
    options: [
      { value: "all", label: "Todos" },
      { value: "activo", label: "Activo" },
      { value: "pausado", label: "Pausado" },
      { value: "completado", label: "Completado" },
      { value: "archivado", label: "Archivado" },
    ],
    default: "all",
  },
  { key: "showColors", label: "Mostrar color del ramo", type: "checkbox", default: true },
  {
    key: "separations",
    label: "Separaciones por tag",
    type: "separations",
    default: defaultRamoSeparations(),
    hint: "Cada separación agrupa las notas del ramo que tengan alguno de sus tags (sin #). La primera que coincide gana; una separación sin tags recibe el resto.",
  },
];

const blocksConfig: ConfigField[] = [
  {
    key: "sections",
    label: "Secciones",
    type: "blocks",
    default: [],
  },
  { key: "limit", label: "Bloques por sección", type: "number", default: 5, min: 1, max: 100 },
  { key: "hideEmpty", label: "Ocultar secciones vacías", type: "checkbox", default: true },
];

const weekConfig: ConfigField[] = [
  {
    key: "dailyBase",
    label: "Carpeta de diarias",
    type: "folder",
    default: "",
    hint: "Vacío = usar la carpeta de diarias del layout.",
  },
  { key: "includeOverdue", label: "Incluir vencidas", type: "checkbox", default: false },
  {
    key: "weekStart",
    label: "Inicio de semana",
    type: "select",
    options: [
      { value: "monday", label: "Lunes" },
      { value: "sunday", label: "Domingo" },
    ],
    default: "monday",
  },
  { key: "includeWeekend", label: "Incluir fin de semana", type: "checkbox", default: true },
];

const progressConfig: ConfigField[] = [
  { key: "limit", label: "Proyectos a mostrar", type: "number", default: 5, min: 1, max: 100 },
  {
    key: "sort",
    label: "Orden",
    type: "select",
    options: [
      { value: "order", label: "Orden de Vikunja" },
      { value: "progress", label: "Mayor avance primero" },
      { value: "name", label: "Nombre A-Z" },
    ],
    default: "order",
  },
  {
    key: "hideCompletedProjects",
    label: "Ocultar proyectos completados (100%)",
    type: "checkbox",
    default: false,
  },
  { key: "showCounts", label: "Mostrar conteo de tareas", type: "checkbox", default: true },
  { key: "showNextDue", label: "Mostrar próxima fecha", type: "checkbox", default: true },
  { key: "showOverdue", label: "Mostrar atrasadas", type: "checkbox", default: true },
  {
    key: "refreshSeconds",
    label: "Refresco automático (segundos)",
    type: "number",
    default: 60,
    min: 5,
    max: 3600,
  },
];

const pinnedConfig: ConfigField[] = [
  {
    key: "paths",
    label: "Notas fijadas",
    type: "files",
    default: [],
    extensions: ["md"],
    hint: "Elegí notas del vault; también se pueden agregar desde el widget.",
  },
  { key: "showFolder", label: "Mostrar carpeta", type: "checkbox", default: true },
  {
    key: "limit",
    label: "Límite (0 = todas)",
    type: "number",
    default: 0,
    min: 0,
    max: 200,
  },
];

const statsConfig: ConfigField[] = [
  {
    key: "academicBase",
    label: "Carpeta académica",
    type: "folder",
    default: "",
    hint: "Vacío = usar la carpeta académica del layout.",
  },
  {
    key: "dailyBase",
    label: "Carpeta de diarias",
    type: "folder",
    default: "",
    hint: "Vacío = usar la carpeta de diarias del layout.",
  },
  {
    key: "metrics",
    label: "Métricas visibles",
    type: "multiselect",
    options: [
      { value: "total", label: "Total" },
      { value: "pinned", label: "Fijados" },
      { value: "closed", label: "Cerrados" },
      { value: "academic", label: "Académicos" },
      { value: "dailyThisMonth", label: "Diarias del mes" },
      { value: "typePercent", label: "% con type" },
    ],
    default: ["total", "pinned", "closed", "academic", "dailyThisMonth", "typePercent"],
  },
];

const PHOTO_EXTENSIONS = [
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "avif",
] as const;

const photoConfig: ConfigField[] = [
  {
    key: "folder",
    label: "Carpeta destino",
    type: "folder",
    default: DEFAULT_PHOTO_FOLDER,
    hint: "Carpeta donde se guardan las fotos nuevas.",
  },
  {
    key: "paths",
    label: "Imágenes del vault",
    type: "files",
    default: [],
    extensions: PHOTO_EXTENSIONS,
    hint: "Fotos existentes del vault que se muestran en la galería.",
  },
  {
    key: "columns",
    label: "Columnas (0 = automático)",
    type: "number",
    default: 0,
    min: 0,
    max: 6,
  },
  {
    key: "fit",
    label: "Ajuste de imagen",
    type: "select",
    options: [
      { value: "cover", label: "Recortar (cover)" },
      { value: "contain", label: "Contener (contain)" },
    ],
    default: "cover",
  },
  { key: "showNames", label: "Mostrar nombre de archivo", type: "checkbox", default: false },
];

/** Accesorios disponibles, en orden de catálogo. */
export const WIDGETS: WidgetDefinition[] = [
  {
    type: "tasks",
    name: "Tareas / Kanban",
    description: "Tablero de tareas por proyecto.",
    icon: "check-square",
    defaultSize: { w: 4, h: 4 },
    configSchema: tasksConfig,
    create: createTasksWidget,
  },
  {
    type: "recent",
    name: "Archivos recientes",
    description: "Últimas notas abiertas del vault.",
    icon: "clock",
    defaultSize: { w: 4, h: 4 },
    configSchema: recentConfig,
    create: createRecentWidget,
  },
  {
    type: "today",
    name: "Nota de hoy",
    description: "Acceso rápido a la nota diaria.",
    icon: "calendar-days",
    defaultSize: { w: 4, h: 3 },
    configSchema: todayConfig,
    create: createTodayWidget,
  },
  {
    type: "ramos",
    name: "Ramos académicos",
    description: "Ramos con estado y columnas configurables por tag.",
    icon: "graduation-cap",
    defaultSize: { w: 6, h: 4 },
    configSchema: ramosConfig,
    create: createRamosWidget,
  },
  {
    type: "stats",
    name: "Estadísticas",
    description: "Métricas del vault.",
    icon: "bar-chart",
    defaultSize: { w: 4, h: 3 },
    configSchema: statsConfig,
    create: createStatsWidget,
  },
  {
    type: "blocks",
    name: "Bloques de carpetas",
    description: "Listas configurables por carpeta.",
    icon: "folder-open",
    defaultSize: { w: 6, h: 4 },
    configSchema: blocksConfig,
    create: createBlocksWidget,
  },
  {
    type: "week",
    name: "Tareas de la semana",
    description: "Vista semanal de tareas.",
    icon: "calendar-range",
    defaultSize: { w: 4, h: 4 },
    configSchema: weekConfig,
    create: createWeekWidget,
  },
  {
    type: "progress",
    name: "Progreso de proyectos",
    description: "Avance de tus proyectos de Vikunja.",
    icon: "gauge",
    defaultSize: { w: 6, h: 4 },
    configSchema: progressConfig,
    create: createProjectsProgressWidget,
  },
  {
    type: "pinned",
    name: "Notas fijadas",
    description: "Accesos rápidos a notas del vault.",
    icon: "pin",
    defaultSize: { w: 4, h: 4 },
    configSchema: pinnedConfig,
    create: createPinnedNotesWidget,
  },
  {
    type: "photo",
    name: "Fotos",
    description: "Agrega y muestra fotos en tu home.",
    icon: "image",
    defaultSize: { w: 4, h: 4 },
    configSchema: photoConfig,
    create: createPhotoWidget,
  },
];

/** Catálogo expuesto al canvas y a los modales (sin fábricas). */
export const widgetCatalog: WidgetCatalog = {
  list: () => WIDGETS,
  get: (type: string) => WIDGETS.find((widget) => widget.type === type),
};

/** Busca la definición completa (incluye `create`) por tipo. */
export function findDefinition(type: string): WidgetDefinition | undefined {
  return WIDGETS.find((widget) => widget.type === type);
}
