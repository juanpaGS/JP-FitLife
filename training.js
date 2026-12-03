/**
 * training.js — Plan de entrenamiento de gimnasio orientado al fútbol.
 * Módulo ES, sin dependencias. Se integra con mount(root, ctx).
 *
 * Integración
 *   import { mount, trainingSummary, trainingWeeks, personalRecords,
 *            isValidTrainingState } from './training.js';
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
 *     settings: { phase: 'auto' | 'return' | 'build' | 'maintain', restSound?: boolean },
 *     logs: { 'YYYY-MM-DD': { day, rpe?, minutes?, notes?, updatedAt?, exercises: { id: {
 *       sets: [{ weight, reps }],          // ejercicio principal (formato original)
 *       variant?: 'id-de-variante',        // sustituto elegido ese día; si falta, el principal
 *       variants?: { 'id': { sets: [...] } } // series de cada sustituto, con historial propio
 *     } } } }
 *   }
 *   Los campos nuevos son aditivos: los registros anteriores siguen siendo válidos.
 *   - rpe: esfuerzo percibido de la sesión (entero 1–10); notes: texto libre (máx. 500).
 *   - minutes: duración real de la sesión (entero 1–240, opcional). Con rpe da la carga
 *     de la sesión (minutos × esfuerzo) que suma Mi panel (football.js).
 *   - settings.restSound: pitido al terminar el descanso (por defecto activado).
 *   Cambiar de variante no borra series; el historial, el volumen, los récords y el
 *   botón «Usar» solo comparan series de la misma variante (cada una tiene su
 *   unidad y su carga).
 *   El tipo de sesión del día (entry.day) sigue al plan mientras no haya series
 *   hechas; en cuanto hay trabajo registrado, ese trabajo manda: trainingSummary
 *   cuenta lo registrado aunque el plan del día cambie después.
 *
 * Vuelta progresiva (fase automática)
 *   Se activa al empezar o tras más de 14 días sin sesiones de fuerza/core/fútbol
 *   y dura 2 semanas (4 si la pausa fue de 6 semanas o más). Plan corto: 2 series
 *   por ejercicio principal (3 en la etapa 2), tope de 8 (12) series, y los
 *   accesorios al final, marcados como opcionales y con una serie menos.
 *
 * API pública
 *   mount(root, ctx)                    pinta y gestiona la vista; devuelve { destroy, refresh, getSummary }.
 *   trainingSummary(ctx)                { sets, exercises } de la fecha (series con repeticiones > 0).
 *   trainingWeeks(state, endDate, n)    n semanas lunes–domingo que terminan en la de endDate (más antigua primero):
 *                                       { weekStart, sets, exercises, sessions, volumeKg }.
 *                                       «exercises» suma, día a día, los ejercicios con alguna serie hecha.
 *   personalRecords(state, limit)       los récords más recientes: { exerciseId, name, variant, kind, value, unit, date }.
 *   isValidTrainingState(value)         comprueba la forma de state.training (para importar copias).
 *   Todas toleran datos corruptos sin lanzar excepciones.
 */
import { reveal, countUp, ring, pop, celebrate, haptic, reducedMotion } from './motion.js';
import { openDialog } from './dialog.js';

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

/* Fotos: free-exercise-db (dominio público). El nombre es el del ejercicio o sustituto
 * tal y como aparece en la tarjeta; los ficheros están en assets/exercises/<id>-0.jpg y -1.jpg. */
