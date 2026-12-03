// Fútbol (lógica pura): validación y normalización de state.football, ficha del partido,
// carga sRPE (minutos × esfuerzo), semana de lunes a domingo, relación aguda:crónica y zonas,
// temporada, sueño y sensación, e integración con state.js.
import test from "node:test";
import assert from "node:assert/strict";
import {
  GYM_MINUTES,
  LIMITS,
  ZONES,
  dayLoad,
  daysElapsed,
  getSession,
  gymSession,
  isMinutesRecord,
  lastPosition,
  loadRatio,
  loadReport,
  nextMatchIn,
  normalizeFootball,
  parseSession,
  removeSession,
  resultOf,
  saveSession,
  seasonBounds,
  seasonSummary,
  sessionLoad,
  sleepFeel,
  validFootball,
  validSession,
  weekLoad,
  weeklyLoads,
  zoneFor,
} from "../football.js";
import { ROOT_KEYS, checkState, inspectState, normalizeState } from "../state.js";
import { shift } from "../planner.js";

const AT = "2026-12-01T20:00:00.000Z";
const MON = "2026-11-30"; // lunes
const THU = "2026-12-03";
const base = (extra = {}) => ({
  version: 1,
  profile: { name: "", weight: 70, height: 175, birth: "", gymDays: [0, 1, 3, 4], footballDays: [2] },
  matches: {},
  ...extra,
});
const session = (extra = {}) => ({ kind: "match", minutes: 90, rpe: 7, updatedAt: AT, ...extra });
const form = (extra = {}) => ({ kind: "match", minutes: "90", rpe: "7", position: "", goalsFor: "", goalsAgainst: "", goals: "", assists: "", feel: "", pain: [], notes: "", ...extra });
/** Estado con una sesión de equipo de `load` UA el lunes de cada semana indicada (desplazamiento en semanas). */
function withWeeks(loads, current = MON) {
  const sessions = {};
  loads.forEach((load, i) => {
    if (load === null) return;
    const d = shift(current, -7 * (loads.length - 1 - i));
    sessions[d] = { kind: "team", minutes: load / 10, rpe: 10, updatedAt: AT };
  });
  return base({ football: { sessions } });
}

/* ------------------------------ validación ------------------------------ */
test("validSession acepta una ficha completa y los mínimos obligatorios", () => {
  assert.equal(validSession(session()), true);
  assert.equal(validSession({ kind: "team", minutes: 0, rpe: 1, updatedAt: AT }), true);
  assert.equal(
    validSession(
      session({ position: "lateral", goalsFor: 2, goalsAgainst: 1, goals: 1, assists: 0, feel: 4, pain: ["isquios", "tobillo"], notes: "Bien" }),
    ),
    true,
  );
});

test("validSession rechaza tipos, rangos y campos mal formados", () => {
  const bad = [
    { kind: "amistoso" },
    { minutes: 151 },
    { minutes: -1 },
    { minutes: 45.5 },
    { rpe: 0 },
    { rpe: 11 },
    { updatedAt: "ayer" },
    { position: "libero" },
    { goalsFor: 31 },
    { goals: 11 },
    { assists: -1 },
    { feel: 6 },
    { pain: ["rodilla", "rodilla"] },
    { pain: ["codo"] },
    { pain: "rodilla" },
    { notes: "x".repeat(LIMITS.notes + 1) },
  ];
  for (const extra of bad) assert.equal(validSession(session(extra)), false, JSON.stringify(extra));
  for (const missing of ["kind", "minutes", "rpe", "updatedAt"]) {
    const s = session();
    delete s[missing];
    assert.equal(validSession(s), false, missing);
  }
  assert.equal(validSession(null), false);
  assert.equal(validSession([]), false);
});

