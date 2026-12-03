// Pruebas de campo: protocolo del test intermitente 2×20 m (nivel 1), cronómetro,
// validación de marcas y comparación con las anteriores (lógica pura, sin navegador).
import test from "node:test";
import assert from "node:assert/strict";
import {
  FIELD_INPUT,
  IR1,
  IR1_STAGES,
  SPRINT_TESTS,
  START_DELAY,
  clockParts,
  compareText,
  fieldHint,
  formatClock,
  ir1At,
  ir1Cues,
  ir1Duration,
  ir1Events,
  ir1MaxDistance,
  ir1Outcome,
  ir1Plan,
  ir1Stage,
  ir1Vo2,
  ir1Warn,
  ir1WarningIndex,
  parseFieldEntry,
  saveFieldMark,
  startDelay,
  toHundredths,
} from "../fieldtests.js";
import { FIELD_LIMITS, FIELD_TESTS, validFieldMark, validFieldTests } from "../state.js";
import {
  FIELD_MARKS,
  FIELD_ORDER,
  FIELD_TEST_INFO,
  betterMark,
  fieldCompare,
  fieldMarkText,
  fieldMarksBetween,
  fieldSeries,
  fieldStats,
  fieldSummary,
} from "../insights.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

/* ------------------------------ protocolo ------------------------------ */
test("niveles del test: 15 velocidades de 10 a 19 km/h y 91 tramos", () => {
  assert.equal(IR1_STAGES.length, 15);
  assert.deepEqual(
    IR1_STAGES.map((s) => s.level),
    [5, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
  );
  assert.deepEqual(IR1_STAGES.slice(0, 5).map((s) => [s.kmh, s.shuttles]), [
    [10, 1],
    [12, 1],
    [13, 2],
    [13.5, 3],
    [14, 4],
  ]);
  // a partir del nivel 14: 8 tramos y +0,5 km/h por nivel
  for (const s of IR1_STAGES.slice(5)) assert.equal(s.shuttles, 8);
  IR1_STAGES.slice(1).forEach((s, i) => assert.ok(s.kmh > IR1_STAGES[i].kmh));
  // la velocidad sigue la fórmula de los niveles: nivel = (km/h − 7,5) × 2 desde el nivel 9
  for (const s of IR1_STAGES.slice(1)) assert.equal(s.level, (s.kmh - 7.5) * 2);
  assert.equal(IR1_STAGES.reduce((n, s) => n + s.shuttles, 0), 91);
  assert.ok(Object.isFrozen(IR1_STAGES) && Object.isFrozen(IR1_STAGES[0]));
  assert.deepEqual({ ...IR1 }, { leg: 20, shuttle: 40, recovery: 10, countdown: 3, vo2Slope: 0.0084, vo2Base: 36.4 });
});

test("plan de tramos: tiempos de ida, giro, llegada y recuperación", () => {
  const plan = ir1Plan();
  assert.equal(plan.length, 91);
  assert.equal(ir1Plan(), plan, "se calcula una vez");
  const [a, b, c] = plan;
  // 40 m a 10 km/h = 14,4 s; giro a mitad (20 m)
  assert.deepEqual(
    { level: a.level, shuttle: a.shuttle, start: a.start, turn: a.turn, arrive: a.arrive, end: a.end, distance: a.distance },
    { level: 5, shuttle: 1, start: 0, turn: 7.2, arrive: 14.4, end: 24.4, distance: 40 },
  );
  // 40 m a 12 km/h = 12 s
  assert.equal(b.level, 9);
  close(b.start, 24.4);
  close(b.arrive - b.start, 12);
  close(b.turn - b.start, 6);
  assert.equal(c.level, 11);
  assert.equal(c.shuttle, 1);
  assert.equal(c.shuttles, 2);
  plan.forEach((s, i) => {
    assert.equal(s.index, i);
    assert.equal(s.distance, (i + 1) * 40);
    close(s.end - s.arrive, 10);
    if (i) close(s.start, plan[i - 1].end);
  });
  assert.equal(ir1MaxDistance(), 3640);
  close(ir1Duration(), plan.at(-1).arrive);
  assert.ok(ir1Duration() > 1714 && ir1Duration() < 1715, `duración ${ir1Duration()}`);
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan[0]));
});

