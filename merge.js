/* merge.js — combinar una copia importada con los datos del dispositivo (lógica pura).
 *
 * mergeState(actual, copia, { prefer: 'device'|'copy', validators }) →
 *   { ok: true, state, summary, changed } | { ok: false, code, section, summary }
 *
 * Reglas (genéricas: valen para secciones nuevas sin código específico):
 *  - Mapas por fecha (objetos cuyas claves son todas 'YYYY-MM-DD'): unión. Si una
 *    fecha está en los dos con contenido distinto:
 *      · registros con `updatedAt` en ambos → gana el más reciente;
 *      · arrays de objetos con `id` (p. ej. comidas del día) → unión por id;
 *      · registros que se complementan (ningún campo común con valor distinto,
 *        p. ej. { sprint } y { jump } el mismo día) → se juntan;
 *      · si no, el registro entero del lado `prefer`.
 *  - Arrays fuera de los mapas por fecha: de textos (favoritos…) → unión sin
 *    duplicados; de objetos con `id` → unión por id; de números (sumas como
 *    nutrition.waterSteps[fecha]) u otros → valor atómico según `prefer`.
 *  - Ajustes (`profile` y cualquier `settings`, `prefs` o `ui` de primer nivel de
 *    una sección): enteros del lado `prefer`, salvo que ese lado esté «en blanco»
 *    (perfil sin tocar, alimentación sin cuestionario).
 *  - Mapas enlazados (LINKED): se decide una vez por fecha para todos, así
 *    `water` y `waterSteps`, o `weights` y `notes`, no se descuadran.
 *  - Banderas de «ya hecho» (meta.tourDone, meta.setup, nutrition.onboarded): O lógico.
 *  - meta.lastExport y meta.snoozeBackup: la fecha más reciente.
 *  - Tras combinar, profile.weight se recalcula desde el último pesaje (body.js) y
 *    el resultado se valida con checkState (validadores de cada módulo). Si no es
 *    válido no se devuelve estado: no se guarda nada.
 * Limitación conocida: sin marcas de borrado, algo eliminado en un lado y presente
 * en el otro vuelve a aparecer al combinar.
 */
import { checkState, defaults, isDateKey, isRecord, normalizeState, sectionName } from "./state.js";
import { syncProfileWeight } from "./body.js";
import { plural } from "./format.js";

export const PREFER = Object.freeze(["device", "copy"]);

/** Mapas por fecha que se enumeran en el resumen (ruta → [singular, plural]). */
export const MERGE_LABELS = Object.freeze({
  "training.logs": ["día de entrenamiento", "días de entrenamiento"],
  "football.sessions": ["sesión de fútbol", "sesiones de fútbol"],
  "nutrition.log": ["día de alimentación", "días de alimentación"],
  "nutrition.water": ["día con agua registrada", "días con agua registrada"],
  "body.weights": ["pesaje", "pesajes"],
  "checkins": ["check-in", "check-ins"],
  "fieldTests": ["día de pruebas físicas", "días de pruebas físicas"],
  "matches": ["semana con partido", "semanas con partido"],
});
/** Rutas internas que se combinan igual pero no se cuentan. */
const QUIET = new Set(["nutrition.variants"]);
/** Mapas por fecha que van juntos (ruta del padre → grupos de claves). */
export const LINKED = Object.freeze({
  nutrition: [["water", "waterSteps"]],
  body: [["weights", "notes"]],
});
const SETTINGS = new Set(["profile", "settings", "prefs", "ui"]);
const FLAGS = new Set(["meta.tourDone", "meta.setup", "nutrition.onboarded"]);
const LATEST = new Set(["meta.lastExport", "meta.snoozeBackup"]);

/* ------------------------------ utilidades ------------------------------ */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const unionKeys = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])];
const isEmpty = (v) =>
  v === undefined || v === null || (Array.isArray(v) ? v.length === 0 : isRecord(v) && Object.keys(v).length === 0);
const editedAt = (v) => (isRecord(v) && typeof v.updatedAt === "string" ? Date.parse(v.updatedAt) : NaN);
const idOf = (v) =>
  isRecord(v) && ((typeof v.id === "string" && v.id !== "") || Number.isFinite(v.id)) ? String(v.id) : null;

/** Igualdad profunda de valores JSON (sin depender del orden de las claves). */
export function same(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => has(b, k) && same(a[k], b[k]));
}
const isDateMap = (a, b) => {
  const keys = unionKeys(a, b);
  return keys.length > 0 && keys.every(isDateKey);
};
const pick = (ctx, device, copy) => (ctx.prefer === "copy" ? copy : device);
function stat(ctx, path) {
  if (!ctx.maps.has(path)) ctx.maps.set(path, { added: 0, merged: 0, time: 0, prefer: 0, same: 0 });
  return ctx.maps.get(path);
}

