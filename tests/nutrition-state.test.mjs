// Estado de Alimentación: validación con entradas hostiles, historial, agua, copiar día, recientes y resumen semanal.
import test from "node:test";
import assert from "node:assert/strict";
import { isValidNutritionState as valid, nutritionHistory, nutritionSummary, __test as T } from "../nutrition.js";

const DAY = "2026-01-01";
const entry = (extra) => ({ id: "e1", name: "Arroz", grams: 100, per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }, ...extra });

test("isValidNutritionState acepta estados vacíos y bien formados", () => {
  assert.equal(valid(undefined), true);
  assert.equal(valid(null), true);
  assert.equal(valid({}), true);
  assert.equal(valid({ onboarded: true, log: { [DAY]: [entry()] }, water: { [DAY]: 750 }, favorites: ["pollo-pechuga"] }), true);
  assert.equal(valid(T.createNutritionState()), true);
  assert.equal(valid(Object.assign(Object.create(null), { log: {} })), true);
});

test("isValidNutritionState rechaza tipos que no son objetos simples", () => {
  for (const bad of [[], "x", 1, true, () => 1, new Date(), new Map(), new (class A {})(), { ui: new Date() }, { ui: new Map() }, { ui: [] }, { ui: () => 1 }]) {
    assert.equal(valid(bad), false, String(bad));
  }
});

test("isValidNutritionState rechaza claves peligrosas (__proto__, constructor) en cualquier nivel", () => {
  assert.equal(valid(JSON.parse('{"__proto__":{"polluted":1}}')), false);
  assert.equal(valid(JSON.parse('{"log":{"__proto__":[]}}')), false);
  assert.equal(valid(JSON.parse('{"prefs":{"__proto__":{"x":1}}}')), false);
  assert.equal(valid({ constructor: { prototype: {} } }), false);
  assert.equal(({}).polluted, undefined);
});

test("isValidNutritionState rechaza números no finitos, negativos o fuera de rango", () => {
  assert.equal(valid({ log: { [DAY]: [{ kcal: NaN }] } }), false);
  assert.equal(valid({ log: { [DAY]: [entry({ grams: Infinity })] } }), false);
  assert.equal(valid({ log: { [DAY]: [entry({ grams: -1 })] } }), false);
  assert.equal(valid({ log: { [DAY]: [entry({ grams: "100" })] } }), false);
  assert.equal(valid({ log: { [DAY]: [entry({ per100: { kcal: -1, protein: 0, carbs: 0, fat: 0 } })] } }), false);
  assert.equal(valid({ water: { [DAY]: NaN } }), false);
  assert.equal(valid({ water: { [DAY]: Infinity } }), false);
  assert.equal(valid({ water: { [DAY]: 99999999 } }), false);
  assert.equal(valid({ variants: { [DAY]: { overall: NaN } } }), false);
  assert.equal(valid({ prefs: { manualTargets: { kcal: NaN } } }), false);
  assert.equal(valid({ prefs: { mealsPerDay: 1e9 } }), false);
});

test("isValidNutritionState limita listas, textos, claves y profundidad", () => {
  assert.equal(valid({ log: { [DAY]: new Array(5001).fill(entry()) } }), false);
  assert.equal(valid({ favorites: new Array(5001).fill("a") }), false);
  assert.equal(valid({ customFoods: new Array(5001).fill({ name: "a" }) }), false);
  assert.equal(valid({ waterSteps: { [DAY]: new Array(5001).fill(1) } }), false);
  assert.equal(valid({ prefs: { customAllergies: "x".repeat(30000) } }), false);
  const deep = {};
  let cursor = deep;
  for (let i = 0; i < 20; i += 1) cursor = cursor.a = {};
  assert.equal(valid({ ui: deep }), false);
  const manyDays = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10), []]));
  assert.equal(valid({ log: manyDays }), false);
});

test("isValidNutritionState exige fechas ISO reales y tipos correctos en las preferencias", () => {
  assert.equal(valid({ log: { "2026-13-45": [] } }), false);
  assert.equal(valid({ log: { hola: [] } }), false);
  assert.equal(valid({ log: { "2026-02-30": [] } }), false);
  assert.equal(valid({ onboarded: "yes" }), false);
  assert.equal(valid({ prefs: { supplements: [1] } }), false);
  assert.equal(valid({ prefs: { allergens: "gluten" } }), false);
  assert.equal(valid({ prefs: { diet: 5 } }), false);
});