test("secuencia de pitidos: salida, giro, llegada y fin de la recuperación", () => {
  const ev = ir1Events();
  assert.equal(ev.length, 1 + 91 + 91 + 90);
  assert.deepEqual(ev[0], { t: 0, type: "start", index: 0, level: 5, kmh: 10, shuttle: 1 });
  assert.deepEqual(ev.slice(1, 4).map((e) => [e.type, e.t]), [
    ["turn", 7.2],
    ["arrive", 14.4],
    ["recoveryEnd", 24.4],
  ]);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].t >= ev[i - 1].t, "en orden");
  const count = (type) => ev.filter((e) => e.type === type).length;
  assert.equal(count("start"), 1);
  assert.equal(count("turn"), 91);
  assert.equal(count("arrive"), 91);
  assert.equal(count("recoveryEnd"), 90);
  // cambio de nivel: 14 veces (15 niveles)
  const ups = ev.filter((e) => e.type === "recoveryEnd" && e.levelUp);
  assert.equal(ups.length, 14);
  assert.deepEqual(ups.slice(0, 3).map((e) => [e.level, e.kmh]), [
    [9, 12],
    [11, 13],
    [12, 13.5],
  ]);
  const firstArrive = ev.find((e) => e.type === "arrive");
  assert.equal(firstArrive.nextLevel, 9);
  assert.equal(firstArrive.nextKmh, 12);
  const sameLevel = ev.find((e) => e.type === "arrive" && e.level === 11 && !e.nextLevel);
  assert.ok(sameLevel, "llegada sin cambio de nivel");
  const last = ev.at(-1);
  assert.equal(last.type, "arrive");
  assert.equal(last.last, true);
  assert.equal(last.distance, 3640);
  assert.equal(ev.filter((e) => e.last).length, 1);
});

test("señales: cuenta atrás 3-2-1 y aviso de voz «Nivel N» tras la llegada", () => {
  const cues = ir1Cues();
  assert.deepEqual(cues.slice(0, 4).map((c) => [c.type, c.t, c.n]), [
    ["count", -3, 3],
    ["count", -2, 2],
    ["count", -1, 1],
    ["start", 0, undefined],
  ]);
  const says = cues.filter((c) => c.type === "say");
  assert.equal(says.length, 14);
  assert.equal(says[0].text, "Nivel 9");
  close(says[0].t, 14.4 + 2);
  assert.equal(says.at(-1).text, "Nivel 23");
  // la voz va antes del pitido de salida del nivel nuevo
  const up = cues.find((c) => c.type === "recoveryEnd" && c.levelUp);
  assert.ok(says[0].t < up.t);
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].t >= cues[i - 1].t);
  assert.equal(ir1Cues({ countdown: 5 }).filter((c) => c.type === "count").length, 5);
});

test("ir1At: fase, tramo y distancia en cada instante", () => {
  const cd = ir1At(-2);
  assert.equal(cd.phase, "countdown");
  assert.equal(cd.completed, 0);
  close(cd.remaining, 2);
  const out = ir1At(1);
  assert.equal(out.phase, "run");
  assert.equal(out.leg, "out");
  assert.equal(out.level, 5);
  close(out.progress, 1 / 14.4);
  close(out.remaining, 13.4);
  assert.equal(ir1At(8).leg, "back");
  const rec = ir1At(15);
  assert.equal(rec.phase, "recovery");
  assert.equal(rec.completed, 1);
  assert.equal(rec.distance, 40);
  close(rec.remaining, 9.4);
  assert.equal(rec.next.level, 9);
  const second = ir1At(25);
  assert.deepEqual([second.phase, second.level, second.kmh, second.shuttle, second.distance], ["run", 9, 12, 1, 40]);
  const end = ir1At(ir1Duration());
  assert.equal(end.phase, "done");
  assert.equal(end.distance, 3640);
  assert.equal(ir1At(99999).phase, "done");
  assert.equal(ir1At(NaN).phase, "countdown");
});

