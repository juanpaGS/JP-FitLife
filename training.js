/**
 * training.js — Plan de entrenamiento de gimnasio orientado al fútbol.
 * Módulo ES, sin dependencias. Se integra con mount(root, ctx).
 *
 * Integración
 *   import { mount, trainingSummary } from './training.js';
 *   mount(document.querySelector('#training'), ctx);
 *   const progreso = trainingSummary(ctx); // { sets, exercises }
 *
 * ctx
 *   date   'YYYY-MM-DD'
 *   day    strength | core | football | match | activation | recovery | rest
 *   state  objeto persistido; este módulo usa SOLO state.training
 *   save() persiste el estado
 *   refresh() vuelve a renderizar la vista actual del padre
 *   esc(v) escapa HTML
 *
 * CSS
 *   training.css se inyecta una sola vez desde la URL de este módulo.
 *   Si el padre prefiere controlar la carga, basta con enlazar
 *   <link rel="stylesheet" href="./training.css"> y el módulo lo detecta.
 *
 * Estado (namespace propio, nunca toca otras preferencias)
 *   state.training = {
 *     version: 1,
 *     settings: { phase: 'auto' | 'return' | 'build' | 'maintain' },
 *     logs: { 'YYYY-MM-DD': { day, exercises: { id: {
 *       sets: [{ weight, reps }],          // ejercicio principal (formato original)
 *       variant?: 'id-de-variante',        // sustituto elegido ese día; si falta, el principal
 *       variants?: { 'id': { sets: [...] } } // series de cada sustituto, con historial propio
 *     } } } }
 *   }
 *   Los campos nuevos son aditivos: los registros anteriores siguen siendo válidos.
 *   Cambiar de variante no borra series; el historial, el volumen y el botón «Usar»
 *   solo comparan series de la misma variante (cada una tiene su unidad y su carga).
 *
 * Vuelta progresiva (fase automática)
 *   Se activa al empezar o tras más de 14 días sin sesiones de fuerza/core/fútbol
 *   y dura 2 semanas (4 si la pausa fue de 6 semanas o más). Plan corto: 2 series
 *   por ejercicio principal (3 en la etapa 2), tope de 8 (12) series, y los
 *   accesorios al final, marcados como opcionales y con una serie menos.
 *
 * trainingSummary cuenta series registradas con repeticiones > 0 (en todas las
 * variantes) y ejercicios con al menos una serie registrada para el día y la
 * fecha de ctx.
 */
var NS = 'training';
var VERSION = 1;
var DAY_KEYS = ['strength', 'core', 'football', 'match', 'activation', 'recovery', 'rest'];
var PHASE_KEYS = ['auto', 'return', 'build', 'maintain'];
var PHASE_LABELS = {
  auto: 'Automática',
  return: 'Vuelta progresiva',
  build: 'Construcción',
  maintain: 'Mantenimiento'
};
const photoByName = {
  "Sentadilla trasera": "Barbell_Squat",
  "Peso muerto rumano": "Romanian_Deadlift",
  "Press banca": "Barbell_Bench_Press_-_Medium_Grip",
  "Remo con mancuerna": "One-Arm_Dumbbell_Row",
  "Dead bug": "Dead_Bug",
  "Press Pallof": "Pallof_Press",
  "Pallof en polea": "Pallof_Press",
  "Paseo del granjero": "Farmers_Walk",
  "Empuje de cadera": "Barbell_Hip_Thrust",
  "Puente de glúteo": "Butt_Lift_Bridge",
  "Sentadilla goblet": "Goblet_Squat",
  "Flexiones": "Pushups"
};
function exercisePhotos(name) {
  const file = photoByName[name];
  if (!file) return '';
  const images = [0,1].map((i) => '<img loading="lazy" src="./assets/exercises/'+file+'-'+i+'.jpg" alt="'+name+', posición '+(i+1)+'">').join('');
  return '<figure class="exercise-photos">'+images+'<figcaption>'+name+' · Free Exercise DB</figcaption></figure>';
}

var BASE_VARIANT = 'base';
var LOAD_DAYS = ['strength', 'core', 'football'];
// Vuelta progresiva: pausa que la activa, duración de cada etapa y tope de series previstas por etapa.
var RETURN_GAP_DAYS = 14;
var LONG_BREAK_DAYS = 42;
var STAGE_DAYS = 14;
var RETURN_SET_CAP = [0, 8, 12];
// Una referencia más antigua no se ofrece para copiar: la carga de entonces puede no ser la actual.
var STALE_DAYS = 28;
var UNIT_LABEL = { reps: 'reps', pasos: 'pasos', seg: 's', min: 'min', m: 'm' };
var UNIT_LONG = { reps: 'repeticiones', pasos: 'pasos', seg: 'segundos', min: 'minutos', m: 'metros' };
var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
var numberFormatter = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
var integerFormatter = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });

