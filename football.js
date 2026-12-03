/* football.js — carga total del futbolista y ficha de partido (lógica pura, sin DOM).
 *
 * Estado (contrato compartido con el resto de módulos):
 *   state.football = { sessions: { 'YYYY-MM-DD': {
 *     kind: 'match' | 'team', minutes: 0–150, rpe: 1–10, updatedAt: ISO,
 *     position?, goalsFor? 0–30, goalsAgainst? 0–30, goals? 0–10, assists? 0–10,
 *     feel? 1–5, pain?: zonas[], notes? ≤300 } } }
 *   Gimnasio (opcional): state.training.logs[fecha].minutes (1–240) junto a .rpe (1–10).
 *
 * Carga de una sesión = minutos × esfuerzo percibido (sRPE), en unidades arbitrarias (UA).
 * Carga del día = fútbol + gimnasio. Si una sesión de gimnasio no tiene duración se estima
 * por tipo de sesión (y se marca); si no tiene esfuerzo, no se cuenta (y se avisa).
 * Relación aguda:crónica = carga de la semana / media de las 4 semanas anteriores; solo se
 * calcula con registros en al menos 3 de esas 4 semanas.
 *
 * No importa state.js (state.js importa este módulo para validar y normalizar).
 */
import { dayType, monday, shift, weekday } from "./planner.js";

/* ------------------------------- catálogos -------------------------------- */
export const KINDS = Object.freeze({ match: "Partido", team: "Entreno con el equipo" });
export const POSITIONS = Object.freeze({
  portero: "Portero",
  central: "Central",
  lateral: "Lateral",
  mediocentro: "Mediocentro",
  mediapunta: "Mediapunta",
  extremo: "Extremo",
  delantero: "Delantero",
});
export const PAIN_ZONES = Object.freeze({
  isquios: "Isquiotibiales",
  aductor: "Aductor",
  cuadriceps: "Cuádriceps",
  gemelo: "Gemelo",
  tobillo: "Tobillo",
  rodilla: "Rodilla",
  cadera: "Cadera",
  espalda: "Espalda",
  otro: "Otra zona",
});
/** Escala de esfuerzo percibido (la misma que el cierre de sesión de Entrenamiento). */
export const RPE_LABELS = Object.freeze({
  1: "Muy suave",
  2: "Suave",
  3: "Ligero",
  4: "Algo exigente",
  5: "Moderado",
  6: "Exigente",
  7: "Duro",
  8: "Muy duro",
  9: "Casi al límite",
  10: "Máximo",
});
export const FEEL_LABELS = Object.freeze({ 1: "Muy mal", 2: "Mal", 3: "Normal", 4: "Bien", 5: "Muy bien" });
export const RESULT_LABELS = Object.freeze({ win: "Victoria", draw: "Empate", loss: "Derrota" });
export const LIMITS = Object.freeze({ minutes: 150, gymMinutes: 240, teamGoals: 30, ownGoals: 10, notes: 300 });
/**
 * Duración estimada de una sesión de gimnasio sin duración anotada, por tipo de sesión
 * (la duración orientativa de cada sesión del plan de Entrenamiento).
 */
export const GYM_MINUTES = Object.freeze({
  strength: 60,
  core: 50,
  football: 45,
  match: 30,
  activation: 25,
  recovery: 40,
  rest: 20,
});
/** Horas de sueño a partir de las cuales un partido cuenta como «bien dormido». */
export const SLEEP_HOURS = 8;
/** Partidos mínimos en cada grupo (con y sin SLEEP_HOURS) para comparar la sensación. */
export const SLEEP_MIN_MATCHES = 3;

/** Zonas de la relación aguda:crónica, con un consejo concreto y orientativo. */
export const ZONES = Object.freeze({
  low: {
    label: "Por debajo de lo habitual",
    advice:
      "Si no es una semana de descanso buscada, recupera el ritmo poco a poco: añade una serie a los ejercicios principales o una sesión suave, sin intentar compensar todo de golpe.",
  },
  ok: {
    label: "En tu rango",
    advice: "Sigue con el plan: tu carga se parece a la de las últimas semanas. Es un buen momento para progresar las cargas poco a poco.",
  },
  high: {
    label: "Subida notable",
    advice:
      "Estás bastante por encima de lo habitual: en la próxima sesión de gimnasio quita la última serie de los ejercicios de pierna y procura dormir 8 horas.",
  },
  spike: {
    label: "Subida brusca",
    advice:
      "La carga ha subido mucho de golpe: cambia la próxima sesión de fuerza por una de core o recuperación y no añadas sesiones extra esta semana. Si notas molestias, coméntalo con tu entrenador.",
  },
});
export const ZONE_LIMITS = Object.freeze({ low: 0.8, high: 1.3, spike: 1.5 });
export const NOT_MEDICAL = "Es una orientación basada en lo que registras, no un diagnóstico.";