test("validFootball comprueba fechas y fichas", () => {
  assert.equal(validFootball({}), true);
  assert.equal(validFootball({ sessions: {} }), true);
  assert.equal(validFootball({ sessions: { [MON]: session() } }), true);
  assert.equal(validFootball({ sessions: { "2026-02-30": session() } }), false);
  assert.equal(validFootball({ sessions: { [MON]: session({ rpe: 12 }) } }), false);
  assert.equal(validFootball({ sessions: [] }), false);
  assert.equal(validFootball(null), false);
  assert.equal(validFootball("x"), false);
});

test("normalizeFootball guarda solo los campos conocidos y no lanza", () => {
  const out = normalizeFootball({ extra: 1, sessions: { [MON]: session({ hack: "<b>", pain: ["rodilla"] }), "no-fecha": session(), [THU]: "x" } });
  assert.deepEqual(out, { sessions: { [MON]: { ...session(), pain: ["rodilla"] } } });
  assert.deepEqual(normalizeFootball(null), { sessions: {} });
  assert.deepEqual(normalizeFootball({ sessions: 5 }), { sessions: {} });
});

/* ------------------------------ ficha ------------------------------ */
test("parseSession convierte el formulario de un partido", () => {
  const r = parseSession(
    form({ position: "mediocentro", goalsFor: "3", goalsAgainst: "1", goals: "1", assists: "2", feel: "4", pain: ["tobillo", "isquios", "tobillo"], notes: "  Buen partido \r\n " }),
    THU,
    THU,
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, {
    kind: "match",
    minutes: 90,
    rpe: 7,
    position: "mediocentro",
    goalsFor: 3,
    goalsAgainst: 1,
    goals: 1,
    assists: 2,
    feel: 4,
    pain: ["isquios", "tobillo"], // sin duplicados y en orden fijo
    notes: "Buen partido",
  });
});

test("parseSession: el entreno con el equipo ignora posición, resultado, goles y asistencias", () => {
  const r = parseSession(form({ kind: "team", minutes: "75", position: "portero", goalsFor: "2", goalsAgainst: "0", goals: "1" }), THU, THU);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { kind: "team", minutes: 75, rpe: 7 });
});

test("parseSession: 0 minutos es válido (no salió) y los límites se respetan", () => {
  assert.equal(parseSession(form({ minutes: "0" }), THU, THU).ok, true);
  assert.equal(parseSession(form({ minutes: "150" }), THU, THU).ok, true);
  for (const minutes of ["151", "", "-5", "45,5", "abc"]) {
    const r = parseSession(form({ minutes }), THU, THU);
    assert.equal(r.ok, false, minutes);
    assert.match(r.errors.minutes, /entre 0 y 150/);
  }
});

test("parseSession explica los errores con mensajes concretos", () => {
  const r = parseSession({ kind: "", minutes: "", rpe: "" }, THU, THU);
  assert.equal(r.ok, false);
  assert.match(r.errors.kind, /partido o un entreno/);
  assert.match(r.errors.rpe, /de 1 a 10/);
  const team = parseSession(form({ kind: "team", minutes: "" }), THU, THU);
  assert.match(team.errors.minutes, /minutos del entreno/);
  assert.match(parseSession(form({ rpe: "11" }), THU, THU).errors.rpe, /1 a 10/);
  assert.match(parseSession(form({ feel: "6" }), THU, THU).errors.feel, /1 a 5/);
  assert.match(parseSession(form({ position: "libero" }), THU, THU).errors.position, /posición/);
  assert.match(parseSession(form({ pain: ["codo"] }), THU, THU).errors.pain, /lista/);
  const long = parseSession(form({ notes: "x".repeat(301) }), THU, THU);
  assert.match(long.errors.notes, /300 caracteres \(llevas 301\)/);
});

