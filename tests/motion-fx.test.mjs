// Movimiento y acabado (v3): cálculo puro de motion.js, dialog.js y shell.js, ilustraciones y
// comprobaciones estáticas de theme.css (mejora progresiva y animaciones infinitas acotadas).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REVEAL_RANGE, collapseFrames, inViewBand, pressScale, rectZoom, spring, viewTransition } from "../motion.js";
import { SHEET_MAX_WIDTH, rubberBand, sheetShouldClose } from "../dialog.js";
import { toastSwipe } from "../shell.js";
import { ILLUSTRATIONS, illustration } from "../icons.js";
import { emptyState } from "../ui.js";

test("pulsación: 0,97 en botones y más sutil en elementos grandes", () => {
  assert.equal(pressScale(120, 48), 0.97);
  assert.equal(pressScale(44, 44), 0.97);
  assert.equal(pressScale(700, 300), 0.99);
  assert.ok(pressScale(350, 200) > 0.97 && pressScale(350, 200) < 0.99);
  // sin medidas (elemento oculto o datos raros): valor por defecto
  assert.equal(pressScale(0, 0), 0.97);
  assert.equal(pressScale(undefined, "x"), 0.97);
  // nunca hunde más del 3 %
  for (const w of [1, 10, 100, 1000]) assert.ok(pressScale(w, w) >= 0.97);
});

test("el diálogo nace del botón: desplazamiento entre centros y escala acotada", () => {
  const button = { left: 20, top: 700, width: 120, height: 48 };
  const dialog = { left: 100, top: 200, width: 520, height: 400 };
  const z = rectZoom(button, dialog);
  assert.deepEqual(z, { x: -280, y: 324, s: 0.231 });
  // un origen enorme no hace crecer más del 92 % ni encoger por debajo del 20 %
  assert.equal(rectZoom({ left: 0, top: 0, width: 2000, height: 2000 }, dialog).s, 0.92);
  assert.equal(rectZoom({ left: 0, top: 0, width: 1, height: 1 }, dialog).s, 0.2);
  // sin datos válidos: null (se usa la entrada por defecto)
  assert.equal(rectZoom(null, dialog), null);
  assert.equal(rectZoom(button, { left: 0, top: 0, width: 0, height: 10 }), null);
  assert.equal(rectZoom({ left: 0, top: 0, width: Number.NaN, height: 4 }, dialog), null);
});

test("fotogramas para desplegar y plegar filas y banners", () => {
  const [open, closed] = collapseFrames({ height: 64.456, marginTop: 10, paddingTop: 14, paddingBottom: 14 });
  assert.equal(open.height, "64.46px");
  assert.equal(open.marginTop, "10px");
  assert.equal(open.marginBottom, "0px");
  assert.equal(open.opacity, 1);
  assert.deepEqual(
    [closed.height, closed.marginTop, closed.marginBottom, closed.paddingTop, closed.paddingBottom, closed.opacity],
    ["0px", "0px", "0px", "0px", "0px", 0],
  );
  // alturas negativas o basura no producen valores inválidos
  assert.equal(collapseFrames({ height: -5 })[0].height, "0px");
  assert.equal(collapseFrames({ height: "x" })[0].height, "0px");
  assert.equal(collapseFrames()[0].height, "0px");
});

test("revelado: franja de entrada coherente con animation-range de theme.css", () => {
  assert.equal(REVEAL_RANGE, 140);
  assert.equal(inViewBand(100, 844), true);
  assert.equal(inViewBand(844 - 140, 844), true);
  assert.equal(inViewBand(844 - 139, 844), false);
  assert.equal(inViewBand(2000, 844), false);
  const css = readFileSync(new URL("../theme.css", import.meta.url), "utf8");
  assert.match(css, new RegExp(`animation-range: entry 0% entry ${REVEAL_RANGE}px`));
});

