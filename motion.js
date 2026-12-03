/* motion.js — animaciones y respuesta táctil de FitLife (sin dependencias).
 *
 * API pública (todo es seguro de llamar en cualquier momento; si el usuario
 * pide «reducir movimiento» las animaciones se saltan y el resultado final
 * se aplica al instante):
 *   initMotion()                       una vez al arrancar: revelado al desplazar, onda al pulsar,
 *                                      brillo que sigue al puntero, estado de scroll, clase html.fx-js
 *   reveal(root)                       marca [data-reveal] dentro de root para animarlos al entrar en pantalla
 *   countUp(el, to, {from,dur,decimals,suffix})   anima un número dentro de un elemento
 *   ring(svgEl, pct)                   fija --pct (0–1) en un .fx-ring/.fx-bar para animar su relleno
 *   pop(el)                            rebote breve (acción completada)
 *   celebrate(el, {count})             chispas doradas desde el centro de un elemento (récord, sesión completa)
 *   haptic(kind)                       'light' | 'medium' | 'success' | 'warning' (navigator.vibrate si existe)
 *   flip(container, mutate)            anima el reordenado/alta/baja de hijos de una lista (FLIP)
 *   viewTransition(update, dir)        envuelve un cambio de pantalla en View Transitions; dir: 'forward'|'back'|undefined.
 *                                      Devuelve el ViewTransition (o null si no se usa). El contenido de <main>
 *                                      se anima como grupo «fx-main»; cabecera y barra quedan quietas.
 *                                      Tercer argumento opcional { kind: 'tab' | 'date' }: 'tab' da profundidad (la pantalla
 *                                      saliente retrocede) y funde el título grande; 'date' desliza en la dirección del día.
 *   enter(el)                          fallback de entrada (fade-up) para el contenido recién pintado
 *   hideSplash(minMs)                  retira la pantalla de carga con un mínimo de tiempo visible
 *   reducedMotion()                    true si el usuario pidió menos movimiento (sistema o html[data-motion="reduced"])
 *
 * Utilidades para listas y estados (v3):
 *   animateInsert(el)                  el elemento recién añadido despliega su altura y aparece (lista, banner…)
 *   animateRemove(el)                  colapsa altura y funde; luego lo quita del DOM. Devuelve una promesa
 *   pulse(el)                          anillo dorado que se expande desde el borde del elemento (confirmación)
 *   settle(root)                       muestra al instante los [data-reveal] (repintados que no son «entrada»)
 *   captureSkeleton(root) / releaseSkeleton(cap, root)   fundido cruzado del esqueleto al contenido real
 *   spring()                           curva de muelle para WAAPI (linear() si existe; si no, cubic-bezier)
 *   IOS_EASE                           curva estándar de iOS: cubic-bezier(.32,.72,0,1)
 * Puras (probadas en tests/motion.test.mjs): pressScale, rectZoom, collapseFrames, inViewBand.
 * La pulsación con muelle (escala ~0,97) se aplica sola a botones, chips y [data-press] (data-press="off" la evita).
 */

const hasDOM = typeof document !== "undefined" && typeof window !== "undefined";

/** Curva de iOS para presentaciones y desplazamientos. */
export const IOS_EASE = "cubic-bezier(.32,.72,0,1)";
const SPRING_LINEAR =
  "linear(0, 0.1007 3.6%, 0.319 7.1%, 0.5607 10.7%, 0.7709 14.3%, 0.9258 17.9%, 1.0226 21.4%, 1.0706 25%, 1.0835 28.6%, " +
  "1.0752 32.1%, 1.0571 35.7%, 1.0369 39.3%, 1.0193 42.9%, 1.0063 46.4%, 0.9982 50%, 0.9941 53.6%, 0.993 57.1%, 0.9952 64.3%, " +
  "0.9984 71.4%, 1.0001 78.6%, 1.0005 85.7%, 1)";
let springCache;
/** Muelle subamortiguado (mismo que --ease-spring de theme.css) utilizable con element.animate(). */
export function spring() {
  if (springCache) return springCache;
  const ok = typeof CSS !== "undefined" && CSS.supports?.("animation-timing-function", "linear(0, 1)");
  return (springCache = ok ? SPRING_LINEAR : "cubic-bezier(.34,1.45,.64,1)");
}

