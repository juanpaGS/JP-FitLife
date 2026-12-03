import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  isValidTrainingState,
  trainingWeeks,
  personalRecords,
  trainingSummary,
  __testing as T,
} from "../training.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const set = (weight, reps) => ({ weight, reps });
const log = (sets, extra = {}) => ({ sets, ...extra });
const training = (logs) => ({ version: 1, settings: { phase: "auto" }, logs });

/* ----------------------------- isValidTrainingState ----------------------------- */

test("isValidTrainingState acepta lo vacío y un registro normal", () => {
  assert.equal(isValidTrainingState(undefined), true);
  assert.equal(isValidTrainingState(null), true);
  assert.equal(isValidTrainingState({}), true);
  assert.equal(isValidTrainingState(training({})), true);
  const ok = training({
    "2025-03-10": {
      day: "strength",
      rpe: 7,
      notes: "Buen día",
      updatedAt: "2025-03-10T10:00:00.000Z",
      exercises: { sentadilla: log([set(60, 6), set(null, null), { reps: 8 }], { variant: "goblet", variants: { goblet: { sets: [set(20, 10)] } } }) },
    },
  });
  assert.equal(isValidTrainingState(ok), true);
});

test("isValidTrainingState rechaza formas que romperían el módulo", () => {
  const bad = [
    "texto",
    42,
    [],
    new Date(),
    new Map(),
    { logs: [] },
    { logs: "x" },
    { settings: [] },
    { settings: { phase: "inventada" } },
    { settings: { restSound: "si" } },
    { version: "1" },
    { version: NaN },
    { logs: { "2025-03-10": null } },
    { logs: { "2025-03-10": [] } },
    // series con null, números imposibles o sin forma de objeto
    { logs: { "2025-03-10": { exercises: { a: { sets: [null] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [1, 2] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: "no" } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [{ weight: -1, reps: 5 }] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [{ weight: 50, reps: NaN }] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [{ weight: Infinity, reps: 5 }] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [{ weight: "50", reps: 5 }] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { sets: [[]] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { variant: 5, sets: [] } } } } },
    { logs: { "2025-03-10": { exercises: { a: { variants: { x: { sets: [null] } } } } } } },
    { logs: { "2025-03-10": { exercises: { a: { variants: { x: null } } } } } },
    { logs: { "2025-03-10": { exercises: [] } } },
    // fechas inválidas
    { logs: { "2025-13-01": {} } },
    { logs: { "2025-02-30": {} } },
    { logs: { "25-02-03": {} } },
    { logs: { hoy: {} } },
    { logs: { "2025-3-1": {} } },
    { logs: { "": {} } },
    // esfuerzo y notas fuera de límites
    { logs: { "2025-03-10": { rpe: 0 } } },
    { logs: { "2025-03-10": { rpe: 11 } } },
    { logs: { "2025-03-10": { rpe: "7" } } },
    { logs: { "2025-03-10": { rpe: NaN } } },
    { logs: { "2025-03-10": { notes: "x".repeat(501) } } },
    { logs: { "2025-03-10": { notes: 5 } } },
    { logs: { "2025-03-10": { updatedAt: "x".repeat(65) } } },
  ];
  bad.forEach((value, index) => assert.equal(isValidTrainingState(value), false, "caso " + index + ": " + JSON.stringify(value)));
});

test("isValidTrainingState rechaza claves peligrosas y listas o textos gigantes", () => {
  for (const text of [
    '{"__proto__":{"x":1}}',
    '{"logs":{"__proto__":{}}}',
    '{"logs":{"2025-03-10":{"__proto__":{"a":1}}}}',
    '{"logs":{"2025-03-10":{"exercises":{"constructor":{"sets":[]}}}}}',
    '{"logs":{"2025-03-10":{"exercises":{"a":{"sets":[{"__proto__":{},"weight":1,"reps":1}]}}}}}',
    '{"logs":{"2025-03-10":{"exercises":{"a":{"variants":{"prototype":{"sets":[]}}}}}}}',
    '{"settings":{"__proto__":{}}}',
  ]) {
    assert.equal(isValidTrainingState(JSON.parse(text)), false, text);
  }
  // listas gigantes
  const big = Array.from({ length: 5001 }, () => set(1, 1));
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: { a: log(big) } } })), false);
  const fine = Array.from({ length: 5000 }, () => set(1, 1));
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: { a: log(fine) } } })), true);
  const dates = {};
  for (let i = 0; i < 20001; i += 1) dates["2000-01-01-" + i] = {};
  assert.equal(isValidTrainingState(training(dates)), false);
  const manyExercises = {};
  for (let i = 0; i < 501; i += 1) manyExercises["e" + i] = log([]);
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: manyExercises } })), false);
  // textos largos en claves y valores extra
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: { ["x".repeat(81)]: log([]) } } })), false);
  assert.equal(isValidTrainingState(training({ "2025-03-10": { day: "x".repeat(81) } })), false);
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: { a: { sets: [], extra: "x".repeat(2001) } } } })), false);
  assert.equal(isValidTrainingState(training({ "2025-03-10": { exercises: { a: { sets: [], extra: { a: { b: { c: { d: { e: 1 } } } } } } } } })), false);
});

test("isValidTrainingState no lanza con objetos hostiles", () => {
  const hostile = {
    get logs() {
      throw new Error("trampa");
    },
  };
  assert.equal(isValidTrainingState(hostile), false);
  const circular = { logs: {} };
  circular.logs.self = circular;
  assert.doesNotThrow(() => isValidTrainingState(circular));
  assert.equal(isValidTrainingState(circular), false);
});

/* ------------------------------- trainingWeeks ---------------------------------- */

test("trainingWeeks devuelve semanas lunes–domingo de la más antigua a la más reciente", () => {
  const weeks = trainingWeeks({ training: training({}) }, "2025-03-12", 3);
  assert.deepEqual(weeks.map((w) => w.weekStart), ["2025-02-24", "2025-03-03", "2025-03-10"]);
  for (const week of weeks) assert.deepEqual([week.sets, week.exercises, week.sessions, week.volumeKg], [0, 0, 0, 0]);
});

