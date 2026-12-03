import test from "node:test";
import assert from "node:assert/strict";
import { TOUR_STEPS, tourLayout, tourScroll } from "../tour.js";

// Rectángulos como los de getBoundingClientRect (coordenadas de la ventana).
const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
const holeBox = (h) => ({ left: h.x, top: h.y, right: h.x + h.w, bottom: h.y + h.h });
const cardBox = (lay, vw, cardH) => ({ left: 0, right: vw, top: lay.top, bottom: lay.top + (lay.maxHeight ?? cardH) });
const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const contains = (outer, inner) => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;

test("recorrido: la tarjeta va al lado con más sitio sin tapar el objetivo", () => {
  const viewport = { width: 390, height: 844 };
  // objetivo arriba → tarjeta debajo; objetivo en la barra inferior → tarjeta encima
  const up = tourLayout({ target: rect(20, 120, 350, 200), viewport, cardH: 270 });
  assert.equal(up.side, "below");
  assert.equal(up.maxHeight, null);
  assert.equal(overlap(cardBox(up, 390, 270), holeBox(up.hole)), 0);
  const nav = tourLayout({ target: rect(70, 770, 60, 50), viewport, cardH: 340 });
  assert.equal(nav.side, "above");
  assert.equal(overlap(cardBox(nav, 390, 340), holeBox(nav.hole)), 0);
  assert.ok(nav.top >= 12);
});

test("recorrido a 320×568 (QA M2): el héroe no cabe con la tarjeta y su título sigue a la vista", () => {
  const viewport = { width: 320, height: 568 };
  const band = { top: 60, bottom: 488 }; // bajo la cabecera fija y sobre la barra inferior
  // Héroe de 396 px con la etiqueta y el título dentro (posición tras el desplazamiento).
  const hero = rect(12, 40, 296, 396);
  const key = rect(33, 96, 254, 120);
  for (const cardH of [291, 390]) {
    const lay = tourLayout({ target: hero, key, viewport, cardH, band });
    const card = cardBox(lay, 320, cardH);
    assert.equal(overlap(card, holeBox(lay.hole)), 0, `tarjeta de ${cardH}: no tapa el foco`);
    assert.equal(overlap(card, key), 0, `tarjeta de ${cardH}: no tapa el título`);
    assert.ok(contains(holeBox(lay.hole), key), "el foco enseña la etiqueta y el título");
    assert.ok(lay.hole.y >= band.top, "el foco no se mete bajo la cabecera");
    assert.ok(card.top >= 12 && card.bottom <= 568 - 12 + 0.5, "la tarjeta cabe en la ventana");
  }
  // Con texto muy grande la tarjeta se limita (el texto se desplaza dentro), nunca por debajo del mínimo legible.
  const big = tourLayout({ target: hero, key, viewport, cardH: 390, minCard: 200, band });
  assert.ok(big.maxHeight !== null && big.maxHeight >= 200 && big.maxHeight < 390);
});

test("recorrido: desplazamiento mínimo para que objetivo y tarjeta quepan", () => {
  const viewport = { width: 1280, height: 800 };
  const band = { top: 60 };
  // Ya cabe: no se mueve.
  assert.equal(tourScroll({ target: rect(300, 120, 900, 200), viewport, cardH: 265, band }), 0);
  // Le faltan 5 px por abajo: se mueve 5 px, no todo el objetivo hasta arriba.
  const d = tourScroll({ target: rect(300, 223, 900, 283), viewport, cardH: 265, band });
  assert.ok(d >= 5 && d <= 6, `desplaza ${d}`);
  // Sin poder subir más allá del principio, la tarjeta irá debajo (se baja la página).
  const top = tourScroll({ target: rect(300, 248, 900, 306), viewport, cardH: 297, band, range: { min: 0, max: 1800 } });
  assert.ok(top > 0);
  const after = tourLayout({ target: rect(300, 248 - top, 900, 306), viewport, cardH: 297, band });
  assert.equal(after.maxHeight, null);
  assert.equal(after.hole.h, 306 + 16);
  // No caben juntos (320×568): el título queda centrado en el hueco sobre la tarjeta.
  const small = { width: 320, height: 568 };
  const k = rect(33, 361, 254, 120);
  const s = tourScroll({ target: rect(12, 218, 296, 396), key: k, viewport: small, cardH: 291, band: { top: 60, bottom: 488 } });
  const keyTop = k.top - s;
  assert.ok(keyTop - 8 >= 60 && k.bottom - s + 8 <= 568 - 12 - 291 - 14);
});

test("recorrido: el paso 1 marca la etiqueta y el título del héroe como parte imprescindible", () => {
  assert.deepEqual(TOUR_STEPS[0].key, [".herotag", "#hero-title"]);
});
