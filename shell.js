/* shell.js — avisos (toast de vidrio y banners persistentes) y línea de progreso
 * al cambiar de pantalla. */
import { esc } from "./format.js";
import { checkMark, icon } from "./icons.js";
import { haptic, pop } from "./motion.js";

/** Duración del aviso: más larga cuanto más texto (entre 5 y 12 s). */
export const noticeDuration = (message) => Math.min(12000, 5000 + String(message || "").length * 40);

let noticeTimer;
/**
 * Aviso temporal (toast de vidrio con muelle). El elemento #notice existe siempre
 * (role="status") para que se anuncie. kind: 'success' (check que se dibuja), 'info' o 'warn'.
 */
export function notice(message, { kind = "info" } = {}) {
  const el = document.querySelector("#notice");
  if (!el) return;
  clearTimeout(noticeTimer);
  el.textContent = "";
  el.classList.remove("visible", "fx-toast");
  // Dos pasos para que los lectores de pantalla anuncien también mensajes repetidos.
  requestAnimationFrame(() => {
    const mark =
      kind === "success"
        ? `<span class="toast-icon" aria-hidden="true">${checkMark(18)}</span>`
        : kind === "warn"
          ? `<span class="toast-icon warn" aria-hidden="true">${icon("warn", 16)}</span>`
          : "";
    el.innerHTML = `${mark}<span>${esc(message)}</span>`;
    el.classList.add("visible", "fx-toast");
    if (kind === "success") haptic("success");
    else if (kind === "warn") haptic("warning");
    noticeTimer = setTimeout(() => {
      el.classList.remove("visible");
      noticeTimer = setTimeout(() => (el.textContent = ""), 400);
    }, noticeDuration(message));
  });
}

/**
 * Banner persistente bajo la cabecera.
 * kind: 'info' | 'warn'. Los avisos de pérdida de datos usan role="alert".
 * actions: [{ id, label, primary?, onClick }]
 */
export function showBanner({ id, kind = "info", role = "status", text, actions = [] }) {
  const host = document.querySelector("#banners");
  if (!host) return;
  hideBanner(id);
  const el = document.createElement("div");
  el.className = `banner banner-${kind} fx-glass fx-toast`;
  el.dataset.banner = id;
  el.setAttribute("role", role);
  el.innerHTML =
    `<p>${text}</p><div class="banner-actions">${actions
      .map(
        (a) =>
          `<button type="button" class="${a.primary ? "btn fx-btn fx-btn-gold" : "textbtn"}" data-banner-action="${esc(a.id)}">${esc(a.label)}</button>`,
      )
      .join("")}</div>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-banner-action]");
    const action = actions.find((a) => a.id === b?.dataset.bannerAction);
    action?.onClick?.(b);
  });
  host.append(el);
}
export function hideBanner(id) {
  document.querySelector(`#banners [data-banner="${id}"]`)?.remove();
}

/* --------------------- línea de progreso entre pantallas --------------------- */
let bar;
let doneTimer;
function progressEl() {
  if (bar?.isConnected) return bar;
  bar = document.createElement("div");
  bar.id = "fx-progress";
  bar.className = "fx-progress";
  bar.setAttribute("aria-hidden", "true");
  bar.innerHTML = "<i></i>";
  document.body.append(bar);
  return bar;
}
/** Empieza la línea fina de progreso (se queda al 72 % hasta progressDone()). */
export function progressStart() {
  const el = progressEl();
  clearTimeout(doneTimer);
  el.classList.remove("done", "run");
  void el.offsetWidth;
  el.classList.add("run");
}
/** Completa la línea y la desvanece. */
export function progressDone() {
  const el = progressEl();
  el.classList.add("done");
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => el.classList.remove("run", "done"), 260);
}

/**
 * Confirmación animada en un botón de guardar: muestra un check que se dibuja y
 * «Guardado», con háptica, y vuelve al texto original. Devuelve una promesa que
 * se resuelve cuando termina (o al instante si el botón ya no está).
 */
export function confirmButton(button, label = "Guardado") {
  if (!button?.isConnected) return Promise.resolve();
  const original = button.innerHTML;
  button.classList.add("is-done");
  button.innerHTML = `<span class="btn-state">${checkMark(18)} ${esc(label)}</span>`;
  pop(button);
  haptic("success");
  return new Promise((resolve) =>
    setTimeout(() => {
      if (button.isConnected) {
        button.innerHTML = original;
        button.classList.remove("is-done");
      }
      resolve();
    }, 900),
  );
}
