import test from "node:test";
import assert from "node:assert/strict";
import { TAB_ORDER, btnClass, dateDirection, ratio, tabDirection } from "../ui.js";
import { TOUR_STEPS, holeRect, tourNext } from "../tour.js";
import { noticeDuration } from "../shell.js";

test("dirección de la transición entre pestañas sigue el orden de la barra", () => {
  assert.deepEqual(TAB_ORDER, ["dashboard", "training", "nutrition", "progress", "profile"]);
  assert.equal(tabDirection("dashboard", "progress"), "forward");
  assert.equal(tabDirection("profile", "training"), "back");
  assert.equal(tabDirection("profile", "profile"), undefined);
  assert.equal(tabDirection("nada", "profile"), undefined);
});

test("dirección al cambiar de día o de semana", () => {
  assert.equal(dateDirection("2026-12-01", "2026-12-08"), "forward");
  assert.equal(dateDirection("2026-12-08", "2026-12-01"), "back");
  assert.equal(dateDirection("2026-12-01", "2026-12-01"), undefined);
  assert.equal(dateDirection(undefined, "2026-12-01"), undefined);
});

test("proporción segura para anillos y barras", () => {
  assert.equal(ratio(50, 100), 0.5);
  assert.equal(ratio(150, 100), 1);
  assert.equal(ratio(-3, 100), 0);
  assert.equal(ratio(10, 0), 0);
  assert.equal(ratio(NaN, 100), 0);
});

test("jerarquía de botones: oro, vidrio y texto", () => {
  assert.match(btnClass("btn"), /fx-btn-gold/);
  assert.match(btnClass("ghost"), /fx-btn/);
  assert.doesNotMatch(btnClass("ghost"), /gold/);
  assert.equal(btnClass("textbtn"), "textbtn");
});

test("recorrido guiado: 4 pasos, avanzar, retroceder y omitir", () => {
  assert.equal(TOUR_STEPS.length, 4);
  assert.equal(tourNext(0, "next"), 1);
  assert.equal(tourNext(3, "next"), null);
  assert.equal(tourNext(0, "back"), 0);
  assert.equal(tourNext(2, "back"), 1);
  assert.equal(tourNext(2, "skip"), null);
  for (const step of TOUR_STEPS) assert.ok(step.title && step.text && step.target.length);
});

test("foco del recorrido: margen y recorte a la ventana", () => {
  const vp = { width: 390, height: 844 };
  assert.deepEqual(holeRect({ left: 20, top: 100, right: 120, bottom: 140 }, vp), { x: 12, y: 92, w: 116, h: 56 });
  const edge = holeRect({ left: 0, top: 800, right: 390, bottom: 860 }, vp);
  assert.equal(edge.x, 4);
  assert.equal(edge.x + edge.w, 386);
  assert.equal(edge.y + edge.h, 840);
});

test("los avisos duran más cuanto más texto, con límites", () => {
  assert.equal(noticeDuration(""), 5000);
  assert.ok(noticeDuration("Perfil guardado.") > 5000);
  assert.equal(noticeDuration("x".repeat(1000)), 12000);
});
