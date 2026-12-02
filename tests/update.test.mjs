import test from "node:test";
import assert from "node:assert/strict";
import { createUpdateChecker, watchForUpdates } from "../update.js";
import { buildReminder, isTime } from "../reminder.js";

const rig = ({ controller = {}, waiting = null } = {}) => {
  const container = Object.assign(new EventTarget(), { controller });
  const posted = [];
  const registration = Object.assign(new EventTarget(), {
    waiting: waiting && { postMessage: (m) => posted.push(m) },
    installing: null,
  });
  const log = { available: 0, applies: [], reloads: 0 };
  const api = watchForUpdates({
    container,
    registration,
    onAvailable: (apply) => (log.available++, log.applies.push(apply)),
    reload: () => log.reloads++,
  });
  const worker = () => {
    const w = Object.assign(new EventTarget(), { state: "installing" });
    registration.installing = w;
    registration.dispatchEvent(new Event("updatefound"));
    return w;
  };
  const setState = (w, state) => {
    w.state = state;
    w.dispatchEvent(new Event("statechange"));
  };
  return { container, registration, posted, log, api, worker, setState, change: () => container.dispatchEvent(new Event("controllerchange")) };
};

test("un SW nuevo en espera avisa una sola vez y 'Actualizar' envía SKIP_WAITING", () => {
  const r = rig();
  const w = r.worker();
  r.setState(w, "installed");
  r.registration.waiting = { postMessage: (m) => r.posted.push(m) };
  assert.equal(r.log.available, 1);
  r.setState(w, "activating"); // otros estados no repiten el aviso
  r.log.applies[0]();
  assert.deepEqual(r.posted, ["SKIP_WAITING"]);
  assert.equal(r.log.reloads, 0, "no recarga hasta recibir controllerchange");
  r.change();
  r.change();
  assert.equal(r.log.reloads, 1, "recarga una sola vez");
});

test("ya había uno esperando al abrir la app", () => {
  const r = rig({ waiting: true });
  assert.equal(r.log.available, 1);
  r.log.applies[0]();
  assert.deepEqual(r.posted, ["SKIP_WAITING"]);
});

test("la primera instalación no avisa ni recarga", () => {
  const r = rig({ controller: null });
  const w = r.worker();
  r.setState(w, "installed");
  r.container.controller = {}; // clients.claim()
  r.change();
  assert.equal(r.log.available, 0);
  assert.equal(r.log.reloads, 0);
});

test("si el SW se activa solo no se recarga sin permiso: se avisa y recarga al pulsar", () => {
  const r = rig();
  r.change();
  assert.equal(r.log.reloads, 0);
  assert.equal(r.log.available, 1);
  r.log.applies[0](); // no queda nada en espera: recarga directamente
  assert.equal(r.log.reloads, 1);
  r.change();
  assert.equal(r.log.reloads, 1);
});

test("el comprobador limita la frecuencia de registration.update()", async () => {
  let t = 0;
  let updates = 0;
  const check = createUpdateChecker({ update: async () => updates++ }, 1000, () => t);
  assert.equal(check(), false);
  t = 1500;
  assert.equal(check(), true);
  assert.equal(check(), false);
  t = 3000;
  assert.equal(check(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(updates, 2);
  const failing = createUpdateChecker({ update: () => Promise.reject(new Error("offline")) }, 0, () => 1);
  assert.doesNotThrow(() => failing());
});

test("recordatorio .ics: formato, hora válida y sin datos personales", () => {
  assert.ok(isTime("21:00") && isTime("00:05") && isTime("23:59"));
  for (const bad of ["24:00", "9:00", "21:60", "", "ab:cd", null]) assert.equal(isTime(bad), false, String(bad));
  const ics = buildReminder("21:30", "2026-12-02", new Date("2026-12-02T10:11:12.345Z"));
  const lines = ics.split("\r\n");
  assert.equal(lines.at(-1), "");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(lines.includes("DTSTART:20261202T213000"));
  assert.ok(lines.includes("DTSTAMP:20261202T101112Z"));
  assert.ok(lines.includes("UID:diario-2130@fitlife.local"));
  assert.ok(lines.includes("RRULE:FREQ=DAILY"));
  assert.equal(ics.split("BEGIN:VEVENT").length, 2);
  assert.equal(buildReminder("25:00", "2026-12-02"), null);
  assert.equal(buildReminder("21:00", "hoy"), null);
});
