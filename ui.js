/* ui.js — piezas de interfaz compartidas (HTML como texto, sin estado propio). */
import { days, sessions, asDate, monday, shift, matchFor } from "./planner.js";
import { icon } from "./icons.js";
import { esc, shortDate } from "./format.js";

export const tabs = {
  dashboard: "Mi panel",
  training: "Entrenamiento",
  nutrition: "Alimentación",
  progress: "Progreso",
  profile: "Mi perfil",
};
export const typeIcon = {
  strength: "training",
  core: "bolt",
  football: "ball",
  match: "ball",
  recovery: "leaf",
  rest: "leaf",
  activation: "bolt",
};
// Etiqueta corta bajo cada día en pantallas estrechas.
const SHORT = { activation: "Activ.", recovery: "Recup.", rest: "Libre" };

export const heading = (title, desc, eyebrow = "FITLIFE") =>
  `<div class="heading"><span class="eyebrow"><i aria-hidden="true"></i> ${esc(eyebrow)}</span><h1 id="page-title" tabindex="-1">${esc(title)}</h1><p>${esc(desc)}</p></div>`;

/** Enlace de navegación interna con aspecto de botón o de texto. */
export const goto = (page, label, style = "textbtn", extra = "") =>
  `<a class="${style}" href="#${page}" data-page="${page}" ${extra}>${esc(label)} ${icon("arrow", 17)}</a>`;

/** Tarjeta "Mi semana": selector de semana, chips de día y partido. */
export function weekCard(app) {
  const { state, date } = app;
  const start = monday(date);
  const end = shift(start, 6);
  const chips = days
    .map((name, i) => {
      const d = shift(start, i);
      const t = app.dayFor(d);
      const [title, label] = sessions[t];
      const selected = date === d;
      return (
        `<button type="button" class="day ${selected ? "selected" : ""}" data-date="${d}" aria-pressed="${selected}" ` +
        `aria-label="${name} ${asDate(d).getDate()}, ${esc(title)}"><small aria-hidden="true">${name.slice(0, 3)}</small>` +
        `<strong aria-hidden="true">${asDate(d).getDate()}</strong>` +
        `<span aria-hidden="true" data-short="${esc(SHORT[t] || label)}"><i class="dot ${t}"></i><em>${esc(label)}</em></span></button>`
      );
    })
    .join("");
  const options = ["Por confirmar o sin partido", ...days]
    .map((s, i) => `<option value="${i - 1}" ${matchFor(state, date) === i - 1 ? "selected" : ""}>${s}</option>`)
    .join("");
  return (
    `<section class="week card" aria-labelledby="week-title"><div class="weekhead"><h2 id="week-title">Mi semana</h2>` +
    `<div class="weekactions"><button type="button" aria-label="Semana anterior" data-shift="-7">${icon("left", 16)}</button>` +
    `<span>${shortDate(start)} – ${shortDate(end)}</span>` +
    `<button type="button" aria-label="Semana siguiente" data-shift="7">${icon("right", 16)}</button></div></div>` +
    `<div class="days">${chips}</div>` +
    `<div class="fixture"><label for="fixture">${icon("ball", 15)} <span>Partido de esta semana</span></label>` +
    `<select id="fixture">${options}</select></div></section>`
  );
}

/** Ejecuta `fn` y devuelve `fallback` si lanza (los módulos pueden fallar sin romper la pantalla). */
export function safe(fn, fallback) {
  try {
    const value = fn();
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
