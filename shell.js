/* shell.js — avisos (toast de vidrio y banners persistentes), línea de progreso
 * al cambiar de pantalla, confirmación animada en botones y estado «ocupado».
 *
 * API:
 *   notice(message, { kind })            toast de vidrio con muelle; si llega otro, el anterior se apila
 *                                        detrás con profundidad. Se descarta deslizándolo (lado o abajo);
 *                                        se pausa mientras el puntero está encima.
 *   showBanner({...}) / hideBanner(id)   banner bajo la cabecera que se despliega/colapsa con altura animada
 *   progressStart() / progressDone()     línea fina de progreso con brillo que avanza
 *   confirmButton(button, label)         el botón se convierte en ✓ que se dibuja + pulso dorado, y vuelve
 *   busy(button, on)                     spinner integrado (.is-busy + aria-busy) sin cambiar el ancho
 * Puras (tests/shell-motion.test.mjs): noticeDuration, toastSwipe.
 */
import { esc } from "./format.js";
import { checkMark, icon } from "./icons.js";
import { animateInsert, animateRemove, haptic, pulse, reducedMotion, spring } from "./motion.js";

/** Duración del aviso: más larga cuanto más texto (entre 5 y 12 s). */
export const noticeDuration = (message) => Math.min(12000, 5000 + String(message || "").length * 40);

/**
 * Decide si un toast arrastrado se descarta y hacia dónde.
 * dx/dy: desplazamiento (px); vx/vy: velocidad (px/ms); width: ancho del toast.
 * Devuelve 'left' | 'right' | 'down' | null (vuelve a su sitio).
 */
export function toastSwipe({ dx = 0, dy = 0, vx = 0, vy = 0, width = 300 }) {
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  if (horizontal) {
    if (Math.abs(dx) >= Math.min(140, width * 0.35) || (Math.abs(vx) >= 0.5 && Math.abs(dx) >= 20)) return dx < 0 ? "left" : "right";
    return null;
  }
  if (dy >= 44 || (vy >= 0.5 && dy >= 14)) return "down";
  return null;
}

/* ------------------------------- toast ------------------------------- */
let noticeTimer;
let clearTimer;
let remaining = 0; // ms que le quedan al aviso visible (para pausar y reanudar)
let shownAt = 0;
let ghosts = [];

/** El aviso anterior pasa detrás (copia decorativa, oculta a lectores de pantalla). */
function pushGhost(el) {
  if (!el.classList.contains("visible") || !el.textContent.trim() || reducedMotion()) return;
  const g = el.cloneNode(true);
  for (const a of ["id", "role", "aria-live", "aria-atomic"]) g.removeAttribute(a);
  g.setAttribute("aria-hidden", "true");
  g.className = "toast toast-ghost";
  g.removeAttribute("style");
  el.before(g);
  ghosts.unshift(g);
  while (ghosts.length > 2) ghosts.pop().remove();
  // un fotograma en la posición del aviso y luego retrocede a su profundidad (style.css: .toast-ghost)
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      ghosts.forEach((n, i) => {
        n.style.setProperty("--depth", String(i + 1));
        n.classList.add("back");
      }),
    ),
  );
}
function dropGhosts() {
  const list = ghosts;
  ghosts = [];
  list.forEach((g) => {
    g.classList.add("out");
    setTimeout(() => g.remove(), 320);
  });
}

function hideNotice(el) {
  clearTimeout(noticeTimer);
  el.classList.remove("visible");
  dropGhosts();
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    el.textContent = "";
    el.style.translate = "";
    el.style.opacity = "";
  }, 400);
}
function schedule(el, ms) {
  clearTimeout(noticeTimer);
  remaining = ms;
  shownAt = performance.now();
  noticeTimer = setTimeout(() => hideNotice(el), ms);
}
function pause() {
  if (!remaining) return;
  clearTimeout(noticeTimer);
  remaining = Math.max(1200, remaining - (performance.now() - shownAt));
}

/** Arrastre para descartar (se instala una vez sobre #notice). */
function enableSwipe(el) {
  if (el.__fxSwipe) return;
  el.__fxSwipe = true;
  let drag = null;
  el.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && pause());
  el.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && !drag && el.classList.contains("visible") && schedule(el, remaining));
  el.addEventListener("pointerdown", (e) => {
    if (!el.classList.contains("visible") || e.button > 0) return;
    pause();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }] };
    el.setPointerCapture?.(e.pointerId);
    el.classList.add("is-dragging");
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.dy = dy > 0 ? dy : dy / 4; // hacia arriba apenas se mueve
    drag.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
    el.style.translate = `${drag.dx}px ${drag.dy}px`;
    el.style.opacity = String(Math.max(0.25, 1 - Math.abs(drag.dx) / (el.offsetWidth || 300)));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    el.classList.remove("is-dragging");
    const a = d.samples[0];
    const b = d.samples.at(-1);
    const dt = Math.max(1, b.t - a.t);
    const dir = e.type === "pointercancel" ? null : toastSwipe({ dx: d.dx, dy: d.dy, vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt, width: el.offsetWidth });
    // Las transiciones de style.css (#notice) hacen el resto: vuelve con muelle o sale lanzado.
    if (!dir) {
      el.style.translate = "";
      el.style.opacity = "";
      return schedule(el, remaining || 3000);
    }
    haptic("light");
    const w = el.offsetWidth + 40;
    el.style.translate = dir === "down" ? `${d.dx}px ${d.dy + 120}px` : `${dir === "left" ? -w : w}px ${d.dy}px`;
    el.style.opacity = "0";
    hideNotice(el);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

