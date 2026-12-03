import test from "node:test";
import assert from "node:assert/strict";
import {
  FOREIGN_KEY,
  LOCAL_QUOTA,
  REV_KEY,
  STAMP_KEY,
  UI_KEY,
  createFacade,
  formatBytes,
  openStorage,
  readStamp,
  reconcile,
  storageSummary,
  utf8Bytes,
} from "../storage.js";
import { BACKUP_KEY, STORAGE_KEY, createStore, defaults } from "../state.js";

/* ------------------------------- dobles ------------------------------- */
/** localStorage en memoria (con length/key y cuota opcional en caracteres). */
function fakeLocal(initial = {}, { quota = Infinity } = {}) {
  const m = new Map(Object.entries(initial));
  const size = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    map: m,
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      const old = m.get(k);
      m.set(k, String(v));
      if (size() > quota) {
        if (old === undefined) m.delete(k);
        else m.set(k, old);
        throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
      }
    },
    removeItem: (k) => void m.delete(k),
  };
}

/** Backend con la misma interfaz que idbBackend (comprobación de revisión incluida). */
function fakeBackend(initial = {}, { failOpen = false, hang = false } = {}) {
  const data = new Map(Object.entries(initial));
  const b = {
    data,
    writes: 0,
    failWrites: false,
    abandoned: false,
    closed: false,
    onversionchange: null,
    open: () => (hang ? new Promise(() => {}) : failOpen ? Promise.reject(new Error("bloqueada")) : Promise.resolve()),
    readAll: async () => new Map(data),
    async write({ clear = false, puts, rev, baseRev, force = false }) {
      await null;
      if (b.failWrites) throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
      if (!force && (Number(data.get(REV_KEY)) || 0) > baseRev) throw Object.assign(new Error("stale"), { code: "stale" });
      b.writes++;
      if (clear) data.clear();
      for (const [k, v] of puts) {
        if (v === null) data.delete(k);
        else data.set(k, v);
      }
      data.set(REV_KEY, rev);
    },
    abandon() {
      b.abandoned = true;
    },
    close() {
      b.closed = true;
    },
  };
  return b;
}

/** BroadcastChannel en memoria: cada canal recibe lo que publican los demás. */
function fakeBus() {
  const channels = new Set();
  return () => {
    const ch = {
      onmessage: null,
      postMessage(data) {
        for (const other of channels) if (other !== ch) other.onmessage?.({ data });
      },
      close: () => channels.delete(ch),
    };
    channels.add(ch);
    return ch;
  };
}
function fakeTarget() {
  const handlers = {};
  return {
    handlers,
    addEventListener: (type, fn) => ((handlers[type] ||= []).push(fn)),
    removeEventListener: (type, fn) => (handlers[type] = (handlers[type] || []).filter((f) => f !== fn)),
    fire: (type, event) => (handlers[type] || []).forEach((fn) => fn(event)),
  };
}
function fakeManager({ persisted = false, usage = 2_000_000, quota = 1_000_000_000 } = {}) {
  const m = {
    calls: 0,
    persisted: async () => persisted,
    async persist() {
      m.calls++;
      persisted = true;
      return true;
    },
    estimate: async () => ({ usage, quota }),
  };
  return m;
}
const state = (name = "Ana") => JSON.stringify({ ...defaults(), profile: { ...defaults().profile, name } });
const open = (opts) => openStorage({ channel: null, target: null, storageManager: null, delayMs: 1, ...opts });

/* ------------------------------ utilidades ------------------------------ */
test("utf8Bytes y formatBytes", () => {
  assert.equal(utf8Bytes("abc"), 3);
  assert.equal(utf8Bytes("ñ"), 2);
  assert.equal(utf8Bytes("€"), 3);
  assert.equal(utf8Bytes("😀"), 4);
  assert.equal(formatBytes(980), "980\u00a0B");
  assert.equal(formatBytes(120 * 1024), "120\u00a0KB");
  assert.equal(formatBytes(1.25 * 1024 * 1024), "1,3\u00a0MB");
  assert.equal(formatBytes(-5), "0\u00a0B");
});

