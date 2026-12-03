import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_KEY,
  MAX_IMPORT_BYTES,
  STORAGE_KEY,
  ROOT_KEYS,
  checkState,
  createStore,
  defaults,
  importErrorMessage,
  importState,
  inspectState,
  isDateKey,
  loadState,
  normalizeState,
  parseText,
  readBackup,
  scanSafety,
  validMeta,
  validUi,
} from "../state.js";

const memory = (initial = {}, { failOn = [], failRead = false } = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(k) {
      if (failRead) throw new Error("denegado");
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      if (failOn.includes(k)) throw new Error("cuota");
      data.set(k, String(v));
    },
    removeItem(k) {
      data.delete(k);
    },
  };
};
const valid = (extra = {}) => ({ ...defaults(), ...extra });
const json = (v) => JSON.stringify(v);

test("el estado por defecto es válido y las fechas se comprueban de verdad", () => {
  assert.deepEqual(checkState(defaults()), { ok: true });
  assert.ok(isDateKey("2028-02-29"));
  assert.ok(!isDateKey("2026-02-29"));
  assert.ok(!isDateKey("2026-2-1"));
  assert.ok(!isDateKey(20260201));
});

test("una serie null ya no pasa la validación de reserva", () => {
  const bad = valid({
    training: { logs: { "2026-12-01": { day: "strength", exercises: { sq: { sets: [null] } } } } },
  });
  assert.equal(checkState(bad).section, "training");
  const ok = valid({
    training: {
      logs: {
        "2026-12-01": {
          day: "strength",
          exercises: { sq: { sets: [{ weight: 60, reps: 8 }], variants: { goblet: { sets: [{ weight: null, reps: null }] } } } },
        },
      },
    },
  });
  assert.deepEqual(checkState(ok), { ok: true });
  for (const sets of ["x", [1], [[]], {}])
    assert.equal(checkState(valid({ training: { logs: { "2026-12-01": { exercises: { a: { sets } } } } } })).ok, false);
  assert.equal(checkState(valid({ training: { logs: { "2026-12-01": { exercises: { a: null } } } } })).ok, false);
  assert.equal(checkState(valid({ training: { logs: { hoy: {} } } })).ok, false);
  assert.equal(checkState(valid({ nutrition: { log: { "2026-12-01": [null] } } })).section, "nutrition");
  assert.equal(checkState(valid({ nutrition: [] })).section, "nutrition");
});

test("se delega la forma interna en los validadores de cada módulo", () => {
  const calls = [];
  const validators = {
    training: (v) => (calls.push(["training", v]), v.fake === true),
    nutrition: (v) => (calls.push(["nutrition", v]), true),
  };
  assert.deepEqual(checkState(valid({ training: { fake: true } }), validators), { ok: true });
  assert.equal(checkState(valid({ training: { fake: false } }), validators).section, "training");
  // Un validador que lanza se trata como inválido; uno ausente usa la reserva.
  assert.equal(checkState(valid({ training: {} }), { training: () => { throw new Error("x"); } }).section, "training");
  assert.deepEqual(checkState(valid({ training: {} }), { training: undefined }), { ok: true });
  // Solo cuentan los booleanos estrictos: "truthy" no es suficiente.
  assert.equal(checkState(valid({ nutrition: {} }), { nutrition: () => 1 }).section, "nutrition");
  // No se invocan si la sección no existe.
  calls.length = 0;
  checkState(valid(), validators);
  assert.equal(calls.length, 0);
});

test("claves peligrosas, anidación y tamaños absurdos se rechazan", () => {
  const proto = JSON.parse('{"__proto__": {"admin": true}}');
  assert.equal(scanSafety(proto).code, "forbidden-key");
  const nested = valid({ training: JSON.parse('{"logs":{"2026-12-01":{"exercises":{"a":{"constructor":{"x":1}}}}}}') });
  assert.equal(checkState(nested).code, "forbidden-key");
  assert.equal(checkState(JSON.parse('{"version":1,"profile":{"prototype":1}}')).code, "forbidden-key");
  let deep = {};
  const root = { a: deep };
  for (let i = 0; i < 40; i++) deep = deep.a = {};
  assert.equal(scanSafety(root).code, "too-deep");
  assert.equal(scanSafety({ list: new Array(30_000).fill(0) }).code, "too-large");
  assert.equal(scanSafety({ s: "x".repeat(30_000) }).code, "too-large");
  assert.equal(scanSafety({ n: 1e999 }).code, "bad-value");
  assert.equal(parseText("x".repeat(MAX_IMPORT_BYTES + 1)).code, "too-large");
  assert.equal(parseText("{no json").code, "invalid-json");
  assert.equal(parseText(null).code, "invalid-json");
  assert.deepEqual(scanSafety(JSON.parse(json(defaults()))), { ok: true });
});

