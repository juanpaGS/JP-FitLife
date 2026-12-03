// Lista de la compra (shopping.js) y su integración con el plan y el estado de Alimentación.
import test from "node:test";
import assert from "node:assert/strict";
import {
  weekStartOf, weekDatesOf, shiftWeek, weeksBetween, SHOP_SECTIONS, sectionFor, roundWeight, weightText, purchaseFor,
  aggregatePlans, buildShoppingList, shoppingProgress, shoppingText, SHOPPING_LIMITS, createShoppingState,
  normalizeShopping, isValidShopping, toggleShoppingItem, checkedFor
} from "../shopping.js";
import { __test as T, isValidNutritionState } from "../nutrition.js";

const FOODS = T.allFoods(T.createNutritionState());
const food = (id) => FOODS.find((f) => f.id === id);
const plan = (date, items) => ({ date, meals: [{ slot: "comida", items: items.map(([id, grams]) => ({ food: food(id), grams })) }] });

// --- Semanas ---------------------------------------------------------------------------

test("semana de lunes a domingo, también al cruzar mes y año", () => {
  assert.equal(weekStartOf("2026-03-04"), "2026-03-02");
  assert.equal(weekStartOf("2026-03-02"), "2026-03-02");
  assert.equal(weekStartOf("2026-03-08"), "2026-03-02", "el domingo cierra la semana");
  assert.equal(weekStartOf("2027-01-01"), "2026-12-28");
  assert.deepEqual(weekDatesOf("2026-03-31"), ["2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04", "2026-04-05"]);
  assert.equal(weekStartOf("2026-02-30"), "");
  assert.deepEqual(weekDatesOf("hoy"), []);
});

test("navegación entre semanas", () => {
  assert.equal(shiftWeek("2026-03-04", 1), "2026-03-09");
  assert.equal(shiftWeek("2026-03-04", -1), "2026-02-23");
  assert.equal(shiftWeek("2026-03-04", 0), "2026-03-02");
  assert.equal(weeksBetween("2026-03-04", "2026-03-20"), 2);
  assert.equal(weeksBetween("2026-03-20", "2026-03-04"), -2);
  // Cambio de hora (29 de marzo de 2026 en España): sigue dando semanas enteras.
  assert.equal(weeksBetween("2026-03-23", "2026-03-30"), 1);
});

// --- Redondeo y unidades de compra --------------------------------------------------------

test("peso: escalones de 50 g hasta 500 g y de 100 g después", () => {
  assert.equal(roundWeight(0), 0);
  assert.equal(roundWeight(1), 50);
  assert.equal(roundWeight(260), 300);
  assert.equal(roundWeight(500), 500);
  assert.equal(roundWeight(501), 600);
  assert.equal(weightText(1500), "1,5 kg");
  assert.equal(weightText(300), "300 g");
});

test("huevos por media docena, frutas por piezas y yogures por unidades", () => {
  assert.deepEqual([purchaseFor(food("huevo"), 100).qty, purchaseFor(food("huevo"), 100).text], [6, "6 huevos"]);
  assert.equal(purchaseFor(food("huevo"), 350).qty, 12);
  assert.equal(purchaseFor(food("platano"), 240).text, "2 plátanos");
  assert.equal(purchaseFor(food("platano"), 250).text, "3 plátanos", "se redondea hacia arriba");
  assert.equal(purchaseFor(food("yogur-natural"), 125).text, "1 yogur");
  assert.equal(purchaseFor(food("yogur-natural"), 500).text, "4 yogures");
});

test("envases y líquidos: sobres, bricks de 1 l y aceite en botellas de 250 ml", () => {
  assert.equal(purchaseFor(food("pavo-lonchas"), 160).text, "2 sobres de 100 g");
  assert.equal(purchaseFor(food("leche"), 1300).text, "2 l");
  assert.equal(purchaseFor(food("leche"), 200).text, "1 l");
  assert.equal(purchaseFor(food("aceite"), 70).text, "250 ml");
});