test("trainingWeeks cruza cambio de semana, de mes y de año", () => {
  const state = {
    training: training({
      "2024-12-29": { exercises: { sentadilla: log([set(100, 5)]) } }, // domingo
      "2024-12-30": { exercises: { sentadilla: log([set(100, 5), set(100, 5)]), bench: log([set(50, 10)]) } }, // lunes
      "2025-01-01": { exercises: { rdl: log([set(80, 8)]) } },
      "2025-01-05": { exercises: { rdl: log([set(80, 8)]) } }, // domingo de la misma semana que el 30-dic
      "2025-01-06": { exercises: { rdl: log([set(80, 8)]) } },
    }),
  };
  const weeks = trainingWeeks(state, "2025-01-08", 3);
  assert.deepEqual(weeks.map((w) => w.weekStart), ["2024-12-23", "2024-12-30", "2025-01-06"]);
  assert.deepEqual([weeks[0].sets, weeks[0].sessions], [1, 1]);
  assert.equal(weeks[1].sessions, 3);
  assert.equal(weeks[1].sets, 5);
  assert.equal(weeks[1].exercises, 4);
  assert.equal(weeks[1].volumeKg, 100 * 5 * 2 + 50 * 10 + 80 * 8 + 80 * 8);
  assert.deepEqual([weeks[2].sets, weeks[2].sessions], [1, 1]);
  // febrero bisiesto y cambio de mes
  const leap = trainingWeeks({ training: training({ "2024-02-29": { exercises: { a: log([set(1, 1)]) } } }) }, "2024-03-03", 2);
  assert.deepEqual(leap.map((w) => w.weekStart), ["2024-02-19", "2024-02-26"]);
  assert.equal(leap[1].sets, 1);
});

test("trainingWeeks admite el estado completo o solo state.training y limita el tamaño", () => {
  const t = training({ "2025-03-10": { exercises: { a: log([set(10, 10)]) } } });
  assert.equal(trainingWeeks({ training: t }, "2025-03-10", 1)[0].sets, 1);
  assert.equal(trainingWeeks(t, "2025-03-10", 1)[0].sets, 1);
  assert.equal(trainingWeeks({}, "2025-03-10", 4).length, 4);
  assert.equal(trainingWeeks({}, "2025-03-10", 100000).length, 260);
  assert.equal(trainingWeeks({}, "2025-03-10", 0).length, 1);
  assert.equal(trainingWeeks({}, "2025-03-10", "x").length, 8);
  assert.equal(trainingWeeks({}, "2025-03-10", -3).length, 8);
});

test("trainingWeeks tolera datos corruptos y fechas inválidas sin lanzar", () => {
  const corrupt = [
    null,
    undefined,
    7,
    "x",
    [],
    { training: null },
    { training: { logs: null } },
    { training: { logs: [] } },
    { training: { logs: { "2025-03-10": null } } },
    { training: { logs: { "2025-03-10": { exercises: null } } } },
    { training: { logs: { "2025-03-10": { exercises: { a: null, b: 3, c: { sets: "x" }, d: { sets: [null, 5, { weight: "x", reps: "y" }] } } } } } },
    { training: { logs: { "2025-99-99": { exercises: { a: log([set(1, 1)]) } }, "nada": {} } } },
  ];
  for (const state of corrupt) {
    assert.doesNotThrow(() => trainingWeeks(state, "2025-03-10", 4), JSON.stringify(state));
    assert.equal(trainingWeeks(state, "2025-03-10", 4).length, 4);
    assert.equal(trainingWeeks(state, "2025-03-10", 4).every((w) => w.sets === 0), true);
  }
  for (const end of [undefined, null, "", "2025-02-30", "hoy", 5, {}]) {
    assert.doesNotThrow(() => trainingWeeks({}, end, 2));
    assert.equal(trainingWeeks({}, end, 2).length, 2);
  }
});

/* ------------------------------ personalRecords --------------------------------- */

test("Epley: peso × (1 + repeticiones / 30)", () => {
  assert.equal(T.epley(100, 5), 100 * (1 + 5 / 30));
  assert.equal(T.setMetric(set(100, 5), "e1rm"), 116.7);
  assert.equal(T.setMetric(set(100, 1), "e1rm"), 103.3);
  assert.equal(T.setMetric(set(100, 12), "e1rm"), 140);
  assert.equal(T.setMetric(set(100, 13), "e1rm"), null, "más de 12 repeticiones no estiman 1RM");
  assert.equal(T.setMetric(set(0, 10), "e1rm"), null);
  assert.equal(T.setMetric(set(100, 0), "e1rm"), null, "serie sin repeticiones no cuenta");
  assert.equal(T.setMetric(set(null, 8), "weight"), null);
  assert.equal(T.setMetric({ reps: 12 }, "reps"), 12);
});

test("personalRecords: mejor valor por ejercicio, variante y tipo, con la fecha en que se batió", () => {
  const state = {
    training: training({
      "2025-03-03": { exercises: { sentadilla: log([set(100, 5), set(100, 5)]) } },
      "2025-03-10": { exercises: { sentadilla: log([set(105, 3)]) } }, // más peso, menos 1RM (115,5 < 116,7)
      "2025-03-17": { exercises: { sentadilla: log([set(100, 5)]) } }, // igual: no es récord
    }),
  };
  const all = personalRecords(state, 20);
  const byKind = Object.fromEntries(all.map((r) => [r.kind, r]));
  assert.equal(byKind.weight.value, 105);
  assert.equal(byKind.weight.date, "2025-03-10");
  assert.equal(byKind.e1rm.value, 116.7);
  assert.equal(byKind.e1rm.date, "2025-03-03", "un empate no mueve la fecha del récord");
  assert.equal(byKind.weight.exerciseId, "sentadilla");
  assert.equal(byKind.weight.variant, "base");
  assert.equal(byKind.weight.unit, "kg");
});

test("personalRecords: cada variante tiene sus propios récords", () => {
  const state = {
    training: training({
      "2025-03-03": { exercises: { sentadilla: log([set(100, 5)]) } },
      "2025-03-10": { exercises: { sentadilla: log([], { variant: "goblet", variants: { goblet: { sets: [set(24, 10)] } } }) } },
    }),
  };
  const all = personalRecords(state, 20);
  const base = all.filter((r) => r.variant === "base");
  const goblet = all.filter((r) => r.variant === "goblet");
  assert.ok(base.length > 0 && goblet.length > 0);
  assert.equal(base.find((r) => r.kind === "weight").value, 100);
  assert.equal(goblet.find((r) => r.kind === "weight").value, 24);
  assert.equal(goblet[0].name, "Sentadilla goblet");
  assert.equal(base[0].name, "Sentadilla trasera");
});