var photoByName = {
  'Sentadilla trasera': 'Barbell_Squat',
  'Sentadilla goblet': 'Goblet_Squat',
  'Sentadilla frontal': 'Front_Squat_Clean_Grip',
  'Prensa de piernas': 'Leg_Press',
  'Sentadilla búlgara': 'Split_Squat_with_Dumbbells',
  'Zancada caminando': 'Barbell_Walking_Lunge',
  'Zancada inversa': 'Dumbbell_Rear_Lunge',
  'Subida al cajón': 'Dumbbell_Step_Ups',
  'Peso muerto rumano': 'Romanian_Deadlift',
  'Peso muerto rumano bilateral': 'Romanian_Deadlift',
  'Peso muerto sumo': 'Sumo_Deadlift',
  'Peso muerto a una pierna': 'Kettlebell_One-Legged_Deadlift',
  'Curl femoral': 'Lying_Leg_Curls',
  'Curl nórdico': 'Floor_Glute-Ham_Raise',
  'Empuje de cadera': 'Barbell_Hip_Thrust',
  'Puente de glúteo': 'Butt_Lift_Bridge',
  'Puente a una pierna': 'Single_Leg_Glute_Bridge',
  'Swing con kettlebell': 'One-Arm_Kettlebell_Swings',
  'Press banca': 'Barbell_Bench_Press_-_Medium_Grip',
  'Press con mancuernas': 'Dumbbell_Bench_Press',
  'Press militar': 'Barbell_Shoulder_Press',
  'Flexiones': 'Pushups',
  'Remo con mancuerna': 'One-Arm_Dumbbell_Row',
  'Remo con barra': 'Bent_Over_Barbell_Row',
  'Remo invertido': 'Inverted_Row',
  'Dominadas asistidas': 'Band_Assisted_Pull-Up',
  'Face pull': 'Face_Pull',
  'Elevación de gemelos': 'Standing_Calf_Raises',
  'Sóleo sentado': 'Seated_Calf_Raise',
  'Gemelo en prensa': 'Calf_Press_On_The_Leg_Press_Machine',
  'Aducción con banda': 'Band_Hip_Adductions',
  'Aductores en máquina': 'Thigh_Adductor',
  'Monster walk': 'Monster_Walk',
  'Press Pallof': 'Pallof_Press',
  'Pallof': 'Pallof_Press',
  'Pallof en polea': 'Pallof_Press',
  'Leñador en polea': 'Standing_Cable_Wood_Chop',
  'Dead bug': 'Dead_Bug',
  'Plancha frontal': 'Plank',
  'Plancha lateral': 'Side_Bridge',
  'Rueda abdominal': 'Barbell_Ab_Rollout',
  'Paseo del granjero': 'Farmers_Walk'
};
/* Imágenes que se parecen al ejercicio pero no son idénticas: se avisa en el pie de foto. */
var photoNote = {
  'Curl nórdico': 'imagen de referencia: la misma bajada con los pies sujetos por un compañero',
  'Sentadilla búlgara': 'imagen con mancuernas',
  'Subida al cajón': 'imagen con mancuernas',
  'Swing con kettlebell': 'imagen a una mano',
  'Peso muerto a una pierna': 'imagen con kettlebell',
  'Elevación de gemelos': 'imagen en máquina',
  'Zancada caminando': 'imagen con barra',
  'Rueda abdominal': 'imagen con barra con discos',
  'Pallof en polea': 'imagen en polea',
  'Peso muerto rumano bilateral': 'imagen del peso muerto rumano con barra'
};
function photoSafe(text) {
  return String(text).replace(/[&<>"']/g, function (character) { return ESCAPES[character]; });
}
/**
 * Demostración de dos fotos que se funden despacio. Las fotos no se piden hasta abrir el desplegable
 * (data-src); si no hay foto del ejercicio, no se pinta nada y no hay peticiones fallidas.
 * `playing` indica si arranca en bucle (no lo hace con «reducir movimiento»).
 */
function exercisePhotos(name, playing) {
  if (!Object.prototype.hasOwnProperty.call(photoByName, name)) return '';
  var file = photoSafe(photoByName[name]);
  var safeName = photoSafe(name);
  var isPlaying = playing !== false;
  var images = '';
  for (var i = 0; i < 2; i += 1) {
    images += '<img class="tr-demo-img' + (i === 0 ? ' is-on' : '') + '" decoding="async" width="400" height="267" data-src="./assets/exercises/' + file + '-' + i + '.jpg" alt="' + safeName + ', posición ' + (i + 1) + ' de 2">';
  }
  var note = Object.prototype.hasOwnProperty.call(photoNote, name) ? ' (' + photoSafe(photoNote[name]) + ')' : '';
  var label = (isPlaying ? 'Pausar' : 'Reproducir') + ' la demostración de ' + safeName;
  return '<figure class="tr-demo" data-demo data-playing="' + (isPlaying ? 'true' : 'false') + '" data-frame="0" data-name="' + safeName + '">' +
    '<div class="tr-demo-frame fx-skeleton" data-demo-tap>' + images + '</div>' +
    '<figcaption class="tr-demo-cap"><span class="tr-demo-pos" data-demo-pos>Posición 1 de 2</span><span>' + safeName + note + ' · fotos: Free Exercise DB</span></figcaption>' +
    '<div class="tr-demo-ctl">' +
      '<button type="button" class="fx-btn fx-btn-ghost tr-demo-btn" data-demo-toggle aria-label="' + label + '">' + (isPlaying ? 'Pausar' : 'Reproducir') + '</button>' +
      '<button type="button" class="fx-btn fx-btn-ghost tr-demo-btn" data-demo-step aria-label="Ver la otra posición de ' + safeName + '">Cambiar posición</button>' +
    '</div>' +
  '</figure>';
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
var UNIT_LABEL = { reps: 'rep.', pasos: 'pasos', seg: 's', min: 'min', m: 'm' };
var UNIT_LONG = { reps: 'repeticiones', pasos: 'pasos', seg: 'segundos', min: 'minutos', m: 'metros' };
var NOTES_MAX = 500;
var MINUTES_MAX = 240;
var MAX_SETS_PER_EXERCISE = 5000;
var MAX_LOG_DATES = 20000;
var KEY_MAX = 80;
var FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];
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
  return UNIT_LABEL[exercise.unit] || 'rep.';
}

/** Unidad para usar dentro de una frase: «repeticiones» completo; el resto, abreviado. */
function unitInline(exercise) {
  return !exercise.unit || exercise.unit === 'reps' ? 'repeticiones' : unitText(exercise);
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
  if (training.settings.restSound !== undefined && typeof training.settings.restSound !== 'boolean') delete training.settings.restSound;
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
    baseName: exercise.name,
    cues: spec.cues || exercise.cues,
    why: spec.why || exercise.why,
    basis: spec.basis || exercise.basis,
    ownTechnique: Boolean(spec.cues)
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
  // El tipo de sesión sigue al plan del día mientras no haya series hechas; con trabajo
  // registrado ya no cambia (el trabajo manda) y trainingSummary lo cuenta igualmente.
  if (dayKey && (!entry.day || !entryHasWork(entry))) entry.day = dayKey;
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
    return { key: 'return', stage: 1, stages: 2, breakDays: null, reason: 'Todavía no hay sesiones de fuerza anteriores registradas.' };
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
  // Sin historial anterior no se sabe cuánto tiempo llevas parado: se asume una pausa larga.
  var stages = startGap === null || startGap >= LONG_BREAK_DAYS ? 2 : 1;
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

/**
 * Segundos que dura una serie: el trabajo por tiempo o distancia manda; por repeticiones
 * se cuentan unos 4 s cada una (día.pace.rep) con un mínimo por colocarse (día.pace.min).
 */
function setSeconds(exercise, pace) {
  var rep = pace && pace.rep ? pace.rep : 4;
  var minimum = pace && pace.min ? pace.min : 30;
  var top = exercise.repMax || exercise.repMin || 10;
  var sides = exercise.sided ? 2 : 1;
  if (exercise.unit === 'min') return top * 60;
  if (exercise.unit === 'seg') return (top + 6) * sides;
  if (exercise.unit === 'm') return 30 * sides;
  if (exercise.unit === 'pasos') return 25 * sides;
  return Math.max(minimum, top * rep) * sides;
}

/**
 * Duración aproximada en minutos (redondeada a 5): series, descansos, cambio de
 * ejercicio (día.transition, 60 s por defecto), calentamiento y cierre.
 */
function estimateMinutes(day, items) {
  var seconds = 0;
  var transition = day.transition !== undefined ? day.transition : 60;
  for (var i = 0; i < items.length; i += 1) {
    var item = items[i];
    seconds += item.target * setSeconds(item.exercise, day.pace) + Math.max(0, item.target - 1) * item.exercise.restSec + transition;
  }
  var warmup = parseInt(day.warmupDuration, 10) || 0;
  var minutes = seconds / 60 + warmup + (day.ramp ? 4 : 0) + 3;
  return Math.ceil(minutes / 5) * 5;
}

/** Copia del ejercicio con otro rango de repeticiones (p. ej. la versión suave de la vuelta). */
function withReps(exercise, repMin, repMax) {
  var copy = Object.assign({}, exercise, { repMin: repMin, repMax: repMax });
  copy.variants = buildVariants(copy);
  return copy;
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
    if (returning && exercise.retReps) exercise = withReps(exercise, exercise.retReps[0], exercise.retReps[1]);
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

/** Trabajo total. Con `labelled`, el volumen se nombra («Volumen 240 kg»): solo «240 kg» parecería un peso. */
function workText(exercise, stats, labelled) {
  if (!stats.doneCount) return '';
  if (exercise.unit === 'seg') return formatNumber(stats.totalSeconds) + ' s';
  if (exercise.unit === 'min') return formatNumber(stats.totalMinutes) + ' min';
  if (exercise.unit === 'm') return formatNumber(stats.totalMeters) + ' m';
  if (exercise.weighted && stats.volume > 0) return (labelled ? 'Volumen ' : '') + formatVolume(stats.volume);
  return formatNumber(stats.totalReps) + ' ' + unitInline(exercise);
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
    return 'Mantén la carga y consolida el rango antes de subir: busca al menos ' + exercise.repMin + ' ' + unitInline(exercise) + ' en todas las series.';
  }
  if (!stats.allAtTop) {
    return 'Carga bien ajustada. Repite esta carga y busca el máximo del rango (' + exercise.repMax + ' ' + unitInline(exercise) + ') con una técnica estable.';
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
  var work = workText(exercise, stats, true);
  if (work) meta += ' · ' + work;
  var previousText = '';
  if (previous) {
    var previousStats = exerciseStats(exercise, stats.target, previous.sets, 'build');
    var previousWork = workText(exercise, previousStats, true);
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
    '<span class="tr-fb-meta tr-fb-prev">' + previousText + '</span>' +
    '<p class="tr-fb-tip">' + tip + '</p>';
}

function variantMeta(spec) {
  var range = spec.repMin === spec.repMax ? String(spec.repMin) : spec.repMin + '–' + spec.repMax;
  return 'Objetivo: ' + range + ' ' + (UNIT_LONG[spec.unit] || 'repeticiones') + (spec.sided ? ' por lado' : '') + ' · ' + (spec.weighted ? 'con peso' : 'sin peso');
}

/* Fechas locales ---------------------------------------------------------------
 * Se opera con año/mes/día (sin toISOString ni husos horarios): una fecha
 * 'YYYY-MM-DD' significa siempre ese día del calendario, también al cambiar la hora.
 */
function formatISO(year, month, day) {
  return ('0000' + year).slice(-4) + '-' + pad2(month) + '-' + pad2(day);
}

function addDays(iso, amount) {
  var parsed = parseISODate(iso);
  if (!parsed) return null;
  var shifted = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + amount));
  return formatISO(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Lunes de la semana (lunes–domingo) a la que pertenece la fecha. */
function mondayOf(iso) {
  var parsed = parseISODate(iso);
  if (!parsed) return null;
  var weekday = (new Date(parsed.time).getUTCDay() + 6) % 7;
  return addDays(iso, -weekday);
}

function roundTo(value, decimals) {
  var factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** Fechas con registro (válidas), de la más antigua a la más reciente. */
function sortedLogDates(training) {
  var dates = [];
  if (!training || !isPlainObject(training.logs)) return dates;
  var keys = Object.keys(training.logs);
  for (var i = 0; i < keys.length; i += 1) {
    if (parseISODate(keys[i])) dates.push(keys[i]);
  }
  dates.sort();
  return dates;
}

/** Estado interno a partir de lo que reciba la API pública: state completo o state.training. */
function trainingOf(state) {
  if (!isPlainObject(state)) return null;
  var training = hasOwn(state, NS) ? state[NS] : (isPlainObject(state.logs) ? state : null);
  return isPlainObject(training) && isPlainObject(training.logs) ? training : null;
}

/* Índice de ejercicios --------------------------------------------------------
 * Resuelve un id guardado en el registro (da igual el día en que se hizo) al
 * ejercicio con su unidad, su carga y sus variantes. Los ids desconocidos se ignoran.
 */
var exerciseIndexCache = null;

function exerciseIndex() {
  if (exerciseIndexCache) return exerciseIndexCache;
  var index = Object.create(null);
  var dayKeys = Object.keys(DAYS);
  for (var i = 0; i < dayKeys.length; i += 1) {
    var list = DAYS[dayKeys[i]].exercises;
    for (var j = 0; j < list.length; j += 1) {
      if (!index[list[j].id]) index[list[j].id] = list[j];
    }
  }
  var ids = Object.keys(BASE);
  for (var k = 0; k < ids.length; k += 1) {
    if (!index[ids[k]]) index[ids[k]] = p(ids[k]);
  }
  exerciseIndexCache = index;
  return index;
}

function lookupExercise(id) {
  if (typeof id !== 'string') return null;
  var index = exerciseIndex();
  return index[id] || null;
}

/* Récords -------------------------------------------------------------------
 * Por ejercicio y variante (historiales separados):
 *   weight  mayor peso con repeticiones hechas (ejercicios con carga)
 *   e1rm    1RM estimado de Epley, peso × (1 + reps / 30), con 1–12 repeticiones
 *   reps    más repeticiones (ejercicios sin carga)
 *   time    mayor tiempo (isométricos y trabajo por minutos)
 * Los ejercicios de calentamiento, movilidad y recuperación (noRecord) no tienen récords.
 */
var RECORD_ORDER = ['e1rm', 'weight', 'reps', 'time'];
var RECORD_LABEL = { weight: 'Peso', e1rm: '1RM estimado', reps: 'Repeticiones', time: 'Tiempo' };

function recordKindsFor(exercise) {
  if (!exercise || exercise.noRecord) return [];
  if (exercise.weighted) return exercise.unit === 'reps' ? ['weight', 'e1rm'] : ['weight'];
  if (exercise.unit === 'reps') return ['reps'];
  if (exercise.unit === 'seg' || exercise.unit === 'min') return ['time'];
  return [];
}

function epley(weight, reps) {
  return weight * (1 + reps / 30);
}

function setMetric(set, kind) {
  if (!isPlainObject(set) || !isSetDone(set)) return null;
  var weight = numberOrNull(set.weight);
  var reps = numberOrNull(set.reps);
  if (kind === 'weight') return weight !== null && weight > 0 ? weight : null;
  if (kind === 'e1rm') return weight !== null && weight > 0 && reps <= 12 ? roundTo(epley(weight, reps), 1) : null;
  return reps;
}

function recordUnitFor(exercise, kind) {
  if (kind === 'weight' || kind === 'e1rm') return 'kg';
  if (kind === 'time') return exercise.unit === 'min' ? 'min' : 's';
  return 'reps';
}

function recordValueText(exercise, kind, value) {
  if (kind === 'weight' || kind === 'e1rm') return formatKg(value);
  return formatNumber(value) + ' ' + recordUnitFor(exercise, kind);
}

/** Mejor valor de cada tipo de récord entre las series hechas: { kind: value }. */
function bestByKind(exercise, sets) {
  var best = {};
  var kinds = recordKindsFor(exercise);
  for (var i = 0; i < sets.length; i += 1) {
    for (var j = 0; j < kinds.length; j += 1) {
      var value = setMetric(sets[i], kinds[j]);
      if (value !== null && (best[kinds[j]] === undefined || value > best[kinds[j]])) best[kinds[j]] = value;
    }
  }
  return best;
}

function doneSetsOf(sets) {
  var done = [];
  if (!Array.isArray(sets)) return done;
  for (var i = 0; i < sets.length; i += 1) {
    if (isSetDone(sets[i])) done.push(sets[i]);
  }
  return done;
}

/**
 * Sesiones con series hechas de ESTA variante, de la más antigua a la más reciente.
 * Con beforeDate solo se incluyen fechas anteriores (el histórico contra el que se compara).
 */
function variantSessions(training, exerciseId, key, beforeDate) {
  var dates = sortedLogDates(training);
  var sessions = [];
  for (var i = 0; i < dates.length; i += 1) {
    if (beforeDate && dates[i] >= beforeDate) break;
    var done = doneSetsOf(getVariantSets(getExerciseLog(training, dates[i], exerciseId), key));
    if (done.length) sessions.push({ date: dates[i], sets: done });
  }
  return sessions;
}

/** Mejor valor histórico por tipo de récord antes de una fecha: { kind: value }. */
function historyBests(exercise, sessions) {
  var best = {};
  for (var i = 0; i < sessions.length; i += 1) {
    var current = bestByKind(exercise, sessions[i].sets);
    var kinds = Object.keys(current);
    for (var j = 0; j < kinds.length; j += 1) {
      if (best[kinds[j]] === undefined || current[kinds[j]] > best[kinds[j]]) best[kinds[j]] = current[kinds[j]];
    }
  }
  return best;
}

/**
 * Qué series de hoy superan el histórico de fechas anteriores. Sin histórico no hay
 * récord que batir: la primera vez que se registra un ejercicio no se premia.
 * Devuelve { perSet: [[kinds]...], summary: [{ kind, value, previous }] }.
 */
function recordCheck(exercise, bests, sets) {
  var kinds = recordKindsFor(exercise);
  var perSet = [];
  var top = {};
  for (var i = 0; i < sets.length; i += 1) {
    var flags = [];
    for (var j = 0; j < kinds.length; j += 1) {
      var kind = kinds[j];
      var value = setMetric(sets[i], kind);
      if (value === null || bests[kind] === undefined) continue;
      if (value > bests[kind]) {
        flags.push(kind);
        if (top[kind] === undefined || value > top[kind]) top[kind] = value;
      }
    }
    perSet.push(flags);
  }
  var summary = [];
  for (var k = 0; k < RECORD_ORDER.length; k += 1) {
    if (top[RECORD_ORDER[k]] !== undefined) summary.push({ kind: RECORD_ORDER[k], value: top[RECORD_ORDER[k]], previous: bests[RECORD_ORDER[k]] });
  }
  return { perSet: perSet, summary: summary };
}

function recordSummaryText(exercise, summary) {
  var parts = [];
  for (var i = 0; i < summary.length; i += 1) {
    parts.push(RECORD_LABEL[summary[i].kind] + ': ' + recordValueText(exercise, summary[i].kind, summary[i].value) + ' (antes ' + recordValueText(exercise, summary[i].kind, summary[i].previous) + ')');
  }
  return parts.join(' · ');
}

/** Todos los récords del estado (uno por ejercicio, variante y tipo), con la fecha en que se batieron. */
function computeRecords(training) {
  var dates = sortedLogDates(training);
  var running = {};
  var order = [];
  for (var i = 0; i < dates.length; i += 1) {
    var entry = getDayLog(training, dates[i]);
    if (!entry || !isPlainObject(entry.exercises)) continue;
    var ids = Object.keys(entry.exercises);
    for (var j = 0; j < ids.length; j += 1) {
      var base = lookupExercise(ids[j]);
      var log = entry.exercises[ids[j]];
      if (!base || !isPlainObject(log)) continue;
      for (var v = 0; v < base.variants.length; v += 1) {
        var spec = base.variants[v];
        var done = doneSetsOf(getVariantSets(log, spec.key));
        if (!done.length) continue;
        var effective = asVariant(base, spec.key);
        var best = bestByKind(effective, done);
        var kinds = Object.keys(best);
        for (var k = 0; k < kinds.length; k += 1) {
          var id = ids[j] + '|' + spec.key + '|' + kinds[k];
          if (!running[id] || best[kinds[k]] > running[id].value) {
            if (!running[id]) order.push(id);
            running[id] = {
              exerciseId: ids[j],
              name: effective.name,
              variant: spec.key,
              kind: kinds[k],
              value: best[kinds[k]],
              unit: recordUnitFor(effective, kinds[k]),
              date: dates[i]
            };
          }
        }
      }
    }
  }
  var list = [];
  for (var n = 0; n < order.length; n += 1) list.push(running[order[n]]);
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return RECORD_ORDER.indexOf(a.kind) - RECORD_ORDER.indexOf(b.kind);
  });
  return list;
}

/* Historial por ejercicio ---------------------------------------------------- */

var HISTORY_SESSIONS = 6;

function chartKindFor(exercise) {
  var kinds = recordKindsFor(exercise);
  if (!kinds.length) return null;
  return kinds.indexOf('e1rm') !== -1 ? 'e1rm' : kinds[0];
}

function chartLabelFor(exercise, kind) {
  if (kind === 'e1rm') return '1RM estimado';
  if (kind === 'weight') return 'Peso máximo';
  if (kind === 'reps') return 'Máximo de repeticiones';
  return exercise.unit === 'min' ? 'Mayor duración' : 'Mayor tiempo';
}

/** Últimas sesiones (más reciente primero) con su mejor serie, su trabajo total y el valor del gráfico. */
function recentSessions(exercise, sessions, max) {
  var kind = chartKindFor(exercise);
  var list = [];
  for (var i = sessions.length - 1; i >= 0 && list.length < max; i -= 1) {
    var sets = sessions[i].sets;
    var stats = exerciseStats(exercise, sets.length, sets, 'build');
    var bests = bestByKind(exercise, sets);
    list.push({
      date: sessions[i].date,
      best: topSetText(exercise, sets) || '—',
      work: workText(exercise, stats) || '—',
      value: kind && bests[kind] !== undefined ? bests[kind] : null
    });
  }
  return list;
}

/** Frase que resume la tendencia (antiguo → reciente), también para lectores de pantalla. */
function trendText(label, suffix, points) {
  if (points.length < 2) return '';
  var first = points[0];
  var last = points[points.length - 1];
  var change = last.value - first.value;
  var span = 'entre el ' + formatShortDate(first.date) + ' y el ' + formatShortDate(last.date) + ' (' + points.length + ' sesiones)';
  if (Math.abs(change) < 0.05) return label + ' se mantiene en ' + formatNumber(last.value) + suffix + ' ' + span + '.';
  var percent = first.value > 0 ? ', ' + (change > 0 ? '+' : '') + Math.round((change / first.value) * 100) + ' %' : '';
  return label + (change > 0 ? ' sube' : ' baja') + ' de ' + formatNumber(first.value) + suffix + ' a ' + formatNumber(last.value) + suffix + ' ' + span + percent + '.';
}

/** Línea del historial: SVG sin texto (las cifras van en HTML), con la tabla como alternativa accesible. */
function sparklineSvg(points, description) {
  var width = 300;
  var height = 92;
  var padX = 12;
  var padY = 12;
  var min = points[0].value;
  var max = points[0].value;
  var i;
  for (i = 1; i < points.length; i += 1) {
    if (points[i].value < min) min = points[i].value;
    if (points[i].value > max) max = points[i].value;
  }
  var range = max - min;
  var coords = [];
  for (i = 0; i < points.length; i += 1) {
    var x = points.length === 1 ? width / 2 : padX + (i * (width - 2 * padX)) / (points.length - 1);
    var y = range === 0 ? height / 2 : height - padY - ((points[i].value - min) / range) * (height - 2 * padY);
    coords.push({ x: roundTo(x, 1), y: roundTo(y, 1) });
  }
  var line = '';
  var dots = '';
  for (i = 0; i < coords.length; i += 1) {
    line += (i ? ' ' : '') + coords[i].x + ',' + coords[i].y;
    dots += '<circle style="--k:' + i + '" cx="' + coords[i].x + '" cy="' + coords[i].y + '" r="' + (i === coords.length - 1 ? 5 : 3.5) + '"></circle>';
  }
  return '<svg class="tr-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + photoSafe(description) + '" focusable="false">' +
    '<line class="tr-chart-base" x1="' + padX + '" y1="' + (height - 4) + '" x2="' + (width - padX) + '" y2="' + (height - 4) + '"></line>' +
    (coords.length > 1 ? '<polyline class="tr-chart-line" fill="none" pathLength="1" points="' + line + '"></polyline>' : '') +
    '<g class="tr-chart-dots">' + dots + '</g></svg>';
}

/* Cierre de sesión: RPE y notas ---------------------------------------------- */

var RPE_SCALE = {
  1: 'Muy suave',
  2: 'Suave',
  3: 'Ligero',
  4: 'Algo exigente',
  5: 'Moderado',
  6: 'Exigente',
  7: 'Duro',
  8: 'Muy duro',
  9: 'Casi al límite',
  10: 'Máximo'
};

function normalizeRpe(value) {
  var number = numberOrNull(value);
  if (number === null) return null;
  number = Math.round(number);
  return number >= 1 && number <= 10 ? number : null;
}

/** Duración guardada: entero 1–MINUTES_MAX o null. */
function normalizeMinutes(value) {
  return typeof value === 'number' && Math.floor(value) === value && value >= 1 && value <= MINUTES_MAX ? value : null;
}

/** Texto del campo «Duración (min)»: { ok, value } con value null si está vacío; ok false si no es válido. */
function parseMinutes(text) {
  var clean = String(text === undefined || text === null ? '' : text).trim();
  if (!clean) return { ok: true, value: null };
  if (!/^\d{1,3}$/.test(clean)) return { ok: false, value: null };
  var number = Number(clean);
  return number >= 1 && number <= MINUTES_MAX ? { ok: true, value: number } : { ok: false, value: null };
}

function normalizeNotes(value) {
  if (typeof value !== 'string') return '';
  var text = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return text.length > NOTES_MAX ? text.slice(0, NOTES_MAX) : text;
}

var PAIN_STEMS = ['dolor', 'duele', 'duelen', 'dolia', 'dolio', 'molest', 'punzad', 'pinchaz', 'tiron', 'lesion', 'desgarr', 'esguinc', 'calambre', 'hinchaz', 'inflam'];
var NEGATIONS = ['sin', 'no', 'ni', 'ningun', 'ninguna', 'nada', 'nunca', 'tampoco'];

function plainText(text) {
  var lower = String(text).toLowerCase();
  try {
    return lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch (error) {
    return lower;
  }
}

function startsWithAny(word, stems) {
  for (var i = 0; i < stems.length; i += 1) {
    if (word.indexOf(stems[i]) === 0) return true;
  }
  return false;
}

/** ¿La nota habla de dolor o molestias? Ignora «sin dolor», «no me duele» o «ninguna molestia». */
function mentionsPain(text) {
  if (typeof text !== 'string' || !text) return false;
  var clauses = plainText(text).split(/[.,;:!?\n()]+/);
  for (var i = 0; i < clauses.length; i += 1) {
    var words = clauses[i].split(/\s+/).filter(Boolean);
    for (var j = 0; j < words.length; j += 1) {
      if (!startsWithAny(words[j], PAIN_STEMS)) continue;
      var negated = false;
      for (var k = Math.max(0, j - 3); k < j; k += 1) {
        if (NEGATIONS.indexOf(words[k]) !== -1) negated = true;
      }
      if (!negated) return true;
    }
  }
  return false;
}

/** Avisos prudentes tras el cierre: sugieren ajustar la próxima sesión, no diagnostican. */
function closeAdvice(rpe, notes) {
  var advice = [];
  if (normalizeRpe(rpe) !== null && normalizeRpe(rpe) >= 9) {
    advice.push({ kind: 'rpe', text: 'Has marcado un esfuerzo muy alto (' + normalizeRpe(rpe) + ' de 10). Si te sientes cargado, la próxima sesión puede ser más ligera: menos series o menos peso, y cuida el sueño y la comida.' });
  }
  if (mentionsPain(notes)) {
    advice.push({ kind: 'pain', text: 'Tu nota menciona dolor o molestias. Desde aquí no se puede saber la causa: en la próxima sesión reduce la carga o salta el ejercicio implicado, y si el dolor persiste, aparece en reposo o empeora a las 24 h, consúltalo con un profesional sanitario.' });
  }
  return advice;
}

/* Cronómetro de descanso: se calcula siempre con marcas de tiempo, nunca contando ticks ------ */

function restRemainingSeconds(endAt, now) {
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

/** Fracción de descanso que queda (de 1 a 0), siempre dentro de ese rango. */
function restFraction(endAt, totalSeconds, now) {
  var total = Math.max(1, Number(totalSeconds) || 1) * 1000;
  var left = Math.min(total, Math.max(0, endAt - now));
  return left / total;
}

/** Descanso tras sumar o restar segundos: mueve el final y ajusta el total (mínimo 1 s). */
function shiftRest(rest, deltaSeconds) {
  var delta = Math.round(Number(deltaSeconds) || 0);
  return { endAt: rest.endAt + delta * 1000, total: Math.max(1, rest.total + delta) };
}

function formatClock(totalSeconds) {
  var seconds = Math.max(0, Math.round(totalSeconds || 0));
  var minutes = Math.floor(seconds / 60);
  var rest = seconds % 60;
  return minutes + ':' + (rest < 10 ? '0' : '') + rest;
}

/* Resumen, semanas y validación (API pública) ---------------------------------- */

function summarizeEntry(entry) {
  var result = { sets: 0, exercises: 0, volumeKg: 0 };
  if (!isPlainObject(entry) || !isPlainObject(entry.exercises)) return result;
  var ids = Object.keys(entry.exercises);
  for (var i = 0; i < ids.length; i += 1) {
    var log = entry.exercises[ids[i]];
    if (!isPlainObject(log)) continue;
    var count = logDoneCount(log);
    if (count > 0) {
      result.sets += count;
      result.exercises += 1;
    }
    result.volumeKg += logVolume(ids[i], log);
  }
  return result;
}

/** Peso × repeticiones de las series con carga en kilos (la unidad y la carga salen de la variante registrada). */
function logVolume(exerciseId, log) {
  var base = lookupExercise(exerciseId);
  var total = 0;
  var keys = [BASE_VARIANT];
  if (isPlainObject(log.variants)) keys = keys.concat(Object.keys(log.variants));
  for (var i = 0; i < keys.length; i += 1) {
    var sets = getVariantSets(log, keys[i]);
    if (!sets.length) continue;
    var effective = base ? (findVariant(base, keys[i]) ? asVariant(base, keys[i]) : null) : { weighted: true, unit: 'reps' };
    if (!effective) continue;
    total += exerciseVolume(effective, sets.filter(isPlainObject));
  }
  return total;
}

function isBenign(value, depth) {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return isFinite(value);
  if (typeof value === 'string') return value.length <= 2000;
  if (depth > 4) return false;
  var i;
  if (Array.isArray(value)) {
    if (value.length > 1000) return false;
    for (i = 0; i < value.length; i += 1) {
      if (!isBenign(value[i], depth + 1)) return false;
    }
    return true;
  }
  if (!isRecord(value)) return false;
  var keys = Object.keys(value);
  if (keys.length > 200) return false;
  for (i = 0; i < keys.length; i += 1) {
    if (FORBIDDEN_KEYS.indexOf(keys[i]) !== -1 || !isBenign(value[keys[i]], depth + 1)) return false;
  }
  return true;
}

/** Objeto simple (JSON): ni arrays, ni null, ni Date/Map/etc. (válido también entre ventanas distintas). */
function isRecord(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function hasForbiddenKey(object) {
  var keys = Object.keys(object);
  for (var i = 0; i < keys.length; i += 1) {
    if (FORBIDDEN_KEYS.indexOf(keys[i]) !== -1) return true;
  }
  return false;
}

function isValidNumber(value) {
  return value === undefined || value === null || (typeof value === 'number' && isFinite(value) && value >= 0);
}

function isValidSet(set) {
  if (!isRecord(set) || hasForbiddenKey(set)) return false;
  if (!isValidNumber(set.weight) || !isValidNumber(set.reps)) return false;
  var keys = Object.keys(set);
  for (var i = 0; i < keys.length; i += 1) {
    if (keys[i] !== 'weight' && keys[i] !== 'reps' && !isBenign(set[keys[i]], 3)) return false;
  }
  return true;
}

function isValidSetList(sets) {
  if (!Array.isArray(sets) || sets.length > MAX_SETS_PER_EXERCISE) return false;
  for (var i = 0; i < sets.length; i += 1) {
    if (!isValidSet(sets[i])) return false;
  }
  return true;
}

function isValidKey(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= KEY_MAX;
}

function isValidExerciseLog(log) {
  if (!isRecord(log) || hasForbiddenKey(log)) return false;
  if (log.sets !== undefined && !isValidSetList(log.sets)) return false;
  if (log.variant !== undefined && !isValidKey(log.variant)) return false;
  if (log.variants !== undefined) {
    if (!isRecord(log.variants) || hasForbiddenKey(log.variants)) return false;
    var keys = Object.keys(log.variants);
    if (keys.length > 100) return false;
    for (var i = 0; i < keys.length; i += 1) {
      var entry = log.variants[keys[i]];
      if (!isValidKey(keys[i]) || !isRecord(entry) || hasForbiddenKey(entry) || !isValidSetList(entry.sets)) return false;
    }
  }
  var extra = Object.keys(log);
  for (var j = 0; j < extra.length; j += 1) {
    if (['sets', 'variant', 'variants'].indexOf(extra[j]) === -1 && !isBenign(log[extra[j]], 3)) return false;
  }
  return true;
}

function isValidDayEntry(entry) {
  if (!isRecord(entry) || hasForbiddenKey(entry)) return false;
  if (entry.day !== undefined && !isValidKey(entry.day)) return false;
  if (entry.updatedAt !== undefined && (typeof entry.updatedAt !== 'string' || entry.updatedAt.length > 64)) return false;
  if (entry.rpe !== undefined && entry.rpe !== null && !(typeof entry.rpe === 'number' && isFinite(entry.rpe) && entry.rpe >= 1 && entry.rpe <= 10)) return false;
  if (entry.notes !== undefined && (typeof entry.notes !== 'string' || entry.notes.length > NOTES_MAX)) return false;
  if (entry.minutes !== undefined && entry.minutes !== null && normalizeMinutes(entry.minutes) === null) return false;
  if (entry.exercises !== undefined) {
    if (!isRecord(entry.exercises) || hasForbiddenKey(entry.exercises)) return false;
    var ids = Object.keys(entry.exercises);
    if (ids.length > 500) return false;
    for (var i = 0; i < ids.length; i += 1) {
      if (!isValidKey(ids[i]) || !isValidExerciseLog(entry.exercises[ids[i]])) return false;
    }
  }
  var extra = Object.keys(entry);
  for (var j = 0; j < extra.length; j += 1) {
    if (['day', 'updatedAt', 'rpe', 'minutes', 'notes', 'exercises'].indexOf(extra[j]) === -1 && !isBenign(entry[extra[j]], 2)) return false;
  }
  return true;
}

function isValidSettings(settings) {
  if (!isRecord(settings) || hasForbiddenKey(settings)) return false;
  if (settings.phase !== undefined && PHASE_KEYS.indexOf(settings.phase) === -1) return false;
  if (settings.restSound !== undefined && typeof settings.restSound !== 'boolean') return false;
  var keys = Object.keys(settings);
  for (var i = 0; i < keys.length; i += 1) {
    if (keys[i] !== 'phase' && keys[i] !== 'restSound' && !isBenign(settings[keys[i]], 3)) return false;
  }
  return true;
}

function validateTraining(value) {
  if (!isRecord(value) || hasForbiddenKey(value)) return false;
  if (value.version !== undefined && !(typeof value.version === 'number' && isFinite(value.version))) return false;
  if (value.settings !== undefined && !isValidSettings(value.settings)) return false;
  if (value.logs !== undefined) {
    if (!isRecord(value.logs) || hasForbiddenKey(value.logs)) return false;
    var dates = Object.keys(value.logs);
    if (dates.length > MAX_LOG_DATES) return false;
    for (var i = 0; i < dates.length; i += 1) {
      if (!parseISODate(dates[i]) || !isValidDayEntry(value.logs[dates[i]])) return false;
    }
  }
  var extra = Object.keys(value);
  for (var j = 0; j < extra.length; j += 1) {
    if (['version', 'settings', 'logs'].indexOf(extra[j]) === -1 && !isBenign(value[extra[j]], 1)) return false;
  }
  return true;
}

/**
 * ¿Tiene state.training una forma que este módulo pueda leer sin romperse?
 * undefined y null se aceptan (todavía no hay datos). Rechaza no-objetos, claves
 * peligrosas, series que no sean { weight, reps } numéricos finitos ≥ 0 (o null),
 * `sets` que no sea un array, fechas inválidas, listas enormes y textos largos.
 */
export function isValidTrainingState(value) {
  if (value === undefined || value === null) return true;
  try {
    return validateTraining(value);
  } catch (error) {
    return false;
  }
}

/**
 * Resumen semanal (semanas lunes–domingo, fechas locales). Devuelve `count` semanas,
 * la más antigua primero, terminando en la semana de endDate:
 * { weekStart, sets, exercises, sessions, volumeKg }.
 */
export function trainingWeeks(state, endDate, count) {
  var total = Math.floor(Number(count));
  if (!isFinite(total) || total < 1) total = total === 0 ? 1 : 8;
  if (total > 260) total = 260;
  var last = mondayOf(resolveDate(endDate));
  var weeks = [];
  var byStart = {};
  var i;
  for (i = total - 1; i >= 0; i -= 1) {
    var start = addDays(last, -7 * i);
    var week = { weekStart: start, sets: 0, exercises: 0, sessions: 0, volumeKg: 0 };
    byStart[start] = week;
    weeks.push(week);
  }
  try {
    var training = trainingOf(state);
    var dates = sortedLogDates(training);
    for (i = 0; i < dates.length; i += 1) {
      var target = byStart[mondayOf(dates[i])];
      if (!target) continue;
      var day = summarizeEntry(getDayLog(training, dates[i]));
      if (day.sets <= 0) continue;
      target.sets += day.sets;
      target.exercises += day.exercises;
      target.sessions += 1;
      target.volumeKg += day.volumeKg;
    }
  } catch (error) {
    // Datos corruptos: se devuelven las semanas vacías en lugar de romper el panel.
  }
  for (i = 0; i < weeks.length; i += 1) weeks[i].volumeKg = roundTo(weeks[i].volumeKg, 2);
  return weeks;
}

/** Los `limit` récords personales más recientes (por ejercicio, variante y tipo). */
export function personalRecords(state, limit) {
  var max = Math.floor(Number(limit));
  if (!isFinite(max)) max = 5;
  if (max < 1) return [];
  try {
    var training = trainingOf(state);
    if (!training) return [];
    return computeRecords(training).slice(0, max);
  } catch (error) {
    return [];
  }
}

/* Biblioteca de ejercicios --------------------------------------------------------
 * Cada entrada define el ejercicio principal y sus sustitutos (`subs`). Los ids de
 * ejercicio y de sustituto se guardan en el registro: no deben cambiarse una vez publicados.
 *   noRecord  sin récords personales (calentamiento, movilidad, recuperación)
 *   legacy    ya no aparece en ninguna sesión; se conserva para leer registros antiguos
 * Los ejercicios con `ref` en un sustituto reutilizan la ficha de otra entrada (técnica,
 * motivo, unidad y rango), de modo que ofrecer más opciones no alarga ninguna sesión.
 */
var BASE = {
  sentadilla: {
    name: 'Sentadilla trasera',
    target: 'Cuádriceps · glúteo · tronco',
    why: 'Patrón bilateral de fuerza que entrena a la vez la extensión de rodilla y de cadera, la base de saltar, acelerar y aguantar un duelo. Permite subir la carga con precisión.',
    cues: ['Pies a la anchura de los hombros y puntas ligeramente hacia fuera.', 'Inhala, bloquea el tronco y baja con las rodillas alineadas con los pies.', 'Empuja el suelo para subir; evita que la cadera se adelante.'],
    subs: [
      sub('goblet', 'Sentadilla goblet', 'menos carga axial y más fácil de controlar.', { min: 8, max: 10 }),
      sub('prensa', 'Prensa de piernas', 'si la espalda o la técnica limitan.', { min: 8, max: 10 }),
      sub('bulgara', 'Sentadilla búlgara', 'más unilateral y con menos carga total.', { sided: true, min: 6, max: 8 }),
      sub('frontal', 'Sentadilla frontal', 'más cuádriceps y tronco más vertical; exige buena movilidad de muñeca y hombro.', { ref: 'sentadilla-frontal' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  rdl: {
    name: 'Peso muerto rumano',
    target: 'Isquios · glúteo · bisagra de cadera',
    why: 'Trabaja la bisagra de cadera y la fase excéntrica de los isquios, que frenan la pierna al final de cada zancada de sprint. Complementa el curl nórdico.',
    cues: ['Rodillas semiflexionadas y fijas; lleva la cadera hacia atrás.', 'Mantén la barra cerca de las piernas y la espalda neutra.', 'Baja hasta notar tensión en isquios, sin redondear la espalda.'],
    subs: [
      sub('empuje-cadera', 'Empuje de cadera', 'si la bisagra te cuesta o buscas menos demanda lumbar.', { min: 8, max: 10 }),
      sub('curl-femoral', 'Curl femoral', 'para trabajar los isquios flexionando la rodilla.', { min: 8, max: 12 }),
      sub('rdl-una-pierna', 'Peso muerto a una pierna', 'más equilibrio y control unilateral.', { sided: true }),
      sub('sumo', 'Peso muerto sumo', 'piernas abiertas: recorrido más corto y más trabajo de aductores y glúteo.', { ref: 'peso-muerto-sumo' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  bench: {
    name: 'Press banca',
    target: 'Pecho · tríceps · hombro',
    why: 'Fuerza de empuje para proteger el balón, sostener duelos y mantener un hombro fuerte. Controla la bajada y usa un rango sin dolor.',
    cues: ['Escápulas retraídas y pies firmes en el suelo.', 'Baja la barra al esternón con los codos a unos 45 grados.', 'Empuja sin rebotar; muñecas alineadas con los antebrazos.'],
    subs: [
      sub('flexiones', 'Flexiones', 'sin material y con la dificultad fácil de regular.', { weighted: false, min: 8, max: 12 }),
      sub('landmine', 'Press landmine', 'trayectoria más amable para el hombro.'),
      sub('mancuernas', 'Press con mancuernas', 'más rango y control bilateral.'),
      sub('militar', 'Press militar', 'empuje vertical en lugar de horizontal; usa un rango sin dolor.', { ref: 'press-militar' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  row: {
    name: 'Remo con mancuerna',
    target: 'Dorsal · romboides · bíceps',
    why: 'Equilibra el volumen de empuje, mejora la estabilidad escapular y ayuda a proteger el balón en los duelos. Un dorsal fuerte también sostiene la postura al correr.',
    cues: ['Tira con el codo hacia la cadera, no con la mano.', 'Evita encoger el hombro; mantén el cuello largo.', 'Controla dos segundos la vuelta.'],
    subs: [
      sub('dominadas-asistidas', 'Dominadas asistidas', 'si tienes acceso a banda o máquina. Se anotan las repeticiones, no la asistencia.', { weighted: false, min: 5, max: 8 }),
      sub('remo-invertido', 'Remo invertido', 'con el peso corporal y una barra baja.', { weighted: false, min: 8, max: 12 }),
      sub('remo-polea', 'Remo en polea', 'más estable si la espalda se cansa.'),
      sub('barra', 'Remo con barra', 'bilateral y con más carga; exige mantener la espalda neutra.', { ref: 'remo-barra' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  bulgara: {
    name: 'Sentadilla búlgara',
    target: 'Cuádriceps · glúteo · estabilidad',
    why: 'Fuerza unilateral con demandas de equilibrio y control de rodilla. Útil para cambios de dirección y para reducir diferencias entre piernas.',
    cues: ['Pie delantero firme; empeine trasero apoyado en un banco.', 'Baja vertical y deja que la rodilla delantera siga la punta del pie.', 'Tronco estable; no busques profundidad a costa de la rodilla.'],
    subs: [
      sub('subida-cajon', 'Subida al cajón', 'más sencilla de controlar.'),
      sub('split', 'Sentadilla split', 'menos equilibrio y buena progresión.'),
      sub('zancada-inversa', 'Zancada inversa', 'si la rodilla protesta en la búlgara.'),
      sub('caminando', 'Zancada caminando', 'encadena pasos y exige control en cada apoyo; necesita espacio libre.', { ref: 'zancada-caminando' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza',
    sided: true
  },
  nordic: {
    name: 'Curl nórdico',
    target: 'Isquios · fase excéntrica',
    why: 'Entrena la fase excéntrica de los isquios usando el cuerpo como carga. Los programas de prevención que lo incluyen se asociaron a menos lesiones de isquios en una revisión de varios deportes (van Dyk, 2019).',
    cues: ['Rodillas en el suelo, cadera extendida y tronco en línea.', 'Baja lo más despacio posible; frena con los isquios, no con la espalda.', 'Usa las manos o una banda para controlar la bajada si hace falta.'],
    subs: [
      sub('curl-excentrico', 'Curl femoral excéntrico', 'en máquina, con bajada de 3 segundos.', { weighted: true, min: 6, max: 8 }),
      sub('curl-deslizante', 'Curl deslizante', 'con toalla o disco, más fácil de regular.', { min: 8, max: 10 }),
      sub('nordic-isometrico', 'Isométrico nórdico', 'sin bajada completa, con menos agujetas. Se anota en segundos.', { unit: 'seg', min: 20, max: 30 })
    ],
    basis: 'van Dyk et al., 2019 · programas que incluyen el nórdico',
    weighted: false
  },
  gemelo: {
    name: 'Elevación de gemelos',
    target: 'Gemelos · tendón de Aquiles',
    why: 'Gemelos y sóleo absorben y devuelven energía en cada zancada. Tenerlos fuertes ayuda al tendón de Aquiles a tolerar la carga de la temporada.',
    cues: ['Sube lo máximo posible sin rebotar.', 'Baja lento hasta el estiramiento y controla dos o tres segundos.', 'Rodilla recta para el gemelo; sentado y con la rodilla doblada para el sóleo.'],
    subs: [
      sub('soleo', 'Sóleo sentado', 'para la porción profunda del tríceps sural.', { min: 12, max: 15 }),
      sub('gemelo-prensa', 'Gemelo en prensa', 'si necesitas más estabilidad.'),
      sub('gemelo-una-pierna', 'Gemelo a una pierna', 'para corregir diferencias.', { sided: true })
    ],
    basis: 'Práctica habitual de preparación física'
  },
  pallof: {
    name: 'Press Pallof',
    target: 'Core · anti-rotación',
    why: 'Entrena al tronco para mantenerse firme mientras algo intenta girarlo: así se transmite la fuerza entre cadera y hombros sin perder la posición en duelos y cambios de dirección.',
    cues: ['Pies firmes, cadera y hombros de frente.', 'Empuja la banda o la polea hacia delante y no dejes que el tronco gire.', 'Respira; no aguantes el aire durante toda la serie.'],
    subs: [
      sub('pallof-polea', 'Pallof en polea', 'más fácil de dosificar que con banda.'),
      sub('rotacion-banda', 'Rotación controlada con banda', 'si no tienes polea. Sin peso anotado.', { weighted: false }),
      sub('plancha-lateral', 'Plancha lateral', 'otra forma de evitar el giro del tronco. Se anota en segundos.', { unit: 'seg', weighted: false, min: 25, max: 35 }),
      sub('lenador', 'Leñador en polea', 'añade rotación cuando el Pallof ya es fácil; controla el giro.', { ref: 'lenador-polea' })
    ],
    basis: 'Práctica habitual de preparación física',
    sided: true
  },
  'dead-bug': {
    name: 'Dead bug',
    target: 'Core anterior · control lumbo-pélvico',
    why: 'Enseña a mantener la columna estable mientras mueves brazos y piernas, una base para correr y cambiar de dirección sin perder la posición.',
    cues: ['Espalda baja pegada al suelo y costillas abajo.', 'Mueve brazo y pierna contrarios despacio.', 'Si la espalda se arquea, reduce el recorrido.'],
    subs: [
      sub('dead-bug-talon', 'Dead bug con talón apoyado', 'versión más sencilla.'),
      sub('plancha-frontal', 'Plancha frontal', 'si prefieres un isométrico. Se anota en segundos.', { unit: 'seg', sided: false, min: 25, max: 35 }),
      sub('bird-dog', 'Bird dog', 'para coordinar extensión de cadera.', { min: 8, max: 8 })
    ],
    basis: 'Práctica habitual de preparación física',
    weighted: false,
    sided: true
  },
  copenhagen: {
    name: 'Copenhagen',
    target: 'Aductores · cadera',
    why: 'Fortalece los aductores de forma específica. Un programa basado en este ejercicio se asoció a menos problemas de ingle en equipos masculinos semiprofesionales (Harøy, 2019). Es exigente: se introduce de forma progresiva, empezando por la palanca corta.',
    cues: ['Cuerpo en línea y cadera elevada, con la pierna de arriba apoyada en el banco.', 'Empuja la pierna de arriba contra el banco para subir la cadera y no la dejes caer.', 'Si eres nuevo, empieza con la rodilla apoyada y la palanca corta.'],
    subs: [
      sub('copenhagen-corto', 'Copenhagen corto', 'rodilla apoyada, menos palanca.'),
      sub('aduccion-banda', 'Aducción con banda', 'más sencilla de regular.', { min: 10, max: 12 }),
      sub('aductores-maquina', 'Aductores en máquina', 'si necesitas una opción estable. Se anota el peso de la máquina.', { weighted: true, sided: false, min: 8, max: 12 })
    ],
    basis: 'Harøy et al., 2019 · programa de aductores basado en el Copenhagen',
    weighted: false,
    sided: true
  },
  'side-plank': {
    name: 'Plancha lateral',
    target: 'Oblicuos · glúteo medio',
    why: 'Trabaja la estabilidad lateral del tronco y la cadera. Útil para aguantar empujones y mantener la pelvis estable al correr.',
    cues: ['Codo bajo el hombro y cuerpo en línea.', 'Aprieta glúteo y eleva la cadera.', 'Si te duele el hombro, apoya la mano o reduce el tiempo.'],
    subs: [
      sub('plancha-lateral-rodilla', 'Plancha lateral con rodilla apoyada', 'menos palanca.'),
      sub('granjero', 'Paseo del granjero', 'carga lateral con más transferencia. Se anota en metros y con peso.', { unit: 'm', weighted: true, sided: false, min: 20, max: 30 }),
      sub('pallof', 'Pallof', 'anti-rotación de pie. Se anota en repeticiones.', { unit: 'reps', min: 10, max: 10 })
    ],
    basis: 'Práctica habitual de preparación física',
    weighted: false,
    unit: 'seg',
    sided: true
  },
  'bird-dog': {
    name: 'Bird dog',
    target: 'Core · extensión de cadera',
    why: 'Coordina tronco y cadera con control. Complemento sencillo para la estabilidad lumbar y la extensión de cadera.',
    cues: ['Manos bajo los hombros y rodillas bajo la cadera.', 'Extiende brazo y pierna contrarios sin girar la pelvis.', 'Pausa dos segundos arriba y vuelve lento.'],
    subs: [
      sub('dead-bug', 'Dead bug', 'si te cuesta mantener la pelvis estable.', { min: 8, max: 10 }),
      sub('plancha-hombro', 'Plancha con toque de hombro', 'más anti-rotación.', { sided: false, min: 10, max: 12 }),
      sub('extension-cuadrupedia', 'Extensión de cadera en cuadrupedia', 'solo pierna, más sencilla.', { min: 10, max: 12 })
    ],
    basis: 'Práctica habitual de preparación física',
    weighted: false,
    sided: true
  },
  farmer: {
    name: 'Paseo del granjero',
    target: 'Agarre · core · cadera',
    why: 'Caminar con carga exige agarre y un tronco estable, y con una sola mano añade trabajo lateral. Ayuda en los duelos y a mantener el tronco firme mientras te mueves.',
    cues: ['Hombros atrás, costillas abajo y pasos cortos.', 'No te inclines hacia la carga.', 'Si falla el agarre antes que el core, baja el peso o usa muñequeras.'],
    subs: [
      sub('maleta', 'Maleta a una mano', 'misma idea con menos distancia.', { sided: true, min: 10, max: 20 }),
      sub('granjero-mancuernas', 'Paseo con dos mancuernas', 'si el agarre es el límite.'),
      sub('plancha-lateral', 'Plancha lateral', 'sin desplazamiento. Se anota en segundos y sin peso.', { unit: 'seg', weighted: false, sided: true, min: 25, max: 35 })
    ],
    basis: 'Práctica habitual de preparación física',
    unit: 'm'
  },
  hollow: {
    name: 'Hollow hold',
    target: 'Recto abdominal · anti-extensión',
    why: 'Mantener la columna estable con el tronco en tensión trabaja la rigidez del core que se usa al correr y saltar.',
    cues: ['Espalda baja pegada al suelo.', 'Brazos y piernas extendidos según tu control.', 'Si aparece dolor lumbar, dobla las rodillas o reduce el tiempo.'],
    subs: [
      sub('hollow-rodillas', 'Hollow con rodillas dobladas', 'menos palanca.'),
      sub('plancha-frontal', 'Plancha frontal', 'isométrico más fácil de dosificar.'),
      sub('dead-bug', 'Dead bug', 'control dinámico sin tanta tensión. Se anota en repeticiones.', { unit: 'reps', sided: true, min: 8, max: 10 }),
      sub('rueda', 'Rueda abdominal', 'avanzado: solo si dominas la plancha y la lumbar no molesta.', { ref: 'rueda-abdominal' })
    ],
    basis: 'Práctica habitual de preparación física',
    weighted: false,
    unit: 'seg'
  },
  'hip-thrust': {
    name: 'Empuje de cadera',
    target: 'Glúteo · extensión de cadera',
    why: 'Aporta fuerza de extensión de cadera con poca carga en la columna. Útil para el sprint y para equilibrar el trabajo de isquios.',
    cues: ['Escápulas apoyadas en el banco y barbilla hacia el pecho.', 'Empuja con los talones y aprieta el glúteo arriba.', 'No arquees la espalda al bloquear.'],
    subs: [
      sub('puente-gluteo', 'Puente de glúteo', 'sin banco y con menos carga.', { weighted: false, min: 12, max: 15 }),
      sub('empuje-una-pierna', 'Empuje a una pierna', 'más unilateral.', { sided: true }),
      sub('rdl', 'Peso muerto rumano', 'si prefieres bisagra de pie.'),
      sub('swing', 'Swing con kettlebell', 'potencia de cadera con carga moderada; la técnica va primero.', { ref: 'swing-kettlebell' })
    ],
    basis: 'ACSM 2009 · progresión de fuerza'
  },
  'sl-rdl': {
    name: 'Peso muerto a una pierna',
    target: 'Isquios · glúteo · equilibrio',
    why: 'Versión unilateral de la bisagra: entrena isquios y control de cadera sobre una sola pierna, muy cerca del gesto de carrera.',
    cues: ['Pie de apoyo firme y rodilla blanda.', 'Cadera atrás, tronco largo y pierna libre acompañando.', 'Mantén la pelvis nivelada; no abras la cadera.'],
    subs: [
      sub('rdl-bilateral', 'Peso muerto rumano bilateral', 'si el equilibrio limita.', { sided: false, min: 8, max: 10 }),
      sub('curl-una-pierna', 'Curl femoral a una pierna', 'con apoyo.', { min: 8, max: 10 }),
      sub('bird-dog-peso', 'Bird dog con peso', 'más control y menos carga.', { min: 8, max: 10 })
    ],
    basis: 'ACSM 2009 · progresión de fuerza',
    sided: true
  },
  'calf-iso': {
    name: 'Isométrico de gemelo',
    target: 'Gemelo · tendón de Aquiles',
    why: 'Isométrico de bajo coste para activar el tríceps sural sin generar fatiga. Útil antes de entrenar o competir.',
    cues: ['Sube a la punta de los pies y mantén.', 'Alinea tobillo, rodilla y cadera.', 'Respira; no aguantes la respiración.'],
    subs: [
      sub('iso-prensa', 'Isométrico en prensa', 'con tobillo estable.', { weighted: true }),
      sub('talones-lentos', 'Elevación lenta de talones', 'si prefieres movimiento. Se anota en repeticiones.', { unit: 'reps', min: 10, max: 12 })
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    unit: 'seg',
    noRecord: true
  },
  'nordic-iso': {
    name: 'Isométrico nórdico',
    target: 'Isquios · activación',
    why: 'Activa isquios con poco daño muscular. Ya no forma parte de ninguna sesión (la activación usa el isométrico de isquios); se conserva para leer registros antiguos.',
    cues: ['Rodillas apoyadas y tronco inclinado.', 'Aprieta isquios y mantén la cadera extendida.', 'Baja la intensidad si aparece calambre.'],
    subs: [
      sub('puente-iso', 'Puente isométrico a una pierna', 'más fácil de regular.', { sided: true }),
      sub('curl-iso-maquina', 'Curl isométrico en máquina', 'con carga estable.', { weighted: true })
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    unit: 'seg',
    legacy: true,
    noRecord: true
  },
  'band-walk': {
    name: 'Paseo lateral con banda',
    target: 'Glúteo medio · cadera',
    why: 'Activa el glúteo medio y prepara la cadera para los cambios de dirección y la estabilidad de rodilla.',
    cues: ['Banda por encima de las rodillas o en los tobillos.', 'Pasos laterales sin arrastrar; rodillas alineadas.', 'Tronco alto y abdomen suave activo.'],
    subs: [
      sub('monster-walk', 'Monster walk', 'si la banda se sube a los muslos.', { sided: false }),
      sub('abduccion-polea', 'Abducción en polea', 'más carga controlada. Se anota en repeticiones.', { unit: 'reps', weighted: true, min: 10, max: 12 }),
      sub('puente-banda', 'Puente con banda', 'sin desplazamiento. Se anota en repeticiones.', { unit: 'reps', sided: false, min: 10, max: 15 })
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    unit: 'pasos',
    sided: true,
    noRecord: true
  },
  'glute-bridge': {
    name: 'Puente de glúteo',
    target: 'Glúteo · core',
    why: 'Activa glúteo y extensión de cadera con baja demanda. Ideal como preparación o trabajo de mantenimiento.',
    cues: ['Talones cerca del glúteo.', 'Empuja el suelo y aprieta el glúteo arriba.', 'Costillas abajo; no arquees la lumbar.'],
    subs: [
      sub('empuje-cadera', 'Empuje de cadera', 'si tienes banco y quieres más carga.', { weighted: true, min: 8, max: 10 }),
      sub('puente-una-pierna', 'Puente a una pierna', 'más unilateral.', { sided: true, min: 8, max: 10 }),
      sub('bird-dog', 'Bird dog', 'control de cadera sin carga.', { sided: true, min: 8, max: 8 })
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    noRecord: true
  },
  'leg-swing': {
    name: 'Balanceo de pierna',
    target: 'Cadera · movilidad dinámica',
    why: 'Prepara la cadera para el rango de sprint sin estiramientos estáticos largos antes de competir.',
    cues: ['Apóyate y mantén el tronco estable.', 'Balanceo controlado y sin dolor.', 'Aumenta el rango poco a poco.'],
    subs: [
      sub('balanceo-frontal', 'Balanceo frontal', 'otro plano de cadera.'),
      sub('circulos-cadera', 'Círculos de cadera', 'movilidad más global.'),
      sub('movilidad-9090', 'Movilidad 90/90', 'con más control.', { min: 6, max: 8 })
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    sided: true,
    noRecord: true
  },
  'a-skip': {
    name: 'A-skip',
    target: 'Coordinación · cadera · tobillo',
    why: 'Ejercicio de carrera que activa tobillo, rodilla y cadera y prepara el patrón de sprint.',
    cues: ['Rodilla arriba y pie activo.', 'Apoya el pie justo debajo de la cadera.', 'Ritmo rápido y ligero; no busques una zancada larga.'],
    subs: [
      sub('skipping', 'Skipping', 'más fácil y con menos coordinación.'),
      sub('talones-gluteo', 'Talones al glúteo', 'para activar isquios en carrera.'),
      sub('marcha-rapida', 'Marcha rápida', 'si todavía no controlas el patrón.')
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    unit: 'm',
    noRecord: true
  },
  pogo: {
    name: 'Pogo',
    target: 'Tobillo · reactividad',
    why: 'Saltos pequeños y rígidos que preparan el tendón de Aquiles y la reactividad del tobillo.',
    cues: ['Rodillas casi rectas y rebote en el antepié.', 'Contactos rápidos y silenciosos.', 'Baja la altura si notas molestia.'],
    subs: [
      sub('saltos-sitio', 'Saltos en el sitio', 'con más flexión de rodilla.'),
      sub('skipping-bajo', 'Skipping bajo', 'sin impacto.'),
      sub('talones-rapidos', 'Elevación rápida de talones', 'sin saltar.')
    ],
    basis: 'Práctica habitual de calentamiento',
    weighted: false,
    noRecord: true
  },
  'hip-flexor': {
    name: 'Estiramiento de psoas',
    target: 'Flexor de cadera',
    why: 'La cadera pasa muchas horas flexionada. Recuperar extensión ayuda a correr sin compensar con la lumbar.',
    cues: ['Rodilla trasera apoyada y pelvis neutra.', 'Avanza la cadera sin arquear la espalda.', 'Respira y mantén una tensión suave, sin dolor.'],
    subs: [
      sub('psoas-pared', 'Estiramiento en pared', 'si el suelo incomoda.'),
      sub('movilidad-9090', 'Movilidad 90/90', 'si prefieres dinámico. Se anota en repeticiones.', { unit: 'reps', min: 6, max: 8 })
    ],
    basis: 'Práctica habitual de movilidad',
    weighted: false,
    unit: 'seg',
    sided: true,
    noRecord: true
  },
  'adductor-rockback': {
    name: 'Rockback de aductores',
    target: 'Aductores · cadera',
    why: 'Movilidad suave para la cara interna de la cadera, útil después de días de campo con muchos cambios de dirección.',
    cues: ['Rodillas apoyadas y pies abiertos.', 'Lleva la cadera atrás manteniendo la espalda larga.', 'No fuerces el rango ni rebotes.'],
    subs: [
      sub('mariposa', 'Mariposa sentado', 'más pasiva. Se anota en segundos.', { unit: 'seg', sided: false, min: 30, max: 45 }),
      sub('aductor-lateral', 'Estiramiento lateral de aductores', 'de pie, con una pierna estirada hacia un lado. Se anota en segundos.', { unit: 'seg', min: 20, max: 30 })
    ],
    basis: 'Práctica habitual de movilidad',
    weighted: false,
    sided: true,
    noRecord: true
  },
  'cat-cow': {
    name: 'Gato-camello',
    target: 'Columna · movilidad',
    why: 'Movilidad suave de columna para recuperar sensación de movimiento y reducir la rigidez percibida.',
    cues: ['Manos bajo los hombros y rodillas bajo la cadera.', 'Alterna redondeo y extensión sin forzar.', 'Coordina con la respiración.'],
    subs: [
      sub('cuadrupedia', 'Movilidad en cuadrupedia', 'círculos suaves.'),
      sub('rotacion-toracica', 'Rotación torácica', 'si buscas más rotación.', { sided: true })
    ],
    basis: 'Práctica habitual de movilidad',
    weighted: false,
    noRecord: true
  },
  thoracic: {
    name: 'Rotación torácica',
    target: 'Columna dorsal · rotación',
    why: 'Recuperar rotación torácica ayuda a que la cadera y el hombro no compensen durante el gesto deportivo.',
    cues: ['Manos bajo los hombros y rodillas bajo la cadera.', 'Abre el codo hacia el techo sin mover la pelvis.', 'Respira al final del rango y vuelve lento.'],
    subs: [
      sub('rotacion-sentado', 'Rotación sentado', 'si el suelo incomoda.'),
      sub('gato-camello', 'Gato-camello', 'movilidad más global.', { sided: false, min: 8, max: 10 })
    ],
    basis: 'Práctica habitual de movilidad',
    weighted: false,
    sided: true,
    noRecord: true
  },
  breathing: {
    name: 'Respiración 90/90',
    target: 'Diafragma · control',
    why: 'Respirar lento en una posición cómoda favorece la relajación después de entrenar o competir.',
    cues: ['Tumbado, con las piernas a 90° sobre una pared o una silla.', 'Inhala por la nariz y exhala largo, sin forzar.', 'Costillas abajo; cuello y mandíbula relajados.'],
    subs: [
      sub('respiracion-sentado', 'Respiración sentado', 'si no puedes tumbarte con los pies elevados.'),
      sub('respiracion-pelota', 'Respiración con pelota', 'apoyando la espalda.')
    ],
    basis: 'Práctica habitual de recuperación',
    weighted: false,
    unit: 'min',
    noRecord: true
  },
  bike: {
    name: 'Bici estática suave',
    target: 'Aeróbico de recuperación',
    why: 'Rodaje cómodo para mover el cuerpo sin añadir fatiga. Mantén una intensidad en la que puedas conversar.',
    cues: ['Cadencia cómoda y resistencia baja.', 'Espalda relajada y hombros bajos.', 'Si no puedes hablar, baja el ritmo.'],
    subs: [
      sub('caminata', 'Caminata', 'sin material.'),
      sub('eliptica', 'Elíptica suave', 'si la prefieres.')
    ],
    basis: 'Práctica habitual de recuperación',
    weighted: false,
    unit: 'min',
    noRecord: true
  },
  walk: {
    name: 'Caminata',
    target: 'Recuperación activa',
    why: 'Caminar facilita el movimiento y reduce la rigidez percibida sin coste de recuperación.',
    cues: ['Ritmo cómodo y postura alta.', 'Respira por la nariz si puedes.', 'No busques pasos rápidos ni fatiga.'],
    subs: [
      sub('bici-suave', 'Bici suave', 'si prefieres cero impacto.'),
      sub('movilidad-suave', 'Movilidad suave', 'si el día es de descanso.')
    ],
    basis: 'Práctica habitual de recuperación',
    weighted: false,
    unit: 'min',
    noRecord: true
  },
  'calf-stretch': {
    name: 'Estiramiento de gemelo',
    target: 'Gemelo · tobillo',
    why: 'Mantener el rango de tobillo ayuda a que la zancada y la sentadilla no pierdan profundidad.',
    cues: ['Manos a la pared y pierna trasera estirada.', 'Talón al suelo y rodilla trasera recta.', 'Tensión suave, sin rebotes ni dolor.'],
    subs: [
      sub('gemelo-escalon', 'Estiramiento en escalón', 'más control del rango.'),
      sub('tobillo-pared', 'Movilidad de tobillo en pared', 'dinámico y suave. Se anota en repeticiones.', { unit: 'reps', min: 8, max: 10 })
    ],
    basis: 'Práctica habitual de movilidad',
    weighted: false,
    unit: 'seg',
    sided: true,
    noRecord: true
  },
  'hamstring-iso': {
    name: 'Isométrico de isquios',
    target: 'Isquios · activación suave',
    why: 'Activa los isquios con una tensión moderada y sin movimiento, así que apenas genera agujetas. Sirve en recuperación, activación o antes de competir.',
    cues: ['Talón clavado en el suelo con la rodilla semiflexionada.', 'Aprieta los isquios sin mover la cadera.', 'Respira y mantén una tensión moderada, sin llegar al esfuerzo máximo.'],
    subs: [
      sub('puente-isometrico', 'Puente isométrico', 'con la cadera elevada.'),
      sub('isometrico-sentado', 'Isométrico de isquios sentado', 'talón contra el suelo, sin tumbarte.')
    ],
    basis: 'Práctica habitual de activación',
    weighted: false,
    unit: 'seg',
    noRecord: true
  },
  'adductor-squeeze': {
    name: 'Apretón de aductores',
    target: 'Aductores · activación suave',
    why: 'Isométrico suave que despierta la cara interna de la cadera con muy poca fatiga. Sirve antes de entrenar o competir; no sustituye al trabajo de fuerza de aductores.',
    cues: ['Tumbado, con las rodillas flexionadas y un balón o una almohada entre ellas.', 'Aprieta con una intensidad moderada, sin que la pelvis se mueva.', 'Mantén respirando con normalidad y suelta sin brusquedad.'],
    subs: [
      sub('squeeze-sentado', 'Apretón de aductores sentado', 'en una silla, si no quieres tumbarte.')
    ],
    basis: 'Práctica habitual de activación',
    weighted: false,
    unit: 'seg',
    noRecord: true
  },
  'sentadilla-frontal': {
    name: 'Sentadilla frontal',
    target: 'Cuádriceps · tronco · extensión de rodilla',
    why: 'Con la barra por delante, el tronco se mantiene más vertical y el cuádriceps trabaja más que en la sentadilla trasera. Pide más movilidad de muñeca y hombro.',
    cues: ['Barra sobre los deltoides y codos altos; agarre relajado.', 'Tronco vertical y rodillas siguiendo la punta del pie.', 'Baja hasta donde puedas mantener los codos arriba; sube sin perder la posición.'],
    subs: [],
    basis: 'ACSM 2009 · progresión de fuerza',
    weighted: true,
    unit: 'reps',
    repMin: 6,
    repMax: 8,
    load: 'RPE 7–8 · 2–3 RIR',
    restSec: 150,
    note: 'Si te cuesta el agarre, cruza los brazos o usa una mancuerna.'
  },
  'peso-muerto-sumo': {
    name: 'Peso muerto sumo',
    target: 'Glúteo · isquios · aductores',
    why: 'Bisagra con las piernas abiertas: el recorrido es más corto y suma trabajo de aductores y glúteo respecto al peso muerto rumano.',
    cues: ['Pies anchos, puntas hacia fuera y rodillas siguiendo esa dirección.', 'Barra pegada a las piernas; pecho alto antes de tirar.', 'Empuja el suelo y bloquea la cadera sin hiperextender.'],
    subs: [],
    basis: 'ACSM 2009 · progresión de fuerza',
    weighted: true,
    unit: 'reps',
    repMin: 5,
    repMax: 6,
    load: 'RPE 7–8 · 2–3 RIR',
    restSec: 180,
    note: 'Empieza con una carga que te deje dos repeticiones en reserva; la técnica manda sobre el peso.'
  },
  'zancada-caminando': {
    name: 'Zancada caminando',
    target: 'Cuádriceps · glúteo · control unilateral',
    why: 'Encadena pasos y exige estabilidad en cada apoyo. Suma trabajo unilateral y control de rodilla con menos demanda de equilibrio que la sentadilla búlgara.',
    cues: ['Paso largo y tronco alto; el talón delantero apoya primero.', 'Rodilla delantera sobre el pie y trasera hacia el suelo sin rebotar.', 'Empuja con la pierna de atrás para dar el siguiente paso.'],
    subs: [],
    basis: 'ACSM 2009 · progresión de fuerza',
    weighted: true,
    unit: 'reps',
    repMin: 8,
    repMax: 10,
    load: 'RPE 7 · por lado',
    restSec: 90,
    sided: true,
    note: 'Cuenta las repeticiones de una pierna y empieza siempre por la más débil.'
  },
  'remo-barra': {
    name: 'Remo con barra',
    target: 'Dorsal · romboides · bíceps',
    why: 'Versión bilateral del remo: permite más carga y exige sostener la espalda neutra mientras tiras. Un dorsal fuerte ayuda a proteger el balón y a mantener la postura al correr.',
    cues: ['Bisagra ligera: cadera atrás y espalda neutra.', 'Tira con los codos hacia la cadera sin encoger el hombro.', 'Baja la barra controlando dos segundos.'],
    subs: [],
    basis: 'ACSM 2009 · progresión de fuerza',
    weighted: true,
    unit: 'reps',
    repMin: 8,
    repMax: 10,
    load: 'RPE 7',
    restSec: 120,
    note: 'Si notas la lumbar, apoya el pecho en un banco inclinado o baja la carga.'
  },
  'press-militar': {
    name: 'Press militar',
    target: 'Hombro · tríceps · tronco',
    why: 'Empuje por encima de la cabeza para mantener un hombro fuerte y estable. También entrena al tronco para transmitir la fuerza de las piernas a los brazos.',
    cues: ['Barra sobre la parte alta del pecho y muñecas alineadas.', 'Aprieta glúteo y abdomen; no arquees la lumbar.', 'Empuja la barra hacia arriba y mete la cabeza cuando pase.'],
    subs: [],
    basis: 'ACSM 2009 · progresión de fuerza',
    weighted: true,
    unit: 'reps',
    repMin: 6,
    repMax: 8,
    load: 'RPE 7',
    restSec: 120,
    note: 'Si el hombro molesta, usa un rango sin dolor y baja la carga.'
  },
  'face-pull': {
    name: 'Face pull',
    target: 'Deltoides posterior · escápulas · rotadores externos',
    why: 'Refuerza la parte de atrás del hombro y la rotación externa, que suelen quedarse cortas frente al volumen de empuje. Ayuda a mantener el hombro sano durante la temporada.',
    cues: ['Polea a la altura de la cara y cuerda con agarre neutro.', 'Tira hacia la frente separando las manos y juntando las escápulas.', 'Codos altos; vuelve lento sin perder la postura.'],
    subs: [
      sub('face-pull-banda', 'Face pull con banda', 'si no tienes polea.', { weighted: false, min: 12, max: 15 }),
      sub('face-pull-pajaro', 'Pájaro con mancuernas', 'más fácil de regular si entrenas en casa.', { min: 10, max: 12 }),
      sub('face-pull-rotacion', 'Rotación externa con banda', 'trabajo más analítico de rotadores.', { weighted: false, min: 12, max: 15 })
    ],
    basis: 'Práctica habitual de preparación física',
    weighted: true,
    unit: 'reps',
    repMin: 12,
    repMax: 15,
    load: 'RPE 6–7 · ligero',
    restSec: 60,
    note: 'Es un ejercicio de calidad: si el peso te obliga a encoger el hombro, baja la carga.'
  },
  'swing-kettlebell': {
    name: 'Swing con kettlebell',
    target: 'Glúteo · isquios · potencia de cadera',
    why: 'Bisagra explosiva que entrena la extensión rápida de cadera. Es potencia con carga moderada, no un ejercicio de fuerza máxima.',
    cues: ['Bisagra de cadera; la pesa sube por el impulso, no por los brazos.', 'Cadera hacia atrás y pecho alto; no conviertas el swing en una sentadilla.', 'Bloquea el glúteo arriba y deja que la pesa vuelva entre las piernas.'],
    subs: [],
    basis: 'Práctica habitual de preparación física',
    weighted: true,
    unit: 'reps',
    repMin: 10,
    repMax: 12,
    load: 'Peso moderado · técnica primero',
    restSec: 90,
    note: 'Para si pierdes el control de la cadera o la espalda se redondea.'
  },
  'rueda-abdominal': {
    name: 'Rueda abdominal',
    target: 'Core anterior · anti-extensión',
    why: 'Anti-extensión exigente: enseña a mantener la columna estable mientras los brazos se alejan del cuerpo.',
    cues: ['Rodillas apoyadas y pelvis en retroversión antes de avanzar.', 'Avanza solo hasta donde puedas mantener la lumbar sin arquearse.', 'Vuelve tirando con el abdomen, no con la espalda.'],
    subs: [],
    basis: 'Práctica habitual de preparación física',
    weighted: false,
    unit: 'reps',
    repMin: 6,
    repMax: 10,
    load: 'Control · sin fallo lumbar',
    restSec: 60,
    note: 'Si la lumbar se arquea, acorta el recorrido; si aun así molesta, haz la plancha frontal.'
  },
  'lenador-polea': {
    name: 'Leñador en polea',
    target: 'Core · rotación · oblicuos',
    why: 'Rotación con resistencia constante para entrenar la transferencia de fuerza entre cadera y hombros, presente en el golpeo y en los giros para proteger el balón.',
    cues: ['Polea alta o media y pies firmes; cadera y hombros acompañan el giro.', 'Tira en diagonal sin bloquear la respiración.', 'Controla la vuelta; no dejes que la polea te arrastre.'],
    subs: [],
    basis: 'Práctica habitual de preparación física',
    weighted: true,
    unit: 'reps',
    repMin: 8,
    repMax: 10,
    load: 'Carga ligera · control',
    restSec: 60,
    sided: true,
    note: 'Anota un lado y repite las mismas repeticiones con el otro.'
  }
};

/**
 * Sustituto de un ejercicio. Hereda unidad, carga, lado y rango del ejercicio
 * principal salvo que se indique lo contrario. El id es estable: se guarda en
 * el registro, así que no debe cambiarse una vez publicado.
 * opts: { unit, weighted, sided, min, max, ref }
 *   ref  id de otra entrada de BASE: aporta técnica, motivo, unidad, carga y rango propios.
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
    var source = null;
    if (item.ref) {
      source = BASE[item.ref];
      if (!source) throw new Error('Referencia desconocida en ' + exercise.id + ': ' + item.ref);
    }
    var unit = item.unit !== undefined ? item.unit : source ? source.unit : exercise.unit;
    var weighted = item.weighted !== undefined ? item.weighted : source ? source.weighted : exercise.weighted;
    var sided = item.sided !== undefined ? item.sided : source ? Boolean(source.sided) : exercise.sided;
    var repMin = item.min !== undefined ? item.min : source ? source.repMin : exercise.repMin;
    var repMax = item.max !== undefined ? item.max : source ? source.repMax : exercise.repMax;
    // Si cambia la unidad y no se indica rango, el del ejercicio principal no tiene sentido.
    if (!source && item.unit !== undefined && item.unit !== exercise.unit && item.min === undefined) {
      throw new Error('Falta el rango de la variante ' + item.id + ' de ' + exercise.id);
    }
    list.push({
      key: item.id,
      name: item.n,
      description: item.d,
      unit: unit,
      weighted: weighted,
      sided: sided,
      repMin: repMin,
      repMax: repMax !== undefined ? repMax : repMin,
      cues: source ? source.cues : undefined,
      why: source ? source.why : undefined,
      basis: source ? source.basis : undefined,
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

/* Sesiones --------------------------------------------------------------------
 * duration es la duración orientativa de la sesión completa (calentamiento incluido);
 * la prueba de tests/training.test.mjs comprueba que coincide con estimateMinutes.
 * Las sesiones de activación y de partido no incluyen Copenhagen ni nórdicos: son
 * ejercicios de fuerza que generan agujetas y no deben hacerse justo antes de competir.
 */
var DAYS = {
  strength: {
    label: 'Fuerza global',
    eyebrow: 'Día de fuerza',
    intro: 'Fuerza de piernas, empuje y tracción, con prehab de isquios y gemelos. Es la sesión principal de la semana: unos 60 minutos, con cuatro ejercicios básicos y cuatro complementarios.',
    duration: '55–60 min',
    intensity: 'RPE 7–8',
    warmupTitle: 'Calentamiento progresivo',
    warmupDuration: '10 min',
    warmup: [
      w('Bici, remo o cuerda', '4 min', 'Ritmo suave; deberías poder hablar.'),
      w('Movilidad 90/90', '6 por lado', 'Abre la cadera con respiración, sin forzar.'),
      w('Puente de glúteo', '2 × 10', 'Activa el glúteo; costillas abajo.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Rodillas alineadas y pasos controlados.'),
      w('Band pull-apart', '2 × 12', 'Escápulas atrás, cuello largo.')
    ],
    ramp: 'Antes de la sentadilla haz 2–3 series de aproximación (barra, 50 %, 70 %). No cuentan como series de trabajo.',
    exercises: [
      p('sentadilla', { group: 'Fuerza base', sets: 3, repMin: 5, repMax: 6, load: 'RPE 7–8 · 2–3 RIR', restSec: 150 }),
      p('rdl', { group: 'Fuerza base', sets: 3, repMin: 6, repMax: 8, load: 'RPE 7 · 3 RIR', restSec: 120 }),
      p('bench', { group: 'Fuerza base', sets: 3, repMin: 6, repMax: 8, load: 'RPE 7–8', restSec: 120 }),
      p('row', { group: 'Fuerza base', sets: 3, repMin: 8, repMax: 10, load: 'RPE 7', restSec: 90 }),
      p('bulgara', { group: 'Unilateral y prehab', sets: 2, repMin: 8, repMax: 8, load: 'RPE 7 · por lado', restSec: 75, ret: 'opt', note: 'Anota las repeticiones por lado y empieza por la pierna más débil.' }),
      p('nordic', { group: 'Unilateral y prehab', sets: 2, repMin: 5, repMax: 6, load: 'Excéntrico controlado', restSec: 90, ret: 'opt', retReps: [3, 4], retNote: 'Tras una pausa larga genera mucha agujeta: haz 3–4 repeticiones con ayuda de las manos o de una banda.', note: 'Si no controlas la bajada, usa una banda o baja a 3–4 repeticiones.' }),
      p('gemelo', { group: 'Unilateral y prehab', sets: 2, repMin: 10, repMax: 12, load: 'RPE 8', restSec: 60, ret: 'opt' }),
      p('face-pull', { group: 'Hombro y escápulas', sets: 2, repMin: 12, repMax: 15, load: 'RPE 6–7 · ligero', restSec: 45, ret: 'opt' })
    ],
    finish: ['Respiración 90/90 durante 2 minutos.', 'Estiramiento suave de psoas, 30 segundos por lado.', 'Anota cómo has terminado; si las últimas series pierden técnica, la próxima vez baja un poco la carga.'],
    coach: ['Si hay partido en menos de 48 h, quita la última serie de sentadilla y peso muerto y omite el curl nórdico: genera agujetas.', 'Deja 2–3 repeticiones en reserva: no busques el fallo.', 'En los unilaterales, empieza siempre por la pierna más débil.']
  },
  core: {
    label: 'Core y estabilidad',
    eyebrow: 'Día de core',
    intro: 'Estabilidad del tronco, aductores y control de cadera. Trabajo de calidad, sin convertir el core en un circuito de fatiga.',
    duration: '45–55 min',
    intensity: 'RPE 6–7',
    warmupTitle: 'Preparación de tronco y cadera',
    warmupDuration: '7 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Baja el tono y siente las costillas.'),
      w('Gato-camello', '8 repeticiones', 'Movilidad suave de columna.'),
      w('Puente de glúteo', '2 × 10', 'Activa el glúteo sin arquear la lumbar.'),
      w('Dead bug lento', '2 × 6 por lado', 'Aprende la posición antes de cargar.'),
      w('Movilidad de tobillo en pared', '10 por lado', 'Rodilla hacia la pared sin levantar el talón.')
    ],
    exercises: [
      p('pallof', { group: 'Estabilidad y control', sets: 3, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 60, note: '10 repeticiones por lado; cambia de lado entre series si lo necesitas.' }),
      p('dead-bug', { group: 'Estabilidad y control', sets: 3, repMin: 8, repMax: 10, load: 'Control · sin fallo', restSec: 60 }),
      p('copenhagen', { group: 'Estabilidad y control', sets: 3, repMin: 6, repMax: 8, load: 'Palanca corta si eres nuevo', restSec: 90, ret: 'opt', retReps: [5, 6], retNote: 'Tras una pausa larga, empieza con la rodilla apoyada y la palanca corta.', note: 'Anota las repeticiones por lado; empieza con la rodilla apoyada.' }),
      p('side-plank', { group: 'Estabilidad y control', sets: 3, repMin: 25, repMax: 35, load: 'Por lado · sin dolor', restSec: 45 }),
      p('bird-dog', { group: 'Estabilidad y control', sets: 2, repMin: 8, repMax: 8, load: 'Pausa de 2 s', restSec: 45 }),
      p('farmer', { group: 'Carga y cierre', sets: 3, repMin: 20, repMax: 30, load: 'Carga moderada · por mano', restSec: 90, ret: 'opt', note: 'Distancia por mano; si el agarre falla, baja el peso.' }),
      p('hollow', { group: 'Carga y cierre', sets: 3, repMin: 25, repMax: 35, load: 'Control lumbar', restSec: 60, ret: 'opt' })
    ],
    finish: ['Respiración 90/90 durante 2 minutos.', 'Estiramiento suave de aductores, sin rebotes.', 'Si mañana hay partido, termina sin fatiga y prioriza la calidad.'],
    coach: ['Calidad antes que cantidad: si pierdes la posición, termina la serie.', 'El Copenhagen se progresa desde la palanca corta; no empieces por la versión completa. Si hay partido en menos de 48 h, omítelo.', 'No conviertas el core en un circuito de fatiga antes del partido.']
  },
  football: {
    label: 'Día de fútbol',
    eyebrow: 'Complemento de campo',
    intro: 'Complemento corto para un día de campo: cadera, isquios y aductores sin añadir fatiga innecesaria. Hazlo después del entrenamiento de campo.',
    duration: '40–45 min',
    intensity: 'RPE 6–7',
    warmupTitle: 'Calentamiento corto',
    warmupDuration: '8 min',
    warmup: [
      w('Bici suave', '4 min', 'Sube las pulsaciones sin fatigar.'),
      w('Movilidad 90/90', '6 por lado', 'Cadera disponible para el campo.'),
      w('Puente de glúteo', '2 × 10', 'Activa el glúteo antes de cargar.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Glúteo medio y control de rodilla.'),
      w('Balanceo de pierna', '2 × 10 por lado', 'Rango de sprint sin dolor.')
    ],
    ramp: 'En el empuje de cadera, haz 2 series de aproximación al 50 % y 70 %. En el peso muerto a una pierna, empieza con poco peso.',
    exercises: [
      p('hip-thrust', { group: 'Bloque complementario', sets: 3, repMin: 8, repMax: 10, load: 'RPE 7', restSec: 120 }),
      p('sl-rdl', { group: 'Bloque complementario', sets: 2, repMin: 8, repMax: 8, load: 'RPE 6–7 · por lado', restSec: 90, note: 'Empieza por la pierna más débil.' }),
      p('copenhagen', { group: 'Bloque complementario', sets: 2, repMin: 8, repMax: 8, load: 'Por lado · palanca corta', restSec: 75, ret: 'opt', retReps: [5, 6], retNote: 'Tras una pausa larga, empieza con la rodilla apoyada y la palanca corta.', note: 'Si compites en menos de 48 h, omite este ejercicio: genera agujetas.' }),
      p('nordic', { group: 'Bloque complementario', sets: 2, repMin: 5, repMax: 6, load: 'Excéntrico controlado', restSec: 120, ret: 'opt', retReps: [3, 4], retNote: 'Tras una pausa larga genera mucha agujeta: haz 3–4 repeticiones con ayuda de las manos o de una banda.', note: 'Si compites en menos de 48 h, omite este ejercicio: genera agujetas.' }),
      p('gemelo', { group: 'Bloque complementario', sets: 2, repMin: 12, repMax: 15, load: 'RPE 8', restSec: 60 }),
      p('pallof', { group: 'Bloque complementario', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 45, ret: 'opt' })
    ],
    finish: ['Movilidad suave de cadera y tobillo, 2 minutos.', 'Respiración 90/90 durante 2 minutos.', 'Hidrátate y prioriza la cena; no añadas trabajo extra.'],
    coach: ['Si el gimnasio te toca antes del campo, haz mejor la sesión de activación.', 'Si compites en menos de 48 h, omite el curl nórdico y el Copenhagen, y haz solo el resto. Si notas dolor en isquios o ingle, omítelos también.', 'Anota las cargas para mantener la fuerza durante la temporada.']
  },
  match: {
    label: 'Día de partido',
    eyebrow: 'Activación pre-partido',
    intro: 'Activación específica para competir. Nada nuevo, nada fatigante: termina preparado, no cansado.',
    duration: '25–30 min',
    intensity: 'RPE 3–5',
    transition: 20,
    pace: { rep: 2.5, min: 20 },
    warmupTitle: 'Calentamiento general',
    warmupDuration: '10 min',
    warmup: [
      w('Trote suave o bici', '5 min', 'Sube la temperatura sin buscar fatiga.'),
      w('Balanceo de pierna', '2 × 10 por lado', 'Rango de cadera controlado.'),
      w('Paseo lateral con banda', '2 × 8 pasos por lado', 'Activa el glúteo medio.'),
      w('Movilidad de tobillo', '10 por lado', 'Prepara el tobillo para el impacto.'),
      w('Skipping suave', '2 × 15 m', 'Coordinación sin intensidad máxima.')
    ],
    exercises: [
      p('glute-bridge', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Peso corporal', restSec: 30 }),
      p('band-walk', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Banda · por lado', restSec: 30 }),
      p('leg-swing', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 30 }),
      p('a-skip', { group: 'Activación', sets: 2, repMin: 20, repMax: 20, load: 'Ritmo cómodo', restSec: 30 }),
      p('pogo', { group: 'Activación', sets: 2, repMin: 10, repMax: 10, load: 'Contactos rápidos', restSec: 30 }),
      p('calf-iso', { group: 'Prehab suave', sets: 2, repMin: 30, repMax: 30, load: 'Isométrico suave', restSec: 30 }),
      p('hamstring-iso', { group: 'Prehab suave', sets: 2, repMin: 20, repMax: 20, load: 'Tensión moderada', restSec: 30 })
    ],
    finish: ['Respiración nasal durante 2 minutos.', 'Hidrátate y ve al campo sin añadir más trabajo.', 'Si algo duele, descártalo: hoy no se prueba nada nuevo.'],
    coach: ['Nada nuevo: solo movimientos que ya dominas.', 'Termina activado, no cansado. Sin nórdicos ni Copenhagen: son ejercicios de fuerza que generan agujetas.', 'Si aparece un dolor agudo, para y consulta.']
  },
  activation: {
    label: 'Activación',
    eyebrow: 'Antes de entrenar',
    intro: 'Rutina breve para antes de entrenar o competir. Activa tobillo, glúteo, aductores e isquios sin restar energía.',
    duration: '20–25 min',
    intensity: 'RPE 4–5',
    transition: 20,
    pace: { rep: 2.5, min: 20 },
    warmupTitle: 'Puesta a punto',
    warmupDuration: '5 min',
    warmup: [
      w('Bici o cuerda', '3 min', 'Ritmo suave; si ya hiciste el calentamiento del equipo, sáltalo.'),
      w('Movilidad 90/90', '5 por lado', 'Cadera lista para el campo.'),
      w('Movilidad de tobillo', '10 por lado', 'Talón abajo y rodilla hacia la pared.')
    ],
    exercises: [
      p('band-walk', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Banda · por lado', restSec: 25 }),
      p('leg-swing', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Control · por lado', restSec: 25 }),
      p('a-skip', { group: 'Activación neuromuscular', sets: 2, repMin: 20, repMax: 20, load: 'Ritmo cómodo', restSec: 30 }),
      p('pogo', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Contactos rápidos', restSec: 25 }),
      p('glute-bridge', { group: 'Activación neuromuscular', sets: 2, repMin: 10, repMax: 10, load: 'Peso corporal', restSec: 25 }),
      p('adductor-squeeze', { group: 'Prehab suave', sets: 2, repMin: 15, repMax: 20, load: 'Presión moderada', restSec: 30 }),
      p('hamstring-iso', { group: 'Prehab suave', sets: 2, repMin: 20, repMax: 20, load: 'Tensión moderada', restSec: 30 })
    ],
    finish: ['No te alargues: un minuto de respiración y al campo.', 'Hidrátate y no añadas series extra.', 'Si notas dolor, quita el ejercicio.'],
    coach: ['Entre 20 y 25 minutos con el calentamiento; no busques fatiga.', 'Prioriza tobillo, glúteo y aductores.', 'Sin nórdicos ni Copenhagen: son trabajo de fuerza y generan agujetas.', 'Hazlo después del calentamiento general del equipo.']
  },
  recovery: {
    label: 'Recuperación',
    eyebrow: 'Día de recuperación',
    intro: 'Movimiento suave, movilidad y respiración para bajar el tono. El objetivo es sentirte mejor, no sumar carga.',
    duration: '35–45 min',
    intensity: 'RPE 2–3',
    transition: 20,
    pace: { rep: 3, min: 20 },
    warmupTitle: 'Entrada suave',
    warmupDuration: '5 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Empieza tumbado y baja el ritmo.'),
      w('Movilidad 90/90', '5 por lado', 'Sin forzar el rango.'),
      w('Gato-camello', '6 repeticiones', 'Despierta la columna.')
    ],
    exercises: [
      p('bike', { group: 'Aeróbico suave', sets: 1, repMin: 10, repMax: 12, load: 'RPE 2–3', restSec: 0 }),
      p('breathing', { group: 'Movilidad y respiración', sets: 1, repMin: 3, repMax: 3, load: 'Respiración nasal', restSec: 0 }),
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
    duration: '0–30 min opcional',
    intensity: 'Sin carga',
    optional: true,
    transition: 20,
    pace: { rep: 3, min: 20 },
    warmupTitle: 'Solo si haces el bloque opcional',
    warmupDuration: '2 min',
    warmup: [
      w('Respiración 90/90', '2 min', 'Empieza tumbado y baja el ritmo.')
    ],
    exercises: [
      p('breathing', { group: 'Opcional', sets: 1, repMin: 3, repMax: 3, load: 'Respiración nasal', restSec: 0, optional: true }),
      p('walk', { group: 'Opcional', sets: 1, repMin: 10, repMax: 15, load: 'Ritmo cómodo', restSec: 0, optional: true }),
      p('cat-cow', { group: 'Opcional', sets: 1, repMin: 8, repMax: 8, load: 'Suave', restSec: 30, optional: true }),
      p('hip-flexor', { group: 'Opcional', sets: 1, repMin: 30, repMax: 30, load: 'Tensión suave · por lado', restSec: 30, optional: true })
    ],
    finish: ['Prioriza sueño, comida e hidratación.', 'No hace falta compensar con una sesión extra.', 'Si eliges moverte, que sea muy suave.'],
    coach: ['Descansar también entrena; no compensas con una sesión extra.', 'Si haces movilidad, que sea suave y opcional.', 'Duerme 7–9 h si puedes.']
  }
};

/* Evidencia ---------------------------------------------------------------------
 * Cada afirmación del panel «Evidencia y criterios» corresponde a lo que dice la fuente
 * (resumen de sus resultados); lo que no tiene fuente se presenta como pauta práctica.
 */
var EVIDENCE = [
  { text: 'Sadigursky D, et al. The FIFA 11+ injury prevention program for soccer players: a systematic review. BMC Sports Sci Med Rehabil. 2017;9:18.', url: 'https://doi.org/10.1186/s13102-017-0083-z' },
  { text: 'Harøy J, et al. The Adductor Strengthening Programme prevents groin problems among male football players: a cluster-randomised controlled trial. Br J Sports Med. 2019;53(3):150–157.', url: 'https://doi.org/10.1136/bjsports-2017-098937' },
  { text: 'van Dyk N, et al. Including the Nordic hamstring exercise in injury prevention programmes halves the rate of hamstring injuries: a systematic review and meta-analysis of 8459 athletes. Br J Sports Med. 2019;53(21):1362–1370.', url: 'https://doi.org/10.1136/bjsports-2018-100045' },
  { text: 'Soligard T, et al. How much is too much? (Part 1) International Olympic Committee consensus statement on load in sport and risk of injury. Br J Sports Med. 2016;50(17):1030–1041.', url: 'https://doi.org/10.1136/bjsports-2016-096581' },
  { text: 'Zourdos MC, et al. Novel resistance training-specific rating of perceived exertion scale measuring repetitions in reserve. J Strength Cond Res. 2016;30(1):267–275.', url: 'https://doi.org/10.1519/JSC.0000000000001049' },
  { text: 'American College of Sports Medicine. Progression models in resistance training for healthy adults. Med Sci Sports Exerc. 2009;41(3):687–708.', url: 'https://doi.org/10.1249/MSS.0b013e3181915670' },
  { text: 'Ardern CL, et al. 2016 Consensus statement on return to sport from the First World Congress in Sports Physical Therapy, Bern. Br J Sports Med. 2016;50(14):853–864.', url: 'https://doi.org/10.1136/bjsports-2016-096278' },
  { text: 'Silbernagel KG, et al. Continued sports activity, using a pain-monitoring model, during rehabilitation in patients with Achilles tendinopathy: a randomized controlled study. Am J Sports Med. 2007;35(6):897–906.', url: 'https://doi.org/10.1177/0363546506298279' }
];

var EVIDENCE_MAP = [
  ['Calentamiento', 'Una revisión de 6 ensayos con 6.344 futbolistas encontró alrededor de un 30 % menos de lesiones con el programa FIFA 11+ (RR 0,70), con resultados heterogéneos entre estudios (Sadigursky, 2017).'],
  ['Aductores', 'En 35 equipos masculinos noruegos semiprofesionales, un programa de un solo ejercicio (el Copenhagen, con tres niveles de dificultad, tres veces por semana en pretemporada y una en competición) se asoció a menos problemas de ingle: 13,5 % frente a 21,3 % de prevalencia media durante la temporada (Harøy, 2019). Los jugadores eran semiprofesionales y el resultado era autodeclarado: no garantiza el mismo efecto en otros casos.'],
  ['Isquios', 'Una revisión de 15 estudios en varios deportes encontró la mitad de lesiones de isquios (RR 0,49) en los programas que incluían el curl nórdico (van Dyk, 2019). Son programas completos, no solo el nórdico.'],
  ['Carga', 'Los cambios bruscos de carga se asocian a más riesgo de lesión; conviene subir de forma gradual y respetar la recuperación (Soligard, 2016).'],
  ['Progresión', 'Subir la carga cuando se completa el rango de repeticiones con buena técnica es la pauta general de progresión en adultos sanos (ACSM, 2009).'],
  ['Esfuerzo', 'El RPE y las repeticiones en reserva (RIR) sirven para ajustar el esfuerzo de cada serie (Zourdos, 2016).'],
  ['Vuelta', 'Tras una lesión, volver al deporte es un proceso con criterios, no solo cuestión de tiempo (Ardern, 2016). Las 2–4 semanas de la vuelta progresiva son una pauta práctica de este plan, no una cifra de ningún estudio.'],
  ['Dolor', 'En tendinopatía de Aquiles se ha usado el control del dolor durante y después del ejercicio, siempre con supervisión profesional (Silbernagel, 2007).']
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

/* Campos de una serie ---------------------------------------------------------------
 * Peso: de 0 a 999 kg con 2 decimales como máximo. Repeticiones, segundos, minutos o
 * metros: enteros de 0 al máximo de su unidad. Lo que no se puede guardar tal cual se
 * ajusta (o queda vacío) y la interfaz lo explica: lo que se ve es siempre lo guardado.
 */
var SET_WEIGHT_MAX = 999;
var SET_MAX_BY_UNIT = { seg: 600, min: 120, m: 500 };
var SET_COUNT_MAX = 999;

function setFieldMax(exercise, field) {
  if (field === 'weight') return SET_WEIGHT_MAX;
  return (exercise && SET_MAX_BY_UNIT[exercise.unit]) || SET_COUNT_MAX;
}

/**
 * Interpreta lo escrito en un campo de serie. Devuelve { value, exact, reason }:
 * `value` es lo que se guarda (null = vacío); `exact` dice si coincide con lo escrito;
 * `reason` ('range' | 'decimals' | 'integer') explica el ajuste cuando no coincide.
 */
function parseSetEntry(raw, field, max) {
  var text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text) return { value: null, exact: true, reason: null };
  var number = Number(text.split(',').join('.'));
  if (!isFinite(number) || number < 0) return { value: null, exact: false, reason: 'range' };
  if (number > max) return { value: max, exact: false, reason: 'range' };
  var value = Math.min(max, field === 'reps' ? Math.round(number) : Math.round(number * 100) / 100);
  if (value === number) return { value: value, exact: true, reason: null };
  return { value: value, exact: false, reason: field === 'reps' ? 'integer' : 'decimals' };
}

/** Mensaje corto con el límite real del campo («Peso: entre 0 y 999 kg.»). */
function setEntryMessage(exercise, field, reason) {
  if (field === 'weight') {
    return reason === 'decimals' ? 'Peso: 2 decimales como máximo.' : 'Peso: entre 0 y ' + SET_WEIGHT_MAX + ' kg.';
  }
  var label = exercise ? capitalize(unitLongText(exercise)) : 'Repeticiones';
  return label + ': número entero de 0 a ' + setFieldMax(exercise, 'reps') + '.';
}

/** Lo que de verdad quedó guardado, para el aviso a lectores de pantalla. */
function setEntrySavedText(field, value) {
  if (value === null || value === undefined) return 'El campo queda vacío.';
  return 'Guardado: ' + formatNumber(value) + (field === 'weight' ? ' kg' : '') + '.';
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Id del título del ejercicio: los botones de sus desplegables lo usan como descripción («Historial» → de qué ejercicio). */
function ownerIdFor(exerciseId) {
  return 'tr-ex-name-' + String(exerciseId).replace(/[^a-z0-9-]/gi, '-');
}

var CHEVRON = '<svg class="tr-chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"></path></svg>';
var CHECK_SVG = '<svg class="fx-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7"></path></svg>';
var RING_SVG = '<circle class="fx-ring-track" cx="22" cy="22" r="19"></circle><circle class="fx-ring-arc" cx="22" cy="22" r="19" pathLength="1"></circle>';

/**
 * Desplegable accesible: botón con aria-expanded + panel que se anima con grid-template-rows (0fr → 1fr).
 * `label` y `meta` llegan ya escapados; `id` solo lleva letras, números y guiones.
 */
function accordionHtml(h, id, label, body, open, meta, ownerId) {
  var panelId = 'tr-acc-' + id;
  var buttonId = panelId + '-btn';
  return '<div class="tr-acc' + (open ? ' is-open' : '') + '" data-acc="' + h(id) + '">' +
    '<button type="button" class="tr-acc-btn" id="' + h(buttonId) + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + h(panelId) + '"' + (ownerId ? ' aria-describedby="' + h(ownerId) + '"' : '') + '>' +
      '<span class="tr-acc-label">' + label + '</span>' + (meta ? '<span class="tr-acc-meta">' + meta + '</span>' : '') + CHEVRON +
    '</button>' +
    '<div class="tr-acc-panel" id="' + h(panelId) + '">' +
      '<div class="tr-acc-inner"><div class="tr-acc-body">' + body + '</div></div>' +
    '</div></div>';
}

/**
 * En la vuelta progresiva el esfuerzo objetivo baja: una etiqueta «RPE 7–8 · 2–3 RIR» pasaría
 * a contradecir el aviso de la fase («3–4 repeticiones en reserva»). Los textos sin RPE no cambian.
 */
function returnLoad(load) {
  var text = String(load);
  var match = /^RPE (\d+)/.exec(text);
  if (!match || Number(match[1]) < 6) return text;
  return text.replace(/^RPE \d+(?:–\d+)?/, 'RPE 5–6').replace(/\d+(?:–\d+)? RIR/, '3–4 RIR');
}

/** Claves de la sesión: durante la vuelta, la reserva de repeticiones es la de la fase, no la del plan normal. */
function coachTips(day, returning) {
  var list = [];
  for (var i = 0; i < day.coach.length; i += 1) {
    list.push(returning ? day.coach[i].split('2–3 repeticiones en reserva').join('3–4 repeticiones en reserva') : day.coach[i]);
  }
  return list;
}

function buildEvidenceHtml(h, open) {
  var references = '';
  var i;
  for (i = 0; i < EVIDENCE.length; i += 1) {
    references += '<li><a href="' + h(EVIDENCE[i].url) + '" target="_blank" rel="noopener noreferrer">' + h(EVIDENCE[i].text) + '</a></li>';
  }
  var map = '';
  for (i = 0; i < EVIDENCE_MAP.length; i += 1) {
    map += '<li><strong>' + h(EVIDENCE_MAP[i][0]) + ':</strong> ' + h(EVIDENCE_MAP[i][1]) + '</li>';
  }
  var body = '<p>El plan combina fuerza general, prehab de isquios y aductores, y activación neuromuscular. Los estudios citados evalúan programas completos en poblaciones concretas: no prometen que un ejercicio evite una lesión. No es una pauta médica ni un programa de rehabilitación.</p>' +
    '<ul class="tr-evidence-map">' + map + '</ul>' +
    '<ol class="tr-refs">' + references + '</ol>' +
    '<p class="tr-disclaimer">Material educativo. No sustituye una valoración médica o de fisioterapia. Ante dolor agudo, hinchazón, inestabilidad o dolor que empeora 24 h después, para y consulta.</p>';
  return accordionHtml(h, 'evidence', 'Ver criterios y fuentes', body, open, EVIDENCE.length + ' fuentes');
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
  var historyCache = {};
  var announcedRecords = {};
  var lastAdvice = '';
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var listenerOptions = controller ? { signal: controller.signal } : undefined;
  var captureOptions = controller ? { capture: true, signal: controller.signal } : true;
  var saveTimer = null;
  var dirty = false;
  var saveVersion = 0;
  var disposed = false;
  var rest = null;
  var restTimer = null;
  var restHideTimer = null;
  var audioContext = null;
  var announceQueue = [];
  var announceTimer = null;
  // Estado visual que sobrevive a los repintados: desplegables abiertos, dónde se muestra «Guardado»…
  var openMap = {};
  var firstPaint = true;
  var revealCount = 0;
  var complete = false;
  var shownSets = 0;
  var statusTarget = '';
  var demoTimer = null;
  var lastCelebrate = 0;
  var api;

  function reveal_(extra) {
    if (!firstPaint) return '';
    var index = revealCount;
    revealCount += 1;
    return ' data-reveal style="--i:' + (index < 6 ? index : 0) + (extra || '') + '"';
  }

  /** «Guardado · hh:mm» se muestra junto a lo que se edita (tarjeta, cierre) y, además, al final de la vista. */
  function setStatusTarget(selector) {
    if (selector === statusTarget) return;
    if (statusTarget) {
      var previous = root.querySelector(statusTarget);
      if (previous && previous.textContent === 'Guardando…') previous.textContent = '';
    }
    statusTarget = selector || '';
  }

  function setStatus(text, isError) {
    var selectors = ['#tr-save'];
    if (statusTarget) selectors.push(statusTarget);
    for (var i = 0; i < selectors.length; i += 1) {
      var status = root.querySelector(selectors[i]);
      if (!status) continue;
      status.textContent = text;
      status.classList.toggle('is-error', Boolean(isError));
      status.classList.toggle('is-saved', !isError && text.indexOf('Guardado') === 0);
    }
  }

  /** Los avisos de un mismo instante se juntan en uno solo para que ninguno pise al otro. */
  function announce(text) {
    announceQueue.push(text);
    if (announceTimer) return;
    announceTimer = setTimeout(function () {
      announceTimer = null;
      var messages = announceQueue.join(' ');
      announceQueue = [];
      var region = root.querySelector('#tr-announce');
      if (region && !disposed) region.textContent = messages;
    }, 0);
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
      // Sin un lugar propio donde mostrarlo, el aviso llega a los lectores de pantalla por el anuncio general.
      if (!statusTarget) announce('Guardado.');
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

  /* Cronómetro de descanso ------------------------------------------------------
   * Se calcula con la hora (Date.now) y no contando ticks: sigue siendo exacto si el
   * navegador frena los temporizadores o si la pantalla se apaga y se vuelve a la app.
   */
  function soundEnabled() {
    return training.settings.restSound !== false;
  }

  /** El navegador solo permite sonido tras un gesto del usuario: se prepara en la primera pulsación o tecla. */
  function unlockAudio() {
    if (!audioContext && typeof window !== 'undefined') {
      var Constructor = window.AudioContext || window.webkitAudioContext;
      if (Constructor) {
        try {
          audioContext = new Constructor();
        } catch (error) {
          audioContext = null;
        }
      }
    }
    if (audioContext && audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
      try {
        audioContext.resume();
      } catch (error) {
        // Sin sonido.
      }
    }
  }

  function playBeep() {
    if (!soundEnabled() || !audioContext) return;
    try {
      if (audioContext.state === 'suspended' && typeof audioContext.resume === 'function') audioContext.resume();
      var start = audioContext.currentTime;
      for (var i = 0; i < 3; i += 1) {
        var oscillator = audioContext.createOscillator();
        var gain = audioContext.createGain();
        var at = start + i * 0.3;
        oscillator.type = 'sine';
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.25);
      }
    } catch (error) {
      // El aviso sonoro es opcional: el visual y el anuncio siguen funcionando.
    }
  }

  function vibrate() {
    try {
      if (soundEnabled() && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([180, 90, 180]);
    } catch (error) {
      // Sin vibración.
    }
  }

  function stopRestTimers() {
    if (restTimer) {
      clearInterval(restTimer);
      restTimer = null;
    }
    if (restHideTimer) {
      clearTimeout(restHideTimer);
      restHideTimer = null;
    }
  }

  function paintRest() {
    var bar = root.querySelector('#tr-rest');
    var section = root.querySelector('.training');
    if (!bar) return;
    if (!rest) {
      bar.hidden = true;
      bar.classList.remove('is-in', 'is-finished');
      if (section) section.classList.remove('has-rest');
      return;
    }
    var now = Date.now();
    var remaining = rest.finished ? 0 : restRemainingSeconds(rest.endAt, now);
    var label = bar.querySelector('#tr-rest-label');
    var time = bar.querySelector('#tr-rest-time');
    var ringEl = bar.querySelector('#tr-rest-ring');
    var labelText = (rest.finished ? 'Descanso terminado' : 'Descanso') + ' · ' + rest.name;
    var timeText = rest.finished ? 'Listo' : formatClock(remaining);
    if (label && label.textContent !== labelText) label.textContent = labelText;
    if (time && time.textContent !== timeText) time.textContent = timeText;
    // El anillo se vacía a medida que pasa el descanso; al terminar se muestra lleno y en verde.
    if (ringEl) ring(ringEl, rest.finished ? 1 : restFraction(rest.endAt, rest.total, now));
    bar.classList.toggle('is-finished', rest.finished);
    if (bar.hidden) {
      bar.hidden = false;
      bar.classList.remove('is-in');
      void bar.offsetWidth;
      bar.classList.add('is-in');
    }
    if (section) section.classList.add('has-rest');
  }

  function hideRest() {
    stopRestTimers();
    rest = null;
    paintRest();
  }

  /** «Saltar»: cierra el cronómetro y lo anuncia (si no, la región viva seguiría diciendo «…iniciado»). */
  function skipRest() {
    if (!rest) return;
    var finished = rest.finished;
    var bar = root.querySelector('#tr-rest');
    var hadFocus = !!(bar && document.activeElement && bar.contains(document.activeElement));
    hideRest();
    announce(finished ? 'Cronómetro de descanso cerrado.' : 'Descanso saltado.');
    // la barra se oculta: el foco no debe caer al <body>; va al primer campo de serie vacío
    if (hadFocus) {
      var inputs = root.querySelectorAll('.tr-input:not([disabled])');
      var next = null;
      for (var i = 0; i < inputs.length && !next; i += 1) if (inputs[i].value === '') next = inputs[i];
      next = next || inputs[0];
      if (next && typeof next.focus === 'function') next.focus();
    }
  }

  function finishRest() {
    if (!rest || rest.finished) return;
    var late = Date.now() - rest.endAt > 2000;
    rest.finished = true;
    if (restTimer) {
      clearInterval(restTimer);
      restTimer = null;
    }
    paintRest();
    announce('Descanso terminado. Ya puedes hacer la siguiente serie.');
    if (!late) {
      playBeep();
      vibrate();
      pop(root.querySelector('#tr-rest'));
    }
    restHideTimer = setTimeout(hideRest, 12000);
  }

  function tickRest() {
    if (!rest || rest.finished) return;
    if (root.isConnected === false) {
      hideRest();
      return;
    }
    if (restRemainingSeconds(rest.endAt, Date.now()) <= 0) finishRest();
    else paintRest();
  }

  function startRest(name, seconds) {
    var total = Math.round(seconds);
    if (!(total > 0) || disposed) return;
    stopRestTimers();
    rest = { endAt: Date.now() + total * 1000, total: total, name: name, finished: false };
    restTimer = setInterval(tickRest, 250);
    paintRest();
    announce('Descanso de ' + restText(total) + ' iniciado.');
  }

  function adjustRest(delta) {
    if (!rest || rest.finished) return;
    var next = shiftRest(rest, delta);
    rest.endAt = next.endAt;
    rest.total = next.total;
    if (restRemainingSeconds(rest.endAt, Date.now()) <= 0) finishRest();
    else paintRest();
  }

  function restBarHtml() {
    return '<div class="tr-rest fx-glass-strong" id="tr-rest" role="group" aria-label="Cronómetro de descanso" hidden>' +
      '<div class="tr-rest-main">' +
        '<svg class="fx-ring tr-rest-ring" id="tr-rest-ring" viewBox="0 0 44 44" aria-hidden="true" focusable="false" style="--pct:1">' + RING_SVG + '</svg>' +
        '<div class="tr-rest-copy">' +
          '<p class="tr-rest-label" id="tr-rest-label"></p>' +
          '<p class="tr-rest-time" id="tr-rest-time" role="timer" aria-live="off">0:00</p>' +
        '</div>' +
        '<label class="tr-rest-sound" for="tr-rest-sound"><input type="checkbox" id="tr-rest-sound" aria-label="Sonido al terminar el descanso"' + (soundEnabled() ? ' checked' : '') + '><span>Sonido</span></label>' +
      '</div>' +
      '<div class="tr-rest-actions">' +
        '<button type="button" class="fx-btn fx-btn-ghost tr-rest-btn" data-rest="-15" aria-label="Restar 15 segundos">−15 s</button>' +
        '<button type="button" class="fx-btn fx-btn-ghost tr-rest-btn" data-rest="15" aria-label="Sumar 15 segundos">+15 s</button>' +
        '<button type="button" class="fx-btn tr-rest-btn" data-rest="skip">Saltar</button>' +
      '</div>' +
    '</div>';
  }

  function maybeStartRest(exerciseId) {
    var item = plan.byId[exerciseId];
    if (!item || !(item.exercise.restSec > 0)) return;
    startRest(exerciseState(item).exercise.name, item.exercise.restSec);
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

  /* Historial y récords: siempre dentro de la misma variante y solo con fechas anteriores. */
  function historyFor(item, state) {
    var cacheKey = item.exercise.id + '|' + state.key;
    var entry = historyCache[cacheKey];
    if (!entry) {
      var sessions = variantSessions(training, item.exercise.id, state.key, date);
      entry = { sessions: sessions, bests: historyBests(state.exercise, sessions) };
      historyCache[cacheKey] = entry;
    }
    return entry;
  }

  function recordCheckFor(item, state) {
    return recordCheck(state.exercise, historyFor(item, state).bests, state.sets);
  }

  function recordHtml(item, state) {
    var check = recordCheckFor(item, state);
    if (!check.summary.length) return '';
    return '<span class="tr-pr-badge fx-pill">Nuevo récord</span> <span class="tr-pr-text">' + h(recordSummaryText(state.exercise, check.summary)) + '</span>';
  }

  /**
   * Anuncia solo los récords que mejoran lo ya anunciado; con silent solo toma nota del punto de partida.
   * Devuelve true si hay un récord nuevo que celebrar.
   */
  function trackRecords(item, state, silent) {
    var check = recordCheckFor(item, state);
    var messages = [];
    for (var i = 0; i < check.summary.length; i += 1) {
      var entry = check.summary[i];
      var id = item.exercise.id + '|' + state.key + '|' + entry.kind;
      if (announcedRecords[id] === undefined || entry.value > announcedRecords[id]) {
        announcedRecords[id] = entry.value;
        messages.push(RECORD_LABEL[entry.kind] + ': ' + recordValueText(state.exercise, entry.kind, entry.value));
      }
    }
    if (messages.length && !silent) announce('Nuevo récord en ' + state.exercise.name + '. ' + messages.join('. ') + '.');
    return messages.length > 0 && !silent;
  }

  function historyHtml(item, state) {
    var exercise = state.exercise;
    var info = historyFor(item, state);
    var recent = recentSessions(exercise, info.sessions, HISTORY_SESSIONS);
    var meta = recent.length ? recent.length + (recent.length === 1 ? ' sesión' : ' sesiones') : '';
    var body = '';
    if (!recent.length) {
      body = '<p class="tr-small">Todavía no hay sesiones anteriores de esta variante. Cuando las haya, verás aquí cómo evoluciona.</p>';
    } else {
      var kind = chartKindFor(exercise);
      var points = [];
      var i;
      for (i = recent.length - 1; i >= 0; i -= 1) {
        if (recent[i].value !== null) points.push({ date: recent[i].date, value: recent[i].value });
      }
      var trend = kind ? trendText(chartLabelFor(exercise, kind), ' ' + recordUnitFor(exercise, kind), points) : '';
      if (points.length >= 2) {
        body += '<figure class="tr-chart-fig">' + sparklineSvg(points, 'Gráfico: ' + trend) +
          '<figcaption class="tr-small" aria-hidden="true">' + h(trend) + '</figcaption></figure>';
      }
      var withValue = kind === 'e1rm';
      var rows = '';
      for (i = 0; i < recent.length; i += 1) {
        rows += '<tr role="row"><th scope="row" role="rowheader">' + h(formatShortDate(recent[i].date)) + '</th><td role="cell" data-label="Mejor serie">' + h(recent[i].best) + '</td><td role="cell" data-label="Trabajo">' + h(recent[i].work) + '</td>' +
          (withValue ? '<td role="cell" data-label="1RM est.">' + (recent[i].value !== null ? h(formatKg(recent[i].value)) : '—') + '</td>' : '') + '</tr>';
      }
      body += '<table class="tr-hist-table" role="table"><caption class="tr-sr">Últimas ' + recent.length + (recent.length === 1 ? ' sesión' : ' sesiones') + ' de ' + h(exercise.name) + ', de la más reciente a la más antigua</caption>' +
        '<thead><tr role="row"><th scope="col" role="columnheader">Fecha</th><th scope="col" role="columnheader">Mejor serie</th><th scope="col" role="columnheader">Trabajo</th>' + (withValue ? '<th scope="col" role="columnheader">1RM est.</th>' : '') + '</tr></thead>' +
        '<tbody>' + rows + '</tbody></table>';
      if (withValue) body += '<p class="tr-small">El 1RM estimado usa la fórmula de Epley (peso × (1 + repeticiones / 30)) y solo con series de hasta 12 repeticiones. Es una referencia, no una prueba de máximos.</p>';
    }
    var id = 'ex-' + item.exercise.id + '-hist';
    return accordionHtml(h, id, 'Historial', body, Boolean(openMap[id]), meta ? h(meta) : '', ownerIdFor(item.exercise.id));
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
      if (!state.exercise.noRecord && state.stats.completeTarget && state.stats.allWithin && state.stats.allAtTop) ready.push(state.exercise.name);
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
        tips.push('Listo para subir: ' + current.ready.slice(0, 2).join(' y ') + '. Añade 2,5 kg o una repetición con 2–3 repeticiones en reserva.');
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
        '<div class="tr-stat fx-flat"><strong>' + current.doneSets + ' / ' + current.plannedSets + '</strong><span>series previstas</span></div>' +
        '<div class="tr-stat fx-flat"><strong>' + current.doneExercises + ' / ' + current.plannedExercises + '</strong><span>ejercicios</span></div>' +
        '<div class="tr-stat fx-flat"><strong>' + volumeText + '</strong><span>carga total</span></div>' +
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
          ? 'Tras una pausa, la tolerancia al esfuerzo tarda semanas en volver. Empieza con cargas claramente por debajo de las de antes, que te dejen 3–4 repeticiones en reserva, y no busques el fallo.'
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
    } else if (!phaseAdjustsDay(dayKey)) {
      // Activación, partido, recuperación y descanso no son días de progresar: ni subir carga ni buscar repeticiones en reserva.
      body = 'Hoy no toca progresar: mueve con calidad y termina con energía. Subir la carga se reserva para los días de fuerza.';
      extra = phase.key === 'maintain' ? 'La fase de mantenimiento no cambia este día.' : 'No busques fatiga.';
    } else if (phase.key === 'maintain') {
      body = 'Conserva las cargas y prioriza recuperar. Si la semana está cargada, quita la última serie de los básicos.';
      extra = 'No fuerces progresiones esta semana.';
    } else {
      body = 'Busca 2–3 repeticiones en reserva en las series principales. Sube la carga cuando completes el máximo del rango con una técnica estable.';
      extra = 'Series completas del plan.';
    }
    return '<div class="tr-banner fx-flat" role="note"' + reveal_() + '>' +
      '<span class="tr-banner-mark" aria-hidden="true">' + (phase.key === 'return' ? '↗' : phase.key === 'maintain' ? '=' : '↑') + '</span>' +
      '<div><p class="tr-banner-title">' + h(title) + '</p>' +
      '<p>' + h(body) + '</p>' +
      '<p class="tr-banner-note">' + h(extra) + ' ' + h(phase.manual ? 'Fase elegida manualmente.' : 'Ajuste automático: ' + phase.reason) + '</p></div>' +
    '</div>';
  }

  /** Aviso cuando hoy ya hay trabajo registrado con otro tipo de sesión: se suma al mismo día. */
  function otherSessionNotice() {
    var entry = getDayLog(training, date);
    if (!entry || !DAYS[entry.day] || entry.day === dayKey || !entryHasWork(entry)) return '';
    return '<p class="tr-notice fx-flat" role="note"><strong>Ya hay trabajo registrado hoy como «' + h(DAYS[entry.day].label) + '».</strong> Lo que anotes aquí se suma al mismo día y cuenta en el resumen del día.</p>';
  }

  function warmupHtml() {
    var items = '';
    for (var i = 0; i < day.warmup.length; i += 1) {
      var item = day.warmup[i];
      items += '<li class="fx-flat"><span class="tr-step" aria-hidden="true">' + (i + 1) + '</span>' +
        '<div class="tr-warmup-copy"><p><strong>' + h(item.n) + '</strong> <span class="tr-dose">' + h(item.d) + '</span></p>' +
        '<p>' + h(item.c) + '</p></div></li>';
    }
    var ramp = day.ramp || '';
    if (ramp && plan.returning) {
      ramp = 'Vuelta progresiva: haz 3 aproximaciones (barra, 50 %, 70 %) y empieza la primera serie con una carga ligera, no con la de antes de la pausa. ' + ramp;
    }
    var rampHtml = ramp ? '<div class="tr-callout"><strong>Series de aproximación</strong><p>' + h(ramp) + '</p></div>' : '';
    return '<section class="tr-panel" aria-labelledby="tr-warmup-title"' + reveal_() + '>' +
      '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Paso 1</p><h3 id="tr-warmup-title">' + h(day.warmupTitle) + '</h3></div>' +
      (day.warmupDuration ? '<span class="tr-chip fx-flat fx-pill">' + h(day.warmupDuration) + '</span>' : '') + '</div>' +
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
    var classes = 'tr-set fx-flat' + (done ? ' is-done' : '') + (exercise.weighted ? '' : ' tr-set--single');
    var context = '<span class="tr-sr">, ' + h(exercise.name) + ', serie ' + (index + 1) + '</span>';
    var weightField = '';
    if (exercise.weighted) {
      weightField = '<div class="tr-field"><label class="tr-cap" for="' + rowId + '-w">Peso <span class="tr-cap-unit">kg</span>' + context + '</label>' +
        '<input class="tr-input" id="' + rowId + '-w" type="number" inputmode="decimal" min="0" max="' + SET_WEIGHT_MAX + '" step="0.25" data-field="weight" data-set="' + index + '" aria-describedby="' + hintId + '" value="' + (set && numberOrNull(set.weight) !== null ? h(inputNumber(set.weight)) : '') + '"></div>';
    }
    var max = setFieldMax(exercise, 'reps');
    var repsField = '<div class="tr-field"><label class="tr-cap" for="' + rowId + '-r">' + h(capitalize(unitLongText(exercise))) + context + '</label>' +
      '<input class="tr-input" id="' + rowId + '-r" type="number" inputmode="numeric" min="0" max="' + max + '" step="1" data-field="reps" data-set="' + index + '" aria-describedby="' + hintId + '" value="' + (set && numberOrNull(set.reps) !== null ? h(inputNumber(set.reps)) : '') + '"></div>';
    var useButton = hasPrevious && !stale ? '<button type="button" class="fx-btn fx-btn-ghost tr-use" data-use="' + index + '" aria-label="' + h('Usar la serie ' + (index + 1) + ' anterior de ' + exercise.name) + '">Usar</button>' : '';
    var hintText = hasPrevious ? 'Antes' + (stale ? ' (hace ' + age + ' días)' : '') + ': ' + hint : 'Sin referencia previa';
    return '<div class="' + classes + '" data-set="' + index + '">' +
      '<div class="tr-set-label"><span class="tr-set-name">Serie ' + (index + 1) + '</span><span class="tr-set-check" aria-hidden="true">' + CHECK_SVG + '</span><span class="tr-sr" data-set-status>' + (done ? 'Completada' : 'Pendiente') + '</span></div>' +
      weightField + repsField +
      '<div class="tr-prev' + (hasPrevious ? '' : ' is-empty') + '"><span id="' + hintId + '">' + h(hintText) + '</span>' + useButton + '</div>' +
    '</div>';
  }

  function keptNoteHtml(exercise, state) {
    var kept = keptVariantSets(exercise, state.log, state.key);
    if (!kept.length) return '';
    var parts = [];
    for (var i = 0; i < kept.length; i += 1) {
      parts.push(kept[i].name + ' (' + (kept[i].count === 1 ? '1 serie' : kept[i].count + ' series') + ')');
    }
    return '<p class="tr-small tr-variant-kept">Registrado también en esta fecha: ' + h(parts.join(', ')) + '. Se conserva y reaparece si vuelves a elegirlo.</p>';
  }

  function variantsHtml(exercise, state) {
    if (!exercise.variants || exercise.variants.length < 2) return '';
    var options = '';
    var groupName = 'tr-' + exercise.id + '-variant';
    for (var i = 0; i < exercise.variants.length; i += 1) {
      var spec = exercise.variants[i];
      var id = groupName + '-' + spec.key;
      var description = spec.isBase ? 'Ejercicio principal del plan.' : capitalize(spec.description);
      options += '<li class="tr-variant-option fx-flat">' +
        '<input type="radio" class="tr-variant-radio" id="' + h(id) + '" name="' + h(groupName) + '" value="' + h(spec.key) + '" data-variant-choice="' + h(spec.key) + '"' + (spec.key === state.key ? ' checked' : '') + ' aria-describedby="' + h(id) + '-meta">' +
        '<label for="' + h(id) + '"><strong>' + h(spec.name) + '</strong> <span class="tr-variant-desc">' + h(description) + '</span></label>' +
        '<span class="tr-small tr-variant-meta" id="' + h(id) + '-meta">' + h(variantMeta(spec)) + '</span>' +
      '</li>';
    }
    var helpId = groupName + '-help';
    var body = '<fieldset class="tr-variants" aria-describedby="' + h(helpId) + '">' +
        '<legend class="tr-variants-legend">Ejercicio que haces en esta sesión</legend>' +
        '<ul class="tr-variant-list">' + options + '</ul>' +
      '</fieldset>' +
      '<p class="tr-small" id="' + h(helpId) + '">La elección se guarda para esta fecha. Cada variante tiene su propio historial y sus propias series: las cargas no se copian de una a otra.</p>';
    var accId = 'ex-' + exercise.id + '-variants';
    return accordionHtml(h, accId, 'Sustituir el ejercicio', body, Boolean(openMap[accId]), '', ownerIdFor(exercise.id));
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
    for (var j = 0; j < exercise.cues.length; j += 1) cues += '<li>' + h(exercise.cues[j]) + '</li>';
    var variantIntro = '';
    if (isVariant) {
      variantIntro = '<p class="tr-why"><strong>' + h(exercise.name) + ':</strong> ' + h(findVariant(base, state.key).description) + '</p>' +
        (exercise.ownTechnique ? '' : '<p class="tr-small">Las pautas siguientes son las de «' + h(base.name) + '» y sirven como referencia general.</p>');
    }
    var optional = item.accessory || base.optional || day.optional;
    var load = plan.returning ? returnLoad(base.load) : base.load;
    var techniqueId = 'ex-' + base.id + '-tech';
    var technique = exercisePhotos(exercise.name, !reducedMotion()) + variantIntro +
      '<p class="tr-why">' + h(exercise.why) + '</p>' +
      '<ul class="tr-cues">' + cues + '</ul>' +
      '<p class="tr-basis">Referencia: ' + h(exercise.basis) + '</p>';
    var complete_ = state.stats.completeTarget && state.stats.doneCount > 0;
    return '<article class="tr-ex fx-glass' + (complete_ ? ' is-complete' : '') + '" data-ex="' + h(base.id) + '" data-variant="' + h(state.key) + '"' + reveal_() + '>' +
      '<header class="tr-ex-head"><div class="tr-ex-id"><h4 class="tr-ex-title" id="' + h(ownerIdFor(base.id)) + '">' + h(exercise.name) + '</h4>' +
        (isVariant ? '<p class="tr-ex-target tr-ex-variant">Variante de «' + h(base.name) + '»</p>' : '') +
        '<p class="tr-ex-target">' + h(base.target) + '</p></div>' +
        '<p class="tr-presbox fx-flat" aria-label="' + h('Objetivo: ' + item.target + ' series de ' + repsRange(exercise) + ' ' + unitInline(exercise) + (exercise.sided ? ' por lado' : '')) + '"><strong>' + item.target + ' × ' + h(repsRange(exercise)) + '</strong><span>' + h(unitText(exercise)) + (exercise.sided ? ' · por lado' : '') + '</span></p>' +
      '</header>' +
      '<div class="tr-facts"><span class="tr-chip fx-flat fx-pill">' + h(load) + '</span><span class="tr-chip fx-flat fx-pill">Descanso ' + h(restText(base.restSec)) + '</span>' +
        (optional ? '<span class="tr-chip tr-chip--accent fx-flat fx-pill">Opcional</span>' : '') +
        (isVariant ? '<span class="tr-chip tr-chip--accent fx-flat fx-pill">Variante</span>' : '') + '</div>' +
      notes +
      '<div class="tr-sets">' + rows + '</div>' +
      '<p class="tr-save tr-ex-save" role="status" aria-live="polite" data-save></p>' +
      '<div class="tr-ex-feedback" data-feedback>' + feedbackFor(item, state) + '</div>' +
      '<p class="tr-pr" data-pr>' + recordHtml(item, state) + '</p>' +
      keptNoteHtml(base, state) +
      accordionHtml(h, techniqueId, 'Técnica y por qué', technique, Boolean(openMap[techniqueId]), '', ownerIdFor(base.id)) +
      historyHtml(item, state) +
      variantsHtml(base, state) +
    '</article>';
  }

  function exerciseListHtml() {
    var html = '<div class="tr-ex-list">';
    var lastGroup = null;
    var opened = false;
    var counter = 0;
    for (var i = 0; i < plan.items.length; i += 1) {
      var item = plan.items[i];
      var group = item.accessory ? '__accesorios' : item.exercise.group;
      if (group && group !== lastGroup) {
        if (opened) html += '</div>';
        counter += 1;
        var titleId = 'tr-group-' + counter;
        html += '<div class="tr-group" role="group" aria-labelledby="' + titleId + '">';
        if (item.accessory) {
          html += '<p class="tr-group-title" id="' + titleId + '">Accesorios opcionales</p>' +
            '<p class="tr-hint">Solo si te encuentras bien al terminar lo principal. Puedes omitirlos: la sesión cuenta como completa sin ellos.</p>';
        } else {
          html += '<p class="tr-group-title" id="' + titleId + '">' + h(group) + '</p>';
        }
        opened = true;
        lastGroup = group;
      }
      html += exerciseHtml(item);
    }
    if (opened) html += '</div>';
    return html + '</div>';
  }

  /* Cierre de la sesión: RPE y notas ------------------------------------------------ */
  function rpeText(rpe) {
    return rpe === null ? 'Sin valorar: 1 es muy suave y 10 es el máximo esfuerzo posible.' : 'Esfuerzo de la sesión: ' + rpe + ' de 10 · ' + RPE_SCALE[rpe] + '.';
  }

  function adviceHtml() {
    var entry = getDayLog(training, date);
    var advice = entry ? closeAdvice(entry.rpe, entry.notes) : [];
    var html = '';
    for (var i = 0; i < advice.length; i += 1) html += '<p class="tr-advice-item">' + h(advice[i].text) + '</p>';
    return html;
  }

  function closeHtml() {
    var entry = getDayLog(training, date);
    var rpe = entry ? normalizeRpe(entry.rpe) : null;
    var minutes = entry ? normalizeMinutes(entry.minutes) : null;
    var notes = entry ? normalizeNotes(entry.notes) : '';
    var scale = '';
    for (var n = 1; n <= 10; n += 1) {
      scale += '<span class="tr-rpe-opt"><input type="radio" class="tr-rpe-radio" name="tr-rpe" id="tr-rpe-' + n + '" value="' + n + '"' + (rpe === n ? ' checked' : '') + '>' +
        '<label for="tr-rpe-' + n + '"><span aria-hidden="true">' + n + '</span><span class="tr-sr">' + n + ' de 10, ' + h(RPE_SCALE[n]) + '</span></label></span>';
    }
    var finishButton = day.optional ? '' :
      '<div class="tr-finish-row"><button type="button" class="fx-btn fx-btn-gold tr-finish-btn" data-finish>Terminar sesión</button>' +
      '<p class="tr-small" id="tr-finish-note"></p></div>';
    return '<section class="tr-panel tr-close" id="tr-close" aria-labelledby="tr-close-title"' + reveal_() + '>' +
      '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Paso 3</p><h3 id="tr-close-title">Cierra la sesión</h3></div></div>' +
      '<fieldset class="tr-rpe">' +
        '<legend>Esfuerzo percibido de la sesión (RPE, de 1 a 10)</legend>' +
        '<div class="tr-rpe-scale">' + scale + '</div>' +
        '<p class="tr-small tr-rpe-text" id="tr-rpe-text" role="status" aria-live="polite">' + h(rpeText(rpe)) + '</p>' +
        '<button type="button" class="fx-btn fx-btn-ghost tr-rpe-clear" data-rpe-clear>Quitar la valoración</button>' +
      '</fieldset>' +
      '<div class="tr-minutes">' +
        '<label class="tr-field-label" for="tr-minutes">Duración (min) <span class="tr-small">(opcional)</span></label>' +
        '<input class="tr-input" id="tr-minutes" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" value="' + (minutes === null ? '' : minutes) + '" aria-describedby="tr-minutes-help">' +
        '<p class="tr-small" id="tr-minutes-help">Minutos reales de la sesión, de 1 a ' + MINUTES_MAX + '. Con el esfuerzo calcula la carga de la semana en Mi panel; si la dejas vacía, se estima.</p>' +
        '<p class="field-error" id="tr-minutes-error" hidden></p>' +
      '</div>' +
      '<div class="tr-notes">' +
        '<label class="tr-field-label" for="tr-notes">Notas de la sesión (opcional)</label>' +
        '<textarea class="tr-textarea" id="tr-notes" rows="3" maxlength="' + NOTES_MAX + '" aria-describedby="tr-notes-help tr-notes-count">\n' + h(notes) + '</textarea>' +
        '<p class="tr-small" id="tr-notes-help">Cómo te has sentido, molestias, qué ajustar la próxima vez.</p>' +
        '<p class="tr-small" id="tr-notes-count">' + notes.length + ' de ' + NOTES_MAX + ' caracteres</p>' +
      '</div>' +
      '<div class="tr-advice" id="tr-advice" role="status" aria-live="polite">' + adviceHtml() + '</div>' +
      finishButton +
      '<p class="tr-save" id="tr-close-save" role="status" aria-live="polite"></p>' +
    '</section>';
  }

  function refreshClose() {
    var entry = getDayLog(training, date);
    var rpe = entry ? normalizeRpe(entry.rpe) : null;
    var text = root.querySelector('#tr-rpe-text');
    if (text) text.textContent = rpeText(rpe);
    var count = root.querySelector('#tr-notes-count');
    if (count) count.textContent = (entry ? normalizeNotes(entry.notes).length : 0) + ' de ' + NOTES_MAX + ' caracteres';
    var advice = root.querySelector('#tr-advice');
    var html = adviceHtml();
    if (advice && html !== lastAdvice) {
      advice.innerHTML = html;
      lastAdvice = html;
    }
    var tools = root.querySelector('#tr-tools');
    if (tools && Boolean(tools.firstElementChild) !== hasAnyLogData()) tools.innerHTML = toolsHtml();
  }

  function finishHtml() {
    var items = '';
    for (var i = 0; i < day.finish.length; i += 1) items += '<li>' + h(day.finish[i]) + '</li>';
    return '<section class="tr-panel" aria-labelledby="tr-finish-title"' + reveal_() + '>' +
      '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Cierre</p><h3 id="tr-finish-title">Para terminar</h3></div></div>' +
      '<ul class="tr-finish">' + items + '</ul>' +
    '</section>';
  }

  /** Claves de la sesión: columna lateral en pantallas anchas, justo antes del calentamiento en el móvil. */
  function asideHtml() {
    var keys = '';
    var tips = coachTips(day, plan.returning);
    for (var i = 0; i < tips.length; i += 1) keys += '<li>' + h(tips[i]) + '</li>';
    return '<aside class="tr-aside tr-panel" aria-labelledby="tr-keys-title"' + reveal_() + '>' +
      '<h3 id="tr-keys-title">Claves de la sesión</h3><ul class="tr-side-list">' + keys + '</ul>' +
    '</aside>';
  }

  function infoHtml() {
    var legend = '<dl class="tr-legend">' +
        '<div><dt>RPE</dt><dd>Esfuerzo percibido de 1 a 10.</dd></div>' +
        '<div><dt>RIR</dt><dd>Repeticiones que dejas en reserva. 2–3 RIR significa que podrías hacer 2–3 más.</dd></div>' +
        '<div><dt>Por lado</dt><dd>Anota las mismas repeticiones en cada lado y empieza por la pierna más débil.</dd></div>' +
        '<div><dt>Antes</dt><dd>Última vez que hiciste ese mismo ejercicio. Cada variante tiene su propio historial.</dd></div>' +
        '<div><dt>Récord</dt><dd>Mejor marca de un ejercicio y variante frente a tus sesiones anteriores. La primera vez que registras algo no cuenta como récord.</dd></div>' +
        '<div><dt>Descanso</dt><dd>Al completar una serie arranca un cronómetro con el descanso recomendado; puedes ajustarlo o saltarlo.</dd></div>' +
      '</dl>';
    return '<section class="tr-panel" aria-labelledby="tr-legend-title"' + reveal_() + '>' +
      '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Ayuda</p><h3 id="tr-legend-title">Cómo leer la sesión</h3></div></div>' +
      accordionHtml(h, 'legend', 'Ver el significado de cada término', legend, Boolean(openMap.legend), '') +
    '</section>' +
    '<section class="tr-panel tr-safety" id="tr-safety" aria-labelledby="tr-safety-title"' + reveal_() + '>' +
      '<h3 id="tr-safety-title">Seguridad</h3>' +
      '<p>Material educativo. No sustituye una valoración médica o de fisioterapia.</p>' +
      '<p>Ante un dolor agudo, hinchazón, inestabilidad o dolor que empeora a las 24 h, para y consulta.</p>' +
      '<p class="tr-small">Si vuelves de una lesión, usa la fase Vuelta progresiva y valida el plan con tu profesional de referencia.</p>' +
    '</section>';
  }

  function hasAnyLogData() {
    var entry = getDayLog(training, date);
    if (!entry) return false;
    if (normalizeRpe(entry.rpe) !== null || normalizeMinutes(entry.minutes) !== null || normalizeNotes(entry.notes).trim()) return true;
    if (!isPlainObject(entry.exercises)) return false;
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
    var body = '<p>Puedes borrar los registros de esta fecha: series, variantes elegidas, esfuerzo percibido, duración y notas. El resto del historial se mantiene.</p>' +
      '<button type="button" class="fx-btn tr-btn-danger" data-reset>Borrar el registro de este día</button>';
    return accordionHtml(h, 'data', 'Datos de este día', body, Boolean(openMap.data), '');
  }

  function headerChips() {
    var duration = plan.returning ? '≈ ' + plan.minutes + ' min' : day.duration;
    var intensity = plan.returning ? 'RPE 5–6' : day.intensity;
    var count = plan.returning && plan.accessoryCount ?
      plan.requiredCount + ' ejercicios + ' + plan.accessoryCount + ' opcionales' :
      plan.items.length + ' ejercicios';
    return '<span class="tr-chip fx-flat fx-pill">' + h(duration) + '</span><span class="tr-chip fx-flat fx-pill">' + h(intensity) + '</span><span class="tr-chip fx-flat fx-pill">' + h(count) + '</span>';
  }

  function heroHtml(snapshot) {
    var options = '';
    for (var i = 0; i < PHASE_KEYS.length; i += 1) {
      var key = PHASE_KEYS[i];
      options += '<option value="' + key + '"' + (training.settings.phase === key ? ' selected' : '') + '>' + PHASE_LABELS[key] + '</option>';
    }
    var progress = plan.requiredSets > 0 ?
      '<div class="tr-hero-progress"><div class="tr-ringbox">' +
        '<svg class="fx-ring tr-ring" id="tr-ring" viewBox="0 0 44 44" aria-hidden="true" focusable="false" style="--pct:0">' + RING_SVG + '</svg>' +
        '<span class="tr-ring-num" aria-hidden="true"><b id="tr-ring-count">0</b><span>de ' + snapshot.plannedSets + '</span></span>' +
      '</div><p class="tr-hero-done"><span class="tr-hero-done-mark" aria-hidden="true">' + CHECK_SVG + '</span>Sesión completada</p></div>' : '';
    return '<section class="tr-hero fx-glass" aria-labelledby="tr-title"' + reveal_() + '>' +
      '<div class="tr-hero-top">' +
        '<div class="tr-hero-copy">' +
          '<p class="eyebrow"><i></i>Fase · ' + h(phase.label) + '</p>' +
          '<h2 class="tr-title" id="tr-title" tabindex="-1">' + h(day.label) + '</h2>' +
          '<p class="tr-lede">' + h(day.intro) + '</p>' +
        '</div>' + progress +
      '</div>' +
      '<div class="tr-chips">' + headerChips() + '</div>' +
      '<div class="tr-phase-panel">' +
        '<label class="tr-field-label" for="tr-phase">Fase de entrenamiento</label>' +
        '<select class="tr-select" id="tr-phase" aria-describedby="tr-phase-help">' + options + '</select>' +
        '<p class="tr-small" id="tr-phase-help">' + h(phase.manual ? 'Elegida manualmente.' : 'Automática: ' + phase.reason) + ' <button type="button" class="tr-link" data-open-evidence>Ver criterios</button></p>' +
      '</div>' +
    '</section>';
  }

  function viewHtml() {
    var snapshot = summarize();
    revealCount = 0;
    var optionalNote = day.optional ? '<p class="tr-optional-note"><strong>Bloque opcional.</strong> Si hoy no te mueves, también está bien: el descanso forma parte del plan.</p>' : '';
    var hero = heroHtml(snapshot);
    return '<div class="training" data-training-day="' + h(dayKey) + '">' +
      hero +
      otherSessionNotice() +
      phaseBannerHtml() +
      '<div class="tr-layout">' + asideHtml() + '<div class="tr-main">' +
        warmupHtml() +
        '<section class="tr-panel tr-work" id="tr-work" aria-labelledby="tr-work-title"' + reveal_() + '>' +
          '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Paso 2</p><h3 id="tr-work-title">Trabajo principal</h3></div><span class="tr-chip fx-flat fx-pill" id="tr-work-chip">' + snapshot.doneExercises + ' de ' + snapshot.plannedExercises + ' ejercicios</span></div>' +
          '<div class="tr-progress-row"><div class="fx-bar tr-bar" id="tr-progressbar" role="progressbar" aria-label="Series registradas" aria-describedby="tr-progress-text" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + snapshot.pct + '"><i id="tr-progress-fill" style="--pct:0"></i></div>' +
            '<p class="tr-small" id="tr-progress-text">' + snapshot.doneSets + ' de ' + snapshot.plannedSets + ' series registradas</p></div>' +
          '<p class="tr-hint">Anota el peso y las repeticiones de cada serie. Se guarda automáticamente en este dispositivo; puedes editar o borrar un valor en cualquier momento.</p>' +
          optionalNote + exerciseListHtml() +
        '</section>' +
        '<section class="tr-panel" aria-labelledby="tr-summary-title"' + reveal_() + '>' +
          '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Análisis</p><h3 id="tr-summary-title">Tu sesión, con datos</h3></div><span class="tr-chip fx-flat fx-pill">Se actualiza al registrar</span></div>' +
          '<div id="tr-summary-content">' + summaryContent(snapshot) + '</div><div id="tr-tools">' + toolsHtml() + '</div>' +
        '</section>' +
        closeHtml() +
        finishHtml() +
        infoHtml() +
        '<section class="tr-panel tr-evidence" id="tr-evidence" aria-labelledby="tr-evidence-title"' + reveal_() + '>' +
          '<div class="tr-block-head"><div><p class="eyebrow"><i></i>Referencias</p><h3 id="tr-evidence-title">Evidencia y criterios</h3></div></div>' +
          buildEvidenceHtml(h, Boolean(openMap.evidence)) +
        '</section>' +
      '</div></div>' +
      '<p class="tr-save" id="tr-save" aria-live="off">Los cambios se guardan automáticamente.</p>' +
      '<p class="tr-sr" id="tr-announce" role="status" aria-live="polite"></p>' +
      restBarHtml() +
    '</div>';
  }

  /** Anillo, barra y contador de la sesión; con `initial` la primera pintada anima desde cero. */
  function paintProgress(snapshot, initial) {
    var pct = snapshot.plannedSets > 0 ? Math.min(1, snapshot.doneSets / snapshot.plannedSets) : 0;
    var ringEl = root.querySelector('#tr-ring');
    var fill = root.querySelector('#tr-progress-fill');
    var count = root.querySelector('#tr-ring-count');
    if (ringEl) ring(ringEl, pct);
    if (fill) ring(fill, pct);
    if (count) countUp(count, snapshot.doneSets, { from: shownSets, dur: initial ? 900 : 450 });
    shownSets = snapshot.doneSets;
  }

  function celebrateComplete() {
    var box = root.querySelector('.tr-ringbox');
    if (box) {
      pop(box);
      celebrate(box, { count: 26 });
    } else {
      haptic('success');
    }
    announce('Sesión completada: has registrado todas las series previstas.');
  }

  function updateSummaryParts(snapshot, silent, initial) {
    paintProgress(snapshot, initial);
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
    var nowComplete = snapshot.plannedSets > 0 && snapshot.doneSets >= snapshot.plannedSets;
    var hero = root.querySelector('.tr-hero');
    if (hero) hero.classList.toggle('is-complete', nowComplete);
    if (nowComplete && !complete && !silent) celebrateComplete();
    complete = nowComplete;
  }

  function celebrateRecord(card) {
    var now = Date.now();
    var badge = card ? card.querySelector('.tr-pr-badge') : null;
    if (!badge || now - lastCelebrate < 1500) return;
    lastCelebrate = now;
    pop(badge);
    celebrate(badge, { count: 18 });
  }

  function updateLive(silent, initial) {
    updateSummaryParts(summarize(), silent, initial);
    var cards = root.querySelectorAll('.tr-ex');
    for (var i = 0; i < cards.length; i += 1) {
      var card = cards[i];
      var item = plan.byId[card.getAttribute('data-ex')];
      if (!item) continue;
      var state = exerciseState(item);
      var feedback = card.querySelector('[data-feedback]');
      if (feedback) feedback.innerHTML = feedbackFor(item, state);
      var badge = card.querySelector('[data-pr]');
      if (badge) {
        var markup = recordHtml(item, state);
        if (badge.getAttribute('data-sig') !== markup) {
          badge.innerHTML = markup;
          badge.setAttribute('data-sig', markup);
        }
      }
      card.classList.toggle('is-complete', state.stats.completeTarget && state.stats.doneCount > 0);
      if (trackRecords(item, state, silent)) celebrateRecord(card);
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

  /** Serie recién completada: tic dibujado, rebote, vibración y un pulso dorado en la fila. */
  function celebrateSet(card, index) {
    var row = card ? card.querySelector('.tr-set[data-set="' + index + '"]') : null;
    if (!row) return;
    row.classList.remove('fx-pulse', 'just-done');
    void row.offsetWidth;
    row.classList.add('just-done', 'fx-pulse');
    pop(row.querySelector('.tr-set-check'));
    haptic('success');
    setTimeout(function () {
      row.classList.remove('fx-pulse', 'just-done');
    }, 1000);
  }

  /* Demostración: dos fotos que se funden despacio, con pausa al tocar. -------------- */
  function loadDemo(scope) {
    var images = scope.querySelectorAll('img[data-src]');
    for (var i = 0; i < images.length; i += 1) {
      images[i].src = images[i].getAttribute('data-src');
      images[i].removeAttribute('data-src');
    }
  }

  function setDemoPlaying(figure, playing) {
    if (!figure) return;
    figure.setAttribute('data-playing', playing ? 'true' : 'false');
    var button = figure.querySelector('[data-demo-toggle]');
    if (!button) return;
    var name = figure.getAttribute('data-name') || 'el ejercicio';
    button.textContent = playing ? 'Pausar' : 'Reproducir';
    button.setAttribute('aria-label', (playing ? 'Pausar' : 'Reproducir') + ' la demostración de ' + name);
  }

  function showDemoFrame(figure, index) {
    var images = figure.querySelectorAll('.tr-demo-img');
    for (var i = 0; i < images.length; i += 1) images[i].classList.toggle('is-on', i === index);
    var position = figure.querySelector('[data-demo-pos]');
    if (position) position.textContent = 'Posición ' + (index + 1) + ' de 2';
    figure.setAttribute('data-frame', String(index));
  }

  function stepDemo(figure) {
    if (!figure) return;
    showDemoFrame(figure, figure.getAttribute('data-frame') === '1' ? 0 : 1);
  }

  function toggleDemo(figure) {
    if (!figure) return;
    setDemoPlaying(figure, figure.getAttribute('data-playing') !== 'true');
  }

  function tickDemos() {
    if (disposed || doc.visibilityState === 'hidden') return;
    var list = root.querySelectorAll('.tr-acc.is-open .tr-demo[data-playing="true"]');
    for (var i = 0; i < list.length; i += 1) stepDemo(list[i]);
  }

  function setAccordion(acc, open) {
    var id = acc.getAttribute('data-acc');
    var button = acc.querySelector('.tr-acc-btn');
    acc.classList.toggle('is-open', open);
    if (button) button.setAttribute('aria-expanded', open ? 'true' : 'false');
    openMap[id] = open;
    if (open) loadDemo(acc);
  }

  /** Las fotos de los desplegables abiertos se piden solo cuando se abren (nada se descarga por adelantado). */
  function syncOpenPanels() {
    var open = root.querySelectorAll('.tr-acc.is-open');
    for (var i = 0; i < open.length; i += 1) loadDemo(open[i]);
  }

  function openEvidence() {
    var acc = root.querySelector('.tr-acc[data-acc="evidence"]');
    if (!acc) return;
    setAccordion(acc, true);
    var panel = root.querySelector('#tr-evidence');
    if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    var button = acc.querySelector('.tr-acc-btn');
    if (button) button.focus({ preventScroll: true });
  }

  function render(options) {
    if (disposed) return;
    phase = resolvePhase(training, date);
    plan = buildPlan(day, dayKey, phase);
    previousByExercise = computePrevious();
    historyCache = {};
    announcedRecords = {};
    statusTarget = '';
    shownSets = 0;
    root.innerHTML = viewHtml();
    lastAdvice = adviceHtml();
    complete = false;
    updateLive(true, true);
    syncOpenPanels();
    paintRest();
    if (firstPaint) {
      reveal(root);
      firstPaint = false;
    }
    if (options && options.focusPhase) {
      var select = root.querySelector('#tr-phase');
      if (select) select.focus();
    }
  }

  /** Crossfade al cambiar de variante: la tarjeta anterior se desvanece sobre la nueva, que aparece. */
  function crossfade(oldCard, next) {
    if (reducedMotion() || !oldCard || typeof oldCard.cloneNode !== 'function') return;
    var ghost = oldCard.cloneNode(true);
    var withIds = ghost.querySelectorAll('[id]');
    for (var i = 0; i < withIds.length; i += 1) withIds[i].removeAttribute('id');
    var inputs = ghost.querySelectorAll('input, button, textarea, select');
    for (var k = 0; k < inputs.length; k += 1) {
      inputs[k].setAttribute('tabindex', '-1');
      inputs[k].removeAttribute('name');
    }
    ghost.removeAttribute('id');
    ghost.removeAttribute('data-ex');
    ghost.removeAttribute('data-reveal');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.className = 'tr-ghost';
    next.classList.add('is-swapping');
    next.appendChild(ghost);
    setTimeout(function () {
      if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
      next.classList.remove('is-swapping');
    }, 460);
  }

  /** Vuelve a pintar solo una tarjeta; los desplegables abiertos se recuerdan en openMap. */
  function renderCard(exerciseId, focusKey) {
    var item = plan.byId[exerciseId];
    var card = root.querySelector('.tr-ex[data-ex="' + exerciseId + '"]');
    if (!item || !card || !card.parentNode) return;
    var holder = doc.createElement('div');
    holder.innerHTML = exerciseHtml(item);
    var next = holder.firstElementChild;
    if (!next) return;
    card.parentNode.replaceChild(next, card);
    loadOpenIn(next);
    crossfade(card, next);
    if (focusKey) {
      var radio = next.querySelector('input[data-variant-choice]:checked');
      if (radio) radio.focus({ preventScroll: true });
    }
  }

  function loadOpenIn(scope) {
    var open = scope.querySelectorAll('.tr-acc.is-open');
    for (var i = 0; i < open.length; i += 1) loadDemo(open[i]);
  }

  /** Añade o quita un id de aria-describedby sin tocar el resto (la referencia «Antes: …»). */
  function toggleDescribedBy(input, id, on) {
    var ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    var at = ids.indexOf(id);
    if (on && at === -1) ids.push(id);
    if (!on && at !== -1) ids.splice(at, 1);
    if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
    else input.removeAttribute('aria-describedby');
  }

  /**
   * Error de un campo de serie: aria-invalid y un mensaje enlazado con aria-describedby;
   * si el mensaje es nuevo, también se anuncia con lo que quedó guardado. Sin mensaje, se retira.
   */
  function setFieldError(input, message, savedText) {
    var row = input.closest('.tr-set');
    var errorId = input.id + '-error';
    var error = row ? row.querySelector('[data-set-error="' + input.id + '"]') : null;
    if (!message) {
      if (input.getAttribute('aria-invalid') !== null) input.removeAttribute('aria-invalid');
      toggleDescribedBy(input, errorId, false);
      if (error && error.parentNode) error.parentNode.removeChild(error);
      return;
    }
    if (!row) return;
    var isNew = !error;
    if (isNew) {
      error = doc.createElement('p');
      error.className = 'field-error tr-set-error';
      error.id = errorId;
      error.setAttribute('data-set-error', input.id);
      // Bajo los campos y antes de «Antes: …»; el del peso va antes que el de las repeticiones.
      var anchor = (input.getAttribute('data-field') === 'weight' && row.querySelector('.tr-set-error')) || row.querySelector('.tr-prev');
      row.insertBefore(error, anchor || null);
    }
    var changed = isNew || error.textContent !== message;
    error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    toggleDescribedBy(input, errorId, true);
    if (changed) announce(message + ' ' + savedText);
  }

  /** Ejercicio efectivo (con la variante de la tarjeta) para conocer la unidad y los límites. */
  function cardExercise(card) {
    var item = plan.byId[card.getAttribute('data-ex')];
    return item ? asVariant(item.exercise, card.getAttribute('data-variant') || BASE_VARIANT) : null;
  }

  /** Al salir de un campo con texto que no es un número («5-»), se muestra lo guardado y el porqué. */
  function settleBadInput(input) {
    var card = input.closest('.tr-ex');
    if (!card) return;
    var field = input.getAttribute('data-field');
    var key = card.getAttribute('data-variant') || BASE_VARIANT;
    var sets = getVariantSets(getExerciseLog(training, date, card.getAttribute('data-ex')), key);
    var set = sets[Number(input.getAttribute('data-set'))];
    var saved = set ? numberOrNull(set[field]) : null;
    input.value = inputNumber(saved);
    setFieldError(input, setEntryMessage(cardExercise(card), field, 'range'), setEntrySavedText(field, saved));
  }

  function setIsDone(exerciseId, key, index) {
    var sets = getVariantSets(getExerciseLog(training, date, exerciseId), key);
    return isSetDone(sets[index] || null);
  }

  /** «Duración (min)»: se guarda en cuanto es válida; si no, se explica y se conserva lo guardado. */
  function handleMinutesInput(input) {
    var parsed = parseMinutes(input.value);
    var error = root.querySelector('#tr-minutes-error');
    if (!parsed.ok) {
      var message = 'Escribe la duración en minutos, un número entero entre 1 y ' + MINUTES_MAX + ' (por ejemplo 55).';
      input.setAttribute('aria-invalid', 'true');
      toggleDescribedBy(input, 'tr-minutes-error', true);
      if (error) {
        var changed = error.hidden || error.textContent !== message;
        error.textContent = message;
        error.hidden = false;
        if (changed) announce(message);
      }
      return;
    }
    input.removeAttribute('aria-invalid');
    toggleDescribedBy(input, 'tr-minutes-error', false);
    if (error) {
      error.textContent = '';
      error.hidden = true;
    }
    var entry = ensureDayLog(training, date, dayKey);
    if (parsed.value === null) delete entry.minutes;
    else entry.minutes = parsed.value;
    entry.updatedAt = new Date().toISOString();
    dirty = true;
    refreshClose();
    setStatusTarget('#tr-close-save');
    queueSave();
  }

  function handleNotesInput(textarea) {
    var entry = ensureDayLog(training, date, dayKey);
    var text = normalizeNotes(textarea.value);
    if (text.trim()) entry.notes = text;
    else delete entry.notes;
    entry.updatedAt = new Date().toISOString();
    dirty = true;
    refreshClose();
    setStatusTarget('#tr-close-save');
    queueSave();
  }

  function cardSelector(card) {
    return '.tr-ex[data-ex="' + card.getAttribute('data-ex') + '"] .tr-ex-save';
  }

  function handleInput(event) {
    var input = event.target;
    if (!input || !input.getAttribute) return;
    if (input.id === 'tr-notes') {
      handleNotesInput(input);
      return;
    }
    if (input.id === 'tr-minutes') {
      handleMinutesInput(input);
      return;
    }
    var field = input.getAttribute('data-field');
    if (field !== 'weight' && field !== 'reps') return;
    var card = input.closest('.tr-ex');
    if (!card) return;
    var exerciseId = card.getAttribute('data-ex');
    var key = card.getAttribute('data-variant') || BASE_VARIANT;
    var setIndex = Number(input.getAttribute('data-set'));
    if (!exerciseId || !isFinite(setIndex) || setIndex < 0) return;
    // A medio escribir («82.», «1e») todavía no hay número: se conserva lo guardado y se espera.
    if (input.validity && input.validity.badInput) return;
    var exercise = cardExercise(card);
    var parsed = parseSetEntry(input.value, field, setFieldMax(exercise, field));
    var value = parsed.value;
    if (parsed.exact) {
      setFieldError(input, '');
    } else {
      // Lo escrito no se puede guardar tal cual: el campo pasa a mostrar lo guardado y se explica el límite.
      input.value = inputNumber(value);
      setFieldError(input, setEntryMessage(exercise, field, parsed.reason), setEntrySavedText(field, value));
    }
    var wasDone = setIsDone(exerciseId, key, setIndex);
    writeSet(training, date, dayKey, exerciseId, key, setIndex, field === 'weight' ? value : undefined, field === 'reps' ? value : undefined);
    dirty = true;
    updateLive();
    setStatusTarget(cardSelector(card));
    queueSave();
    if (field === 'reps' && !wasDone && setIsDone(exerciseId, key, setIndex)) {
      celebrateSet(card, setIndex);
      // con la última serie del plan registrada ya no hay nada que esperar: se celebra y no se arranca el descanso
      if (complete) hideRest();
      else maybeStartRest(exerciseId);
    }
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
    setStatusTarget('.tr-ex[data-ex="' + exerciseId + '"] .tr-ex-save');
    renderCard(exerciseId, key);
    updateLive(true);
    announce('Ejercicio elegido: ' + findVariant(item.exercise, key).name + '.');
    dirty = true;
    persist();
  }

  function setRpe(value) {
    var rpe = normalizeRpe(value);
    var entry = ensureDayLog(training, date, dayKey);
    if (rpe === null) delete entry.rpe;
    else entry.rpe = rpe;
    entry.updatedAt = new Date().toISOString();
    dirty = true;
    refreshClose();
    setStatusTarget('#tr-close-save');
    persist();
  }

  function handleChange(event) {
    var select = event.target;
    if (!select) return;
    if (select.getAttribute && select.hasAttribute('data-variant-choice')) {
      handleVariantChange(select);
      return;
    }
    if (select.name === 'tr-rpe') {
      setRpe(select.value);
      return;
    }
    if (select.id === 'tr-rest-sound') {
      training.settings.restSound = Boolean(select.checked);
      dirty = true;
      setStatusTarget('');
      persist();
      return;
    }
    if (select.id !== 'tr-phase') return;
    var value = select.value;
    training.settings.phase = phaseSettingIsValid(value) ? value : 'auto';
    dirty = true;
    render({ focusPhase: true });
    persist();
  }

  /** Borrar el día: diálogo accesible y, después, el foco vuelve al título (el botón pulsado deja de existir). */
  function resetDay() {
    var message = '<p>Se borrarán las series, las variantes elegidas, el esfuerzo percibido, la duración y las notas de esta fecha. El resto del historial se mantiene.</p><p>Esta acción no se puede deshacer.</p>';
    openDialog({
      title: 'Borrar el registro de este día',
      body: message,
      actions: [
        { value: 'cancel', label: 'Cancelar', kind: 'ghost', autofocus: true },
        { value: 'confirm', label: 'Borrar registro', kind: 'danger' }
      ]
    }).then(function (answer) {
      if (answer !== 'confirm' || disposed) return;
      delete training.logs[date];
      dirty = true;
      hideRest();
      render();
      persist();
      setStatus('Registro de este día borrado.');
      announce('Registro de este día borrado.');
      var title = root.querySelector('#tr-title');
      if (title) title.focus();
    });
  }

  /** «Terminar sesión»: guarda al instante, recoge el cronómetro y resume lo registrado. */
  function finishSession() {
    setStatusTarget('#tr-close-save');
    dirty = true;
    persist();
    hideRest();
    var snapshot = summarize();
    var done = snapshot.plannedSets > 0 && snapshot.doneSets >= snapshot.plannedSets;
    var text;
    if (done) text = 'Sesión guardada. Has registrado todas las series previstas: buen trabajo.';
    else if (snapshot.doneSets === 0 && snapshot.accessorySets === 0) text = 'Todavía no hay series registradas. Puedes volver cuando quieras.';
    else text = 'Sesión guardada: ' + snapshot.doneSets + ' de ' + snapshot.plannedSets + ' series previstas registradas.';
    var note = root.querySelector('#tr-finish-note');
    if (note) note.textContent = text;
    announce(text);
    if (done) {
      var button = root.querySelector('[data-finish]');
      pop(button);
      celebrate(button, { count: 22 });
    }
  }

  function handleClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var tap = target.closest('[data-demo-tap]');
    if (tap && !target.closest('button')) {
      toggleDemo(tap.closest('.tr-demo'));
      return;
    }
    var button = target.closest('button');
    if (!button) return;
    if (button.classList.contains('tr-acc-btn')) {
      var acc = button.closest('.tr-acc');
      if (acc) setAccordion(acc, !acc.classList.contains('is-open'));
      return;
    }
    if (button.hasAttribute('data-demo-toggle')) {
      toggleDemo(button.closest('.tr-demo'));
      return;
    }
    if (button.hasAttribute('data-demo-step')) {
      var figure = button.closest('.tr-demo');
      setDemoPlaying(figure, false);
      stepDemo(figure);
      return;
    }
    if (button.hasAttribute('data-open-evidence')) {
      openEvidence();
      return;
    }
    if (button.hasAttribute('data-finish')) {
      finishSession();
      return;
    }
    if (button.hasAttribute('data-rest')) {
      var action = button.getAttribute('data-rest');
      if (action === 'skip') skipRest();
      else adjustRest(Number(action) || 0);
      return;
    }
    if (button.hasAttribute('data-rpe-clear')) {
      var radios = root.querySelectorAll('input[name="tr-rpe"]');
      for (var r = 0; r < radios.length; r += 1) radios[r].checked = false;
      setRpe(null);
      return;
    }
    if (button.hasAttribute('data-reset')) {
      resetDay();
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
    var wasDone = setIsDone(exerciseId, key, index);
    writeSet(training, date, dayKey, exerciseId, key, index, weight, reps);
    var weightInput = card.querySelector('input[data-field="weight"][data-set="' + index + '"]');
    var repsInput = card.querySelector('input[data-field="reps"][data-set="' + index + '"]');
    if (weightInput) {
      weightInput.value = inputNumber(weight);
      setFieldError(weightInput, '');
    }
    if (repsInput) {
      repsInput.value = inputNumber(reps);
      setFieldError(repsInput, '');
    }
    dirty = true;
    updateLive();
    setStatusTarget(cardSelector(card));
    queueSave();
    if (!wasDone) {
      celebrateSet(card, index);
      maybeStartRest(exerciseId);
    }
  }

  function isSetField(target) {
    if (!target || !target.getAttribute) return false;
    var field = target.getAttribute('data-field');
    return field === 'weight' || field === 'reps';
  }

  function handleKeydown(event) {
    unlockAudio();
    if (event.key !== 'Enter') return;
    if (!isSetField(event.target)) return;
    event.preventDefault();
    event.target.blur();
  }

  function handleFocusOut(event) {
    var target = event.target;
    if (isSetField(target) && target.validity && target.validity.badInput) settleBadInput(target);
    if (isSetField(target) || (target && (target.id === 'tr-notes' || target.id === 'tr-minutes'))) flushSave();
  }

  /** Una foto que no carga (sin red o ausente) no deja un hueco roto: la demostración se oculta. */
  function handleMediaError(event) {
    var target = event.target;
    if (!target || target.tagName !== 'IMG' || !target.closest) return;
    var figure = target.closest('.tr-demo');
    if (figure) figure.hidden = true;
  }

  function handleMediaLoad(event) {
    var target = event.target;
    if (!target || target.tagName !== 'IMG' || !target.closest) return;
    target.classList.add('is-loaded');
    var frame = target.closest('.tr-demo-frame');
    if (frame) frame.classList.add('is-loaded');
  }

  function handleVisibility() {
    if (typeof doc.visibilityState === 'string' && doc.visibilityState === 'hidden') {
      saveImmediately();
      return;
    }
    tickRest();
  }

  function destroy() {
    if (disposed) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveImmediately();
    disposed = true;
    stopRestTimers();
    if (demoTimer) {
      clearInterval(demoTimer);
      demoTimer = null;
    }
    if (announceTimer) {
      clearTimeout(announceTimer);
      announceTimer = null;
    }
    rest = null;
    if (audioContext && typeof audioContext.close === 'function') {
      try { audioContext.close(); } catch (error) { /* ya cerrado */ }
    }
    audioContext = null;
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
    root.innerHTML = '<div class="training"><section class="tr-panel"><p class="eyebrow"><i></i>Entrenamiento</p><h2 class="tr-title" id="tr-title" tabindex="-1">Día no reconocido</h2><p>No hay una rutina para el día indicado. Usa uno de los días del plan.</p></section></div>';
    mountedRoots.set(root, api);
    return api;
  }

  root.addEventListener('input', handleInput, listenerOptions);
  root.addEventListener('change', handleChange, listenerOptions);
  root.addEventListener('click', handleClick, listenerOptions);
  root.addEventListener('keydown', handleKeydown, listenerOptions);
  root.addEventListener('pointerdown', unlockAudio, listenerOptions);
  root.addEventListener('focusout', handleFocusOut, listenerOptions);
  // error y load no burbujean: se escuchan en la fase de captura.
  root.addEventListener('error', handleMediaError, captureOptions);
  root.addEventListener('load', handleMediaLoad, captureOptions);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', saveImmediately, listenerOptions);
  if (doc.addEventListener) doc.addEventListener('visibilitychange', handleVisibility, listenerOptions);
  demoTimer = setInterval(tickDemos, 2800);

  render();
  mountedRoots.set(root, api);
  return api;
}

/**
 * Series hechas en la fecha: { sets, exercises }. Cuenta todo lo registrado en el día
 * (el tipo de sesión con el que se anotó es irrelevante: el trabajo hecho es trabajo hecho).
 */
export function trainingSummary(ctx) {
  var result = { sets: 0, exercises: 0 };
  try {
    if (!ctx || !isPlainObject(ctx.state) || !parseISODate(ctx.date)) return result;
    var training = ctx.state[NS];
    if (!isPlainObject(training) || !isPlainObject(training.logs)) return result;
    var summary = summarizeEntry(getDayLog(training, ctx.date));
    result.sets = summary.sets;
    result.exercises = summary.exercises;
  } catch (error) {
    // Datos corruptos: se informa de 0 en lugar de romper el panel que lo consulta.
  }
  return result;
}

/** Solo para las pruebas: lógica pura sin DOM. */
export var __testing = {
  BASE: BASE,
  DAYS: DAYS,
  DAY_KEYS: DAY_KEYS,
  EVIDENCE: EVIDENCE,
  EVIDENCE_MAP: EVIDENCE_MAP,
  photoByName: photoByName,
  exercisePhotos: exercisePhotos,
  buildPlan: buildPlan,
  estimateMinutes: estimateMinutes,
  resolvePhase: resolvePhase,
  ensureState: ensureState,
  ensureDayLog: ensureDayLog,
  writeSet: writeSet,
  lookupExercise: lookupExercise,
  recordKindsFor: recordKindsFor,
  recordCheck: recordCheck,
  historyBests: historyBests,
  variantSessions: variantSessions,
  recentSessions: recentSessions,
  setMetric: setMetric,
  epley: epley,
  trendText: trendText,
  sparklineSvg: sparklineSvg,
  normalizeRpe: normalizeRpe,
  normalizeNotes: normalizeNotes,
  normalizeMinutes: normalizeMinutes,
  parseMinutes: parseMinutes,
  MINUTES_MAX: MINUTES_MAX,
  mentionsPain: mentionsPain,
  closeAdvice: closeAdvice,
  restRemainingSeconds: restRemainingSeconds,
  restFraction: restFraction,
  shiftRest: shiftRest,
  formatClock: formatClock,
  summarizeEntry: summarizeEntry,
  unitInline: unitInline,
  exerciseStats: exerciseStats,
  progressionMessage: progressionMessage,
  computeRecords: computeRecords,
  returnLoad: returnLoad,
  coachTips: coachTips,
  mondayOf: mondayOf,
  addDays: addDays,
  asVariant: asVariant,
  buildVariants: buildVariants,
  setFieldMax: setFieldMax,
  parseSetEntry: parseSetEntry,
  setEntryMessage: setEntryMessage,
  setEntrySavedText: setEntrySavedText,
  workText: workText,
  exerciseFeedbackHtml: exerciseFeedbackHtml,
  NOTES_MAX: NOTES_MAX
};
