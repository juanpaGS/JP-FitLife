import test from "node:test";
import assert from "node:assert/strict";
import { activityRange, backupReminder, markExported, markSetup, setupSteps, showSetup, snoozeBackup } from "../meta.js";
import { checkState, defaults } from "../state.js";

const base = () => ({ ...defaults() });

test("rango de actividad: junta entrenos, comidas, peso, check-ins y marcas", () => {
  assert.deepEqual(activityRange(base()), { first: "", last: "" });
  const s = {
    ...base(),
    training: { logs: { "2026-11-10": {} } },
    nutrition: { log: { "2026-11-01": [{}], "2026-11-02": [] } },
    body: { weights: { "2026-12-01": 71 } },
    checkins: { "2026-11-20": {} },
    fieldTests: { "2026-10-05": { sprint: 2 } },
  };
  assert.deepEqual(activityRange(s), { first: "2026-10-05", last: "2026-12-01" });
});

test("recordatorio de copia: nunca exportó, exportó hace poco, exportó hace mucho", () => {
  const s = { ...base(), body: { weights: { "2026-11-01": 71 } } };
  assert.equal(backupReminder(base(), "2026-12-02").due, false, "sin datos no hay recordatorio");
  const never = backupReminder(s, "2026-12-02");
  assert.deepEqual([never.due, never.never, never.days], [true, true, 31]);
  assert.equal(backupReminder({ ...base(), body: { weights: { "2026-11-25": 71 } } }, "2026-12-02").due, false);
  // Exportó y no hay datos nuevos: no molesta aunque pasen meses.
  const exported = { ...s, meta: { lastExport: "2026-11-05T10:00:00.000Z" } };
  assert.equal(backupReminder(exported, "2027-03-01").due, false);
  // Datos nuevos tras la copia y más de 14 días: avisa.
  const newer = { ...exported, body: { weights: { "2026-11-01": 71, "2026-11-30": 70.5 } } };
  const due = backupReminder(newer, "2026-12-10");
  assert.deepEqual([due.due, due.never], [true, false]);
  assert.equal(due.days, 35);
  assert.equal(backupReminder(newer, "2026-11-19").due, false, "14 días exactos no avisan");
  assert.equal(backupReminder(newer, "2026-11-20").due, true);
});

test("exportar reinicia el recordatorio y 'más tarde' lo pospone 7 días", () => {
  const s = { ...base(), body: { weights: { "2026-10-01": 71 } } };
  assert.equal(backupReminder(s, "2026-12-02").due, true);
  snoozeBackup(s, "2026-12-02");
  assert.equal(s.meta.snoozeBackup, "2026-12-09");
  assert.equal(backupReminder(s, "2026-12-08").due, false);
  assert.equal(backupReminder(s, "2026-12-09").due, true);
  markExported(s, new Date("2026-12-09T09:00:00Z"));
  assert.equal(s.meta.snoozeBackup, undefined);
  assert.equal(backupReminder(s, "2026-12-30").due, false);
  assert.deepEqual(checkState(s), { ok: true });
});

test("primeros pasos: perfil, semana y cuestionario", () => {
  const s = base();
  let steps = setupSteps(s);
  assert.deepEqual(steps.steps.map((x) => x.done), [false, false, false]);
  assert.equal(showSetup(s), true);
  s.profile.name = "Alex";
  s.matches["2026-11-30"] = 5;
  steps = setupSteps(s);
  assert.deepEqual(steps.steps.map((x) => x.id + x.done), ["profiletrue", "weektrue", "nutritionfalse"]);
  assert.equal(steps.pending[0].page, "nutrition");
  s.nutrition = { onboarded: true };
  assert.equal(setupSteps(s).complete, true);
  assert.equal(showSetup(s), false);
  const t = base();
  markSetup(t, "dismissed");
  assert.equal(showSetup(t), false);
  const u = base();
  markSetup(u, "profile");
  markSetup(u, "week");
  assert.deepEqual(setupSteps(u).steps.map((x) => x.done), [true, true, false]);
  assert.deepEqual(checkState(u), { ok: true });
});