test("avisos: el primero cuenta, el segundo termina; margen de 1,5 s al empezar un tramo", () => {
  const plan = ir1Plan();
  // a 1 s del inicio del tramo 2, el aviso es del tramo 1 (llegó tarde)
  assert.equal(ir1WarningIndex(plan[1].start + 1), 0);
  assert.equal(ir1WarningIndex(plan[1].start + 2), 1);
  assert.equal(ir1WarningIndex(3), 0);
  assert.equal(ir1WarningIndex(plan[1].start + 1, 0), 1);
  let r = ir1Warn([], plan[5].arrive + 0.5);
  assert.deepEqual([r.status, r.index, r.warnings], ["first", 5, [5]]);
  r = ir1Warn(r.warnings, plan[5].end + 0.3); // doble toque al empezar el tramo siguiente
  assert.equal(r.status, "repeat");
  assert.deepEqual(r.warnings, [5]);
  r = ir1Warn(r.warnings, plan[9].arrive + 0.2);
  assert.deepEqual([r.status, r.index, r.warnings], ["out", 9, [5, 9]]);
  assert.equal(ir1Warn("basura", 3).status, "first");
});

test("resultado: distancia, nivel alcanzado y VO2máx estimado", () => {
  // segundo aviso en el tramo 10 (índice 9): cuentan los 9 anteriores (incluido el del primer aviso)
  const warn = ir1Outcome({ reason: "warnings", warnings: [5, 9] });
  assert.equal(warn.completed, 9);
  assert.equal(warn.distance, 360);
  assert.equal(warn.warnings, 2);
  // terminar a mano: solo tramos con la llegada ya pasada
  assert.equal(ir1Outcome({ reason: "stop", t: 14.3 }).distance, 0);
  assert.equal(ir1Outcome({ reason: "stop", t: 14.5 }).distance, 40);
  assert.equal(ir1Outcome({ reason: "stop", t: -1 }).distance, 0);
  const full = ir1Outcome({ reason: "complete" });
  assert.equal(full.distance, 3640);
  assert.equal(full.stage.label, "23.8");
  assert.equal(full.vo2, 67);
  const none = ir1Outcome({ reason: "stop", t: 3 });
  assert.equal(none.stage, null);
  assert.equal(none.vo2, null);
});

test("VO2máx = distancia × 0,0084 + 36,4 y nivel.tramo de una distancia", () => {
  assert.equal(ir1Vo2(1240), 46.8);
  assert.equal(ir1Vo2(40), 36.7);
  assert.equal(ir1Vo2(2000), 53.2);
  assert.equal(ir1Vo2(0), null);
  assert.equal(ir1Vo2(NaN), null);
  assert.deepEqual(ir1Stage(40), { level: 5, shuttle: 1, shuttles: 1, kmh: 10, label: "5.1" });
  assert.equal(ir1Stage(80).label, "9.1");
  assert.equal(ir1Stage(760).label, "14.8");
  assert.equal(ir1Stage(1240).label, "16.4");
  assert.equal(ir1Stage(1240).kmh, 15.5);
  assert.equal(ir1Stage(3640).label, "23.8");
  assert.equal(ir1Stage(1250), null);
  assert.equal(ir1Stage(3680), null);
  assert.equal(ir1Stage(0), null);
});

