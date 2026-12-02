import test from "node:test";
import assert from "node:assert/strict";
import { parseFieldMark, parseProfileForm } from "../forms.js";
import { checkState, defaults } from "../state.js";

const TODAY = "2026-12-02";
const good = { name: " Alex ", birth: "2003-05-01", weight: "71,5", height: "178", gymDays: ["0", "3", "3", "x"], footballDays: ["2"] };

test("perfil: valores válidos se normalizan y dan un perfil aceptado por el estado", () => {
  const r = parseProfileForm(good, TODAY);
  assert.deepEqual(r.value, { name: "Alex", birth: "2003-05-01", weight: 71.5, height: 178, gymDays: [0, 3], footballDays: [2] });
  assert.deepEqual(checkState({ ...defaults(), profile: r.value }), { ok: true });
  assert.ok(parseProfileForm({ ...good, birth: "" }, TODAY).ok);
});

test("perfil: cada campo inválido da su propio mensaje", () => {
  const r = parseProfileForm({ name: "x".repeat(61), birth: "2030-01-01", weight: "abc", height: "99,5" }, TODAY);
  assert.deepEqual(Object.keys(r.errors).sort(), ["birth", "height", "name", "weight"]);
  for (const weight of ["29", "251", "", "7o"]) assert.ok(parseProfileForm({ ...good, weight }, TODAY).errors.weight);
  for (const height of ["119", "241", "", "178,5"]) assert.ok(parseProfileForm({ ...good, height }, TODAY).errors.height);
  assert.ok(parseProfileForm({ ...good, birth: "2026-02-30" }, TODAY).errors.birth);
});

test("marcas de campo: rangos realistas por prueba y coma decimal", () => {
  assert.deepEqual(parseFieldMark({ test: "sprint", mark: "1,88" }).value, { test: "sprint", mark: 1.88 });
  assert.deepEqual(parseFieldMark({ test: "jump", mark: "245" }).value, { test: "jump", mark: 245 });
  for (const mark of ["0,5", "11", "", "x", "1,888"]) assert.ok(parseFieldMark({ test: "sprint", mark }).errors.mark, mark);
  for (const mark of ["10", "500"]) assert.ok(parseFieldMark({ test: "jump", mark }).errors.mark, mark);
  assert.ok(parseFieldMark({ test: "otra", mark: "1" }).errors.test);
  assert.match(parseFieldMark({ test: "sprint", mark: "99" }).errors.mark, /entre 1 y 10 s/);
});