/* ------------------------------- utilidades ------------------------------- */
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
/** Fecha civil válida 'YYYY-MM-DD' (copia local: este módulo no importa state.js). */
export function isDateKey(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const opt = (v, check) => v === undefined || check(v);
const round1 = (n) => Math.round(n * 10) / 10;
const mean = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);

/* ------------------------------- validación ------------------------------- */
const KIND_KEYS = Object.keys(KINDS);
const POSITION_KEYS = Object.keys(POSITIONS);
const PAIN_KEYS = Object.keys(PAIN_ZONES);
const SESSION_FIELDS = [
  "kind",
  "minutes",
  "rpe",
  "updatedAt",
  "position",
  "goalsFor",
  "goalsAgainst",
  "goals",
  "assists",
  "feel",
  "pain",
  "notes",
];

export function validSession(s) {
  return (
    isRecord(s) &&
    KIND_KEYS.includes(s.kind) &&
    isInt(s.minutes, 0, LIMITS.minutes) &&
    isInt(s.rpe, 1, 10) &&
    typeof s.updatedAt === "string" &&
    s.updatedAt.length <= 40 &&
    Number.isFinite(Date.parse(s.updatedAt)) &&
    opt(s.position, (v) => POSITION_KEYS.includes(v)) &&
    opt(s.goalsFor, (v) => isInt(v, 0, LIMITS.teamGoals)) &&
    opt(s.goalsAgainst, (v) => isInt(v, 0, LIMITS.teamGoals)) &&
    opt(s.goals, (v) => isInt(v, 0, LIMITS.ownGoals)) &&
    opt(s.assists, (v) => isInt(v, 0, LIMITS.ownGoals)) &&
    opt(s.feel, (v) => isInt(v, 1, 5)) &&
    opt(
      s.pain,
      (v) => Array.isArray(v) && v.length <= PAIN_KEYS.length && v.every((z) => PAIN_KEYS.includes(z)) && new Set(v).size === v.length,
    ) &&
    opt(s.notes, (v) => typeof v === "string" && v.length <= LIMITS.notes)
  );
}

/** ¿Es válida la sección state.football? (sección opcional del estado). */
export function validFootball(f) {
  if (!isRecord(f)) return false;
  if (f.sessions === undefined) return true;
  return isRecord(f.sessions) && Object.entries(f.sessions).every(([d, s]) => isDateKey(d) && validSession(s));
}

/** Copia solo los campos conocidos (lo que se guarda y exporta). No lanza con datos raros. */
export function normalizeFootball(f) {
  const sessions = {};
  const source = isRecord(f) && isRecord(f.sessions) ? f.sessions : {};
  for (const [d, s] of Object.entries(source)) {
    if (!isDateKey(d) || !isRecord(s)) continue;
    const out = {};
    for (const k of SESSION_FIELDS) if (s[k] !== undefined) out[k] = Array.isArray(s[k]) ? [...s[k]] : s[k];
    sessions[d] = out;
  }
  return { sessions };
}

/* ----------------------------- ficha de sesión ----------------------------- */
const text = (v) => String(v ?? "").trim();
const intField = (v) => (/^\d{1,3}$/.test(text(v)) ? Number(text(v)) : null);
const blank = (v) => text(v) === "";

/**
 * Valida la ficha (valores de formulario, como texto). `today` impide fechas futuras.
 * Devuelve { ok: true, value } (sin updatedAt) o { ok: false, errors: { campo: mensaje } }.
 * Posición, resultado, goles y asistencias solo se guardan en los partidos.
 */
