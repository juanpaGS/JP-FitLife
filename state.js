/* state.js — estado persistido de FitLife: valores por defecto, validación,
 * normalización, carga segura desde el almacenamiento y copias de seguridad.
 *
 * Todo es lógica pura (el almacenamiento se inyecta), así que se prueba en Node
 * sin navegador. La forma interna de `training` y `nutrition` la valida cada
 * módulo (`validators.training` / `validators.nutrition`); aquí solo hay una
 * comprobación de reserva por si el módulo aún no exporta su validador.
 * La sección `football` (fichas de partido y entreno con el equipo) la valida y
 * normaliza football.js.
 */
import { validFootball, normalizeFootball } from "./football.js";

export const STORAGE_KEY = "fitlife.personal.v1";
export const BACKUP_KEY = "fitlife.personal.v1.backup-corrupto";
// Con IndexedDB los datos ya no están limitados a los ~5 MB de localStorage: el
// tope de lectura (copias y estado guardado) es mucho mayor que cualquier historial real.
export const MAX_IMPORT_BYTES = 50_000_000;
// Claves permitidas en la raíz; cualquier otra se elimina al cargar o importar.
export const ROOT_KEYS = Object.freeze([
  "version",
  "profile",
  "matches",
  "fieldTests",
  "training",
  "nutrition",
  "body",
  "checkins",
  "meta",
  "football",
]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const LIMITS = Object.freeze({
  depth: 14,
  nodes: 2_000_000,
  string: 20_000,
  array: 20_000,
  keys: 20_000,
  keyLength: 200,
});

export const defaults = () => ({
  version: 1,
  profile: {
    name: "",
    weight: 70,
    height: 175,
    birth: "",
    gymDays: [0, 1, 3, 4],
    footballDays: [2],
  },
  matches: {},
});

/* ------------------------------ utilidades ------------------------------ */
export const isRecord = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const inRange = (v, min, max) => isNum(v) && v >= min && v <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isText = (v, max) => typeof v === "string" && v.length <= max;

export function isDateKey(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return (
    t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
  );
}
const dated = (entries, check) =>
  isRecord(entries) &&
  Object.entries(entries).every(([d, value]) => isDateKey(d) && check(value));
const scalar = (v) =>
  v === null ||
  typeof v === "boolean" ||
  isNum(v) ||
  (typeof v === "string" && v.length <= 500);

/**
 * Recorre el valor sin recursión y rechaza claves peligrosas, anidación o
 * tamaños absurdos y números no finitos.
 */
export function scanSafety(value) {
  const stack = [[value, 0]];
  let nodes = 0;
  while (stack.length) {
    const [node, depth] = stack.pop();
    if (++nodes > LIMITS.nodes) return { ok: false, code: "too-large" };
    if (node === null || node === undefined || typeof node === "boolean") continue;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) return { ok: false, code: "bad-value" };
      continue;
    }
    if (typeof node === "string") {
      if (node.length > LIMITS.string) return { ok: false, code: "too-large" };
      continue;
    }
    if (typeof node !== "object") return { ok: false, code: "bad-value" };
    if (depth >= LIMITS.depth) return { ok: false, code: "too-deep" };
    if (Array.isArray(node)) {
      if (node.length > LIMITS.array) return { ok: false, code: "too-large" };
      for (const item of node) stack.push([item, depth + 1]);
      continue;
    }
    const keys = Object.keys(node);
    if (keys.length > LIMITS.keys) return { ok: false, code: "too-large" };
    for (const k of keys) {
      if (FORBIDDEN_KEYS.has(k)) return { ok: false, code: "forbidden-key" };
      if (k.length > LIMITS.keyLength) return { ok: false, code: "too-large" };
      stack.push([node[k], depth + 1]);
    }
  }
  return { ok: true };
}

