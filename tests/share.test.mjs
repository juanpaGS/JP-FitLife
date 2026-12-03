// «Tu semana»: resumen semanal para compartir (lógica pura y defensiva, sin navegador).
import test from "node:test";
import assert from "node:assert/strict";
import {
  SHARE_SIZE,
  checkinWeek,
  footballWeek,
  nutritionWeek,
  shareAltText,
  shareCardHTML,
  shareFileName,
  shareLayout,
  shareTiles,
  shareTitle,
  weekLabel,
  weekSummary,
  weightWeek,
} from "../share.js";

const WEEK = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
const gym = (items) => ({ trainingWeeks: () => items });
const food = (items) => ({ nutritionHistory: () => items });
const day = (date, logged, kcal, protein, targets = { kcal: 2600, protein: 140 }) => ({ date, logged, kcal, protein, carbs: 0, fat: 0, targets });
const plan = { "2026-11-30": "strength", "2026-12-01": "core", "2026-12-02": "football", "2026-12-03": "strength", "2026-12-04": "activation", "2026-12-05": "match" };
const dayFor = (d) => plan[d] || "rest";

function fullState() {
  return {
    profile: { name: "Ana Pérez", weight: 70, height: 175, birth: "", gymDays: [0, 1, 3], footballDays: [2] },
    fieldTests: { "2026-11-02": { ir1: 1080, sprint30: 4.6 }, "2026-12-01": { ir1: 1240 }, "2026-12-02": { sprint30: 4.7 } },
    body: { weights: { "2026-11-27": 71.2, "2026-12-01": 70.9, "2026-12-03": 70.6 } },
    checkins: {
      "2026-11-30": { sleepHours: 7.5, energy: 4, soreness: 2 },
      "2026-12-01": { sleepHours: 8, energy: 3, soreness: 2 },
      "2026-11-29": { sleepHours: 2, energy: 1, soreness: 5 }, // semana anterior
    },
    football: {
      sessions: {
        "2026-12-02": { kind: "team", minutes: 90, rpe: 6 },
        "2026-12-05": { kind: "match", minutes: 75, rpe: 8, goals: 1, assists: 1, goalsFor: 2, goalsAgainst: 1 },
        "2026-12-07": { kind: "match", minutes: 90 }, // semana siguiente
      },
    },
  };
}
const fullSummary = () =>
  weekSummary({
    state: fullState(),
    date: "2026-12-03",
    gym: gym([{ weekStart: "2026-11-30", sets: 42, exercises: 12, sessions: 3, volumeKg: 8420.5 }]),
    food: food(WEEK.map((d, i) => day(d, i < 4, 2500, i < 3 ? 140 : 100))),
    ctx: {},
    dayFor,
  });

test("la semana va de lunes a domingo de la fecha elegida", () => {
  const s = fullSummary();
  assert.equal(s.start, "2026-11-30");
  assert.equal(s.end, "2026-12-06");
  assert.equal(weekSummary({ date: "2026-11-30" }).start, "2026-11-30");
  assert.equal(weekSummary({ date: "2026-12-06" }).start, "2026-11-30");
  assert.equal(weekSummary({ date: "2026-12-07" }).start, "2026-12-07");
  assert.equal(weekLabel("2026-11-30", "2026-12-06", 2026), "30 nov – 6 dic");
  assert.equal(weekLabel("2025-12-29", "2026-01-04", 2026), "29 dic 2025 – 4 ene 2026");
  assert.equal(weekLabel("2025-11-03", "2025-11-09", 2026), "3 nov – 9 nov 2025");
});