export function parseSession(raw, date, today) {
  const errors = {};
  if (!isDateKey(date)) errors.date = "Elige una fecha válida.";
  else if (today && date > today) errors.date = "No se puede anotar una sesión de una fecha futura.";
  const kind = text(raw?.kind);
  if (!KIND_KEYS.includes(kind)) errors.kind = "Elige si fue un partido o un entreno con el equipo.";
  const match = kind === "match";
  const minutes = intField(raw?.minutes);
  if (minutes === null || minutes > LIMITS.minutes)
    errors.minutes = match
      ? "Escribe los minutos que jugaste, entre 0 y 150 (por ejemplo 75; 0 si no saliste)."
      : "Escribe los minutos del entreno, entre 0 y 150 (por ejemplo 90).";
  const rpe = intField(raw?.rpe);
  if (rpe === null || rpe < 1 || rpe > 10) errors.rpe = "Elige el esfuerzo de la sesión, de 1 a 10.";

  const value = { kind, minutes, rpe };
  if (match) {
    const position = text(raw?.position);
    if (position && !POSITION_KEYS.includes(position)) errors.position = "Elige una posición de la lista.";
    else if (position) value.position = position;

    const goalsFor = intField(raw?.goalsFor);
    const goalsAgainst = intField(raw?.goalsAgainst);
    const forBlank = blank(raw?.goalsFor);
    const againstBlank = blank(raw?.goalsAgainst);
    if (!forBlank && (goalsFor === null || goalsFor > LIMITS.teamGoals)) errors.goalsFor = "Escribe los goles a favor, entre 0 y 30.";
    if (!againstBlank && (goalsAgainst === null || goalsAgainst > LIMITS.teamGoals))
      errors.goalsAgainst = "Escribe los goles en contra, entre 0 y 30.";
    if (forBlank && !againstBlank && !errors.goalsAgainst) errors.goalsFor = "Escribe también los goles a favor (0 si no marcasteis).";
    if (againstBlank && !forBlank && !errors.goalsFor) errors.goalsAgainst = "Escribe también los goles en contra (0 si no os marcaron).";
    const scored = !forBlank && !againstBlank && !errors.goalsFor && !errors.goalsAgainst;
    if (scored) Object.assign(value, { goalsFor, goalsAgainst });

    for (const [key, what] of [
      ["goals", "tus goles"],
      ["assists", "tus asistencias"],
    ]) {
      if (blank(raw?.[key])) continue;
      const n = intField(raw?.[key]);
      if (n === null || n > LIMITS.ownGoals) errors[key] = `Escribe ${what}, entre 0 y 10.`;
      else if (scored && n > goalsFor)
        errors[key] = `${what[0].toUpperCase() + what.slice(1)} no pueden superar los goles a favor (${goalsFor}).`;
      else value[key] = n;
    }
  }

  if (!blank(raw?.feel)) {
    const feel = intField(raw?.feel);
    if (feel === null || feel < 1 || feel > 5) errors.feel = "La sensación va de 1 a 5.";
    else value.feel = feel;
  }
  const painList = Array.isArray(raw?.pain) ? raw.pain : raw?.pain === undefined || raw?.pain === null || raw?.pain === "" ? [] : [raw.pain];
  const pain = [...new Set(painList.map(text).filter(Boolean))];
  if (pain.some((z) => !PAIN_KEYS.includes(z))) errors.pain = "Elige las molestias de la lista.";
  else if (pain.length) value.pain = PAIN_KEYS.filter((z) => pain.includes(z)); // orden fijo
  const notes = String(raw?.notes ?? "").replace(/\r\n?/g, "\n").trim();
  if (notes.length > LIMITS.notes) errors.notes = `Las notas admiten hasta ${LIMITS.notes} caracteres (llevas ${notes.length}).`;
  else if (notes) value.notes = notes;

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value };
}

export function getSession(state, date) {
  const s = state?.football?.sessions?.[date];
  return isRecord(s) && KIND_KEYS.includes(s.kind) ? s : null;
}

/** Valida y guarda la ficha de `date`. Devuelve el resultado de parseSession. */
export function saveSession(state, date, raw, today, now = new Date()) {
  const parsed = parseSession(raw, date, today);
  if (!parsed.ok) return parsed;
  const football = isRecord(state.football) ? state.football : (state.football = {});
  if (!isRecord(football.sessions)) football.sessions = {};
  football.sessions[date] = { ...parsed.value, updatedAt: now.toISOString() };
  return { ok: true, value: football.sessions[date] };
}

export function removeSession(state, date) {
  const sessions = state?.football?.sessions;
  if (!isRecord(sessions) || !has(sessions, date)) return false;
  delete sessions[date];
  return true;
}