/* ------------------------------ cronómetro ------------------------------ */
test("cronómetro: décimas y centésimas sin redondear hacia arriba", () => {
  assert.equal(formatClock(4523), "4,52");
  assert.equal(formatClock(4529.9), "4,52");
  assert.equal(formatClock(62350), "1:02,35");
  assert.equal(formatClock(0), "0,00");
  assert.equal(formatClock(-5), "0,00");
  assert.equal(formatClock(NaN), "0,00");
  assert.deepEqual(clockParts(4523), { min: 0, sec: 4, cs: 52, secText: "4", csText: "52", text: "4,52" });
  assert.equal(clockParts(600000).text, "10:00,00");
  assert.equal(toHundredths(4.529), 4.52);
  assert.equal(toHundredths(4.53), 4.53);
  assert.equal(toHundredths(0.1 + 0.2), 0.3);
  assert.equal(toHundredths(-1), 0);
  assert.equal(toHundredths(Infinity), 0);
});

test("salida con pitido: retraso aleatorio acotado entre 1,5 y 4 s", () => {
  assert.deepEqual({ ...START_DELAY }, { min: 1.5, max: 4 });
  assert.equal(startDelay(() => 0), 1.5);
  assert.equal(startDelay(() => 1), 4);
  assert.equal(startDelay(() => 0.5), 2.75);
  assert.equal(startDelay(() => NaN), 2.75);
  assert.equal(startDelay(() => 7), 4);
  assert.equal(startDelay(() => -3), 1.5);
  assert.equal(startDelay(() => 0.5, { min: 2, max: 3 }), 2.5);
  for (let i = 0; i < 50; i++) {
    const d = startDelay();
    assert.ok(d >= 1.5 && d <= 4);
  }
  assert.deepEqual({ ...SPRINT_TESTS }, { 30: "sprint30", 10: "sprint" });
});

/* ------------------------------ validación ------------------------------ */
test("parseFieldEntry: metros del test intermitente (múltiplo de 40)", () => {
  for (const text of ["1240", " 1240 ", "1 240", "1.240"]) assert.deepEqual(parseFieldEntry({ test: "ir1", mark: text }), { ok: true, value: { test: "ir1", mark: 1240 } });
  assert.equal(parseFieldEntry({ test: "ir1", mark: "40" }).value.mark, 40);
  assert.equal(parseFieldEntry({ test: "ir1", mark: "3640" }).value.mark, 3640);
  for (const bad of ["1250", "0", "5040", "-40", "12,4", "1e3", "", "abc", "12.40"]) {
    const r = parseFieldEntry({ test: "ir1", mark: bad });
    assert.equal(r.ok, false, bad);
    assert.match(r.errors.mark, /múltiplo de 40/);
  }
});

test("parseFieldEntry: sprint de 30 m y pruebas antiguas con su validación", () => {
  assert.deepEqual(parseFieldEntry({ test: "sprint30", mark: "4,52" }), { ok: true, value: { test: "sprint30", mark: 4.52 } });
  assert.equal(parseFieldEntry({ test: "sprint30", mark: "4.5" }).value.mark, 4.5);
  for (const bad of ["2,9", "10,5", "4,523", "", "x"]) assert.equal(parseFieldEntry({ test: "sprint30", mark: bad }).ok, false, bad);
  assert.match(parseFieldEntry({ test: "sprint30", mark: "2" }).errors.mark, /sprint de 30 m/);
  assert.deepEqual(parseFieldEntry({ test: "sprint", mark: "1,85" }), { ok: true, value: { test: "sprint", mark: 1.85 } });
  assert.equal(parseFieldEntry({ test: "jump", mark: "230" }).value.mark, 230);
  assert.equal(parseFieldEntry({ test: "jump", mark: "20" }).ok, false);
  assert.deepEqual(parseFieldEntry({ test: "salto", mark: "1" }).errors, { test: "Elige una prueba." });
  assert.equal(parseFieldEntry(null).ok, false);
  assert.match(fieldHint("ir1"), /múltiplo de 40/);
  assert.match(fieldHint("sprint30"), /3 y 10 s/);
  assert.match(fieldHint("sprint"), /1 y 10 s/);
  assert.match(fieldHint("jump"), /cm/);
  assert.equal(fieldHint("nada"), "");
  assert.equal(FIELD_INPUT.ir1.step, 40);
});