/* ----------------------------- validación ------------------------------- */
export function validProfile(p) {
  if (!isRecord(p)) return false;
  const days = (list) =>
    Array.isArray(list) && list.length <= 7 && list.every((i) => isInt(i, 0, 6));
  const extras = Object.keys(p).filter(
    (k) => !["name", "weight", "height", "birth", "gymDays", "footballDays"].includes(k),
  );
  return (
    isText(p.name, 120) &&
    (p.birth === "" || isDateKey(p.birth)) &&
    inRange(p.weight, 30, 250) &&
    isInt(p.height, 120, 240) &&
    days(p.gymDays) &&
    days(p.footballDays) &&
    extras.length <= 10 &&
    extras.every((k) => scalar(p[k]))
  );
}
export const validMatches = (m) => dated(m, (n) => isInt(n, -1, 6));
/**
 * Marcas de campo: state.fieldTests['YYYY-MM-DD'] = { sprint?, sprint30?, jump?, ir1? }.
 * Rango válido por prueba. Sprint de 10 m (s) y salto (cm) conservan el rango
 * amplio de siempre para no invalidar copias antiguas; sprint de 30 m en
 * segundos; ir1 = metros del test intermitente 2×20 m (nivel 1), múltiplo de 40.
 */
export const FIELD_LIMITS = Object.freeze({
  sprint: Object.freeze({ min: 0.01, max: 500 }),
  jump: Object.freeze({ min: 0.01, max: 500 }),
  sprint30: Object.freeze({ min: 1, max: 60 }),
  ir1: Object.freeze({ min: 40, max: 5000, step: 40 }),
});
export const FIELD_TESTS = Object.freeze(Object.keys(FIELD_LIMITS));
export function validFieldMark(test, value) {
  const limit = Object.hasOwn(FIELD_LIMITS, test) ? FIELD_LIMITS[test] : null;
  if (!limit || !inRange(value, limit.min, limit.max)) return false;
  return !limit.step || (Number.isInteger(value) && value % limit.step === 0);
}
export const validFieldTests = (t) =>
  dated(
    t,
    (r) => isRecord(r) && Object.entries(r).every(([k, n]) => validFieldMark(k, n)),
  );
export const WEIGHT_RANGE = Object.freeze({ min: 30, max: 250 });
export const validBody = (b) =>
  isRecord(b) &&
  (b.weights === undefined ||
    dated(b.weights, (kg) => inRange(kg, WEIGHT_RANGE.min, WEIGHT_RANGE.max))) &&
  (b.notes === undefined || dated(b.notes, (t) => isText(t, 200)));
const validCheckin = (c) =>
  isRecord(c) &&
  inRange(c.sleepHours, 0, 16) &&
  isInt(c.energy, 1, 5) &&
  isInt(c.soreness, 1, 5) &&
  (c.mood === undefined || c.mood === null || isInt(c.mood, 1, 5));
export const validCheckins = (c) => dated(c, validCheckin);
export const UI_TEXT = Object.freeze(["normal", "large", "xlarge"]);
export const UI_MOTION = Object.freeze(["system", "reduced"]);
/** Preferencias de lectura: { text?: 'normal'|'large'|'xlarge', contrast?: bool, motion?: 'system'|'reduced' }. */
export const validUi = (u) =>
  isRecord(u) &&
  Object.keys(u).every((k) => ["text", "contrast", "motion"].includes(k)) &&
  (u.text === undefined || UI_TEXT.includes(u.text)) &&
  (u.contrast === undefined || typeof u.contrast === "boolean") &&
  (u.motion === undefined || UI_MOTION.includes(u.motion));
export const validMeta = (m) =>
  isRecord(m) &&
  (m.lastExport === undefined ||
    (isText(m.lastExport, 40) && Number.isFinite(Date.parse(m.lastExport)))) &&
  (m.snoozeBackup === undefined || isDateKey(m.snoozeBackup)) &&
  (m.setup === undefined ||
    (isRecord(m.setup) &&
      Object.entries(m.setup).every(
        ([k, v]) => ["profile", "week", "dismissed"].includes(k) && typeof v === "boolean",
      ))) &&
  (m.tourDone === undefined || typeof m.tourDone === "boolean") &&
  (m.ui === undefined || validUi(m.ui));

/* Reserva para cuando el módulo no exporta su validador. */
const validSets = (sets) =>
  sets === undefined || (Array.isArray(sets) && sets.every(isRecord));
