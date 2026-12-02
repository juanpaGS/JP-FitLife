/* insights.js — datos y textos de las gráficas de Progreso (lógica pura).
 *
 * Los módulos de entrenamiento y alimentación se pasan como parámetro y se
 * llaman con comprobación defensiva: si una función no existe, lanza un error
 * o devuelve algo con otra forma, esa sección queda como "no disponible" o
 * vacía y la pantalla muestra un estado vacío en lugar de romperse.
 */
import { isDateKey } from "./state.js";
import { num, signed, shortDate } from "./format.js";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isRec = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function call(fn, ...args) {
  if (typeof fn !== "function") return { available: false, items: [] };
  try {
    const result = fn(...args);
    return Array.isArray(result)
      ? { available: true, items: result }
      : { available: false, items: [] };
  } catch {
    return { available: false, items: [] };
  }
}

export function trainingWeeks(gym, state, endDate, weeks = 8) {
  const out = call(gym?.trainingWeeks, state, endDate, weeks);
  out.items = out.items
    .filter((w) => isRec(w) && isDateKey(w.weekStart))
    .map((w) => ({
      weekStart: w.weekStart,
      sets: isNum(w.sets) ? w.sets : 0,
      exercises: isNum(w.exercises) ? w.exercises : 0,
      sessions: isNum(w.sessions) ? w.sessions : 0,
      volumeKg: isNum(w.volumeKg) ? w.volumeKg : 0,
    }));
  return out;
}

export function nutritionDays(food, ctx, endDate, days = 14) {
  const out = call(food?.nutritionHistory, ctx, endDate, days);
  out.items = out.items
    .filter((d) => isRec(d) && isDateKey(d.date))
    .map((d) => {
      const t = isRec(d.targets) ? d.targets : {};
      return {
        date: d.date,
        logged: d.logged === true,
        kcal: isNum(d.kcal) ? d.kcal : 0,
        protein: isNum(d.protein) ? d.protein : 0,
        carbs: isNum(d.carbs) ? d.carbs : 0,
        fat: isNum(d.fat) ? d.fat : 0,
        waterMl: isNum(d.waterMl) ? d.waterMl : 0,
        targets: {
          kcal: isNum(t.kcal) ? t.kcal : null,
          protein: isNum(t.protein) ? t.protein : null,
        },
      };
    });
  return out;
}

export function personalRecords(gym, state, limit = 8) {
  const out = call(gym?.personalRecords, state, limit);
  out.items = out.items
    .filter((r) => isRec(r) && typeof r.name === "string" && isNum(r.value) && isDateKey(r.date))
    .map((r) => ({
      exerciseId: String(r.exerciseId ?? ""),
      name: r.name,
      variant: typeof r.variant === "string" ? r.variant : "",
      kind: typeof r.kind === "string" ? r.kind : "",
      value: r.value,
      unit: typeof r.unit === "string" ? r.unit : "",
      date: r.date,
    }));
  return out;
}

const KIND_LABELS = {
  weight: "Carga máxima",
  load: "Carga máxima",
  maxweight: "Carga máxima",
  reps: "Más repeticiones",
  volume: "Mayor volumen",
  e1rm: "1RM estimado",
  "1rm": "1RM estimado",
  duration: "Mayor duración",
  time: "Mejor tiempo",
  distance: "Mayor distancia",
};
export const kindLabel = (kind) => KIND_LABELS[String(kind).toLowerCase()] || (kind ? kind : "Récord");

export const FIELD_TEST_INFO = {
  sprint: { name: "Sprint de 10 m", unit: "s", digits: 2, better: "lower" },
  jump: { name: "Salto horizontal", unit: "cm", digits: 0, better: "higher" },
};

/** Marcas de campo de un test hasta `endDate`, de la más antigua a la más reciente. */
export function fieldSeries(state, test, endDate) {
  return Object.entries(state?.fieldTests || {})
    .filter(([d, marks]) => isDateKey(d) && d <= endDate && isNum(marks?.[test]))
    .map(([date, marks]) => ({ date, value: marks[test] }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ------------------------------- textos --------------------------------- */
export function volumeSummary(weeks) {
  const worked = weeks.filter((w) => w.sets > 0);
  if (!worked.length) return "Sin series registradas en las últimas semanas.";
  const best = worked.reduce((a, b) => (b.volumeKg > a.volumeKg ? b : a));
  const totalSets = worked.reduce((s, w) => s + w.sets, 0);
  return (
    `Volumen semanal de las últimas ${weeks.length} semanas: ${worked.length} con entrenamiento y ${num(totalSets, 0)} series en total. ` +
    `Semana con más volumen: la del ${shortDate(best.weekStart)}, con ${num(best.volumeKg, 0)} kg (${num(best.sets, 0)} series).`
  );
}

export function nutritionSummaryText(days, key, label, unit) {
  const logged = days.filter((d) => d.logged);
  if (!logged.length) return `${label}: sin días registrados en el periodo.`;
  const avg = logged.reduce((s, d) => s + d[key], 0) / logged.length;
  const withTarget = logged.filter((d) => isNum(d.targets[key]));
  const targetAvg = withTarget.length
    ? withTarget.reduce((s, d) => s + d.targets[key], 0) / withTarget.length
    : null;
  return (
    `${label}: ${logged.length} de ${days.length} días registrados, media de ${num(avg, 0)} ${unit}` +
    (targetAvg ? ` frente a un objetivo medio de ${num(targetAvg, 0)} ${unit}.` : ".")
  );
}

export function fieldSummary(test, series) {
  const info = FIELD_TEST_INFO[test];
  if (!series.length) return `${info.name}: sin marcas.`;
  const fmt = (v) => `${num(v, info.digits)} ${info.unit}`;
  const first = series[0];
  const last = series.at(-1);
  const best = series.reduce((a, b) =>
    (info.better === "lower" ? b.value < a.value : b.value > a.value) ? b : a,
  );
  if (series.length === 1) return `${info.name}: ${fmt(last.value)} el ${shortDate(last.date)}.`;
  return (
    `${info.name}: de ${fmt(first.value)} el ${shortDate(first.date)} a ${fmt(last.value)} el ${shortDate(last.date)} ` +
    `(${signed(last.value - first.value, info.digits)} ${info.unit}). Mejor marca: ${fmt(best.value)}.`
  );
}
