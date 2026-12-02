import test from "node:test";
import assert from "node:assert/strict";
import { adviceFor, getCheckin, parseCheckin, saveCheckin } from "../checkin.js";
import { checkState, defaults } from "../state.js";

const TODAY = "2026-12-02";
const ok = { sleepHours: "7,5", energy: "4", soreness: "2" };

test("parseCheckin valida cada campo y la fecha", () => {
  const good = parseCheckin({ ...ok, mood: "3" }, TODAY, TODAY);
  assert.deepEqual(good, { ok: true, value: { sleepHours: 7.5, energy: 4, soreness: 2, mood: 3 } });
  assert.deepEqual(parseCheckin({ ...ok, mood: "" }, TODAY, TODAY).value, { sleepHours: 7.5, energy: 4, soreness: 2 });
  const bad = parseCheckin({ sleepHours: "", energy: "9", soreness: "" , mood: "0"}, "2026-12-03", TODAY);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["date", "energy", "mood", "sleepHours", "soreness"]);
  assert.equal(parseCheckin({ ...ok, sleepHours: "17" }, TODAY, TODAY).ok, false);
  assert.equal(parseCheckin({ ...ok, sleepHours: "-1" }, TODAY, TODAY).ok, false);
  assert.equal(parseCheckin({ ...ok, energy: "2,5" }, TODAY, TODAY).ok, false);
  assert.equal(parseCheckin({ ...ok }, "2026-02-31", TODAY).errors.date.length > 0, true);
});

test("guardar crea state.checkins válido y no toca nada si hay errores", () => {
  const s = { ...defaults() };
  assert.equal(saveCheckin(s, TODAY, { sleepHours: "x" }, TODAY).ok, false);
  assert.equal(s.checkins, undefined);
  assert.ok(saveCheckin(s, TODAY, ok, TODAY).ok);
  assert.deepEqual(getCheckin(s, TODAY), { sleepHours: 7.5, energy: 4, soreness: 2 });
  assert.equal(getCheckin(s, "2026-12-01"), null);
  assert.deepEqual(checkState(s), { ok: true });
});

test("regla: dolor muscular >= 4 o sueño < 6 h sugiere sesión suave, y explica por qué", () => {
  const sore = adviceFor({ sleepHours: 8, energy: 4, soreness: 4 }, "strength");
  assert.equal(sore.level, "soft");
  assert.match(sore.title, /sesión suave o de recuperación/);
  assert.equal(sore.reasons.length, 1);
  assert.match(sore.reasons[0], /dolor muscular de 4 sobre 5/);
  const sleep = adviceFor({ sleepHours: 5.5, energy: 4, soreness: 1 }, "core");
  assert.equal(sleep.level, "soft");
  assert.match(sleep.reasons[0], /5,5 h, menos de 6 h/);
  const both = adviceFor({ sleepHours: 5, energy: 1, soreness: 5 }, "strength");
  assert.equal(both.reasons.length, 3);
  assert.match(both.note, /no un diagnóstico/);
  assert.match(both.note, /profesional sanitario/);
});

test("los límites son estrictos: 6 h y dolor 3 no activan la sugerencia", () => {
  assert.equal(adviceFor({ sleepHours: 6, energy: 3, soreness: 3 }, "strength").level, "ok");
  assert.equal(adviceFor({ sleepHours: 5.9, energy: 3, soreness: 3 }, "strength").level, "soft");
  assert.equal(adviceFor({ sleepHours: 8, energy: 3, soreness: 4 }, "strength").level, "soft");
});

test("energía baja sola sugiere cautela, no cambio de plan", () => {
  const a = adviceFor({ sleepHours: 8, energy: 2, soreness: 1 }, "strength");
  assert.equal(a.level, "watch");
  assert.doesNotMatch(a.title, /recuperación/);
});

test("el consejo se adapta al día, es prudente y nunca modifica el plan", () => {
  const c = { sleepHours: 5, energy: 3, soreness: 2 };
  assert.match(adviceFor(c, "match").tip, /el plan no cambia por sí solo/);
  assert.match(adviceFor(c, "rest").tip, /descanso/);
  assert.match(adviceFor(c, "recovery").tip, /recuperación/);
  assert.equal(adviceFor(c, "desconocido").tip, "");
  for (const day of ["strength", "core", "football", "match", "activation", "recovery", "rest"]) {
    const a = adviceFor(c, day);
    const text = [a.title, ...a.reasons, a.tip, a.note].join(" ");
    assert.match(a.note, /decides tú/);
    assert.doesNotMatch(text, /debes|tienes que|obligatorio|lesi[oó]n/i);
  }
  const fine = adviceFor({ sleepHours: 8, energy: 5, soreness: 1 }, "strength");
  assert.equal(fine.level, "ok");
  assert.equal(fine.tip, "");
  assert.equal(adviceFor(null, "rest"), null);
  const before = JSON.stringify(c);
  adviceFor(c, "strength");
  assert.equal(JSON.stringify(c), before);
});