test("parseSession: resultado completo o nada, y goles propios ≤ goles a favor", () => {
  assert.match(parseSession(form({ goalsFor: "2" }), THU, THU).errors.goalsAgainst, /en contra/);
  assert.match(parseSession(form({ goalsAgainst: "1" }), THU, THU).errors.goalsFor, /a favor/);
  assert.match(parseSession(form({ goalsFor: "31", goalsAgainst: "0" }), THU, THU).errors.goalsFor, /entre 0 y 30/);
  const over = parseSession(form({ goalsFor: "1", goalsAgainst: "0", goals: "2", assists: "2" }), THU, THU);
  assert.match(over.errors.goals, /Tus goles no pueden superar los goles a favor \(1\)/);
  assert.match(over.errors.assists, /Tus asistencias/);
  // sin resultado, los goles propios solo se limitan a 10
  assert.equal(parseSession(form({ goals: "3" }), THU, THU).value.goals, 3);
  assert.match(parseSession(form({ goals: "11" }), THU, THU).errors.goals, /entre 0 y 10/);
});

test("parseSession no admite fechas futuras ni inválidas", () => {
  assert.match(parseSession(form(), shift(THU, 1), THU).errors.date, /futura/);
  assert.match(parseSession(form(), "2026-13-01", THU).errors.date, /válida/);
});

test("saveSession añade updatedAt, getSession lo lee y removeSession lo borra", () => {
  const state = base();
  const r = saveSession(state, THU, form({ goalsFor: "2", goalsAgainst: "2" }), THU, new Date(AT));
  assert.equal(r.ok, true);
  assert.equal(state.football.sessions[THU].updatedAt, AT);
  assert.equal(validFootball(state.football), true);
  assert.equal(getSession(state, THU).goalsFor, 2);
  assert.equal(saveSession(state, MON, form({ rpe: "" }), THU).ok, false);
  assert.equal(getSession(state, MON), null);
  assert.equal(removeSession(state, THU), true);
  assert.equal(removeSession(state, THU), false);
  assert.equal(getSession(state, THU), null);
});

test("resultOf, récord de minutos y última posición", () => {
  assert.equal(resultOf(session({ goalsFor: 2, goalsAgainst: 1 })), "win");
  assert.equal(resultOf(session({ goalsFor: 1, goalsAgainst: 1 })), "draw");
  assert.equal(resultOf(session({ goalsFor: 0, goalsAgainst: 3 })), "loss");
  assert.equal(resultOf(session()), null);
  assert.equal(resultOf({ kind: "team", minutes: 60, rpe: 5, goalsFor: 1, goalsAgainst: 0 }), null);

  const state = base({ football: { sessions: { [MON]: session({ minutes: 70, position: "lateral" }), [shift(MON, -7)]: session({ minutes: 80, position: "extremo" }) } } });
  assert.equal(isMinutesRecord(state, THU, 85), true);
  assert.equal(isMinutesRecord(state, THU, 80), false);
  assert.equal(isMinutesRecord(base(), THU, 90), false, "el primer partido no es un récord");
  assert.equal(isMinutesRecord(state, MON, 75), false, "no se compara consigo mismo");
  assert.equal(lastPosition(state, THU), "lateral");
  assert.equal(lastPosition(state, MON), "extremo");
  assert.equal(lastPosition(base(), THU), "");
});

/* ------------------------------ carga ------------------------------ */
test("sessionLoad = minutos × esfuerzo (UA)", () => {
  assert.equal(sessionLoad(session({ minutes: 90, rpe: 7 })), 630);
  assert.equal(sessionLoad(session({ minutes: 0, rpe: 5 })), 0);
  assert.equal(sessionLoad(null), 0);
});

