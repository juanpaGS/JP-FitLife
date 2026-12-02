export const days = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];
// [título, etiqueta corta, descripción]
export const sessions = {
  strength: [
    "Fuerza para el campo",
    "Fuerza",
    "Fuerza de piernas y control a una pierna para ganar impulso en cada zancada.",
  ],
  core: [
    "Core y estabilidad",
    "Core",
    "Trabaja el control del tronco para frenar, girar y mantener el equilibrio en los duelos.",
  ],
  football: [
    "Entrenamiento de fútbol",
    "Fútbol",
    "Hoy toca entrenar con el equipo. Organiza las comidas en torno al entrenamiento.",
  ],
  match: [
    "Día de partido",
    "Partido",
    "Guarda la energía para el campo y deja preparada la recuperación para después del partido.",
  ],
  activation: [
    "Activación prepartido",
    "Activación",
    "Una sesión breve y suave para llegar al partido con las piernas frescas.",
  ],
  recovery: [
    "Recuperación activa",
    "Recuperación",
    "Dedica el día a moverte con suavidad y a recuperar sensaciones tras el partido.",
  ],
  rest: [
    "Descanso programado",
    "Descanso",
    "Hoy no hay sesión programada: dale espacio a la recuperación antes de la siguiente.",
  ],
};
export const asDate = (key) => new Date(key + "T12:00:00");
export const dateKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export const weekday = (key) => (asDate(key).getDay() + 6) % 7;
export function shift(key, by) {
  const d = asDate(key);
  d.setDate(d.getDate() + by);
  return dateKey(d);
}
export const monday = (key) => shift(key, -weekday(key));
export function matchFor(state, key) {
  return state.matches?.[monday(key)] ?? -1;
}

/* ---------------------------------------------------------------------------
 * Tipo de sesión de cada día.
 *
 * Los días "fijos" (partido, equipo, víspera, recuperación, sin gimnasio) se
 * deciden por separado. Los días de gimnasio libres reparten como mucho dos
 * sesiones de fuerza por semana y nunca en días consecutivos, tampoco entre
 * dos semanas (domingo y lunes). Para que el espaciado no dependa de qué
 * semana se consulte, la secuencia se calcula en orden desde un lunes fijo y
 * se memoriza mientras no cambie el calendario.
 *
 * Internamente se trabaja con números de día (días desde 1970-01-01, UTC): el
 * calendario es civil y no se ve afectado por el cambio de hora.
 * ------------------------------------------------------------------------ */
const DAY_MS = 86400000;
const dayNumber = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};
// 1970-01-01 fue jueves (índice 3 con la semana empezando en lunes).
const weekdayOf = (n) => (((n + 3) % 7) + 7) % 7;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ANCHOR = dayNumber("2024-01-01"); // lunes
const MAX_WEEKS = 5200; // ~100 años; más allá no se encadena el espaciado

function weekdaySet(list) {
  return new Set(
    (Array.isArray(list) ? list : []).filter(
      (i) => Number.isInteger(i) && i >= 0 && i < 7,
    ),
  );
}

function buildCalendar(state) {
  const gym = weekdaySet(state?.profile?.gymDays);
  const football = weekdaySet(state?.profile?.footballDays);
  const matchByWeek = new Map();
  for (const [key, value] of Object.entries(state?.matches || {})) {
    if (!KEY_RE.test(key) || !Number.isInteger(value) || value < 0 || value > 6)
      continue;
    const n = dayNumber(key);
    if (weekdayOf(n) === 0) matchByWeek.set(n, value);
  }
  const isMatch = (n) => {
    const w = weekdayOf(n);
    return matchByWeek.get(n - w) === w;
  };
  const fixed = (n) => {
    const w = weekdayOf(n);
    if (isMatch(n)) return "match";
    if (football.has(w)) return "football";
    if (isMatch(n - 1)) return "recovery";
    if (isMatch(n + 1)) return gym.has(w) ? "activation" : "rest";
    if (!gym.has(w)) return "rest";
    return null;
  };
  // Días de fuerza de la semana que empieza en `start`. `carry` indica si el
  // domingo anterior fue de fuerza (el espaciado cruza el cambio de semana).
  const strengthDays = (start, carry) => {
    const found = [];
    let previous = carry ? -1 : -4;
    for (let i = 0; i < 7; i++) {
      const n = start + i;
      if (fixed(n)) continue;
      const allowed =
        i - previous >= 2 &&
        found.length < 2 &&
        !football.has(weekdayOf(n + 1)) &&
        !isMatch(n + 2);
      if (allowed) {
        previous = i;
        found.push(n);
      }
    }
    return found;
  };
  const strength = new Set();
  let computedWeeks = 0; // semanas ya calculadas desde ANCHOR
  const ensure = (weeks) => {
    for (; computedWeeks <= weeks; computedWeeks++) {
      const start = ANCHOR + computedWeeks * 7;
      for (const n of strengthDays(start, strength.has(start - 1)))
        strength.add(n);
    }
  };
  const type = (n) => {
    const scheduled = fixed(n);
    if (scheduled) return scheduled;
    const start = n - weekdayOf(n);
    const weeks = (start - ANCHOR) / 7;
    if (weeks >= 0 && weeks <= MAX_WEEKS) {
      ensure(weeks);
      return strength.has(n) ? "strength" : "core";
    }
    return strengthDays(start, false).includes(n) ? "strength" : "core";
  };
  return { type };
}

let cached = { signature: "", calendar: null };
function calendarFor(state) {
  const signature = [
    JSON.stringify(state?.profile?.gymDays ?? []),
    JSON.stringify(state?.profile?.footballDays ?? []),
    JSON.stringify(state?.matches ?? {}),
  ].join("|");
  if (cached.signature !== signature)
    cached = { signature, calendar: buildCalendar(state) };
  return cached.calendar;
}

export function dayType(state, key) {
  if (typeof key !== "string" || !KEY_RE.test(key)) return "rest";
  return calendarFor(state).type(dayNumber(key));
}

/**
 * Tipo de sesión que se muestra para un día. Un registro de entrenamiento con
 * series completadas fija el tipo de sesión de ese día aunque el calendario
 * cambie después; si no, manda el plan.
 * `countSets(date, day)` devuelve las series registradas para ese día y fecha
 * (en la app es training.trainingSummary(...).sets).
 */
export function actualDay(state, key, countSets) {
  const log = state?.training?.logs?.[key];
  const logged =
    log && typeof log === "object" && typeof log.day === "string" ? log.day : "";
  if (Object.hasOwn(sessions, logged)) {
    let sets = 0;
    try {
      sets = Number(countSets?.(key, logged)) || 0;
    } catch {
      sets = 0;
    }
    if (sets > 0) return logged;
  }
  return dayType(state, key);
}
