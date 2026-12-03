/* tour.js — recorrido guiado de primer uso (4 pasos con foco de luz).
 *
 * El foco se dibuja con un recuadro cuya sombra enorme vela el resto de la
 * pantalla (sin librerías). Es un diálogo modal accesible: el resto de la app
 * queda `inert`, el foco no sale de la tarjeta, Escape lo omite, cada paso se
 * anuncia en una región viva y se recuerda en state.meta.tourDone.
 */
import { markTourDone } from "./meta.js";
import { haptic, reducedMotion } from "./motion.js";

export const TOUR_STEPS = Object.freeze([
  {
    id: "dashboard",
    target: ['.hero', '#sidebar .nav[data-page="dashboard"]'],
    // Parte que nunca debe quedar tapada si el héroe entero no cabe junto a la tarjeta.
    key: [".herotag", "#hero-title"],
    title: "Tu día, de un vistazo",
    text: "Mi panel te dice qué sesión toca hoy, cómo vas con la comida y el agua, y te deja hacer el check-in en menos de un minuto.",
  },
  {
    id: "training",
    target: ['#sidebar .nav[data-page="training"]'],
    title: "Entrenamiento",
    text: "Tu sesión del día con ejercicios explicados. Marca cada serie con sus repeticiones y su carga para seguir tu evolución.",
  },
  {
    id: "nutrition",
    target: ['#sidebar .nav[data-page="nutrition"]'],
    title: "Alimentación",
    text: "Una propuesta de comidas adaptada al tipo de día, y el registro de lo que comes y bebes frente a tu objetivo.",
  },
  {
    id: "profile",
    target: ['#sidebar .nav[data-page="profile"]', "#top .avatar"],
    title: "Mi perfil",
    text: "Tus datos, tus días disponibles, el tamaño del texto y tus copias de seguridad. Desde aquí puedes repetir este recorrido.",
  },
]);

/** Siguiente índice del recorrido para una acción ('next' | 'back' | 'skip'); null = terminar. */
export function tourNext(index, action, total = TOUR_STEPS.length) {
  if (action === "skip") return null;
  if (action === "back") return Math.max(0, index - 1);
  if (action === "next") return index + 1 >= total ? null : index + 1;
  return index;
}

/** Rectángulo del foco con margen, recortado a la ventana. */
export function holeRect(rect, viewport, pad = 8) {
  const x = Math.max(4, rect.left - pad);
  const y = Math.max(4, rect.top - pad);
  const w = Math.min(viewport.width - 4, rect.right + pad) - x;
  const h = Math.min(viewport.height - 4, rect.bottom + pad) - y;
  return { x, y, w: Math.max(0, w), h: Math.max(0, h) };
}

const EDGE = 12; // margen entre la tarjeta y el borde de la ventana
const GAP = 14; // separación entre el foco y la tarjeta

/** Franja vertical útil {top, bottom} (bajo la cabecera fija, sobre la barra inferior). */
const bandOf = (band, vh) => ({ top: Math.max(4, band.top ?? 4), bottom: Math.min(vh - 4, band.bottom ?? vh - 4) });

/**
 * Coloca la tarjeta del recorrido sin tapar nunca lo señalado.
 * target: rectángulo del objetivo; key: su parte imprescindible (por defecto, todo);
 * band: franja visible para el foco; cardH: alto natural de la tarjeta; minCard: alto
 * mínimo legible; side: lado impuesto ('below' | 'above') mientras la página se desplaza.
 * 1) Si la tarjeta cabe entera encima o debajo del objetivo, va al lado con más sitio.
 * 2) Si no, el foco se recorta a lo que cabe junto a la tarjeta, conservando `key`.
 * 3) Si ni así cabe, la tarjeta se limita (maxHeight: su texto se desplaza por dentro).
 * Devuelve { hole: {x, y, w, h}, top, maxHeight (null = alto natural), side }.
 */