test("personalRecords: sin carga se premian repeticiones o tiempo; sin récords en calentamiento", () => {
  const state = {
    training: training({
      "2025-03-03": { exercises: { "side-plank": log([{ reps: 30 }, { reps: 35 }]), "dead-bug": log([{ reps: 10 }]), pogo: log([{ reps: 10 }]), "a-skip": log([{ reps: 20 }]) } },
    }),
  };
  const all = personalRecords(state, 20);
  assert.equal(all.find((r) => r.exerciseId === "side-plank").kind, "time");
  assert.equal(all.find((r) => r.exerciseId === "side-plank").value, 35);
  assert.equal(all.find((r) => r.exerciseId === "dead-bug").kind, "reps");
  assert.equal(all.some((r) => r.exerciseId === "pogo" || r.exerciseId === "a-skip"), false);
});

test("personalRecords: límite, orden (más reciente primero) y datos corruptos", () => {
  const state = {
    training: training({
      "2025-03-03": { exercises: { sentadilla: log([set(100, 5)]), bench: log([set(60, 5)]) } },
      "2025-03-10": { exercises: { rdl: log([set(90, 8)]) } },
    }),
  };
  const two = personalRecords(state, 2);
  assert.equal(two.length, 2);
  assert.equal(two[0].date, "2025-03-10");
  assert.deepEqual(personalRecords(state, 0), []);
  assert.deepEqual(personalRecords(state, -1), []);
  assert.ok(personalRecords(state, "x").length > 0, "límite inválido: se usa el valor por defecto");
  for (const bad of [null, undefined, 3, [], { training: null }, { training: { logs: { "2025-03-03": { exercises: { sentadilla: { sets: [null, 4, "x"] }, desconocido: log([set(1, 1)]), bench: null } } } } }]) {
    assert.doesNotThrow(() => personalRecords(bad, 5));
    assert.ok(Array.isArray(personalRecords(bad, 5)));
  }
});

test("recordCheck solo premia lo que supera fechas anteriores: la primera vez no es récord", () => {
  const logs = training({
    "2025-03-03": { exercises: { sentadilla: log([set(100, 5)]) } },
    "2025-03-10": { exercises: { sentadilla: log([set(100, 5), set(105, 5), set(100, 4)]) } },
    "2025-03-17": { exercises: { sentadilla: log([set(140, 5)]) } }, // futuro respecto a 03-10: no cuenta
  });
  const base = T.lookupExercise("sentadilla");
  const effective = T.asVariant(base, "base");
  // primera sesión: sin histórico
  let history = T.variantSessions(logs, "sentadilla", "base", "2025-03-03");
  let check = T.recordCheck(effective, T.historyBests(effective, history), logs.logs["2025-03-03"].exercises.sentadilla.sets);
  assert.deepEqual(check.summary, []);
  assert.deepEqual(check.perSet, [[]]);
  // segunda sesión: solo cuenta lo anterior (03-03), no lo posterior
  history = T.variantSessions(logs, "sentadilla", "base", "2025-03-10");
  assert.equal(history.length, 1);
  check = T.recordCheck(effective, T.historyBests(effective, history), logs.logs["2025-03-10"].exercises.sentadilla.sets);
  assert.deepEqual(check.perSet[0], []);
  assert.ok(check.perSet[1].includes("weight") && check.perSet[1].includes("e1rm"));
  assert.deepEqual(check.perSet[2], []);
  assert.equal(check.summary.find((s) => s.kind === "weight").value, 105);
  assert.equal(check.summary.find((s) => s.kind === "weight").previous, 100);
});

/* ------------------------------- trainingSummary --------------------------------- */

test("trainingSummary cuenta las series del registro aunque cambie el tipo de día", () => {
  const state = {
    training: training({
      "2025-03-10": { day: "strength", exercises: { sentadilla: log([set(60, 5), set(60, 5), set(null, null)]), bench: log([set(40, 8)]), row: log([]) } },
    }),
  };
  assert.deepEqual(trainingSummary({ date: "2025-03-10", day: "strength", state }), { sets: 3, exercises: 2 });
  // el plan ahora dice que es un día de descanso, de fútbol o de partido: el trabajo hecho sigue contando
  for (const day of ["rest", "football", "match", "activation", "recovery", "core", undefined, "inventado"]) {
    assert.deepEqual(trainingSummary({ date: "2025-03-10", day, state }), { sets: 3, exercises: 2 }, String(day));
  }
  // otro día sin registro
  assert.deepEqual(trainingSummary({ date: "2025-03-11", day: "strength", state }), { sets: 0, exercises: 0 });
});

test("trainingSummary suma las series de todas las variantes y solo las hechas", () => {
  const state = {
    training: training({
      "2025-03-10": { exercises: { sentadilla: log([set(60, 5)], { variant: "goblet", variants: { goblet: { sets: [set(20, 10), set(20, 10), { reps: 0 }] }, prensa: { sets: [set(100, 10)] } } }) } },
    }),
  };
  assert.deepEqual(trainingSummary({ date: "2025-03-10", state }), { sets: 4, exercises: 1 });
});

test("trainingSummary tolera contextos y datos corruptos", () => {
  const empty = { sets: 0, exercises: 0 };
  for (const ctx of [undefined, null, 5, {}, { date: "mal", state: {} }, { date: "2025-03-10" }, { date: "2025-03-10", state: null }, { date: "2025-03-10", state: { training: null } }, { date: "2025-03-10", state: { training: { logs: null } } }, { date: "2025-03-10", state: { training: { logs: { "2025-03-10": { exercises: { a: { sets: [null, 7, { reps: "x" }] }, b: null, c: { variants: { x: null } } } } } } } }]) {
    assert.doesNotThrow(() => trainingSummary(ctx));
    assert.deepEqual(trainingSummary(ctx), empty);
  }
});

test("ensureDayLog: el tipo de día sigue al plan solo mientras no haya trabajo registrado", () => {
  const ctx = { state: {} };
  const tr = T.ensureState(ctx);
  T.writeSet(tr, "2025-03-10", "rest", "walk", "base", 0, undefined, undefined); // sin repeticiones: sin trabajo
  assert.equal(tr.logs["2025-03-10"].day, "rest");
  T.ensureDayLog(tr, "2025-03-10", "core");
  assert.equal(tr.logs["2025-03-10"].day, "core", "sin series hechas se actualiza");
  T.writeSet(tr, "2025-03-10", "core", "pallof", "base", 0, null, 10);
  T.ensureDayLog(tr, "2025-03-10", "football");
  assert.equal(tr.logs["2025-03-10"].day, "core", "con series hechas manda el trabajo registrado");
  assert.deepEqual(trainingSummary({ date: "2025-03-10", day: "football", state: ctx.state }), { sets: 1, exercises: 1 });
});

