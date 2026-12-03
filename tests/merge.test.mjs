import test from "node:test";
import assert from "node:assert/strict";
import { MERGE_LABELS, describeMerge, mergeData, mergeErrorMessage, mergeState, same } from "../merge.js";
import { checkState, defaults } from "../state.js";
import { isValidTrainingState } from "../training.js";
import { isValidNutritionState } from "../nutrition.js";

const validators = { training: isValidTrainingState, nutrition: isValidNutritionState };
const base = (extra = {}) => ({ ...defaults(), ...extra });
const profile = (extra = {}) => ({ ...defaults().profile, name: "Ana", ...extra });
const json = (v) => JSON.stringify(v);

/** Un dispositivo y una copia con días propios, días comunes y ajustes distintos. */
function pair() {
  const device = base({
    profile: profile({ height: 170 }),
    training: {
      version: 1,
      logs: {
        "2026-11-01": { day: "strength", updatedAt: "2026-11-01T10:00:00Z", exercises: { a: { sets: [{ weight: 50, reps: 8 }] } } },
        "2026-11-02": { day: "core", exercises: {} },
        "2026-11-03": { day: "core", exercises: {} },
      },
    },
    nutrition: {
      onboarded: true,
      prefs: { diet: "omnivoro" },
      log: { "2026-11-01": [{ id: "l1", name: "Arroz", grams: 100 }] },
      water: { "2026-11-01": 500 },
      waterSteps: { "2026-11-01": [250, 250] },
      favorites: ["a", "b"],
    },
    body: { weights: { "2026-11-01": 71 } },
    meta: { tourDone: false, lastExport: "2026-11-01T08:00:00.000Z", setup: { profile: true } },
  });
  const copy = base({
    profile: profile({ name: "Ana B", height: 180 }),
    training: {
      version: 1,
      logs: {
        "2026-11-01": { day: "strength", updatedAt: "2026-11-01T12:00:00Z", exercises: { a: { sets: [{ weight: 55, reps: 8 }] } } },
        "2026-11-02": { day: "rest" },
        "2026-11-03": { day: "core", exercises: {} },
        "2026-11-04": { day: "core", exercises: {} },
        "2026-11-05": { day: "strength", exercises: {} },
      },
    },
    nutrition: {
      onboarded: true,
      prefs: { diet: "vegano" },
      log: { "2026-11-01": [{ id: "l2", name: "Pollo", grams: 150 }], "2026-11-06": [{ id: "l3", name: "Pan", grams: 60 }] },
      water: { "2026-11-01": 750, "2026-11-02": 1000 },
      waterSteps: { "2026-11-01": [750], "2026-11-02": [500, 500] },
      favorites: ["b", "c"],
    },
    body: { weights: { "2026-11-07": 72.5 } },
    meta: { tourDone: true, lastExport: "2026-11-07T08:00:00.000Z", setup: { week: true } },
  });
  return { device, copy };
}

test("combinar une los mapas por fecha y no modifica las entradas", () => {
  const { device, copy } = pair();
  const before = [json(device), json(copy)];
  const r = mergeState(device, copy, { prefer: "device", validators });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.deepEqual(Object.keys(r.state.training.logs), ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]);
  assert.deepEqual(Object.keys(r.state.nutrition.log), ["2026-11-01", "2026-11-06"]);
  assert.deepEqual(r.state.body.weights, { "2026-11-01": 71, "2026-11-07": 72.5 });
  assert.deepEqual([json(device), json(copy)], before);
  assert.equal(checkState(r.state, validators).ok, true);
});

test("updatedAt: gana la edición más reciente sea cual sea la preferencia", () => {
  const { device, copy } = pair();
  for (const prefer of ["device", "copy"]) {
    const r = mergeState(device, copy, { prefer, validators });
    assert.equal(r.state.training.logs["2026-11-01"].exercises.a.sets[0].weight, 55);
    assert.equal(r.state.training.logs["2026-11-01"].updatedAt, "2026-11-01T12:00:00Z");
  }
  const newer = structuredClone(device);
  newer.training.logs["2026-11-01"].updatedAt = "2026-11-02T00:00:00Z";
  const r = mergeState(newer, copy, { prefer: "copy", validators });
  assert.equal(r.state.training.logs["2026-11-01"].exercises.a.sets[0].weight, 50);
});