/** ¿El perfil está como recién instalado? */
function pristineProfile(p) {
  const d = defaults().profile;
  return isRecord(p) && same({ ...p, weight: d.weight }, d);
}
function blank(path, value, parent) {
  if (path === "profile") return pristineProfile(value);
  if (path === "nutrition.prefs") return !isRecord(parent) || parent.onboarded !== true;
  return false;
}

/* ------------------------------ combinación ------------------------------ */
/** Cuenta como «añadido» lo que solo trae la copia (para el resumen). */
function tally(path, y, ctx) {
  if (!isRecord(y)) return;
  const key = path.join(".");
  const keys = Object.keys(y);
  if (keys.length && keys.every(isDateKey)) {
    stat(ctx, key).added += Object.values(y).filter((v) => !isEmpty(v)).length;
    return;
  }
  const skip = new Set();
  for (const group of LINKED[key] || []) {
    const dates = new Set();
    for (const k of group) if (isRecord(y[k])) for (const d of Object.keys(y[k])) if (!isEmpty(y[k][d])) dates.add(d);
    if (dates.size) stat(ctx, `${key}.${group[0]}`).added += dates.size;
    group.forEach((k) => skip.add(k));
  }
  for (const k of keys) if (!skip.has(k)) tally([...path, k], y[k], ctx);
}

function unionById(a, b, ctx) {
  const other = new Map();
  for (const item of b) if (!other.has(idOf(item))) other.set(idOf(item), item);
  let time = false;
  let preferred = false;
  const out = a.map((item) => {
    const twin = other.get(idOf(item));
    if (!twin || same(item, twin)) return clone(item);
    const ta = editedAt(item);
    const tb = editedAt(twin);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      time = true;
      return clone(ta > tb ? item : twin);
    }
    preferred = true;
    return clone(pick(ctx, item, twin));
  });
  const seen = new Set(a.map(idOf));
  for (const item of b) {
    if (seen.has(idOf(item))) continue;
    seen.add(idOf(item));
    out.push(clone(item));
  }
  return { value: out, how: preferred ? "prefer" : time ? "time" : "merged" };
}

function mergeArray(a, b, ctx) {
  if (!a.length) return { value: clone(b), how: "merged" };
  if (!b.length) return { value: clone(a), how: "merged" };
  if (a.every((v) => typeof v === "string") && b.every((v) => typeof v === "string"))
    return { value: [...new Set([...a, ...b])], how: "merged" };
  if (a.every(idOf) && b.every(idOf)) return unionById(a, b, ctx);
  return { value: clone(pick(ctx, a, b)), how: "prefer" };
}