test("arroz y pasta se compran en seco; pollo y ternera, en crudo (con nota de lo cocinado)", () => {
  const rice = purchaseFor(food("arroz"), 840);
  assert.equal(rice.text, "300 g en seco");
  assert.match(rice.note, /840 g ya cocinado/);
  const chicken = purchaseFor(food("pollo"), 600);
  assert.equal(chicken.text, "800 g en crudo");
  assert.match(chicken.note, /cocinado/);
});

test("lo que no tiene regla (y los alimentos propios) se compra a peso", () => {
  const custom = T.normalizeCustomFood({ id: "custom-1", name: "Mi granola", kcal: 450, protein: 10, carbs: 60, fat: 18 }, 0);
  assert.deepEqual(purchaseFor(custom, 230), { qty: 250, unit: "g", text: "250 g", buyGrams: 250, note: "" });
  const huevoPropio = Object.assign({}, food("huevo"), { custom: true });
  assert.equal(purchaseFor(huevoPropio, 100).text, "100 g", "un alimento propio no hereda reglas por su id");
});

test("secciones del supermercado según el grupo del alimento", () => {
  assert.equal(SHOP_SECTIONS.length, 8);
  assert.equal(sectionFor(food("platano")), "fruteria");
  assert.equal(sectionFor(food("pollo")), "carniceria");
  assert.equal(sectionFor(food("huevo")), "lacteos");
  assert.equal(sectionFor(food("arroz")), "panaderia");
  assert.equal(sectionFor(food("lentejas")), "legumbres");
  assert.equal(sectionFor(food("aceite")), "frutos-secos");
  assert.equal(sectionFor({ group: "desconocido" }), "despensa");
  assert.equal(sectionFor(null), "despensa");
});

// --- Suma de la semana ------------------------------------------------------------------

test("suma por alimento y cuenta los días distintos", () => {
  const rows = aggregatePlans([
    plan("2026-03-02", [["arroz", 150], ["pollo", 120]]),
    plan("2026-03-03", [["arroz", 200]]),
    { date: "2026-03-04", meals: [{ items: [{ food: food("arroz"), grams: 100 }, { food: food("arroz"), grams: 50 }] }] },
    null,
    { date: "2026-03-05", meals: [{ items: [{ food: null, grams: 10 }, { food: food("pollo"), grams: 0 }] }] }
  ]);
  const arroz = rows.find((r) => r.food.id === "arroz");
  assert.equal(arroz.grams, 500);
  assert.equal(arroz.days, 3);
  assert.equal(rows.find((r) => r.food.id === "pollo").days, 1);
  assert.equal(rows.length, 2);
});

test("lista agrupada en el orden del recorrido y ordenada por nombre", () => {
  const list = buildShoppingList([plan("2026-03-02", [["platano", 120], ["pollo", 150], ["arroz", 200], ["manzana", 150], ["huevo", 100]])]);
  assert.deepEqual(list.sections.map((s) => s.id), ["fruteria", "carniceria", "lacteos", "panaderia"]);
  assert.deepEqual(list.sections[0].items.map((i) => i.id), ["manzana", "platano"]);
  assert.equal(list.count, 5);
  assert.deepEqual(list.ids, ["manzana", "platano", "pollo", "huevo", "arroz"]);
  assert.deepEqual(buildShoppingList([]), { sections: [], count: 0, ids: [] });
});

test("progreso: total, hechos, porcentaje y secciones completas", () => {
  const list = buildShoppingList([plan("2026-03-02", [["platano", 120], ["manzana", 150], ["pollo", 150]])]);
  let p = shoppingProgress(list, []);
  assert.deepEqual([p.done, p.total, p.pct, p.complete], [0, 3, 0, false]);
  p = shoppingProgress(list, ["platano", "manzana", "no-esta"]);
  assert.equal(p.done, 2, "solo cuentan los de la lista");
  assert.equal(p.sections.find((s) => s.id === "fruteria").complete, true);
  assert.equal(p.sections.find((s) => s.id === "carniceria").complete, false);
  p = shoppingProgress(list, list.ids);
  assert.equal(p.complete, true);
  assert.equal(p.pct, 1);
  assert.equal(shoppingProgress({ sections: [], ids: [] }, []).complete, false, "una lista vacía no está «completa»");
});