/* ------------------------------ esfuerzo y notas ---------------------------------- */

test("RPE: solo enteros de 1 a 10", () => {
  assert.equal(T.normalizeRpe(1), 1);
  assert.equal(T.normalizeRpe(10), 10);
  assert.equal(T.normalizeRpe("7"), 7);
  assert.equal(T.normalizeRpe(7.4), 7);
  assert.equal(T.normalizeRpe(0), null);
  assert.equal(T.normalizeRpe(0.4), null);
  assert.equal(T.normalizeRpe(11), null);
  assert.equal(T.normalizeRpe(10.4), 10);
  assert.equal(T.normalizeRpe(10.6), null);
  for (const bad of [null, undefined, "", "x", NaN, Infinity, -3, {}, []]) assert.equal(T.normalizeRpe(bad), null, String(bad));
});

test("Notas: máximo 500 caracteres y sin caracteres de control", () => {
  assert.equal(T.NOTES_MAX, 500);
  assert.equal(T.normalizeNotes("x".repeat(500)).length, 500);
  assert.equal(T.normalizeNotes("x".repeat(501)).length, 500);
  assert.equal(T.normalizeNotes("x".repeat(5000)).length, 500);
  assert.equal(T.normalizeNotes("a\u0000b\u0007c"), "abc");
  assert.equal(T.normalizeNotes("uno\r\ndos\rtres"), "uno\ndos\ntres");
  assert.equal(T.normalizeNotes("línea\ncon salto"), "línea\ncon salto");
  for (const bad of [null, undefined, 5, {}, []]) assert.equal(T.normalizeNotes(bad), "");
  // lo que se guarda por el módulo supera la validación
  const entry = { rpe: 10, notes: T.normalizeNotes("ñ".repeat(900)), exercises: {} };
  assert.equal(isValidTrainingState(training({ "2025-03-10": entry })), true);
});

test("Avisos de cierre: esfuerzo alto y dolor, sin falsos positivos con negaciones", () => {
  assert.deepEqual(T.closeAdvice(7, "todo bien"), []);
  assert.equal(T.closeAdvice(9, "").length, 1);
  assert.equal(T.closeAdvice(10, "").length, 1);
  assert.equal(T.closeAdvice(8, "").length, 0);
  assert.equal(T.closeAdvice(null, "Me duele la rodilla al bajar").length, 1);
  assert.equal(T.closeAdvice(null, "Molestia en el aductor").length, 1);
  assert.equal(T.closeAdvice(9, "dolor fuerte").length, 2);
  for (const calm of ["Sin dolor", "No me duele nada", "ninguna molestia", "Sin molestias en la rodilla", "sensaciones buenas"]) {
    assert.equal(T.mentionsPain(calm), false, calm);
  }
  assert.equal(T.mentionsPain("Hoy sin dolor, pero ayer me dolía"), true);
  assert.equal(T.mentionsPain(undefined), false);
});

/* -------------------------------- cronómetro -------------------------------------- */

test("Cronómetro de descanso: se calcula con marcas de tiempo", () => {
  const start = 1_000_000;
  const rest = { endAt: start + 90_000, total: 90 };
  assert.equal(T.restRemainingSeconds(rest.endAt, start), 90);
  assert.equal(T.restRemainingSeconds(rest.endAt, start + 1), 90);
  assert.equal(T.restRemainingSeconds(rest.endAt, start + 89_001), 1);
  assert.equal(T.restRemainingSeconds(rest.endAt, start + 90_000), 0);
  assert.equal(T.restRemainingSeconds(rest.endAt, start + 500_000), 0, "pasado el final nunca es negativo (pantalla apagada)");
  assert.equal(T.restFraction(rest.endAt, rest.total, start), 1);
  assert.equal(T.restFraction(rest.endAt, rest.total, start + 45_000), 0.5);
  assert.equal(T.restFraction(rest.endAt, rest.total, start + 999_999), 0);
  assert.equal(T.restFraction(rest.endAt, rest.total, start - 5_000), 1, "reloj atrasado: no pasa de 1");
  assert.equal(T.restFraction(rest.endAt, 0, start), 0 + T.restFraction(rest.endAt, 0, start), "total inválido no divide entre 0");
  assert.ok(Number.isFinite(T.restFraction(start, 0, start)));
});

test("Cronómetro: sumar y restar segundos", () => {
  const rest = { endAt: 100_000, total: 60 };
  assert.deepEqual(T.shiftRest(rest, 15), { endAt: 115_000, total: 75 });
  assert.deepEqual(T.shiftRest(rest, -15), { endAt: 85_000, total: 45 });
  assert.equal(T.shiftRest(rest, -500).total, 1, "el total nunca baja de 1 s");
  assert.deepEqual(T.shiftRest(rest, "x"), { endAt: 100_000, total: 60 });
  assert.equal(T.formatClock(0), "0:00");
  assert.equal(T.formatClock(5), "0:05");
  assert.equal(T.formatClock(65), "1:05");
  assert.equal(T.formatClock(600), "10:00");
  assert.equal(T.formatClock(-3), "0:00");
  assert.equal(T.formatClock(NaN), "0:00");
});

/* ------------------------- consistencia de los datos del plan --------------------- */

const allExerciseIds = () => Object.keys(T.BASE);

test("ids de ejercicio únicos y bien formados; las sesiones solo usan ids que existen", () => {
  const ids = allExerciseIds();
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, id);
  for (const key of T.DAY_KEYS) {
    const day = T.DAYS[key];
    assert.ok(day, key);
    const used = day.exercises.map((e) => e.id);
    assert.equal(new Set(used).size, used.length, "ejercicio repetido en " + key);
    for (const id of used) assert.ok(T.BASE[id], key + " usa un id desconocido: " + id);
    assert.ok(day.exercises.length > 0 && day.warmup.length > 0 && day.finish.length > 0 && day.coach.length > 0, key);
  }
});