/* ------------------------------ cálculo puro ------------------------------ */
/** Escala al pulsar: 0,97 en botones; más sutil cuanto más grande es el elemento (una tarjeta ~0,99). */
export function pressScale(width, height) {
  const size = Math.max(Number(width) || 0, Number(height) || 0);
  if (size <= 0) return 0.97;
  return Math.round((1 - Math.min(0.03, 7 / size)) * 1000) / 1000;
}

/**
 * Transformación que lleva el rectángulo `to` (p. ej. un diálogo) a parecer que nace de `from`
 * (el botón que lo abre): desplazamiento entre centros y escala uniforme acotada.
 * Rectángulos { left, top, width, height }. Devuelve { x, y, s } o null si no hay datos.
 */
export function rectZoom(from, to) {
  if (!from || !to || !(to.width > 0) || !(to.height > 0) || !(from.width >= 0) || !(from.height >= 0)) return null;
  const cx = (r) => r.left + r.width / 2;
  const cy = (r) => r.top + r.height / 2;
  const s = Math.min(0.92, Math.max(0.2, Math.max(from.width / to.width, from.height / to.height)));
  return { x: Math.round(cx(from) - cx(to)), y: Math.round(cy(from) - cy(to)), s: Math.round(s * 1000) / 1000 };
}

/** Fotogramas [abierto, cerrado] para desplegar o colapsar un elemento (altura, márgenes y relleno). */
export function collapseFrames({ height = 0, marginTop = 0, marginBottom = 0, paddingTop = 0, paddingBottom = 0 } = {}) {
  const px = (v) => `${Math.round((Number(v) || 0) * 100) / 100}px`;
  return [
    {
      height: px(Math.max(0, Number(height) || 0)),
      marginTop: px(marginTop),
      marginBottom: px(marginBottom),
      paddingTop: px(paddingTop),
      paddingBottom: px(paddingBottom),
      opacity: 1,
      transform: "none",
    },
    { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0, transform: "scale(.98)" },
  ];
}

/** Franja inferior (px) en la que una tarjeta aún está «entrando»: mismo valor que animation-range en theme.css. */
export const REVEAL_RANGE = 140;
/** ¿El elemento ya ha entrado del todo en pantalla (su borde superior está por encima de la franja de entrada)? */
export const inViewBand = (top, viewportHeight, range = REVEAL_RANGE) => top <= viewportHeight - range;

export function reducedMotion() {
  if (!hasDOM) return false;
  // «Reducir movimiento» de Mi perfil (html[data-motion="reduced"]) o el ajuste del sistema.
  if (document.documentElement?.dataset?.motion === "reduced") return true;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ------------------------------ háptica ------------------------------ */
const HAPTICS = {
  light: 8,
  medium: 16,
  success: [10, 40, 18],
  warning: [20, 50, 20],
};
export function haptic(kind = "light") {
  try {
    if (hasDOM && typeof navigator.vibrate === "function" && !reducedMotion()) navigator.vibrate(HAPTICS[kind] ?? HAPTICS.light);
  } catch {
    /* sin vibración: no pasa nada */
  }
}

/* ------------------------------ números ------------------------------ */
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Valor intermedio de un contador (puro, para pruebas). */
export function countValue(from, to, progress, decimals = 0) {
  const v = from + (to - from) * easeOutExpo(Math.min(Math.max(progress, 0), 1));
  const k = Math.pow(10, decimals);
  return Math.round(v * k) / k;
}

export function countUp(el, to, { from = 0, dur = 800, decimals = 0, suffix = "", locale = "es-ES" } = {}) {
  if (!el) return;
  const fmt = (v) => v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
  if (!Number.isFinite(to) || reducedMotion() || typeof requestAnimationFrame !== "function") {
    el.textContent = fmt(Number.isFinite(to) ? to : 0);
    return;
  }
  const start = performance.now();
  const token = (el.__fxCount = Symbol());
  const step = (now) => {
    if (el.__fxCount !== token) return; // otra animación tomó el relevo
    const p = (now - start) / dur;
    el.textContent = fmt(countValue(from, to, p, decimals));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ------------------------- anillos y barras ------------------------- */
export function ring(el, pct) {
  if (!el) return;
  const v = Number.isFinite(pct) ? Math.min(Math.max(pct, 0), 1.5) : 0;
  // un frame después, para que la transición CSS parta del valor anterior
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => el.style.setProperty("--pct", String(v)));
  else el.style.setProperty("--pct", String(v));
}

/* ------------------------------ acciones ------------------------------ */
export function pop(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove("fx-pop");
  void el.offsetWidth; // reinicia la animación
  el.classList.add("fx-pop");
  setTimeout(() => el.classList.remove("fx-pop"), 560);
}

const SPARK = ["#d2b55b", "#e6d08a", "#fff4d6", "#8f4fe6", "#d5bcff"];
export function celebrate(el, { count = 16 } = {}) {
  haptic("success");
  if (!el || reducedMotion() || !hasDOM || typeof el.animate !== "function") return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (let i = 0; i < count; i++) {
    const p = document.createElement("i");
    p.className = "fx-particle";
    p.style.left = cx + "px";
    p.style.top = cy + "px";
    p.style.background = SPARK[i % SPARK.length];
    document.body.appendChild(p);
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const dist = 46 + Math.random() * 64;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 18;
    const anim = p.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 },
      ],
      { duration: 620 + Math.random() * 260, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" },
    );
    anim.onfinish = () => p.remove();
  }
}