/** Un mismo día en los dos lados, con contenido distinto. */
function mergeEntry(a, b, ctx) {
  const ta = editedAt(a);
  const tb = editedAt(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return { value: clone(ta > tb ? a : b), how: "time" };
  if (Array.isArray(a) && Array.isArray(b)) return mergeArray(a, b, ctx);
  if (isRecord(a) && isRecord(b) && Object.keys(a).every((k) => !has(b, k) || same(a[k], b[k])))
    return { value: { ...clone(b), ...clone(a) }, how: "merged" };
  return { value: clone(pick(ctx, a, b)), how: "prefer" };
}

function mergeDates(path, x, y, ctx) {
  const s = stat(ctx, path.join("."));
  const out = {};
  for (const d of unionKeys(x, y).sort()) {
    const a = x[d];
    const b = y[d];
    if (b === undefined || (isEmpty(b) && !isEmpty(a))) out[d] = clone(a);
    else if (a === undefined || isEmpty(a)) {
      out[d] = clone(b);
      if (!isEmpty(b)) s.added++;
    } else if (same(a, b)) {
      out[d] = clone(a);
      s.same++;
    } else {
      const r = mergeEntry(a, b, ctx);
      out[d] = r.value;
      s[r.how]++;
    }
  }
  return out;
}

/** Varios mapas por fecha que se deciden juntos (p. ej. agua total y sus pasos). */
function mergeLinked(path, group, x, y, ctx) {
  const s = stat(ctx, [...path, group[0]].join("."));
  const xs = group.map((k) => x[k] || {});
  const ys = group.map((k) => y[k] || {});
  const out = group.map(() => ({}));
  const dates = new Set();
  for (const m of [...xs, ...ys]) for (const d of Object.keys(m)) dates.add(d);
  for (const d of [...dates].sort()) {
    const a = xs.map((m) => m[d]);
    const b = ys.map((m) => m[d]);
    const aHas = a.some((v) => !isEmpty(v));
    const bHas = b.some((v) => !isEmpty(v));
    let from = a;
    if (!bHas) from = a;
    else if (!aHas) {
      from = b;
      s.added++;
    } else if (same(a, b)) s.same++;
    else {
      from = pick(ctx, a, b);
      s.prefer++;
    }
    from.forEach((v, i) => {
      if (v !== undefined) out[i][d] = clone(v);
    });
  }
  const result = {};
  group.forEach((k, i) => {
    if (x[k] !== undefined || y[k] !== undefined) result[k] = out[i];
  });
  return result;
}

function mergeRecord(path, x, y, ctx) {
  const key = path.join(".");
  const groups = (LINKED[key] || []).filter(
    (g) =>
      g.some((k) => x[k] !== undefined || y[k] !== undefined) &&
      g.every((k) => (x[k] === undefined || isRecord(x[k])) && (y[k] === undefined || isRecord(y[k]))),
  );
  const out = {};
  const done = new Set();
  for (const k of unionKeys(x, y)) {
    if (done.has(k)) continue;
    const group = groups.find((g) => g.includes(k));
    if (group) {
      Object.assign(out, mergeLinked(path, group, x, y, ctx));
      group.forEach((g) => done.add(g));
      continue;
    }
    const v = mergeAt([...path, k], x[k], y[k], ctx, { x, y });
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function mergeAt(path, x, y, ctx, parents = {}) {
  if (y === undefined) return clone(x);
  if (x === undefined) {
    tally(path, y, ctx);
    return clone(y);
  }
  if (same(x, y)) return clone(x);
  const key = path.join(".");
  const last = path[path.length - 1];
  if (FLAGS.has(key)) {
    if (typeof x === "boolean" && typeof y === "boolean") return x || y;
    if (isRecord(x) && isRecord(y))
      return Object.fromEntries(unionKeys(x, y).map((k) => [k, x[k] === true || y[k] === true ? true : clone(x[k] ?? y[k])]));
  }
  if (LATEST.has(key) && typeof x === "string" && typeof y === "string") {
    const tx = Date.parse(x);
    const ty = Date.parse(y);
    if (Number.isFinite(tx) && Number.isFinite(ty)) return tx >= ty ? x : y;
  }
  if (SETTINGS.has(last) && path.length <= 2) {
    const bx = blank(key, x, parents.x);
    const by = blank(key, y, parents.y);
    const from = bx !== by ? (bx ? "copy" : "device") : ctx.prefer;
    ctx.settings.push({ path: key, from, by: bx !== by ? "blank" : "prefer" });
    return clone(from === "copy" ? y : x);
  }
  if (isRecord(x) && isRecord(y)) return isDateMap(x, y) ? mergeDates(path, x, y, ctx) : mergeRecord(path, x, y, ctx);
  if (Array.isArray(x) && Array.isArray(y)) {
    const r = mergeArray(x, y, ctx);
    if (r.how === "prefer") ctx.settings.push({ path: key, from: ctx.prefer, by: "prefer" });
    return r.value;
  }
  ctx.settings.push({ path: key, from: ctx.prefer, by: "prefer" });
  return clone(pick(ctx, x, y));
}

function summarize(ctx) {
  const sections = [];
  const totals = { added: 0, merged: 0, time: 0, prefer: 0, same: 0 };
  for (const [path, s] of ctx.maps) {
    if (QUIET.has(path)) continue;
    for (const k of Object.keys(totals)) totals[k] += s[k];
    sections.push({ path, label: MERGE_LABELS[path] || null, ...s });
  }
  const order = Object.keys(MERGE_LABELS);
  const rank = (p) => (order.includes(p) ? order.indexOf(p) : order.length);
  sections.sort((a, b) => rank(a.path) - rank(b.path));
  const choices = ctx.settings.filter((s) => s.by === "prefer");
  return {
    sections,
    ...totals,
    conflicts: totals.time + totals.prefer,
    settings: choices.length,
    settingPaths: choices.map((s) => s.path),
    adopted: ctx.settings.filter((s) => s.by === "blank" && s.from === "copy").map((s) => s.path),
  };
}

/**
 * Combinación genérica de dos objetos JSON con las reglas de arriba, sin
 * normalizar ni validar (cualquier clave, también secciones que FitLife aún no
 * conoce). Devuelve { value, summary }. No modifica las entradas.
 */
export function mergeData(current, copy, { prefer = "device" } = {}) {
  const ctx = { prefer: prefer === "copy" ? "copy" : "device", maps: new Map(), settings: [] };
  const a = isRecord(current) ? current : {};
  const b = isRecord(copy) ? copy : {};
  const value = {};
  for (const k of unionKeys(a, b)) {
    const v = mergeAt([k], a[k], b[k], ctx, { x: a, y: b });
    if (v !== undefined) value[k] = v;
  }
  return { value, summary: summarize(ctx) };
}

/**
 * Combina `current` (este dispositivo) con `copy` (la copia importada).
 * Ninguno de los dos se modifica.
 */
export function mergeState(current, copy, { prefer = "device", validators = {} } = {}) {
  const a = normalizeState(clone(isRecord(current) ? current : {}));
  const b = normalizeState(clone(isRecord(copy) ? copy : {}));
  const { value: out, summary } = mergeData(a, b, { prefer });
  if (isRecord(out.profile)) syncProfileWeight(out);
  const state = normalizeState(out);
  const check = checkState(state, validators);
  if (!check.ok) return { ok: false, code: check.code, section: check.section, summary };
  // «Sin cambios» se compara con el dispositivo ya sincronizado (el peso del perfil).
  const before = clone(a);
  if (isRecord(before.profile)) syncProfileWeight(before);
  return { ok: true, state, summary, changed: !same(state, before) };
}

/* ------------------------------ textos ------------------------------ */
const list = (items) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
const OTHER = ["registro más", "registros más"];
const ADOPTED = { profile: "el perfil", "nutrition.prefs": "las preferencias de alimentación" };

/**
 * Textos del resumen para el diálogo y el aviso final. `prefer` decide a quién
 * se nombra en los días que coinciden.
 */
export function describeMerge(summary, prefer = "device") {
  const s = summary || { sections: [], added: 0, merged: 0, time: 0, prefer: 0, conflicts: 0, settings: 0 };
  const items = s.sections
    .filter((x) => x.added > 0)
    .map((x) => ({ path: x.path, n: x.added, label: (x.label || OTHER)[x.added === 1 ? 0 : 1] }));
  const who = prefer === "copy" ? "la versión de la copia" : "la versión de este dispositivo";
  const addedText = items.length ? `${items.length === 1 && items[0].n === 1 ? "Se añadirá" : "Se añadirán"} ${list(items.map((i) => `${i.n} ${i.label}`))}.` : "";
  const mergedText = s.merged
    ? `En ${plural(s.merged, "día que aparece", "días que aparecen")} en los dos lados se juntarán los registros de ambos.`
    : "";
  let conflictText = "";
  if (s.conflicts) {
    const head = `${plural(s.conflicts, "día coincide", "días coinciden")} con contenido distinto`;
    if (!s.prefer) conflictText = `${head}: se conservará la versión editada más recientemente.`;
    else if (!s.time) conflictText = `${head}: se conservará ${who}.`;
    else
      conflictText = `${head}: en ${s.time} se conservará la versión editada más recientemente y en ${s.prefer}, ${who}.`;
  }
  const settingsText = s.settings
    ? prefer === "copy"
      ? "Perfil y ajustes: se usarán los de la copia."
      : "Perfil y ajustes: se mantienen los de este dispositivo."
    : "";
  const adopted = (s.adopted || []).map((p) => ADOPTED[p] || p);
  const many = adopted.length > 1 || /^l[ao]s /.test(adopted[0] || "");
  const adoptedText = adopted.length
    ? `Se tomará${many ? "n" : ""} de la copia ${list(adopted)}: en este dispositivo ${many ? "estaban" : "estaba"} sin configurar.`
    : "";
  const nothing = !items.length && !s.merged && !s.conflicts && !s.settings && !adopted.length;
  const text = nothing
    ? "Tus datos ya incluyen todo lo que hay en la copia: no cambiará nada."
    : [addedText, mergedText, conflictText, settingsText, adoptedText].filter(Boolean).join(" ");
  const total = items.reduce((n, i) => n + i.n, 0);
  const shown = items.slice(0, 3).map((i) => `${i.n} ${i.label}`);
  const verb = items.length === 1 && items[0].n === 1 ? "se ha añadido" : "se han añadido";
  const doneText = nothing
    ? "No había nada nuevo en la copia: tus datos no han cambiado."
    : items.length
      ? `Copia combinada: ${verb} ${items.length > 3 ? `${shown.join(", ")} y más registros` : list(shown)}.`
      : "Copia combinada con tus datos.";
  return {
    items,
    total,
    addedText,
    mergedText,
    conflictText,
    settingsText,
    adoptedText,
    text,
    doneText,
    nothing,
    needsChoice: s.prefer > 0 || s.settings > 0,
  };
}

/** Mensaje cuando el resultado de combinar no es válido (no se guarda nada). */
export function mergeErrorMessage(result) {
  const what = result?.section ? sectionName(result.section) : "los datos";
  if (result?.code === "too-large")
    return "Al combinar, los datos superarían el tamaño que FitLife admite. No se ha cambiado nada.";
  return `No se pueden combinar: el resultado no sería válido en ${what}. No se ha cambiado nada; puedes sustituir tus datos por la copia.`;
}