test("hoja inferior: se cierra por distancia o por velocidad, nunca hacia arriba", () => {
  assert.equal(SHEET_MAX_WIDTH, 600);
  assert.equal(sheetShouldClose({ dy: 0, vy: 2, height: 500 }), false);
  assert.equal(sheetShouldClose({ dy: -50, vy: 2, height: 500 }), false);
  assert.equal(sheetShouldClose({ dy: Number.NaN, height: 500 }), false);
  // umbral: un tercio de la hoja, entre 80 y 180 px
  assert.equal(sheetShouldClose({ dy: 166, height: 500 }), false);
  assert.equal(sheetShouldClose({ dy: 167, height: 500 }), true);
  assert.equal(sheetShouldClose({ dy: 79, height: 120 }), false);
  assert.equal(sheetShouldClose({ dy: 80, height: 120 }), true);
  assert.equal(sheetShouldClose({ dy: 180, height: 900 }), true);
  // lanzada: poca distancia pero rápida
  assert.equal(sheetShouldClose({ dy: 30, vy: 0.8, height: 500 }), true);
  assert.equal(sheetShouldClose({ dy: 10, vy: 2, height: 500 }), false);
  assert.equal(sheetShouldClose({ dy: 30, vy: 0.3, height: 500 }), false);
});

test("resistencia elástica al tirar de la hoja hacia arriba", () => {
  assert.equal(rubberBand(120), 120);
  assert.equal(rubberBand(0), 0);
  assert.equal(rubberBand("x"), 0);
  const a = rubberBand(-40);
  const b = rubberBand(-400);
  assert.ok(a < 0 && a > -40, "se mueve menos que el dedo");
  assert.ok(b < a, "más tirón, algo más de recorrido");
  assert.ok(b > -70, "nunca pasa del límite");
  assert.equal(rubberBand(-40, 70), -16.74);
});

test("toast: se descarta deslizándolo a un lado o hacia abajo", () => {
  assert.equal(toastSwipe({ dx: 0, dy: 0 }), null);
  assert.equal(toastSwipe({ dx: 30, dy: 4, width: 300 }), null);
  assert.equal(toastSwipe({ dx: 110, dy: 4, width: 300 }), "right");
  assert.equal(toastSwipe({ dx: -110, dy: 10, width: 300 }), "left");
  // en toasts anchos el umbral no pasa de 140 px
  assert.equal(toastSwipe({ dx: 140, dy: 0, width: 900 }), "right");
  // lanzado: poca distancia pero rápido
  assert.equal(toastSwipe({ dx: -24, dy: 2, vx: -0.9, width: 300 }), "left");
  assert.equal(toastSwipe({ dx: 10, dy: 2, vx: 2, width: 300 }), null);
  // hacia abajo
  assert.equal(toastSwipe({ dx: 4, dy: 50 }), "down");
  assert.equal(toastSwipe({ dx: 4, dy: 16, vy: 0.7 }), "down");
  assert.equal(toastSwipe({ dx: 4, dy: 30 }), null);
  // hacia arriba no se descarta
  assert.equal(toastSwipe({ dx: 0, dy: -80, vy: -2 }), null);
});