test("readStamp tolera valores ausentes o dañados", () => {
  assert.equal(readStamp(fakeLocal()), null);
  assert.equal(readStamp(fakeLocal({ [STAMP_KEY]: "{" })), null);
  assert.deepEqual(readStamp(fakeLocal({ [STAMP_KEY]: '{"rev":4,"mirror":"off"}' })), { rev: 4, mirror: "off", len: -1 });
});

/* ------------------------------ reconcile ------------------------------ */
test("reconcile: vacío, migración y datos al día", () => {
  assert.equal(reconcile({ idb: new Map() }).how, "empty");
  const m = reconcile({ idb: new Map(), lsText: "A", lsExtras: new Map([[BACKUP_KEY, "B"]]) });
  assert.equal(m.how, "migrated");
  assert.deepEqual([...m.writes], [[STORAGE_KEY, "A"], [BACKUP_KEY, "B"]]);
  assert.deepEqual(m.removeLocal, [BACKUP_KEY]);
  const ok = reconcile({ idb: new Map([[STORAGE_KEY, "A"], [REV_KEY, 3]]), lsText: "A", lsStamp: { rev: 3, mirror: "full", len: 1 } });
  assert.equal(ok.how, "ok");
  assert.equal(ok.writes.size, 0);
  assert.equal(ok.rev, 3);
});

test("reconcile: diario por delante, versión antigua, espejo atrasado y datos ajenos", () => {
  const idb = new Map([[STORAGE_KEY, "A"], [REV_KEY, 3]]);
  const journal = reconcile({ idb, lsText: "B", lsStamp: { rev: 5, mirror: "full", len: 1 } });
  assert.equal(journal.how, "journal");
  assert.equal(journal.entries.get(STORAGE_KEY), "B");
  assert.equal(journal.rev, 6);
  const old = reconcile({ idb, lsText: "C", lsStamp: { rev: 3, mirror: "full", len: 1 } });
  assert.equal(old.how, "old-version");
  assert.equal(old.entries.get(STORAGE_KEY), "C");
  const behind = reconcile({ idb, lsText: "Z", lsStamp: { rev: 2, mirror: "full", len: 1 } });
  assert.equal(behind.how, "stale-mirror");
  assert.equal(behind.entries.get(STORAGE_KEY), "A");
  assert.equal(behind.writeMirror, true);
  const foreign = reconcile({ idb, lsText: "D", lsStamp: { rev: 3, mirror: "off", len: -1 } });
  assert.equal(foreign.how, "foreign");
  assert.equal(foreign.foreign, "D");
  assert.equal(foreign.entries.get(STORAGE_KEY), "A");
  assert.equal(foreign.entries.get(FOREIGN_KEY), "D");
  assert.ok(foreign.removeLocal.includes(STORAGE_KEY));
  const deleted = reconcile({ idb, lsText: null, lsStamp: { rev: 4, mirror: "full", len: -1 } });
  assert.equal(deleted.how, "deleted");
  assert.equal(deleted.entries.has(STORAGE_KEY), false);
});

/* ------------------------------ openStorage ------------------------------ */
test("migra de localStorage a IndexedDB y deja el espejo", async () => {
  const local = fakeLocal({ [STORAGE_KEY]: state(), [BACKUP_KEY]: "dañado" });
  const backend = fakeBackend();
  const s = await open({ backend, local });
  assert.equal(s.kind, "indexeddb");
  assert.equal(backend.data.get(STORAGE_KEY), state());
  assert.equal(backend.data.get(BACKUP_KEY), "dañado");
  assert.equal(local.getItem(BACKUP_KEY), null); // las copias dañadas pasan a IndexedDB
  assert.equal(local.getItem(STORAGE_KEY), state()); // espejo
  assert.equal(readStamp(local).rev, backend.data.get(REV_KEY));
  const store = createStore(s);
  assert.equal(store.status, "ok");
  assert.equal(store.state.profile.name, "Ana");
});

test("escrituras agrupadas: varias llamadas, una transacción", async () => {
  const local = fakeLocal();
  const backend = fakeBackend();
  const s = await open({ backend, local });
  const store = createStore(s);
  store.state.profile.name = "Uno";
  store.save();
  store.state.profile.name = "Dos";
  store.save();
  s.setItem("fitlife.personal.v1.extra", "x");
  assert.equal(backend.writes, 0);
  assert.equal(await s.flush(), true);
  assert.equal(backend.writes, 1);
  assert.equal(JSON.parse(backend.data.get(STORAGE_KEY)).profile.name, "Dos");
  assert.equal(backend.data.get(REV_KEY), s.rev);
  assert.equal(readStamp(local).rev, s.rev);
  // La lectura es inmediata desde la caché.
  assert.equal(JSON.parse(s.getItem(STORAGE_KEY)).profile.name, "Dos");
});