test("sustitutos: ids únicos por ejercicio, referencias válidas y rangos coherentes", () => {
  for (const [id, base] of Object.entries(T.BASE)) {
    const subs = base.subs || [];
    const keys = subs.map((s) => s.id);
    assert.equal(new Set(keys).size, keys.length, "sustituto repetido en " + id);
    assert.ok(!keys.includes("base"), id + " no puede usar «base» como id de sustituto");
    for (const s of subs) {
      assert.match(s.id, /^[a-z0-9-]+$/, id + "/" + s.id);
      assert.ok(s.n && s.d, id + "/" + s.id);
      if (s.ref) assert.ok(T.BASE[s.ref], id + " referencia " + s.ref);
      assert.notEqual(s.ref, id, "un ejercicio no se referencia a sí mismo");
    }
    const exercise = T.lookupExercise(id);
    assert.ok(exercise, id);
    assert.equal(exercise.variants.length, subs.length + 1);
    if (base.legacy) continue; // solo sirve para leer registros antiguos: no entra en ninguna sesión
    for (const v of exercise.variants) {
      assert.ok(Number.isFinite(v.repMin) && v.repMin > 0, id + "/" + v.key + " repMin");
      assert.ok(Number.isFinite(v.repMax) && v.repMax >= v.repMin, id + "/" + v.key + " repMax");
      assert.ok(["reps", "seg", "min", "m", "pasos"].includes(v.unit), id + "/" + v.key + " unidad " + v.unit);
      assert.equal(typeof v.weighted, "boolean", id + "/" + v.key + " weighted");
    }
  }
});

// Los ids se guardan en el registro del usuario: renombrarlos o quitarlos dejaría datos huérfanos.
const STABLE_IDS = {
  sentadilla: ["goblet", "prensa", "bulgara", "frontal"],
  rdl: ["empuje-cadera", "curl-femoral", "rdl-una-pierna", "sumo"],
  bench: ["flexiones", "landmine", "mancuernas", "militar"],
  row: ["dominadas-asistidas", "remo-invertido", "remo-polea", "barra"],
  bulgara: ["subida-cajon", "split", "zancada-inversa", "caminando"],
  nordic: ["curl-excentrico", "curl-deslizante", "nordic-isometrico"],
  gemelo: ["soleo", "gemelo-prensa", "gemelo-una-pierna"],
  pallof: ["pallof-polea", "rotacion-banda", "plancha-lateral", "lenador"],
  "dead-bug": ["dead-bug-talon", "plancha-frontal", "bird-dog"],
  copenhagen: ["copenhagen-corto", "aduccion-banda", "aductores-maquina"],
  "side-plank": ["plancha-lateral-rodilla", "granjero", "pallof"],
  "bird-dog": ["dead-bug", "plancha-hombro", "extension-cuadrupedia"],
  farmer: ["maleta", "granjero-mancuernas", "plancha-lateral"],
  hollow: ["hollow-rodillas", "plancha-frontal", "dead-bug", "rueda"],
  "hip-thrust": ["puente-gluteo", "empuje-una-pierna", "rdl", "swing"],
  "sl-rdl": ["rdl-bilateral", "curl-una-pierna", "bird-dog-peso"],
  "face-pull": ["face-pull-banda", "face-pull-pajaro", "face-pull-rotacion"],
  "band-walk": ["monster-walk", "abduccion-polea", "puente-banda"],
  "glute-bridge": ["empuje-cadera", "puente-una-pierna", "bird-dog"],
};

test("los ids guardados en registros siguen existiendo (sustitutos estables)", () => {
  for (const [id, expected] of Object.entries(STABLE_IDS)) {
    assert.ok(T.BASE[id], "falta el ejercicio " + id);
    const keys = (T.BASE[id].subs || []).map((s) => s.id);
    for (const key of expected) assert.ok(keys.includes(key), id + " perdió el sustituto " + key);
  }
  for (const id of ["nordic-iso", "calf-iso"]) assert.ok(T.BASE[id], id);
  assert.equal(T.BASE["nordic-iso"].legacy, true);
});

test("sin Copenhagen ni nórdicos (ni sus variantes) en activación, partido, recuperación ni descanso", () => {
  const forbidden = new Set(["copenhagen", "nordic", "nordic-iso"]);
  const forbiddenVariants = new Set([...T.BASE.copenhagen.subs, ...T.BASE.nordic.subs].map((s) => s.id));
  for (const key of ["activation", "match", "recovery", "rest"]) {
    for (const exercise of T.DAYS[key].exercises) {
      assert.ok(!forbidden.has(exercise.id), key + " incluye " + exercise.id);
      for (const v of exercise.variants) {
        assert.ok(!forbiddenVariants.has(v.key), key + "/" + exercise.id + " ofrece la variante " + v.key);
        assert.ok(!/copenhagen|n[oó]rdic/i.test(v.name), key + "/" + exercise.id + " ofrece «" + v.name + "»");
      }
    }
  }
  // y los textos del día lo dicen al revés: no recomiendan hacerlo
  for (const key of ["activation", "match"]) {
    const text = [T.DAYS[key].intro, ...T.DAYS[key].coach, ...T.DAYS[key].finish].join(" ");
    assert.ok(!/(haz|incluye|añade|empieza con)[^.]*(copenhagen|n[oó]rdico)/i.test(text), key);
  }
});

test("coach y notas no se contradicen: lo que se omite cerca de un partido no se pide en los días de partido", () => {
  for (const key of ["strength", "core", "football"]) {
    for (const exercise of T.DAYS[key].exercises) {
      if (exercise.id === "copenhagen" || exercise.id === "nordic") {
        const coach = T.DAYS[key].coach.join(" ");
        assert.match(coach, /48 h/, key + ": el coach debe explicar cuándo omitirlo");
      }
    }
  }
});

test("las sesiones no se inflan: duración declarada = estimación y fuerza ≤ 60 min", () => {
  const estimate = (key, phase) => T.buildPlan(T.DAYS[key], key, phase).minutes;
  const build = { key: "build", stage: 1, stages: 1 };
  for (const key of T.DAY_KEYS) {
    const day = T.DAYS[key];
    const numbers = day.duration.match(/\d+/g).map(Number);
    const top = numbers[numbers.length - 1];
    assert.ok(Math.abs(estimate(key, build) - top) <= 5, key + ": declara " + day.duration + " y estima " + estimate(key, build));
  }
  assert.ok(estimate("strength", build) <= 60, "fuerza: " + estimate("strength", build) + " min");
  assert.ok(estimate("core", build) <= 60, "core: " + estimate("core", build) + " min");
  const setsOf = (key) => T.buildPlan(T.DAYS[key], key, build).requiredSets;
  assert.ok(setsOf("strength") <= 22, "series de fuerza: " + setsOf("strength"));
  // ningún ejercicio pide más de 5 series en el plan
  for (const key of T.DAY_KEYS) for (const e of T.DAYS[key].exercises) assert.ok(e.sets <= 4, key + "/" + e.id);
});