function fallbackEsc(value) {
  return String(value).replace(/[&<>"']/g, function (character) { return ESCAPES[character]; });
}

function makeEsc(ctx) {
  var base = ctx && typeof ctx.esc === 'function' ? ctx.esc : fallbackEsc;
  return function (value) {
    var text = value === null || value === undefined ? '' : String(value);
    try {
      text = String(base(text));
    } catch (error) {
      text = fallbackEsc(text);
    }
    if (text.indexOf('"') !== -1) text = text.split('"').join('&quot;');
    if (text.indexOf("'") !== -1) text = text.split("'").join('&#39;');
    return text;
  };
}

function pad2(value) {
  return value < 10 ? '0' + value : String(value);
}

function todayISO() {
  var now = new Date();
  return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
}

function parseISODate(value) {
  if (typeof value !== 'string') return null;
  var parts = value.split('-');
  if (parts.length !== 3) return null;
  if (parts[0].length !== 4 || parts[1].length !== 2 || parts[2].length !== 2) return null;
  var year = Number(parts[0]);
  var month = Number(parts[1]);
  var day = Number(parts[2]);
  if (!isFinite(year) || !isFinite(month) || !isFinite(day)) return null;
  var date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year: year, month: month, day: day, time: date.getTime() };
}

function resolveDate(value) {
  return parseISODate(value) ? value : todayISO();
}

function formatLongDate(value) {
  var parsed = parseISODate(value);
  if (!parsed) return value;
  try {
    var formatter = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    var text = formatter.format(new Date(parsed.year, parsed.month - 1, parsed.day, 12));
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch (error) {
    return parsed.day + '/' + parsed.month + '/' + parsed.year;
  }
}

function formatShortDate(value) {
  var parsed = parseISODate(value);
  if (!parsed) return value;
  try {
    var formatter = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
    return formatter.format(new Date(parsed.year, parsed.month - 1, parsed.day, 12)).split('.').join('');
  } catch (error) {
    return parsed.day + '/' + parsed.month;
  }
}

function formatTime() {
  try {
    return new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    return '';
  }
}

function daysBetween(fromISO, toISO) {
  var from = parseISODate(fromISO);
  var to = parseISODate(toISO);
  if (!from || !to) return 0;
  return Math.round((to.time - from.time) / 86400000);
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  var number = Number(value);
  return isFinite(number) ? number : null;
}

function isSetDone(set) {
  var reps = set ? numberOrNull(set.reps) : null;
  return reps !== null && reps > 0;
}

function formatNumber(value) {
  var number = numberOrNull(value);
  if (number === null) return '—';
  if (Math.abs(number - Math.round(number)) < 0.0001) return integerFormatter.format(number);
  return numberFormatter.format(number);
}

function formatKg(value) {
  return formatNumber(value) + ' kg';
}

function formatVolume(value) {
  return integerFormatter.format(Math.round(value || 0)) + ' kg';
}

function unitText(exercise) {
  return UNIT_LABEL[exercise.unit] || 'reps';
}

function unitLongText(exercise) {
  return UNIT_LONG[exercise.unit] || 'repeticiones';
}

function repsRange(exercise) {
  return exercise.repMin === exercise.repMax ? String(exercise.repMin) : exercise.repMin + '–' + exercise.repMax;
}

function restText(seconds) {
  var total = Math.max(0, Math.round(seconds || 0));
  var minutes = Math.floor(total / 60);
  var rest = total % 60;
  if (!minutes) return total + ' s';
  if (!rest) return minutes + ' min';
  return minutes + ' min ' + rest + ' s';
}

function formatSetShort(exercise, set) {
  if (!set) return '—';
  var parts = [];
  var weight = numberOrNull(set.weight);
  var reps = numberOrNull(set.reps);
  if (exercise.weighted && weight !== null) parts.push(formatKg(weight));
  if (reps !== null) parts.push(formatNumber(reps) + ' ' + unitText(exercise));
  return parts.length ? parts.join(' × ') : '—';
}

function phaseSettingIsValid(value) {
  return PHASE_KEYS.indexOf(value) !== -1;
}

function ensureState(ctx) {
  if (!ctx.state || typeof ctx.state !== 'object') ctx.state = {};
  var training = ctx.state[NS];
  if (!training || typeof training !== 'object' || Array.isArray(training)) {
    training = {};
    ctx.state[NS] = training;
  }
  if (training.version !== VERSION) training.version = VERSION;
  if (!training.settings || typeof training.settings !== 'object' || Array.isArray(training.settings)) {
    training.settings = {};
  }
  if (!phaseSettingIsValid(training.settings.phase)) training.settings.phase = 'auto';
  if (!training.logs || typeof training.logs !== 'object' || Array.isArray(training.logs)) {
    training.logs = {};
  }
  return training;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getDayLog(training, date) {
  var entry = training && training.logs ? training.logs[date] : null;
  return isPlainObject(entry) ? entry : null;
}

function getExerciseLog(training, date, exerciseId) {
  var entry = getDayLog(training, date);
  if (!entry || !isPlainObject(entry.exercises)) return null;
  var log = entry.exercises[exerciseId];
  return isPlainObject(log) ? log : null;
}

/* Variantes ------------------------------------------------------------------
 * Cada ejercicio guarda por fecha: { sets, variant?, variants?: { id: { sets } } }.
 *   sets      series del ejercicio principal (formato original, sin cambios).
 *   variant   id de la variante elegida; si falta, es el ejercicio principal.
 *   variants  series de cada sustituto. Cambiar de variante nunca borra series.
 * El historial y las comparaciones se calculan siempre dentro de una misma
 * variante: no se mezclan unidades, cargas ni rangos entre ejercicios distintos.
 */
function findVariant(exercise, key) {
  var list = exercise.variants || [];
  for (var i = 0; i < list.length; i += 1) {
    if (list[i].key === key) return list[i];
  }
  return null;
}

function selectedKey(exercise, log) {
  var key = log && typeof log.variant === 'string' ? log.variant : BASE_VARIANT;
  return findVariant(exercise, key) ? key : BASE_VARIANT;
}

/** Ejercicio "efectivo": el principal o el sustituto, con su propia unidad, carga y rango. */
function asVariant(exercise, key) {
  var spec = findVariant(exercise, key);
  if (!spec || spec.isBase) return exercise;
  return Object.assign({}, exercise, {
    name: spec.name,
    unit: spec.unit,
    weighted: spec.weighted,
    sided: spec.sided,
    repMin: spec.repMin,
    repMax: spec.repMax,
    variantKey: spec.key,
    baseName: exercise.name
  });
}

function keyOf(exercise) {
  return exercise.variantKey || BASE_VARIANT;
}

function getVariantSets(log, key) {
  if (!log) return [];
  if (key === BASE_VARIANT) return Array.isArray(log.sets) ? log.sets : [];
  var variants = isPlainObject(log.variants) ? log.variants : null;
  var entry = variants && Object.prototype.hasOwnProperty.call(variants, key) ? variants[key] : null;
  return entry && Array.isArray(entry.sets) ? entry.sets : [];
}

function countDone(sets) {
  var total = 0;
  for (var i = 0; i < sets.length; i += 1) {
    if (isSetDone(sets[i])) total += 1;
  }
  return total;
}

/** Series hechas en todas las variantes del ejercicio (trabajo real de ese día). */
function logDoneCount(log) {
  if (!log) return 0;
  var total = countDone(Array.isArray(log.sets) ? log.sets : []);
  if (isPlainObject(log.variants)) {
    var keys = Object.keys(log.variants);
    for (var i = 0; i < keys.length; i += 1) {
      var entry = log.variants[keys[i]];
      if (entry && Array.isArray(entry.sets)) total += countDone(entry.sets);
    }
  }
  return total;
}

function ensureDayLog(training, date, dayKey) {
  var entry = training.logs[date];
  if (!isPlainObject(entry)) {
    entry = {};
    training.logs[date] = entry;
  }
  if (!entry.day) entry.day = dayKey;
  if (!isPlainObject(entry.exercises)) entry.exercises = {};
  return entry;
}

function ensureExerciseLog(training, date, dayKey, exerciseId) {
  var entry = ensureDayLog(training, date, dayKey);
  var log = entry.exercises[exerciseId];
  if (!isPlainObject(log)) {
    log = { sets: [] };
    entry.exercises[exerciseId] = log;
  }
  if (!Array.isArray(log.sets)) log.sets = [];
  return log;
}

function ensureVariantSets(log, key) {
  if (key === BASE_VARIANT) return log.sets;
  if (!isPlainObject(log.variants)) log.variants = {};
  var entry = log.variants[key];
  if (!isPlainObject(entry)) {
    entry = { sets: [] };
    log.variants[key] = entry;
  }
  if (!Array.isArray(entry.sets)) entry.sets = [];
  return entry.sets;
}

function writeSet(training, date, dayKey, exerciseId, key, setIndex, weight, reps) {
  var log = ensureExerciseLog(training, date, dayKey, exerciseId);
  var sets = ensureVariantSets(log, key);
  while (sets.length <= setIndex) sets.push({ weight: null, reps: null });
  var set = sets[setIndex];
  if (!isPlainObject(set)) {
    set = {};
    sets[setIndex] = set;
  }
  if (weight !== undefined) set.weight = weight;
  if (reps !== undefined) set.reps = reps;
  training.logs[date].updatedAt = new Date().toISOString();
}

function writeVariant(training, date, dayKey, exerciseId, key) {
  var log = ensureExerciseLog(training, date, dayKey, exerciseId);
  if (key === BASE_VARIANT) delete log.variant;
  else log.variant = key;
  training.logs[date].updatedAt = new Date().toISOString();
}

function entryHasWork(entry) {
  if (!entry || !isPlainObject(entry.exercises)) return false;
  var ids = Object.keys(entry.exercises);
  for (var i = 0; i < ids.length; i += 1) {
    if (logDoneCount(entry.exercises[ids[i]]) > 0) return true;
  }
  return false;
}

function getSessionDates(training) {
  var dates = [];
  if (!training || !training.logs) return dates;
  var keys = Object.keys(training.logs);
  for (var i = 0; i < keys.length; i += 1) {
    var key = keys[i];
    if (!parseISODate(key)) continue;
    if (entryHasWork(training.logs[key])) dates.push(key);
  }
  dates.sort();
  return dates;
}

/** Fechas con trabajo de fuerza o de core: la activación y la recuperación no cuentan como carga. */
function getLoadDates(training) {
  var all = getSessionDates(training);
  var dates = [];
  for (var i = 0; i < all.length; i += 1) {
    var entry = training.logs[all[i]];
    if (!entry.day || LOAD_DAYS.indexOf(entry.day) !== -1) dates.push(all[i]);
  }
  return dates;
}

/**
 * Fase automática. La vuelta progresiva no dura una sola sesión: empieza tras
 * más de RETURN_GAP_DAYS sin trabajo de carga y se mantiene durante 2 semanas
 * (4 si la pausa fue de 6 semanas o más), subiendo de etapa a la mitad.
 */
function autoPhaseInfo(training, date) {
  var dates = getLoadDates(training).filter(function (item) { return item < date; });
  if (!dates.length) {
    return { key: 'return', stage: 1, stages: 1, breakDays: null, reason: 'Todavía no hay sesiones de fuerza anteriores registradas.' };
  }
  var start = dates[0];
  var startGap = null;
  for (var i = 1; i < dates.length; i += 1) {
    var gap = daysBetween(dates[i - 1], dates[i]);
    if (gap > RETURN_GAP_DAYS) {
      start = dates[i];
      startGap = gap;
    }
  }
  var last = dates[dates.length - 1];
  var gapNow = daysBetween(last, date);
  if (gapNow > RETURN_GAP_DAYS) {
    start = date;
    startGap = gapNow;
  }
  var stages = startGap !== null && startGap >= LONG_BREAK_DAYS ? 2 : 1;
  var elapsed = daysBetween(start, date);
  if (elapsed < stages * STAGE_DAYS) {
    var reason;
    if (start === date) reason = 'Han pasado ' + startGap + ' días desde tu última sesión de fuerza.';
    else if (startGap !== null) reason = 'Retomaste el entrenamiento el ' + formatShortDate(start) + ', tras ' + startGap + ' días sin sesiones de fuerza.';
    else reason = 'Empezaste a registrar sesiones el ' + formatShortDate(start) + '.';
    return {
      key: 'return',
      stage: Math.min(stages, Math.floor(elapsed / STAGE_DAYS) + 1),
      stages: stages,
      breakDays: startGap,
      reason: reason
    };
  }
  return { key: 'build', stage: 1, stages: 1, breakDays: null, reason: 'Última sesión de fuerza: ' + formatShortDate(last) + '.' };
}

function resolvePhase(training, date) {
  var automatic = autoPhaseInfo(training, date);
  var setting = training.settings.phase;
  if (setting !== 'auto' && phaseSettingIsValid(setting)) {
    var inReturn = setting === 'return' && automatic.key === 'return';
    return {
      key: setting,
      label: PHASE_LABELS[setting],
      manual: true,
      reason: 'Fase elegida manualmente.',
      stage: inReturn ? automatic.stage : 1,
      stages: inReturn ? automatic.stages : 1,
      breakDays: inReturn ? automatic.breakDays : null
    };
  }
  return {
    key: automatic.key,
    label: PHASE_LABELS[automatic.key],
    manual: false,
    reason: automatic.reason,
    stage: automatic.stage,
    stages: automatic.stages,
    breakDays: automatic.breakDays
  };
}

function phaseAdjustsDay(dayKey) {
  return LOAD_DAYS.indexOf(dayKey) !== -1;
}

function estimateMinutes(day, items) {
  var seconds = 0;
  for (var i = 0; i < items.length; i += 1) {
    var item = items[i];
    // 40 s por serie, descansos entre series y 1 min para cambiar de ejercicio.
    seconds += item.target * 40 + Math.max(0, item.target - 1) * item.exercise.restSec + 60;
  }
  var warmup = parseInt(day.warmupDuration, 10) || 0;
  var minutes = seconds / 60 + warmup + (day.ramp ? 4 : 0) + 3;
  return Math.ceil(minutes / 5) * 5;
}

/**
 * Plan de la sesión: series previstas por ejercicio.
 * En la vuelta progresiva la sesión es corta: los ejercicios principales llevan
 * 2 series (3 en la etapa 2), nunca más series totales que RETURN_SET_CAP, y los
 * accesorios van al final, con menos series y marcados como opcionales.
 */
function buildPlan(day, dayKey, phase) {
  var returning = phase.key === 'return' && phaseAdjustsDay(dayKey);
  var items = [];
  var i;
  for (i = 0; i < day.exercises.length; i += 1) {
    var exercise = day.exercises[i];
    var accessory = returning && exercise.ret === 'opt';
    var target = exercise.sets;
    if (returning) target = Math.max(1, Math.min(exercise.sets, accessory ? phase.stage : phase.stage + 1));
    items.push({ exercise: exercise, target: target, accessory: accessory });
  }
  var required = items.filter(function (item) { return !item.accessory; });
  var accessories = items.filter(function (item) { return item.accessory; });
  if (returning) {
    var cap = RETURN_SET_CAP[phase.stage] || RETURN_SET_CAP[1];
    var total = 0;
    for (i = 0; i < required.length; i += 1) total += required[i].target;
    for (i = required.length - 1; i >= 0 && total > cap; i -= 1) {
      var cut = Math.min(required[i].target - 1, total - cap);
      required[i].target -= cut;
      total -= cut;
    }
  }
  var ordered = required.concat(accessories);
  var byId = {};
  var requiredSets = 0;
  var accessorySets = 0;
  for (i = 0; i < ordered.length; i += 1) {
    byId[ordered[i].exercise.id] = ordered[i];
    if (ordered[i].accessory) accessorySets += ordered[i].target;
    else requiredSets += ordered[i].target;
  }
  return {
    returning: returning,
    items: ordered,
    byId: byId,
    requiredCount: required.length,
    accessoryCount: accessories.length,
    requiredSets: requiredSets,
    accessorySets: accessorySets,
    minutes: estimateMinutes(day, required),
    minutesWithAccessories: estimateMinutes(day, ordered)
  };
}

/** Última sesión anterior con series hechas de ESTA variante (nunca de otra). */
function findPreviousExercise(training, exerciseId, key, date) {
  var dates = getSessionDates(training);
  for (var i = dates.length - 1; i >= 0; i -= 1) {
    var current = dates[i];
    if (current >= date) continue;
    var sets = getVariantSets(getExerciseLog(training, current, exerciseId), key);
    if (countDone(sets) > 0) return { date: current, sets: sets, key: key };
  }
  return null;
}

/** ¿Hay historial anterior de este ejercicio en otra variante distinta de la elegida? */
function hasOtherVariantHistory(training, exercise, key, date) {
  var dates = getSessionDates(training);
  for (var i = 0; i < dates.length; i += 1) {
    if (dates[i] >= date) continue;
    var log = getExerciseLog(training, dates[i], exercise.id);
    if (!log) continue;
    for (var j = 0; j < exercise.variants.length; j += 1) {
      var other = exercise.variants[j].key;
      if (other !== key && countDone(getVariantSets(log, other)) > 0) return true;
    }
  }
  return false;
}

/** Series de otras variantes registradas en esta misma fecha (se conservan). */
function keptVariantSets(exercise, log, key) {
  var kept = [];
  if (!log) return kept;
  for (var i = 0; i < exercise.variants.length; i += 1) {
    var spec = exercise.variants[i];
    if (spec.key === key) continue;
    var count = countDone(getVariantSets(log, spec.key));
    if (count > 0) kept.push({ name: spec.name, count: count });
  }
  return kept;
}

function findPreviousDaySession(training, dayKey, date) {
  var dates = getSessionDates(training);
  for (var i = dates.length - 1; i >= 0; i -= 1) {
    var current = dates[i];
    if (current >= date) continue;
    var entry = getDayLog(training, current);
    if (entry && entry.day === dayKey) return { date: current, entry: entry };
  }
  return null;
}

function exerciseVolume(exercise, sets) {
  if (!exercise.weighted || exercise.unit !== 'reps') return 0;
  var total = 0;
  for (var i = 0; i < sets.length; i += 1) {
    var weight = numberOrNull(sets[i].weight);
    var reps = numberOrNull(sets[i].reps);
    if (weight !== null && reps !== null && weight > 0 && reps > 0) total += weight * reps;
  }
  return total;
}

/** Volumen por pareja ejercicio+variante: así solo se comparan cargas equivalentes. */
function variantVolumes(day, entry) {
  var map = {};
  if (!day || !entry || !isPlainObject(entry.exercises)) return map;
  for (var i = 0; i < day.exercises.length; i += 1) {
    var exercise = day.exercises[i];
    var log = entry.exercises[exercise.id];
    if (!isPlainObject(log)) continue;
    for (var j = 0; j < exercise.variants.length; j += 1) {
      var key = exercise.variants[j].key;
      var volume = exerciseVolume(asVariant(exercise, key), getVariantSets(log, key));
      if (volume > 0) map[exercise.id + '|' + key] = volume;
    }
  }
  return map;
}

function sumVolumes(map) {
  var total = 0;
  var keys = Object.keys(map);
  for (var i = 0; i < keys.length; i += 1) total += map[keys[i]];
  return total;
}

function comparableVolumes(current, previous) {
  var result = { current: 0, previous: 0 };
  var keys = Object.keys(current);
  for (var i = 0; i < keys.length; i += 1) {
    if (Object.prototype.hasOwnProperty.call(previous, keys[i])) {
      result.current += current[keys[i]];
      result.previous += previous[keys[i]];
    }
  }
  return result;
}

function isBetterSet(exercise, candidate, best) {
  if (exercise.weighted) {
    var weight = numberOrNull(candidate.weight) || 0;
    var bestWeight = numberOrNull(best.weight) || 0;
    if (weight !== bestWeight) return weight > bestWeight;
  }
  return numberOrNull(candidate.reps) > numberOrNull(best.reps);
}

function topSetText(exercise, sets) {
  var best = null;
  for (var i = 0; i < sets.length; i += 1) {
    var set = sets[i];
    if (!isSetDone(set)) continue;
    if (!best || isBetterSet(exercise, set, best)) best = set;
  }
  return best ? formatSetShort(exercise, best) : '';
}

function exerciseStats(exercise, targetSets, sets, phaseKey) {
  var done = [];
  for (var i = 0; i < sets.length; i += 1) {
    if (isSetDone(sets[i])) done.push(sets[i]);
  }
  var target = Math.max(1, targetSets);
  var volume = exerciseVolume(exercise, done);
  var totalReps = 0;
  var totalSeconds = 0;
  var totalMinutes = 0;
  var totalMeters = 0;
  for (var j = 0; j < done.length; j += 1) {
    var reps = numberOrNull(done[j].reps) || 0;
    if (exercise.unit === 'seg') totalSeconds += reps;
    else if (exercise.unit === 'min') totalMinutes += reps;
    else if (exercise.unit === 'm') totalMeters += reps;
    else totalReps += reps;
  }
  var allWithin = done.length > 0;
  var allAtTop = done.length > 0;
  for (var k = 0; k < done.length; k += 1) {
    var value = numberOrNull(done[k].reps);
    if (value === null || value < exercise.repMin) allWithin = false;
    if (value === null || value < exercise.repMax) allAtTop = false;
  }
  var completeTarget = done.length >= target;
  var label = 'Pendiente';
  var tone = 'idle';
  if (done.length > 0 && !completeTarget) {
    label = 'En curso';
    tone = 'warn';
  } else if (done.length > 0 && completeTarget && !allWithin) {
    label = 'Bajo objetivo';
    tone = 'warn';
  } else if (done.length > 0 && completeTarget) {
    label = 'Completo';
    tone = 'ok';
  }
  return {
    done: done,
    doneCount: done.length,
    target: target,
    volume: volume,
    totalReps: totalReps,
    totalSeconds: totalSeconds,
    totalMinutes: totalMinutes,
    totalMeters: totalMeters,
    allWithin: allWithin,
    allAtTop: allAtTop,
    completeTarget: completeTarget,
    label: label,
    tone: tone
  };
}

function workText(exercise, stats) {
  if (!stats.doneCount) return '';
  if (exercise.unit === 'seg') return formatNumber(stats.totalSeconds) + ' s';
  if (exercise.unit === 'min') return formatNumber(stats.totalMinutes) + ' min';
  if (exercise.unit === 'm') return formatNumber(stats.totalMeters) + ' m';
  if (exercise.weighted && stats.volume > 0) return formatVolume(stats.volume);
  return formatNumber(stats.totalReps) + ' ' + unitText(exercise);
}

function progressionMessage(exercise, stats, phaseKey, firstWithVariant) {
  if (!stats.doneCount) {
    if (firstWithVariant) {
      return 'Es la primera vez que registras esta variante: empieza con una carga ligera y deja 3–4 repeticiones en reserva hasta calibrarla.';
    }
    return 'Registra la primera serie para ver tu progreso y recibir una recomendación.';
  }
  if (!stats.completeTarget) {
    var remaining = stats.target - stats.doneCount;
    return (remaining === 1 ? 'Te queda 1 serie' : 'Te quedan ' + remaining + ' series') + ' de las ' + stats.target + ' previstas. Si el tiempo aprieta, prioriza la técnica.';
  }
  if (!stats.allWithin) {
    return 'Mantén la carga y consolida el rango antes de subir: busca al menos ' + exercise.repMin + ' ' + unitText(exercise) + ' en todas las series.';
  }
  if (!stats.allAtTop) {
    return 'Carga bien ajustada. Repite esta carga y busca el máximo del rango (' + exercise.repMax + ' ' + unitText(exercise) + ') con una técnica estable.';
  }
  if (phaseKey === 'return') {
    return 'Buen cierre de la vuelta: repite esta carga una sesión más antes de subir.';
  }
  if (exercise.weighted && exercise.unit === 'reps') {
    return 'Progresión posible: +2,5 kg o +1 repetición la próxima vez, manteniendo 2–3 repeticiones en reserva.';
  }
  if (exercise.unit === 'seg') {
    return 'Progresión posible: suma 5 s por serie o una serie extra cuando mantengas la técnica.';
  }
  if (exercise.unit === 'min') {
    return 'Progresión posible: suma 2–3 min manteniendo un esfuerzo cómodo.';
  }
  if (exercise.unit === 'm') {
    return 'Progresión posible: suma 2–4 m o una serie manteniendo la técnica.';
  }
  return 'Progresión posible: añade 1–2 repeticiones por serie cuando mantengas el control.';
}

/**
 * context: { date, isVariant, otherHistory }
 * `previous` es siempre de la misma variante; si no existe, no se muestra ninguna carga.
 */
function exerciseFeedbackHtml(exercise, stats, previous, phaseKey, context) {
  var info = context || {};
  var meta = stats.doneCount + '/' + stats.target + ' series';
  var work = workText(exercise, stats);
  if (work) meta += ' · ' + work;
  var previousText = '';
  if (previous) {
    var previousStats = exerciseStats(exercise, stats.target, previous.sets, 'build');
    var previousWork = workText(exercise, previousStats);
    previousText = 'Antes: ' + formatShortDate(previous.date);
    var age = info.date ? daysBetween(previous.date, info.date) : 0;
    if (age > STALE_DAYS) previousText += ' (hace ' + age + ' días)';
    if (previousWork) previousText += ' · ' + previousWork;
    // Solo se compara una sesión completa y con el mismo número de series: un registro parcial no es comparable.
    if (stats.completeTarget && previousStats.doneCount === stats.target && stats.volume > 0 && previousStats.volume > 0) {
      var delta = Math.round(((stats.volume - previousStats.volume) / previousStats.volume) * 100);
      if (delta !== 0) previousText += ' (' + (delta > 0 ? '+' : '') + delta + ' %)';
    }
  } else if (info.isVariant) {
    previousText = 'Sin registro anterior de esta variante.' + (info.otherHistory ? ' No se reutilizan cargas de otras variantes.' : '');
  } else if (info.otherHistory) {
    previousText = 'Sin registro anterior del ejercicio principal; las variantes tienen su propio historial.';
  } else {
    previousText = 'Sin registro anterior de este ejercicio.';
  }
  var top = topSetText(exercise, stats.done);
  var tip = progressionMessage(exercise, stats, phaseKey || 'build', Boolean(info.isVariant) && !previous);
  return '<span class="tr-fb-status ' + stats.tone + '">' + stats.label + '</span>' +
    '<span class="tr-fb-meta">' + meta + '</span>' +
    (top ? '<span class="tr-fb-meta">Mejor serie: ' + top + '</span>' : '') +
    '<span class="tr-fb-meta">' + previousText + '</span>' +
    '<p class="tr-fb-tip">' + tip + '</p>';
}

function variantMeta(spec) {
  var range = spec.repMin === spec.repMax ? String(spec.repMin) : spec.repMin + '–' + spec.repMax;
  return 'Objetivo: ' + range + ' ' + (UNIT_LONG[spec.unit] || 'repeticiones') + (spec.sided ? ' por lado' : '') + ' · ' + (spec.weighted ? 'con peso' : 'sin peso');
}


var BASE = {
  sentadilla: {
    name: 'Sentadilla trasera',
    target: 'Cuádriceps · glúteo · tronco',
    why: 'Patrón bilateral de fuerza: más capacidad para sprint, salto y duelos, con una carga controlada. Entrena extensión de rodilla y cadera de forma conjunta, sin gestos que no aparecen en el campo.',
    cues: ['Pies a la anchura de los hombros y puntas ligeramente hacia fuera.', 'Inhala, bloquea el tronco y baja con las rodillas alineadas con los pies.', 'Empuja el suelo para subir; evita que la cadera se adelante.'],
    subs: [sub('goblet', 'Sentadilla goblet', 'menos carga axial y más fácil de controlar.', { min: 8, max: 10 }), sub('prensa', 'Prensa de piernas', 'si la espalda o la técnica limitan.', { min: 8, max: 10 }), sub('bulgara', 'Sentadilla búlgara', 'más unilateral y con menos carga total.', { sided: true, min: 6, max: 8 })],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  rdl: {
    name: 'Peso muerto rumano',
    target: 'Isquios · glúteo · bisagra de cadera',
    why: 'Trabaja la bisagra de cadera y la fase excéntrica de los isquios, clave para frenar un sprint y cambiar de dirección. Complementa el trabajo del curl nórdico.',
    cues: ['Rodillas semiflexionadas y fijas; lleva la cadera hacia atrás.', 'Mantén la barra cerca de las piernas y la espalda neutra.', 'Baja hasta notar tensión en isquios, sin redondear la espalda.'],
    subs: [sub('empuje-cadera', 'Empuje de cadera', 'si la bisagra te cuesta o buscas menos demanda lumbar.', { min: 8, max: 10 }), sub('curl-femoral', 'Curl femoral', 'para trabajar isquios con rodilla.', { min: 8, max: 12 }), sub('rdl-una-pierna', 'Peso muerto a una pierna', 'más equilibrio y control unilateral.', { sided: true })],
    basis: 'ACSM 2009 · prevención de isquios'
  },
  bench: {
    name: 'Press banca',
    target: 'Pecho · tríceps · hombro',
    why: 'Fuerza de empuje para proteger el balón, sostener duelos y mantener un hombro fuerte. Controla la bajada y usa un rango sin dolor.',
    cues: ['Escápulas retraídas y pies firmes en el suelo.', 'Baja la barra al esternón con los codos a unos 45 grados.', 'Empuja sin rebotar; muñecas alineadas con los antebrazos.'],
    subs: [sub('flexiones', 'Flexiones', 'sin material y con la dificultad fácil de regular.', { weighted: false, min: 8, max: 12 }), sub('landmine', 'Press landmine', 'trayectoria más amable para el hombro.'), sub('mancuernas', 'Press con mancuernas', 'más rango y control bilateral.')],
    basis: 'ACSM 2009'
  },
  row: {
    name: 'Remo con mancuerna',
    target: 'Dorsal · romboides · bíceps',
    why: 'Equilibra el volumen de empuje, mejora la estabilidad escapular y ayuda a proteger el balón en los duelos. Un dorsal fuerte también sostiene la postura al correr.',
    cues: ['Tira con el codo hacia la cadera, no con la mano.', 'Evita encoger el hombro; mantén el cuello largo.', 'Controla dos segundos la vuelta.'],
    subs: [sub('dominadas-asistidas', 'Dominadas asistidas', 'si tienes acceso a banda o máquina. Se anotan las repeticiones, no la asistencia.', { weighted: false, min: 5, max: 8 }), sub('remo-invertido', 'Remo invertido', 'con el peso corporal y una barra baja.', { weighted: false, min: 8, max: 12 }), sub('remo-polea', 'Remo en polea', 'más estable si la espalda se cansa.')],
    basis: 'ACSM 2009'
  },
  bulgara: {
    name: 'Sentadilla búlgara',
    target: 'Cuádriceps · glúteo · estabilidad',
    why: 'Fuerza unilateral con demandas de equilibrio y control de rodilla. Útil para cambios de dirección y para reducir diferencias entre piernas.',
    cues: ['Pie delantero firme; talón trasero elevado y apoyado.', 'Baja vertical y deja que la rodilla delantera siga la punta del pie.', 'Tronco estable; no busques profundidad a costa de la rodilla.'],
    subs: [sub('subida-cajon', 'Subida al cajón', 'más sencilla de controlar.'), sub('split', 'Sentadilla split', 'menos equilibrio y buena progresión.'), sub('zancada-inversa', 'Zancada inversa', 'si la rodilla protesta en la búlgara.')],
    basis: 'ACSM 2009 · trabajo unilateral',
    sided: true
  },
  nordic: {
    name: 'Curl nórdico',
    target: 'Isquios · fase excéntrica',
    why: 'El curl nórdico es una de las intervenciones con mejor evidencia para reducir lesiones de isquios en fútbol: entrena la fase excéntrica usando el cuerpo como carga.',
    cues: ['Rodillas en el suelo, cadera extendida y tronco en línea.', 'Baja lo más despacio posible; frena con los isquios, no con la espalda.', 'Usa las manos o una banda para controlar la bajada si hace falta.'],
    subs: [sub('curl-excentrico', 'Curl femoral excéntrico', 'en máquina, con bajada de 3 segundos.', { weighted: true, min: 6, max: 8 }), sub('curl-deslizante', 'Curl deslizante', 'con toalla o disco, más fácil de regular.', { min: 8, max: 10 }), sub('nordic-isometrico', 'Isométrico nórdico', 'si hoy buscas activar sin daño muscular. Se anota en segundos.', { unit: 'seg', min: 20, max: 30 })],
    basis: 'van Dyk et al., 2019',
    weighted: false
  },
  gemelo: {
    name: 'Elevación de gemelos',
    target: 'Gemelos · tendón de Aquiles',
    why: 'Gemelos y sóleo absorben y devuelven energía en cada zancada. Fortalecerlos da margen al tendón de Aquiles y mejora la capacidad de sprint.',
    cues: ['Sube lo máximo posible sin rebotar.', 'Baja lento hasta el estiramiento y controla dos o tres segundos.', 'Rodilla recta para el gemelo; sentado y con la rodilla doblada para el sóleo.'],
    subs: [sub('soleo', 'Sóleo sentado', 'para la porción profunda del tríceps sural.', { min: 12, max: 15 }), sub('gemelo-prensa', 'Gemelo en prensa', 'si necesitas más estabilidad.'), sub('gemelo-una-pierna', 'Gemelo a una pierna', 'para corregir diferencias.', { sided: true })],
    basis: 'Carga progresiva del tendón'
  },
  pallof: {
    name: 'Press Pallof',
    target: 'Core · anti-rotación',
    why: 'Resistir la rotación entrena al tronco para transferir fuerza entre cadera y hombros sin perder posición en duelos y cambios de dirección.',
    cues: ['Pies firmes, cadera y hombros de frente.', 'Empuja la banda o polea hacia delante y resiste el giro.', 'Respira; no aguantes el aire durante toda la serie.'],
    subs: [sub('pallof-polea', 'Pallof en polea', 'más fácil de dosificar que con banda.'), sub('rotacion-banda', 'Rotación controlada con banda', 'si no tienes polea. Sin peso anotado.', { weighted: false }), sub('plancha-lateral', 'Plancha lateral', 'otra forma de resistir el giro. Se anota en segundos.', { unit: 'seg', weighted: false, min: 25, max: 35 })],
    basis: 'Estabilidad del tronco · uso habitual',
    sided: true
  },
  'dead-bug': {
    name: 'Dead bug',
    target: 'Core anterior · control lumbo-pélvico',
    why: 'Enseña a mantener la columna estable mientras mueves brazos y piernas, una base para correr y cambiar de dirección sin perder posición.',
    cues: ['Espalda baja pegada al suelo y costillas abajo.', 'Mueve brazo y pierna contrarios despacio.', 'Si la espalda se arquea, reduce el recorrido.'],
    subs: [sub('dead-bug-talon', 'Dead bug con talón apoyado', 'versión más sencilla.'), sub('plancha-frontal', 'Plancha frontal', 'si prefieres un isométrico. Se anota en segundos.', { unit: 'seg', sided: false, min: 25, max: 35 }), sub('bird-dog', 'Bird dog', 'para coordinar extensión de cadera.', { min: 8, max: 8 })],
    basis: 'Control motor · uso habitual',
    weighted: false,
    sided: true
  },
  copenhagen: {
    name: 'Copenhagen',
    target: 'Aductores · cadera',
    why: 'El Copenhagen fortalece los aductores de forma específica. En fútbol se asoció a menos problemas de ingle cuando se integra de forma progresiva.',
    cues: ['Cuerpo en línea y cadera elevada.', 'Activa el aductor de la pierna de apoyo y no dejes caer la cadera.', 'Si eres nuevo, empieza con la rodilla apoyada y la palanca corta.'],
    subs: [sub('copenhagen-corto', 'Copenhagen corto', 'rodilla apoyada, menos palanca.'), sub('aduccion-banda', 'Aducción con banda', 'más sencilla de regular.', { min: 10, max: 12 }), sub('aductores-maquina', 'Aductores en máquina', 'si necesitas una opción estable. Se anota el peso de la máquina.', { weighted: true, sided: false, min: 8, max: 12 })],
    basis: 'Harøy et al., 2019',
    weighted: false,
    sided: true
  },
  'side-plank': {
    name: 'Plancha lateral',
    target: 'Oblicuos · glúteo medio',
    why: 'Trabaja la estabilidad lateral del tronco y la cadera. Útil para aguantar empujones y mantener la pelvis estable al correr.',
    cues: ['Codo bajo el hombro y cuerpo en línea.', 'Aprieta glúteo y eleva la cadera.', 'Si te duele el hombro, apoya la mano o reduce el tiempo.'],
    subs: [sub('plancha-lateral-rodilla', 'Plancha lateral con rodilla apoyada', 'menos palanca.'), sub('granjero', 'Paseo del granjero', 'carga lateral con más transferencia. Se anota en metros y con peso.', { unit: 'm', weighted: true, sided: false, min: 20, max: 30 }), sub('pallof', 'Pallof', 'anti-rotación de pie. Se anota en repeticiones.', { unit: 'reps', min: 10, max: 10 })],
    basis: 'Estabilidad lateral · uso habitual',
    weighted: false,
    unit: 'seg',
    sided: true
  },
  'bird-dog': {
    name: 'Bird dog',
    target: 'Core · extensión de cadera',
    why: 'Coordina tronco y cadera con control. Buen complemento de bajo coste para la estabilidad lumbar y la extensión de cadera.',
    cues: ['Manos bajo hombros y rodillas bajo cadera.', 'Extiende brazo y pierna contrarios sin girar la pelvis.', 'Pausa dos segundos arriba y vuelve lento.'],
    subs: [sub('dead-bug', 'Dead bug', 'si te cuesta mantener la pelvis estable.', { min: 8, max: 10 }), sub('plancha-hombro', 'Plancha con toque de hombro', 'más anti-rotación.', { sided: false, min: 10, max: 12 }), sub('extension-cuadrupedia', 'Extensión de cadera en cuadrupedia', 'solo pierna, más sencilla.', { min: 10, max: 12 })],
    basis: 'Control motor · uso habitual',
    weighted: false,
    sided: true
  },
  farmer: {
    name: 'Paseo del granjero',
    target: 'Agarre · core · cadera',
    why: 'Cargar peso a un lado exige resistencia lateral y agarre. Transfiere a los duelos y a mantener el tronco firme mientras te mueves.',
    cues: ['Hombros atrás, costillas abajo y pasos cortos.', 'No te inclines hacia la carga.', 'Si falla el agarre antes que el core, baja el peso o usa muñequeras.'],
    subs: [sub('maleta', 'Maleta a una mano', 'misma idea con menos distancia.', { sided: true, min: 10, max: 20 }), sub('granjero-mancuernas', 'Paseo con dos mancuernas', 'si el agarre es el límite.'), sub('plancha-lateral', 'Plancha lateral', 'sin desplazamiento. Se anota en segundos y sin peso.', { unit: 'seg', weighted: false, sided: true, min: 25, max: 35 })],
    basis: 'Fuerza de agarre y core · uso habitual',
    unit: 'm'
  },
  hollow: {
    name: 'Hollow hold',
    target: 'Recto abdominal · anti-extensión',
    why: 'Mantener la columna estable con el tronco en tensión mejora la rigidez del core para sprint y saltos.',
    cues: ['Espalda baja pegada al suelo.', 'Brazos y piernas extendidos según tu control.', 'Si aparece dolor lumbar, dobla las rodillas o reduce el tiempo.'],
    subs: [sub('hollow-rodillas', 'Hollow con rodillas dobladas', 'menos palanca.'), sub('plancha-frontal', 'Plancha frontal', 'isométrico más fácil de dosificar.'), sub('dead-bug', 'Dead bug', 'control dinámico sin tanta tensión. Se anota en repeticiones.', { unit: 'reps', sided: true, min: 8, max: 10 })],
    basis: 'Práctica de core · uso habitual',
    weighted: false,
    unit: 'seg'
  },
  'hip-thrust': {
    name: 'Empuje de cadera',
    target: 'Glúteo · extensión de cadera',
    why: 'Aporta fuerza de extensión de cadera con poca carga en la columna. Útil para sprint y para equilibrar el trabajo de isquios.',
    cues: ['Escápulas apoyadas en el banco y barbilla hacia el pecho.', 'Empuja con los talones y aprieta el glúteo arriba.', 'No arquees la espalda al bloquear.'],
    subs: [sub('puente-gluteo', 'Puente de glúteo', 'sin banco y con menos carga.', { weighted: false, min: 12, max: 15 }), sub('empuje-una-pierna', 'Empuje a una pierna', 'más unilateral.', { sided: true }), sub('rdl', 'Peso muerto rumano', 'si prefieres bisagra de pie.')],
    basis: 'ACSM 2009 · extensión de cadera'
  },
  'sl-rdl': {
    name: 'Peso muerto a una pierna',
    target: 'Isquios · glúteo · equilibrio',
    why: 'Versión unilateral de la bisagra: entrena isquios y control de cadera sobre una sola pierna, muy cerca del gesto de carrera.',
    cues: ['Pie de apoyo firme y rodilla blanda.', 'Cadera atrás, tronco largo y pierna libre acompañando.', 'Mantén la pelvis nivelada; no abras la cadera.'],
    subs: [sub('rdl-bilateral', 'Peso muerto rumano bilateral', 'si el equilibrio limita.', { sided: false, min: 8, max: 10 }), sub('curl-una-pierna', 'Curl femoral a una pierna', 'con apoyo.', { min: 8, max: 10 }), sub('bird-dog-peso', 'Bird dog con peso', 'más control y menos carga.', { min: 8, max: 10 })],
    basis: 'ACSM 2009 · unilateralidad',
    sided: true
  },
  'calf-iso': {
    name: 'Isométrico de gemelo',
    target: 'Gemelo · tendón de Aquiles',
    why: 'Isométrico de bajo coste para activar el tríceps sural sin generar fatiga. Útil antes de entrenar o competir.',
    cues: ['Sube a la punta de los pies y mantén.', 'Alinea tobillo, rodilla y cadera.', 'Respira; no aguantes la respiración.'],
    subs: [sub('iso-prensa', 'Isométrico en prensa', 'con tobillo estable.', { weighted: true }), sub('talones-lentos', 'Elevación lenta de talones', 'si prefieres movimiento. Se anota en repeticiones.', { unit: 'reps', min: 10, max: 12 })],
    basis: 'Activación del tendón · uso habitual',
    weighted: false,
    unit: 'seg'
  },
  'nordic-iso': {
    name: 'Isométrico nórdico',
    target: 'Isquios · activación',
    why: 'Activa isquios con poco daño muscular, útil en días de partido o como parte de la activación.',
    cues: ['Rodillas apoyadas y tronco inclinado.', 'Aprieta isquios y mantén la cadera extendida.', 'Baja la intensidad si aparece calambre.'],
    subs: [sub('puente-iso', 'Puente isométrico a una pierna', 'más fácil de regular.', { sided: true }), sub('curl-iso-maquina', 'Curl isométrico en máquina', 'con carga estable.', { weighted: true })],
    basis: 'Activación de isquios · uso habitual',
    weighted: false,
    unit: 'seg'
  },
  'band-walk': {
    name: 'Paseo lateral con banda',
    target: 'Glúteo medio · cadera',
    why: 'Activa el glúteo medio y prepara la cadera para cambios de dirección y estabilidad de rodilla.',
    cues: ['Banda por encima de las rodillas o en los tobillos.', 'Pasos laterales sin arrastrar; rodillas alineadas.', 'Tronco alto y abdomen suave activo.'],
    subs: [sub('monster-walk', 'Monster walk', 'si la banda se sube a los muslos.', { sided: false }), sub('abduccion-polea', 'Abducción en polea', 'más carga controlada. Se anota en repeticiones.', { unit: 'reps', weighted: true, min: 10, max: 12 }), sub('puente-banda', 'Puente con banda', 'sin desplazamiento. Se anota en repeticiones.', { unit: 'reps', sided: false, min: 10, max: 15 })],
    basis: 'Activación de cadera · uso habitual',
    weighted: false,
    unit: 'pasos',
    sided: true
  },
  'glute-bridge': {
    name: 'Puente de glúteo',
    target: 'Glúteo · core',
    why: 'Activa glúteo y extensión de cadera con baja demanda. Ideal como preparación o trabajo de mantenimiento.',
    cues: ['Talones cerca del glúteo.', 'Empuja el suelo y aprieta glúteo arriba.', 'Costillas abajo; no arquees la lumbar.'],
    subs: [sub('empuje-cadera', 'Empuje de cadera', 'si tienes banco y quieres más carga.', { weighted: true, min: 8, max: 10 }), sub('puente-una-pierna', 'Puente a una pierna', 'más unilateral.', { sided: true, min: 8, max: 10 }), sub('bird-dog', 'Bird dog', 'control de cadera sin carga.', { sided: true, min: 8, max: 8 })],
    basis: 'Activación de glúteo · uso habitual',
    weighted: false
  },
  'leg-swing': {
    name: 'Balanceo de pierna',
    target: 'Cadera · movilidad dinámica',
    why: 'Prepara la cadera para el rango de sprint sin estiramientos estáticos largos antes de competir.',
    cues: ['Apóyate y mantén el tronco estable.', 'Balanceo controlado y sin dolor.', 'Aumenta el rango poco a poco.'],
    subs: [sub('balanceo-frontal', 'Balanceo frontal', 'otro plano de cadera.'), sub('circulos-cadera', 'Círculos de cadera', 'movilidad más global.'), sub('movilidad-9090', 'Movilidad 90/90', 'con más control.', { min: 6, max: 8 })],
    basis: 'Preparación neuromuscular · uso habitual',
    weighted: false,
    sided: true
  },
  'a-skip': {
    name: 'A-skip',
    target: 'Coordinación · cadera · tobillo',
    why: 'Ejercicio de carrera que activa tobillo, rodilla y cadera y prepara el patrón de sprint.',
    cues: ['Rodilla arriba y pie activo.', 'Apoya el pie justo debajo de la cadera.', 'Ritmo rápido y ligero; no busques zancada larga.'],
    subs: [sub('skipping', 'Skipping', 'más fácil y con menos coordinación.'), sub('talones-gluteo', 'Talones al glúteo', 'para activar isquios en carrera.'), sub('marcha-rapida', 'Marcha rápida', 'si todavía no controlas el patrón.')],
    basis: 'Preparación neuromuscular · uso habitual',
    weighted: false,
    unit: 'm'
  },
  pogo: {
    name: 'Pogo',
    target: 'Tobillo · reactividad',
    why: 'Saltos pequeños y rígidos que preparan el tendón de Aquiles y la reactividad del tobillo.',
    cues: ['Rodillas casi rectas y rebote en el antepié.', 'Contactos rápidos y silenciosos.', 'Baja la altura si notas molestia.'],
    subs: [sub('saltos-sitio', 'Saltos en el sitio', 'con más flexión de rodilla.'), sub('skipping-bajo', 'Skipping bajo', 'sin impacto.'), sub('talones-rapidos', 'Elevación rápida de talones', 'sin saltar.')],
    basis: 'Preparación del tobillo · uso habitual',
    weighted: false
  },
  'hip-flexor': {
    name: 'Estiramiento de psoas',
    target: 'Flexor de cadera',
    why: 'La cadera pasa muchas horas flexionada. Recuperar extensión ayuda a correr sin compensar con la lumbar.',
    cues: ['Rodilla trasera apoyada y pelvis neutra.', 'Avanza la cadera sin arquear la espalda.', 'Respira y mantén una tensión suave, sin dolor.'],
    subs: [sub('psoas-pared', 'Estiramiento en pared', 'si el suelo incomoda.'), sub('movilidad-9090', 'Movilidad 90/90', 'si prefieres dinámico. Se anota en repeticiones.', { unit: 'reps', min: 6, max: 8 })],
    basis: 'Movilidad de cadera · uso habitual',
    weighted: false,
    unit: 'seg',
    sided: true
  },
  'adductor-rockback': {
    name: 'Rockback de aductores',
    target: 'Aductores · cadera',
    why: 'Movilidad suave para la cara interna de la cadera, útil después de días de campo con muchos cambios de dirección.',
    cues: ['Rodillas apoyadas y pies abiertos.', 'Lleva la cadera atrás manteniendo la espalda larga.', 'No fuerces el rango ni rebotes.'],
    subs: [sub('mariposa', 'Mariposa sentado', 'más pasiva. Se anota en segundos.', { unit: 'seg', sided: false, min: 30, max: 45 }), sub('copenhagen-corto', 'Copenhagen corto', 'si buscas activación suave.', { min: 6, max: 8 })],
    basis: 'Movilidad de cadera · uso habitual',
    weighted: false,
    sided: true
  },
  'cat-cow': {
    name: 'Gato-camello',
    target: 'Columna · movilidad',
    why: 'Movilidad suave de columna para recuperar sensación de movimiento y reducir rigidez percibida.',
    cues: ['Manos bajo hombros y rodillas bajo cadera.', 'Alterna redondeo y extensión sin forzar.', 'Coordina con la respiración.'],
    subs: [sub('cuadrupedia', 'Movilidad en cuadrupedia', 'círculos suaves.'), sub('rotacion-toracica', 'Rotación torácica', 'si buscas más rotación.', { sided: true })],
    basis: 'Movilidad suave · uso habitual',
    weighted: false
  },
  thoracic: {
    name: 'Rotación torácica',
    target: 'Columna dorsal · rotación',
    why: 'Recuperar rotación torácica ayuda a que la cadera y el hombro no compensen durante el gesto deportivo.',
    cues: ['Manos bajo hombros y rodillas bajo cadera.', 'Abre el codo hacia el techo sin mover la pelvis.', 'Respira al final del rango y vuelve lento.'],
    subs: [sub('rotacion-sentado', 'Rotación sentado', 'si el suelo incomoda.'), sub('gato-camello', 'Gato-camello', 'movilidad más global.', { sided: false, min: 8, max: 10 })],
    basis: 'Movilidad torácica · uso habitual',
    weighted: false,
    sided: true
  },
  breathing: {
    name: 'Respiración 90/90',
    target: 'Diafragma · control',
    why: 'Respirar lento en una posición cómoda favorece la relajación y baja el tono después de entrenar o competir.',
    cues: ['Tumbado, con las piernas en 90/90 sobre una pared o una silla.', 'Inhala por la nariz y exhala largo, sin forzar.', 'Costillas abajo; cuello y mandíbula relajados.'],
    subs: [sub('respiracion-sentado', 'Respiración sentado', 'si no puedes tumbarte con los pies elevados.'), sub('respiracion-pelota', 'Respiración con pelota', 'apoyando la espalda.')],
    basis: 'Recuperación · uso habitual',
    weighted: false,
    unit: 'min'
  },
  bike: {
    name: 'Bici estática suave',
    target: 'Aeróbico de recuperación',
    why: 'Rodaje cómodo para mover sangre sin añadir fatiga. Mantén una intensidad en la que puedas conversar.',
    cues: ['Cadencia cómoda y resistencia baja.', 'Espalda relajada y hombros bajos.', 'Si no puedes hablar, baja el ritmo.'],
    subs: [sub('caminata', 'Caminata', 'sin material.'), sub('eliptica', 'Elíptica suave', 'si la prefieres.')],
    basis: 'Recuperación activa · uso habitual',
    weighted: false,
    unit: 'min'
  },
  walk: {
    name: 'Caminata',
    target: 'Recuperación activa',
    why: 'Caminar facilita el movimiento y reduce la rigidez percibida sin coste de recuperación.',
    cues: ['Ritmo cómodo y postura alta.', 'Respira por la nariz si puedes.', 'No busques pasos rápidos ni fatiga.'],
    subs: [sub('bici-suave', 'Bici suave', 'si prefieres cero impacto.'), sub('movilidad-suave', 'Movilidad suave', 'si el día es de descanso.')],
    basis: 'Recuperación activa · uso habitual',
    weighted: false,
    unit: 'min'
  },
  'calf-stretch': {
    name: 'Estiramiento de gemelo',
    target: 'Gemelo · tobillo',
    why: 'Mantener el rango de tobillo ayuda a que la zancada y la sentadilla no pierdan profundidad.',
    cues: ['Manos a la pared y pierna trasera estirada.', 'Talón al suelo y rodilla trasera recta.', 'Tensión suave, sin rebotes ni dolor.'],
    subs: [sub('gemelo-escalon', 'Estiramiento en escalón', 'más control del rango.'), sub('tobillo-pared', 'Movilidad de tobillo en pared', 'dinámico y suave. Se anota en repeticiones.', { unit: 'reps', min: 8, max: 10 })],
    basis: 'Movilidad de tobillo · uso habitual',
    weighted: false,
    unit: 'seg',
    sided: true
  },
  'hamstring-iso': {
    name: 'Isométrico de isquios',
    target: 'Isquios · activación suave',
    why: 'Activa isquios con poco daño muscular en un día de recuperación. La idea es sentir tensión, no fatiga.',
    cues: ['Talón clavado en el suelo con rodilla semiflexionada.', 'Aprieta isquios sin mover la cadera.', 'Respira y mantén una tensión moderada.'],
    subs: [sub('puente-isometrico', 'Puente isométrico', 'con cadera elevada.'), sub('nordic-isometrico', 'Isométrico nórdico', 'si toleras la posición.')],
    basis: 'Activación suave · uso habitual',
    weighted: false,
    unit: 'seg'
  }
};

/**
 * Sustituto de un ejercicio. Hereda unidad, carga, lado y rango del ejercicio
 * principal salvo que se indique lo contrario. El id es estable: se guarda en
 * el registro, así que no debe cambiarse una vez publicado.
 * opts: { unit, weighted, sided, min, max }
 */
function sub(id, name, description, opts) {
  return Object.assign({ id: id, n: name, d: description }, opts || {});
}

function buildVariants(exercise) {
  var seen = {};
  seen[BASE_VARIANT] = true;
  var list = [{
    key: BASE_VARIANT,
    name: exercise.name,
    description: 'Ejercicio principal del plan.',
    unit: exercise.unit,
    weighted: exercise.weighted,
    sided: exercise.sided,
    repMin: exercise.repMin,
    repMax: exercise.repMax,
    isBase: true
  }];
  var subs = exercise.subs || [];
  for (var i = 0; i < subs.length; i += 1) {
    var item = subs[i];
    if (!item.id || seen[item.id]) throw new Error('Variante repetida o sin id en ' + exercise.id + ': ' + item.id);
    seen[item.id] = true;
    var repMin = item.min !== undefined ? item.min : exercise.repMin;
    var repMax = item.max !== undefined ? item.max : exercise.repMax;
    // Si cambia la unidad y no se indica rango, el del ejercicio principal no tiene sentido.
    if (item.unit !== undefined && item.unit !== exercise.unit && item.min === undefined) {
      throw new Error('Falta el rango de la variante ' + item.id + ' de ' + exercise.id);
    }
    list.push({
      key: item.id,
      name: item.n,
      description: item.d,
      unit: item.unit !== undefined ? item.unit : exercise.unit,
      weighted: item.weighted !== undefined ? item.weighted : exercise.weighted,
      sided: item.sided !== undefined ? item.sided : exercise.sided,
      repMin: repMin,
      repMax: repMax !== undefined ? repMax : repMin,
      isBase: false
    });
  }
  return list;
}

function p(id, options) {
  var base = BASE[id];
  if (!base) throw new Error('Ejercicio desconocido: ' + id);
  var exercise = Object.assign({ id: id, unit: 'reps', weighted: true, group: '', sided: false }, base, options || {});
  exercise.variants = buildVariants(exercise);
  return exercise;
}

function w(name, dose, cue) {
  return { n: name, d: dose, c: cue };
}

var DAYS = {
  strength: {
    label: 'Fuerza global',
    eyebrow: 'Día de fuerza',
    intro: 'Fuerza bilateral y unilateral, empuje, tracción y prehab de isquios. Es la sesión que sostiene potencia, sprint y duelos; si el partido está cerca, reduce el volumen.',
    duration: '60–75 min',
    intensity: 'RPE 7–8',
    warmupTitle: 'Calentamiento progresivo',
    warmupDuration: '10 min',
    warmup: [
      w('Bici, remo o cuerda', '4 min', 'Ritmo suave; deberías poder hablar.'),
      w('Movilidad 90/90', '6 por lado', 'Abre la cadera con respiración, sin forzar.'),
      w('Puente de glúteo', '2 × 10', 'Activa glúteo; costillas abajo.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Rodillas alineadas y pasos controlados.'),
      w('Band pull-apart', '2 × 12', 'Escápulas atrás, cuello largo.'),

    ],
    ramp: 'Antes de la sentadilla haz 2–3 series de aproximación (barra, 50 %, 70 %). No cuentan como series de trabajo.',
    exercises: [
      p('sentadilla', { group: 'Fuerza base', sets: 4, repMin: 5, repMax: 6, load: 'RPE 7–8 · 2–3 RIR', restSec: 180 }),
      p('rdl', { group: 'Fuerza base', sets: 3, repMin: 6, repMax: 8, load: 'RPE 7 · 3 RIR', restSec: 150 }),
      p('bench', { group: 'Fuerza base', sets: 3, repMin: 6, repMax: 8, load: 'RPE 7–8', restSec: 150 }),
      p('row', { group: 'Fuerza base', sets: 3, repMin: 8, repMax: 10, load: 'RPE 7', restSec: 120 }),
      p('bulgara', { group: 'Unilateral y prehab', sets: 2, repMin: 8, repMax: 8, load: 'RPE 7 · por lado', restSec: 90, ret: 'opt', note: 'Anota las repeticiones por lado y empieza por la pierna más débil.' }),
      p('nordic', { group: 'Unilateral y prehab', sets: 3, repMin: 5, repMax: 6, load: 'Excéntrico controlado', restSec: 120, ret: 'opt', retNote: 'Tras una pausa larga genera mucha agujeta: haz 2–3 repeticiones con ayuda de las manos o una banda.', note: 'Si no controlas la bajada, usa una banda o baja a 3–4 repeticiones.' }),
      p('gemelo', { group: 'Unilateral y prehab', sets: 3, repMin: 10, repMax: 12, load: 'RPE 8', restSec: 60, ret: 'opt' }),
      p('pallof', { group: 'Core', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 60, ret: 'opt', note: 'Anota las repeticiones de un lado y haz las mismas en el otro.' })
    ],
    finish: ['Respiración 90/90 durante 2 minutos.', 'Estiramiento suave de psoas, 30 segundos por lado.', 'Anota cómo has terminado; si las últimas series pierden técnica, la próxima vez baja la carga un 5 %.'],
    coach: ['Si el partido es en menos de 48 h, quita la última serie de sentadilla y peso muerto.', 'Deja 2–3 repeticiones en reserva: no busques el fallo.', 'En los unilaterales, empieza siempre por la pierna más débil.']
  },
  core: {
    label: 'Core y estabilidad',
    eyebrow: 'Día de core',
    intro: 'Estabilidad del tronco, aductores y control de cadera. Trabajo de calidad, sin convertir el core en un circuito de fatiga.',
    duration: '30–40 min',
    intensity: 'RPE 6–7',
    warmupTitle: 'Preparación de tronco y cadera',
    warmupDuration: '6 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Baja el tono y siente las costillas.'),
      w('Gato-camello', '8 repeticiones', 'Movilidad suave de columna.'),
      w('Puente de glúteo', '2 × 10', 'Activa glúteo sin arquear la lumbar.'),
      w('Dead bug lento', '2 × 6 por lado', 'Aprende la posición antes de cargar.'),
      w('Movilidad de tobillo en pared', '10 por lado', 'Rodilla hacia la pared sin levantar el talón.')
    ],
    exercises: [
      p('pallof', { group: 'Estabilidad y control', sets: 3, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 60, note: '10 repeticiones por lado; cambia de lado entre series si lo necesitas.' }),
      p('dead-bug', { group: 'Estabilidad y control', sets: 3, repMin: 8, repMax: 10, load: 'Control · sin fallo', restSec: 60 }),
      p('copenhagen', { group: 'Estabilidad y control', sets: 3, repMin: 6, repMax: 8, load: 'Palanca corta si eres nuevo', restSec: 90, ret: 'opt', retNote: 'Tras una pausa larga, empieza con la rodilla apoyada y palanca corta.', note: 'Anota las repeticiones por lado; empieza con la rodilla apoyada.' }),
      p('side-plank', { group: 'Estabilidad y control', sets: 3, repMin: 25, repMax: 35, load: 'Por lado · sin dolor', restSec: 45 }),
      p('bird-dog', { group: 'Estabilidad y control', sets: 2, repMin: 8, repMax: 8, load: 'Pausa de 2 s', restSec: 45 }),
      p('farmer', { group: 'Carga y cierre', sets: 3, repMin: 20, repMax: 30, load: 'Carga moderada · por mano', restSec: 90, ret: 'opt', note: 'Distancia por mano; si el agarre falla, baja el peso.' }),
      p('hollow', { group: 'Carga y cierre', sets: 3, repMin: 25, repMax: 35, load: 'Control lumbar', restSec: 60, ret: 'opt' })
    ],
    finish: ['Respiración 90/90 durante 2 minutos.', 'Estiramiento suave de aductores, sin rebotes.', 'Si mañana hay partido, termina sin fatiga y prioriza calidad.'],
    coach: ['Calidad antes que cantidad: si pierdes la posición, termina la serie.', 'El Copenhagen se progresa desde palanca corta; no empieces por la versión completa.', 'No conviertas el core en un circuito de fatiga antes del partido.']
  },
  football: {
    label: 'Día de fútbol',
    eyebrow: 'Complemento de campo',
    intro: 'Complemento corto para un día de campo: cadera, isquios y aductores sin añadir fatiga innecesaria. Hazlo después del entrenamiento o separado de él al menos 4 horas.',
    duration: '35–45 min',
    intensity: 'RPE 6–7',
    warmupTitle: 'Calentamiento corto',
    warmupDuration: '8 min',
    warmup: [
      w('Bici suave', '4 min', 'Sube pulsaciones sin fatigar.'),
      w('Movilidad 90/90', '6 por lado', 'Cadera disponible para el campo.'),
      w('Puente de glúteo', '2 × 10', 'Activa glúteo antes de cargar.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Glúteo medio y control de rodilla.'),
      w('Balanceo de pierna', '2 × 10 por lado', 'Rango de sprint sin dolor.'),

    ],
    ramp: 'En el empuje de cadera, haz 2 series de aproximación al 50 % y 70 %. En el peso muerto a una pierna, empieza con poco peso.',
    exercises: [
      p('hip-thrust', { group: 'Bloque complementario', sets: 3, repMin: 8, repMax: 10, load: 'RPE 7', restSec: 120 }),
      p('sl-rdl', { group: 'Bloque complementario', sets: 2, repMin: 8, repMax: 8, load: 'RPE 6–7 · por lado', restSec: 90, note: 'Empieza por la pierna más débil.' }),
      p('copenhagen', { group: 'Bloque complementario', sets: 2, repMin: 8, repMax: 8, load: 'Por lado · palanca corta', restSec: 75, ret: 'opt' }),
      p('nordic', { group: 'Bloque complementario', sets: 2, repMin: 5, repMax: 6, load: 'Excéntrico controlado', restSec: 120, ret: 'opt', retNote: 'Tras una pausa larga genera mucha agujeta: haz 2–3 repeticiones con ayuda de las manos o una banda.', note: 'Si compites en menos de 48 h y notas los isquios cargados, omite este ejercicio.' }),
      p('gemelo', { group: 'Bloque complementario', sets: 2, repMin: 12, repMax: 15, load: 'RPE 8', restSec: 60 }),
      p('pallof', { group: 'Bloque complementario', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 45, ret: 'opt' })
    ],
    finish: ['Movilidad suave de cadera y tobillo, 2 minutos.', 'Respiración 90/90 durante 2 minutos.', 'Hidrátate y prioriza la cena; no añadas trabajo extra.'],
    coach: ['Si el gimnasio va antes del campo, cambia a la sesión de activación.', 'Evita nórdicos y Copenhagen si compites en menos de 48 h y notas dolor.', 'Anota las cargas para mantener la fuerza durante la temporada.']
  },
  match: {
    label: 'Día de partido',
    eyebrow: 'Activación pre-partido',
    intro: 'Activación específica para competir. Nada nuevo, nada fatigante: termina preparado, no cansado.',
    duration: '20–25 min',
    intensity: 'RPE 3–5',
    warmupTitle: 'Calentamiento general',
    warmupDuration: '10 min',
    warmup: [
      w('Trote suave o bici', '5 min', 'Sube temperatura sin buscar fatiga.'),
      w('Balanceo de pierna', '2 × 10 por lado', 'Rango de cadera controlado.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Activa glúteo medio.'),
      w('Movilidad de tobillo', '10 por lado', 'Prepara el tobillo para el impacto.'),
      w('Skipping suave', '2 × 15 m', 'Coordinación sin intensidad máxima.')
    ],
    exercises: [
      p('glute-bridge', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Peso corporal', restSec: 30 }),
      p('band-walk', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Banda · por lado', restSec: 30 }),
      p('leg-swing', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 30 }),
      p('a-skip', { group: 'Activación', sets: 2, repMin: 20, repMax: 20, load: 'Ritmo cómodo', restSec: 30 }),
      p('pogo', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Contactos rápidos', restSec: 30 }),
      p('calf-iso', { group: 'Prehab', sets: 2, repMin: 30, repMax: 30, load: 'Isométrico suave', restSec: 30 }),
      p('nordic-iso', { group: 'Prehab', sets: 2, repMin: 20, repMax: 20, load: 'Isométrico suave', restSec: 30 })
    ],
    finish: ['Respiración nasal durante 2 minutos.', 'Hidrátate y ve al campo sin añadir más trabajo.', 'Si algo duele, descártalo: hoy no se prueba nada nuevo.'],
    coach: ['Nada nuevo: solo movimientos que ya dominas.', 'Termina activado, no cansado.', 'Si aparece un dolor agudo, para y consulta.']
  },
  activation: {
    label: 'Activación',
    eyebrow: 'Antes de entrenar',
    intro: 'Rutina breve para antes de entrenar o competir. Activa tobillo, glúteo, aductores e isquios sin restar energía.',
    duration: '10–12 min',
    intensity: 'RPE 4–5',
    warmupTitle: 'Calentamiento general',
    warmupDuration: '6 min',
    warmup: [
      w('Bici o cuerda', '4 min', 'Ritmo suave; termina con algo de calor.'),
      w('Movilidad 90/90', '6 por lado', 'Cadera lista para el campo.'),
      w('Movilidad de tobillo', '10 por lado', 'Talón abajo y rodilla hacia la pared.'),
      w('Puente de glúteo', '2 × 10', 'Activa extensión de cadera.'),
      w('Band pull-apart', '2 × 12', 'Prepara hombros y escápulas.')
    ],
    exercises: [
      p('band-walk', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Banda · por lado', restSec: 25 }),
      p('leg-swing', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 25 }),
      p('a-skip', { group: 'Activación neuromuscular', sets: 2, repMin: 20, repMax: 20, load: 'Ritmo cómodo', restSec: 30 }),
      p('pogo', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Contactos rápidos', restSec: 25 }),
      p('glute-bridge', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Peso corporal', restSec: 25 }),
      p('copenhagen', { group: 'Prehab', sets: 2, repMin: 5, repMax: 5, load: 'Palanca corta · por lado', restSec: 45 }),
      p('nordic-iso', { group: 'Prehab', sets: 2, repMin: 20, repMax: 20, load: 'Isométrico suave', restSec: 30 })
    ],
    finish: ['No te alargues: un minuto de respiración y al campo.', 'Hidrátate y no añadas series extra.', 'Si notas dolor, quita el ejercicio.'],
    coach: ['10–12 minutos; no busques fatiga.', 'Prioriza tobillo, glúteo y aductores.', 'Hazlo después del calentamiento general del equipo.']
  },
  recovery: {
    label: 'Recuperación',
    eyebrow: 'Día de recuperación',
    intro: 'Movimiento suave, movilidad y respiración para bajar el tono. El objetivo es sentirte mejor, no sumar carga.',
    duration: '25–35 min',
    intensity: 'RPE 2–3',
    warmupTitle: 'Entrada suave',
    warmupDuration: '5 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Empieza tumbado y baja el ritmo.'),
      w('Caminata o bici muy suave', '5 min', 'Ritmo de conversación.'),
      w('Movilidad 90/90', '5 por lado', 'Sin forzar el rango.'),
      w('Gato-camello', '6 repeticiones', 'Despierta la columna.')
    ],
    exercises: [
      p('bike', { group: 'Aeróbico suave', sets: 1, repMin: 12, repMax: 15, load: 'RPE 2–3', restSec: 0 }),
      p('breathing', { group: 'Movilidad y respiración', sets: 1, repMin: 5, repMax: 5, load: 'Respiración nasal', restSec: 0 }),
      p('cat-cow', { group: 'Movilidad y respiración', sets: 2, repMin: 8, repMax: 8, load: 'Suave', restSec: 30 }),
      p('hip-flexor', { group: 'Movilidad y respiración', sets: 2, repMin: 30, repMax: 30, load: 'Tensión suave · por lado', restSec: 30 }),
      p('adductor-rockback', { group: 'Movilidad y respiración', sets: 2, repMin: 10, repMax: 10, load: 'Sin dolor · por lado', restSec: 30 }),
      p('calf-stretch', { group: 'Movilidad y respiración', sets: 2, repMin: 30, repMax: 30, load: 'Tensión suave · por lado', restSec: 30 }),
      p('thoracic', { group: 'Movilidad y respiración', sets: 2, repMin: 8, repMax: 8, load: 'Control · por lado', restSec: 30 }),
      p('hamstring-iso', { group: 'Isométrico suave', sets: 2, repMin: 20, repMax: 20, load: 'Tensión moderada', restSec: 30 })
    ],
    finish: ['Termina con 2 minutos de respiración lenta.', 'No estires al límite ni busques dolor.', 'La recuperación real es sueño, comida e hidratación.'],
    coach: ['Mantén un RPE de 2–3; si no puedes conversar, baja el ritmo.', 'Movilidad suave, sin dolor.', 'La recuperación real es sueño, comida e hidratación.']
  },
  rest: {
    label: 'Descanso',
    eyebrow: 'Día de descanso',
    intro: 'Descanso real: sueño, comida e hidratación. Si te apetece moverte, tienes un bloque opcional muy suave.',
    duration: '0–20 min opcional',
    intensity: 'Sin carga',
    optional: true,
    warmupTitle: 'Solo si haces el bloque opcional',
    warmupDuration: '2 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Empieza tumbado y baja el ritmo.')
    ],
    exercises: [
      p('breathing', { group: 'Opcional', sets: 1, repMin: 5, repMax: 5, load: 'Respiración nasal', restSec: 0, optional: true }),
      p('walk', { group: 'Opcional', sets: 1, repMin: 15, repMax: 20, load: 'Ritmo cómodo', restSec: 0, optional: true }),
      p('cat-cow', { group: 'Opcional', sets: 1, repMin: 8, repMax: 8, load: 'Suave', restSec: 30, optional: true }),
      p('hip-flexor', { group: 'Opcional', sets: 1, repMin: 30, repMax: 30, load: 'Tensión suave · por lado', restSec: 30, optional: true })
    ],
    finish: ['Prioriza sueño, comida e hidratación.', 'No hace falta compensar con una sesión extra.', 'Si eliges moverte, que sea muy suave.'],
    coach: ['Descansar también entrena; no compensas con una sesión extra.', 'Si haces movilidad, que sea suave y opcional.', 'Duerme 7–9 h si puedes.']
  }
};

var EVIDENCE = [
  { text: 'Sadigursky D, et al. The FIFA 11+ injury prevention program for soccer players: a systematic review. BMC Sports Sci Med Rehabil. 2017;9:18.', url: 'https://doi.org/10.1186/s13102-017-0083-z' },
  { text: 'Harøy J, et al. The Adductor Strengthening Programme prevents groin problems among male football players: a cluster-randomised controlled trial. Br J Sports Med. 2019;53(3):150–157.', url: 'https://doi.org/10.1136/bjsports-2017-098937' },
  { text: 'van Dyk N, et al. Including the Nordic hamstring exercise in injury prevention programmes halves the rate of hamstring injuries: a systematic review and meta-analysis of 8459 athletes. Br J Sports Med. 2019;53(21):1362–1370.', url: 'https://doi.org/10.1136/bjsports-2018-100045' },
  { text: 'Soligard T, et al. How much is too much? Part 1: International Olympic Committee consensus statement on load in sport and risk of injury. Br J Sports Med. 2016;50(17):1030–1041.', url: 'https://doi.org/10.1136/bjsports-2016-096581' },
  { text: 'Zourdos MC, et al. Novel resistance training-specific rating of perceived exertion scale measuring repetitions in reserve. J Strength Cond Res. 2016;30(1):267–275.', url: 'https://doi.org/10.1519/JSC.0000000000001049' },
  { text: 'American College of Sports Medicine. Progression models in resistance training for healthy adults. Med Sci Sports Exerc. 2009;41(3):687–708.', url: 'https://doi.org/10.1249/MSS.0b013e3181915670' },
  { text: 'Ardern CL, et al. 2016 Consensus statement on return to sport from the First World Congress in Sports Physical Therapy, Bern. Br J Sports Med. 2016;50(14):853–864.', url: 'https://doi.org/10.1136/bjsports-2016-096278' },
  { text: 'Silbernagel KG, et al. Continued sports activity, using a pain-monitoring model, during rehabilitation in patients with Achilles tendinopathy: a randomized controlled study. Am J Sports Med. 2007;35(6):897–906.', url: 'https://doi.org/10.1177/0363546506298279' }
];

var mountedRoots = new WeakMap();

function ensureTrainingCss(doc) {
  if (!doc || !doc.head) return;
  var href;
  try {
    href = new URL('./training.css', import.meta.url).href;
  } catch (error) {
    href = './training.css';
  }
  var links = doc.querySelectorAll('link[rel="stylesheet"]');
  for (var i = 0; i < links.length; i += 1) {
    var current = links[i];
    var attribute = current.getAttribute('href') || '';
    var clean = attribute.split('?')[0].split('#')[0];
    if (clean.slice(-12) === 'training.css' || current.hasAttribute('data-training-css')) return;
  }
  var link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-training-css', '');
  doc.head.appendChild(link);
}

function inputNumber(value) {
  var number = numberOrNull(value);
  return number === null ? '' : String(number);
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function buildEvidenceHtml(h) {
  var references = '';
  for (var i = 0; i < EVIDENCE.length; i += 1) {
    references += '<li><a href="' + h(EVIDENCE[i].url) + '" target="_blank" rel="noopener noreferrer">' + h(EVIDENCE[i].text) + '</a></li>';
  }
  return '<details class="card tr-evidence" id="tr-evidence">' +
    '<summary><span>Evidencia y criterios</span><span class="tr-chip">' + EVIDENCE.length + ' fuentes</span></summary>' +
    '<div class="tr-evidence-body">' +
      '<p>El plan combina fuerza general, prehab de isquios y aductores, y activación neuromuscular. No es una pauta médica ni un programa de rehabilitación.</p>' +
      '<ul class="tr-evidence-map">' +
        '<li><strong>Isquios:</strong> el curl nórdico reduce aproximadamente a la mitad las lesiones de isquios en el metaanálisis de van Dyk.</li>' +
        '<li><strong>Aductores:</strong> el Copenhagen se asoció a menos problemas de ingle en fútbol masculino (Harøy).</li>' +
        '<li><strong>Calentamiento:</strong> los programas neuromusculares tipo FIFA 11+ reducen lesiones en fútbol (Sadigursky).</li>' +
        '<li><strong>Carga:</strong> evitar picos bruscos y respetar la recuperación importa (Soligard).</li>' +
        '<li><strong>Autorregulación:</strong> RPE y RIR ayudan a ajustar el esfuerzo del día (Zourdos; ACSM).</li>' +
        '<li><strong>Vuelta:</strong> la vuelta al deporte debe ser gradual y con criterios, no solo por tiempo (Ardern).</li>' +
        '<li><strong>Dolor:</strong> en tendinopatías se monitoriza durante y 24 h después para ajustar carga, con supervisión (Silbernagel).</li>' +
      '</ul>' +
      '<ol class="tr-refs">' + references + '</ol>' +
      '<p class="tr-disclaimer">Material educativo. No sustituye una valoración médica o de fisioterapia. Ante dolor agudo, hinchazón, inestabilidad o dolor que empeora 24 h después, para y consulta.</p>' +
    '</div>' +
  '</details>';
}

export function mount(root, ctx) {
  if (!root || !root.nodeType) throw new TypeError('mount necesita un elemento raíz válido.');
  if (!ctx || typeof ctx !== 'object') throw new TypeError('mount necesita un ctx válido.');

  var doc = root.ownerDocument || document;
  ensureTrainingCss(doc);
  var previousMount = mountedRoots.get(root);
  if (previousMount) previousMount.destroy();

  var h = makeEsc(ctx);
  var date = resolveDate(ctx.date);
  var dayKey = DAY_KEYS.indexOf(ctx.day) !== -1 ? ctx.day : null;
  var day = dayKey ? DAYS[dayKey] : null;
  var training = day ? ensureState(ctx) : null;
  var phase = day ? resolvePhase(training, date) : null;
  var plan = null;
  var previousByExercise = {};
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var listenerOptions = controller ? { signal: controller.signal } : undefined;
  var saveTimer = null;
  var saveVersion = 0;
  var dirty = false;
  var disposed = false;
  var api;

  function setStatus(text, isError) {
    var status = root.querySelector('#tr-save');
    if (!status) return;
    status.textContent = text;
    status.classList.toggle('is-error', Boolean(isError));
  }

  function announce(text) {
    var region = root.querySelector('#tr-announce');
    if (region) region.textContent = text;
  }

  function notify() {
    if (disposed) return;
    try {
      var summary = trainingSummary(ctx);
      var event;
      if (typeof CustomEvent === 'function') {
        event = new CustomEvent('training:update', {
          bubbles: true,
          detail: { date: date, day: dayKey, summary: summary }
        });
      } else {
        event = doc.createEvent('CustomEvent');
        event.initCustomEvent('training:update', true, false, { date: date, day: dayKey, summary: summary });
      }
      root.dispatchEvent(event);
    } catch (error) {
      // El evento es una ayuda de integración; no debe romper el registro.
    }
  }

  function persist() {
    if (disposed) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (typeof ctx.save !== 'function') {
      setStatus('No hay save() disponible: los cambios solo están en esta vista.', true);
      return;
    }
    var version = ++saveVersion;
    setStatus('Guardando…');
    var result;
    try {
      result = ctx.save();
    } catch (error) {
      setStatus('No se pudo guardar. Revisa el almacenamiento del navegador.', true);
      return;
    }
    Promise.resolve(result).then(function () {
      if (disposed || version !== saveVersion) return;
      dirty = false;
      setStatus('Guardado · ' + formatTime());
      notify();
    }, function () {
      if (disposed || version !== saveVersion) return;
      setStatus('No se pudo guardar. Revisa el almacenamiento del navegador.', true);
    });
  }

  function queueSave() {
    if (disposed) return;
    dirty = true;
    if (saveTimer) clearTimeout(saveTimer);
    setStatus('Guardando…');
    saveTimer = setTimeout(function () {
      saveTimer = null;
      persist();
    }, 400);
  }

  function flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (dirty) persist();
  }

  function saveImmediately() {
    if (!dirty || typeof ctx.save !== 'function') return;
    try {
      ctx.save();
      dirty = false;
    } catch (error) {
      // Al cerrar no hay una forma fiable de avisar; el siguiente montaje conserva lo que ya se guardó.
    }
  }

  /** Estado del ejercicio en la fecha: variante elegida, ejercicio efectivo y series de esa variante. */
  function exerciseState(item) {
    var log = getExerciseLog(training, date, item.exercise.id);
    var key = selectedKey(item.exercise, log);
    var exercise = asVariant(item.exercise, key);
    var sets = getVariantSets(log, key);
    return {
      log: log,
      key: key,
      exercise: exercise,
      sets: sets,
      stats: exerciseStats(exercise, item.target, sets, phase.key)
    };
  }

  function previousFor(item, key) {
    return findPreviousExercise(training, item.exercise.id, key, date);
  }

  function computePrevious() {
    var map = {};
    for (var i = 0; i < plan.items.length; i += 1) {
      var item = plan.items[i];
      var log = getExerciseLog(training, date, item.exercise.id);
      map[item.exercise.id] = previousFor(item, selectedKey(item.exercise, log));
    }
    return map;
  }

  function feedbackFor(item, state) {
    return exerciseFeedbackHtml(state.exercise, state.stats, previousByExercise[item.exercise.id] || null, phase.key, {
      date: date,
      isVariant: state.key !== BASE_VARIANT,
      otherHistory: hasOtherVariantHistory(training, item.exercise, state.key, date)
    });
  }

  function summarize() {
    var plannedExercises = 0;
    var doneExercises = 0;
    var doneSets = 0;
    var accessorySets = 0;
    var ready = [];
    for (var i = 0; i < plan.items.length; i += 1) {
      var item = plan.items[i];
      var state = exerciseState(item);
      var worked = logDoneCount(state.log);
      if (item.accessory) {
        accessorySets += worked;
        continue;
      }
      plannedExercises += 1;
      doneSets += Math.min(worked, item.target);
      if (worked > 0) doneExercises += 1;
      if (state.stats.completeTarget && state.stats.allWithin && state.stats.allAtTop) ready.push(state.exercise.name);
    }
    var currentVolumes = variantVolumes(day, getDayLog(training, date));
    var plannedSets = plan.requiredSets;
    var pct = plannedSets > 0 ? Math.min(100, Math.round((doneSets / plannedSets) * 100)) : 0;
    return {
      plannedSets: plannedSets,
      doneSets: doneSets,
      accessorySets: accessorySets,
      plannedExercises: plannedExercises,
      doneExercises: doneExercises,
      volume: sumVolumes(currentVolumes),
      volumes: currentVolumes,
      pct: pct,
      ready: ready,
      previous: findPreviousDaySession(training, dayKey, date)
    };
  }

  function comparisonText(snapshot) {
    if (day.optional) return 'El bloque de este día es opcional: no hay una exigencia de registro.';
    var previous = snapshot.previous;
    if (!previous) return 'Primera sesión de ' + day.label.toLowerCase() + ' registrada.';
    var previousSets = 0;
    for (var i = 0; i < day.exercises.length; i += 1) {
      previousSets += logDoneCount(previous.entry.exercises[day.exercises[i].id]);
    }
    var currentSets = snapshot.doneSets + snapshot.accessorySets;
    var text = 'Frente a tu última sesión de ' + day.label.toLowerCase() + ' (' + formatShortDate(previous.date) + '): ' + previousSets + ' series';
    var shared = comparableVolumes(snapshot.volumes, variantVolumes(day, previous.entry));
    if (shared.current > 0 && shared.previous > 0) {
      var delta = Math.round(((shared.current - shared.previous) / shared.previous) * 100);
      text += ' · ' + (delta >= 0 ? '+' : '') + delta + ' % de volumen en los ejercicios comparables';
    } else if (currentSets !== previousSets) {
      var difference = currentSets - previousSets;
      text += ' · ' + (difference > 0 ? '+' : '') + difference + ' series';
    } else if (currentSets > 0) {
      text += ' · mismo número de series';
    }
    return text;
  }

  function summaryContent(snapshot) {
    var current = snapshot || summarize();
    var volumeText = current.volume > 0 ? formatVolume(current.volume) : '—';
    var tips = [];
    if (day.optional && current.doneSets === 0) {
      tips.push('Día de descanso: no hay nada obligatorio que registrar.');
    } else if (current.doneSets === 0 && current.accessorySets === 0) {
      tips.push('Registra peso y repeticiones para ver la carga total y una recomendación de progresión.');
    } else {
      if (current.ready.length > 0 && phase.key === 'return') {
        tips.push('Vuelta progresiva: mantén la carga de ' + current.ready.slice(0, 2).join(' y ') + ' una sesión más antes de subir.');
      } else if (current.ready.length > 0) {
        tips.push('Listo para subir: ' + current.ready.slice(0, 2).join(' y ') + '. Añade 2,5 kg o una repetición con 2–3 RIR.');
      }
      if (current.doneSets < current.plannedSets) {
        var remaining = current.plannedSets - current.doneSets;
        tips.push(remaining === 1 ? 'Queda 1 serie prevista.' : 'Quedan ' + remaining + ' series previstas.');
      } else if (plan.returning) {
        tips.push('Sesión de vuelta completada: puedes terminar aquí. Los accesorios solo suman si te encuentras bien.');
      }
      if (!current.ready.length && current.doneSets >= current.plannedSets && !plan.returning) {
        tips.push('Consolida el rango de repeticiones antes de añadir carga.');
      }
    }
    if (current.accessorySets > 0) {
      tips.push(current.accessorySets === 1 ? 'Accesorios opcionales: 1 serie registrada.' : 'Accesorios opcionales: ' + current.accessorySets + ' series registradas.');
    }
    if (current.volume > 0) {
      tips.push('La carga total suma solo peso × repeticiones de los ejercicios con carga.');
    }
    var list = '';
    for (var i = 0; i < tips.length; i += 1) list += '<li>' + h(tips[i]) + '</li>';
    return '<div class="tr-stats">' +
        '<div class="tr-stat"><strong>' + current.doneSets + ' / ' + current.plannedSets + '</strong><span>series previstas</span></div>' +
        '<div class="tr-stat"><strong>' + current.doneExercises + ' / ' + current.plannedExercises + '</strong><span>ejercicios</span></div>' +
        '<div class="tr-stat"><strong>' + volumeText + '</strong><span>carga total</span></div>' +
      '</div>' +
      '<p class="tr-compare">' + h(comparisonText(current)) + '</p>' +
      (list ? '<ul class="tr-tips">' + list + '</ul>' : '');
  }

  function phaseBannerHtml() {
    var title = phase.label;
    var body;
    var extra;
    var firstStart = phase.key === 'return' && phase.breakDays === null && !phase.manual;
    if (phase.key === 'return') {
      body = firstStart
        ? 'Primeras sesiones: la vuelta sirve para calibrar, no para medirte. Usa una carga que te deje 3–4 repeticiones en reserva y no busques el fallo.'
        : phase.breakDays !== null
          ? 'Tras una pausa, la tolerancia al esfuerzo tarda semanas en volver. Empieza con cargas que te dejen 3–4 repeticiones en reserva, normalmente entre el 50 y el 60 % de lo que movías, y no busques el fallo.'
          : 'Has elegido la vuelta progresiva: sirve para calibrar, no para medirte. Usa una carga que te deje 3–4 repeticiones en reserva y no busques el fallo.';
      if (plan.returning) {
        extra = 'Sesión corta: ' + plan.requiredSets + ' series en ' + plan.requiredCount + ' ejercicios, unos ' + plan.minutes + ' min.';
        if (plan.accessoryCount) {
          extra += ' Los ' + plan.accessoryCount + ' accesorios son opcionales (+' + (plan.minutesWithAccessories - plan.minutes) + ' min si los haces): omítelos sin problema.';
        }
        extra += ' Cada semana, añade como máximo una serie por ejercicio.';
        if (phase.stages > 1) extra += ' Etapa ' + phase.stage + ' de ' + phase.stages + '.';
      } else {
        extra = 'Hoy no se reducen series: este día no busca fatiga.';
      }
      extra += ' Si vuelves de una lesión, valida la progresión con tu fisioterapeuta.';
    } else if (phase.key === 'maintain') {
      body = 'Conserva las cargas y prioriza recuperar. Si la semana está cargada, quita la última serie de los básicos.';
      extra = 'No fuerces progresiones esta semana.';
    } else {
      body = 'Busca 2–3 repeticiones en reserva en las series principales. Sube la carga cuando completes el máximo del rango con una técnica estable.';
      extra = phaseAdjustsDay(dayKey) ? 'Series completas del plan.' : 'Mantén el foco en la calidad, no en acumular fatiga.';
    }
    return '<div class="tr-banner" role="note">' +
      '<span class="tr-banner-mark" aria-hidden="true">' + (phase.key === 'return' ? '↗' : phase.key === 'maintain' ? '=' : '↑') + '</span>' +
      '<div><p class="tr-banner-title">' + h(title) + '</p>' +
      '<p>' + h(body) + '</p>' +
      '<p class="tr-banner-note">' + h(extra) + ' ' + h(phase.manual ? 'Fase elegida manualmente.' : 'Ajuste automático: ' + phase.reason) + '</p></div>' +
    '</div>';
  }

  function warmupHtml() {
    var items = '';
    for (var i = 0; i < day.warmup.length; i += 1) {
      var item = day.warmup[i];
      items += '<li><span class="tr-step" aria-hidden="true">' + (i + 1) + '</span>' +
        '<div class="tr-warmup-copy"><strong>' + h(item.n) + '</strong> <span class="tr-dose">' + h(item.d) + '</span>' +
        '<p>' + h(item.c) + '</p></div></li>';
    }
    var ramp = day.ramp || '';
    if (ramp && plan.returning) {
      ramp = 'Vuelta progresiva: haz 3 aproximaciones (barra, 50 %, 70 %) y empieza la primera serie con una carga ligera, no con la de antes de la pausa. ' + ramp;
    }
    var rampHtml = ramp ? '<div class="tr-callout"><strong>Series de aproximación</strong><p>' + h(ramp) + '</p></div>' : '';
    return '<section class="card tr-block" aria-labelledby="tr-warmup-title">' +
      '<div class="tr-block-head"><div><p class="eyebrow">Paso 1</p><h3 id="tr-warmup-title">' + h(day.warmupTitle) + '</h3></div>' +
      (day.warmupDuration ? '<span class="tr-chip">' + h(day.warmupDuration) + '</span>' : '') + '</div>' +
      '<ol class="tr-warmup">' + items + '</ol>' + rampHtml +
    '</section>';
  }

  function setRowHtml(exercise, index, sets, previous) {
    var set = sets[index] || null;
    var previousSet = previous && previous.sets ? previous.sets[index] : null;
    var done = isSetDone(set);
    var hasPrevious = previousSet && isSetDone(previousSet);
    var age = hasPrevious ? daysBetween(previous.date, date) : 0;
    // Una referencia de hace más de un mes no se copia: tras una pausa, la carga puede no ser la actual.
    var stale = hasPrevious && age > STALE_DAYS;
    var hint = hasPrevious ? formatSetShort(exercise, previousSet) : '';
    var rowId = 'tr-' + exercise.id + '-' + index;
    var hintId = rowId + '-prev';
    var classes = 'tr-set' + (done ? ' is-done' : '') + (exercise.weighted ? '' : ' tr-set--single');
    var weightField = '';
    if (exercise.weighted) {
      weightField = '<div class="tr-field"><label class="tr-sr" for="' + rowId + '-w">Peso en kilogramos, ' + h(exercise.name) + ', serie ' + (index + 1) + '</label>' +
        '<div class="tr-input-wrap"><input class="tr-input" id="' + rowId + '-w" type="number" inputmode="decimal" min="0" max="999" step="0.25" data-field="weight" data-set="' + index + '" aria-describedby="' + hintId + '" value="' + (set && numberOrNull(set.weight) !== null ? h(inputNumber(set.weight)) : '') + '"><span class="tr-unit" aria-hidden="true">kg</span></div></div>';
    }
    var max = exercise.unit === 'min' ? 120 : exercise.unit === 'seg' ? 600 : exercise.unit === 'm' ? 500 : 999;
    var repsField = '<div class="tr-field"><label class="tr-sr" for="' + rowId + '-r">' + h(capitalize(unitLongText(exercise))) + ', ' + h(exercise.name) + ', serie ' + (index + 1) + '</label>' +
      '<div class="tr-input-wrap"><input class="tr-input" id="' + rowId + '-r" type="number" inputmode="numeric" min="0" max="' + max + '" step="1" data-field="reps" data-set="' + index + '" aria-describedby="' + hintId + '" value="' + (set && numberOrNull(set.reps) !== null ? h(inputNumber(set.reps)) : '') + '"><span class="tr-unit" aria-hidden="true">' + h(unitText(exercise)) + '</span></div></div>';
    var useButton = hasPrevious && !stale ? '<button type="button" class="btn tr-use" data-use="' + index + '" aria-label="' + h('Usar la serie ' + (index + 1) + ' anterior de ' + exercise.name) + '">Usar</button>' : '';
    var hintText = hasPrevious ? 'Antes' + (stale ? ' (hace ' + age + ' días)' : '') + ': ' + hint : 'Sin referencia previa';
    return '<div class="' + classes + '" data-set="' + index + '">' +
      '<div class="tr-set-label"><span>Serie ' + (index + 1) + '</span><span class="tr-set-check" aria-hidden="true">✓</span><span class="tr-sr" data-set-status>' + (done ? 'Completada' : 'Pendiente') + '</span></div>' +
      weightField + repsField +
      '<div class="tr-prev"><span id="' + hintId + '">' + h(hintText) + '</span>' + useButton + '</div>' +
    '</div>';
  }

  function keptNoteHtml(exercise, state) {
    var kept = keptVariantSets(exercise, state.log, state.key);
    if (!kept.length) return '';
    var parts = [];
    for (var i = 0; i < kept.length; i += 1) {
      parts.push(kept[i].name + ' (' + (kept[i].count === 1 ? '1 serie' : kept[i].count + ' series') + ')');
    }
    return '<p class="tr-small muted tr-variant-kept">Registrado también en esta fecha: ' + h(parts.join(', ')) + '. Se conserva y reaparece si vuelves a elegirlo.</p>';
  }

  function variantsHtml(exercise, state) {
    if (!exercise.variants || exercise.variants.length < 2) return '';
    var options = '';
    var groupName = 'tr-' + exercise.id + '-variant';
    for (var i = 0; i < exercise.variants.length; i += 1) {
      var spec = exercise.variants[i];
      var id = groupName + '-' + spec.key;
      var description = spec.isBase ? 'Ejercicio principal del plan.' : spec.description.charAt(0).toUpperCase() + spec.description.slice(1);
      options += '<li class="tr-variant-option">' +
        '<input type="radio" class="tr-variant-radio" id="' + h(id) + '" name="' + h(groupName) + '" value="' + h(spec.key) + '" data-variant-choice="' + h(spec.key) + '"' + (spec.key === state.key ? ' checked' : '') + ' aria-describedby="' + h(id) + '-meta">' +
        '<label for="' + h(id) + '"><strong>' + h(spec.name) + '</strong> <span class="tr-variant-desc">' + h(description) + '</span></label>' +
        '<span class="tr-small muted tr-variant-meta" id="' + h(id) + '-meta">' + h(variantMeta(spec)) + '</span>' +
      '</li>';
    }
    var helpId = groupName + '-help';
    return '<details class="tr-disclosure" data-variants><summary>Sustituir el ejercicio</summary><div class="tr-disclosure-body">' +
      '<fieldset class="tr-variants" aria-describedby="' + h(helpId) + '">' +
        '<legend class="tr-variants-legend">Ejercicio que haces en esta sesión</legend>' +
        '<ul class="tr-subs tr-variant-list">' + options + '</ul>' +
      '</fieldset>' +
      '<p class="tr-small muted" id="' + h(helpId) + '">La elección se guarda para esta fecha. Cada variante tiene su propio historial y sus propias series: las cargas no se copian de una a otra.</p>' +
    '</div></details>';
  }

  function exerciseHtml(item) {
    var base = item.exercise;
    var state = exerciseState(item);
    var exercise = state.exercise;
    var isVariant = state.key !== BASE_VARIANT;
    var rows = '';
    for (var i = 0; i < item.target; i += 1) rows += setRowHtml(exercise, i, state.sets, previousByExercise[base.id] || null);
    var notes = '';
    if (!isVariant && base.note) notes += '<p class="tr-ex-note"><strong>Ojo:</strong> ' + h(base.note) + '</p>';
    if (!isVariant && plan.returning && base.retNote) notes += '<p class="tr-ex-note"><strong>Vuelta progresiva:</strong> ' + h(base.retNote) + '</p>';
    var cues = '';
    for (var j = 0; j < base.cues.length; j += 1) cues += '<li>' + h(base.cues[j]) + '</li>';
    var variantIntro = isVariant ?
      '<p class="tr-why"><strong>' + h(exercise.name) + ':</strong> ' + h(findVariant(base, state.key).description) + '</p>' +
      '<p class="tr-small muted">Las pautas siguientes son las de «' + h(base.name) + '» y sirven como referencia general.</p>' : '';
    var optional = item.accessory || base.optional || day.optional;
    return '<article class="card tr-ex" data-ex="' + h(base.id) + '" data-variant="' + h(state.key) + '">' +
      '<div class="tr-ex-head"><div class="tr-ex-title-wrap"><h5 class="tr-ex-title">' + h(exercise.name) + '</h5>' +
        (isVariant ? '<p class="tr-ex-target tr-ex-variant">Variante de «' + h(base.name) + '»</p>' : '') +
        '<p class="tr-ex-target">' + h(base.target) + '</p></div>' +
        '<div class="tr-presbox"><strong>' + item.target + ' × ' + h(repsRange(exercise)) + '</strong><span>' + h(unitText(exercise)) + (exercise.sided ? ' · por lado' : '') + '</span></div>' +
      '</div>' +
      '<div class="tr-facts"><span class="tr-chip">' + h(base.load) + '</span><span class="tr-chip">Descanso ' + h(restText(base.restSec)) + '</span>' +
        (optional ? '<span class="tr-chip tr-chip--accent">Opcional</span>' : '') +
        (isVariant ? '<span class="tr-chip tr-chip--accent">Variante</span>' : '') + '</div>' +
      notes +
      '<div class="tr-sets">' + rows + '</div>' +
      '<div class="tr-ex-feedback" data-feedback>' + feedbackFor(item, state) + '</div>' +
      keptNoteHtml(base, state) +
      '<details class="tr-disclosure"><summary>Técnica y por qué</summary><div class="tr-disclosure-body">' +
        exercisePhotos(exercise.name) + variantIntro +
        '<p class="tr-why">' + h(base.why) + '</p>' +
        '<ul class="tr-cues">' + cues + '</ul>' +
        '<p class="tr-basis">Referencia: ' + h(base.basis) + '</p>' +
      '</div></details>' +
      variantsHtml(base, state) +
    '</article>';
  }

  function exerciseListHtml() {
    var html = '<div class="tr-ex-list">';
    var lastGroup = null;
    for (var i = 0; i < plan.items.length; i += 1) {
      var item = plan.items[i];
      var group = item.accessory ? '__accesorios' : item.exercise.group;
      if (group && group !== lastGroup) {
        if (item.accessory) {
          html += '<h4 class="tr-group-title">Accesorios opcionales</h4>' +
            '<p class="tr-hint">Solo si te encuentras bien al terminar lo principal. Puedes omitirlos: la sesión cuenta como completa sin ellos.</p>';
        } else {
          html += '<h4 class="tr-group-title">' + h(group) + '</h4>';
        }
        lastGroup = group;
      }
      html += exerciseHtml(item);
    }
    return html + '</div>';
  }

  function finishHtml() {
    var items = '';
    for (var i = 0; i < day.finish.length; i += 1) items += '<li>' + h(day.finish[i]) + '</li>';
    return '<section class="card tr-block" aria-labelledby="tr-finish-title">' +
      '<div class="tr-block-head"><div><p class="eyebrow">Cierre</p><h3 id="tr-finish-title">Para terminar</h3></div></div>' +
      '<ul class="tr-finish">' + items + '</ul>' +
    '</section>';
  }

  function sideCard(title, content, id) {
    return '<section class="card tr-side-card"' + (id ? ' id="' + id + '"' : '') + '><h3>' + h(title) + '</h3>' + content + '</section>';
  }

  function asideHtml() {
    var keys = '';
    for (var i = 0; i < day.coach.length; i += 1) keys += '<li>' + h(day.coach[i]) + '</li>';
    var keyCard = sideCard('Claves de la sesión', '<ul class="tr-side-list">' + keys + '</ul>');
    var legend = sideCard('Cómo leer la sesión',
      '<dl class="tr-legend">' +
        '<div><dt>RPE</dt><dd>Esfuerzo percibido de 1 a 10.</dd></div>' +
        '<div><dt>RIR</dt><dd>Repeticiones que dejas en reserva. 2–3 RIR significa que podrías hacer 2–3 más.</dd></div>' +
        '<div><dt>Por lado</dt><dd>Anota las mismas repeticiones en cada lado y empieza por la pierna más débil.</dd></div>' +
        '<div><dt>Antes</dt><dd>Última vez que hiciste ese mismo ejercicio. Cada variante tiene su propio historial.</dd></div>' +
      '</dl>');
    var safety = sideCard('Seguridad',
      '<p>Material educativo. No sustituye una valoración médica o de fisioterapia.</p>' +
      '<p>Ante un dolor agudo, hinchazón, inestabilidad o dolor que empeora a las 24 h, para y consulta.</p>' +
      '<p class="tr-small muted">Si vuelves de una lesión, usa la fase Vuelta progresiva y valida el plan con tu profesional de referencia.</p>', 'tr-safety');
    return '<aside class="tr-aside" aria-label="Claves de la sesión">' + keyCard + legend + safety + '</aside>';
  }

  function hasAnyLogData() {
    var entry = getDayLog(training, date);
    if (!entry || !isPlainObject(entry.exercises)) return false;
    var ids = Object.keys(entry.exercises);
    for (var i = 0; i < ids.length; i += 1) {
      var log = entry.exercises[ids[i]];
      if (!isPlainObject(log)) continue;
      if (typeof log.variant === 'string' || (Array.isArray(log.sets) && log.sets.length > 0) || isPlainObject(log.variants)) return true;
    }
    return false;
  }

  function toolsHtml() {
    if (!hasAnyLogData()) return '';
    return '<details class="tr-data-tools"><summary>Datos de este día</summary>' +
      '<p>Puedes borrar los registros de esta fecha, incluidas las variantes elegidas. El resto del historial se mantiene.</p>' +
      '<button type="button" class="btn tr-btn-danger" data-reset>Borrar el registro de este día</button>' +
    '</details>';
  }

  function headerChips() {
    var duration = plan.returning ? '≈ ' + plan.minutes + ' min' : day.duration;
    var intensity = plan.returning ? 'RPE 5–6' : day.intensity;
    var count = plan.returning && plan.accessoryCount ?
      plan.requiredCount + ' ejercicios + ' + plan.accessoryCount + ' opcionales' :
      plan.items.length + ' ejercicios';
    return '<span class="tr-chip">' + h(duration) + '</span><span class="tr-chip">' + h(intensity) + '</span><span class="tr-chip">' + h(count) + '</span><span class="tr-chip tr-chip--accent">' + h(phase.label) + '</span>';
  }

  function viewHtml() {
    var snapshot = summarize();
    var options = '';
    for (var i = 0; i < PHASE_KEYS.length; i += 1) {
      var key = PHASE_KEYS[i];
      options += '<option value="' + key + '"' + (training.settings.phase === key ? ' selected' : '') + '>' + PHASE_LABELS[key] + '</option>';
    }
    var optionalNote = day.optional ? '<p class="tr-optional-note"><strong>Bloque opcional.</strong> Si hoy no te mueves, también está bien: el descanso forma parte del plan.</p>' : '';
    return '<section class="training" data-training-day="' + h(dayKey) + '" aria-labelledby="tr-title">' +
      '<header class="tr-header">' +
        '<div class="tr-heading">' +
          '<p class="eyebrow">Entrenamiento · ' + h(formatLongDate(date)) + '</p>' +
          '<h2 class="tr-title" id="tr-title" tabindex="-1">' + h(day.label) + '</h2>' +
          '<p class="tr-lede">' + h(day.intro) + '</p>' +
          '<div class="tr-chips">' + headerChips() + '</div>' +
        '</div>' +
        '<div class="tr-phase-panel">' +
          '<label class="tr-field-label" for="tr-phase">Fase de entrenamiento</label>' +
          '<select class="tr-select" id="tr-phase" aria-describedby="tr-phase-help">' + options + '</select>' +
          '<p class="tr-small muted" id="tr-phase-help">' + h(phase.manual ? 'Elegida manualmente.' : 'Automática: ' + phase.reason) + ' <a href="#tr-evidence">Criterios</a></p>' +
        '</div>' +
      '</header>' +
      phaseBannerHtml() +
      '<div class="tr-layout"><div class="tr-main">' +
        warmupHtml() +
        '<section class="card tr-block" id="tr-work" aria-labelledby="tr-work-title">' +
          '<div class="tr-block-head"><div><p class="eyebrow">Paso 2</p><h3 id="tr-work-title">Trabajo principal</h3></div><span class="tr-chip" id="tr-work-chip">' + snapshot.doneExercises + ' de ' + snapshot.plannedExercises + ' ejercicios</span></div>' +
          '<div class="tr-progress-row"><div class="tr-progress" id="tr-progressbar" role="progressbar" aria-label="Series registradas" aria-describedby="tr-progress-text" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + snapshot.pct + '"><span id="tr-progress-fill" style="width:' + snapshot.pct + '%"></span></div>' +
            '<p class="tr-small" id="tr-progress-text">' + snapshot.doneSets + ' de ' + snapshot.plannedSets + ' series registradas</p></div>' +
          '<p class="tr-hint">Anota el peso y las repeticiones de cada serie. Se guarda automáticamente en este dispositivo; puedes editar o borrar un valor en cualquier momento.</p>' +
          optionalNote + exerciseListHtml() +
        '</section>' +
        '<section class="card tr-block" aria-labelledby="tr-summary-title">' +
          '<div class="tr-block-head"><div><p class="eyebrow">Análisis</p><h3 id="tr-summary-title">Tu sesión, con datos</h3></div><span class="tr-chip">Se actualiza al registrar</span></div>' +
          '<div id="tr-summary-content">' + summaryContent(snapshot) + '</div><div id="tr-tools">' + toolsHtml() + '</div>' +
        '</section>' +
        finishHtml() +
        buildEvidenceHtml(h) +
      '</div>' + asideHtml() + '</div>' +
      '<p class="tr-save" id="tr-save" role="status" aria-live="polite">Los cambios se guardan automáticamente.</p>' +
      '<p class="tr-sr" id="tr-announce" role="status" aria-live="polite"></p>' +
    '</section>';
  }

  function updateSummaryParts(snapshot) {
    var fill = root.querySelector('#tr-progress-fill');
    if (fill) fill.style.width = snapshot.pct + '%';
    var bar = root.querySelector('#tr-progressbar');
    if (bar) bar.setAttribute('aria-valuenow', String(snapshot.pct));
    var progressText = root.querySelector('#tr-progress-text');
    if (progressText) progressText.textContent = snapshot.doneSets + ' de ' + snapshot.plannedSets + ' series registradas';
    var chip = root.querySelector('#tr-work-chip');
    if (chip) chip.textContent = snapshot.doneExercises + ' de ' + snapshot.plannedExercises + ' ejercicios';
    var summary = root.querySelector('#tr-summary-content');
    if (summary) summary.innerHTML = summaryContent(snapshot);
    // El bloque de borrado aparece en cuanto hay algo que borrar, sin cerrar el desplegable si ya estaba.
    var tools = root.querySelector('#tr-tools');
    if (tools && Boolean(tools.firstElementChild) !== hasAnyLogData()) tools.innerHTML = toolsHtml();
  }

  function updateLive() {
    updateSummaryParts(summarize());
    var cards = root.querySelectorAll('.tr-ex');
    for (var i = 0; i < cards.length; i += 1) {
      var card = cards[i];
      var item = plan.byId[card.getAttribute('data-ex')];
      if (!item) continue;
      var state = exerciseState(item);
      var feedback = card.querySelector('[data-feedback]');
      if (feedback) feedback.innerHTML = feedbackFor(item, state);
      var rows = card.querySelectorAll('.tr-set');
      for (var j = 0; j < rows.length; j += 1) {
        var row = rows[j];
        var index = Number(row.getAttribute('data-set'));
        var done = isSetDone(state.sets[index] || null);
        row.classList.toggle('is-done', done);
        var status = row.querySelector('[data-set-status]');
        if (status) status.textContent = done ? 'Completada' : 'Pendiente';
      }
    }
  }

  function render(options) {
    if (disposed) return;
    phase = resolvePhase(training, date);
    plan = buildPlan(day, dayKey, phase);
    previousByExercise = computePrevious();
    root.innerHTML = viewHtml();
    updateLive();
    if (options && options.focusPhase) {
      var select = root.querySelector('#tr-phase');
      if (select) select.focus();
    }
  }

  /** Vuelve a pintar solo una tarjeta, conservando los desplegables abiertos y el foco. */
  function renderCard(exerciseId, focusKey) {
    var item = plan.byId[exerciseId];
    var card = root.querySelector('.tr-ex[data-ex="' + exerciseId + '"]');
    if (!item || !card || !card.parentNode) return;
    var openFlags = [];
    var details = card.querySelectorAll('details');
    for (var i = 0; i < details.length; i += 1) openFlags.push(details[i].open);
    var holder = doc.createElement('div');
    holder.innerHTML = exerciseHtml(item);
    var next = holder.firstElementChild;
    if (!next) return;
    var nextDetails = next.querySelectorAll('details');
    for (var j = 0; j < nextDetails.length; j += 1) nextDetails[j].open = Boolean(openFlags[j]);
    card.parentNode.replaceChild(next, card);
    if (focusKey) {
      var radio = next.querySelector('input[data-variant-choice]:checked');
      if (radio) radio.focus();
    }
  }

  function parseEntryValue(raw, field) {
    var text = String(raw).trim();
    if (!text) return null;
    var value = Number(text.split(',').join('.'));
    if (!isFinite(value) || value < 0) return null;
    if (field === 'reps') return Math.round(value);
    return Math.round(value * 100) / 100;
  }

  function handleInput(event) {
    var input = event.target;
    if (!input || !input.getAttribute) return;
    var field = input.getAttribute('data-field');
    if (field !== 'weight' && field !== 'reps') return;
    var card = input.closest('.tr-ex');
    if (!card) return;
    var exerciseId = card.getAttribute('data-ex');
    var key = card.getAttribute('data-variant') || BASE_VARIANT;
    var setIndex = Number(input.getAttribute('data-set'));
    if (!exerciseId || !isFinite(setIndex) || setIndex < 0) return;
    var value = parseEntryValue(input.value, field);
    if (field === 'weight' && value !== null && value > 999) value = 999;
    if (field === 'reps' && value !== null && value > 9999) value = 9999;
    writeSet(training, date, dayKey, exerciseId, key, setIndex, field === 'weight' ? value : undefined, field === 'reps' ? value : undefined);
    dirty = true;
    updateLive();
    queueSave();
  }

  function handleVariantChange(input) {
    var card = input.closest('.tr-ex');
    if (!card || !input.checked) return;
    var exerciseId = card.getAttribute('data-ex');
    var item = plan.byId[exerciseId];
    var key = input.getAttribute('data-variant-choice');
    if (!item || !findVariant(item.exercise, key)) return;
    var current = selectedKey(item.exercise, getExerciseLog(training, date, exerciseId));
    if (key === current) return;
    // Se cambia solo la elección: las series ya anotadas en cualquier variante se conservan.
    writeVariant(training, date, dayKey, exerciseId, key);
    previousByExercise[exerciseId] = previousFor(item, key);
    renderCard(exerciseId, key);
    updateLive();
    announce('Ejercicio elegido: ' + findVariant(item.exercise, key).name + '.');
    dirty = true;
    persist();
  }

  function handleChange(event) {
    var select = event.target;
    if (!select) return;
    if (select.getAttribute && select.hasAttribute('data-variant-choice')) {
      handleVariantChange(select);
      return;
    }
    if (select.id !== 'tr-phase') return;
    var value = select.value;
    training.settings.phase = phaseSettingIsValid(value) ? value : 'auto';
    dirty = true;
    render({ focusPhase: true });
    persist();
  }

  function handleClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var button = target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-reset')) {
      var message = '¿Borrar los registros de este día, incluidas las variantes elegidas? Esta acción no se puede deshacer.';
      if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(message)) return;
      delete training.logs[date];
      dirty = true;
      render();
      persist();
      setStatus('Registro de este día borrado.');
      return;
    }
    if (!button.hasAttribute('data-use')) return;
    var card = button.closest('.tr-ex');
    if (!card) return;
    var exerciseId = card.getAttribute('data-ex');
    var key = card.getAttribute('data-variant') || BASE_VARIANT;
    var previous = previousByExercise[exerciseId];
    // Solo se copia una serie de la misma variante; la referencia debe seguir siendo del mismo ejercicio.
    if (!previous || previous.key !== key) return;
    var index = Number(button.getAttribute('data-use'));
    var previousSet = previous.sets[index];
    if (!previousSet || !isSetDone(previousSet)) return;
    var weight = numberOrNull(previousSet.weight);
    var reps = numberOrNull(previousSet.reps);
    writeSet(training, date, dayKey, exerciseId, key, index, weight, reps);
    var weightInput = card.querySelector('input[data-field="weight"][data-set="' + index + '"]');
    var repsInput = card.querySelector('input[data-field="reps"][data-set="' + index + '"]');
    if (weightInput) weightInput.value = inputNumber(weight);
    if (repsInput) repsInput.value = inputNumber(reps);
    dirty = true;
    updateLive();
    queueSave();
  }

  function handleKeydown(event) {
    if (event.key !== 'Enter') return;
    var target = event.target;
    if (!target || !target.getAttribute) return;
    if (target.getAttribute('data-field') !== 'weight' && target.getAttribute('data-field') !== 'reps') return;
    event.preventDefault();
    target.blur();
  }

  function handleFocusOut(event) {
    var target = event.target;
    if (!target || !target.getAttribute) return;
    if (target.getAttribute('data-field') !== 'weight' && target.getAttribute('data-field') !== 'reps') return;
    flushSave();
  }

  function destroy() {
    if (disposed) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveImmediately();
    disposed = true;
    if (controller) controller.abort();
    var section = root.querySelector('.training');
    if (section && section.parentNode === root) root.removeChild(section);
    if (mountedRoots.get(root) === api) mountedRoots.delete(root);
  }

  api = {
    destroy: destroy,
    refresh: function () { render(); },
    getSummary: function () { return trainingSummary(ctx); }
  };

  if (!day) {
    root.innerHTML = '<section class="training" aria-labelledby="tr-title"><div class="card tr-block"><p class="eyebrow">Entrenamiento</p><h2 class="tr-title" id="tr-title" tabindex="-1">Día no reconocido</h2><p class="muted">No hay una rutina para el día indicado. Usa uno de los días del plan.</p></div></section>';
    mountedRoots.set(root, api);
    return api;
  }

  root.addEventListener('input', handleInput, listenerOptions);
  root.addEventListener('change', handleChange, listenerOptions);
  root.addEventListener('click', handleClick, listenerOptions);
  root.addEventListener('keydown', handleKeydown, listenerOptions);
  root.addEventListener('focusout', handleFocusOut, listenerOptions);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', saveImmediately, listenerOptions);

  render();
  mountedRoots.set(root, api);
  return api;
}

export function trainingSummary(ctx) {
  var result = { sets: 0, exercises: 0 };
  if (!ctx) return result;
  if (DAY_KEYS.indexOf(ctx.day) === -1) return result;
  var day = DAYS[ctx.day];
  var training = ctx.state && ctx.state[NS];
  if (!training || !training.logs) return result;
  if (!parseISODate(ctx.date)) return result;
  var date = ctx.date;
  var entry = getDayLog(training, date);
  if (!entry || (entry.day && entry.day !== ctx.day) || !isPlainObject(entry.exercises)) return result;
  for (var i = 0; i < day.exercises.length; i += 1) {
    // Cuenta las series de todas las variantes del ejercicio: es trabajo real de ese día.
    var count = logDoneCount(entry.exercises[day.exercises[i].id]);
    if (count > 0) {
      result.sets += count;
      result.exercises += 1;
    }
  }
  return result;
}