test("gymSession usa la duración anotada o la estima por tipo, y sin esfuerzo no cuenta", () => {
  const sets = { sentadilla: { sets: [{ weight: 60, reps: 8 }, { weight: 60, reps: 0 }] } };
  const state = base({
    training: {
      logs: {
        [MON]: { day: "strength", rpe: 8, minutes: 50, exercises: sets },
        [shift(MON, 1)]: { day: "core", rpe: 6, exercises: sets },
        [THU]: { day: "strength", exercises: sets },
      },
    },
  });
  assert.deepEqual(gymSession(state, MON), { rpe: 8, minutes: 50, estimated: false, counted: true, missingRpe: false, load: 400, sets: 1, type: "strength" });
  const core = gymSession(state, shift(MON, 1));
  assert.equal(core.estimated, true);
  assert.equal(core.minutes, GYM_MINUTES.core);
  assert.equal(core.load, 6 * GYM_MINUTES.core);
  const missing = gymSession(state, THU);
  assert.equal(missing.counted, false);
  assert.equal(missing.missingRpe, true);
  assert.equal(missing.load, 0);
  assert.equal(gymSession(state, shift(MON, 2)), null);
  assert.equal(gymSession(base({ training: { logs: { [MON]: { day: "strength", exercises: {} } } } }), MON), null, "un registro vacío no es una sesión");
});

test("dayLoad suma fútbol y gimnasio del mismo día", () => {
  const state = base({
    football: { sessions: { [MON]: { kind: "team", minutes: 60, rpe: 5, updatedAt: AT } } },
    training: { logs: { [MON]: { day: "strength", rpe: 7, minutes: 40, exercises: {} } } },
  });
  const d = dayLoad(state, MON);
  assert.equal(d.team, 300);
  assert.equal(d.gym, 280);
  assert.equal(d.match, 0);
  assert.equal(d.total, 580);
  assert.equal(d.sessions, 2);
  assert.equal(d.estimated, false);
});

test("weekLoad va de lunes a domingo e informa de estimadas y sin esfuerzo", () => {
  const state = base({
    football: {
      sessions: {
        [shift(MON, -1)]: session({ minutes: 90, rpe: 10 }), // domingo anterior: fuera
        [shift(MON, 6)]: session({ minutes: 80, rpe: 8 }), // domingo: dentro
        [shift(MON, 2)]: { kind: "team", minutes: 90, rpe: 6, updatedAt: AT },
      },
    },
    training: {
      logs: {
        [MON]: { day: "strength", rpe: 7, exercises: {} },
        [shift(MON, 3)]: { day: "strength", exercises: { a: { sets: [{ weight: 50, reps: 5 }] } } },
      },
    },
  });
  const w = weekLoad(state, THU);
  assert.equal(w.start, MON);
  assert.equal(w.end, shift(MON, 6));
  assert.equal(w.days.length, 7);
  assert.equal(w.match, 640);
  assert.equal(w.team, 540);
  assert.equal(w.gym, 7 * GYM_MINUTES.strength);
  assert.equal(w.total, 640 + 540 + 420);
  assert.equal(w.estimated, 1);
  assert.equal(w.missingRpe, 1);
  assert.equal(w.hasData, true);
  assert.equal(weekLoad(base(), THU).hasData, false);
});

test("zoneFor: límites 0,8 · 1,3 · 1,5", () => {
  assert.equal(zoneFor(0.79), "low");
  assert.equal(zoneFor(0.8), "ok");
  assert.equal(zoneFor(1.3), "ok");
  assert.equal(zoneFor(1.31), "high");
  assert.equal(zoneFor(1.5), "high");
  assert.equal(zoneFor(1.51), "spike");
  assert.equal(zoneFor(null), null);
  assert.equal(zoneFor(NaN), null);
});

test("loadRatio = semana actual / media de las 4 anteriores, con datos en 3 de 4 semanas", () => {
  const ok = loadRatio(withWeeks([400, 400, 400, 400, 400]), THU);
  assert.equal(ok.enough, true);
  assert.equal(ok.chronic, 400);
  assert.equal(ok.ratio, 1);
  assert.equal(ok.zone, "ok");

  // una semana sin datos cuenta como 0 en la media (suma / 4)
  const three = loadRatio(withWeeks([400, null, 400, 400, 600]), THU);
  assert.equal(three.weeksWithData, 3);
  assert.equal(three.chronic, 300);
  assert.equal(three.ratio, 2);
  assert.equal(three.zone, "spike");

  const two = loadRatio(withWeeks([null, null, 400, 400, 600]), THU);
  assert.equal(two.enough, false);
  assert.equal(two.ratio, null);
  assert.equal(two.zone, null);

  assert.equal(loadRatio(withWeeks([500, 500, 500, 500, 700]), THU).zone, "high");
  assert.equal(loadRatio(withWeeks([500, 500, 500, 500, 300]), THU).zone, "low");
});

