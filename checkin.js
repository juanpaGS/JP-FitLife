/* checkin.js — check-in diario (sueño, energía, dolor muscular, ánimo) y un
 * consejo calculado con reglas simples (lógica pura).
 *
 * Estado: state.checkins['YYYY-MM-DD'] = { sleepHours, energy 1-5, soreness 1-5, mood? 1-5 }
 * El consejo solo sugiere y explica: nunca cambia el plan automáticamente ni
 * pretende diagnosticar.
 */
import { isDateKey } from "./state.js";
import { num } from "./format.js";

export const RULES = Object.freeze({
  lowSleepHours: 6, // dormir menos de esto
  highSoreness: 4, // dolor muscular de esto o más
  lowEnergy: 2, // energía de esto o menos
});

const parseHours = (input) => {
  const text = String(input ?? "").trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 10) / 10;
};
const scale = (input) => {
  if (input === "" || input === null || input === undefined) return null;
  const n = Number(input);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};

/** Valida los datos de un formulario. `today` impide fechas futuras. */
export function parseCheckin(raw, date, today) {
  const errors = {};
  if (!isDateKey(date)) errors.date = "Elige una fecha válida.";
  else if (today && date > today)
    errors.date = "No se puede hacer el check-in de una fecha futura.";
  const sleepHours = parseHours(raw?.sleepHours);
  if (sleepHours === null || sleepHours > 16)
    errors.sleepHours = "Escribe las horas dormidas, por ejemplo 7,5 (entre 0 y 16).";
  const energy = scale(raw?.energy);
  if (energy === null) errors.energy = "Elige tu nivel de energía de 1 a 5.";
  const soreness = scale(raw?.soreness);
  if (soreness === null) errors.soreness = "Elige tu dolor muscular de 1 a 5.";
  const mood = scale(raw?.mood);
  if (raw?.mood !== undefined && raw?.mood !== "" && raw?.mood !== null && mood === null)
    errors.mood = "El ánimo va de 1 a 5.";
  if (Object.keys(errors).length) return { ok: false, errors };
  const value = { sleepHours, energy, soreness };
  if (mood !== null) value.mood = mood;
  return { ok: true, value };
}

export function saveCheckin(state, date, raw, today) {
  const parsed = parseCheckin(raw, date, today);
  if (!parsed.ok) return parsed;
  (state.checkins ||= {})[date] = parsed.value;
  return parsed;
}
export const getCheckin = (state, date) => {
  const c = state?.checkins?.[date];
  return c && typeof c === "object" ? c : null;
};

const DAY_TIPS = {
  strength: "Si entrenas, reduce cargas o series y para si notas un dolor distinto a la fatiga muscular normal.",
  core: "Si entrenas, mantén el trabajo suave y con buen control del movimiento.",
  football: "Puedes participar según tus sensaciones y comentar cómo te encuentras con tu entrenador.",
  match: "Es día de partido: el plan no cambia por sí solo. Si algo te preocupa, coméntalo con tu entrenador o fisioterapeuta.",
  activation: "La activación ya es suave: hazla con calma y no fuerces.",
  recovery: "Ya es un día de recuperación: prioriza dormir bien, comer con regularidad y moverte con suavidad.",
  rest: "Hoy es día de descanso: aprovecha para dormir bien y comer con regularidad.",
};

/**
 * Consejo para un check-in. `day` es el tipo de sesión del día (opcional).
 * Devuelve { level: 'ok' | 'watch' | 'soft', title, reasons[], tip, note }.
 */
export function adviceFor(checkin, day) {
  if (!checkin) return null;
  const reasons = [];
  const lowSleep = checkin.sleepHours < RULES.lowSleepHours;
  const sore = checkin.soreness >= RULES.highSoreness;
  const lowEnergy = checkin.energy <= RULES.lowEnergy;
  if (lowSleep)
    reasons.push(
      `Has dormido ${num(checkin.sleepHours, 1)} h, menos de ${RULES.lowSleepHours} h: con poco sueño la recuperación y la concentración suelen resentirse.`,
    );
  if (sore)
    reasons.push(
      `Has marcado un dolor muscular de ${checkin.soreness} sobre 5: un músculo muy cargado rinde menos y se recupera peor si se vuelve a exigir.`,
    );
  if (lowEnergy)
    reasons.push(`Has marcado una energía de ${checkin.energy} sobre 5, un nivel bajo para entrenar a tope.`);

  let level = "ok";
  let title = "Todo en rango: sigue el plan de hoy.";
  if (lowSleep || sore) {
    level = "soft";
    title = "Hoy prioriza una sesión suave o de recuperación.";
  } else if (lowEnergy) {
    level = "watch";
    title = "Empieza con calma y decide según cómo te vayas encontrando.";
  } else {
    reasons.push(
      `Sueño de ${num(checkin.sleepHours, 1)} h, energía ${checkin.energy} y dolor muscular ${checkin.soreness} sobre 5: ninguno supera los límites que usamos para sugerir un cambio.`,
    );
  }
  const note =
    sore || (lowSleep && lowEnergy)
      ? "Es una orientación basada en lo que marcas, no un diagnóstico. Si el dolor es agudo, localizado o no mejora, consulta con un profesional sanitario."
      : "Es una orientación basada en lo que marcas, no un diagnóstico.";
  return {
    level,
    title,
    reasons,
    tip: level === "ok" ? "" : DAY_TIPS[day] || "",
    note: note + " El plan no cambia solo: decides tú.",
  };
}
