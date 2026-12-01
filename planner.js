export const days = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];
export const sessions = {
  strength: [
    "Fuerza para el campo",
    "Fuerza",
    "Trabaja el impulso de cada zancada con fuerza de piernas y control unilateral.",
  ],
  core: [
    "Core y estabilidad",
    "Core",
    "Entrena el control del tronco para frenar, girar y mantener el equilibrio en los duelos.",
  ],
  football: [
    "Entrenamiento de fútbol",
    "Fútbol",
    "Hoy manda el trabajo con el equipo. Organiza las comidas alrededor del entrenamiento.",
  ],
  match: [
    "Día de partido",
    "Partido",
    "Reserva la energía para el campo y prepara la recuperación después del partido.",
  ],
  activation: [
    "Activación prepartido",
    "Activación",
    "Una sesión breve y suave para llegar al partido con las piernas frescas.",
  ],
  recovery: [
    "Recuperación activa",
    "Recuperación",
    "Dedica el día a movimiento cómodo y recupera sensaciones tras el partido.",
  ],
  rest: [
    "Descanso programado",
    "Descanso",
    "Dale espacio a la recuperación antes de la siguiente sesión.",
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
function isMatch(state, key) {
  return matchFor(state, key) === weekday(key);
}
function fixed(state, key) {
  if (isMatch(state, key)) return "match";
  if (state.profile.footballDays.includes(weekday(key))) return "football";
  if (isMatch(state, shift(key, -1))) return "recovery";
  if (isMatch(state, shift(key, 1)))
    return state.profile.gymDays.includes(weekday(key)) ? "activation" : "rest";
  if (!state.profile.gymDays.includes(weekday(key))) return "rest";
  return null;
}
export function dayType(state, key) {
  const scheduled = fixed(state, key);
  if (scheduled) return scheduled;
  // Limit strength to two spaced sessions, with a lighter day before team training.
  let previous = -4,
    count = 0;
  for (let i = 0; i <= weekday(key); i++) {
    const d = shift(monday(key), i);
    if (fixed(state, d)) continue;
    const strength =
      i - previous >= 2 &&
      count < 2 &&
      !state.profile.footballDays.includes(weekday(shift(d, 1))) &&
      !isMatch(state, shift(d, 2));
    if (strength) {
      previous = i;
      count++;
    }
    if (d === key) return strength ? "strength" : "core";
  }
}