test("perfil, partidos, marcas, peso, check-ins y ajustes se validan a fondo", () => {
  const withProfile = (patch) => valid({ profile: { ...defaults().profile, ...patch } });
  for (const patch of [
    { name: 5 },
    { name: "x".repeat(121) },
    { weight: 29 },
    { weight: "70" },
    { height: 175.5 },
    { height: 300 },
    { birth: "mañana" },
    { gymDays: [7] },
    { gymDays: [0, null] },
    { footballDays: "2" },
    { extra: { anidado: true } },
  ])
    assert.equal(checkState(withProfile(patch)).section, "profile", JSON.stringify(patch));
  assert.deepEqual(checkState(withProfile({ birth: "2003-05-01", weight: 71.4, extra: "ok" })), { ok: true });
  assert.equal(checkState(valid({ matches: { "2026-12-07": 7 } })).section, "matches");
  assert.equal(checkState(valid({ matches: { "2026-13-07": 1 } })).section, "matches");
  assert.equal(checkState(valid({ matches: [] })).section, "matches");
  assert.equal(checkState({ ...valid(), matches: undefined }).section, "matches");
  assert.equal(checkState(valid({ fieldTests: { "2026-12-01": { sprint: 0 } } })).section, "fieldTests");
  assert.equal(checkState(valid({ fieldTests: { "2026-12-01": { salto: 1 } } })).section, "fieldTests");
  assert.deepEqual(checkState(valid({ fieldTests: { "2026-12-01": { sprint: 1.9, jump: 240 } } })), { ok: true });
  assert.equal(checkState(valid({ body: { weights: { "2026-12-01": 20 } } })).section, "body");
  assert.equal(checkState(valid({ body: { weights: [71] } })).section, "body");
  assert.equal(checkState(valid({ body: { weights: { "2026-12-01": 71 }, notes: { "2026-12-01": 4 } } })).section, "body");
  assert.deepEqual(checkState(valid({ body: { weights: { "2026-12-01": 71 }, notes: { "2026-12-01": "ayunas" } } })), { ok: true });
  const checkin = { sleepHours: 7.5, energy: 4, soreness: 2 };
  assert.deepEqual(checkState(valid({ checkins: { "2026-12-01": { ...checkin, mood: 3 } } })), { ok: true });
  for (const patch of [{ energy: 6 }, { soreness: 0 }, { sleepHours: 30 }, { sleepHours: "7" }, { mood: 9 }, { energy: 2.5 }])
    assert.equal(checkState(valid({ checkins: { "2026-12-01": { ...checkin, ...patch } } })).section, "checkins");
  assert.equal(checkState(valid({ checkins: { "2026-12-01": null } })).section, "checkins");
  assert.deepEqual(checkState(valid({ meta: { lastExport: "2026-12-01T10:00:00.000Z", snoozeBackup: "2026-12-08", setup: { profile: true } } })), { ok: true });
  for (const meta of [{ lastExport: "ayer" }, { snoozeBackup: "x" }, { setup: { profile: "sí" } }, { setup: { otro: true } }, []])
    assert.equal(checkState(valid({ meta })).section, "meta");
  assert.equal(checkState({ version: 2, profile: defaults().profile, matches: {} }).code, "version");
  assert.equal(checkState(null).code, "not-object");
  assert.equal(checkState([]).code, "not-object");
});