test("estado: rangos por prueba sin invalidar marcas antiguas", () => {
  assert.deepEqual([...FIELD_TESTS], ["sprint", "jump", "sprint30", "ir1"]);
  assert.equal(FIELD_LIMITS.ir1.step, 40);
  assert.ok(validFieldTests({ "2026-12-01": { ir1: 1240 } }));
  assert.ok(validFieldTests({ "2026-12-01": { ir1: 40, sprint30: 4.52 }, "2026-11-01": { sprint: 1.9, jump: 240 } }));
  // marcas antiguas (rango amplio de siempre) siguen siendo válidas
  assert.ok(validFieldTests({ "2026-01-01": { sprint: 0.5, jump: 480 } }));
  assert.ok(validFieldTests({}));
  for (const bad of [
    { "2026-12-01": { ir1: 1250 } },
    { "2026-12-01": { ir1: 5040 } },
    { "2026-12-01": { ir1: 0 } },
    { "2026-12-01": { ir1: 1240.5 } },
    { "2026-12-01": { ir1: "1240" } },
    { "2026-12-01": { sprint30: 0.5 } },
    { "2026-12-01": { sprint30: 61 } },
    { "2026-12-01": { sprint: 0 } },
    { "2026-12-01": { yoyo: 1240 } },
    { "2026-13-01": { ir1: 1240 } },
    { "2026-12-01": [1240] },
  ])
    assert.equal(validFieldTests(bad), false, JSON.stringify(bad));
  assert.equal(validFieldMark("toString", 1), false);
  assert.equal(validFieldMark("ir1", 5000), true, "5000 = 125 × 40, el máximo");
  assert.equal(validFieldMark("ir1", 4980), false, "no es múltiplo de 40");
  assert.equal(validFieldMark("ir1", 5040), false, "fuera de rango");
});

test("saveFieldMark guarda, compara con las anteriores y se puede deshacer", () => {
  const state = {};
  const first = saveFieldMark(state, "2026-11-03", "ir1", 1080);
  assert.equal(first.ok, true);
  assert.equal(first.compare.first, true);
  assert.equal(first.compare.isBest, false);
  assert.deepEqual(state.fieldTests, { "2026-11-03": { ir1: 1080 } });
  first.undo();
  assert.deepEqual(state.fieldTests, {});

  saveFieldMark(state, "2026-11-03", "ir1", 1080);
  state.fieldTests["2026-12-01"] = { sprint30: 4.6 };
  const better = saveFieldMark(state, "2026-12-01", "ir1", 1240);
  assert.equal(better.compare.isBest, true);
  assert.equal(better.compare.improved, true);
  assert.equal(better.compare.delta, 160);
  assert.deepEqual(state.fieldTests["2026-12-01"], { sprint30: 4.6, ir1: 1240 });
  assert.equal(compareText("ir1", 1240, better.compare), "Mejor que tu marca anterior: +160 m frente a 1080 m (3 nov).");

  // misma fecha: sustituye la marca de ese día y no cuenta para el récord frente a sí misma
  const again = saveFieldMark(state, "2026-12-01", "ir1", 1200);
  assert.equal(again.compare.replaces, 1240);
  assert.equal(again.compare.isBest, true, "1200 sigue superando a 1080");
  again.undo();
  assert.equal(state.fieldTests["2026-12-01"].ir1, 1240);

  const invalid = saveFieldMark(state, "2026-12-02", "ir1", 1250);
  assert.equal(invalid.ok, false);
  assert.equal(state.fieldTests["2026-12-02"], undefined);
  assert.equal(saveFieldMark(state, "ayer", "ir1", 1240).ok, false);
  assert.equal(saveFieldMark(null, "2026-12-02", "ir1", 1240).ok, false);
});