/** 'win' | 'draw' | 'loss' | null (sin resultado o no es un partido). */
export function resultOf(s) {
  if (!s || s.kind !== "match" || !Number.isInteger(s.goalsFor) || !Number.isInteger(s.goalsAgainst)) return null;
  return s.goalsFor > s.goalsAgainst ? "win" : s.goalsFor < s.goalsAgainst ? "loss" : "draw";
}

/** ¿Son los minutos de este partido los más altos de todos los registrados? (Necesita algún partido anterior.) */
export function isMinutesRecord(state, date, minutes) {
  if (!Number.isInteger(minutes)) return false;
  const others = Object.entries(state?.football?.sessions || {})
    .filter(([d, s]) => d !== date && isRecord(s) && s.kind === "match" && Number.isInteger(s.minutes))
    .map(([, s]) => s.minutes);
  return others.length > 0 && minutes > Math.max(...others);
}

/** Posición del partido más reciente (para proponerla en la ficha nueva). */
export function lastPosition(state, before = "9999-12-31") {
  const found = Object.entries(state?.football?.sessions || {})
    .filter(([d, s]) => d < before && isRecord(s) && s.kind === "match" && POSITION_KEYS.includes(s.position))
    .sort(([a], [b]) => b.localeCompare(a))[0];
  return found ? found[1].position : "";
}

/* --------------------------------- carga --------------------------------- */
/** Carga de una sesión de fútbol (minutos × esfuerzo) o 0 si no es válida. */
export function sessionLoad(s) {
  return s && Number.isInteger(s.minutes) && Number.isInteger(s.rpe) ? s.minutes * s.rpe : 0;
}

/** Series hechas (repeticiones > 0) en un registro de gimnasio, en el ejercicio principal y sus variantes. */
function gymSets(entry) {
  let total = 0;
  const done = (sets) => (Array.isArray(sets) ? sets.filter((x) => isRecord(x) && Number(x.reps) > 0).length : 0);
  for (const log of Object.values(isRecord(entry?.exercises) ? entry.exercises : {})) {
    if (!isRecord(log)) continue;
    total += done(log.sets);
    if (isRecord(log.variants)) for (const v of Object.values(log.variants)) total += done(v?.sets);
  }
  return total;
}

/**
 * Sesión de gimnasio de una fecha: null si no hay nada registrado; si no,
 * { rpe, minutes, estimated, counted, missingRpe, load, sets, type }.
 */
export function gymSession(state, date) {
  const entry = state?.training?.logs?.[date];
  if (!isRecord(entry)) return null;
  const rpe = Number.isFinite(entry.rpe) && entry.rpe >= 1 && entry.rpe <= 10 ? Math.round(entry.rpe) : null;
  const logged = isInt(entry.minutes, 1, LIMITS.gymMinutes) ? entry.minutes : null;
  const sets = gymSets(entry);
  if (rpe === null && logged === null && sets === 0) return null;
  const type = has(GYM_MINUTES, entry.day) ? entry.day : dayType(state, date);
  const minutes = logged ?? GYM_MINUTES[type] ?? GYM_MINUTES.strength;
  const counted = rpe !== null;
  return { rpe, minutes, estimated: logged === null, counted, missingRpe: !counted, load: counted ? rpe * minutes : 0, sets, type };
}

/** Carga de un día: { date, gym, team, match, total, sessions, estimated, missingRpe, football, gymSession }. */
export function dayLoad(state, date) {
  const fb = getSession(state, date);
  const g = gymSession(state, date);
  const out = { date, gym: 0, team: 0, match: 0, total: 0, sessions: 0, estimated: false, missingRpe: false, football: fb, gymSession: g };
  if (fb && validSession(fb)) {
    out[fb.kind] += sessionLoad(fb);
    out.sessions += 1;
  }
  if (g?.counted) {
    out.gym = g.load;
    out.sessions += 1;
    out.estimated = g.estimated;
  }
  if (g?.missingRpe) out.missingRpe = true;
  out.total = out.gym + out.team + out.match;
  return out;
}