test("sin updatedAt: decide la preferencia; los días iguales no cuentan como conflicto", () => {
  const { device, copy } = pair();
  const keep = mergeState(device, copy, { prefer: "device", validators });
  const take = mergeState(device, copy, { prefer: "copy", validators });
  assert.equal(keep.state.training.logs["2026-11-02"].day, "core");
  assert.equal(take.state.training.logs["2026-11-02"].day, "rest");
  const logs = keep.summary.sections.find((s) => s.path === "training.logs");
  assert.deepEqual({ ...logs, label: undefined }, { path: "training.logs", label: undefined, added: 2, merged: 0, time: 1, prefer: 1, same: 1 });
});

test("arrays de objetos con id: unión por id dentro del mismo día", () => {
  const { device, copy } = pair();
  const r = mergeState(device, copy, { prefer: "copy", validators });
  assert.deepEqual(r.state.nutrition.log["2026-11-01"].map((e) => e.id), ["l1", "l2"]);
  const same1 = structuredClone(copy);
  same1.nutrition.log["2026-11-01"] = [{ id: "l1", name: "Arroz integral", grams: 120 }];
  const keep = mergeState(device, same1, { prefer: "device", validators });
  assert.equal(keep.state.nutrition.log["2026-11-01"][0].name, "Arroz");
  const take = mergeState(device, same1, { prefer: "copy", validators });
  assert.equal(take.state.nutrition.log["2026-11-01"][0].name, "Arroz integral");
  const one = { id: "x", n: 1, updatedAt: "2026-11-01T10:00:00Z" };
  const two = { id: "x", n: 2, updatedAt: "2026-11-02T10:00:00Z" };
  const v = mergeData({ list: [two] }, { list: [one] }, { prefer: "copy" }).value;
  assert.deepEqual(v.list, [two]);
});

test("favoritos: unión sin duplicados", () => {
  const { device, copy } = pair();
  assert.deepEqual(mergeState(device, copy, { validators }).state.nutrition.favorites, ["a", "b", "c"]);
});

test("agua y sus pasos se deciden juntos (las sumas no se mezclan)", () => {
  const { device, copy } = pair();
  const keep = mergeState(device, copy, { prefer: "device", validators }).state.nutrition;
  assert.equal(keep.water["2026-11-01"], 500);
  assert.deepEqual(keep.waterSteps["2026-11-01"], [250, 250]);
  assert.equal(keep.water["2026-11-02"], 1000);
  assert.deepEqual(keep.waterSteps["2026-11-02"], [500, 500]);
  const take = mergeState(device, copy, { prefer: "copy", validators });
  assert.equal(take.state.nutrition.water["2026-11-01"], 750);
  assert.deepEqual(take.state.nutrition.waterSteps["2026-11-01"], [750]);
  const water = take.summary.sections.find((s) => s.path === "nutrition.water");
  assert.equal(water.added, 1);
  assert.equal(water.prefer, 1);
  assert.equal(take.summary.sections.some((s) => s.path === "nutrition.waterSteps"), false);
});

test("pesos y notas van juntos; el peso del perfil sale del último pesaje", () => {
  const device = base({ profile: profile({ weight: 71 }), body: { weights: { "2026-11-01": 71 }, notes: { "2026-11-01": "en ayunas" } } });
  const copy = base({ profile: profile({ weight: 70 }), body: { weights: { "2026-11-01": 70.4, "2026-11-08": 73 } } });
  const keep = mergeState(device, copy, { prefer: "device", validators }).state;
  assert.deepEqual(keep.body, { weights: { "2026-11-01": 71, "2026-11-08": 73 }, notes: { "2026-11-01": "en ayunas" } });
  assert.equal(keep.profile.weight, 73);
  const take = mergeState(device, copy, { prefer: "copy", validators }).state;
  assert.deepEqual(take.body, { weights: { "2026-11-01": 70.4, "2026-11-08": 73 } });
});