test("compareText: primera marca, mejor, igual y peor (tiempos: menos es mejor)", () => {
  const state = { fieldTests: { "2026-11-10": { sprint30: 4.6 } } };
  assert.equal(compareText("sprint30", 4.5, fieldCompare({}, "sprint30", 4.5, "2026-12-01")), "Es tu primera marca en esta prueba.");
  assert.equal(compareText("sprint30", 4.5, fieldCompare(state, "sprint30", 4.5, "2026-12-01")), "Mejor que tu marca anterior: −0,10 s frente a 4,60 s (10 nov).");
  assert.equal(compareText("sprint30", 4.6, fieldCompare(state, "sprint30", 4.6, "2026-12-01")), "Igual que tu marca anterior: 4,60 s (10 nov).");
  assert.match(compareText("sprint30", 4.8, fieldCompare(state, "sprint30", 4.8, "2026-12-01")), /^Por debajo de tu marca anterior: \+0,20 s/);
  const onlySameDay = { fieldTests: { "2026-12-01": { ir1: 800 } } };
  assert.equal(compareText("ir1", 840, fieldCompare(onlySameDay, "ir1", 840, "2026-12-01")), "Sustituye la marca de ese día (800 m).");
  assert.equal(compareText("nada", 1, {}), "");
});

/* ------------------------------ series (insights) ------------------------------ */
test("insights: pruebas en orden, mejor marca según el sentido de cada prueba", () => {
  assert.deepEqual([...FIELD_ORDER], ["ir1", "sprint30", "sprint", "jump"]);
  assert.deepEqual(Object.keys(FIELD_TEST_INFO), ["sprint", "jump"], "compatibilidad con el formulario antiguo");
  assert.equal(FIELD_MARKS.ir1.name, "Test intermitente 2×20 m (nivel 1)");
  assert.equal(betterMark("sprint30", 4.4, 4.5), true);
  assert.equal(betterMark("ir1", 1200, 1240), false);
  assert.equal(betterMark("ir1", 1200, undefined), true);
  assert.equal(betterMark("ir1", NaN, 1), false);
  const state = {
    fieldTests: {
      "2026-10-01": { sprint30: 4.7, ir1: 1000 },
      "2026-11-01": { sprint30: 4.4, ir1: 1240 },
      "2026-12-01": { sprint30: 4.5, ir1: 1160 },
      "2027-01-01": { ir1: 2000 },
    },
  };
  const s = fieldStats(state, "sprint30", "2026-12-31");
  assert.equal(s.series.length, 3);
  assert.deepEqual(s.last, { date: "2026-12-01", value: 4.5 });
  assert.deepEqual(s.previous, { date: "2026-11-01", value: 4.4 });
  assert.deepEqual(s.best, { date: "2026-11-01", value: 4.4 });
  assert.deepEqual(fieldStats(state, "ir1", "2026-12-31").best, { date: "2026-11-01", value: 1240 });
  assert.equal(fieldSeries(state, "ir1").length, 4, "sin fecha final: todas");
  assert.deepEqual(fieldStats({}, "ir1", "2026-12-31"), { series: [], last: null, previous: null, best: null });
  assert.deepEqual(fieldSeries({ fieldTests: [1, 2] }, "ir1"), []);
  assert.deepEqual(fieldSeries({ fieldTests: "x" }, "ir1"), []);
  const marks = fieldMarksBetween(state, "2026-11-01", "2026-12-31");
  assert.deepEqual(
    marks.map((m) => [m.test, m.date, m.value, m.isBest, m.first]),
    [
      ["ir1", "2026-11-01", 1240, true, false],
      ["ir1", "2026-12-01", 1160, false, false],
      ["sprint30", "2026-11-01", 4.4, true, false],
      ["sprint30", "2026-12-01", 4.5, false, false],
    ],
  );
  assert.equal(fieldMarksBetween({ fieldTests: { "2026-11-01": { jump: 230 } } }, "2026-11-01", "2026-11-07")[0].first, true);
  assert.equal(fieldMarkText("sprint30", 4.5), "4,50 s");
  assert.equal(fieldMarkText("ir1", 1240), "1240 m");
  assert.match(fieldSummary("ir1", fieldSeries(state, "ir1", "2026-12-31")), /Test intermitente/);
  assert.match(fieldSummary("desconocida", []), /sin marcas/);
});