test("vuelta progresiva (tras 2 meses parado): volumen moderado y accesorios claramente opcionales", () => {
  const long = T.resolvePhase({ settings: { phase: "auto" }, logs: { "2025-01-06": { day: "strength", exercises: { sentadilla: log([set(80, 5)]) } } } }, "2025-04-01");
  assert.equal(long.key, "return");
  assert.equal(long.stages, 2, "una pausa de 6 semanas o más dura 4 semanas (2 etapas)");
  assert.equal(long.stage, 1);
  const cap = [0, 8, 12];
  for (const stage of [1, 2]) {
    const phase = { key: "return", stage, stages: 2 };
    for (const key of ["strength", "core", "football"]) {
      const plan = T.buildPlan(T.DAYS[key], key, phase);
      assert.equal(plan.returning, true);
      assert.ok(plan.requiredSets <= cap[stage], key + " etapa " + stage + ": " + plan.requiredSets + " series");
      assert.ok(plan.minutes <= 50, key + " etapa " + stage + ": " + plan.minutes + " min");
      assert.ok(plan.minutesWithAccessories >= plan.minutes);
      // los accesorios van al final, marcados y con menos series
      const flags = plan.items.map((i) => i.accessory);
      assert.equal(flags.join().replace(/true,?/g, "").replace(/,$/, ""), flags.filter((f) => !f).join(), "los opcionales van después de los obligatorios");
      for (const item of plan.items) if (item.accessory) assert.ok(item.target <= stage);
      assert.ok(plan.items.some((i) => !i.accessory), "hay trabajo obligatorio");
    }
  }
  // el nórdico y el Copenhagen son opcionales y más suaves tras una pausa larga
  const phase = { key: "return", stage: 1, stages: 2 };
  const strength = T.buildPlan(T.DAYS.strength, "strength", phase);
  const nordic = strength.byId.nordic;
  assert.equal(nordic.accessory, true);
  assert.deepEqual([nordic.exercise.repMin, nordic.exercise.repMax], [3, 4]);
  // sin historial se asume una pausa larga
  assert.equal(T.resolvePhase(T.ensureState({ state: {} }), "2025-04-01").key, "return");
  // un día de partido o de activación no se recorta
  assert.equal(T.buildPlan(T.DAYS.match, "match", phase).returning, false);
});

/* --------------------------------- fotos ----------------------------------------- */

const exercisesDir = join(root, "assets", "exercises");
const jpeg = (file) => {
  const bytes = readFileSync(join(exercisesDir, file));
  return bytes.length > 3000 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
};

test("cada foto referenciada tiene sus dos JPEG válidos en assets/exercises", () => {
  const files = new Set(readdirSync(exercisesDir));
  const ids = [...new Set(Object.values(T.photoByName))];
  assert.ok(ids.length >= 30);
  for (const id of ids) {
    assert.match(id, /^[A-Za-z0-9_-]+$/, id);
    for (const n of [0, 1]) {
      const file = id + "-" + n + ".jpg";
      assert.ok(files.has(file), "falta " + file);
      assert.ok(jpeg(file), "JPEG no válido: " + file);
    }
  }
});

test("photoByName solo nombra ejercicios o sustitutos que existen", () => {
  const names = new Set();
  for (const base of Object.values(T.BASE)) {
    names.add(base.name);
    for (const s of base.subs || []) names.add(s.n);
  }
  for (const name of Object.keys(T.photoByName)) assert.ok(names.has(name), "«" + name + "» no es ningún ejercicio");
});

test("exercisePhotos: sin foto no pinta nada y escapa cualquier nombre", () => {
  assert.equal(T.exercisePhotos("Ejercicio inexistente"), "");
  assert.equal(T.exercisePhotos('"><img src=x onerror=alert(1)>'), "");
  assert.equal(T.exercisePhotos("__proto__"), "");
  assert.equal(T.exercisePhotos("constructor"), "");
  assert.equal(T.exercisePhotos(undefined), "");
  const html = T.exercisePhotos("Sentadilla trasera");
  assert.match(html, /Barbell_Squat-0\.jpg/);
  assert.match(html, /Barbell_Squat-1\.jpg/);
  assert.match(html, /Posición 1 de 2/);
  // un nombre con HTML (si algún día se añadiera) nunca llega sin escapar al marcado
  const evil = '<b onmouseover="x()">Sentadilla</b> & \'co\'';
  T.photoByName[evil] = "Barbell_Squat";
  try {
    const out = T.exercisePhotos(evil);
    assert.ok(out.length > 0);
    assert.ok(!out.includes("<b onmouseover"), out);
    assert.ok(!/alt="[^"]*"[^>]*onmouseover/.test(out));
    assert.ok(out.includes("&lt;b onmouseover=&quot;x()&quot;&gt;"), out);
    assert.ok(out.includes("&amp;") && out.includes("&#39;co&#39;"));
  } finally {
    delete T.photoByName[evil];
  }
});

/* ----------------------------- textos y referencias ------------------------------ */

test("referencias EVIDENCE: DOI https, sin duplicados y cada autor citado tiene su fuente", () => {
  const urls = T.EVIDENCE.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length);
  for (const e of T.EVIDENCE) {
    assert.match(e.url, /^https:\/\/doi\.org\/10\.\d{4,9}\/\S+$/, e.url);
    assert.ok(e.text.length > 40 && e.text.length < 400);
    assert.match(e.text, /\b(19|20)\d{2}\b/);
  }
  const cites = new Set();
  const everything = [...T.EVIDENCE_MAP.map((m) => m[1]), ...Object.values(T.BASE).map((b) => b.why + " " + b.basis)].join(" ");
  for (const match of everything.matchAll(/\(([A-ZÁÉÍÓÚÑ][\wøØñé]+),? (\d{4})\)/g)) cites.add(match[1] + " " + match[2]);
  for (const match of everything.matchAll(/([A-ZÁÉÍÓÚÑ][\wøØñé]+) et al\.?,? (\d{4})/g)) cites.add(match[1] + " " + match[2]);
  assert.ok(cites.size >= 5, [...cites].join(", "));
  const citedAuthors = (name) => T.EVIDENCE.some((e) => e.text.toLowerCase().includes(name.toLowerCase()));
  for (const cite of cites) {
    let [name, year] = cite.split(" ");
    if (name === "ACSM") name = "American College of Sports Medicine";
    assert.ok(citedAuthors(name), "«" + cite + "» no está en las referencias");
    // el apellido y el año deben aparecer en la MISMA referencia (no basta con que existan por separado)
    const ok = T.EVIDENCE.some((e) => e.text.toLowerCase().includes(name.toLowerCase()) && e.text.includes(year));
    assert.ok(ok, "«" + cite + "» no coincide en autor y año con ninguna referencia");
  }
});