test("si la pestaña muere antes de confirmar, el diario de localStorage se recupera", async () => {
  const local = fakeLocal();
  const backend = fakeBackend();
  const s = await open({ backend, local, delayMs: 10_000 });
  s.setItem(STORAGE_KEY, state("Sin confirmar"));
  s.close(); // nunca llegó a IndexedDB
  assert.equal(backend.data.has(STORAGE_KEY), false);
  const again = await open({ backend, local });
  assert.equal(JSON.parse(again.getItem(STORAGE_KEY)).profile.name, "Sin confirmar");
  assert.equal(JSON.parse(backend.data.get(STORAGE_KEY)).profile.name, "Sin confirmar");
});

test("adopta lo que guardó una versión antigua (sin sello) en localStorage", async () => {
  const local = fakeLocal();
  const backend = fakeBackend();
  const s = await open({ backend, local });
  s.setItem(STORAGE_KEY, state("Nueva"));
  await s.flush();
  s.close();
  local.setItem(STORAGE_KEY, state("Antigua")); // la versión antigua no toca el sello
  const again = await open({ backend, local });
  assert.equal(JSON.parse(again.getItem(STORAGE_KEY)).profile.name, "Antigua");
});

test("sin espacio en localStorage: el espejo se apaga y los datos siguen en IndexedDB", async () => {
  const local = fakeLocal({}, { quota: 400 });
  const backend = fakeBackend();
  const s = await open({ backend, local });
  const big = state("x".repeat(500));
  s.setItem(STORAGE_KEY, big);
  assert.equal(s.mirror, "off");
  assert.equal(local.getItem(STORAGE_KEY), null);
  assert.equal(readStamp(local).mirror, "off");
  await s.flush();
  assert.equal(backend.data.get(STORAGE_KEY), big);
  s.close();

  // Una versión antigua que empieza de cero no pisa los datos: se apartan para descargarlos.
  local.setItem(STORAGE_KEY, state("Vacía"));
  const again = await open({ backend, local });
  assert.equal(again.getItem(STORAGE_KEY), big);
  assert.equal(again.foreign, state("Vacía"));
  assert.equal(local.getItem(STORAGE_KEY), null);
  again.dropForeign();
  assert.equal(again.foreign, null);
  await again.flush();
  assert.equal(backend.data.has(FOREIGN_KEY), false);
});

test("si IndexedDB no responde, se usa localStorage como antes", async () => {
  const local = fakeLocal({ [STORAGE_KEY]: state("Local") });
  const backend = fakeBackend({}, { hang: true });
  const s = await open({ backend, local, timeoutMs: 20 });
  assert.equal(s.kind, "localstorage");
  assert.equal(s.problem, "idb");
  assert.equal(backend.abandoned, true);
  assert.equal(JSON.parse(s.getItem(STORAGE_KEY)).profile.name, "Local");
  s.setItem(STORAGE_KEY, state("Guardado"));
  assert.equal(JSON.parse(local.getItem(STORAGE_KEY)).profile.name, "Guardado");
  assert.equal(await s.flush(), true);
});

test("si los datos solo están en IndexedDB y no abre, no se arranca vacío", async () => {
  const local = fakeLocal({ [STAMP_KEY]: JSON.stringify({ rev: 9, mirror: "off", len: -1 }) });
  const s = await open({ backend: fakeBackend({}, { failOpen: true }), local });
  assert.equal(s.kind, "unavailable");
  assert.throws(() => s.getItem(STORAGE_KEY), { code: "unavailable" });
  assert.throws(() => s.setItem(STORAGE_KEY, "{}"));
  const store = createStore(s);
  assert.equal(store.status, "unavailable");
  assert.throws(() => store.save(), { code: "storage" });
});

