import test from "node:test";
import assert from "node:assert/strict";
import { nutritionSummary } from "../nutrition.js";
const date = "2026-03-04";
const context = { date, day: "strength", state: { profile: { weight: 80 } } };

test("una propuesta no se contabiliza como consumo", () => {
  const summary = nutritionSummary(structuredClone(context));
  assert.equal(summary.kcal, 0);
  assert.ok(summary.targets.kcal > 0);
});
test("el día de partido admite más hidratos y el registro conserva el valor de la etiqueta", () => {
  const c = structuredClone(context);
  const normal = nutritionSummary(c);
  c.day = "match";
  c.state.nutrition.log[date] = [
    { grams: 150, per100: { kcal: 100, protein: 10, carbs: 15, fat: 0 } },
  ];
  const match = nutritionSummary(c);
  assert.ok(match.targets.carbs > normal.targets.carbs);
  assert.equal(match.kcal, 150);
  assert.equal(match.protein, 15);
  assert.equal(match.carbs, 22.5);
  assert.equal(nutritionSummary({ ...c, date: "2026-03-05" }).kcal, 0);
});
test("la activación no recibe una carga alta de hidratos y el resumen mantiene su forma", () => {
  const c = structuredClone(context);
  c.day = "activation";
  const activation = nutritionSummary(c);
  c.day = "football";
  const football = nutritionSummary(c);
  assert.ok(activation.targets.carbs < football.targets.carbs);
  assert.ok(activation.targets.carbs <= 4.2 * 80);
  assert.deepEqual(Object.keys(activation), ["kcal", "protein", "carbs", "fat", "targets", "water"]);
  assert.deepEqual(Object.keys(activation.targets), ["kcal", "protein", "carbs", "fat"]);
});