const validExercise = (e) =>
  isRecord(e) &&
  validSets(e.sets) &&
  (e.variants === undefined ||
    (isRecord(e.variants) &&
      Object.values(e.variants).every((v) => isRecord(v) && validSets(v.sets))));
export const fallbackTraining = (t) =>
  isRecord(t) &&
  (t.logs === undefined ||
    dated(
      t.logs,
      (entry) =>
        isRecord(entry) &&
        (entry.exercises === undefined ||
          (isRecord(entry.exercises) &&
            Object.values(entry.exercises).every(validExercise))),
    ));
export const fallbackNutrition = (n) =>
  isRecord(n) &&
  (n.log === undefined ||
    dated(n.log, (entries) => Array.isArray(entries) && entries.every(isRecord)));

function moduleCheck(fn, fallback, value) {
  if (typeof fn !== "function") return fallback(value);
  try {
    return fn(value) === true;
  } catch {
    return false;
  }
}

/**
 * Valida cada parte por separado. `fatal` es el código del primer fallo que
 * impide usar el estado (forma general, versión, perfil); `bad` lista las
 * secciones opcionales no válidas, que se pueden descartar sin perder el resto.
 */
export function inspectState(value, validators = {}) {
  if (!isRecord(value)) return { fatal: "not-object", bad: [] };
  const safe = scanSafety(value);
  if (!safe.ok) return { fatal: safe.code, bad: [] };
  if (value.version !== 1) return { fatal: "version", bad: [] };
  if (!validProfile(value.profile)) return { fatal: "profile", bad: [] };
  if (!validMatches(value.matches)) return { fatal: "matches", bad: [] };
  const checks = {
    fieldTests: validFieldTests,
    body: validBody,
    checkins: validCheckins,
    meta: validMeta,
    football: validFootball,
    training: (v) => moduleCheck(validators.training, fallbackTraining, v),
    nutrition: (v) => moduleCheck(validators.nutrition, fallbackNutrition, v),
  };
  const bad = Object.entries(checks)
    .filter(([key, check]) => value[key] !== undefined && !check(value[key]))
    .map(([key]) => key);
  return { fatal: null, bad };
}

/** Devuelve { ok: true } o { ok: false, code, section? }. */
export function checkState(value, validators) {
  const { fatal, bad } = inspectState(value, validators);
  if (fatal) return { ok: false, code: fatal, section: fatal };
  if (bad.length) return { ok: false, code: "section", section: bad[0] };
  return { ok: true };
}

/* ---------------------------- normalización ----------------------------- */
function pick(source, keys) {
  const out = {};
  for (const k of keys) if (source[k] !== undefined) out[k] = source[k];
  return out;
}
function normalizeSections(value) {
  const out = {};
  for (const key of ROOT_KEYS) if (value[key] !== undefined) out[key] = value[key];
  if (out.body)
    out.body = (() => {
      const weights = out.body.weights || {};
      const notes = pick(out.body.notes || {}, Object.keys(out.body.notes || {}).filter((d) => d in weights));
      return Object.keys(notes).length ? { weights, notes } : { weights };
    })();
  if (out.checkins)
    out.checkins = Object.fromEntries(
      Object.entries(out.checkins).map(([d, c]) => [
        d,
        pick(c, ["sleepHours", "energy", "soreness", "mood"]),
      ]),
    );
  if (out.meta) out.meta = pick(out.meta, ["lastExport", "snoozeBackup", "setup", "tourDone", "ui"]);
  if (out.football) out.football = normalizeFootball(out.football);
  return out;
}
/** Copia solo las claves previstas de la raíz (lo que se guarda y exporta). */
export const normalizeState = (value) => normalizeSections(value);
/** Claves de la raíz que no se conservan (para avisar al importar). */
export const unknownRootKeys = (value) =>
  isRecord(value) ? Object.keys(value).filter((k) => !ROOT_KEYS.includes(k)) : [];

/* ----------------------- importación y carga segura --------------------- */
export function parseText(text) {
  if (typeof text !== "string") return { ok: false, code: "invalid-json" };
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, code: "too-large" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, code: "invalid-json" };
  }
}