test("texto para compartir: título, secciones, marcas y aviso", () => {
  const list = buildShoppingList([plan("2026-03-02", [["platano", 120], ["pollo", 150]])]);
  const text = shoppingText(list, ["pollo"], "Lista de la compra · semana del 2 al 8 de marzo");
  const lines = text.split("\n");
  assert.equal(lines[0], "Lista de la compra · semana del 2 al 8 de marzo");
  assert.ok(lines.includes("FRUTAS Y VERDURAS"));
  assert.ok(lines.includes("• Plátano: 1 plátano"));
  assert.ok(lines.some((l) => /^✓ .*: 200 g en crudo$/.test(l)));
  assert.ok(lines.includes("1 de 2 comprados."));
  assert.match(text, /orientativas/);
  assert.doesNotMatch(text, /<|>/);
});

// --- Estado guardado ------------------------------------------------------------------

test("estado: crear, marcar, desmarcar y leer por semana", () => {
  const shopping = createShoppingState();
  assert.deepEqual(shopping, { weeks: {} });
  assert.equal(toggleShoppingItem(shopping, "2026-03-02", "arroz", true), true);
  assert.equal(toggleShoppingItem(shopping, "2026-03-02", "arroz", true), true, "marcar dos veces no duplica");
  assert.deepEqual(checkedFor(shopping, "2026-03-02"), ["arroz"]);
  assert.equal(toggleShoppingItem(shopping, "2026-03-02", "arroz"), false, "sin valor alterna");
  assert.deepEqual(checkedFor(shopping, "2026-03-02"), []);
  assert.deepEqual(checkedFor(shopping, "2026-03-09"), []);
  assert.equal(toggleShoppingItem(shopping, "no-es-fecha", "arroz", true), false);
  assert.equal(toggleShoppingItem(shopping, "2026-03-02", "", true), false);
  assert.equal(toggleShoppingItem(null, "2026-03-02", "arroz", true), false);
});

test("estado: solo se guardan las últimas semanas", () => {
  const shopping = createShoppingState();
  for (let i = 0; i < SHOPPING_LIMITS.weeks + 5; i += 1) toggleShoppingItem(shopping, shiftWeek("2026-01-05", i), "arroz", true);
  const keys = Object.keys(shopping.weeks).sort();
  assert.equal(keys.length, SHOPPING_LIMITS.weeks);
  assert.equal(keys[keys.length - 1], shiftWeek("2026-01-05", SHOPPING_LIMITS.weeks + 4));
});

test("normalizar: limpia claves, ids y duplicados sin perder lo válido", () => {
  const raw = {
    weeks: {
      "2026-03-02": { checked: ["arroz", "arroz", 7, "", "__proto__", "x".repeat(200), "pollo"] },
      "2026-03-04": { checked: ["no-es-lunes"] },
      "basura": { checked: ["a"] },
      "2026-03-09": { checked: "no-es-lista" }
    }
  };
  assert.deepEqual(normalizeShopping(raw), { weeks: { "2026-03-02": { checked: ["arroz", "pollo"] }, "2026-03-09": { checked: [] } } });
  assert.deepEqual(normalizeShopping(undefined), { weeks: {} });
  assert.deepEqual(normalizeShopping([1, 2]), { weeks: {} });
  assert.deepEqual(normalizeShopping({ weeks: [] }), { weeks: {} });
});