test("perfil y ajustes: lado preferido, salvo que uno esté en blanco", () => {
  const { device, copy } = pair();
  const keep = mergeState(device, copy, { prefer: "device", validators });
  assert.equal(keep.state.profile.name, "Ana");
  assert.equal(keep.state.profile.height, 170);
  assert.equal(keep.state.nutrition.prefs.diet, "omnivoro");
  assert.ok(keep.summary.settingPaths.includes("profile"));
  const take = mergeState(device, copy, { prefer: "copy", validators });
  assert.equal(take.state.profile.name, "Ana B");
  assert.equal(take.state.nutrition.prefs.diet, "vegano");

  // Dispositivo recién instalado: el perfil y las preferencias de la copia se adoptan.
  const fresh = base({ nutrition: { onboarded: false, prefs: { diet: "omnivoro" } } });
  const r = mergeState(fresh, copy, { prefer: "device", validators });
  assert.equal(r.state.profile.name, "Ana B");
  assert.equal(r.state.nutrition.prefs.diet, "vegano");
  assert.equal(r.state.nutrition.onboarded, true);
  assert.deepEqual(r.summary.adopted.sort(), ["nutrition.prefs", "profile"]);
  assert.equal(r.summary.settings, 0);
  assert.match(describeMerge(r.summary).adoptedText, /^Se tomarán de la copia .* y .*: en este dispositivo estaban sin configurar\.$/);
});

test("banderas de «ya hecho» con O lógico y fechas de copia más recientes", () => {
  const { device, copy } = pair();
  const meta = mergeState(device, copy, { prefer: "device", validators }).state.meta;
  assert.equal(meta.tourDone, true);
  assert.deepEqual(meta.setup, { profile: true, week: true });
  assert.equal(meta.lastExport, "2026-11-07T08:00:00.000Z");
  const later = mergeData({ meta: { snoozeBackup: "2026-11-10" } }, { meta: { snoozeBackup: "2026-11-03" } }, { prefer: "copy" });
  assert.equal(later.value.meta.snoozeBackup, "2026-11-10");
  assert.equal(later.summary.settings, 0);
});

test("reglas genéricas: secciones nuevas como football.sessions o nutrition.shopping", () => {
  const device = {
    football: {
      sessions: {
        "2026-11-01": { kind: "match", minutes: 90, rpe: 8, updatedAt: "2026-11-01T22:00:00Z" },
        "2026-11-03": { kind: "team", minutes: 60, rpe: 5 },
      },
    },
    training: { logs: { "2026-11-01": { minutes: 45 } } },
    fieldTests: { "2026-11-01": { sprint: 4.1 } },
    nutrition: { shopping: [{ id: "s1", name: "Avena" }] },
  };
  const copy = {
    football: {
      sessions: {
        "2026-11-01": { kind: "match", minutes: 75, rpe: 7, updatedAt: "2026-11-02T09:00:00Z" },
        "2026-11-03": { kind: "team", minutes: 70, rpe: 6 },
        "2026-11-05": { kind: "team", minutes: 80, rpe: 6, updatedAt: "2026-11-05T20:00:00Z" },
      },
    },
    training: { logs: { "2026-11-02": { minutes: 30 } } },
    fieldTests: { "2026-11-01": { ir1: 1240 }, "2026-11-09": { ir1: 1320 } },
    nutrition: { shopping: [{ id: "s2", name: "Plátanos" }, { id: "s1", name: "Avena" }] },
  };
  const { value, summary } = mergeData(device, copy, { prefer: "device" });
  assert.equal(value.football.sessions["2026-11-01"].minutes, 75); // más reciente
  assert.equal(value.football.sessions["2026-11-03"].minutes, 60); // preferencia
  assert.equal(value.football.sessions["2026-11-05"].minutes, 80); // añadida
  assert.deepEqual(value.training.logs, { "2026-11-01": { minutes: 45 }, "2026-11-02": { minutes: 30 } });
  assert.deepEqual(value.fieldTests["2026-11-01"], { sprint: 4.1, ir1: 1240 }); // se complementan
  assert.deepEqual(value.nutrition.shopping.map((s) => s.id), ["s1", "s2"]);
  const football = summary.sections.find((s) => s.path === "football.sessions");
  assert.deepEqual(football.label, MERGE_LABELS["football.sessions"]);
  assert.equal(football.added, 1);
  assert.equal(football.time, 1);
  assert.equal(football.prefer, 1);
  const tests = summary.sections.find((s) => s.path === "fieldTests");
  assert.equal(tests.merged, 1);
  assert.equal(tests.added, 1);
});