/** Carga de la semana (lunes a domingo) que contiene `date`. */
export function weekLoad(state, date) {
  const start = monday(date);
  const days = Array.from({ length: 7 }, (_, i) => dayLoad(state, shift(start, i)));
  const sum = (k) => days.reduce((s, d) => s + d[k], 0);
  return {
    start,
    end: shift(start, 6),
    days,
    gym: sum("gym"),
    team: sum("team"),
    match: sum("match"),
    total: sum("total"),
    sessions: sum("sessions"),
    estimated: days.filter((d) => d.estimated).length,
    missingRpe: days.filter((d) => d.missingRpe).length,
    hasData: days.some((d) => d.sessions > 0),
  };
}

/** Zona de una relación aguda:crónica. */
export function zoneFor(ratio) {
  if (!Number.isFinite(ratio)) return null;
  if (ratio < ZONE_LIMITS.low) return "low";
  if (ratio <= ZONE_LIMITS.high) return "ok";
  if (ratio <= ZONE_LIMITS.spike) return "high";
  return "spike";
}

/**
 * Relación carga aguda:crónica de la semana de `date`: semana actual / media de las 4
 * anteriores (suma / 4). Solo se calcula con registros en al menos 3 de esas 4 semanas.
 */
export function loadRatio(state, date) {
  const current = weekLoad(state, date);
  const previous = [4, 3, 2, 1].map((k) => weekLoad(state, shift(current.start, -7 * k)));
  const weeksWithData = previous.filter((w) => w.hasData).length;
  const chronic = previous.reduce((s, w) => s + w.total, 0) / 4;
  const enough = weeksWithData >= 3 && chronic > 0;
  const ratio = enough ? Math.round((current.total / chronic) * 100) / 100 : null;
  return { current, previous, weeksWithData, chronic: Math.round(chronic), enough, ratio, zone: zoneFor(ratio) };
}

/** Días transcurridos de la semana de `date` hasta `today` (0 si la semana es futura, 7 si ya terminó). */
export function daysElapsed(date, today) {
  if (!isDateKey(date) || !isDateKey(today)) return 7;
  const start = monday(date);
  if (today < start) return 0;
  if (today > shift(start, 6)) return 7;
  return weekday(today) + 1;
}

/** Días hasta el próximo partido según el planificador (0 = ese mismo día), o null en 7 días. */
export function nextMatchIn(state, date) {
  for (let i = 0; i <= 7; i++) if (dayType(state, shift(date, i)) === "match") return i;
  return null;
}

/**
 * Todo lo que necesita la tarjeta «Carga de la semana»: relación, zona, consejo y avisos.
 * notes: textos sobre sesiones estimadas, sin esfuerzo y semana en curso.
 */
export function loadReport(state, date, today = date) {
  const r = loadRatio(state, date);
  const w = r.current;
  const elapsed = daysElapsed(date, today);
  const notes = [];
  if (w.missingRpe)
    notes.push(
      `${w.missingRpe === 1 ? "Una sesión de gimnasio no tiene" : `${w.missingRpe} sesiones de gimnasio no tienen`} el esfuerzo anotado y no ${w.missingRpe === 1 ? "cuenta" : "cuentan"}: valóra${w.missingRpe === 1 ? "la" : "las"} al cerrar la sesión en Entrenamiento.`,
    );
  if (w.estimated)
    notes.push(
      `La duración de ${w.estimated === 1 ? "una sesión de gimnasio es estimada" : `${w.estimated} sesiones de gimnasio es estimada`} según el tipo de sesión: anota la duración real al cerrar la sesión.`,
    );
  let advice;
  if (!r.enough)
    advice = `Faltan semanas para comparar: hacen falta registros en al menos 3 de las 4 semanas anteriores (ahora hay ${r.weeksWithData}). Mientras tanto, anota el esfuerzo de cada sesión.`;
  else {
    advice = ZONES[r.zone].advice;
    if (r.zone === "low" && elapsed < 7)
      advice = `La semana aún no ha terminado (día ${elapsed} de 7): es normal ir por debajo hasta el domingo. ` + advice;
  }
  return { ...r, elapsed, notes, advice, label: r.zone ? ZONES[r.zone].label : "Faltan semanas para comparar" };
}

/** Las `count` semanas que terminan en la de `date` (más antigua primero). */
export function weeklyLoads(state, date, count = 8) {
  const last = monday(date);
  return Array.from({ length: count }, (_, i) => {
    const w = weekLoad(state, shift(last, -7 * (count - 1 - i)));
    return { start: w.start, gym: w.gym, team: w.team, match: w.match, total: w.total, sessions: w.sessions, missingRpe: w.missingRpe, estimated: w.estimated, hasData: w.hasData };
  });
}