test("resumen completo: gimnasio, fútbol, descanso, alimentación, peso y marcas", () => {
  const s = fullSummary();
  assert.deepEqual(s.training, { available: true, sessions: 3, planned: 4, goal: 4, sets: 42, volumeKg: 8421 });
  assert.deepEqual(s.football, { minutes: 165, matches: 1, team: 1, goals: 1, assists: 1, wins: 1, draws: 0, losses: 0, rpe: 7 });
  assert.deepEqual(s.checkins, { count: 2, sleep: 7.8, energy: 3.5 });
  assert.deepEqual(s.nutrition, { loggedDays: 4, proteinDays: 4, proteinHit: 3, kcalDays: 4, kcalHit: 4, avgProtein: 130, avgKcal: 2500 });
  assert.deepEqual(s.weight, { kg: 70.6, date: "2026-12-03", delta: -0.6, from: "2026-11-27" });
  assert.deepEqual(
    s.marks.map((m) => [m.test, m.value, m.isBest]),
    [
      ["ir1", 1240, true],
      ["sprint30", 4.7, false],
    ],
  );
  assert.equal(s.name, "Ana Pérez");
});

test("sin datos ni módulos: resumen vacío, sin errores", () => {
  for (const state of [undefined, null, {}, { football: [], checkins: "x", body: 3, fieldTests: [] }]) {
    const s = weekSummary({ state, date: "2026-12-03" });
    assert.equal(s.training.available, false);
    assert.equal(s.training.sessions, 0);
    assert.equal(s.football, null);
    assert.equal(s.checkins, null);
    assert.equal(s.nutrition, null);
    assert.equal(s.weight, null);
    assert.deepEqual(s.marks, []);
    assert.equal(s.name, "");
    assert.deepEqual(shareTiles(s), []);
  }
  // módulos que fallan o devuelven otra cosa
  const broken = weekSummary({
    state: {},
    date: "2026-12-03",
    gym: { trainingWeeks: () => ({ nope: 1 }) },
    food: {
      nutritionHistory: () => {
        throw new Error("x");
      },
    },
    dayFor: () => {
      throw new Error("y");
    },
  });
  assert.equal(broken.training.available, false);
  assert.equal(broken.training.planned, 0);
  assert.equal(broken.nutrition, null);
  // fecha inválida: usa la semana actual
  assert.match(weekSummary({ date: "mañana" }).start, /^\d{4}-\d{2}-\d{2}$/);
});

test("fútbol: lectura defensiva de state.football.sessions", () => {
  assert.equal(footballWeek(undefined, WEEK[0], WEEK[6]), null);
  assert.equal(footballWeek({ sessions: [] }, WEEK[0], WEEK[6]), null);
  assert.equal(footballWeek({ sessions: { "2026-12-01": { kind: "otro", minutes: 90 } } }, WEEK[0], WEEK[6]), null);
  const f = footballWeek(
    {
      sessions: {
        "2026-12-01": { kind: "match", minutes: 90, goalsFor: 0, goalsAgainst: 0, goals: "3", rpe: 11 },
        "2026-12-02": [
          { kind: "team", minutes: 60 },
          { kind: "match", minutes: -5, goalsFor: 1, goalsAgainst: 3, goals: 2, assists: 99 },
        ],
        "2026-12-03": { kind: "team", minutes: 900 },
        "fecha-mala": { kind: "match", minutes: 90 },
        "2026-12-08": { kind: "match", minutes: 90 },
        "2026-12-04": null,
      },
    },
    WEEK[0],
    WEEK[6],
  );
  assert.deepEqual(f, { minutes: 150, matches: 2, team: 2, goals: 2, assists: 0, wins: 0, draws: 1, losses: 1, rpe: null });
});

test("check-ins: sueño y energía medios de la semana", () => {
  assert.equal(checkinWeek(undefined, WEEK), null);
  assert.equal(checkinWeek({}, WEEK), null);
  assert.deepEqual(checkinWeek({ "2026-11-30": { sleepHours: 7 }, "2026-12-01": { sleepHours: 6, energy: 9 } }, WEEK), { count: 2, sleep: 6.5, energy: null });
  assert.deepEqual(checkinWeek({ "2026-11-30": { sleepHours: 20, energy: 3 }, "2026-12-01": { sleepHours: "8", energy: 3 } }, WEEK), null);
});

