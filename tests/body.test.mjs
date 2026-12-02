import test from "node:test";
import assert from "node:assert/strict";
import {
  latestWeight,
  parseKg,
  recordWeight,
  removeWeight,
  syncProfileWeight,
  validateWeight,
  weeklyRate,
  weightEntries,
  weightSummary,
  weightWarning,
} from "../body.js";
import { checkState, defaults } from "../state.js";

const TODAY = "2026-12-02";
const fresh = () => ({ ...defaults() });

test("parseKg acepta coma y punto y redondea a 0,1", () => {
  assert.equal(parseKg("71,5"), 71.5);
  assert.equal(parseKg("71.46"), 71.5);
  assert.equal(parseKg(" 70 "), 70);
  assert.equal(parseKg(70.04), 70);
  for (const bad of ["", "abc", "7 1", "-70", "1e2", "71,555", null, undefined, NaN, Infinity])
    assert.equal(parseKg(bad), null, String(bad));
});

test("validación: rango 30–250 kg, fecha real y no futura, nota recortada", () => {
  assert.equal(validateWeight({ date: TODAY, kg: "29,9" }, TODAY).field, "kg");
  assert.equal(validateWeight({ date: TODAY, kg: "251" }, TODAY).field, "kg");
  assert.equal(validateWeight({ date: TODAY, kg: "x" }, TODAY).field, "kg");
  assert.equal(validateWeight({ date: "2026-12-03", kg: "70" }, TODAY).field, "date");
  assert.equal(validateWeight({ date: "2026-02-30", kg: "70" }, TODAY).field, "date");
  assert.ok(validateWeight({ date: TODAY, kg: "30" }, TODAY).ok);
  assert.ok(validateWeight({ date: TODAY, kg: "250" }, TODAY).ok);
  assert.equal(validateWeight({ date: TODAY, kg: "70", note: "x".repeat(400) }, TODAY).note.length, 120);
});

test("registrar guarda el peso, la nota y actualiza el perfil solo si es el más reciente", () => {
  const s = fresh();
  assert.equal(s.profile.weight, 70);
  let r = recordWeight(s, { date: "2026-11-20", kg: "72,4", note: "ayunas" }, TODAY);
  assert.deepEqual([r.ok, r.profileUpdated], [true, true]);
  assert.equal(s.profile.weight, 72.4);
  r = recordWeight(s, { date: "2026-12-01", kg: "71,8" }, TODAY);
  assert.equal(r.profileUpdated, true);
  assert.equal(s.profile.weight, 71.8);
  // Un pesaje antiguo no toca el perfil.
  r = recordWeight(s, { date: "2026-11-10", kg: "73" }, TODAY);
  assert.equal(r.profileUpdated, false);
  assert.equal(s.profile.weight, 71.8);
  // Corregir el último sí lo actualiza.
  r = recordWeight(s, { date: "2026-12-01", kg: "71,6" }, TODAY);
  assert.equal(s.profile.weight, 71.6);
  assert.deepEqual(weightEntries(s).map((e) => e.date), ["2026-11-10", "2026-11-20", "2026-12-01"]);
  assert.equal(weightEntries(s)[1].note, "ayunas");
  assert.deepEqual(checkState(s), { ok: true }); // sigue siendo un estado válido
  // Si falla la validación no se modifica nada.
  const before = JSON.stringify(s);
  assert.equal(recordWeight(s, { date: "2026-12-05", kg: "70" }, TODAY).ok, false);
  assert.equal(recordWeight(s, { date: TODAY, kg: "5" }, TODAY).ok, false);
  assert.equal(JSON.stringify(s), before);
});

test("borrar una entrada devuelve el perfil al pesaje anterior si era el último", () => {
  const s = fresh();
  recordWeight(s, { date: "2026-11-20", kg: "72", note: "a" }, TODAY);
  recordWeight(s, { date: "2026-12-01", kg: "71", note: "b" }, TODAY);
  assert.equal(removeWeight(s, "2026-11-20").profileUpdated, false);
  assert.equal(s.profile.weight, 71);
  assert.equal(removeWeight(s, "2026-12-01").ok, true);
  assert.equal(latestWeight(s), null);
  assert.equal(s.profile.weight, 71, "sin pesajes se conserva el último valor");
  assert.equal(s.body.notes["2026-11-20"], undefined);
  assert.equal(removeWeight(s, "2026-12-01").ok, false);
  recordWeight(s, { date: "2026-11-01", kg: "70" }, TODAY);
  recordWeight(s, { date: "2026-12-01", kg: "75" }, TODAY);
  assert.equal(removeWeight(s, "2026-12-01").profileUpdated, true);
  assert.equal(s.profile.weight, 70);
  assert.equal(syncProfileWeight(s), false);
});

const series = (pairs) => pairs.map(([date, kg]) => ({ date, kg, note: "" }));

test("ritmo semanal y aviso de cambio brusco (>1,5 kg/semana)", () => {
  assert.equal(weeklyRate(series([["2026-12-01", 71]])), null);
  assert.equal(weeklyRate(series([["2026-12-01", 71], ["2026-12-03", 72]])), null, "menos de 4 días");
  const slow = series([["2026-11-20", 71], ["2026-11-27", 71.4], ["2026-12-01", 71.6]]);
  assert.ok(Math.abs(weeklyRate(slow).perWeek) < 1);
  assert.equal(weightWarning(slow), null);
  const fast = series([["2026-11-24", 74], ["2026-11-27", 72.8], ["2026-12-01", 71.2]]);
  const warning = weightWarning(fast);
  assert.ok(warning.perWeek < -1.5);
  assert.match(warning.text, /bajado/);
  assert.match(warning.text, /profesional/);
  assert.doesNotMatch(warning.text, /enfermedad|trastorno|diagn[oó]stic/i);
  const up = weightWarning(series([["2026-11-24", 70], ["2026-12-01", 72]]));
  assert.match(up.text, /subido/);
  // Justo en el límite no avisa.
  assert.equal(weightWarning(series([["2026-11-24", 70], ["2026-12-01", 71.5]])), null);
  // Solo cuenta la ventana de 14 días previa al último pesaje.
  const old = series([["2026-09-01", 90], ["2026-12-01", 71], ["2026-12-08", 71.2]]);
  assert.equal(weightWarning(old), null);
});

test("resumen del gráfico", () => {
  assert.match(weightSummary([]), /Sin registros/);
  assert.match(weightSummary(series([["2026-12-01", 71.5]])), /71,5 kg/);
  const text = weightSummary(series([["2026-11-01", 72], ["2026-11-15", 71.4], ["2026-12-01", 70.8]]));
  assert.match(text, /a la baja/);
  assert.match(text, /−1,2 kg/);
  assert.match(text, /3 registros/);
  assert.match(weightSummary(series([["2026-11-01", 71], ["2026-12-01", 71.1]])), /estable/);
});

test("entradas corruptas en memoria no rompen las lecturas", () => {
  assert.deepEqual(weightEntries({}), []);
  assert.deepEqual(weightEntries({ body: { weights: null } }), []);
  assert.deepEqual(weightEntries({ body: { weights: { hoy: 70, "2026-12-01": "x", "2026-11-01": 70 } } }).map((e) => e.date), ["2026-11-01"]);
});