test("una sección que solo trae la copia cuenta sus días como añadidos", () => {
  const { value, summary } = mergeData({}, { football: { sessions: { "2026-11-01": { minutes: 90 }, "2026-11-02": { minutes: 60 } } } });
  assert.equal(Object.keys(value.football.sessions).length, 2);
  assert.equal(summary.sections.find((s) => s.path === "football.sessions").added, 2);
  const d = describeMerge(summary);
  assert.equal(d.addedText, "Se añadirán 2 sesiones de fútbol.");
});

test("si el resultado no es válido, no se devuelve estado", () => {
  const { device, copy } = pair();
  const r = mergeState(device, copy, { prefer: "device", validators: { ...validators, training: () => false } });
  assert.equal(r.ok, false);
  assert.equal(r.state, undefined);
  assert.equal(r.section, "training");
  assert.match(mergeErrorMessage(r), /No se pueden combinar.*No se ha cambiado nada/);
  assert.match(mergeErrorMessage({ code: "too-large" }), /tamaño/);
});

test("combinar una copia idéntica no cambia nada", () => {
  const { device } = pair();
  const r = mergeState(device, structuredClone(device), { validators });
  assert.equal(r.ok, true);
  assert.equal(r.changed, false);
  const d = describeMerge(r.summary);
  assert.equal(d.nothing, true);
  assert.equal(d.needsChoice, false);
  assert.match(d.text, /no cambiará nada/);
  assert.match(d.doneText, /no han cambiado/);
});

test("describeMerge: textos en singular, plural y según la preferencia", () => {
  const { device, copy } = pair();
  const r = mergeState(device, copy, { prefer: "device", validators });
  const d = describeMerge(r.summary, "device");
  assert.equal(d.addedText, "Se añadirán 2 días de entrenamiento, 1 día de alimentación, 1 día con agua registrada y 1 pesaje.");
  assert.equal(d.total, 5);
  assert.equal(d.needsChoice, true);
  assert.match(d.mergedText, /^En 1 día que aparece en los dos lados/);
  assert.match(d.conflictText, /^3 días coinciden con contenido distinto: en 1 se conservará la versión editada más recientemente y en 2, la versión de este dispositivo\.$/);
  assert.equal(d.settingsText, "Perfil y ajustes: se mantienen los de este dispositivo.");
  assert.match(describeMerge(r.summary, "copy").conflictText, /la versión de la copia/);
  assert.equal(d.doneText, "Copia combinada: se han añadido 2 días de entrenamiento, 1 día de alimentación, 1 día con agua registrada y más registros.");

  const one = mergeData({ body: { weights: {} } }, { body: { weights: { "2026-11-01": 70 } } }).summary;
  const d1 = describeMerge(one);
  assert.equal(d1.addedText, "Se añadirá 1 pesaje.");
  assert.equal(d1.doneText, "Copia combinada: se ha añadido 1 pesaje.");
});

test("same() compara valores JSON sin depender del orden de las claves", () => {
  assert.equal(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true);
  assert.equal(same([1, 2], [2, 1]), false);
  assert.equal(same({ a: undefined }, {}), false);
  assert.equal(same(null, {}), false);
});