test("las afirmaciones con cifras del panel de evidencia coinciden con los resúmenes de sus estudios", () => {
  const map = Object.fromEntries(T.EVIDENCE_MAP);
  assert.match(map.Calentamiento, /6 ensayos/);
  assert.match(map.Calentamiento, /6\.344/);
  assert.match(map.Calentamiento, /0,70/);
  assert.match(map.Aductores, /13,5 %/);
  assert.match(map.Aductores, /21,3 %/);
  assert.match(map.Isquios, /15 estudios/);
  assert.match(map.Isquios, /0,49/);
  assert.match(map.Vuelta, /pauta práctica de este plan, no una cifra de ningún estudio/);
});

test("español natural: sin «reps» en los textos del plan y sin calcos", () => {
  const texts = [];
  for (const base of Object.values(T.BASE)) {
    texts.push(base.name, base.target, base.why, base.note || "", base.retNote || "", base.load || "", ...base.cues);
    for (const s of base.subs || []) texts.push(s.n, s.d);
  }
  for (const key of T.DAY_KEYS) {
    const day = T.DAYS[key];
    texts.push(day.label, day.intro, ...day.coach, ...day.finish, ...day.warmup.map((w) => w.n + " " + w.d + " " + w.c));
    for (const e of day.exercises) texts.push(e.note || "", e.retNote || "", e.load || "");
  }
  const joined = texts.join("\n");
  assert.ok(!/\breps\b/i.test(joined), "usa «repeticiones» (o «rep.» en etiquetas estrechas)");
  assert.ok(!/\bresist(ir|e)\b/i.test(joined), "«resistir» es un calco: usa «evitar»/«aguantar»");
  assert.ok(!/carbohidratos|nutrici[oó]n\b/i.test(joined));
  assert.equal(T.unitInline({ unit: "reps" }), "repeticiones");
  assert.equal(T.unitInline({ unit: "seg" }), "s");
});

test("progresión: las frases usan «repeticiones» completo", () => {
  const exercise = T.asVariant(T.lookupExercise("sentadilla"), "base");
  const stats = T.exerciseStats(exercise, 3, [set(60, 4), set(60, 4), set(60, 4)], "build");
  assert.match(T.progressionMessage(exercise, stats, "build", false), /al menos 5 repeticiones/);
});

test("vuelta progresiva: la reserva de repeticiones no contradice a la fase", () => {
  // normal: tal cual
  assert.equal(T.returnLoad("RPE 7–8 · 2–3 RIR"), "RPE 5–6 · 3–4 RIR");
  assert.equal(T.returnLoad("RPE 7 · 3 RIR"), "RPE 5–6 · 3–4 RIR");
  assert.equal(T.returnLoad("RPE 8"), "RPE 5–6");
  assert.equal(T.returnLoad("RPE 7 · por lado"), "RPE 5–6 · por lado");
  // ya es suave o no habla de esfuerzo: no se toca
  assert.equal(T.returnLoad("RPE 5 · ligero"), "RPE 5 · ligero");
  assert.equal(T.returnLoad("Control · por lado"), "Control · por lado");
  assert.equal(T.returnLoad("Excéntrico controlado"), "Excéntrico controlado");
  for (const base of Object.values(T.BASE)) {
    const adapted = T.returnLoad(base.load || "");
    assert.ok(!/2–3 RIR/.test(adapted), base.id + ": en la vuelta no puede quedar «2–3 RIR»");
  }
  // claves de la sesión
  for (const key of T.DAY_KEYS) {
    const normal = T.coachTips(T.DAYS[key], false);
    const back = T.coachTips(T.DAYS[key], true);
    assert.equal(normal.length, back.length);
    assert.deepEqual(normal, T.DAYS[key].coach, key + ": sin vuelta, las claves son las del plan");
    assert.ok(!back.some((t) => /2–3 repeticiones en reserva/.test(t)), key + ": en la vuelta no puede decir «2–3 repeticiones en reserva»");
  }
  assert.ok(T.coachTips(T.DAYS.strength, true).some((t) => /3–4 repeticiones en reserva/.test(t)));
});

test("desplegables y fotos: ids y textos escapados, sin HTML suelto", () => {
  const html = T.exercisePhotos('<img src=x onerror=alert(1)>"', true);
  assert.equal(html, "", "un nombre sin foto no genera marcado ni peticiones");
  const known = T.exercisePhotos("Sentadilla trasera", false);
  assert.match(known, /data-playing="false"/);
  assert.match(known, /data-src="\.\/assets\/exercises\/[A-Za-z0-9_-]+-0\.jpg"/);
  assert.match(known, /Posición 1 de 2/);
  assert.ok(!/<img[^>]*\ssrc=/.test(known), "las fotos se cargan al abrir el desplegable (data-src), no antes");
  assert.match(T.exercisePhotos("Sentadilla trasera", true), /data-playing="true"/);
});

/* ------------------------- campos de serie: lo que se ve es lo guardado ------------------------- */

const firstWithUnit = (unit) => {
  const id = Object.keys(T.BASE).find((key) => T.BASE[key].unit === unit);
  return T.asVariant(T.lookupExercise(id), "base");
};

test("setFieldMax: peso hasta 999 kg y cada unidad con su propio máximo", () => {
  const squat = T.asVariant(T.lookupExercise("sentadilla"), "base");
  assert.equal(T.setFieldMax(squat, "weight"), 999);
  assert.equal(T.setFieldMax(squat, "reps"), 999);
  assert.equal(T.setFieldMax(firstWithUnit("seg"), "reps"), 600);
  assert.equal(T.setFieldMax(firstWithUnit("min"), "reps"), 120);
  assert.equal(T.setFieldMax(firstWithUnit("m"), "reps"), 500);
  assert.equal(T.setFieldMax(firstWithUnit("pasos"), "reps"), 999);
  assert.equal(T.setFieldMax(null, "reps"), 999, "sin ejercicio conocido se usa el límite general");
});