export function tourLayout({ target, key = target, viewport, cardH, minCard = 150, band = {}, side, gap = GAP, edge = EDGE, pad = 8 }) {
  const vh = viewport.height;
  const b = bandOf(band, vh);
  const clip = (rect) => {
    const r = holeRect(rect, viewport, pad);
    const y = Math.max(r.y, b.top);
    return { x: r.x, y, w: r.w, h: Math.max(0, Math.min(r.y + r.h, b.bottom) - y) };
  };
  const room = (r) => ({ above: r.y - gap - edge, below: vh - edge - (r.y + r.h) - gap });
  const pick = (s) => side || (s.below >= s.above ? "below" : "above");
  const full = clip(target);
  let s = room(full);
  let at = pick(s);
  if (cardH <= s[at]) return { hole: full, side: at, top: at === "below" ? full.y + full.h + gap : full.y - gap - cardH, maxHeight: null };
  // La tarjeta va al borde de la ventana y el foco llega hasta ella sin perder `key`.
  const core = clip(key);
  s = room(core);
  at = pick(s);
  const h = Math.min(cardH, Math.max(s[at], Math.min(cardH, minCard)));
  const top = at === "below" ? vh - edge - h : edge;
  const y0 = at === "below" ? full.y : Math.max(full.y, top + h + gap);
  const y1 = at === "below" ? Math.min(full.y + full.h, top - gap) : full.y + full.h;
  return { hole: { x: full.x, y: y0, w: full.w, h: Math.max(0, y1 - y0) }, side: at, top, maxHeight: h < cardH ? h : null };
}

/**
 * Cuánto desplazar la página (px, + hacia abajo) para que objetivo y tarjeta quepan
 * juntos, moviéndola lo menos posible (0 si ya caben). Si el objetivo entero no cabe
 * junto a la tarjeta, se centra `key` en el hueco que deja la tarjeta abajo.
 * range: desplazamientos posibles {min, max} (no se puede subir más allá del principio).
 */
export function tourScroll({ target, key = target, viewport, cardH, band = {}, range = {}, gap = GAP, edge = EDGE, pad = 8 }) {
  const vh = viewport.height;
  const b = bandOf(band, vh);
  const top = target.top - pad;
  const bottom = target.bottom + pad;
  const most = top - b.top; // el objetivo no se mete bajo la cabecera…
  const least = bottom - b.bottom; // …ni bajo la barra inferior
  const rMin = range.min ?? -Infinity;
  const rMax = range.max ?? Infinity;
  const options = [
    [Math.max(least, bottom + gap + cardH - (vh - edge)), most], // tarjeta debajo
    [least, Math.min(most, top - gap - cardH - edge)], // tarjeta encima
  ]
    .map(([lo, hi]) => [Math.max(lo, rMin), Math.min(hi, rMax)])
    .filter(([lo, hi]) => lo <= hi)
    .map(([lo, hi]) => Math.min(Math.max(0, lo), hi));
  if (options.length) return Math.round(options.sort((m, n) => Math.abs(m) - Math.abs(n))[0]);
  const keyH = key.bottom - key.top + 2 * pad;
  // Hueco libre sobre la tarjeta a su alto natural; si `key` no cabe, arriba del todo
  // (y tourLayout limitará la tarjeta).
  const room = Math.min(b.bottom, vh - edge - cardH - gap) - b.top;
  const slack = Math.max(0, (room - keyH) / 2);
  return Math.round(key.top - pad - (b.top + slack));
}

let active = null;

