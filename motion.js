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
 *   enter(el)                          fallback de entrada (fade-up) para el contenido recién pintado
 *   hideSplash(minMs)                  retira la pantalla de carga con un mínimo de tiempo visible
 *   reducedMotion()                    true si el usuario pidió menos movimiento (sistema o html[data-motion="reduced"])
 */

const hasDOM = typeof document !== "undefined" && typeof window !== "undefined";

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
export function viewTransition(update, dir) {
  const root = document.documentElement;
  const run = () => update();
  if (!hasDOM || reducedMotion() || typeof document.startViewTransition !== "function") {
    run();
    return null;
  }
  if (dir) root.dataset.vt = dir;
  else delete root.dataset.vt;
  let t;
  try {
    t = document.startViewTransition(run);
  } catch {
    run();
    return null;
  }
  // Una transición interrumpida por otra rechaza sus promesas: no es un error.
  t.ready?.catch?.(() => {});
  t.updateCallbackDone?.catch?.(() => {});
  t.finished.finally(() => delete root.dataset.vt).catch(() => {});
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
  items.forEach((el) => io.observe(el));
  // red de seguridad: nada se queda invisible si el observador falla
  setTimeout(() => items.forEach((el) => el.classList.add("in")), 2500);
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

/* --------------------------- arranque (una vez) --------------------------- */
let started = false;
export function initMotion() {
  if (started || !hasDOM) return;
  started = true;
  const root = document.documentElement;
  root.classList.add("fx-js");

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