test("validar: acepta lo que falta y lo bien formado; rechaza formas extrañas", () => {
  assert.equal(isValidShopping(undefined), true);
  assert.equal(isValidShopping({}), true);
  assert.equal(isValidShopping({ weeks: {} }), true);
  assert.equal(isValidShopping({ weeks: { "2026-03-02": { checked: ["arroz"] } } }), true);
  assert.equal(isValidShopping({ weeks: { "2026-03-02": {} } }), true);
  assert.equal(isValidShopping(null), false);
  assert.equal(isValidShopping([]), false);
  assert.equal(isValidShopping({ weeks: [] }), false);
  assert.equal(isValidShopping({ weeks: { "marzo": { checked: [] } } }), false);
  assert.equal(isValidShopping({ weeks: { "2026-03-02": { checked: [1] } } }), false);
  assert.equal(isValidShopping({ weeks: { "2026-03-02": { checked: "arroz" } } }), false);
});

test("isValidNutritionState: datos antiguos sin «shopping» siguen siendo válidos", () => {
  const old = T.createNutritionState();
  delete old.shopping;
  assert.equal(isValidNutritionState(old), true);
  assert.equal(isValidNutritionState({ log: {}, prefs: {} }), true);
  assert.equal(isValidNutritionState(T.createNutritionState()), true);
  const withList = T.createNutritionState();
  withList.shopping = { weeks: { "2026-03-02": { checked: ["arroz", "pollo"] } } };
  assert.equal(isValidNutritionState(withList), true);
  withList.shopping = { weeks: { "2026-03-02": { checked: [{}] } } };
  assert.equal(isValidNutritionState(withList), false);
  withList.shopping = "lista";
  assert.equal(isValidNutritionState(withList), false);
});

test("getNs completa «shopping» en datos antiguos y lo normaliza", () => {
  const ctx = { state: { nutrition: { onboarded: true, log: {} } } };
  const ns = T.getNs(ctx);
  assert.deepEqual(ns.shopping, { weeks: {} });
  ctx.state.nutrition.shopping = { weeks: { "2026-03-03": { checked: ["a"] }, "2026-03-02": { checked: ["arroz", "arroz"] } } };
  assert.deepEqual(T.getNs(ctx).shopping, { weeks: { "2026-03-02": { checked: ["arroz"] } } });
});

// --- Con el plan real ---------------------------------------------------------------------

test("la lista sale de los 7 planes de la semana con su tipo de día y sus variantes", () => {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  const days = { "2026-03-02": "strength", "2026-03-03": "football", "2026-03-04": "strength", "2026-03-05": "football", "2026-03-06": "rest", "2026-03-07": "match", "2026-03-08": "rest" };
  const asked = [];
  const ctx = { state: { profile: { weight: 78 }, nutrition: ns }, dayForDate: (d) => { asked.push(d); return days[d]; } };
  const list = T.weekShoppingList(ctx, ns, "2026-03-04");
  assert.deepEqual(asked.slice().sort(), Object.keys(days));
  assert.ok(list.count > 5, "hay alimentos para la semana");
  assert.equal(new Set(list.ids).size, list.ids.length, "cada alimento aparece una vez");
  // Coincide con sumar a mano los planes de cada día.
  const manual = buildShoppingList(Object.keys(days).map((d) => T.buildPlan(ns, { weight: 78 }, d, days[d], undefined)));
  assert.deepEqual(list.ids, manual.ids);
  // Una variante guardada cambia el plan de ese día y, por tanto, la lista puede cambiar.
  ns.variants = { "2026-03-04": { overall: 3 } };
  const varied = buildShoppingList(Object.keys(days).map((d) => T.buildPlan(ns, { weight: 78 }, d, days[d], ns.variants[d])));
  assert.deepEqual(T.weekShoppingList(ctx, ns, "2026-03-04").ids, varied.ids);
});

test("sin alimentos disponibles no hay lista (estado vacío)", () => {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  ns.prefs.availability = [];
  ns.prefs.avoidFoodIds = FOODS.map((f) => f.id);
  const list = T.weekShoppingList({ state: { profile: { weight: 78 }, nutrition: ns } }, ns, "2026-03-04");
  assert.equal(list.count, 0);
});