/* --------------------------------- FLIP --------------------------------- */
export function flip(container, mutate) {
  if (!container) return void mutate?.();
  const first = new Map();
  for (const child of container.children) first.set(child, child.getBoundingClientRect());
  mutate?.();
  if (reducedMotion()) return;
  for (const child of container.children) {
    const a = first.get(child);
    const b = child.getBoundingClientRect();
    if (!a) {
      child.animate?.([{ opacity: 0, transform: "translateY(12px) scale(.97)" }, { opacity: 1, transform: "none" }], {
        duration: 420,
        easing: "cubic-bezier(.34,1.45,.64,1)",
      });
      continue;
    }
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (!dx && !dy) continue;
    child.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
      duration: 380,
      easing: "cubic-bezier(.22,1,.36,1)",
    });
  }
}

/* ------------------------- transición de pantalla ------------------------- */
let activeTransition = null;
/** ¿Hay una View Transition en curso? */
export const transitionActive = () => Boolean(activeTransition);

function clearTransitionFlags(root) {
  delete root.dataset.vt;
  delete root.dataset.vtKind;
  delete root.dataset.vtTitle;
}

/**
 * Cambio de pantalla con View Transitions. Solo se anima <main> (grupo «fx-main»); cabecera y barra
 * quedan quietas. kind 'tab': la pantalla saliente retrocede (escala y se oscurece) y la nueva entra
 * desde el lado de la pestaña; el título grande y el compacto se funden por separado.
 * kind 'date' (o sin kind, con dir): deslizamiento lateral corto en la dirección del día.
 */
export function viewTransition(update, dir, { kind } = {}) {
  const run = () => update();
  if (!hasDOM || reducedMotion() || typeof document.startViewTransition !== "function") {
    run();
    return null;
  }
  const root = document.documentElement;
  const main = document.querySelector("#content");
  const before = main ? main.getBoundingClientRect().top : 0;
  if (dir) root.dataset.vt = dir;
  else delete root.dataset.vt;
  root.dataset.vtKind = kind || (dir ? "slide" : "fade");
  // El título grande se funde aparte solo si se ve ahora (si no, el compacto de la cabecera hace el relevo).
  const title = kind === "tab" ? document.querySelector("#page-title") : null;
  const box = title?.getBoundingClientRect();
  if (box && box.bottom > 70 && box.top < innerHeight) root.dataset.vtTitle = "";
  else delete root.dataset.vtTitle;
  // La instantánea saliente se dibuja donde estaba (aunque la nueva pantalla empiece arriba del todo)
  // y retrocede hacia el centro de la ventana, no hacia el centro de una página larga.
  root.style.setProperty("--vt-oy", `${Math.round(innerHeight / 2 - before)}px`);
  root.style.setProperty("--vt-dy", "0px");
  let t;
  try {
    t = document.startViewTransition(() => {
      run();
      if (main) root.style.setProperty("--vt-dy", `${Math.round(before - main.getBoundingClientRect().top)}px`);
    });
  } catch {
    clearTransitionFlags(root);
    run();
    return null;
  }
  activeTransition = t;
  // Una transición interrumpida por otra rechaza sus promesas: no es un error.
  t.ready?.catch?.(() => {});
  t.updateCallbackDone?.catch?.(() => {});
  t.finished
    .finally(() => {
      if (activeTransition !== t) return; // otra transición tomó el relevo: sus marcas siguen valiendo
      activeTransition = null;
      clearTransitionFlags(root);
    })
    .catch(() => {});
  return t;
}

