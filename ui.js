/* ui.js — piezas de interfaz compartidas (HTML como texto) y pequeñas ayudas de
 * movimiento para el shell: dirección de las transiciones, anillos y contadores. */
import { days, sessions, asDate, monday, shift, matchFor } from "./planner.js";
import { icon, illustration, logo } from "./icons.js";
import { esc, num, shortDate } from "./format.js";
import { countUp, reducedMotion, ring } from "./motion.js";

export const tabs = {
  dashboard: "Mi panel",
  training: "Entrenamiento",
  nutrition: "Alimentación",
  progress: "Progreso",
  profile: "Mi perfil",
};
/* etiquetas cortas para la barra inferior en móviles estrechos o con texto grande */
export const shortTabs = {
  dashboard: "Panel",
  training: "Entreno",
  nutrition: "Comida",
  progress: "Progreso",
  profile: "Perfil",
};
export const TAB_ORDER = Object.freeze(Object.keys(tabs));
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

/** Dirección de la transición al cambiar de pestaña: según su orden en la barra. */
export function tabDirection(from, to) {
  const a = TAB_ORDER.indexOf(from);
  const b = TAB_ORDER.indexOf(to);
  if (a < 0 || b < 0 || a === b) return undefined;
  return b > a ? "forward" : "back";
}
/** Dirección al cambiar de fecha (YYYY-MM-DD): hacia el futuro avanza. */
export function dateDirection(from, to) {
  if (typeof from !== "string" || typeof to !== "string" || from === to) return undefined;
  return to > from ? "forward" : "back";
}

export const heading = (title, desc, eyebrow = "FITLIFE") =>
  `<div class="heading"><span class="eyebrow"><i aria-hidden="true"></i> ${esc(eyebrow)}</span><h1 id="page-title" tabindex="-1">${esc(title)}</h1><p>${esc(desc)}</p></div>`;

/** Clases de botón: principal (oro), secundario (vidrio) y terciario (fantasma). */
const BUTTON = {
  textbtn: "textbtn",
  limebtn: "limebtn fx-btn fx-btn-gold",
  btn: "btn fx-btn fx-btn-gold",
  ghost: "btn ghost fx-btn",
};
export const btnClass = (style = "btn") => BUTTON[style] || style;

/** Enlace de navegación interna con aspecto de botón o de texto. */
export const goto = (page, label, style = "textbtn", extra = "") =>
  `<a class="${btnClass(style)}" href="#${page}" data-page="${page}" ${extra}>${esc(label)} ${icon("arrow", 17)}</a>`;

/**
 * Estado vacío. Por defecto, pastilla con un destello; brand: la marca; art: ilustración ligera
 * (icons.js → ILLUSTRATIONS: chart, plate, training, calendar, trophy, ball) en composición centrada.
 * Todo lo decorativo va con aria-hidden.
 */
export function emptyState(title, text, { brand = false, art = "" } = {}) {
  const ill = art ? illustration(art) : "";
  if (ill) return `<div class="empty empty-art"><span class="empty-ill" aria-hidden="true">${ill}</span><b>${esc(title)}</b><p>${esc(text)}</p></div>`;
  return (
    `<div class="empty">${brand ? logo(44, "empty-mark") : `<span class="empty-mark" aria-hidden="true">${icon("sparkle", 44)}</span>`}` +
    `<b>${esc(title)}</b><p>${esc(text)}</p></div>`
  );
}

/** Esqueleto mientras se carga un módulo pesado. */
export const skeletonHTML = (title) =>
  `<div class="heading"><span class="eyebrow"><i aria-hidden="true"></i> FITLIFE</span><h1 id="page-title" tabindex="-1">${esc(title)}</h1><p>Cargando…</p></div>` +
  `<div class="skeleton-page" aria-hidden="true"><div class="fx-skeleton sk-hero"></div><div class="fx-skeleton sk-card"></div><div class="fx-skeleton sk-card"></div></div>`;

/* ----------------------- anillos y números animados ----------------------- */
// Último valor mostrado de cada indicador: al repintar, se anima desde ahí (y no
// desde 0), así un cambio de estado no vuelve a «llenar» todos los anillos.
const lastValues = new Map();
/** Olvida los valores (al entrar en una pantalla, los anillos se llenan desde 0). */
export const resetValues = () => lastValues.clear();
const clamp01 = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0);
/** Proporción segura valor/objetivo (0 si no hay objetivo). */
export const ratio = (value, target) => (target > 0 && Number.isFinite(value) ? clamp01(value / target) : 0);