test("sin DOM: la transición de pantalla ejecuta el cambio directamente y el muelle tiene alternativa", () => {
  let ran = 0;
  assert.equal(viewTransition(() => ran++, "forward", { kind: "tab" }), null);
  assert.equal(ran, 1);
  assert.match(spring(), /^(linear\(|cubic-bezier\()/);
});

test("ilustraciones de estados vacíos: decorativas y solo con clases del tema", () => {
  assert.deepEqual([...ILLUSTRATIONS].sort(), ["ball", "calendar", "chart", "plate", "training", "trophy"]);
  for (const name of ILLUSTRATIONS) {
    const svg = illustration(name);
    assert.match(svg, /^<svg class="ill ill-[a-z]+"[^>]*aria-hidden="true"/);
    assert.match(svg, /viewBox="0 0 120 88"/);
    assert.ok(!/fill="#|stroke="#|style=/.test(svg), `${name}: sin colores en línea`);
    for (const cls of svg.matchAll(/class="([^"]+)"/g))
      for (const c of cls[1].split(" ")) assert.ok(/^(ill|ill-[a-z]+)$/.test(c), `${name}: clase ${c}`);
  }
  assert.equal(illustration("nada"), "");
  assert.equal(illustration("__proto__"), "");
});

test("emptyState: con ilustración, sin ella y con la marca", () => {
  const art = emptyState("Sin registros", "Añade tu <primer> peso.", { art: "chart" });
  assert.match(art, /^<div class="empty empty-art"><span class="empty-ill" aria-hidden="true"><svg class="ill ill-chart"/);
  assert.match(art, /<b>Sin registros<\/b><p>Añade tu &lt;primer&gt; peso\.<\/p><\/div>$/);
  const plain = emptyState("Nada", "Texto");
  assert.match(plain, /^<div class="empty"><span class="empty-mark" aria-hidden="true"><svg/);
  // una ilustración desconocida no rompe: vuelve al estado normal
  assert.equal(emptyState("Nada", "Texto", { art: "otra" }), plain);
  assert.match(emptyState("Nada", "Texto", { brand: true }), /^<div class="empty"><svg class="empty-mark"/);
});

/* ------------------------- theme.css: mejora progresiva ------------------------- */
const theme = readFileSync(new URL("../theme.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Bloques @… { … } con su cabecera, respetando el anidamiento. */
function atBlocks(css, prefix) {
  const out = [];
  let at = css.indexOf(prefix);
  while (at !== -1) {
    const open = css.indexOf("{", at);
    let depth = 0;
    let end = open;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}" && --depth === 0) break;
    }
    out.push({ head: css.slice(at, open).trim(), body: css.slice(open + 1, end) });
    at = css.indexOf(prefix, end);
  }
  return out;
}

test("las animaciones por desplazamiento solo existen dentro de @supports y sin movimiento reducido", () => {
  const decl = /animation-timeline:\s*[^;{]*;/g; // declaraciones (no la condición de @supports)
  const total = (theme.match(decl) || []).length;
  assert.ok(total >= 4);
  const guarded = atBlocks(theme, "@supports (animation-timeline")
    .flatMap((s) => atBlocks(s.body, "@media (prefers-reduced-motion: no-preference)"))
    .map((m) => m.body);
  const inside = guarded.reduce((n, body) => n + (body.match(decl) || []).length, 0);
  assert.equal(inside, total, "todas las animation-timeline están protegidas");
  for (const body of guarded) {
    for (const rule of body.split("}")) {
      if (!rule.includes("animation-timeline")) continue;
      assert.match(rule, /:not\(\[data-motion="reduced"\]\)/, "respeta «Reducir movimiento» de Mi perfil");
      // el shorthand «animation» reinicia animation-timeline: tiene que ir antes
      assert.ok(rule.indexOf("animation:") < rule.indexOf("animation-timeline:"));
    }
  }
});

test("animaciones infinitas: solo el fondo, el borde del vidrio y los indicadores de carga", () => {
  const allowed = new Set(["fx-blob-a", "fx-blob-b", "fx-blob-c", "fx-rim", "fx-shimmer", "fx-progress-sheen", "fx-spin"]);
  const infinite = [...theme.matchAll(/animation:\s*([\w-]+)[^;]*\binfinite\b/g)].map((m) => m[1]);
  assert.ok(infinite.length > 0);
  for (const name of infinite) assert.ok(allowed.has(name), `${name} no debería repetirse sin fin`);
  // el brillo de la línea de progreso y el spinner solo corren mientras se carga
  assert.match(theme, /\.fx-progress\.run:not\(\.done\) > i::after \{[^}]*fx-progress-sheen/);
  assert.match(theme, /\.is-busy::before \{[^}]*fx-spin/);
});

test("transiciones de pantalla: profundidad en pestañas, lateral en fechas y títulos aparte", () => {
  assert.match(theme, /html\[data-vt-kind="tab"\]::view-transition-old\(fx-main\) \{\s*animation: fx-vt-recede/);
  assert.match(theme, /html\[data-vt-kind="tab"\]::view-transition-new\(fx-main\) \{\s*animation: fx-vt-arrive/);
  assert.match(theme, /html\[data-vt-kind="date"\]\[data-vt="forward"\]::view-transition-old\(fx-main\)/);
  assert.match(theme, /html\[data-vt-kind="tab"\]\[data-vt-title\] #page-title \{\s*view-transition-name: fx-title/);
  // la instantánea saliente se queda donde estaba aunque la nueva pantalla empiece arriba
  assert.match(theme, /::view-transition-old\(fx-main\) \{\s*translate: 0 var\(--vt-dy, 0px\);/);
});