export function enter(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove("fx-enter");
  void el.offsetWidth;
  el.classList.add("fx-enter");
  setTimeout(() => el.classList.remove("fx-enter"), 640);
}

/* ------------------------------- revelado ------------------------------- */
let observer = null;
function getObserver() {
  if (observer || typeof IntersectionObserver !== "function") return observer;
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        observer.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.06 },
  );
  return observer;
}
/** ¿El navegador anima por posición de desplazamiento (animation-timeline: view())? */
export const scrollReveal = () =>
  hasDOM && typeof CSS !== "undefined" && Boolean(CSS.supports?.("animation-timeline: view()")) && !reducedMotion();

export function reveal(root = document) {
  if (!hasDOM) return;
  const items = [...root.querySelectorAll("[data-reveal]:not(.in)")];
  const io = getObserver();
  items.forEach((el, i) => {
    if (!el.style.getPropertyValue("--i")) el.style.setProperty("--i", String(Math.min(i, 8)));
  });
  if (!io || reducedMotion()) {
    items.forEach((el) => el.classList.add("in"));
    return;
  }
  // Lo que ya se ve entra escalonado; lo que queda más abajo lo anima el propio desplazamiento
  // (theme.css, .fx-sv con animation-timeline: view()), así que se marca visible desde ya
  // (.fx-sd: sin transición). Sin la animación, el estado final ya es visible.
  const byScroll = scrollReveal();
  const vh = innerHeight;
  items.forEach((el) => {
    if (byScroll && !inViewBand(el.getBoundingClientRect().top, vh)) el.classList.add("in", "fx-sd", "fx-sv");
    else io.observe(el);
  });
  // red de seguridad: nada se queda invisible si el observador falla
  setTimeout(() => items.forEach((el) => el.classList.add("in")), 2500);
}

/** Repintado que no es una «entrada»: todo visible al instante, sin transición de revelado. */
export function settle(root = document) {
  if (!hasDOM) return;
  root.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("in", "fx-sd"));
}

/* --------------------------- listas: altas y bajas --------------------------- */
const boxOf = (el) => {
  const cs = getComputedStyle(el);
  return {
    height: el.offsetHeight,
    marginTop: parseFloat(cs.marginTop),
    marginBottom: parseFloat(cs.marginBottom),
    paddingTop: parseFloat(cs.paddingTop),
    paddingBottom: parseFloat(cs.paddingBottom),
  };
};

/**
 * Despliega un elemento recién añadido (altura, márgenes y opacidad) para que lo de debajo
 * baje con suavidad. Con movimiento reducido solo se funde. Devuelve la Animation (o null).
 */
export function animateInsert(el, { duration = 420 } = {}) {
  if (!hasDOM || !el?.isConnected || typeof el.animate !== "function") return null;
  if (reducedMotion()) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
  const [open, closed] = collapseFrames(boxOf(el));
  const overflow = el.style.overflow;
  el.style.overflow = "hidden";
  const a = el.animate([{ ...closed, transform: "translateY(-6px) scale(.98)" }, open], { duration, easing: IOS_EASE });
  const done = () => (el.style.overflow = overflow);
  a.finished.then(done, done);
  return a;
}

/**
 * Colapsa y funde un elemento y después lo quita del DOM (remove: false lo deja oculto).
 * Mientras sale queda inerte y oculto a los lectores de pantalla. Devuelve una promesa.
 * Si el foco estaba dentro, muévelo antes a un sitio con sentido.
 */