test("nutritionHistory devuelve días consecutivos, el más antiguo primero, con registro, agua y objetivos", () => {
  const nutrition = T.createNutritionState();
  nutrition.log["2026-03-03"] = [entry({ grams: 200 })];
  nutrition.log["2026-03-04"] = [entry({ grams: 100 }), entry({ id: "e2", grams: 50 })];
  nutrition.water["2026-03-04"] = 1250;
  const ctx = { date: "2026-03-04", day: "strength", state: { profile: { weight: 80 }, nutrition } };
  const history = nutritionHistory(ctx, "2026-03-04", 3);
  assert.deepEqual(history.map((d) => d.date), ["2026-03-02", "2026-03-03", "2026-03-04"]);
  assert.deepEqual(history.map((d) => d.logged), [false, true, true]);
  assert.equal(history[1].kcal, 260);
  assert.equal(history[2].kcal, 195);
  assert.equal(history[2].waterMl, 1250);
  assert.equal(history[0].waterMl, 0);
  for (const day of history) {
    assert.deepEqual(Object.keys(day).sort(), ["carbs", "date", "fat", "kcal", "logged", "protein", "targets", "waterMl"]);
    assert.ok(day.targets.kcal > 0);
  }
});

test("nutritionHistory acota el número de días y tolera contextos y fechas inválidos", () => {
  assert.equal(nutritionHistory({ state: {}, date: "2026-03-04", day: "rest" }, "no-fecha", 1e9).length, 366);
  assert.equal(nutritionHistory({ state: {} }, "2026-03-04", -5).length, 1);
  assert.equal(nutritionHistory({ state: {} }, "2026-03-04", NaN).length, 7);
  assert.equal(nutritionHistory({ state: {} }, "2026-03-04", 2.9).length, 2);
  for (const ctx of [undefined, null, {}, { state: null }, { state: { nutrition: "x" } }, { state: { nutrition: { log: { "2026-01-01": "no" } } } }]) {
    assert.equal(nutritionHistory(ctx, "2026-01-07", 3).length, 3);
  }
});

test("nutritionSummary conserva su forma, incluye agua y no se rompe con un peso inválido", () => {
  const summary = nutritionSummary({ state: { profile: { weight: "abc" } }, date: "2026-03-04", day: "x" });
  assert.deepEqual(Object.keys(summary), ["kcal", "protein", "carbs", "fat", "targets", "water"]);
  assert.deepEqual(Object.keys(summary.water), ["ml", "target"]);
  assert.ok(summary.water.target >= 1500);
  assert.ok(Object.values(summary.targets).every((n) => Number.isFinite(n) && n > 0));
});

test("agua: suma, limita a 5 L por toma y 20 L al día, y se deshace paso a paso", () => {
  const ns = T.createNutritionState();
  assert.equal(T.addWater(ns, DAY, 0), null);
  assert.equal(T.addWater(ns, DAY, -250), null);
  assert.equal(T.addWater(ns, DAY, 6000), null);
  assert.equal(T.addWater(ns, DAY, NaN), null);
  assert.equal(T.addWater(ns, "ayer", 250), null);
  assert.deepEqual(T.addWater(ns, DAY, 250), { ml: 250, added: 250 });
  assert.deepEqual(T.addWater(ns, DAY, 500), { ml: 750, added: 500 });
  assert.equal(T.waterMl(ns, DAY), 750);
  assert.deepEqual(T.undoWater(ns, DAY), { ml: 250, removed: 500 });
  assert.deepEqual(T.undoWater(ns, DAY), { ml: 0, removed: 250 });
  assert.equal(T.undoWater(ns, DAY), null);
  assert.equal(ns.water[DAY], undefined);
  assert.equal(ns.waterSteps[DAY], undefined);
  for (let i = 0; i < 5; i += 1) T.addWater(ns, DAY, 5000);
  assert.equal(T.waterMl(ns, DAY), 20000);
  assert.equal(T.addWater(ns, DAY, 250), null, "no se pasa del tope diario");
  assert.ok(valid(ns));
});

test("objetivo de agua: ~35 ml/kg, más en días de esfuerzo, con tope", () => {
  assert.ok(T.waterTarget({ weight: 80 }, "football") > T.waterTarget({ weight: 80 }, "rest"));
  assert.equal(T.waterTarget({ weight: 80 }, "strength") - T.waterTarget({ weight: 80 }, "rest"), 500);
  assert.equal(T.waterTarget({ weight: 1 }, "rest"), 1500);
  assert.ok(T.waterTarget({ weight: 1000 }, "match") <= 6000);
  assert.ok(Number.isFinite(T.waterTarget(undefined, undefined)));
});

