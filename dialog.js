/* dialog.js — diálogo modal accesible basado en <dialog> (sin window.confirm).
 *
 * openDialog({ title, body, actions, onOpen, className }) devuelve una promesa con el
 * `value` del botón pulsado ("cancel" si se cierra con Escape, tocando fuera o arrastrando la hoja).
 * Cada acción: { value, label, kind: 'primary' | 'danger' | 'ghost', autofocus?,
 *                keepOpen?: true, onClick?(event, dialog) }.
 * Las acciones con keepOpen no cierran el diálogo (p. ej. "Exportar copia").
 *
 * Presentación (la heredan todos los diálogos):
 *  - Escritorio/tableta: la tarjeta nace del botón que la abre (zoom desde su rectángulo) y vuelve
 *    a él al cerrarse, como en iOS.
 *  - Móvil (< 600 px): hoja inferior con muelle, asa visible y cierre deslizándola hacia abajo
 *    (umbral de distancia o de velocidad). El fondo desenfocado se funde.
 *  - Movimiento reducido: solo un fundido corto.
 * El foco queda atrapado por showModal() y vuelve al control que abrió el diálogo.
 */
import { esc } from "./format.js";
import { IOS_EASE, haptic, rectZoom, reducedMotion, spring } from "./motion.js";

const KIND = {
  primary: "btn fx-btn fx-btn-gold dlg-primary",
  danger: "btn fx-btn dlg-danger",
  ghost: "btn ghost fx-btn dlg-ghost",
};

/** Ancho por debajo del cual el diálogo se presenta como hoja inferior. */
export const SHEET_MAX_WIDTH = 600;

/**
 * ¿Se cierra la hoja al soltarla? dy: px arrastrados hacia abajo; vy: velocidad (px/ms, + hacia abajo);
 * height: alto de la hoja. Se cierra si baja más de un tercio (entre 80 y 180 px) o si se lanza rápido.
 */
export function sheetShouldClose({ dy, vy = 0, height = 0 }) {
  if (!(dy > 0)) return false;
  const far = dy >= Math.min(180, Math.max(80, height / 3));
  const flung = vy >= 0.6 && dy >= 24;
  return far || flung;
}

/** Resistencia al arrastrar hacia arriba: la hoja apenas se despega (curva tipo iOS). */
export function rubberBand(offset, limit = 70) {
  if (!(offset < 0)) return Math.max(0, Number(offset) || 0);
  const d = -offset;
  return -Math.round((1 - 1 / ((d * 0.55) / limit + 1)) * limit * 100) / 100;
}

/* --------------- de dónde nace: el último elemento pulsado o el foco --------------- */
let lastPress = null;
if (typeof document !== "undefined")
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.target instanceof Element ? e.target.closest("button, a, [role='button'], label, summary") || e.target : null;
      lastPress = el ? { el, at: performance.now() } : null;
    },
    { capture: true, passive: true },
  );
const visible = (el) => el?.isConnected && el !== document.body && el.getClientRects().length > 0;
/** Control que abrió el diálogo: el foco (teclado) o lo último pulsado (Safari no enfoca botones al hacer clic). */
function openerOf() {
  const focused = document.activeElement;
  const pressed = lastPress && performance.now() - lastPress.at < 1500 ? lastPress.el : null;
  if (pressed && visible(pressed) && (!visible(focused) || focused === document.body || pressed.contains(focused))) return pressed;
  return visible(focused) ? focused : pressed;
}
const rectOf = (el) => (visible(el) ? el.getBoundingClientRect() : null);

/* ------------------------------ animaciones ------------------------------ */
const isSheet = () => innerWidth < SHEET_MAX_WIDTH;
const canAnimate = (el) => typeof el.animate === "function";
function stopAnimations(el) {
  el.getAnimations?.().forEach((a) => a.cancel());
}