export function startTour(app) {
  if (active || typeof document === "undefined") return;
  const visible = (el) => el && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const findTarget = (step) => step.target.map((s) => document.querySelector(s)).find(visible) || null;
  const opener = document.activeElement;
  const outside = [document.querySelector("#shell"), document.querySelector("#sidebar"), document.querySelector(".skip")].filter(Boolean);
  outside.forEach((el) => (el.inert = true));

  const root = document.createElement("div");
  root.className = "tour";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "tour-title");
  root.setAttribute("aria-describedby", "tour-text");
  root.innerHTML =
    `<div class="tour-hole" aria-hidden="true"></div>` +
    `<div class="tour-card fx-glass-strong fx-toast"><ol class="tour-steps" aria-hidden="true">${TOUR_STEPS.map(() => "<li></li>").join("")}</ol>` +
    `<p class="eyebrow tour-count" aria-live="polite"></p><h2 id="tour-title" tabindex="-1"></h2><p id="tour-text"></p>` +
    `<div class="tour-actions"><button type="button" class="textbtn" data-tour="skip">Omitir</button>` +
    `<div><button type="button" class="btn ghost fx-btn" data-tour="back">Atrás</button>` +
    `<button type="button" class="btn fx-btn fx-btn-gold" data-tour="next">Siguiente</button></div></div></div>`;
  document.body.append(root);
  const hole = root.querySelector(".tour-hole");
  const card = root.querySelector(".tour-card");
  let index = 0;

  const text = root.querySelector("#tour-text");
  let lockSide = null; // lado de la tarjeta fijado mientras dura el desplazamiento suave
  let unlock = 0;

  // ¿El objetivo va fijo en pantalla (barra, cabecera) o se mueve con la página?
  const pinned = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (/fixed|sticky/.test(getComputedStyle(n).position)) return true;
    return false;
  };
  // Franja donde el contenido se ve: bajo la cabecera fija y encima de la barra inferior.
  const bandFor = (el) => {
    if (pinned(el)) return {};
    const top = document.querySelector("#top")?.getBoundingClientRect();
    const bar = document.querySelector("#sidebar")?.getBoundingClientRect();
    return {
      top: top?.height ? top.bottom : undefined,
      bottom: bar?.height && bar.top > innerHeight / 2 ? bar.top : undefined,
    };
  };
  const keyRect = (step, target) => {
    const parts = (step.key || []).map((s) => target.querySelector(s)).filter(visible).map((el) => el.getBoundingClientRect());
    if (!parts.length) return target.getBoundingClientRect();
    const r = { left: Math.min(...parts.map((p) => p.left)), top: Math.min(...parts.map((p) => p.top)) };
    return { ...r, right: Math.max(...parts.map((p) => p.right)), bottom: Math.max(...parts.map((p) => p.bottom)) };
  };
  // Alto natural de la tarjeta y mínimo legible (todo menos el texto + dos líneas de texto).
  const measureCard = () => {
    card.classList.remove("is-clamped");
    card.style.maxHeight = "";
    const cardH = card.offsetHeight || 220;
    const line = parseFloat(getComputedStyle(text).lineHeight) || 24;
    return { cardH, minCard: Math.min(cardH, cardH - text.offsetHeight + 2 * line) };
  };

  const place = () => {
    const step = TOUR_STEPS[index];
    const target = findTarget(step);
    const viewport = { width: innerWidth, height: innerHeight };
    const kept = text.scrollTop; // medir quita el límite: se conserva lo ya leído
    const { cardH, minCard } = measureCard();
    if (!target) {
      hole.style.setProperty("--w", "0px");
      hole.style.setProperty("--h", "0px");
      card.style.top = Math.max(EDGE, (viewport.height - cardH) / 2) + "px";
      return;
    }
    const lay = tourLayout({
      target: target.getBoundingClientRect(),
      key: keyRect(step, target),
      viewport,
      cardH,
      minCard,
      band: bandFor(target),
      side: lockSide || undefined,
    });
    hole.style.setProperty("--x", lay.hole.x + "px");
    hole.style.setProperty("--y", lay.hole.y + "px");
    hole.style.setProperty("--w", lay.hole.w + "px");
    hole.style.setProperty("--h", lay.hole.h + "px");
    card.style.top = lay.top + "px";
    if (lay.maxHeight !== null) {
      card.style.maxHeight = lay.maxHeight + "px";
      card.classList.add("is-clamped");
      text.scrollTop = kept;
    }
    // Si el texto se desplaza por dentro, también debe poder hacerlo el teclado.
    const scrolls = text.scrollHeight > text.clientHeight + 1;
    if (scrolls) text.tabIndex = 0;
    else {
      if (document.activeElement === text) root.querySelector('[data-tour="next"]').focus({ preventScroll: true });
      text.removeAttribute("tabindex");
    }
  };

  // Desplaza la página para que el objetivo y la tarjeta quepan juntos (sin animación si se pide).
  const reveal = (step) => {
    const target = findTarget(step);
    if (!target || pinned(target)) return;
    const viewport = { width: innerWidth, height: innerHeight };
    const { cardH, minCard } = measureCard();
    const band = bandFor(target);
    const r = target.getBoundingClientRect();
    const k = keyRect(step, target);
    const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const range = { min: -scrollY, max: max - scrollY };
    const to = Math.min(max, Math.max(0, scrollY + tourScroll({ target: r, key: k, viewport, cardH, band, range })));
    const d = to - scrollY;
    if (Math.abs(d) < 1) return;
    const at = (q) => ({ left: q.left, right: q.right, top: q.top - d, bottom: q.bottom - d });
    const smooth = !reducedMotion();
    // El lado de la tarjeta se decide con la posición final, para que no salte a mitad del desplazamiento.
    if (smooth) {
      lockSide = tourLayout({ target: at(r), key: at(k), viewport, cardH, minCard, band }).side;
      clearTimeout(unlock);
      const release = () => {
        clearTimeout(unlock);
        removeEventListener("scrollend", release);
        lockSide = null;
        if (active) place();
      };
      addEventListener("scrollend", release, { once: true });
      unlock = setTimeout(release, 1200);
    }
    scrollTo({ top: to, behavior: smooth ? "smooth" : "auto" });
  };

  const show = () => {
    const step = TOUR_STEPS[index];
    const last = index === TOUR_STEPS.length - 1;
    root.querySelector(".tour-count").textContent = `Paso ${index + 1} de ${TOUR_STEPS.length}`;
    root.querySelector("#tour-title").textContent = step.title;
    text.textContent = step.text;
    text.scrollTop = 0;
    root.querySelector('[data-tour="back"]').hidden = index === 0;
    root.querySelector('[data-tour="next"]').textContent = last ? "Empezar" : "Siguiente";
    root.querySelectorAll(".tour-steps li").forEach((li, i) => (i === index ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current")));
    card.classList.remove("swap");
    void card.offsetWidth;
    if (index) card.classList.add("swap");
    reveal(step);
    place();
    setTimeout(() => active && place(), reducedMotion() ? 0 : 420); // tras la animación de cambio de paso
    root.querySelector('[data-tour="next"]').focus({ preventScroll: true });
  };

  const finish = () => {
    clearTimeout(unlock);
    lockSide = null;
    removeEventListener("resize", place);
    removeEventListener("scroll", place);
    document.removeEventListener("keydown", onKey, true);
    outside.forEach((el) => (el.inert = false));
    root.remove();
    active = null;
    markTourDone(app.state);
    app.save();
    if (opener?.isConnected && opener !== document.body) opener.focus?.({ preventScroll: true });
    else document.querySelector("#page-title")?.focus({ preventScroll: true });
  };

  const go = (action) => {
    const next = tourNext(index, action);
    if (next === null) {
      if (action === "next") haptic("success");
      return finish();
    }
    index = next;
    haptic("light");
    show();
  };

  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tour]");
    if (b) go(b.dataset.tour);
  });
  // Foco atrapado (además del inert) y Escape para omitir.
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      return go("skip");
    }
    if (e.key !== "Tab") return;
    const focusables = [...card.querySelectorAll('button:not([hidden]), [tabindex="0"]')];
    const first = focusables[0];
    const last = focusables.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (!card.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener("keydown", onKey, true);
  addEventListener("resize", place);
  addEventListener("scroll", place, { passive: true });
  active = { root, finish };
  show();
}

/** Cierra el recorrido si está abierto (p. ej. al cambiar de pantalla). */
export function closeTour() {
  active?.finish();
}