test("copiar día: añade o sustituye, genera ids nuevos y copias profundas, y respeta los límites", () => {
  const ns = T.createNutritionState();
  ns.log["2026-03-03"] = [entry({ id: "a" }), entry({ id: "b", name: "Pollo" })];
  ns.log["2026-03-04"] = [entry({ id: "c", name: "Huevo" })];
  assert.deepEqual(T.copyLogDay(ns, "2026-03-03", "2026-03-03", "append"), { ok: false, reason: "fecha", count: 0 });
  assert.deepEqual(T.copyLogDay(ns, "hoy", "2026-03-04", "append"), { ok: false, reason: "fecha", count: 0 });
  assert.deepEqual(T.copyLogDay(ns, "2026-03-01", "2026-03-04", "append"), { ok: false, reason: "vacio", count: 0 });
  assert.deepEqual(T.copyLogDay(ns, "2026-03-03", "2026-03-04", "append"), { ok: true, count: 2 });
  assert.equal(ns.log["2026-03-04"].length, 3);
  const copies = ns.log["2026-03-04"].slice(1);
  assert.ok(copies.every((c) => c.copiedFrom === "2026-03-03" && !["a", "b"].includes(c.id)));
  assert.notEqual(copies[0].per100, ns.log["2026-03-03"][0].per100, "copia profunda");
  copies[0].per100.kcal = 1;
  assert.equal(ns.log["2026-03-03"][0].per100.kcal, 130);
  assert.deepEqual(T.copyLogDay(ns, "2026-03-03", "2026-03-04", "replace"), { ok: true, count: 2 });
  assert.equal(ns.log["2026-03-04"].length, 2);
  ns.log["2026-03-05"] = new Array(4999).fill(entry());
  assert.equal(T.copyLogDay(ns, "2026-03-03", "2026-03-05", "append").reason, "limite");
  assert.equal(ns.log["2026-03-05"].length, 4999);
});

test("recientes: distintos, el más reciente primero, con los gramos de la última vez y un límite", () => {
  const ns = T.createNutritionState();
  ns.log["2026-03-01"] = [entry({ id: "1", foodId: "arroz-blanco", name: "Arroz", grams: 150 }), entry({ id: "2", foodId: "pollo-pechuga", name: "Pollo", grams: 180 })];
  ns.log["2026-03-02"] = [entry({ id: "3", foodId: "arroz-blanco", name: "Arroz", grams: 200 })];
  ns.log["2026-03-03"] = [{ id: "4", name: "Tarta", grams: 1, kcal: 400, protein: 5, carbs: 50, fat: 20, meal: "cena" }];
  const recent = T.recentFoods(ns, 12);
  assert.deepEqual(recent.map((r) => r.name), ["Tarta", "Arroz", "Pollo"]);
  assert.equal(recent[0].free, true);
  assert.equal(recent[1].grams, 200);
  assert.equal(recent[1].date, "2026-03-02");
  assert.equal(T.recentFoods(ns, 2).length, 2);
  assert.deepEqual(T.recentFoods(T.createNutritionState(), 12), []);
});

test("favoritos: se normalizan sin duplicados y se validan como lista de textos", () => {
  const ns = T.getNs({ state: { nutrition: { favorites: ["a", "a", 3, null, "b"] } } });
  assert.deepEqual(ns.favorites, ["a", "b"]);
  assert.equal(valid({ favorites: ["a", 3] }), false);
});

test("resumen semanal: promedia solo los días con registro y el agua de los días con agua", () => {
  const days = [
    { date: "d1", kcal: 2000, protein: 100, carbs: 250, fat: 60, waterMl: 2000, logged: true, targets: { kcal: 2400, protein: 120, carbs: 300, fat: 70 } },
    { date: "d2", kcal: 0, protein: 0, carbs: 0, fat: 0, waterMl: 0, logged: false, targets: { kcal: 2400, protein: 120, carbs: 300, fat: 70 } },
    { date: "d3", kcal: 2200, protein: 120, carbs: 270, fat: 70, waterMl: 1000, logged: true, targets: { kcal: 2600, protein: 130, carbs: 320, fat: 80 } },
  ];
  const week = T.weeklySummary(days);
  assert.equal(week.days, 3);
  assert.equal(week.loggedDays, 2);
  assert.equal(week.avg.kcal, 2100);
  assert.equal(week.avg.protein, 110);
  assert.equal(week.avgTargets.kcal, 2500);
  assert.equal(week.waterDays, 2);
  assert.equal(week.waterAvg, 1500);
  const empty = T.weeklySummary([]);
  assert.equal(empty.loggedDays, 0);
  assert.equal(empty.avg.kcal, 0);
  assert.equal(T.weeklySummary(null).days, 0);
});

test("getNs normaliza un estado ajeno sin lanzar y deja datos utilizables", () => {
  for (const nutrition of [undefined, null, "x", 5, [], { log: "x", water: [], prefs: 3, favorites: "a", customFoods: [null, 3, {}] }]) {
    const ns = T.getNs({ state: { nutrition } });
    assert.ok(Array.isArray(ns.favorites) && Array.isArray(ns.customFoods));
    assert.ok(ns.prefs && Array.isArray(ns.prefs.allergens));
    assert.ok(ns.log && typeof ns.log === "object");
  }
});
