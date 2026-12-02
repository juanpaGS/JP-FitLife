/* body.js — peso corporal: registro, tendencia y avisos (lógica pura).
 *
 * Estado: state.body = { weights: { 'YYYY-MM-DD': kg }, notes?: { 'YYYY-MM-DD': texto } }
 * El peso del pesaje más reciente se copia a state.profile.weight, de donde
 * cuelgan los objetivos de alimentación.
 */
import { WEIGHT_RANGE, isDateKey } from "./state.js";
import { asDate } from "./planner.js";
import { kg as fmtKg, signed, shortDate, num } from "./format.js";

export const ABRUPT_KG_PER_WEEK = 1.5;
export const NOTE_MAX = 120;

/** "71,5", "71.5" o 71.5 -> 71.5 (redondeado a 0,1) o null si no es válido. */
export function parseKg(input) {
  if (typeof input === "number") return Number.isFinite(input) ? round1(input) : null;
  const text = String(input ?? "").trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  return round1(Number(text));
}
const round1 = (n) => Math.round(n * 10) / 10;
const days = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000);

export function weightEntries(state) {
  const weights = state?.body?.weights;
  const notes = state?.body?.notes || {};
  if (!weights || typeof weights !== "object") return [];
  return Object.entries(weights)
    .filter(([date, value]) => isDateKey(date) && Number.isFinite(value))
    .map(([date, value]) => ({ date, kg: value, note: notes[date] || "" }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export const latestWeight = (state) => weightEntries(state).at(-1) || null;

/** Valida un pesaje. `today` es la fecha local de hoy ('YYYY-MM-DD'). */
export function validateWeight({ date, kg, note = "" }, today) {
  if (!isDateKey(date)) return { ok: false, field: "date", error: "Elige una fecha válida." };
  if (today && date > today)
    return { ok: false, field: "date", error: "No se puede registrar un peso en una fecha futura." };
  const value = parseKg(kg);
  if (value === null)
    return { ok: false, field: "kg", error: "Escribe el peso en kilos, por ejemplo 71,5." };
  if (value < WEIGHT_RANGE.min || value > WEIGHT_RANGE.max)
    return {
      ok: false,
      field: "kg",
      error: `El peso debe estar entre ${WEIGHT_RANGE.min} y ${WEIGHT_RANGE.max} kg.`,
    };
  const text = String(note ?? "").trim().slice(0, NOTE_MAX);
  return { ok: true, date, kg: value, note: text };
}

/** Copia el último pesaje al perfil. Devuelve true si cambió el peso del perfil. */
export function syncProfileWeight(state) {
  const last = latestWeight(state);
  if (!last || !state.profile || state.profile.weight === last.kg) return false;
  state.profile.weight = last.kg;
  return true;
}

export function recordWeight(state, input, today) {
  const check = validateWeight(input, today);
  if (!check.ok) return check;
  const body = (state.body ||= {});
  const weights = (body.weights ||= {});
  const wasLatest = Object.keys(weights).every((d) => d <= check.date);
  weights[check.date] = check.kg;
  if (check.note) (body.notes ||= {})[check.date] = check.note;
  else if (body.notes) delete body.notes[check.date];
  let profileUpdated = false;
  if (wasLatest && state.profile && state.profile.weight !== check.kg) {
    state.profile.weight = check.kg;
    profileUpdated = true;
  }
  return { ok: true, date: check.date, kg: check.kg, profileUpdated };
}

export function removeWeight(state, date) {
  const weights = state?.body?.weights;
  if (!weights || !Object.hasOwn(weights, date)) return { ok: false, profileUpdated: false };
  const wasLatest = Object.keys(weights).every((d) => d <= date);
  delete weights[date];
  if (state.body.notes) delete state.body.notes[date];
  return { ok: true, profileUpdated: wasLatest ? syncProfileWeight(state) : false };
}

/**
 * Ritmo de cambio en kg por semana con los pesajes de los 14 días previos al
 * último (regresión lineal con 3 o más puntos). Null si no hay datos
 * suficientes (menos de 2 pesajes o menos de 4 días entre el primero y el último).
 */
export function weeklyRate(entries, windowDays = 14, minSpanDays = 4) {
  if (entries.length < 2) return null;
  const end = entries.at(-1).date;
  const window = entries.filter((e) => days(e.date, end) <= windowDays);
  if (window.length < 2) return null;
  const span = days(window[0].date, end);
  if (span < minSpanDays) return null;
  const xs = window.map((e) => days(window[0].date, e.date));
  const ys = window.map((e) => e.kg);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const mx = mean(xs);
  const my = mean(ys);
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const slope = sxx
    ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx
    : 0;
  return { perWeek: slope * 7, from: window[0].date, to: end, span, points: window.length };
}

/** Aviso suave si el cambio semanal es muy brusco. No diagnostica. */
export function weightWarning(entries, limit = ABRUPT_KG_PER_WEEK) {
  const rate = weeklyRate(entries);
  if (!rate || Math.abs(rate.perWeek) <= limit) return null;
  const direction = rate.perWeek > 0 ? "subido" : "bajado";
  return {
    perWeek: rate.perWeek,
    text:
      `Tu peso ha ${direction} unos ${num(Math.abs(rate.perWeek), 1)} kg por semana entre el ` +
      `${shortDate(rate.from)} y el ${shortDate(rate.to)}. En pocos días influyen mucho los líquidos, ` +
      "las comidas y la hora de la medida, así que conviene repetir el pesaje en las mismas condiciones. " +
      "Si el ritmo se mantiene o te preocupa, coméntalo con un profesional sanitario o de la nutrición.",
  };
}

/** Texto para el aria-label del gráfico. */
export function weightSummary(entries) {
  if (!entries.length) return "Sin registros de peso.";
  const first = entries[0];
  const last = entries.at(-1);
  const values = entries.map((e) => e.kg);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const count = `${entries.length} ${entries.length === 1 ? "registro" : "registros"}`;
  if (entries.length === 1) return `Peso: ${fmtKg(last.kg)} el ${shortDate(last.date)} (${count}).`;
  const delta = last.kg - first.kg;
  const trend = Math.abs(delta) < 0.25 ? "estable" : delta > 0 ? "al alza" : "a la baja";
  return (
    `Peso corporal, tendencia ${trend}: de ${fmtKg(first.kg)} el ${shortDate(first.date)} ` +
    `a ${fmtKg(last.kg)} el ${shortDate(last.date)} (${signed(delta)} kg). ` +
    `Mínimo ${fmtKg(lo)}, máximo ${fmtKg(hi)}, ${count}.`
  );
}