test("al importar se descartan las claves desconocidas de la raíz y se normalizan las propias", () => {
  const text = json({
    ...valid(),
    body: { weights: { "2026-12-01": 71 }, notes: { "2026-12-01": "ok", "2026-11-01": "sin peso" }, extra: 1 },
    checkins: { "2026-12-01": { sleepHours: 7, energy: 3, soreness: 2, nota: "x" } },
    meta: { lastExport: "2026-12-01T10:00:00.000Z", otro: 1 },
    secreto: { dato: 1 },
    otraCosa: [1, 2],
  });
  const result = importState(text);
  assert.ok(result.ok);
  assert.deepEqual(Object.keys(result.state).sort(), ["body", "checkins", "matches", "meta", "profile", "version"]);
  assert.deepEqual(result.dropped.sort(), ["otraCosa", "secreto"]);
  assert.deepEqual(result.state.body, { weights: { "2026-12-01": 71 }, notes: { "2026-12-01": "ok" } });
  assert.deepEqual(result.state.checkins["2026-12-01"], { sleepHours: 7, energy: 3, soreness: 2 });
  assert.deepEqual(result.state.meta, { lastExport: "2026-12-01T10:00:00.000Z" });
  assert.ok(Object.keys(normalizeState(result.state)).every((k) => ROOT_KEYS.includes(k)));
  const bad = importState(json(valid({ training: { logs: { "2026-12-01": { exercises: { a: { sets: [null] } } } } } })));
  assert.equal(bad.ok, false);
  assert.match(importErrorMessage(bad), /entrenamiento/);
  assert.match(importErrorMessage({ code: "invalid-json" }), /JSON/);
  assert.match(importErrorMessage({ code: "forbidden-key" }), /no acepta/);
  assert.equal(importState('{"__proto__":{"x":1},"version":1}').ok, false);
});

test("carga: sin datos, datos válidos y almacenamiento no disponible", () => {
  assert.equal(loadState(memory()).status, "empty");
  const stored = valid({ body: { weights: { "2026-12-01": 71 } } });
  const loaded = loadState(memory({ [STORAGE_KEY]: json(stored) }));
  assert.equal(loaded.status, "ok");
  assert.deepEqual(loaded.state.body, stored.body);
  assert.equal(loadState(memory({}, { failRead: true })).status, "unavailable");
});

test("datos corruptos: se copian antes de poder sobrescribirlos", () => {
  for (const raw of ["{roto", json({ version: 1, profile: null }), '{"__proto__":{}}', "[]", json({ ...valid(), version: 3 })]) {
    const storage = memory({ [STORAGE_KEY]: raw });
    const store = createStore(storage);
    assert.equal(store.status, "reset", raw);
    assert.deepEqual(store.state, defaults());
    // La copia existe ANTES de cualquier save().
    assert.equal(storage.getItem(BACKUP_KEY), raw);
    assert.equal(store.blocked, false);
    store.state.profile.name = "Nuevo";
    store.save();
    assert.equal(storage.getItem(BACKUP_KEY), raw, "el save no toca la copia");
    assert.match(storage.getItem(STORAGE_KEY), /Nuevo/);
    assert.equal(readBackup(storage).text, raw);
    assert.ok(readBackup(storage).at);
    // La siguiente carga ya es válida y la copia se conserva.
    assert.equal(createStore(storage).status, "ok");
    assert.equal(readBackup(storage).text, raw);
  }
});

test("si no se puede guardar la copia, no se sobrescribe el original", () => {
  const raw = "{roto";
  const storage = memory({ [STORAGE_KEY]: raw }, { failOn: [BACKUP_KEY] });
  const store = createStore(storage);
  assert.equal(store.status, "reset");
  assert.equal(store.blocked, true);
  assert.equal(store.held, raw);
  assert.throws(() => store.save(), (e) => e.code === "blocked");
  assert.equal(storage.getItem(STORAGE_KEY), raw);
  store.release(); // tras descargar la copia
  store.save();
  assert.notEqual(storage.getItem(STORAGE_KEY), raw);
});

test("un fallo de cuota al guardar se señala sin perder el estado en memoria", () => {
  const storage = memory({}, { failOn: [STORAGE_KEY] });
  const store = createStore(storage);
  store.state.profile.name = "Ana";
  assert.throws(() => store.save(), (e) => e.code === "storage");
  assert.equal(store.state.profile.name, "Ana");
});