test("loadReport: consejo por zona, aviso de semana en curso y notas", () => {
  // la semana actual y solo 2 de las 4 anteriores con registros
  const short = loadReport(withWeeks([null, 400, 400, 400]), THU, THU);
  assert.equal(short.label, "Faltan semanas para comparar");
  assert.match(short.advice, /Faltan semanas para comparar.*ahora hay 2/);
  const low = loadReport(withWeeks([500, 500, 500, 500, 100]), THU, THU);
  assert.equal(low.zone, "low");
  assert.equal(low.label, ZONES.low.label);
  assert.match(low.advice, /^La semana aún no ha terminado \(día 4 de 7\)/);
  const closed = loadReport(withWeeks([500, 500, 500, 500, 100]), THU, shift(MON, 7));
  assert.equal(closed.advice, ZONES.low.advice);
  assert.equal(loadReport(withWeeks([400, 400, 400, 400, 400]), THU, THU).advice, ZONES.ok.advice);
  for (const z of Object.values(ZONES)) assert.ok(z.advice.length > 40 && !/diagn/i.test(z.advice));

  const state = base({
    training: {
      logs: {
        [MON]: { day: "strength", exercises: { a: { sets: [{ weight: 50, reps: 5 }] } } },
        [shift(MON, 1)]: { day: "strength", rpe: 6, exercises: {} },
      },
    },
  });
  const notes = loadReport(state, THU, THU).notes;
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Una sesión de gimnasio no tiene el esfuerzo anotado y no cuenta/);
  assert.match(notes[1], /estimada/);
});

test("daysElapsed y nextMatchIn", () => {
  assert.equal(daysElapsed(THU, THU), 4);
  assert.equal(daysElapsed(THU, MON), 1);
  assert.equal(daysElapsed(THU, shift(MON, 9)), 7);
  assert.equal(daysElapsed(THU, shift(MON, -1)), 0);
  const state = base({ matches: { [MON]: 5 } }); // sábado
  assert.equal(nextMatchIn(state, THU), 2);
  assert.equal(nextMatchIn(state, shift(MON, 5)), 0);
  assert.equal(nextMatchIn(base(), THU), null);
});

test("weeklyLoads devuelve 8 semanas, de la más antigua a la actual", () => {
  const list = weeklyLoads(withWeeks([100, null, 300]), THU);
  assert.equal(list.length, 8);
  assert.equal(list[7].start, MON);
  assert.equal(list[0].start, shift(MON, -49));
  assert.deepEqual(
    list.slice(-3).map((w) => [w.total, w.hasData]),
    [
      [100, true],
      [0, false],
      [300, true],
    ],
  );
});

/* ------------------------------ temporada ------------------------------ */
test("seasonBounds: la temporada va de julio a junio", () => {
  assert.deepEqual(seasonBounds("2026-12-03"), { start: "2026-07-01", end: "2027-06-30", label: "2026/27" });
  assert.deepEqual(seasonBounds("2027-06-30"), { start: "2026-07-01", end: "2027-06-30", label: "2026/27" });
  assert.equal(seasonBounds("2026-07-01").label, "2026/27");
  assert.equal(seasonBounds("2026-06-30").label, "2025/26");
});