test("alimentación: proteína al 90 % del objetivo y kcal a ±10 %", () => {
  assert.equal(nutritionWeek([]), null);
  assert.equal(nutritionWeek("x"), null);
  assert.equal(nutritionWeek([day("2026-12-01", false, 0, 0)]), null);
  const n = nutritionWeek([
    day("2026-11-30", true, 2340, 126), // 90 % justo: cuenta; kcal −10 %: cuenta
    day("2026-12-01", true, 2339, 125.9), // no llega
    day("2026-12-02", true, 2860, 200), // +10 %: cuenta
    day("2026-12-03", true, 2861, 140), // se pasa
    day("2026-12-04", true, 2000, 90, {}), // sin objetivos: solo media
  ]);
  assert.deepEqual(n, { loggedDays: 5, proteinDays: 4, proteinHit: 3, kcalDays: 4, kcalHit: 2, avgProtein: 136, avgKcal: 2480 });
});

test("peso: cambio frente al último pesaje anterior (máximo 2 semanas) o al primero de la semana", () => {
  assert.equal(weightWeek([], WEEK[0], WEEK[6]), null);
  assert.equal(weightWeek([{ date: "2026-11-20", kg: 70 }], WEEK[0], WEEK[6]), null);
  assert.deepEqual(weightWeek([{ date: "2026-12-02", kg: 70 }], WEEK[0], WEEK[6]), { kg: 70, date: "2026-12-02", delta: null, from: null });
  const recent = [
    { date: "2026-11-25", kg: 71 },
    { date: "2026-12-01", kg: 70.4 },
    { date: "2026-12-04", kg: 70.2 },
  ];
  assert.deepEqual(weightWeek(recent, WEEK[0], WEEK[6]), { kg: 70.2, date: "2026-12-04", delta: -0.8, from: "2026-11-25" });
  const old = [{ date: "2026-10-01", kg: 75 }, ...recent.slice(1)];
  assert.deepEqual(weightWeek(old, WEEK[0], WEEK[6]), { kg: 70.2, date: "2026-12-04", delta: -0.2, from: "2026-12-01" });
  assert.equal(weightWeek([{ date: "x", kg: 1 }, null, { date: "2026-12-01", kg: "70" }], WEEK[0], WEEK[6]), null);
});

test("cifras de la imagen: en orden, como mucho 6 y con texto para lectores de pantalla", () => {
  const tiles = shareTiles(fullSummary());
  assert.deepEqual(
    tiles.map((t) => [t.key, t.value, t.unit]),
    [
      ["gym", "3/4", "sesiones"],
      ["football", "165", "min"],
      ["sleep", "7,8", "h"],
      ["protein", "3/4", "días"],
      ["weight", "−0,6", "kg"],
      ["marks", "1", ""],
    ],
  );
  assert.equal(tiles[5].label, "Récord de campo");
  assert.equal(tiles[5].sub, "Test intermitente 1240 m");
  assert.equal(tiles[0].sub, "42 series · 8421 kg movidos");
  assert.match(tiles[1].sub, /1 partido · 1 entreno · 1 gol · 1 asistencia · 1V 0E 0D/);
  for (const t of tiles) {
    assert.ok(t.label && t.spoken, t.key);
    assert.doesNotMatch(t.spoken + t.sub + t.value, /undefined|NaN|null/);
  }
  // gimnasio sin sesiones previstas ni hechas (módulo disponible): se muestra igualmente
  const idle = shareTiles({ training: { available: true, sessions: 0, planned: 0, goal: 0, sets: 0, volumeKg: 0 }, marks: [] });
  assert.deepEqual([idle[0].label, idle[0].value, idle[0].unit], ["Gimnasio", "0", "sesiones"]);
  assert.match(idle[0].sub, /Sin series/);
  // solo comidas sin objetivos
  const meals = shareTiles({ nutrition: { loggedDays: 1, proteinDays: 0, proteinHit: 0, kcalDays: 0, kcalHit: 0, avgProtein: 90, avgKcal: 2100 } });
  assert.deepEqual([meals[0].label, meals[0].value, meals[0].unit], ["Comidas registradas", "1", "día"]);
  // marcas sin récord
  const marks = shareTiles({ marks: [{ test: "sprint30", date: "2026-12-01", value: 4.7, isBest: false, first: true }] });
  assert.deepEqual([marks[0].label, marks[0].sub], ["Marca de campo", "Sprint 30 m 4,70 s"]);
  assert.deepEqual(shareTiles(null), []);
});