test("una sección inválida se descarta pero el resto se conserva (y se respalda)", () => {
  const raw = json(valid({
    body: { weights: { "2026-12-01": 71 } },
    training: { logs: { "2026-12-01": { exercises: { a: { sets: [null] } } } } },
  }));
  const storage = memory({ [STORAGE_KEY]: raw });
  const loaded = loadState(storage);
  assert.equal(loaded.status, "recovered");
  assert.deepEqual(loaded.bad, ["training"]);
  assert.equal(loaded.state.training, undefined);
  assert.deepEqual(loaded.state.body, { weights: { "2026-12-01": 71 } });
  assert.equal(storage.getItem(BACKUP_KEY), raw);
  assert.deepEqual(inspectState(JSON.parse(raw)).bad, ["training"]);
});

test("las claves desconocidas de la raíz no se vuelven a serializar al cargar", () => {
  const storage = memory({ [STORAGE_KEY]: json({ ...valid(), basura: { x: 1 } }) });
  const store = createStore(storage);
  assert.equal(store.status, "ok");
  store.save();
  assert.equal("basura" in JSON.parse(storage.getItem(STORAGE_KEY)), false);
});

test("reemplazar y borrar todo", () => {
  const storage = memory({ [STORAGE_KEY]: "{roto" });
  const store = createStore(storage);
  assert.ok(readBackup(storage));
  const next = valid({ profile: { ...defaults().profile, name: "Importado" } });
  store.replace(next);
  assert.equal(store.state.profile.name, "Importado");
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).profile.name, "Importado");
  store.wipe();
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(storage.getItem(BACKUP_KEY), null);
  assert.deepEqual(store.state, defaults());
  assert.equal(store.status, "empty");
});

test("ajustes de lectura (meta.ui) y recorrido (meta.tourDone): validación profunda", () => {
  assert.equal(validUi({ text: "large", contrast: true, motion: "reduced" }), true);
  assert.equal(validUi({}), true);
  for (const bad of [null, [], { text: "enorme" }, { contrast: "sí" }, { motion: "rápido" }, { text: "large", otra: 1 }])
    assert.equal(validUi(bad), false, JSON.stringify(bad));
  assert.equal(validMeta({ tourDone: true, ui: { text: "xlarge" } }), true);
  assert.equal(validMeta({ tourDone: "sí" }), false);
  assert.equal(validMeta({ ui: { text: 3 } }), false);
  // Se conservan al normalizar y sobreviven a guardar y cargar.
  const storage = memory();
  const store = createStore(storage);
  store.state.meta = { ...(store.state.meta || {}), tourDone: true, ui: { text: "large", contrast: true, motion: "system" } };
  store.save();
  const again = createStore(storage);
  assert.equal(again.status, "ok");
  assert.equal(again.state.meta.tourDone, true);
  assert.deepEqual(again.state.meta.ui, { text: "large", contrast: true, motion: "system" });
  // Datos antiguos sin estos campos siguen cargando.
  assert.equal(createStore(memory({ [STORAGE_KEY]: json(valid()) })).status, "ok");
});

test("un guardado que falla sin lanzar se detecta al releer", () => {
  const storage = memory();
  storage.setItem = () => {}; // el navegador «acepta» pero no guarda
  const store = createStore(storage);
  assert.throws(() => store.save(), (e) => e.code === "storage");
});

test("validadores diferidos: al llegar el módulo se descarta la sección inválida con copia", () => {
  const raw = json(valid({ body: { weights: { "2026-12-01": 71 } }, training: { logs: { x: 1 } } }));
  const storage = memory({ [STORAGE_KEY]: raw });
  const later = {};
  const store = createStore(storage, { training: () => true, nutrition: () => true, ...later });
  assert.equal(store.status, "ok");
  assert.deepEqual(store.adoptValidators({ nutrition: () => true }), []);
  const dropped = store.adoptValidators({ training: () => false });
  assert.deepEqual(dropped, ["training"]);
  assert.equal(store.status, "recovered");
  assert.equal(store.state.training, undefined);
  assert.deepEqual(store.state.body, { weights: { "2026-12-01": 71 } });
  assert.equal(storage.getItem(BACKUP_KEY), raw);
  assert.ok(store.bad.includes("training"));
});