/**
 * Aviso temporal (toast de vidrio con muelle). El elemento #notice existe siempre
 * (role="status") para que se anuncie. kind: 'success' (check que se dibuja), 'info' o 'warn'.
 */
export function notice(message, { kind = "info" } = {}) {
  const el = document.querySelector("#notice");
  if (!el) return;
  clearTimeout(noticeTimer);
  clearTimeout(clearTimer);
  enableSwipe(el);
  // Si ya hay uno a la vista, pasa detrás y el nuevo ocupa su sitio con un pequeño rebote.
  const replacing = el.classList.contains("visible") && !el.style.opacity && Boolean(el.textContent.trim());
  pushGhost(el);
  el.textContent = "";
  if (!replacing) el.classList.remove("visible");
  el.style.translate = "";
  el.style.opacity = "";
  // Dos pasos para que los lectores de pantalla anuncien también mensajes repetidos.
  requestAnimationFrame(() => {
    const mark =
      kind === "success"
        ? `<span class="toast-icon" aria-hidden="true">${checkMark(18)}</span>`
        : kind === "warn"
          ? `<span class="toast-icon warn" aria-hidden="true">${icon("warn", 16)}</span>`
          : "";
    el.innerHTML = `${mark}<span>${esc(message)}</span>`;
    el.classList.add("toast", "visible");
    if (replacing && !reducedMotion())
      el.animate?.([{ translate: "0 14px", scale: "0.94" }, { translate: "0 0", scale: "1" }], { duration: 520, easing: spring() });
    if (kind === "success") haptic("success");
    else if (kind === "warn") haptic("warning");
    schedule(el, noticeDuration(message));
  });
}

/* ------------------------------- banners ------------------------------- */
/**
 * Banner persistente bajo la cabecera (se despliega con altura animada).
 * kind: 'info' | 'warn'. Los avisos de pérdida de datos usan role="alert".
 * actions: [{ id, label, primary?, onClick }]
 */
export function showBanner({ id, kind = "info", role = "status", text, actions = [] }) {
  const host = document.querySelector("#banners");
  if (!host) return;
  const old = host.querySelector(`[data-banner="${id}"]`);
  const el = document.createElement("div");
  el.className = `banner banner-${kind} fx-glass`;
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
  // El mismo banner se sustituye en su sitio (sin plegar y desplegar); uno nuevo se despliega.
  if (old) return old.replaceWith(el);
  host.append(el);
  animateInsert(el, { duration: 460 });
}
export function hideBanner(id) {
  const el = document.querySelector(`#banners [data-banner="${id}"]`);
  if (!el) return;
  delete el.dataset.banner; // ya no cuenta como presente aunque aún se esté plegando
  if (el.contains(document.activeElement)) (document.querySelector("#page-title") || document.querySelector("main"))?.focus({ preventScroll: true });
  animateRemove(el);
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
/** Empieza la línea fina de progreso (se queda al 72 % con un brillo que avanza hasta progressDone()). */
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

/* ------------------------- confirmación y espera ------------------------- */
/**
 * Confirmación animada en un botón de guardar: el contenido se transforma en un ✓ que se dibuja
 * y «Guardado», con un pulso dorado y háptica, y vuelve al texto original. El ancho no cambia.
 * Devuelve una promesa que se resuelve cuando termina (o al instante si el botón ya no está).
 */
export function confirmButton(button, label = "Guardado") {
  if (!button?.isConnected) return Promise.resolve();
  button.__fxConfirm?.(); // una confirmación anterior aún visible: se restaura antes
  const original = button.innerHTML;
  const minWidth = button.style.minWidth;
  button.style.minWidth = button.offsetWidth + "px";
  button.classList.add("is-done");
  button.innerHTML = `<span class="btn-state">${checkMark(18)} <span>${esc(label)}</span></span>`;
  pulse(button); // (el contenido entra con muelle: theme.css .is-done .btn-state)
  haptic("success");
  return new Promise((resolve) => {
    let timer;
    const restore = () => {
      clearTimeout(timer);
      button.__fxConfirm = null;
      if (button.isConnected) {
        button.innerHTML = original;
        button.classList.remove("is-done");
        button.classList.add("is-restored");
        setTimeout(() => button.classList.remove("is-restored"), 400);
        button.style.minWidth = minWidth;
      }
      resolve();
    };
    button.__fxConfirm = restore;
    timer = setTimeout(restore, 1300);
  });
}

/**
 * Botón «ocupado» (p. ej. «Buscar producto» mientras consulta): spinner integrado en el centro,
 * el texto se oculta sin cambiar el ancho, aria-busy para lectores de pantalla y sin clics repetidos.
 * busy(button) / busy(button, false). También vale añadir a mano la clase .is-busy.
 */
export function busy(button, on = true) {
  if (!button) return;
  button.classList.toggle("is-busy", Boolean(on));
  if (on) {
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-disabled", "true");
  } else {
    button.removeAttribute("aria-busy");
    button.removeAttribute("aria-disabled");
  }
}