/** Importación estricta: cualquier sección inválida rechaza el archivo. */
export function importState(text, validators) {
  const parsed = parseText(text);
  if (!parsed.ok) return parsed;
  const check = checkState(parsed.value, validators);
  if (!check.ok) return check;
  return {
    ok: true,
    state: normalizeState(parsed.value),
    dropped: unknownRootKeys(parsed.value),
  };
}

const BACKUP_DATE_KEY = BACKUP_KEY + ".fecha";
const BACKUP_PREVIOUS_KEY = BACKUP_KEY + ".anterior";

/** Guarda el texto original antes de que nada lo sobrescriba. */
export function backupCorrupt(storage, raw, now = () => new Date()) {
  try {
    const previous = storage.getItem(BACKUP_KEY);
    if (previous === raw) return true;
    if (previous) {
      try {
        storage.setItem(BACKUP_PREVIOUS_KEY, previous);
      } catch {
        /* sin hueco para la copia anterior: se conserva solo la última */
      }
    }
    storage.setItem(BACKUP_KEY, raw);
    try {
      storage.setItem(BACKUP_DATE_KEY, now().toISOString());
    } catch {
      /* la fecha es informativa */
    }
    return storage.getItem(BACKUP_KEY) === raw;
  } catch {
    return false;
  }
}
export function readBackup(storage) {
  try {
    const text = storage.getItem(BACKUP_KEY);
    return text ? { text, at: storage.getItem(BACKUP_DATE_KEY) || "" } : null;
  } catch {
    return null;
  }
}
export function removeBackup(storage) {
  for (const key of [BACKUP_KEY, BACKUP_DATE_KEY, BACKUP_PREVIOUS_KEY]) {
    try {
      storage.removeItem(key);
    } catch {
      /* nada que borrar */
    }
  }
}

/**
 * Lee y valida el estado guardado. Estados posibles:
 *  - empty:       no había nada guardado.
 *  - ok:          todo válido.
 *  - recovered:   el núcleo es válido pero se descartaron secciones (`bad`).
 *  - reset:       el contenido era ilegible; se arranca con valores por defecto.
 *  - unavailable: el almacenamiento no se puede leer.
 * En `recovered` y `reset` el texto original se copia a BACKUP_KEY. Si la copia
 * no se puede guardar, `held` conserva el texto y `blocked` evita que un save()
 * lo sobrescriba hasta que la persona lo descargue.
 */
export function loadState(storage, validators = {}, now = () => new Date()) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { state: defaults(), status: "unavailable", bad: [], blocked: false, held: "" };
  }
  if (raw === null || raw === undefined || raw === "")
    return { state: defaults(), status: "empty", bad: [], blocked: false, held: "" };

  const parsed = parseText(raw);
  const inspected = parsed.ok
    ? inspectState(parsed.value, validators)
    : { fatal: parsed.code, bad: [] };
  if (!inspected.fatal && !inspected.bad.length)
    return {
      state: normalizeState(parsed.value),
      status: "ok",
      bad: [],
      blocked: false,
      held: "",
    };

  const saved = backupCorrupt(storage, raw, now);
  const base = {
    bad: inspected.bad,
    blocked: !saved,
    held: saved ? "" : raw,
    problem: inspected.fatal || "section",
  };
  if (inspected.fatal) return { ...base, state: defaults(), status: "reset", bad: [] };
  const kept = { ...parsed.value };
  for (const key of inspected.bad) delete kept[key];
  return { ...base, state: normalizeState(kept), status: "recovered" };
}

/**
 * Almacén con el estado vivo. `state` es el objeto que se comparte con los
 * módulos; `save()` lo serializa solo con las claves de la raíz.
 */
