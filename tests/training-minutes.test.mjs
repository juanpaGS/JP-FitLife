// Entrenamiento: campo opcional «Duración (min)» del cierre de sesión (logs[fecha].minutes, entero 1–240).
import test from "node:test";
import assert from "node:assert/strict";
import { isValidTrainingState, __testing as T } from "../training.js";

const training = (entry) => ({ version: 1, settings: { phase: "auto" }, logs: { "2026-12-01": { day: "strength", exercises: {}, ...entry } } });

test("normalizeMinutes solo acepta enteros de 1 a 240", () => {
  assert.equal(T.MINUTES_MAX, 240);
  for (const ok of [1, 55, 240]) assert.equal(T.normalizeMinutes(ok), ok);
  for (const bad of [0, 241, 1.5, -3, "55", null, undefined, NaN, Infinity]) assert.equal(T.normalizeMinutes(bad), null, String(bad));
});

test("parseMinutes interpreta el texto del campo", () => {
  assert.deepEqual(T.parseMinutes(""), { ok: true, value: null });
  assert.deepEqual(T.parseMinutes("   "), { ok: true, value: null });
  assert.deepEqual(T.parseMinutes(undefined), { ok: true, value: null });
  assert.deepEqual(T.parseMinutes(" 55 "), { ok: true, value: 55 });
  assert.deepEqual(T.parseMinutes("240"), { ok: true, value: 240 });
  for (const bad of ["0", "241", "1,5", "1.5", "-5", "abc", "1000"]) assert.equal(T.parseMinutes(bad).ok, false, bad);
});

test("isValidTrainingState acepta minutes 1–240 (u omitido) y rechaza 0, 241 y decimales", () => {
  assert.equal(isValidTrainingState(training({})), true);
  assert.equal(isValidTrainingState(training({ rpe: 7, minutes: 1 })), true);
  assert.equal(isValidTrainingState(training({ rpe: 7, minutes: 240 })), true);
  assert.equal(isValidTrainingState(training({ minutes: null })), true);
  for (const bad of [0, 241, 1.5, "60", -1]) assert.equal(isValidTrainingState(training({ minutes: bad })), false, String(bad));
});