/* ------------------------------- temporada ------------------------------- */
/** Temporada de julio a junio que contiene `date`: { start, end, label: '2026/27' }. */
export function seasonBounds(date) {
  const [y, m] = date.split("-").map(Number);
  const first = m >= 7 ? y : y - 1;
  return { start: `${first}-07-01`, end: `${first + 1}-06-30`, label: `${first}/${String(first + 1).slice(2)}` };
}

const sortedSessions = (state, from, to) =>
  Object.entries(state?.football?.sessions || {})
    .filter(([d, s]) => isDateKey(d) && d >= from && d <= to && validSession(s))
    .sort(([a], [b]) => a.localeCompare(b));

/**
 * Resumen de la temporada hasta `date`: partidos, minutos, goles, asistencias, victorias,
 * empates y derrotas, sensación media, molestias más repetidas y los últimos 5 partidos.
 */
export function seasonSummary(state, date) {
  const season = seasonBounds(date);
  const all = sortedSessions(state, season.start, date);
  const matches = all.filter(([, s]) => s.kind === "match");
  const sum = (k) => matches.reduce((t, [, s]) => t + (Number.isInteger(s[k]) ? s[k] : 0), 0);
  const results = { win: 0, draw: 0, loss: 0 };
  for (const [, s] of matches) {
    const r = resultOf(s);
    if (r) results[r] += 1;
  }
  const feels = matches.map(([, s]) => s.feel).filter((f) => Number.isInteger(f));
  const painCount = {};
  for (const [, s] of all) for (const z of s.pain || []) painCount[z] = (painCount[z] || 0) + 1;
  const pain = Object.entries(painCount)
    .map(([zone, count]) => ({ zone, label: PAIN_ZONES[zone], count }))
    .sort((a, b) => b.count - a.count || PAIN_KEYS.indexOf(a.zone) - PAIN_KEYS.indexOf(b.zone));
  const team = all.filter(([, s]) => s.kind === "team");
  return {
    ...season,
    until: date,
    matches: matches.length,
    minutes: sum("minutes"),
    goals: sum("goals"),
    assists: sum("assists"),
    wins: results.win,
    draws: results.draw,
    losses: results.loss,
    withResult: results.win + results.draw + results.loss,
    feelAvg: feels.length ? round1(mean(feels)) : null,
    feelCount: feels.length,
    pain: pain.slice(0, 3),
    teamSessions: team.length,
    teamMinutes: team.reduce((t, [, s]) => t + s.minutes, 0),
    recent: matches
      .slice(-5)
      .reverse()
      .map(([d, s]) => ({ date: d, ...s, result: resultOf(s) })),
  };
}

/**
 * Sensación media de los partidos según el sueño de la noche anterior (check-in del mismo
 * día del partido). Solo se compara con al menos SLEEP_MIN_MATCHES partidos en cada grupo.
 */
export function sleepFeel(state, date = "9999-12-31") {
  const long = [];
  const short = [];
  for (const [d, s] of Object.entries(state?.football?.sessions || {})) {
    if (d > date || !isRecord(s) || s.kind !== "match" || !isInt(s.feel, 1, 5)) continue;
    const hours = state?.checkins?.[d]?.sleepHours;
    if (!Number.isFinite(hours)) continue;
    (hours >= SLEEP_HOURS ? long : short).push(s.feel);
  }
  const enough = long.length >= SLEEP_MIN_MATCHES && short.length >= SLEEP_MIN_MATCHES;
  const fmt = (v) => String(round1(v)).replace(".", ",");
  return {
    long: { n: long.length, avg: long.length ? round1(mean(long)) : null },
    short: { n: short.length, avg: short.length ? round1(mean(short)) : null },
    enough,
    text: enough
      ? `Sensación media con ${SLEEP_HOURS} h o más de sueño: ${fmt(mean(long))}; con menos: ${fmt(mean(short))}.`
      : `Con al menos ${SLEEP_MIN_MATCHES} partidos con check-in de ${SLEEP_HOURS} h o más de sueño y otros ${SLEEP_MIN_MATCHES} con menos, verás si dormir bien cambia tu sensación (ahora: ${long.length} y ${short.length}).`,
  };
}