export function animateRemove(el, { duration = 320, remove = true } = {}) {
  if (!el) return Promise.resolve();
  const finish = () => {
    if (remove) el.remove();
    else el.hidden = true;
  };
  if (!hasDOM || !el.isConnected || typeof el.animate !== "function") {
    finish();
    return Promise.resolve();
  }
  el.setAttribute("aria-hidden", "true");
  el.inert = true;
  el.style.pointerEvents = "none";
  const a = reducedMotion()
    ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-out", fill: "forwards" })
    : (() => {
        el.style.overflow = "hidden";
        return el.animate(collapseFrames(boxOf(el)), { duration, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
      })();
  return a.finished.then(finish, finish);
}

/** Anillo dorado que se expande desde el contorno de `el` (confirmación). Solo transform y opacidad. */
export function pulse(el) {
  if (!hasDOM || !el?.isConnected || reducedMotion()) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const ring = document.createElement("i");
  ring.className = "fx-pulse-ring";
  ring.setAttribute("aria-hidden", "true");
  Object.assign(ring.style, {
    left: r.left + "px",
    top: r.top + "px",
    width: r.width + "px",
    height: r.height + "px",
    borderRadius: getComputedStyle(el).borderRadius,
  });
  document.body.append(ring);
  if (typeof ring.animate !== "function") return ring.remove();
  const grow = 14; // px que crece por cada lado
  ring.animate(
    [
      { transform: "scale(1)", opacity: 0.95 },
      { transform: `scale(${1 + (2 * grow) / r.width}, ${1 + (2 * grow) / r.height})`, opacity: 0 },
    ],
    { duration: 720, easing: "cubic-bezier(.22,1,.36,1)" },
  ).onfinish = () => ring.remove();
}

/* ---------------------- esqueleto → contenido (sin salto) ---------------------- */
/** Antes de pintar el contenido real: recuerda dónde estaba el esqueleto (null si no hay o no hace falta). */
export function captureSkeleton(root) {
  if (!hasDOM || !root || reducedMotion() || activeTransition) return null;
  const el = root.querySelector(".skeleton-page");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.height) return null;
  return { el, top: r.top + scrollY, left: r.left + scrollX, width: r.width };
}
/** Después de pintar: el esqueleto se queda encima un instante y se funde mientras aparece el contenido. */
export function releaseSkeleton(cap, root) {
  if (!cap || !hasDOM) return;
  const { el } = cap;
  Object.assign(el.style, { position: "absolute", top: cap.top + "px", left: cap.left + "px", width: cap.width + "px", margin: "0" });
  el.classList.add("fx-skeleton-out");
  document.body.append(el);
  root?.classList.add("fx-from-skeleton");
  setTimeout(() => root?.classList.remove("fx-from-skeleton"), 480);
  if (typeof el.animate !== "function") return el.remove();
  const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "ease-out", fill: "forwards" });
  a.finished.then(() => el.remove(), () => el.remove());
}

/* ------------------------------ pantalla de carga ------------------------------ */
const splashStart = hasDOM ? performance.now() : 0;
export function hideSplash(minMs = 900) {
  if (!hasDOM) return;
  const el = document.getElementById("splash");
  if (!el) return;
  const wait = reducedMotion() ? 0 : Math.max(0, minMs - (performance.now() - splashStart));
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 700);
  }, wait);
}

/* --------------------------- pulsación con muelle --------------------------- */
// Botones, chips y elementos pulsables. Se excluyen los que ya tienen su propio indicador que se
// desliza (barra de navegación, días, controles segmentados) para no descuadrarlo.
const PRESSABLE =
  "button, [role='button'], .fx-btn, .fx-press, .btn, .limebtn, .textbtn, .filebtn, .avatar, .datecontrol, .checks label, .scale-opts label, summary, [data-press]";
const NO_PRESS = "[data-press='off'], .nav, .day, .segmented, .fx-seg, .tour-hole";
const canScale = () => typeof CSS !== "undefined" && Boolean(CSS.supports?.("scale", "1"));