test("el nombre solo aparece si se elige incluirlo", () => {
  const s = fullSummary();
  const alt = shareAltText(s);
  assert.doesNotMatch(alt, /Ana/);
  assert.match(alt, /^Resumen semanal en FitLife, semana del 30 nov – 6 dic\./);
  assert.match(alt, /Gimnasio: 3 de 4 sesiones previstas, 42 series y 8421 kilos de volumen/);
  assert.match(alt, /Peso: bajada de 0,6 kilos/);
  assert.match(shareAltText(s, { includeName: true }), /^Resumen semanal de Ana Pérez en FitLife/);
  assert.doesNotMatch(shareAltText({ ...s, name: "" }, { includeName: true }), / de  en/);
  assert.doesNotMatch(shareCardHTML(s), /Ana/);
  assert.doesNotMatch(shareFileName(s) + shareTitle(s), /Ana/);
  assert.equal(shareFileName(s), "fitlife-semana-2026-11-30.png");
  assert.match(shareAltText(weekSummary({ date: "2026-12-03" })), /Aún no hay registros esta semana/);
  // el nombre se recorta y no admite otra cosa que texto
  assert.equal(weekSummary({ state: { profile: { name: "  Luis  " } }, date: "2026-12-03" }).name, "Luis");
  assert.equal(weekSummary({ state: { profile: { name: 42 } }, date: "2026-12-03" }).name, "");
});

test("tarjeta «Tu semana»: escapa el texto y lleva el botón de compartir", () => {
  const s = fullSummary();
  const html = shareCardHTML(s);
  assert.match(html, /id="share-week"/);
  assert.match(html, /data-share-week/);
  assert.match(html, /aria-labelledby="share-title"/);
  assert.equal((html.match(/<li /g) || []).length, 4, "la tarjeta enseña 4 cifras");
  const evil = shareCardHTML({ ...s, label: "<img src=x onerror=alert(1)>" });
  assert.doesNotMatch(evil, /<img/);
  assert.match(shareCardHTML(weekSummary({ date: "2026-12-03" })), /Aún no hay registros/);
});

test("reparto de la imagen 1080×1350: sin solapes y dentro del lienzo", () => {
  assert.deepEqual(shareLayout(0), []);
  assert.deepEqual(shareLayout(-3), []);
  assert.equal(shareLayout(9).length, 6);
  for (let n = 1; n <= 6; n++) {
    const rects = shareLayout(n);
    assert.equal(rects.length, n);
    for (const r of rects) {
      assert.ok(r.x >= SHARE_SIZE.pad && r.x + r.w <= SHARE_SIZE.width - SHARE_SIZE.pad + 1e-9, `n=${n} horizontal`);
      assert.ok(r.y >= SHARE_SIZE.top && r.y + r.h <= SHARE_SIZE.bottom + 1e-9, `n=${n} vertical`);
      assert.ok(r.h >= 200, "altura suficiente para la cifra");
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = rects[i];
        const b = rects[j];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        assert.ok(apart, `n=${n}: ${i} y ${j} se solapan`);
      }
    if (n % 2) assert.equal(rects.at(-1).w, SHARE_SIZE.width - SHARE_SIZE.pad * 2, "la última ocupa todo el ancho");
  }
});