/** Anillo de progreso (.fx-ring) que animateValues() llena hasta `pct`. */
export function ringHTML(key, pct) {
  const from = lastValues.get("ring:" + key) ?? 0;
  return (
    `<svg class="fx-ring" viewBox="0 0 44 44" aria-hidden="true" data-ring="${esc(key)}" data-pct="${clamp01(pct)}" style="--pct:${from}">` +
    `<circle class="fx-ring-track" cx="22" cy="22" r="19"/><circle class="fx-ring-arc" cx="22" cy="22" r="19" pathLength="1"/></svg>`
  );
}
/** Barra .fx-bar que animateValues() llena hasta `pct`. */
export function barHTML(key, pct, extra = "") {
  const from = lastValues.get("ring:" + key) ?? 0;
  return `<div class="fx-bar ${extra}" aria-hidden="true" data-ring="${esc(key)}" data-pct="${clamp01(pct)}" style="--pct:${from}"><i></i></div>`;
}
/** Número que cuenta desde el último valor mostrado. El texto final está siempre en `aria-label`. */
export function countHTML(key, value, { decimals = 0, tag = "b", suffix = "" } = {}) {
  const v = Number.isFinite(value) ? value : 0;
  const from = lastValues.get("count:" + key) ?? 0;
  return `<${tag} class="num" data-count="${esc(key)}" data-to="${v}" data-dec="${decimals}" data-suffix="${esc(suffix)}">${num(from, decimals)}${esc(suffix)}</${tag}>`;
}
/** Lanza las animaciones de anillos, barras y contadores dentro de `root`. */
export function animateValues(root) {
  root.querySelectorAll("[data-ring]").forEach((el) => {
    const pct = Number(el.dataset.pct);
    ring(el, pct);
    lastValues.set("ring:" + el.dataset.ring, pct);
  });
  root.querySelectorAll("[data-count]").forEach((el) => {
    const to = Number(el.dataset.to);
    const key = "count:" + el.dataset.count;
    const decimals = Number(el.dataset.dec) || 0;
    const from = lastValues.get(key) ?? 0;
    if (from === to) el.textContent = num(to, decimals) + (el.dataset.suffix || "");
    else countUp(el, to, { from, decimals, suffix: el.dataset.suffix || "", dur: 900 });
    lastValues.set(key, to);
  });
}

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
      const isToday = d === app.today;
      return (
        `<button type="button" class="day${selected ? " selected" : ""}${isToday ? " today" : ""}" data-date="${d}" aria-pressed="${selected}" ` +
        `aria-label="${name} ${asDate(d).getDate()}${isToday ? " (hoy)" : ""}, ${esc(title)}"><small aria-hidden="true">${name.slice(0, 3)}</small>` +
        `<strong aria-hidden="true">${asDate(d).getDate()}</strong>` +
        `<span aria-hidden="true" data-short="${esc(SHORT[t] || label)}"><i class="dot ${t}"></i><em>${esc(label)}</em></span></button>`
      );
    })
    .join("");
  const options = ["Por confirmar o sin partido", ...days]
    .map((s, i) => `<option value="${i - 1}" ${matchFor(state, date) === i - 1 ? "selected" : ""}>${s}</option>`)
    .join("");
  return (
    `<section class="week card fx-glass" aria-labelledby="week-title" data-reveal><div class="weekhead"><h2 id="week-title">Mi semana</h2>` +
    `<div class="weekactions"><button type="button" class="fx-press" aria-label="Semana anterior" data-shift="-7">${icon("left", 18)}</button>` +
    `<span>${shortDate(start)} – ${shortDate(end)}</span>` +
    `<button type="button" class="fx-press" aria-label="Semana siguiente" data-shift="7">${icon("right", 18)}</button></div></div>` +
    `<div class="days"><span class="day-blob" aria-hidden="true"></span>${chips}</div>` +
    `<div class="fixture"><label for="fixture">${icon("ball", 16)} <span>Partido de esta semana</span></label>` +
    `<select id="fixture">${options}</select></div></section>`
  );
}

/**
 * Coloca el resalte deslizante del día elegido. Si `from` (índice del día
 * anterior, 0-6) es distinto, lo desliza desde allí con un muelle.
 */
export function placeDayBlob(root, from, animate = true) {
  const box = root.querySelector(".days");
  const blob = box?.querySelector(".day-blob");
  const sel = box?.querySelector(".day.selected");
  if (!box || !blob || !sel) return -1;
  const chips = [...box.querySelectorAll(".day")];
  const index = chips.indexOf(sel);
  const set = (el) => {
    blob.style.setProperty("--x", el.offsetLeft + "px");
    blob.style.setProperty("--w", el.offsetWidth + "px");
    blob.style.setProperty("--h", el.offsetHeight + "px");
    blob.style.top = el.offsetTop + "px";
  };
  set(sel);
  box.classList.add("has-blob");
  // Si los días no caben (pantallas muy estrechas), el elegido queda a la vista.
  if (box.scrollWidth > box.clientWidth + 1)
    box.scrollLeft = Math.max(0, sel.offsetLeft - (box.clientWidth - sel.offsetWidth) / 2);
  const prev = chips[from];
  if (animate && !reducedMotion() && prev && prev !== sel && typeof blob.animate === "function") {
    const dx = prev.offsetLeft - sel.offsetLeft;
    blob.animate(
      [
        { transform: `translateX(${sel.offsetLeft + dx}px) scaleX(1)` },
        { transform: `translateX(${sel.offsetLeft + dx / 2}px) scaleX(1.25)`, offset: 0.45 },
        { transform: `translateX(${sel.offsetLeft}px) scaleX(1)` },
      ],
      { duration: 520, easing: "cubic-bezier(.34,1.45,.64,1)" },
    );
  }
  return index;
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