function pressTarget(e) {
  const t = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
  if (!t || t.closest(NO_PRESS) || t.matches(":disabled, [aria-disabled='true'], .is-busy")) return null;
  return t;
}
function pressIn(el) {
  el.classList.add("is-pressed");
  if (reducedMotion() || !canScale() || typeof el.animate !== "function") return;
  el.__fxPress?.cancel();
  const s = pressScale(el.offsetWidth, el.offsetHeight);
  // propiedad `scale` (no transform): se suma a cualquier transform que ya tenga el elemento
  el.__fxPress = el.animate([{ scale: "1" }, { scale: String(s) }], { duration: 110, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
}
function pressOut(el) {
  if (!el) return;
  el.classList.remove("is-pressed");
  const anim = el.__fxPress;
  if (!anim) return;
  el.__fxPress = null;
  const from = el.isConnected ? getComputedStyle(el).scale : "none";
  anim.cancel();
  if (!el.isConnected || from === "none" || from === "1" || reducedMotion()) return;
  el.__fxPress = el.animate([{ scale: from }, { scale: "1" }], { duration: 460, easing: spring() });
  el.__fxPress.onfinish = () => (el.__fxPress = null);
}

/* --------------------------- arranque (una vez) --------------------------- */
let started = false;
export function initMotion() {
  if (started || !hasDOM) return;
  started = true;
  const root = document.documentElement;
  root.classList.add("fx-js");

  // pulsación con muelle: hunde al tocar y rebota al soltar
  let pressed = null;
  const release = () => {
    pressOut(pressed);
    pressed = null;
  };
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button > 0) return;
      release();
      pressed = pressTarget(e);
      if (pressed) pressIn(pressed);
    },
    { passive: true, capture: true },
  );
  for (const type of ["pointerup", "pointercancel", "dragstart"]) document.addEventListener(type, release, { passive: true, capture: true });
  document.addEventListener("pointerout", (e) => pressed && e.target === pressed && !pressed.contains(e.relatedTarget) && release(), {
    passive: true,
  });

  // la píldora de los controles segmentados se estira al saltar de opción (theme.css: .is-moving)
  document.addEventListener("change", (e) => {
    const t = e.target;
    const seg = t instanceof Element && t.matches("input[type='radio']") ? t.closest(".segmented, .fx-seg") : null;
    if (!seg || reducedMotion()) return;
    seg.classList.remove("is-moving");
    void seg.offsetWidth;
    seg.classList.add("is-moving");
    clearTimeout(seg.__fxSeg);
    seg.__fxSeg = setTimeout(() => seg.classList.remove("is-moving"), 560);
    haptic("light");
  });

  // onda al pulsar botones de vidrio y elementos con .fx-press
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (reducedMotion() || e.button > 0) return;
      const t = e.target instanceof Element ? e.target.closest(".fx-btn, .fx-press") : null;
      if (!t || t.matches("[disabled], [aria-disabled='true']")) return;
      const box = t.getBoundingClientRect();
      const dot = document.createElement("span");
      dot.className = "fx-ripple";
      dot.style.left = e.clientX - box.left + "px";
      dot.style.top = e.clientY - box.top + "px";
      if (getComputedStyle(t).position === "static") t.style.position = "relative";
      t.appendChild(dot);
      setTimeout(() => dot.remove(), 700);
      haptic("light");
    },
    { passive: true },
  );

  // brillo especular que sigue al puntero (solo ratón/lápiz)
  let frame = 0;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const g = e.target instanceof Element ? e.target.closest(".fx-glass, .fx-glass-strong") : null;
        if (!g) return;
        const b = g.getBoundingClientRect();
        g.style.setProperty("--mx", e.clientX - b.left + "px");
        g.style.setProperty("--my", e.clientY - b.top + "px");
      });
    },
    { passive: true },
  );

  // estado de desplazamiento para la cabecera de vidrio
  const onScroll = () => {
    if (window.scrollY > 6) root.dataset.scrolled = "";
    else delete root.dataset.scrolled;
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  reveal(document);
}

/* ------------------------- foco sin aro dorado ------------------------- */
/**
 * Lleva el foco a un elemento sin pintar el aro de :focus-visible.
 * El navegador da por hecho que el foco que mueve el código viene del teclado, y
 * el aro aparece sobre botones y títulos (recorrido guiado, temporizadores) como
 * si fueran un campo activo. Se marca el elemento para saltarse el aro y se
 * retira la marca en cuanto la persona usa el teclado o el foco se va.
 */
let quietFocus = null;
export function focusQuiet(el, options) {
  if (!el || typeof el.focus !== "function") return null;
  if (typeof document === "undefined") return el;
  if (quietFocus && quietFocus !== el) quietFocus.classList.remove("js-quiet-focus");
  quietFocus = el;
  el.classList.add("js-quiet-focus");
  el.addEventListener("blur", function forget() {
    el.classList.remove("js-quiet-focus");
    el.removeEventListener("blur", forget);
    if (quietFocus === el) quietFocus = null;
  });
  try {
    el.focus(options || { preventScroll: true });
  } catch (error) {
    el.focus();
  }
  return el;
}
if (typeof document !== "undefined")
  document.addEventListener(
    "keydown",
    () => {
      if (!quietFocus) return;
      quietFocus.classList.remove("js-quiet-focus");
      quietFocus = null;
    },
    true,
  );