function present(dialog, mode, origin) {
  if (!canAnimate(dialog)) return;
  if (reducedMotion()) return dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
  if (mode === "sheet") return dialog.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 560, easing: spring() });
  const z = origin && rectZoom(origin, dialog.getBoundingClientRect());
  if (!z) return dialog.animate([{ transform: "scale(.94)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 360, easing: spring() });
  return dialog.animate(
    [
      { transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})`, opacity: 0 },
      { opacity: 1, offset: 0.3 },
      { transform: "none", opacity: 1 },
    ],
    { duration: 480, easing: IOS_EASE },
  );
}

/** Animación de salida; `from` = desplazamiento actual de la hoja (px) si se está arrastrando. */
function dismissal(dialog, mode, origin, from = 0) {
  if (!canAnimate(dialog)) return null;
  if (reducedMotion()) return dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-out", fill: "forwards" });
  if (mode === "sheet")
    return dialog.animate([{ transform: `translateY(${from}px)` }, { transform: "translateY(100%)" }], {
      duration: from > 0 ? 260 : 320,
      easing: IOS_EASE,
      fill: "forwards",
    });
  const z = origin && rectZoom(origin, dialog.getBoundingClientRect());
  if (!z) return dialog.animate([{ opacity: 1 }, { transform: "scale(.96)", opacity: 0 }], { duration: 200, easing: "ease-in", fill: "forwards" });
  return dialog.animate(
    [
      { transform: "none", opacity: 1 },
      { opacity: 1, offset: 0.5 },
      { transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})`, opacity: 0 },
    ],
    { duration: 300, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" },
  );
}

/* ------------------------------ arrastre de la hoja ------------------------------ */
// Se arrastra desde el asa o el título (touch-action: none en theme.css); el resto del contenido
// sigue desplazándose con normalidad.
function sheetDrag(dialog, onClose) {
  let drag = null;
  const set = (offset) => {
    dialog.style.transform = offset ? `translateY(${offset}px)` : "";
    dialog.style.setProperty("--drag", String(Math.max(0, Math.min(1, offset / (drag?.height || 1)))));
  };
  const down = (e) => {
    if (dialog.dataset.mode !== "sheet" || e.button > 0 || dialog.classList.contains("is-closing")) return;
    if (!(e.target instanceof Element) || !e.target.closest(".sheet-grip, .dialog-card > h2")) return;
    stopAnimations(dialog);
    drag = { id: e.pointerId, y: e.clientY, height: dialog.offsetHeight, offset: 0, samples: [{ y: e.clientY, t: e.timeStamp }] };
    dialog.setPointerCapture?.(e.pointerId);
    dialog.classList.add("is-dragging");
  };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.offset = rubberBand(e.clientY - drag.y);
    drag.samples.push({ y: e.clientY, t: e.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
    set(drag.offset);
  };
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    dialog.classList.remove("is-dragging");
    const first = d.samples[0];
    const last = d.samples.at(-1);
    const vy = last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
    if (e.type !== "pointercancel" && sheetShouldClose({ dy: d.offset, vy, height: d.height })) {
      haptic("light");
      return onClose(d.offset);
    }
    const from = d.offset;
    dialog.style.transform = "";
    dialog.style.removeProperty("--drag");
    if (from && canAnimate(dialog) && !reducedMotion())
      dialog.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], { duration: 460, easing: spring() });
  };
  dialog.addEventListener("pointerdown", down);
  dialog.addEventListener("pointermove", move);
  dialog.addEventListener("pointerup", up);
  dialog.addEventListener("pointercancel", up);
  return () => {
    dialog.removeEventListener("pointerdown", down);
    dialog.removeEventListener("pointermove", move);
    dialog.removeEventListener("pointerup", up);
    dialog.removeEventListener("pointercancel", up);
  };
}

/* ------------------------------ diálogo ------------------------------ */
let current = null; // { finish } del diálogo abierto