test("sin IndexedDB ni localStorage: modo memoria", async () => {
  const s = await open({ backend: null, local: null });
  assert.equal(s.kind, "memory");
  assert.equal(s.getItem(STORAGE_KEY), null);
  assert.throws(() => s.setItem(STORAGE_KEY, "{}"), { code: "storage" });
});

test("un fallo al escribir se avisa una vez y se reintenta", async () => {
  const errors = [];
  const backend = fakeBackend();
  const s = await open({ backend, local: fakeLocal(), onError: (e) => errors.push(e) });
  backend.failWrites = true;
  s.setItem(STORAGE_KEY, state("Uno"));
  assert.equal(await s.flush(), false);
  s.setItem(STORAGE_KEY, state("Dos"));
  assert.equal(await s.flush(), false);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].mirrored, true);
  backend.failWrites = false;
  assert.equal(await s.flush(), true);
  assert.equal(JSON.parse(backend.data.get(STORAGE_KEY)).profile.name, "Dos");
});

test("si la migración no se puede escribir, se sigue con localStorage sin avisar", async () => {
  const errors = [];
  const backend = fakeBackend();
  backend.failWrites = true;
  const local = fakeLocal({ [STORAGE_KEY]: state("Local") });
  const s = await open({ backend, local, onError: (e) => errors.push(e) });
  assert.equal(s.kind, "localstorage");
  assert.equal(errors.length, 0);
  assert.equal(local.getItem(STORAGE_KEY), state("Local"));
});

test("persist() se pide después del primer guardado confirmado", async () => {
  const storageManager = fakeManager();
  const s = await open({ backend: fakeBackend(), local: fakeLocal(), storageManager });
  assert.equal(storageManager.calls, 0);
  s.setItem(STORAGE_KEY, state());
  assert.equal(storageManager.calls, 0);
  await s.flush();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(storageManager.calls, 1);
  s.setItem(STORAGE_KEY, state("Otra"));
  await s.flush();
  assert.equal(storageManager.calls, 1);
});

/* ------------------------------ varias pestañas ------------------------------ */
test("otra pestaña que escribe deja esta como desactualizada", async () => {
  const bus = fakeBus();
  const local = fakeLocal();
  const backend = fakeBackend();
  const staleA = [];
  const a = await open({ backend, local, channel: bus(), onStale: (r) => staleA.push(r) });
  const b = await open({ backend, local, channel: bus() });
  b.setItem(STORAGE_KEY, state("Desde B"));
  assert.equal(a.stale, true);
  assert.deepEqual(staleA, ["other-tab"]);
  assert.throws(() => a.setItem(STORAGE_KEY, state("Desde A")), { code: "stale" });
  await b.flush();
  assert.equal(JSON.parse(backend.data.get(STORAGE_KEY)).profile.name, "Desde B");
});

test("sin BroadcastChannel: el sello de localStorage lo detecta al guardar", async () => {
  const local = fakeLocal();
  const backend = fakeBackend();
  const a = await open({ backend, local });
  const b = await open({ backend, local });
  b.setItem(STORAGE_KEY, state("B"));
  const store = createStore(a);
  assert.throws(() => store.save(), { code: "stale" });
  assert.equal(a.stale, true);
});

test("IndexedDB rechaza escribir sobre una revisión más nueva", async () => {
  const stale = [];
  const backend = fakeBackend();
  const s = await open({ backend, local: null, onStale: (r) => stale.push(r) });
  backend.data.set(REV_KEY, 99); // otra pestaña confirmó después
  s.setItem(STORAGE_KEY, state());
  assert.equal(await s.flush(), false);
  assert.equal(s.stale, true);
  assert.deepEqual(stale, ["other-tab"]);
});

test("evento storage: sello más nuevo o texto escrito por una versión antigua", async () => {
  const target = fakeTarget();
  const local = fakeLocal();
  const reasons = [];
  const s = await open({ backend: fakeBackend(), local, target, onStale: (r) => reasons.push(r) });
  s.setItem(STORAGE_KEY, state("Mío"));
  target.fire("storage", { key: STORAGE_KEY, newValue: state("Mío"), storageArea: local });
  assert.equal(s.stale, false);
  target.fire("storage", { key: STORAGE_KEY, newValue: state("Antigua"), storageArea: local });
  assert.deepEqual(reasons, ["old-version"]);

  const t2 = fakeTarget();
  const s2 = await open({ backend: fakeBackend(), local: fakeLocal(), target: t2 });
  t2.fire("storage", { key: STAMP_KEY, newValue: JSON.stringify({ rev: s2.rev + 1, mirror: "full" }) });
  assert.equal(s2.stale, true);
});