test("seasonSummary resume partidos, resultados, sensación, molestias y los 5 últimos", () => {
  const sessions = {
    "2026-06-20": session({ goals: 5 }), // temporada anterior
    "2026-09-06": session({ minutes: 90, goalsFor: 2, goalsAgainst: 0, goals: 1, feel: 5, pain: ["isquios"] }),
    "2026-09-13": session({ minutes: 60, goalsFor: 1, goalsAgainst: 1, assists: 1, feel: 3, pain: ["isquios", "tobillo"] }),
    "2026-09-20": session({ minutes: 45, goalsFor: 0, goalsAgainst: 2, feel: 2 }),
    "2026-09-27": session({ minutes: 0 }),
    "2026-10-04": session({ minutes: 90, goalsFor: 3, goalsAgainst: 1, goals: 2, pain: ["isquios"] }),
    "2026-10-11": session({ minutes: 75 }),
    "2026-10-08": { kind: "team", minutes: 90, rpe: 6, updatedAt: AT, pain: ["tobillo"] },
    "2026-12-20": session({ minutes: 90 }), // después de la fecha consultada
    "2026-10-18": session({ rpe: 99 }), // ficha no válida: se ignora
  };
  const s = seasonSummary(base({ football: { sessions } }), THU);
  assert.equal(s.label, "2026/27");
  assert.equal(s.matches, 6);
  assert.equal(s.minutes, 360);
  assert.equal(s.goals, 3);
  assert.equal(s.assists, 1);
  assert.deepEqual([s.wins, s.draws, s.losses, s.withResult], [2, 1, 1, 4]);
  assert.equal(s.feelAvg, 3.3);
  assert.equal(s.feelCount, 3);
  assert.deepEqual(s.pain.map((p) => [p.zone, p.count]), [
    ["isquios", 3],
    ["tobillo", 2],
  ]);
  assert.equal(s.teamSessions, 1);
  assert.equal(s.teamMinutes, 90);
  assert.deepEqual(s.recent.map((m) => m.date), ["2026-10-11", "2026-10-04", "2026-09-27", "2026-09-20", "2026-09-13"]);
  assert.equal(s.recent[1].result, "win");
  assert.equal(s.recent[0].result, null);
});

test("sleepFeel compara la sensación con 8 h o más de sueño solo con 3 partidos por grupo", () => {
  const sessions = {};
  const checkins = {};
  const add = (d, feel, sleepHours) => {
    sessions[d] = session({ feel });
    checkins[d] = { sleepHours, energy: 3, soreness: 2 };
  };
  add("2026-09-06", 5, 8);
  add("2026-09-13", 4, 9);
  add("2026-09-20", 4, 8.5);
  add("2026-09-27", 3, 6);
  add("2026-10-04", 2, 7.5);
  const few = sleepFeel(base({ football: { sessions }, checkins }), THU);
  assert.equal(few.enough, false);
  assert.match(few.text, /ahora: 3 y 2/);
  add("2026-10-11", 3, 5);
  sessions["2026-10-18"] = session({ feel: 1 }); // sin check-in: no cuenta
  const r = sleepFeel(base({ football: { sessions }, checkins }), THU);
  assert.equal(r.enough, true);
  assert.deepEqual(r.long, { n: 3, avg: 4.3 });
  assert.deepEqual(r.short, { n: 3, avg: 2.7 });
  assert.equal(r.text, "Sensación media con 8 h o más de sueño: 4,3; con menos: 2,7.");
});

/* ------------------------------ state.js ------------------------------ */
test("state.js: football es una clave raíz opcional y validada", () => {
  assert.ok(ROOT_KEYS.includes("football"));
  assert.deepEqual(inspectState(base()).bad, []);
  assert.deepEqual(inspectState(base({ football: { sessions: { [MON]: session() } } })).bad, []);
  assert.deepEqual(inspectState(base({ football: { sessions: { [MON]: session({ minutes: 500 }) } } })).bad, ["football"]);
  assert.deepEqual(checkState(base({ football: [] })), { ok: false, code: "section", section: "football" });
});

test("state.js: normalizeState conserva solo los campos conocidos de football", () => {
  const out = normalizeState(base({ football: { sessions: { [MON]: session({ secret: "x" }) }, otra: 1 } }));
  assert.deepEqual(out.football, { sessions: { [MON]: session() } });
});