/** Hoja de vidrio: en móvil sube desde abajo, en escritorio nace del botón que la abre. */
export function openDialog({ title, body, actions, onOpen, className = "" }) {
  const dialog = document.querySelector("#dialog");
  const opener = openerOf();
  if (!dialog || typeof dialog.showModal !== "function")
    return Promise.resolve(globalThis.confirm?.(`${title}\n\n${body.replace(/<[^>]+>/g, " ")}`) ? "confirm" : "cancel");
  // Un diálogo nuevo sustituye al anterior (su promesa se resuelve como «cancel»).
  current?.finish("cancel");
  dialog.innerHTML =
    `<form method="dialog" class="dialog-card ${esc(className)}"><div class="sheet-grip" aria-hidden="true"><i></i></div>` +
    `<h2 id="dialog-title">${esc(title)}</h2>` +
    `<div class="dialog-body" id="dialog-body">${body}</div>` +
    `<div class="dialog-actions">${actions
      .map(
        (a) =>
          `<button type="${a.keepOpen ? "button" : "submit"}" class="${KIND[a.kind] || KIND.ghost}" value="${esc(a.value)}" data-action="${esc(a.value)}" ${a.autofocus ? "autofocus" : ""}>${esc(a.label)}</button>`,
      )
      .join("")}</div></form>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  dialog.setAttribute("aria-describedby", "dialog-body");
  return new Promise((resolve) => {
    const mode = isSheet() ? "sheet" : "float";
    let closing = false;
    let stopDrag = () => {};
    let downOutside = false;

    const finish = (forced) => {
      if (current?.finish !== finish) return;
      current = null;
      dialog.removeEventListener("close", onNativeClose);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("submit", onSubmit);
      dialog.removeEventListener("click", onClick);
      dialog.removeEventListener("pointerdown", onDown);
      stopDrag();
      if (forced && dialog.open) dialog.close(forced);
      stopAnimations(dialog);
      dialog.classList.remove("is-closing", "is-dragging");
      dialog.style.transform = "";
      dialog.style.removeProperty("--drag");
      delete dialog.dataset.mode;
      const value = forced || dialog.returnValue || "cancel";
      dialog.innerHTML = "";
      if (opener?.isConnected && opener !== document.body) opener.focus?.({ preventScroll: true });
      resolve(value);
    };
    // (un «close» atrasado de un diálogo anterior llega con este ya abierto: se ignora)
    const onNativeClose = () => !dialog.open && finish();

    // Cierre animado: primero la salida, después close() (que dispara «close» → finish).
    const close = (value, from = 0) => {
      if (closing || !dialog.open) return;
      closing = true;
      dialog.classList.add("is-closing");
      const anim = dismissal(dialog, mode, mode === "float" ? rectOf(opener) : null, from);
      const done = () => dialog.open && dialog.close(value);
      if (anim) anim.finished.then(done, done);
      else done();
    };
    const onSubmit = (e) => {
      if (e.target !== dialog.querySelector("form")) return;
      e.preventDefault();
      close(e.submitter?.value ?? "");
    };
    const onCancel = (e) => {
      // Escape: se anima la salida. Si ya se está cerrando, se deja cerrar sin más.
      if (closing) return;
      e.preventDefault();
      close("cancel");
    };
    // Tocar el fondo (fuera de la tarjeta) cierra como «Cancelar».
    const outside = (e) => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e) => (downOutside = outside(e));
    const onClick = (e) => {
      if (downOutside && outside(e)) return close("cancel");
      const button = e.target.closest("button[data-action]");
      if (!button) return;
      const action = actions.find((a) => a.value === button.dataset.action);
      if (action?.onClick) action.onClick(e, dialog);
    };

    current = { finish };
    dialog.returnValue = "";
    dialog.classList.add("fx-glass-strong");
    dialog.classList.remove("fx-sheet", "is-closing");
    dialog.dataset.mode = mode;
    dialog.addEventListener("close", onNativeClose);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("submit", onSubmit);
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("pointerdown", onDown);
    stopDrag = sheetDrag(dialog, (from) => close("cancel", from));
    dialog.showModal();
    present(dialog, mode, mode === "float" ? rectOf(opener) : null);
    onOpen?.(dialog);
  });
}