export function createStore(storage, validators = {}, now = () => new Date()) {
  const loaded = loadState(storage, validators, now);
  const store = {
    state: loaded.state,
    status: loaded.status,
    bad: loaded.bad,
    problem: loaded.problem || "",
    blocked: loaded.blocked,
    held: loaded.held,
    save() {
      if (store.blocked)
        throw Object.assign(new Error("save blocked"), { code: "blocked" });
      const text = JSON.stringify(normalizeState(store.state));
      let stored;
      try {
        storage.setItem(STORAGE_KEY, text);
        stored = storage.getItem(STORAGE_KEY);
      } catch (error) {
        // «stale»: otra pestaña guardó datos más nuevos (storage.js); no se sobrescriben.
        throw Object.assign(new Error("storage failed"), {
          code: error?.code === "stale" ? "stale" : "storage",
          cause: error,
        });
      }
      // Algunos navegadores (modo privado, cuota llena) fallan sin lanzar: se comprueba lo escrito.
      if (typeof stored !== "string" || stored.length !== text.length)
        throw Object.assign(new Error("storage did not persist"), { code: "storage" });
      return true;
    },
    /**
     * Los validadores de entrenamiento y alimentación llegan con su módulo
     * (carga diferida). Revalida esas secciones al recibirlos y, si alguna no
     * es válida, guarda una copia del texto original y la descarta, igual que
     * haría loadState. Devuelve la lista de secciones descartadas.
     */
    adoptValidators(next = {}) {
      Object.assign(validators, next);
      const bad = ["training", "nutrition"].filter(
        (key) =>
          store.state[key] !== undefined &&
          !moduleCheck(validators[key], key === "training" ? fallbackTraining : fallbackNutrition, store.state[key]),
      );
      if (!bad.length) return [];
      let raw = null;
      try {
        raw = storage.getItem(STORAGE_KEY);
      } catch {
        raw = null;
      }
      if (raw) {
        const saved = backupCorrupt(storage, raw, now);
        if (!saved) {
          store.blocked = true;
          store.held = raw;
        }
      }
      for (const key of bad) delete store.state[key];
      store.status = "recovered";
      store.bad = [...new Set([...store.bad, ...bad])];
      store.problem ||= "section";
      return bad;
    },
    /** Sustituye todo el estado (importación). */
    replace(next) {
      store.state = next;
      store.status = "ok";
      store.bad = [];
      return store.save();
    },
    /** La persona ya tiene su copia del texto retenido: se puede volver a guardar. */
    release() {
      store.blocked = false;
      store.held = "";
    },
    /** Borra el estado, la copia de datos dañados y los restos de cualquier versión. */
    wipe() {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch {
        try {
          storage.setItem(STORAGE_KEY, JSON.stringify(defaults()));
        } catch {
          /* sin acceso al almacenamiento: no queda nada que borrar */
        }
      }
      removeBackup(storage);
      // La fachada de storage.js vacía también IndexedDB y el espejo de localStorage.
      try {
        storage.clearAll?.();
      } catch {
        /* lo anterior ya borró las claves conocidas */
      }
      store.state = defaults();
      store.status = "empty";
      store.bad = [];
      store.blocked = false;
      store.held = "";
    },
    backup: () => readBackup(storage),
    discardBackup: () => removeBackup(storage),
  };
  return store;
}

/** Mensajes en español para los códigos de error de importación/carga. */
const SECTION_NAMES = {
  matches: "el calendario de partidos",
  fieldTests: "las marcas de campo",
  body: "el peso corporal",
  checkins: "los check-ins",
  meta: "los ajustes",
  football: "los partidos y entrenos con el equipo",
  training: "el entrenamiento",
  nutrition: "la alimentación",
  profile: "el perfil",
};
export const sectionName = (key) => SECTION_NAMES[key] || "los datos";
export function importErrorMessage(error) {
  switch (error?.code) {
    case "invalid-json":
      return "El archivo no es un JSON válido. Elige una copia exportada desde FitLife.";
    case "too-large":
      return "El archivo es demasiado grande para ser una copia de FitLife.";
    case "forbidden-key":
    case "bad-value":
    case "too-deep":
      return "El archivo contiene datos que FitLife no acepta. No se ha importado nada.";
    case "version":
      return "La copia es de otra versión de FitLife y no se puede importar.";
    case "not-object":
      return "El archivo no tiene el formato de una copia de FitLife.";
    default:
      return `En la copia, ${sectionName(error?.section)} no es válido. No se ha importado nada.`;
  }
}
