var NecrosTasks = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // implementation/js/src/home/entry.js
  var entry_exports = {};
  __export(entry_exports, {
    createHomePreferences: () => createHomePreferences,
    createProjectWriter: () => createProjectWriter,
    createTaskIndex: () => createTaskIndex,
    createTaskRepository: () => createTaskRepository,
    createTaskWriter: () => createTaskWriter,
    mountHome: () => mountHome,
    openProjectDialog: () => openProjectDialog,
    openTaskDialog: () => openTaskDialog,
    parseFiles: () => parseFiles,
    projectIdFromTitle: () => projectIdFromTitle,
    readProjectRegistry: () => readProjectRegistry,
    selectHomeView: () => selectHomeView,
    upgradeTaskSchema: () => upgradeTaskSchema
  });

  // implementation/js/src/civil-date.js
  var MONTHS = /* @__PURE__ */ new Map([
    ["enero", 1],
    ["febrero", 2],
    ["marzo", 3],
    ["abril", 4],
    ["mayo", 5],
    ["junio", 6],
    ["julio", 7],
    ["agosto", 8],
    ["septiembre", 9],
    ["octubre", 10],
    ["noviembre", 11],
    ["diciembre", 12]
  ]);
  var ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var CIVIL_WITH_DE = /^(\d{1,2}) de ([a-záéíóúüñ]+)(?: de)? (\d{4})$/iu;
  var CIVIL_PLAIN = /^(\d{1,2}) ([a-záéíóúüñ]+) (\d{4})$/iu;
  function validGregorianDate(year, month, day) {
    if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day <= days[month - 1];
  }
  function normalizeCivilDate(value) {
    if (typeof value !== "string") return null;
    let year, month, day;
    const iso = ISO_DATE.exec(value);
    if (iso) {
      [, year, month, day] = iso.map((part, index) => index === 0 ? part : Number(part));
    } else {
      const civil = CIVIL_WITH_DE.exec(value) ?? CIVIL_PLAIN.exec(value);
      if (!civil) return null;
      day = Number(civil[1]);
      month = MONTHS.get(civil[2].toLocaleLowerCase("es"));
      year = Number(civil[3]);
      if (month === void 0) return null;
    }
    if (!validGregorianDate(year, month, day)) return null;
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // implementation/js/src/parser.js
  var TASK_ID = /^nv-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
  var PROJECT_ID = /^[a-z][a-z0-9-]*$/;
  var STATUSES = /* @__PURE__ */ new Set(["To do", "Doing", "Ready", "Done"]);
  var PRIORITIES = /* @__PURE__ */ new Set(["low", "medium", "high"]);
  var PROPERTY_ORDER = ["priority", "scheduled", "deadline", "remind", "completed"];
  var ZONE = "America/Santiago";
  var DATETIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})([+-])(\d{2}):(\d{2})$/;
  var TASK_LINE = /^( *)(- \[([ x])\] )(.*)$/;
  var IDENTITY = /^\[task_id:: ([^\]]+)\]\s+\[project_id:: ([^\]]+)\]\s+\[task_status:: ([^\]]+)\]\s+(.+)$/;
  var TASK_ID_PREFIX = /^\[task_id:: ([^\]]+)\]/;
  var PROJECT_PREFIX = /^\[project_id:: ([^\]]+)\]/;
  var STATUS_PREFIX = /^\[task_status:: ([^\]]+)\]/;
  var SUFFIX_PROPERTY = /^(.*) \[([a-z][a-z0-9_-]*):: ([^\]]*)\]$/;
  var RESERVED_PROPERTIES = /* @__PURE__ */ new Set(["task_id", "project_id", "task_status"]);
  var RESERVED_TITLE_TOKEN = /\[(?:task_id|project_id|task_status)::/;
  var utf8Encoder = new TextEncoder();
  function compareUtf8(a, b) {
    const left = utf8Encoder.encode(a);
    const right = utf8Encoder.encode(b);
    const length = Math.min(left.length, right.length);
    for (let i = 0; i < length; i++) {
      if (left[i] !== right[i]) return left[i] - right[i];
    }
    return left.length - right.length;
  }
  function diagnostic(source_path, line, code) {
    return { source_path, line, code };
  }
  function validDate(value) {
    return normalizeCivilDate(value) === value;
  }
  function offsetForZone(instant) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: ZONE,
      timeZoneName: "longOffset",
      year: "numeric"
    }).formatToParts(instant);
    const name = parts.find((part) => part.type === "timeZoneName")?.value;
    if (name === "GMT") return "+00:00";
    const match = /^GMT([+-]\d{2}:\d{2})$/.exec(name ?? "");
    return match?.[1] ?? null;
  }
  function normalizeDateTime(value) {
    const match = DATETIME.exec(value);
    if (!match) return { ok: false, code: "INVALID_DATETIME" };
    const [, datePart, hh, mm, ss, sign, offsetHour, offsetMinute] = match;
    if (!validDate(datePart)) return { ok: false, code: "INVALID_DATETIME" };
    const hour = Number(hh), minute = Number(mm), second = Number(ss);
    const offHour = Number(offsetHour), offMinute = Number(offsetMinute);
    if (hour > 23 || minute > 59 || second > 59 || offMinute > 59 || offHour > 14 || offHour === 14 && offMinute !== 0) {
      return { ok: false, code: "INVALID_DATETIME" };
    }
    const offset = `${sign}${offsetHour}:${offsetMinute}`;
    const instant = new Date(value);
    if (!Number.isFinite(instant.getTime())) return { ok: false, code: "INVALID_DATETIME" };
    if (offsetForZone(instant) !== offset) return { ok: false, code: "TIMEZONE_OFFSET_MISMATCH" };
    return { ok: true, value: instant.toISOString().replace(".000Z", "Z") };
  }
  function validateProperty(name, value) {
    if (name === "priority") {
      return PRIORITIES.has(value) ? { ok: true, value } : { ok: false, code: "INVALID_PRIORITY" };
    }
    if (name === "scheduled") {
      const normalized = normalizeCivilDate(value);
      return normalized ? { ok: true, value: normalized } : { ok: false, code: "INVALID_DATE" };
    }
    if (name === "deadline") {
      const normalized = normalizeCivilDate(value);
      if (normalized) return { ok: true, value: normalized };
    }
    if (name === "deadline" || name === "remind" || name === "completed") return normalizeDateTime(value);
    return { ok: false, code: "UNKNOWN_PROPERTY" };
  }
  function isFenceStart(line) {
    return /^ {0,3}(`{3,}|~{3,})/.exec(line);
  }
  function isFenceEnd(line, fence) {
    const char = fence[1][0];
    const min = fence[1].length;
    return new RegExp(`^ {0,3}${char === "`" ? "`" : "~"}{${min},}\\s*$`).test(line);
  }
  function parseManagedLine(source_path, lineNumber, line) {
    const diagnostics = [];
    const add = (code) => diagnostics.push(diagnostic(source_path, lineNumber, code));
    const match = TASK_LINE.exec(line);
    if (!match) return { candidate: null, task: null, diagnostics };
    const [, indent, , checkbox, body] = match;
    if (indent.length % 2 !== 0) {
      if (body.includes("[task_id::") || body.includes("[project_id::") || body.includes("[task_status::")) add("INVALID_INDENTATION");
      return { candidate: null, task: null, diagnostics };
    }
    if (!body.includes("[task_id::") && !body.includes("[project_id::") && !body.includes("[task_status::")) {
      return { candidate: null, task: null, diagnostics };
    }
    const idMatch = TASK_ID_PREFIX.exec(body);
    const rawId = idMatch?.[1] ?? null;
    const idValid = rawId !== null && TASK_ID.test(rawId);
    if (rawId === null) add("MISSING_TASK_ID");
    else if (!idValid) add("INVALID_TASK_ID");
    let rest = idMatch ? body.slice(idMatch[0].length).trimStart() : "";
    const projectMatch = PROJECT_PREFIX.exec(rest);
    const rawProject = projectMatch?.[1] ?? null;
    const projectValid = rawProject !== null && PROJECT_ID.test(rawProject);
    if (rawProject === null) add(rest.includes("[project_id::") ? "INVALID_PROJECT_ID" : "MISSING_PROJECT_ID");
    else if (!projectValid) add("INVALID_PROJECT_ID");
    if (projectMatch) rest = rest.slice(projectMatch[0].length).trimStart();
    const statusMatch = STATUS_PREFIX.exec(rest);
    const status = statusMatch?.[1] ?? null;
    if (status === null) add(rest.includes("[task_status::") ? "INVALID_TASK_STATUS" : "MISSING_TASK_STATUS");
    else if (!STATUSES.has(status)) add("INVALID_TASK_STATUS");
    if (statusMatch) rest = rest.slice(statusMatch[0].length).trimStart();
    const candidate = idValid ? { task_id: rawId, project_id: rawProject, source_path, line: lineNumber } : null;
    const identity = IDENTITY.exec(body);
    if (!identity || !idValid || !projectValid || !STATUSES.has(status ?? "")) {
      return { candidate, task: null, diagnostics };
    }
    let title = identity[4];
    const properties = [];
    while (true) {
      const propertyMatch = SUFFIX_PROPERTY.exec(title);
      if (!propertyMatch) break;
      properties.unshift({ name: propertyMatch[2], value: propertyMatch[3] });
      title = propertyMatch[1];
    }
    if (!title.trim()) add("EMPTY_TITLE");
    const reservedInTitle = RESERVED_TITLE_TOKEN.test(title) || properties.some((property) => RESERVED_PROPERTIES.has(property.name));
    if (reservedInTitle) add("RESERVED_PROPERTY_IN_TITLE");
    const names = properties.map((property) => property.name);
    for (const name of new Set(names)) {
      if (names.filter((candidateName) => candidateName === name).length > 1) add("DUPLICATE_PROPERTY");
    }
    const knownProperties = names.filter((name) => PROPERTY_ORDER.includes(name));
    for (let i = 1; i < knownProperties.length; i++) {
      if (PROPERTY_ORDER.indexOf(knownProperties[i - 1]) > PROPERTY_ORDER.indexOf(knownProperties[i])) {
        add("PROPERTY_ORDER_INVALID");
        break;
      }
    }
    const values = { priority: "medium", scheduled: null, deadline: null, remind: null, completed: null };
    const source_lexemes = {};
    for (const property of properties) {
      if (RESERVED_PROPERTIES.has(property.name)) continue;
      if (!PROPERTY_ORDER.includes(property.name)) {
        add("UNKNOWN_PROPERTY");
        continue;
      }
      const result = validateProperty(property.name, property.value);
      if (!result.ok) add(result.code);
      else {
        values[property.name] = result.value;
        source_lexemes[property.name] = property.value;
      }
    }
    if (status === "Done" !== (checkbox === "x")) add("CHECKBOX_STATUS_MISMATCH");
    if (status === "Done" && values.completed === null) add("DONE_REQUIRES_COMPLETED");
    if (status !== "Done" && values.completed !== null) add("COMPLETED_REQUIRES_DONE");
    if (diagnostics.length) return { candidate, task: null, diagnostics };
    return {
      candidate,
      task: {
        source_path,
        line: lineNumber,
        task_id: rawId,
        project_id: rawProject,
        task_status: status,
        title,
        priority: values.priority,
        scheduled: values.scheduled,
        deadline: values.deadline,
        remind: values.remind,
        completed: values.completed,
        source_lexemes
      },
      diagnostics
    };
  }
  function parseFiles(files) {
    const tasks = [];
    const diagnostics = [];
    const occurrences = /* @__PURE__ */ new Map();
    const candidates = [];
    for (const file of files) {
      let fence = null;
      const lines = file.content.split("\n");
      for (let index = 0; index < lines.length; index++) {
        let line = lines[index];
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (fence) {
          if (isFenceEnd(line, fence)) fence = null;
          continue;
        }
        const opener = isFenceStart(line);
        if (opener) {
          fence = opener;
          continue;
        }
        const parsed = parseManagedLine(file.source_path, index + 1, line);
        diagnostics.push(...parsed.diagnostics);
        if (parsed.candidate) {
          const entries = occurrences.get(parsed.candidate.task_id) ?? [];
          entries.push(parsed.candidate);
          occurrences.set(parsed.candidate.task_id, entries);
        }
        if (parsed.task) candidates.push(parsed.task);
      }
    }
    const duplicateIds = /* @__PURE__ */ new Set();
    for (const [taskId, entries] of occurrences) {
      if (entries.length < 2) continue;
      duplicateIds.add(taskId);
      const conflict = new Set(entries.map((entry) => entry.project_id)).size > 1;
      for (const entry of entries) {
        diagnostics.push(diagnostic(entry.source_path, entry.line, "DUPLICATE_TASK_ID"));
        if (conflict) diagnostics.push(diagnostic(entry.source_path, entry.line, "IDENTITY_CONFLICT"));
      }
    }
    for (const task of candidates) if (!duplicateIds.has(task.task_id)) tasks.push(task);
    tasks.sort((a, b) => compareUtf8(a.source_path, b.source_path) || a.line - b.line);
    diagnostics.sort((a, b) => compareUtf8(a.source_path, b.source_path) || a.line - b.line || compareUtf8(a.code, b.code));
    return { tasks, diagnostics };
  }

  // implementation/js/src/task-repository.js
  var STATUSES2 = ["To do", "Doing", "Ready", "Done"];
  var PRIORITIES2 = ["low", "medium", "high"];
  var DATE_FIELDS = ["scheduled", "deadline", "remind", "completed"];
  var TASK_FIELDS = ["source_path", "line", "task_id", "project_id", "task_status", "title", "priority", ...DATE_FIELDS];
  var ID = /^nv-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var PROJECT = /^[a-z][a-z0-9-]*$/;
  var encoder = new TextEncoder();
  var dayFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  function civilDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
    const date = /* @__PURE__ */ new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function utcInstant(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) || !civilDate(value.slice(0, 10))) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().replace(".000Z", "Z") === value;
  }
  function localDay(value) {
    if (civilDate(value)) return value;
    const parts = dayFormatter.formatToParts(new Date(value));
    const part = (name) => parts.find((entry) => entry.type === name).value;
    return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
  }
  function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  function requireValue(condition, message) {
    if (!condition) throw new TypeError(message);
  }
  function copyTask(task) {
    requireValue(object(task), "Task must be an object");
    requireValue(typeof task.source_path === "string" && task.source_path.length > 0, "Invalid source_path");
    requireValue(Number.isSafeInteger(task.line) && task.line > 0, "Invalid line");
    requireValue(typeof task.task_id === "string" && ID.test(task.task_id), "Invalid task_id");
    requireValue(typeof task.project_id === "string" && PROJECT.test(task.project_id), "Invalid project_id");
    requireValue(STATUSES2.includes(task.task_status), "Invalid task_status");
    requireValue(typeof task.title === "string" && task.title.trim().length > 0, "Invalid title");
    requireValue(PRIORITIES2.includes(task.priority), "Invalid priority");
    for (const field of DATE_FIELDS) {
      const value = task[field];
      const valid = field === "scheduled" ? civilDate(value) : field === "deadline" ? civilDate(value) || utcInstant(value) : utcInstant(value);
      requireValue(value === null || valid, `Invalid ${field}`);
    }
    requireValue(task.task_status === "Done" === (task.completed !== null), "completed must match Done");
    requireValue(object(task.source_lexemes) && Object.values(task.source_lexemes).every((value) => typeof value === "string"), "Invalid source_lexemes");
    return Object.freeze({
      ...Object.fromEntries(TASK_FIELDS.map((key) => [key, task[key]])),
      source_lexemes: Object.freeze({ ...task.source_lexemes })
    });
  }
  function compareBytes(left, right) {
    const a = encoder.encode(left), b = encoder.encode(right);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  }
  function dateFilter(input) {
    requireValue(object(input), "date must be an object");
    requireValue(Object.keys(input).every((key) => ["field", "on", "from", "to"].includes(key)), "Unknown date filter field");
    requireValue(DATE_FIELDS.includes(input.field), "Invalid date field");
    const has = (key) => Object.hasOwn(input, key);
    requireValue(has("on") ? !has("from") && !has("to") : has("from") && has("to"), "Use on or the complete from/to pair");
    if (has("on")) {
      requireValue(civilDate(input.on), "on must be a civil date");
      return { field: input.field, on: input.on };
    }
    const validate = ["scheduled", "deadline"].includes(input.field) ? civilDate : utcInstant;
    requireValue(validate(input.from) && validate(input.to), "Invalid date range endpoints");
    requireValue(input.from <= input.to, "from must not exceed to");
    return { field: input.field, from: input.from, to: input.to };
  }
  function filters(input) {
    requireValue(object(input), "filters must be an object");
    requireValue(Object.keys(input).every((key) => ["project_id", "task_status", "priority", "date"].includes(key)), "Unknown filter");
    const result = {};
    if (Object.hasOwn(input, "project_id")) {
      requireValue(typeof input.project_id === "string" && PROJECT.test(input.project_id), "Invalid project_id filter");
      result.project_id = input.project_id;
    }
    if (Object.hasOwn(input, "task_status")) {
      requireValue(STATUSES2.includes(input.task_status), "Invalid task_status filter");
      result.task_status = input.task_status;
    }
    if (Object.hasOwn(input, "priority")) {
      requireValue(PRIORITIES2.includes(input.priority), "Invalid priority filter");
      result.priority = input.priority;
    }
    if (Object.hasOwn(input, "date")) result.date = dateFilter(input.date);
    return result;
  }
  function matchesDate(task, query) {
    const value = task[query.field];
    if (value === null) return false;
    if ("on" in query) return localDay(value) === query.on;
    if (["scheduled", "deadline"].includes(query.field)) {
      const day = localDay(value);
      return day >= query.from && day <= query.to;
    }
    return value >= query.from && value < query.to;
  }
  function matches(task, query) {
    return Object.entries(query).every(([key, value]) => key === "date" ? matchesDate(task, value) : task[key] === value);
  }
  function timeContext(now) {
    requireValue(now instanceof Date && Number.isFinite(now.getTime()), "now must be a valid Date");
    return { instant: now.getTime(), day: localDay(now) };
  }
  function overdue(task, context) {
    if (task.task_status === "Done" || task.deadline === null) return false;
    return civilDate(task.deadline) ? task.deadline < context.day : Date.parse(task.deadline) < context.instant;
  }
  function dueToday(task, context) {
    return task.task_status !== "Done" && task.deadline !== null && localDay(task.deadline) === context.day;
  }
  function lastDay(day, days) {
    requireValue(Number.isSafeInteger(days) && days >= 0, "days must be an explicit non-negative integer");
    const date = /* @__PURE__ */ new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    requireValue(Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999, "days exceeds the civil date range");
    return date.toISOString().slice(0, 10);
  }
  function dueSoon(task, context, last) {
    if (task.task_status === "Done" || task.deadline === null || overdue(task, context)) return false;
    const day = localDay(task.deadline);
    return day > context.day && day <= last;
  }
  function createTaskRepository(input, options = {}) {
    requireValue(Array.isArray(input), "tasks must be an array");
    requireValue(object(options), "options must be an object");
    const clock = options.clock ?? (() => /* @__PURE__ */ new Date());
    requireValue(typeof clock === "function", "clock must be a function");
    const dueSoonDays = options.dueSoonDays;
    if (dueSoonDays !== void 0) requireValue(Number.isSafeInteger(dueSoonDays) && dueSoonDays >= 0, "Invalid dueSoonDays");
    const tasks = input.map(copyTask);
    const seen = /* @__PURE__ */ new Set(), duplicates = /* @__PURE__ */ new Set();
    for (const task of tasks) {
      if (seen.has(task.task_id)) duplicates.add(task.task_id);
      seen.add(task.task_id);
    }
    requireValue(duplicates.size === 0, `Duplicate task_id: ${[...duplicates].sort(compareBytes).join(", ")}`);
    tasks.sort((a, b) => compareBytes(a.source_path, b.source_path) || a.line - b.line || compareBytes(a.task_id, b.task_id));
    Object.freeze(tasks);
    const byId = new Map(tasks.map((task) => [task.task_id, task]));
    const select = (query) => Object.freeze(tasks.filter((task) => matches(task, query)));
    function specific(key, value, inputFilters) {
      const query = filters(inputFilters);
      const criterion = key === "date" ? dateFilter(value) : filters({ [key]: value })[key];
      requireValue(!Object.hasOwn(query, key) || JSON.stringify(query[key]) === JSON.stringify(criterion), `Contradictory ${key} filter`);
      return select({ ...query, [key]: criterion });
    }
    return Object.freeze({
      getById: (taskId) => byId.get(taskId) ?? null,
      getGlobal: (query = {}) => select(filters(query)),
      getByProject: (projectId, query = {}) => specific("project_id", projectId, query),
      getByStatus: (status, query = {}) => specific("task_status", status, query),
      getByPriority: (priority, query = {}) => specific("priority", priority, query),
      getByDate: (date, query = {}) => specific("date", date, query),
      getToday(now = clock()) {
        const context = timeContext(now);
        return Object.freeze(tasks.filter((task) => task.task_status !== "Done" && (task.scheduled === context.day || dueToday(task, context) || overdue(task, context))));
      },
      getDueToday(now = clock()) {
        const context = timeContext(now);
        return Object.freeze(tasks.filter((task) => dueToday(task, context)));
      },
      getDueSoon(now = clock(), days) {
        const context = timeContext(now), last = lastDay(context.day, days);
        return Object.freeze(tasks.filter((task) => dueSoon(task, context, last)));
      },
      getOverdue(now = clock()) {
        const context = timeContext(now);
        return Object.freeze(tasks.filter((task) => overdue(task, context)));
      },
      getCounts(query = {}, now = clock()) {
        const selected = select(filters(query));
        const context = timeContext(now);
        const last = dueSoonDays === void 0 ? null : lastDay(context.day, dueSoonDays);
        const by_status = Object.fromEntries(STATUSES2.map((status) => [status, 0]));
        const by_priority = Object.fromEntries(PRIORITIES2.map((priority) => [priority, 0]));
        let overdueCount = 0, dueTodayCount = 0, dueSoonCount = 0;
        for (const task of selected) {
          by_status[task.task_status]++;
          by_priority[task.priority]++;
          if (overdue(task, context)) overdueCount++;
          if (dueToday(task, context)) dueTodayCount++;
          if (last !== null && dueSoon(task, context, last)) dueSoonCount++;
        }
        return Object.freeze({ total: selected.length, by_status: Object.freeze(by_status), by_priority: Object.freeze(by_priority), overdue: overdueCount, due_today: dueTodayCount, due_soon: last === null ? null : dueSoonCount });
      }
    });
  }

  // implementation/js/src/obsidian/project-registry.js
  var FIELDS = ["project_id", "title", "root", "tasks_path", "kanban_path"];
  var PROJECT_COLOR = /^#[0-9a-f]{6}$/;
  var STATES = ["To do", "Doing", "Ready", "Done"];
  var isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  var isSafeVaultPath = (value) => typeof value === "string" && value === value.trim() && !/[\\\u0000-\u001f]/.test(value) && !/^(\/|[A-Za-z]:)/.test(value) && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
  var within = (path, root) => path.startsWith(`${root}/`);
  var projectRootsOverlap = (a, b) => isSafeVaultPath(a) && isSafeVaultPath(b) && (a === b || within(a, b) || within(b, a));
  function readProjectRegistry(frontmatter, vaultPaths) {
    if (!isRecord(frontmatter) || !Array.isArray(vaultPaths) || vaultPaths.some((p) => typeof p !== "string")) {
      throw new TypeError("Expected registry frontmatter and an array of vault paths");
    }
    const diagnostics = [], invalid = /* @__PURE__ */ new Set(), existing = new Set(vaultPaths);
    const diagnose = (index, code, message, field = null) => {
      invalid.add(index);
      diagnostics.push(Object.freeze({ index, code, message, field }));
    };
    if (!Array.isArray(frontmatter.projects)) {
      diagnose(-1, "INVALID_PROJECT_REGISTRY", "projects must be an explicit array");
      return Object.freeze({ projects: Object.freeze([]), diagnostics: Object.freeze(diagnostics) });
    }
    const rows = frontmatter.projects;
    rows.forEach((row, index) => {
      if (!isRecord(row) || Object.keys(row).some((key) => !FIELDS.includes(key) && key !== "color") || FIELDS.some((key) => typeof row[key] !== "string" || !row[key].trim()) || row.color !== void 0 && row.color !== null && (typeof row.color !== "string" || !PROJECT_COLOR.test(row.color)) || !/^[a-z][a-z0-9-]*$/.test(row.project_id)) {
        diagnose(index, "INVALID_PROJECT_RECORD", "A project requires an ID, title and three explicit paths");
        return;
      }
      for (const field of ["root", "tasks_path", "kanban_path"]) {
        if (!isSafeVaultPath(row[field])) diagnose(index, "INVALID_PROJECT_PATH", "Path must be a canonical vault-relative path", field);
        else if (!existing.has(row[field])) diagnose(index, "PROJECT_PATH_MISSING", "Declared path does not exist", field);
      }
      for (const field of ["tasks_path", "kanban_path"]) {
        if (!within(row[field], row.root)) diagnose(index, "DESTINATION_OUTSIDE_PROJECT", "Destination must be inside its project root", field);
        if (!row[field].endsWith(".md")) diagnose(index, "INVALID_PROJECT_PATH", "Destination must be a Markdown file", field);
      }
      if (row.tasks_path === row.kanban_path) diagnose(index, "PROJECT_DESTINATION_COLLISION", "Task data and view must be different notes");
    });
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        if (!isRecord(rows[i]) || !isRecord(rows[j])) continue;
        if (typeof rows[i].project_id === "string" && rows[i].project_id === rows[j].project_id) {
          for (const index of [i, j]) diagnose(index, "DUPLICATE_PROJECT_ID", `Repeated project ID: ${rows[i].project_id}`);
        }
        const firstDestinations = [rows[i].tasks_path, rows[i].kanban_path];
        const secondDestinations = [rows[j].tasks_path, rows[j].kanban_path];
        if (firstDestinations.some((path) => secondDestinations.includes(path))) {
          for (const index of [i, j]) diagnose(index, "PROJECT_DESTINATION_COLLISION", "Two projects cannot share the same task or kanban file");
        }
      }
    }
    return Object.freeze({
      projects: Object.freeze(rows.filter((_, index) => !invalid.has(index)).map((row) => Object.freeze({
        ...Object.fromEntries(FIELDS.map((field) => [field, row[field]])),
        ...typeof row.color === "string" ? { color: row.color } : {}
      }))),
      diagnostics: Object.freeze(diagnostics)
    });
  }
  function upgradeTaskSchema(frontmatter) {
    if (!isRecord(frontmatter)) throw new TypeError("Invalid schema frontmatter");
    const output = structuredClone(frontmatter);
    if (output.schema_version === 2 && isRecord(output.tasks) && output.tasks.schema_version === 1) return output;
    if (output.schema_version !== 1 || Object.hasOwn(output, "tasks")) throw new TypeError("Unsupported or ambiguous task schema");
    output.schema_version = 2;
    output.paths ??= {};
    if (output.paths.projects === "01.Proyectos") output.paths.projects = "01. Proyectos";
    output.tasks = {
      schema_version: 1,
      enabled: false,
      writes_enabled: false,
      states: [...STATES],
      timezone: "America/Santiago",
      registry_path: "99. Meta/config/projects.md",
      due_soon_days: null
    };
    return output;
  }

  // implementation/js/src/obsidian/task-index.js
  var services = /* @__PURE__ */ new WeakMap();
  var defaultClock = () => /* @__PURE__ */ new Date();
  var infrastructure = [".obsidian", ".trash", ".stversions", ".git"];
  var freezeMap = (entries) => Object.freeze(Object.fromEntries(entries));
  var freezeDiagnostics = (rows) => Object.freeze(rows.map((row) => Object.freeze({ ...row })));
  async function sha256(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function createTaskIndex({ vault, registry, exclusions = [], clock = defaultClock, dueSoonDays, scanPaths = null } = {}) {
    if (!vault?.getMarkdownFiles || !vault?.read || !vault?.on || !vault?.offref || !Array.isArray(registry?.projects) || !Array.isArray(registry?.diagnostics) || !Array.isArray(exclusions) || exclusions.some((path) => typeof path !== "string" || !path) || scanPaths !== null && (!Array.isArray(scanPaths) || scanPaths.some((path) => typeof path !== "string" || !path))) {
      throw new TypeError("Expected Vault, validated registry and explicit exclusion paths");
    }
    const key = JSON.stringify({ registry, exclusions, dueSoonDays, scanPaths });
    let group = services.get(vault);
    if (!group) services.set(vault, group = /* @__PURE__ */ new Set());
    let service = [...group].find((candidate) => candidate.key === key && candidate.clock === clock);
    if (!service) {
      service = makeService({ vault, registry, exclusions, clock, dueSoonDays, scanPaths });
      Object.assign(service, { key, clock, references: 0 });
      group.add(service);
    }
    service.references++;
    const subscriptions = /* @__PURE__ */ new Set();
    let disposed = false;
    return Object.freeze({
      getSnapshot: () => service.getSnapshot(),
      refresh: () => disposed ? Promise.reject(new Error("Index handle disposed")) : service.refresh(),
      subscribe(listener) {
        if (disposed || typeof listener !== "function") throw new TypeError("Expected live index and listener");
        const unsubscribe = service.subscribe(listener);
        subscriptions.add(unsubscribe);
        return () => {
          unsubscribe();
          subscriptions.delete(unsubscribe);
        };
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const unsubscribe of subscriptions) unsubscribe();
        subscriptions.clear();
        if (--service.references === 0) {
          service.dispose();
          group.delete(service);
        }
      }
    });
  }
  function makeService({ vault, registry: inputRegistry, exclusions, clock, dueSoonDays, scanPaths = null }) {
    const registry = Object.freeze({
      projects: Object.freeze(inputRegistry.projects.map((project) => Object.freeze({ ...project }))),
      diagnostics: freezeDiagnostics(inputRegistry.diagnostics)
    });
    const cache = /* @__PURE__ */ new Map(), dirty = /* @__PURE__ */ new Set(), failures = /* @__PURE__ */ new Map(), listeners = /* @__PURE__ */ new Set();
    const projectIds = new Set(registry.projects.map((project) => project.project_id));
    const excluded = (path) => path.split("/").some((part) => infrastructure.includes(part)) || exclusions.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
    const inScope = (path) => scanPaths === null || scanPaths.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
    const eligible = (path) => typeof path === "string" && path.endsWith(".md") && !excluded(path) && inScope(path);
    let initial = true, generation = 0, revision = 0, pending = null, disposed = false;
    let snapshot = Object.freeze({
      revision,
      repository: createTaskRepository([], { clock, dueSoonDays }),
      registry,
      diagnostics: freezeDiagnostics([{ code: "SCAN_REQUIRED" }]),
      complete: false,
      writable: false,
      sourceHashes: Object.freeze({ files: freezeMap([]), tasks: freezeMap([]) }),
      taskPreimages: freezeMap([])
    });
    const notify = () => {
      for (const listener of listeners) {
        try {
          listener(snapshot);
        } catch {
        }
      }
    };
    const invalidate = (...paths) => {
      if (disposed) return;
      let relevant = false;
      for (const path of paths) if (eligible(path)) {
        dirty.add(path);
        relevant = true;
      }
      if (!relevant) return;
      generation++;
      snapshot = Object.freeze({ ...snapshot, revision: ++revision, complete: false, writable: false });
      notify();
    };
    const refs = [
      vault.on("create", (file) => invalidate(file.path)),
      vault.on("modify", (file) => invalidate(file.path)),
      vault.on("delete", (file) => invalidate(file.path)),
      vault.on("rename", (file, oldPath) => invalidate(oldPath, file.path))
    ];
    async function buildSnapshot(start) {
      const result = parseFiles([...cache].map(([source_path, file]) => ({ source_path, content: file.content })));
      const diagnostics = [...registry.diagnostics, ...result.diagnostics, ...failures.values()];
      const preimages = [], taskHashes = [];
      for (const task of result.tasks) {
        if (!projectIds.has(task.project_id)) diagnostics.push({ code: "UNKNOWN_PROJECT_ID", source_path: task.source_path, line: task.line });
        const raw_line = cache.get(task.source_path).content.split(/\r?\n/)[task.line - 1];
        preimages.push([task.task_id, Object.freeze({ source_path: task.source_path, line_hint: task.line, raw_line })]);
        taskHashes.push([task.task_id, await sha256(raw_line)]);
      }
      for (const source_path of cache.keys()) {
        if (source_path.includes(".sync-conflict-")) diagnostics.push({ code: "SYNC_CONFLICT", source_path });
      }
      const stable = start === generation && dirty.size === 0 && !initial;
      if (!stable) diagnostics.push({ code: "INDEX_UNSTABLE" });
      const complete = stable && failures.size === 0;
      return Object.freeze({
        revision: ++revision,
        registry,
        repository: createTaskRepository(result.tasks, { clock, dueSoonDays }),
        diagnostics: freezeDiagnostics(diagnostics),
        complete,
        writable: complete && diagnostics.length === 0,
        sourceHashes: Object.freeze({ files: freezeMap([...cache].map(([path, file]) => [path, file.hash])), tasks: freezeMap(taskHashes) }),
        taskPreimages: freezeMap(preimages)
      });
    }
    async function scan() {
      for (const path of failures.keys()) dirty.add(path);
      for (let attempt = 0; attempt < 3 && !disposed; attempt++) {
        const start = generation;
        if (initial) {
          for (const file of vault.getMarkdownFiles()) if (eligible(file.path)) dirty.add(file.path);
          initial = false;
        }
        const paths = [...dirty];
        dirty.clear();
        for (const path of paths) {
          const file = vault.getAbstractFileByPath(path);
          if (!file) {
            cache.delete(path);
            failures.delete(path);
            continue;
          }
          try {
            const content = await vault.read(file);
            cache.set(path, { content, hash: await sha256(content) });
            failures.delete(path);
          } catch {
            failures.set(path, { code: "READ_FAILED", source_path: path });
          }
        }
        const candidate = await buildSnapshot(start);
        if (disposed) return snapshot;
        snapshot = candidate;
        if (start === generation && dirty.size === 0) {
          notify();
          return snapshot;
        }
      }
      notify();
      return snapshot;
    }
    return {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      refresh() {
        if (pending) return pending;
        if (!initial && dirty.size === 0 && failures.size === 0) return Promise.resolve(snapshot);
        pending = scan().finally(() => {
          pending = null;
        });
        return pending;
      },
      dispose() {
        disposed = true;
        refs.forEach((ref) => vault.offref(ref));
        listeners.clear();
      }
    };
  }

  // implementation/js/src/task-line.js
  var fields = ["priority", "scheduled", "deadline", "remind", "completed"];
  var editable = /* @__PURE__ */ new Set(["title", "project_id", "task_status", ...fields.slice(0, -1)]);
  function readLine(raw) {
    if (typeof raw !== "string" || /[\r\n]/.test(raw)) throw new TypeError("Expected one raw line without EOL");
    const result = parseFiles([{ source_path: "Task.md", content: raw }]);
    if (result.diagnostics.length || result.tasks.length !== 1) throw new TypeError("Invalid managed task line");
    return result.tasks[0];
  }
  function record(value) {
    return value && typeof value === "object" && !Array.isArray(value);
  }
  function santiagoTimestamp(now) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("Expected a valid Date");
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santiago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset"
    }).formatToParts(now);
    const part = (name) => parts.find((candidate) => candidate.type === name)?.value;
    const offset = part("timeZoneName")?.replace("GMT", "") || "+00:00";
    return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}${offset}`;
  }
  function patchTaskLine(rawLine, changes, { clock = () => /* @__PURE__ */ new Date() } = {}) {
    const task = readLine(rawLine);
    if (!record(changes) || Object.keys(changes).some((key) => !editable.has(key))) throw new TypeError("Unknown task field");
    for (const [key, value] of Object.entries(changes)) {
      if (value === null && fields.includes(key)) continue;
      if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) throw new TypeError(`Invalid ${key}`);
    }
    if (!Object.keys(changes).length) return rawLine;
    const properties = { ...task.source_lexemes };
    for (const name of fields.slice(0, -1)) {
      if (!Object.hasOwn(changes, name)) continue;
      if (changes[name] === null) delete properties[name];
      else properties[name] = changes[name];
    }
    const status = changes.task_status ?? task.task_status;
    if (status === "Done" && task.task_status !== "Done") properties.completed = santiagoTimestamp(clock());
    if (status !== "Done") delete properties.completed;
    const prefix = /^( *- \[[ x]\] \[task_id:: [^\]]+\]\s+\[project_id:: [^\]]+\]\s+\[task_status:: [^\]]+\]\s+)/.exec(rawLine)?.[1];
    if (!prefix) throw new TypeError("Invalid identity prefix");
    const identity = prefix.replace(/^( *- \[)[ x](\])/, `$1${status === "Done" ? "x" : " "}$2`).replace(`[project_id:: ${task.project_id}]`, `[project_id:: ${changes.project_id ?? task.project_id}]`).replace(`[task_status:: ${task.task_status}]`, `[task_status:: ${status}]`);
    const title = changes.title ?? task.title;
    const result = identity + title + fields.filter((name) => Object.hasOwn(properties, name)).map((name) => ` [${name}:: ${properties[name]}]`).join("");
    const parsed = readLine(result);
    if (parsed.title !== title || parsed.task_id !== task.task_id) throw new TypeError("Metadata cannot be embedded in the title");
    return result;
  }
  function createTaskLine({ task_id, project_id, title, fields: values = {} }) {
    if (!record(values) || Object.keys(values).some((key) => !fields.slice(0, -1).includes(key))) throw new TypeError("Invalid creation fields");
    const base = `- [ ] [task_id:: ${task_id}] [project_id:: ${project_id}] [task_status:: To do] ${title}`;
    if (readLine(base).title !== title) throw new TypeError("Invalid task title");
    return patchTaskLine(base, values);
  }

  // implementation/js/src/obsidian/task-writer.js
  var queues = /* @__PURE__ */ new WeakMap();
  var reject = (code, message) => Object.assign(new Error(message), { code });
  var failure = (error) => Object.freeze({ ok: false, code: error.code ?? "VALIDATION_ERROR", message: error.message });
  function createTaskWriter({ vault, index, registry, clock = () => /* @__PURE__ */ new Date(), newId = () => `nv-${crypto.randomUUID()}` }) {
    const projects = new Map(registry.projects.map((project) => [project.project_id, { ...project }]));
    let queue = queues.get(vault);
    if (!queue) queues.set(vault, queue = /* @__PURE__ */ new Map());
    const enqueue = (path, action) => {
      const next = (queue.get(path) ?? Promise.resolve()).then(action).catch(failure);
      queue.set(path, next);
      return next.finally(() => {
        if (queue.get(path) === next) queue.delete(path);
      });
    };
    async function write(path, taskId, transform) {
      if (typeof vault.process !== "function") throw reject("UNSAFE_WRITE_API", "Edici\xF3n deshabilitada: falta una API de escritura segura.");
      const snapshot = await index.refresh();
      if (!snapshot.complete || !snapshot.writable) throw reject("UNSAFE_SNAPSHOT", "Resuelve los diagn\xF3sticos antes de editar.");
      const file = vault.getAbstractFileByPath(path);
      if (!file) throw reject("SOURCE_MISSING", "La nota de origen ya no existe.");
      let writtenRaw;
      try {
        await vault.process(file, (content) => {
          const current = index.getSnapshot();
          if (!current.writable || current.revision !== snapshot.revision) throw reject("SNAPSHOT_CHANGED", "El \xEDndice cambi\xF3. Revisa la tarea antes de guardar.");
          const result = parseFiles([{ source_path: path, content }]);
          if (result.diagnostics.length || result.tasks.some((task2) => !projects.has(task2.project_id))) throw reject("SOURCE_CONFLICT", "El archivo actual contiene un conflicto.");
          const updated = transform(content, result.tasks, snapshot);
          const verified = parseFiles([{ source_path: path, content: updated }]);
          const task = verified.tasks.find((candidate) => candidate.task_id === taskId);
          if (verified.diagnostics.length || !task) throw reject("INVALID_PATCH", "El parche no conserva el contrato de tareas.");
          writtenRaw = updated.split(/\r?\n/)[task.line - 1];
          return updated;
        });
      } catch (error) {
        throw error.code ? error : reject("WRITE_REFUSED", "No se pudo guardar de forma segura. Abre la nota de origen.");
      }
      const after = await index.refresh();
      if (!after.writable || after.taskPreimages[taskId]?.raw_line !== writtenRaw) throw reject("POST_WRITE_CONFLICT", "La acci\xF3n pudo guardarse, pero el \xEDndice posterior tiene un conflicto. Revisa el origen; no repitas a ciegas.");
      return Object.freeze({ ok: true, task_id: taskId, revision: after.revision });
    }
    return Object.freeze({
      async update({ task_id, expected, changes } = {}) {
        if (!expected || typeof expected.source_path !== "string" || typeof expected.raw_line !== "string") return failure(reject("PREIMAGE_REQUIRED", "Falta la preimagen de la tarea."));
        return enqueue(expected.source_path, () => write(expected.source_path, task_id, (content, tasks, snapshot) => {
          const task = tasks.find((candidate) => candidate.task_id === task_id);
          const indexed = snapshot.repository.getById(task_id);
          if (!task || !indexed || indexed.source_path !== expected.source_path) throw reject("SOURCE_CHANGED", "La tarea cambi\xF3 de origen.");
          const pieces = content.split(/(\r?\n)/), position = (task.line - 1) * 2;
          if (pieces[position] !== expected.raw_line) throw reject("PREIMAGE_CHANGED", "La tarea cambi\xF3 desde que abriste el editor. Conserva tus cambios y revisa el origen.");
          if (changes?.project_id !== void 0 && !projects.has(changes.project_id)) throw reject("UNKNOWN_PROJECT_ID", "Selecciona un proyecto registrado.");
          pieces[position] = patchTaskLine(pieces[position], changes, { clock });
          return pieces.join("");
        }));
      },
      async create({ project_id, title, fields: fields2 = {} } = {}) {
        try {
          const project = projects.get(project_id);
          if (!project) throw reject("UNKNOWN_PROJECT_ID", "Selecciona un proyecto y un destino registrados.");
          const task_id = newId();
          const line = createTaskLine({ task_id, project_id, title, fields: fields2 });
          return await enqueue(project.tasks_path, () => write(project.tasks_path, task_id, (content, tasks, snapshot) => {
            if (tasks.some((task) => task.task_id === task_id) || snapshot.repository.getById(task_id)) throw reject("DUPLICATE_TASK_ID", "El ID ya existe.");
            const eol = /\r?\n/.exec(content)?.[0] ?? "\n";
            const result = content + (content && !content.endsWith("\n") ? eol : "") + line + eol;
            if (!parseFiles([{ source_path: project.tasks_path, content: result }]).tasks.some((task) => task.task_id === task_id)) throw reject("INVALID_DESTINATION", "El destino no admite una tarea al final. Revisa los bloques de c\xF3digo.");
            return result;
          }));
        } catch (error) {
          return failure(error);
        }
      }
    });
  }

  // implementation/js/src/obsidian/project-writer.js
  var queues2 = /* @__PURE__ */ new WeakMap();
  var failure2 = (code, message) => Object.freeze({ ok: false, code, message });
  var reject2 = (code, message) => Object.assign(new Error(message), { code });
  function normalizeProjectColor(value) {
    if (typeof value !== "string") return null;
    const hex = value.trim().replace(/^#/, "");
    return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toLowerCase()}` : null;
  }
  function projectIdFromTitle(title) {
    if (typeof title !== "string") return "";
    return title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  var tasksTemplate = (title) => `# Tareas \u2014 ${title}

`;
  var kanbanTemplate = (project) => `---
type: kanban_view
project_id: ${project.project_id}
---
# Kanban \u2014 ${project.title}

\`\`\`dataviewjs
await dv.view("99. Meta/dashboard/tasks", { project_id: "${project.project_id}", writesEnabled: false });
\`\`\`
`;
  function diagnosticError(diagnostics) {
    const diagnostic2 = diagnostics[0];
    return reject2(diagnostic2?.code ?? "INVALID_PROJECT_REGISTRY", diagnostic2?.message ?? "El registro de proyectos no es v\xE1lido.");
  }
  function createProjectWriter({ vault, fileManager, registryFile, registry } = {}) {
    let currentRegistry = registry;
    const supported = vault && typeof vault.createFolder === "function" && typeof vault.create === "function" && typeof vault.delete === "function" && typeof vault.getAbstractFileByPath === "function" && typeof vault.getAllLoadedFiles === "function" && typeof fileManager?.processFrontMatter === "function" && registryFile?.path && Array.isArray(registry?.projects) && Array.isArray(registry?.diagnostics);
    const enqueue = (action) => {
      const previous = queues2.get(vault) ?? Promise.resolve();
      const next = previous.catch(() => {
      }).then(action);
      queues2.set(vault, next);
      return next.finally(() => {
        if (queues2.get(vault) === next) queues2.delete(vault);
      });
    };
    async function rollback(root) {
      const created = vault.getAbstractFileByPath(root);
      if (created) await vault.delete(created, true);
    }
    async function create(input = {}) {
      if (!supported) return failure2("UNSUPPORTED_VAULT", "Obsidian no ofrece las APIs necesarias para crear proyectos.");
      return enqueue(async () => {
        const title = typeof input.title === "string" ? input.title.trim() : "";
        const root = input.root;
        const projectId = projectIdFromTitle(title);
        if (!/^[a-z][a-z0-9-]*$/.test(projectId)) return failure2("INVALID_PROJECT_ID", "El t\xEDtulo no produce un identificador de proyecto v\xE1lido.");
        if (!isSafeVaultPath(root)) return failure2("INVALID_PROJECT_PATH", "La carpeta debe ser una ruta relativa y can\xF3nica del vault.");
        if (currentRegistry.diagnostics.length) return failure2("INVALID_PROJECT_REGISTRY", "El registro actual contiene errores.");
        if (currentRegistry.projects.some((project2) => project2.project_id === projectId)) {
          return failure2("DUPLICATE_PROJECT_ID", `Ya existe el proyecto ${projectId}.`);
        }
        if (vault.getAbstractFileByPath(root)) return failure2("PROJECT_PATH_EXISTS", "La carpeta del proyecto ya existe.");
        if (currentRegistry.projects.some((project2) => projectRootsOverlap(project2.root, root))) {
          return failure2("OVERLAPPING_PROJECT_ROOT", "La carpeta se superpone con otro proyecto registrado.");
        }
        const project = Object.freeze({
          project_id: projectId,
          title,
          root,
          tasks_path: `${root}/Tasks.md`,
          kanban_path: `${root}/Kanban.md`
        });
        let createdRoot = false;
        try {
          await vault.createFolder(root);
          createdRoot = true;
          await vault.create(project.tasks_path, tasksTemplate(title));
          await vault.create(project.kanban_path, kanbanTemplate(project));
        } catch (error) {
          if (createdRoot) {
            try {
              await rollback(root);
            } catch {
              return failure2("ROLLBACK_FAILED", "Fall\xF3 la creaci\xF3n y tambi\xE9n la reversi\xF3n de la carpeta nueva.");
            }
          }
          return failure2("PROJECT_CREATE_FAILED", error.message);
        }
        let validatedRegistry;
        try {
          await fileManager.processFrontMatter(registryFile, (frontmatter) => {
            if (!Array.isArray(frontmatter.projects)) throw reject2("INVALID_PROJECT_REGISTRY", "projects debe ser una lista expl\xEDcita.");
            frontmatter.projects.push({ ...project });
            const paths = vault.getAllLoadedFiles().map((file) => file.path);
            const next = readProjectRegistry(frontmatter, paths);
            if (next.diagnostics.length) throw diagnosticError(next.diagnostics);
            validatedRegistry = next;
          });
        } catch (error) {
          try {
            await rollback(root);
          } catch {
            return failure2("ROLLBACK_FAILED", "Fall\xF3 el registro y tambi\xE9n la reversi\xF3n de la carpeta nueva.");
          }
          return failure2(error.code ?? "PROJECT_REGISTRY_WRITE_FAILED", error.message);
        }
        if (!validatedRegistry) {
          try {
            await rollback(root);
          } catch {
            return failure2("ROLLBACK_FAILED", "No se pudo validar el registro ni revertir la carpeta nueva.");
          }
          return failure2("PROJECT_REGISTRY_WRITE_FAILED", "Obsidian no confirm\xF3 la actualizaci\xF3n del registro.");
        }
        currentRegistry = validatedRegistry;
        return Object.freeze({ ok: true, project, registry: validatedRegistry });
      });
    }
    return Object.freeze({ create });
  }

  // implementation/js/src/home/dialogs.js
  function openTaskDialog({ container, projects, writer, task = null, preimage = null, projectId = null, onSaved = () => {
  } }) {
    const document = container.ownerDocument, opener = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "nv-dialog";
    const heading = document.createElement("h2");
    heading.textContent = task ? "Editar tarea" : "Nueva tarea";
    heading.id = `nv-editor-${crypto.randomUUID()}`;
    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.setAttribute("aria-modal", "true");
    const form = document.createElement("form");
    form.className = "nv-form";
    const controls = {};
    function input(name, labelText, value = "", choices = null) {
      const label = document.createElement("label");
      label.textContent = labelText;
      const control = document.createElement(choices ? "select" : "input");
      control.name = name;
      if (choices) for (const [value2, text] of choices) {
        const option = document.createElement("option");
        option.value = value2;
        option.textContent = text;
        control.append(option);
      }
      else control.type = "text";
      control.value = value;
      label.append(control);
      form.append(label);
      controls[name] = control;
      return control;
    }
    input("title", "T\xEDtulo", task?.title ?? "").autofocus = true;
    input(
      "project_id",
      "Proyecto",
      task?.project_id ?? projectId ?? (projects.length === 1 ? projects[0].project_id : ""),
      [["", "Selecciona un proyecto"], ...projects.map((project) => [project.project_id, project.title])]
    );
    const destination = document.createElement("p");
    destination.className = "nv-destination";
    form.append(destination);
    function showDestination() {
      destination.textContent = task ? preimage?.source_path ?? "Origen no disponible" : projects.find((project) => project.project_id === controls.project_id.value)?.tasks_path ?? "Selecciona un proyecto registrado";
    }
    controls.project_id.addEventListener("change", showDestination);
    showDestination();
    if (task) input("task_status", "Avance", task.task_status, ["To do", "Doing", "Ready", "Done"].map((value) => [value, value]));
    input("priority", "Prioridad", task?.priority ?? "medium", [["low", "Baja"], ["medium", "Media"], ["high", "Urgente"]]);
    input("scheduled", "Programada", task?.source_lexemes.scheduled ?? "");
    input("deadline", "Vencimiento", task?.source_lexemes.deadline ?? "");
    input("remind", "Recordatorio", task?.source_lexemes.remind ?? "");
    const help = document.createElement("p");
    help.className = "nv-help";
    help.id = `${heading.id}-help`;
    help.textContent = "Programada y vencimiento: YYYY-MM-DD o una fecha como 3 de noviembre de 2026. Recordatorio: instante con segundos y offset de Santiago, por ejemplo 2026-11-18T18:00:00-03:00. Un vencimiento no crea un aviso.";
    for (const name of ["scheduled", "deadline", "remind"]) controls[name].setAttribute("aria-describedby", help.id);
    form.append(help);
    const note = document.createElement("p");
    note.className = "nv-help";
    note.textContent = "El borrado permanente no est\xE1 disponible.";
    form.append(note);
    const error = document.createElement("p");
    error.setAttribute("role", "alert");
    error.className = "nv-error";
    error.hidden = true;
    form.append(error);
    const actions = document.createElement("div");
    actions.className = "nv-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "nv-primary";
    save.textContent = "Guardar";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    actions.append(save, cancel);
    form.append(actions);
    dialog.append(heading, form);
    container.append(dialog);
    let busy = false, disposed = false;
    function dispose() {
      if (disposed) return;
      disposed = true;
      dialog.remove();
      if (opener?.isConnected) opener.focus();
      else container.querySelector("button:not(:disabled)")?.focus();
    }
    const close = () => {
      if (!busy) {
        dialog.close();
        dispose();
      }
    };
    cancel.addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => {
      if (busy) event.preventDefault();
    });
    dialog.addEventListener("close", dispose);
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const targets = [...dialog.querySelectorAll("input,select,button")].filter((element) => !element.disabled);
      const first = targets[0], last = targets.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || disposed) return;
      error.hidden = true;
      const title = controls.title.value, project_id = controls.project_id.value;
      const fields2 = Object.fromEntries(["priority", "scheduled", "deadline", "remind"].map((name) => [name, controls[name].value || null]));
      const changes = { title, project_id, ...fields2, ...task ? { task_status: controls.task_status.value } : {} };
      const creationFields = Object.fromEntries(Object.entries(fields2).filter(([, value]) => value !== null));
      try {
        if (!projects.some((project) => project.project_id === project_id)) throw new TypeError("Proyecto no registrado");
        if (task) patchTaskLine(preimage?.raw_line, changes);
        else createTaskLine({ task_id: "nv-00000000-0000-4000-8000-000000000000", project_id, title, fields: creationFields });
      } catch {
        error.textContent = "Revisa el t\xEDtulo, el proyecto y los campos de fecha. Cada instante requiere un offset v\xE1lido de Santiago.";
        error.hidden = false;
        return;
      }
      busy = true;
      save.disabled = true;
      cancel.disabled = true;
      form.setAttribute("aria-busy", "true");
      try {
        const result = task ? await writer.update({ task_id: task.task_id, expected: preimage, changes }) : await writer.create({ project_id, title, fields: creationFields });
        if (result.ok) {
          busy = false;
          close();
          onSaved(result);
        } else {
          error.textContent = result.message;
          error.hidden = false;
        }
      } catch {
        error.textContent = "No se pudo guardar. Conserva tus cambios y revisa la nota de origen.";
        error.hidden = false;
      } finally {
        busy = false;
        save.disabled = false;
        cancel.disabled = false;
        form.removeAttribute("aria-busy");
      }
    });
    dialog.showModal();
    controls.title.focus();
    return Object.freeze({ dialog, close, dispose });
  }

  // implementation/js/src/home/project-dialog.js
  function openProjectDialog({ container, writer, onSaved = () => {
  } }) {
    const document = container.ownerDocument, opener = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "nv-dialog";
    const heading = document.createElement("h2");
    heading.textContent = "Agregar proyecto";
    heading.id = `nv-project-editor-${crypto.randomUUID()}`;
    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.setAttribute("aria-modal", "true");
    const form = document.createElement("form");
    form.className = "nv-form";
    const controls = {};
    function input(name, labelText, { value = "", readOnly = false } = {}) {
      const label = document.createElement("label");
      label.textContent = labelText;
      const control = document.createElement("input");
      control.type = "text";
      control.name = name;
      control.value = value;
      control.readOnly = readOnly;
      label.append(control);
      form.append(label);
      controls[name] = control;
      return control;
    }
    input("title", "Nombre").autofocus = true;
    input("root", "Carpeta", { value: "01. Proyectos" });
    const preview = document.createElement("div");
    preview.className = "nv-project-preview";
    form.append(preview);
    function previewInput(name, labelText) {
      const label = document.createElement("label");
      label.textContent = labelText;
      const control = document.createElement("input");
      control.type = "text";
      control.name = name;
      control.readOnly = true;
      label.append(control);
      preview.append(label);
      controls[name] = control;
    }
    previewInput("project_id", "Identificador");
    previewInput("tasks_path", "Archivo de tareas");
    previewInput("kanban_path", "Vista Kanban");
    const colorField = document.createElement("div");
    colorField.className = "nv-color-field";
    const colorLabel = document.createElement("span");
    colorLabel.className = "nv-color-field__label";
    colorLabel.textContent = "Color";
    const picker = document.createElement("div");
    picker.className = "nv-color-picker";
    const swatches = document.createElement("div");
    swatches.className = "nv-color-picker__swatches";
    swatches.setAttribute("role", "group");
    swatches.setAttribute("aria-label", "Colores sugeridos");
    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.className = "nv-color-picker__input";
    colorInput.setAttribute("aria-label", "Color personalizado");
    const colorValue = document.createElement("span");
    colorValue.className = "nv-color-picker__value";
    const colorSwatches = /* @__PURE__ */ new Map();
    const setColor = (raw) => {
      const normalized = normalizeProjectColor(raw) ?? "#4a90d9";
      colorInput.value = normalized;
      colorValue.textContent = normalized.toUpperCase();
      for (const [hex, swatch] of colorSwatches) {
        swatch.setAttribute("aria-pressed", String(hex === normalized));
      }
    };
    for (const preset of ["#4a90d9", "#d9a84a", "#4ad97a", "#a84ad9", "#d94a4a", "#4ad9d9"]) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "nv-color-picker__swatch";
      swatch.style.setProperty("--nv-swatch-color", preset);
      swatch.title = preset.toUpperCase();
      swatch.dataset.nvProjectColor = preset;
      swatch.setAttribute("aria-label", `Color ${preset.toUpperCase()}`);
      swatch.setAttribute("aria-pressed", "false");
      swatch.addEventListener("click", () => setColor(preset));
      colorSwatches.set(preset, swatch);
      swatches.appendChild(swatch);
    }
    const customColor = document.createElement("label");
    customColor.className = "nv-color-picker__custom";
    customColor.append(colorInput, colorValue);
    picker.append(swatches, customColor);
    colorField.append(colorLabel, picker);
    setColor("#4a90d9");
    colorInput.addEventListener("input", () => setColor(colorInput.value));
    colorInput.addEventListener("change", () => setColor(colorInput.value));
    form.append(colorField);
    const help = document.createElement("p");
    help.className = "nv-help";
    help.textContent = "La carpeta es relativa al vault. Se crear\xE1n Tasks.md y Kanban.md dentro de ella.";
    form.append(help);
    const error = document.createElement("p");
    error.className = "nv-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    form.append(error);
    const actions = document.createElement("div");
    actions.className = "nv-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "nv-primary";
    save.textContent = "Crear proyecto";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    actions.append(save, cancel);
    form.append(actions);
    dialog.append(heading, form);
    container.append(dialog);
    let busy = false, disposed = false;
    function updatePreview() {
      const id = projectIdFromTitle(controls.title.value.trim()), root = controls.root.value;
      controls.project_id.value = id;
      controls.tasks_path.value = root ? `${root}/Tasks.md` : "";
      controls.kanban_path.value = root ? `${root}/Kanban.md` : "";
    }
    controls.title.addEventListener("input", updatePreview);
    controls.root.addEventListener("input", updatePreview);
    updatePreview();
    function dispose() {
      if (disposed) return;
      disposed = true;
      dialog.remove();
      if (opener?.isConnected) opener.focus();
      else container.querySelector("button:not(:disabled)")?.focus();
    }
    const close = () => {
      if (!busy) {
        dialog.close();
        dispose();
      }
    };
    cancel.addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => {
      if (busy) event.preventDefault();
    });
    dialog.addEventListener("close", dispose);
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const targets = [...dialog.querySelectorAll("input,button")].filter((element) => !element.disabled);
      const first = targets[0], last = targets.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || disposed) return;
      error.hidden = true;
      const title = controls.title.value.trim(), root = controls.root.value;
      const projectId = projectIdFromTitle(title);
      if (!/^[a-z][a-z0-9-]*$/.test(projectId) || !isSafeVaultPath(root)) {
        error.textContent = "Revisa el nombre y la carpeta. Usa una ruta relativa del vault sin segmentos vac\xEDos.";
        error.hidden = false;
        return;
      }
      busy = true;
      form.setAttribute("aria-busy", "true");
      for (const control of [...form.querySelectorAll("input,button")]) control.disabled = true;
      try {
        const color = normalizeProjectColor(colorInput.value) ?? "#4a90d9";
        const result = await writer.create({ title, root, color });
        if (result.ok) {
          busy = false;
          close();
          onSaved(result);
        } else {
          error.textContent = result.message;
          error.hidden = false;
        }
      } catch {
        error.textContent = "No se pudo crear el proyecto. Conserva los datos y revisa el registro.";
        error.hidden = false;
      } finally {
        busy = false;
        form.removeAttribute("aria-busy");
        for (const control of [...form.querySelectorAll("input,button")]) control.disabled = false;
      }
    });
    dialog.showModal();
    controls.title.focus();
    return Object.freeze({ dialog, close, dispose });
  }

  // implementation/js/src/home/preferences.js
  var views = ["today", "project", "global"];
  function createHomePreferences({ app, projectIds = [], key: storageKey = "necros-home:v1", persist = true } = {}) {
    const defaults = { view: "today", project_id: null, urgent: false, overdue: false };
    function validate(value) {
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((name) => !Object.hasOwn(defaults, name)) || !views.includes(value.view) || value.project_id !== null && !projectIds.includes(value.project_id) || typeof value.urgent !== "boolean" || typeof value.overdue !== "boolean") throw new TypeError("Invalid Home preference");
      return Object.freeze({ ...value });
    }
    let current = Object.freeze({ ...defaults });
    if (persist) try {
      const stored = app?.loadLocalStorage?.(storageKey);
      if (stored !== null && stored !== void 0) {
        const { column: _legacyColumn, ...migrated } = stored;
        current = validate({ ...defaults, ...migrated });
      }
    } catch {
    }
    return Object.freeze({
      get: () => current,
      set(patch) {
        current = validate({ ...current, ...patch });
        if (persist) try {
          app?.saveLocalStorage?.(storageKey, { ...current });
        } catch {
        }
        return current;
      }
    });
  }

  // implementation/js/src/home/task-drag.js
  var interactiveSelector = 'button,input,select,textarea,a,[contenteditable]:not([contenteditable="false"])';
  var pointerThreshold = 6;
  var touchThreshold = 8;
  var touchDelay = 350;
  var edgeSize = 48;
  var maximumScrollStep = 18;
  var taskTitle = (card) => card.querySelector(".nv-task-title")?.textContent?.trim() || "Tarea";
  function createTaskDragController({ root, window, onDrop, announce = () => {
  } }) {
    const document = root.ownerDocument;
    let gesture = null, disposed = false, suppressUntil = 0, touchMoveBlocking = false;
    const clearHold = () => {
      if (!gesture?.holdTimer) return;
      window.clearTimeout(gesture.holdTimer);
      gesture.holdTimer = 0;
    };
    const clearAutoScroll = () => {
      if (!gesture?.scrollFrame) return;
      window.cancelAnimationFrame(gesture.scrollFrame);
      gesture.scrollFrame = 0;
    };
    const removeTarget = () => {
      if (gesture?.target) {
        delete gesture.target.dataset.dropTarget;
        if (gesture.targetHeading) gesture.targetHeading.textContent = gesture.targetHeadingText;
      }
      if (gesture) {
        gesture.target = null;
        gesture.targetHeading = null;
        gesture.targetHeadingText = "";
      }
    };
    const removeGhost = () => {
      gesture?.ghost?.remove();
      gesture?.layer?.remove();
      if (gesture) {
        gesture.ghost = null;
        gesture.layer = null;
      }
    };
    const releaseCapture = () => {
      if (!gesture?.capture?.hasPointerCapture?.(gesture.pointerId)) return;
      try {
        gesture.capture.releasePointerCapture(gesture.pointerId);
      } catch {
      }
    };
    const clear = ({ announceCancel = false } = {}) => {
      if (!gesture) return;
      const wasActive = gesture.active;
      const wasActiveTouch = wasActive && gesture.touchId !== null;
      clearHold();
      clearAutoScroll();
      removeTarget();
      removeGhost();
      delete gesture.card.dataset.dragging;
      if (wasActive) gesture.board.style.scrollSnapType = gesture.scrollSnapType;
      releaseCapture();
      gesture = null;
      if (wasActiveTouch) setTouchMoveBlocking(false);
      if (wasActiveTouch) suppressUntil = Date.now() + 750;
      if (announceCancel && wasActive) announce("Movimiento cancelado.");
    };
    const sanitizeGhost = (card) => {
      const ghost = card.cloneNode(true);
      ghost.classList.add("nv-drag-ghost");
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      delete ghost.dataset.taskId;
      delete ghost.dataset.taskStatus;
      delete ghost.dataset.dragEnabled;
      delete ghost.dataset.dragging;
      for (const element of [ghost, ...ghost.querySelectorAll("*")]) {
        element.removeAttribute("id");
        element.removeAttribute("data-nv-focus");
        element.removeAttribute("tabindex");
      }
      for (const control of [...ghost.querySelectorAll(interactiveSelector)]) {
        const text = document.createElement("span");
        text.textContent = control.textContent;
        control.replaceWith(text);
      }
      return ghost;
    };
    const positionGhost = (point) => {
      if (!gesture?.ghost) return;
      gesture.ghost.style.left = `${point.clientX - gesture.offsetX}px`;
      gesture.ghost.style.top = `${point.clientY - gesture.offsetY}px`;
    };
    const targetAt = (x, y) => {
      const element = document.elementFromPoint(x, y);
      const column = element?.closest?.(".nv-column[data-status]");
      return column && gesture?.board.contains(column) ? column : null;
    };
    const setTarget = (column) => {
      if (column === gesture?.target) return;
      removeTarget();
      if (!gesture || !column || column.dataset.status === gesture.fromStatus) return;
      gesture.target = column;
      gesture.targetHeading = column.querySelector(".nv-column-heading");
      gesture.targetHeadingText = gesture.targetHeading?.textContent ?? "";
      if (gesture.targetHeading) gesture.targetHeading.textContent = `Soltar en ${column.dataset.statusLabel}`;
      column.dataset.dropTarget = "true";
      announce(`Soltar en ${column.dataset.statusLabel}.`);
    };
    const autoScroll = () => {
      if (!gesture?.active) return;
      const { board, lastX, lastY } = gesture;
      const bounds = board.getBoundingClientRect();
      let step = 0;
      if (lastX < bounds.left + edgeSize) {
        step = -Math.ceil(maximumScrollStep * Math.min(1, (bounds.left + edgeSize - lastX) / edgeSize));
      } else if (lastX > bounds.right - edgeSize) {
        step = Math.ceil(maximumScrollStep * Math.min(1, (lastX - (bounds.right - edgeSize)) / edgeSize));
      }
      const maximum = Math.max(0, board.scrollWidth - board.clientWidth);
      const next = Math.max(0, Math.min(maximum, board.scrollLeft + step));
      if (next !== board.scrollLeft) {
        board.scrollLeft = next;
        setTarget(targetAt(lastX, lastY));
      }
      gesture.scrollFrame = window.requestAnimationFrame(autoScroll);
    };
    const activate = (point) => {
      if (!gesture || gesture.active || !gesture.card.isConnected || gesture.card.dataset.dragEnabled !== "true") {
        clear();
        return;
      }
      clearHold();
      gesture.active = true;
      if (gesture.touchId !== null) setTouchMoveBlocking(true);
      gesture.lastX = point.clientX;
      gesture.lastY = point.clientY;
      window.getSelection?.()?.removeAllRanges();
      gesture.card.dataset.dragging = "true";
      gesture.scrollSnapType = gesture.board.style.scrollSnapType;
      gesture.board.style.scrollSnapType = "none";
      const box = gesture.card.getBoundingClientRect();
      gesture.offsetX = gesture.startX - box.left;
      gesture.offsetY = gesture.startY - box.top;
      const ghost = sanitizeGhost(gesture.card);
      const layer = document.createElement("div");
      layer.className = "necros-home nv-drag-layer";
      layer.setAttribute("aria-hidden", "true");
      layer.inert = true;
      Object.assign(ghost.style, {
        position: "fixed",
        pointerEvents: "none",
        inlineSize: `${box.width}px`,
        margin: "0",
        zIndex: "2147483647"
      });
      gesture.layer = layer;
      gesture.ghost = ghost;
      layer.append(ghost);
      document.body.append(layer);
      if (gesture.pointerId !== null) {
        try {
          gesture.card.setPointerCapture(gesture.pointerId);
          gesture.capture = gesture.card;
        } catch {
        }
      }
      positionGhost(point);
      setTarget(targetAt(point.clientX, point.clientY));
      gesture.scrollFrame = window.requestAnimationFrame(autoScroll);
      announce(`Moviendo ${taskTitle(gesture.card)}.`);
    };
    const begin = ({ card, board, startX, startY, pointerId = null, touchId = null, capture = null }) => {
      clear();
      gesture = {
        pointerId,
        touchId,
        card,
        board,
        capture,
        taskId: card.dataset.taskId,
        fromStatus: card.dataset.taskStatus,
        startX,
        startY,
        lastX: startX,
        lastY: startY,
        active: false,
        layer: null,
        ghost: null,
        target: null,
        targetHeading: null,
        targetHeadingText: "",
        offsetX: 0,
        offsetY: 0,
        holdTimer: 0,
        scrollFrame: 0,
        scrollSnapType: ""
      };
    };
    const pointerDown = (event) => {
      if (disposed || event.pointerType === "touch" || event.button !== 0 || event.defaultPrevented) return;
      if (event.target.closest(interactiveSelector)) return;
      const card = event.target.closest('.nv-task[data-task-id][data-task-status][data-drag-enabled="true"]');
      const board = card?.closest(".necros-kanban");
      if (!card || !board || !root.contains(card)) return;
      begin({
        pointerId: event.pointerId,
        card,
        board,
        capture: event.target,
        startX: event.clientX,
        startY: event.clientY
      });
    };
    const pointerMove = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (!gesture.active) {
        if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) <= pointerThreshold) return;
        activate(event);
        if (!gesture?.active) return;
      }
      event.preventDefault();
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      positionGhost(event);
      setTarget(targetAt(event.clientX, event.clientY));
    };
    const finish = () => {
      if (!gesture.active || !gesture.target) {
        clear({ announceCancel: true });
        return;
      }
      const payload = {
        taskId: gesture.taskId,
        fromStatus: gesture.fromStatus,
        toStatus: gesture.target.dataset.status
      };
      const destinationLabel = gesture.target.dataset.statusLabel;
      clear();
      announce("Guardando cambio de avance\u2026");
      Promise.resolve(onDrop(payload)).then((ok) => {
        announce(ok ? `Tarea movida a ${destinationLabel}.` : "No se pudo mover la tarea.");
      }).catch(() => announce("No se pudo mover la tarea."));
    };
    const pointerUp = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      finish();
    };
    const pointerCancel = (event) => {
      if (gesture && event.pointerId === gesture.pointerId) clear({ announceCancel: true });
    };
    const touchFrom = (touches, id) => [...touches].find((touch) => touch.identifier === id);
    const touchStart = (event) => {
      if (disposed || event.defaultPrevented) return;
      if (event.touches.length !== 1) {
        if (gesture?.touchId !== null) clear({ announceCancel: gesture.active });
        return;
      }
      if (event.target.closest(interactiveSelector)) return;
      const card = event.target.closest('.nv-task[data-task-id][data-task-status][data-drag-enabled="true"]');
      const board = card?.closest(".necros-kanban");
      const touch = event.changedTouches[0];
      if (!card || !board || !touch || !root.contains(card)) return;
      begin({ card, board, touchId: touch.identifier, startX: touch.clientX, startY: touch.clientY });
      gesture.holdTimer = window.setTimeout(() => {
        if (!gesture || gesture.touchId !== touch.identifier) return;
        activate({ clientX: gesture.lastX, clientY: gesture.lastY });
      }, touchDelay);
    };
    const touchMove = (event) => {
      if (!gesture || gesture.touchId === null) return;
      const touch = touchFrom(event.touches, gesture.touchId);
      if (!touch) return;
      gesture.lastX = touch.clientX;
      gesture.lastY = touch.clientY;
      if (!gesture.active) {
        if (Math.hypot(touch.clientX - gesture.startX, touch.clientY - gesture.startY) > touchThreshold) clear();
        return;
      }
      event.preventDefault();
      positionGhost(touch);
      setTarget(targetAt(touch.clientX, touch.clientY));
    };
    const setTouchMoveBlocking = (blocking) => {
      if (touchMoveBlocking === blocking) return;
      window.removeEventListener("touchmove", touchMove);
      touchMoveBlocking = blocking;
      window.addEventListener("touchmove", touchMove, { passive: !blocking });
    };
    const touchEnd = (event) => {
      if (!gesture || gesture.touchId === null || !touchFrom(event.changedTouches, gesture.touchId)) return;
      finish();
    };
    const touchCancel = (event) => {
      if (gesture && gesture.touchId !== null && touchFrom(event.changedTouches, gesture.touchId)) clear({ announceCancel: true });
    };
    const visibilityChange = () => {
      if (document.visibilityState === "hidden") clear({ announceCancel: true });
    };
    const suppressResidual = (event) => {
      if (Date.now() >= suppressUntil) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const contextMenu = (event) => {
      if (gesture?.active && gesture.touchId !== null) {
        event.preventDefault();
        event.stopPropagation();
        clear({ announceCancel: true });
        return;
      }
      suppressResidual(event);
    };
    const blur = () => clear({ announceCancel: true });
    root.addEventListener("pointerdown", pointerDown);
    root.addEventListener("touchstart", touchStart, { passive: true });
    root.addEventListener("click", suppressResidual, true);
    root.addEventListener("contextmenu", contextMenu, true);
    window.addEventListener("pointermove", pointerMove, { passive: false });
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", pointerCancel);
    window.addEventListener("touchmove", touchMove, { passive: true });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("touchcancel", touchCancel);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibilityChange);
    return Object.freeze({
      cancel: () => clear({ announceCancel: true }),
      dispose() {
        if (disposed) return;
        disposed = true;
        clear();
        root.removeEventListener("pointerdown", pointerDown);
        root.removeEventListener("touchstart", touchStart);
        root.removeEventListener("click", suppressResidual, true);
        root.removeEventListener("contextmenu", contextMenu, true);
        window.removeEventListener("pointermove", pointerMove);
        window.removeEventListener("pointerup", pointerUp);
        window.removeEventListener("pointercancel", pointerCancel);
        window.removeEventListener("touchmove", touchMove);
        window.removeEventListener("touchend", touchEnd);
        window.removeEventListener("touchcancel", touchCancel);
        window.removeEventListener("blur", blur);
        document.removeEventListener("visibilitychange", visibilityChange);
      }
    });
  }

  // implementation/js/src/home/view.js
  var statuses = ["To do", "Doing", "Ready", "Done"];
  var statusLabels = Object.freeze({ "To do": "Por hacer", Doing: "En curso", Ready: "Listas", Done: "Completadas" });
  var priorityLabels = Object.freeze({ low: "Baja", medium: "Media", high: "Urgente" });
  var emptyStatusMessages = Object.freeze({
    "To do": "No hay tareas pendientes.",
    Doing: "Nada en curso.",
    Ready: "Nada listo todav\xEDa.",
    Done: "Nada completado todav\xEDa."
  });
  var statusLabel = (status) => statusLabels[status] ?? status;
  function selectHomeView(snapshot, selection, now = /* @__PURE__ */ new Date(), options = {}) {
    const repo = snapshot.repository;
    let tasks = selection.view === "today" ? repo.getToday(now) : repo.getGlobal();
    if (selection.view === "project") tasks = tasks.filter((task) => task.project_id === selection.project_id);
    if (options.hideCompleted === true) tasks = tasks.filter((task) => task.task_status !== "Done");
    const overdueIds = new Set(repo.getOverdue(now).map((task) => task.task_id));
    const rows = tasks.map((task) => Object.freeze({
      task,
      urgent: task.task_status !== "Done" && task.priority === "high",
      overdue: overdueIds.has(task.task_id)
    }));
    const attention = Object.freeze({ urgent: rows.filter((row) => row.urgent).length, overdue: rows.filter((row) => row.overdue).length });
    const visible = Object.freeze(rows.filter((row) => (!selection.urgent || row.urgent) && (!selection.overdue || row.overdue)));
    return Object.freeze({
      rows: visible,
      total: visible.length,
      unfilteredTotal: rows.length,
      attention,
      groups: Object.freeze(statuses.map((status) => Object.freeze({ status, rows: Object.freeze(visible.filter((row) => row.task.task_status === status)) }))),
      writable: snapshot.complete && snapshot.writable && snapshot.diagnostics.length === 0
    });
  }
  function mountHome({ container, app, component, index, writer, projectWriter, state = {} }) {
    const document = container.ownerDocument, window = document.defaultView;
    const projects = index.getSnapshot().registry.projects;
    const prefs = createHomePreferences({
      app,
      projectIds: projects.map((project) => project.project_id),
      key: state.preferencesKey,
      persist: state.persistPreferences !== false
    });
    let selection = prefs.get();
    if (views.includes(state.initialView)) {
      selection = { ...selection, view: state.initialView };
    }
    if (projects.some((project) => project.project_id === state.project_id)) {
      selection = { ...selection, view: "project", project_id: state.project_id };
    }
    const initialFilter = state.initialFilter === "urgent" ? "urgent" : state.initialFilter === "overdue" ? "overdue" : "all";
    const initialUrgent = initialFilter === "urgent", initialOverdue = initialFilter === "overdue";
    if (state.initialFilter !== void 0) {
      selection = { ...selection, urgent: initialUrgent, overdue: initialOverdue };
    }
    const hideCompleted = state.hideCompleted === true;
    const refreshSeconds = Number.isFinite(state.refreshSeconds) ? Math.min(3600, Math.max(5, Math.round(state.refreshSeconds))) : 60;
    const refreshMs = refreshSeconds * 1e3;
    const hiddenColumns = /* @__PURE__ */ new Set(Array.isArray(state.hiddenColumns) ? state.hiddenColumns.filter((title) => typeof title === "string" && title.trim()).map((title) => title.trim()) : []);
    function persistHiddenColumns() {
      if (typeof state.onHiddenColumnsChange !== "function") return;
      try {
        state.onHiddenColumnsChange([...hiddenColumns]);
      } catch {
      }
    }
    let disposed = false, refreshing = false, error = "", editor = null, pendingFocus = null;
    const expandedTaskIds = /* @__PURE__ */ new Set();
    const busy = /* @__PURE__ */ new Set(), cleanups = [];
    const clock = state.clock ?? (() => /* @__PURE__ */ new Date());
    const root = document.createElement("section");
    root.className = "necros-home";
    const make = (tag, className, text, parent) => {
      const element = document.createElement(tag);
      if (className) element.className = className;
      if (text !== void 0) element.textContent = text;
      parent?.append(element);
      return element;
    };
    const button = (parent, text, onClick, className) => {
      const el = make("button", className, text, parent);
      el.type = "button";
      el.addEventListener("click", onClick);
      return el;
    };
    const header = make("header", "nv-header", void 0, root);
    const heading = make("h2", "nv-heading", "Hoy", header);
    const headerActions = make("div", "nv-header-actions", void 0, header);
    const create = button(headerActions, "Nueva tarea", () => edit(), "nv-primary");
    const addProject = button(headerActions, "Agregar proyecto", () => editProject());
    const refreshButton = button(headerActions, "Actualizar", () => refresh());
    const contextBar = make("div", "nv-context-bar", void 0, root);
    const navigation = make("nav", "nv-toolbar", void 0, contextBar);
    navigation.setAttribute("aria-label", "Vista de tareas");
    const viewButtons = /* @__PURE__ */ new Map();
    for (const [view, title] of [["today", "Hoy"], ["project", "Proyecto"], ["global", "Global"]]) {
      viewButtons.set(view, button(navigation, title, () => change({ view })));
    }
    const tabs = make("div", "nv-project-tabs", void 0, contextBar);
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", "Proyectos registrados");
    const projectButtons = projects.map((project) => {
      const projectButton = button(tabs, project.title, () => change({ view: "project", project_id: project.project_id }));
      projectButton.dataset.nvProjectTab = project.project_id;
      if (typeof project.color === "string" && project.color) {
        projectButton.style.setProperty("--nv-project-color", project.color);
        projectButton.dataset.nvProjectColor = project.color;
      }
      return [project.project_id, projectButton];
    });
    const filterBar = make("div", "nv-filter-bar", void 0, root);
    const filters2 = make("div", "nv-toolbar", void 0, filterBar);
    filters2.setAttribute("aria-label", "Marcas de atenci\xF3n");
    const urgent = button(filters2, "Urgente", () => change({ urgent: !selection.urgent }));
    const overdue2 = button(filters2, "Atrasada", () => change({ overdue: !selection.overdue }));
    const reset = button(filters2, "Quitar filtros", () => change({ urgent: false, overdue: false }));
    const hiddenCols = make("div", "nv-toolbar nv-hidden-cols", void 0, filterBar);
    hiddenCols.hidden = true;
    const summary = make("p", "nv-summary", "", filterBar);
    summary.setAttribute("role", "status");
    const diagnostics = make("div", "nv-diagnostics", void 0, root);
    diagnostics.setAttribute("role", "alert");
    const dragStatus = make("p", "nv-drag-status", "", root);
    dragStatus.setAttribute("role", "status");
    dragStatus.setAttribute("aria-live", "polite");
    const results = make("div", "nv-results", void 0, root);
    const limit = make("p", "nv-help nv-home-note", "Borrado permanente y archivo f\xEDsico no disponibles. Las sesiones del diario se mantienen separadas.", root);
    container.append(root);
    const announce = (message) => {
      dragStatus.textContent = message;
    };
    const drag = createTaskDragController({ root, window, onDrop: moveTask, announce });
    function change(patch) {
      const viewChanged = Object.hasOwn(patch, "view") && patch.view !== selection.view;
      const projectChanged = Object.hasOwn(patch, "project_id") && patch.project_id !== selection.project_id;
      const contextChange = viewChanged || projectChanged;
      const next = { ...selection, ...patch };
      if (contextChange && !Object.hasOwn(patch, "urgent") && !Object.hasOwn(patch, "overdue")) {
        next.urgent = initialUrgent;
        next.overdue = initialOverdue;
      }
      selection = prefs.set(next);
      render();
    }
    async function refresh() {
      if (refreshing || disposed) return;
      refreshing = true;
      try {
        await index.refresh();
      } catch {
        error = "No se pudo leer el \xEDndice. Puedes abrir las notas de origen.";
      } finally {
        refreshing = false;
        if (!disposed) render();
      }
    }
    function edit(row = null) {
      if (disposed || editor) return;
      const snapshot = index.getSnapshot();
      editor = openTaskDialog({
        container: root,
        projects,
        writer,
        task: row?.task,
        preimage: row ? snapshot.taskPreimages[row.task.task_id] : null,
        projectId: selection.view === "project" ? selection.project_id : null,
        onSaved: () => refresh()
      });
      const dialog = editor.dialog;
      dialog.addEventListener("close", () => {
        editor = null;
      }, { once: true });
    }
    function editProject() {
      if (disposed || editor) return;
      if (typeof state.onRequestCreateProject === "function") {
        state.onRequestCreateProject();
        return;
      }
      editor = openProjectDialog({ container: root, writer: projectWriter, onSaved: (result) => state.onProjectCreated(result) });
      editor.dialog.addEventListener("close", () => {
        editor = null;
      }, { once: true });
    }
    async function update(row, changes, expected = index.getSnapshot().taskPreimages[row.task.task_id]) {
      if (busy.has(row.task.task_id)) return false;
      busy.add(row.task.task_id);
      error = "";
      let saved = false;
      render();
      try {
        const result = await writer.update({ task_id: row.task.task_id, expected, changes });
        if (!result.ok) error = result.message;
        else saved = true;
      } catch {
        error = "No se pudo guardar. Revisa el origen antes de repetir la acci\xF3n.";
      } finally {
        busy.delete(row.task.task_id);
        if (!disposed) render();
      }
      return saved;
    }
    async function moveTask({ taskId, fromStatus, toStatus }) {
      const snapshot = index.getSnapshot();
      const task = snapshot.repository.getById(taskId);
      const writable = snapshot.complete && snapshot.writable && snapshot.diagnostics.length === 0 && state.writesEnabled === true && !!writer;
      if (!writable || !task || task.task_status !== fromStatus || busy.has(taskId) || fromStatus === toStatus) return false;
      return update({ task }, { task_status: toStatus }, snapshot.taskPreimages[taskId]);
    }
    function card(row, parent, canWrite) {
      const task = row.task, article = make("article", "nv-task", void 0, parent);
      const expanded = expandedTaskIds.has(task.task_id);
      article.dataset.taskId = task.task_id;
      article.dataset.taskStatus = task.task_status;
      article.dataset.dragEnabled = String(selection.view !== "today" && canWrite && !busy.has(task.task_id));
      article.dataset.expanded = String(expanded);
      const compact = make("div", "nv-task-compact", void 0, article);
      const marks = make("div", "nv-marks", void 0, compact);
      const priority = make("span", "nv-priority", priorityLabels[task.priority], marks);
      priority.dataset.priority = task.priority;
      if (row.overdue) make("span", "nv-attention", "Atrasada", marks);
      make("h3", "nv-task-title", task.title, compact);
      const projectTitle = projects.find((project) => project.project_id === task.project_id)?.title ?? task.project_id;
      const metaText = selection.view === "today" ? `${projectTitle} \xB7 ${statusLabel(task.task_status)}` : selection.view === "global" ? projectTitle : "";
      if (metaText) make("p", "nv-task-meta", metaText, compact);
      const dates = ["scheduled", "deadline", "remind"].filter((field) => task[field]).map((field) => `${{ scheduled: "Programada", deadline: "Vencimiento", remind: "Recordatorio" }[field]}: ${task.source_lexemes[field] ?? task[field]}`);
      if (dates.length) make("p", "nv-task-meta", dates.join(" / "), compact);
      const primaryActions = make("div", "nv-card-actions nv-task-primary-actions", void 0, compact);
      const complete = button(primaryActions, task.task_status === "Done" ? "Reabrir" : "Completar", () => update(row, { task_status: task.task_status === "Done" ? "To do" : "Done" }), "nv-completion-toggle");
      complete.disabled = !canWrite || busy.has(task.task_id);
      complete.dataset.nvFocus = `${task.task_id}:complete`;
      const detailsId = `nv-task-details-${task.task_id}`;
      const disclosure = button(primaryActions, expanded ? "Ocultar detalles" : "Ver detalles", () => {
        if (expandedTaskIds.has(task.task_id)) expandedTaskIds.delete(task.task_id);
        else expandedTaskIds.add(task.task_id);
        render();
      });
      disclosure.setAttribute("aria-expanded", String(expanded));
      disclosure.setAttribute("aria-controls", detailsId);
      disclosure.dataset.nvFocus = `${task.task_id}:details`;
      const details = make("div", "nv-task-details", void 0, article);
      details.id = detailsId;
      details.hidden = !expanded;
      const advance = make("select", "", void 0, details);
      advance.setAttribute("aria-label", "Avance");
      advance.dataset.nvFocus = `${task.task_id}:advance`;
      for (const value of statuses) {
        const option = make("option", "", statusLabel(value), advance);
        option.value = value;
      }
      advance.value = task.task_status;
      advance.disabled = !canWrite || busy.has(task.task_id);
      advance.addEventListener("change", () => update(row, { task_status: advance.value }));
      const actions = make("div", "nv-card-actions", void 0, details);
      const editButton = button(actions, "Editar", () => edit(row));
      editButton.disabled = !canWrite || busy.has(task.task_id);
      editButton.dataset.nvFocus = `${task.task_id}:edit`;
      if (task.task_status !== "Done") {
        const urgency = button(actions, row.urgent ? "Quitar urgente" : "Marcar urgente", () => update(row, { priority: row.urgent ? "medium" : "high" }), "nv-urgency-toggle");
        urgency.disabled = !canWrite || busy.has(task.task_id);
        urgency.dataset.nvFocus = `${task.task_id}:urgent`;
      }
      const source = button(actions, "Abrir origen", async () => {
        try {
          await app.workspace.openLinkText(task.source_path, "", false);
        } catch {
          error = `No se pudo abrir ${task.source_path}. Busca esa nota en el explorador.`;
          render();
        }
      });
      source.disabled = typeof app?.workspace?.openLinkText !== "function";
      source.dataset.nvFocus = `${task.task_id}:source`;
      make("p", "nv-source", task.source_path, details);
    }
    function render() {
      if (disposed) return;
      const active = document.activeElement;
      if (root.contains(active) && !active.closest("dialog")) {
        if (active.dataset.nvFocus) pendingFocus = active.dataset.nvFocus;
        else if (!busy.size) pendingFocus = null;
      }
      const snapshot = index.getSnapshot(), model = selectHomeView(snapshot, selection, clock(), { hideCompleted });
      const canWrite = model.writable && state.writesEnabled === true && !!writer;
      const selectedProject = projects.find((project) => project.project_id === selection.project_id);
      heading.textContent = selection.view === "project" ? selectedProject?.title ?? "Proyecto" : { today: "Hoy", global: "Global" }[selection.view];
      for (const [view, el] of viewButtons) el.setAttribute("aria-pressed", String(selection.view === view));
      tabs.hidden = selection.view !== "project";
      for (const [id, el] of projectButtons) el.setAttribute("aria-pressed", String(selection.project_id === id));
      urgent.textContent = `Urgente (${model.attention.urgent})`;
      urgent.setAttribute("aria-pressed", String(selection.urgent));
      overdue2.textContent = `Atrasada (${model.attention.overdue})`;
      overdue2.setAttribute("aria-pressed", String(selection.overdue));
      const hasActiveFilters = selection.urgent || selection.overdue;
      const loading = !snapshot.complete && snapshot.diagnostics.some((row) => row.code === "SCAN_REQUIRED");
      const showSummary = hasActiveFilters || loading || !canWrite;
      reset.disabled = !hasActiveFilters;
      reset.hidden = !hasActiveFilters;
      create.disabled = !canWrite || projects.length === 0;
      addProject.disabled = !(model.writable && state.writesEnabled === true && (typeof state.onRequestCreateProject === "function" || projectWriter && typeof state.onProjectCreated === "function"));
      summary.hidden = !showSummary;
      summary.textContent = loading ? "Cargando tareas\u2026" : hasActiveFilters ? `${model.total} de ${model.unfilteredTotal} tareas${canWrite ? "" : " \xB7 Solo lectura"}` : "Solo lectura";
      diagnostics.replaceChildren();
      if (error) make("p", "nv-error", error, diagnostics);
      for (const item of snapshot.diagnostics.filter((item2) => item2.code !== "SCAN_REQUIRED")) {
        const diagnostic2 = make("p", "nv-error", `${item.code}${item.source_path ? `: ${item.source_path}` : ""}. Edici\xF3n pausada.`, diagnostics);
      }
      diagnostics.hidden = diagnostics.childElementCount === 0;
      hiddenCols.replaceChildren();
      if (selection.view !== "today") {
        const presentHidden = [...hiddenColumns].filter((title) => statuses.some((status) => statusLabel(status) === title));
        hiddenCols.hidden = presentHidden.length === 0;
        for (const title of presentHidden) {
          const show = button(hiddenCols, `Mostrar ${title}`, () => {
            hiddenColumns.delete(title);
            persistHiddenColumns();
            render();
          });
          show.className = "nv-show-col";
          show.dataset.nvShowColumn = title;
        }
      } else {
        hiddenCols.hidden = true;
      }
      drag.cancel();
      results.replaceChildren();
      if (selection.view === "today") {
        if (!model.total) make("p", "nv-empty", "Sin tareas para hoy. Puedes cambiar de vista o crear una tarea.", results);
        const list = make("div", "nv-today", void 0, results);
        for (const row of model.rows) card(row, list, canWrite);
      } else {
        const visibleGroups = model.groups.filter((group) => !hiddenColumns.has(statusLabel(group.status)));
        if (visibleGroups.length === 0) {
          make("p", "nv-empty", "Todas las columnas est\xE1n ocultas.", results);
        } else {
          const board = make("div", "necros-kanban", void 0, results);
          board.setAttribute("role", "region");
          board.setAttribute("aria-label", "Tablero de tareas por avance");
          for (const group of visibleGroups) {
            const section = make("section", "nv-column", void 0, board);
            section.dataset.status = group.status;
            section.dataset.statusLabel = statusLabel(group.status);
            const columnHead = make("div", "nv-column-head", void 0, section);
            make("h3", "nv-column-heading", `${statusLabel(group.status)} (${group.rows.length})`, columnHead);
            const hideColumn = button(columnHead, "\u2212", () => {
              hiddenColumns.add(statusLabel(group.status));
              persistHiddenColumns();
              render();
            }, "nv-hide-col");
            hideColumn.title = "Ocultar columna";
            hideColumn.setAttribute("aria-label", `Ocultar columna ${statusLabel(group.status)}`);
            hideColumn.dataset.nvHideColumn = statusLabel(group.status);
            if (!group.rows.length) make("p", "nv-empty-column", emptyStatusMessages[group.status] ?? `Sin tareas en ${statusLabel(group.status)}.`, section);
            for (const row of group.rows) card(row, section, canWrite);
          }
        }
      }
      if (pendingFocus && !editor && !busy.size) {
        const target = root.querySelector(`[data-nv-focus="${pendingFocus}"]`);
        (target && !target.disabled && target.getClientRects().length ? target : create).focus({ preventScroll: true });
        pendingFocus = null;
      }
    }
    const unsubscribe = index.subscribe(() => {
      if (!disposed) {
        render();
        refresh();
      }
    });
    const timer = window.setInterval(() => {
      render();
      if (!document.hidden) refresh();
    }, refreshMs);
    const resume = () => {
      if (!document.hidden) {
        render();
        refresh();
      }
    };
    document.addEventListener("visibilitychange", resume);
    const modules = make("div", "nv-module-host", void 0, container);
    for (const module of state.modules ?? []) {
      const host = make("section", "", void 0, modules);
      make("h2", "", module.title ?? module.id, host);
      const body = make("div", "", void 0, host);
      Promise.resolve().then(() => module.render(body)).then((cleanup) => {
        if (typeof cleanup === "function") {
          if (disposed) cleanup();
          else cleanups.push(cleanup);
        }
      }).catch(() => {
        if (!disposed) make("p", "", `No se pudo cargar ${module.title ?? module.id}. Las dem\xE1s secciones siguen disponibles.`, body);
      });
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      drag.dispose();
      editor?.dispose();
      cleanups.forEach((cleanup) => cleanup());
      root.remove();
      modules.remove();
    }
    component?.register?.(dispose);
    render();
    refresh();
    return dispose;
  }
  return __toCommonJS(entry_exports);
})();

export default NecrosTasks;
export const { createTaskIndex, createTaskWriter, readProjectRegistry, mountHome, projectIdFromTitle, parseFiles } = NecrosTasks;