test("pagehide confirma lo pendiente", async () => {
  const target = fakeTarget();
  const backend = fakeBackend();
  const s = await open({ backend, local: fakeLocal(), target, delayMs: 10_000 });
  s.setItem(STORAGE_KEY, state("Al salir"));
  target.fire("pagehide", {});
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(JSON.parse(backend.data.get(STORAGE_KEY)).profile.name, "Al salir");
  s.close();
  assert.equal(target.handlers.pagehide.length, 0);
});

test("clearAll borra IndexedDB, el espejo y las preferencias, y avisa a otras pestañas", async () => {
  const bus = fakeBus();
  const local = fakeLocal();
  const backend = fakeBackend();
  const reasons = [];
  const a = await open({ backend, local, channel: bus() });
  const b = await open({ backend, local, channel: bus(), onStale: (r) => reasons.push(r) });
  a.setItem(STORAGE_KEY, state());
  a.mirrorUi({ text: "large" });
  await a.flush();
  // b quedó desactualizada con la escritura; se reinicia el aviso para ver el de borrado.
  b.stale = false;
  reasons.length = 0;
  assert.equal(await a.clearAll(), true);
  assert.deepEqual([...backend.data.keys()], [REV_KEY]);
  assert.equal(local.getItem(STORAGE_KEY), null);
  assert.equal(local.getItem(UI_KEY), null);
  assert.equal(a.getItem(STORAGE_KEY), null);
  assert.deepEqual(reasons, ["wipe"]);
  // Tras borrar se puede seguir guardando.
  a.setItem(STORAGE_KEY, state("Nuevo"));
  assert.equal(await a.flush(), true);
});

test("mirrorUi copia las preferencias de lectura para el script en línea", async () => {
  const local = fakeLocal();
  const s = await open({ backend: fakeBackend(), local });
  s.mirrorUi({ text: "xlarge", contrast: true });
  assert.deepEqual(JSON.parse(local.getItem(UI_KEY)), { text: "xlarge", contrast: true });
  const mem = createFacade({ kind: "memory", local });
  mem.mirrorUi({ text: "large" });
  assert.deepEqual(JSON.parse(local.getItem(UI_KEY)), { text: "xlarge", contrast: true });
});

/* ------------------------------ resumen ------------------------------ */
test("estimate y storageSummary: línea, barra y consejo", async () => {
  const s = await open({ backend: fakeBackend(), local: fakeLocal(), storageManager: fakeManager({ persisted: false }) });
  s.setItem(STORAGE_KEY, "x".repeat(120 * 1024));
  const info = await s.estimate();
  assert.equal(info.kind, "indexeddb");
  assert.ok(info.bytes > 120 * 1024);
  const sum = storageSummary(info);
  assert.equal(sum.line, "Guardado en este dispositivo · 120\u00a0KB · protegido contra borrado automático: no");
  assert.match(sum.detail, /^FitLife ocupa 1,9\u00a0MB en total/);
  assert.equal(sum.pct, 0.015); // mínimo visible
  assert.match(sum.advice, /Exporta una copia/);

  const yes = storageSummary({ kind: "indexeddb", bytes: 2048, usage: 5e8, quota: 1e9, persisted: true });
  assert.equal(yes.line, "Guardado en este dispositivo · 2\u00a0KB · protegido contra borrado automático: sí");
  assert.equal(yes.pct, 0.5);
  assert.equal(yes.advice, "");

  const basic = storageSummary({ kind: "localstorage", bytes: LOCAL_QUOTA / 4, persisted: true });
  assert.match(basic.line, /^Guardado en este navegador \(modo básico\)/);
  assert.equal(basic.pct, 0.25);

  assert.match(storageSummary({ kind: "indexeddb", bytes: null }).line, /calculando… · protegido contra borrado automático: comprobando…$/);
  assert.equal(storageSummary({ kind: "memory" }).line, "Este navegador no permite guardar datos");
  assert.match(storageSummary({ kind: "unavailable" }).detail, /Recarga/);
});