test("parseSetEntry: lo válido se guarda tal cual, sin aviso", () => {
  const ok = (raw, field, max, value) => assert.deepEqual(T.parseSetEntry(raw, field, max), { value, exact: true, reason: null }, String(raw));
  ok("", "weight", 999, null);
  ok("   ", "reps", 999, null);
  ok(null, "reps", 999, null);
  ok(undefined, "weight", 999, null);
  ok("0", "weight", 999, 0);
  ok("82.5", "weight", 999, 82.5);
  ok("82,5", "weight", 999, 82.5);
  ok("82.33", "weight", 999, 82.33);
  ok("999", "weight", 999, 999);
  ok("12", "reps", 999, 12);
  ok("120", "reps", 120, 120);
});

test("parseSetEntry: fuera de rango, decimales de más o no enteros se ajustan y se informa", () => {
  const adjusted = (raw, field, max, value, reason) => assert.deepEqual(T.parseSetEntry(raw, field, max), { value, exact: false, reason }, String(raw));
  // peso
  adjusted("99999", "weight", 999, 999, "range");
  adjusted("1e5", "weight", 999, 999, "range");
  adjusted("999.01", "weight", 999, 999, "range");
  adjusted("-5", "weight", 999, null, "range");
  adjusted("abc", "weight", 999, null, "range");
  adjusted("Infinity", "weight", 999, null, "range");
  adjusted("82.333", "weight", 999, 82.33, "decimals");
  adjusted("998.999", "weight", 999, 999, "decimals");
  // repeticiones y otras unidades
  adjusted("7.5", "reps", 999, 8, "integer");
  adjusted("7,4", "reps", 999, 7, "integer");
  adjusted("998.6", "reps", 999, 999, "integer");
  adjusted("999.6", "reps", 999, 999, "range");
  adjusted("1000", "reps", 999, 999, "range");
  adjusted("150", "reps", 120, 120, "range");
  adjusted("-1", "reps", 999, null, "range");
});

test("parseSetEntry: lo guardado nunca supera el máximo ni es negativo", () => {
  const samples = ["0", "1", "7.5", "82.333", "998.995", "999", "999.4", "999.6", "1000", "1e3", "1e5", "-0.5", "-5", "abc", "1e400"];
  for (const max of [120, 500, 600, 999]) {
    for (const field of ["weight", "reps"]) {
      for (const raw of samples) {
        const { value, exact } = T.parseSetEntry(raw, field, max);
        if (value !== null) {
          assert.ok(value >= 0 && value <= max, `${field} «${raw}» (máx. ${max}) → ${value}`);
          if (field === "reps") assert.ok(Number.isInteger(value), `${field} «${raw}» → ${value} debe ser entero`);
        }
        // si se marca como exacto, es justo lo escrito
        if (exact && value !== null) assert.equal(value, Number(raw.replace(",", ".")));
      }
    }
  }
});

test("setEntryMessage: mensajes cortos en español con los límites reales", () => {
  const squat = T.asVariant(T.lookupExercise("sentadilla"), "base");
  assert.equal(T.setEntryMessage(squat, "weight", "range"), "Peso: entre 0 y 999 kg.");
  assert.equal(T.setEntryMessage(squat, "weight", "decimals"), "Peso: 2 decimales como máximo.");
  assert.equal(T.setEntryMessage(squat, "reps", "integer"), "Repeticiones: número entero de 0 a 999.");
  assert.equal(T.setEntryMessage(squat, "reps", "range"), "Repeticiones: número entero de 0 a 999.");
  assert.equal(T.setEntryMessage(firstWithUnit("seg"), "reps", "range"), "Segundos: número entero de 0 a 600.");
  assert.equal(T.setEntryMessage(firstWithUnit("min"), "reps", "range"), "Minutos: número entero de 0 a 120.");
  assert.equal(T.setEntryMessage(firstWithUnit("m"), "reps", "integer"), "Metros: número entero de 0 a 500.");
  assert.equal(T.setEntryMessage(null, "reps", "range"), "Repeticiones: número entero de 0 a 999.");
  for (const id of Object.keys(T.BASE)) {
    const exercise = T.asVariant(T.lookupExercise(id), "base");
    for (const field of ["weight", "reps"]) {
      for (const reason of ["range", "decimals", "integer"]) {
        const text = T.setEntryMessage(exercise, field, reason);
        assert.ok(text.length <= 45, `${id}: «${text}» debe ser corto`);
        assert.ok(!/reps\b/.test(text), `${id}: «${text}» sin «reps»`);
      }
    }
  }
});

test("setEntrySavedText: dice qué quedó guardado, con coma decimal", () => {
  assert.equal(T.setEntrySavedText("weight", 999), "Guardado: 999 kg.");
  assert.equal(T.setEntrySavedText("weight", 82.5), "Guardado: 82,5 kg.");
  assert.equal(T.setEntrySavedText("reps", 8), "Guardado: 8.");
  assert.equal(T.setEntrySavedText("weight", null), "El campo queda vacío.");
  assert.equal(T.setEntrySavedText("reps", undefined), "El campo queda vacío.");
});

test("resumen del ejercicio: la cifra en kg se nombra como volumen", () => {
  const squat = T.asVariant(T.lookupExercise("sentadilla"), "base");
  const stats = T.exerciseStats(squat, 2, [set(60, 4), set(null, null)], "build");
  assert.equal(T.workText(squat, stats), "240 kg", "la tabla del historial ya tiene la columna «Trabajo»");
  assert.equal(T.workText(squat, stats, true), "Volumen 240 kg");
  const html = T.exerciseFeedbackHtml(squat, stats, null, "build", {});
  assert.match(html, />1\/2 series · Volumen 240 kg</);
  const previous = { date: "2025-03-03", sets: [set(50, 4), set(50, 4)] };
  assert.match(T.exerciseFeedbackHtml(squat, stats, previous, "build", { date: "2025-03-10" }), /Antes: [^<]+ · Volumen 400 kg/);
  // sin carga o con tiempo no hay volumen: no se añade la etiqueta
  const timed = firstWithUnit("seg");
  const timedStats = T.exerciseStats(timed, 2, [set(null, 30)], "build");
  assert.equal(T.workText(timed, timedStats, true), "30 s");
});
