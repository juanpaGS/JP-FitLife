// Fútbol (interfaz): HTML de la ficha, de las tarjetas de Mi panel y de Progreso, textos de
// confirmación e iconos. Todo se genera como texto: no hace falta navegador.
import test from "node:test";
import assert from "node:assert/strict";
import { fbIcon, footballCards, loadCard, matchDayCard, savedMessage, sessionFormHTML, shownPct } from "../football-ui.js";
import { dayType, shift } from "../planner.js";
import { PAIN_ZONES } from "../football.js";

const AT = "2026-12-01T20:00:00.000Z";
const MON = "2026-11-30";
const THU = "2026-12-03";
const SAT = "2026-12-05";
const base = (extra = {}) => ({
  version: 1,
  profile: { name: "", weight: 70, height: 175, birth: "", gymDays: [0, 1, 3, 4], footballDays: [2] },
  matches: { [MON]: 5 }, // partido el sábado
  ...extra,
});
const appFor = (state, date = THU, today = THU) => ({ state, date, today, dayFor: (d) => dayType(state, d) });
const count = (html, re) => (html.match(re) || []).length;

test("sessionFormHTML: ficha nueva de partido con escalas, chips y campos de partido visibles", () => {
  const html = sessionFormHTML({ date: THU, kind: "match", position: "lateral" });
  assert.match(html, /name="kind" value="match" checked/);
  assert.equal(count(html, /name="rpe" value="\d+"/g), 10);
  assert.equal(count(html, /name="feel" value="\d+"/g), 5);
  assert.equal(count(html, /name="pain" value=/g), Object.keys(PAIN_ZONES).length);
  assert.match(html, /<option value="lateral" selected>/);
  assert.match(html, /<div class="fb-match-only" >/);
  assert.match(html, /Minutos jugados/);
  assert.match(html, /1 = muy suave/);
  assert.match(html, /10 = máximo/);
  assert.match(html, /0 de 300 caracteres/);
  // cada campo de texto tiene su etiqueta
  for (const id of ["fb-minutes", "fb-position", "fb-goalsFor", "fb-goalsAgainst", "fb-goals", "fb-assists", "fb-notes"])
    assert.match(html, new RegExp(`<label for="${id}">`), id);
});

test("sessionFormHTML: edición de un entreno con valores guardados y texto escapado", () => {
  const s = { kind: "team", minutes: 75, rpe: 6, feel: 4, pain: ["rodilla"], notes: '<img src=x onerror="alert(1)">', updatedAt: AT };
  const html = sessionFormHTML({ date: THU, s, kind: "match" });
  assert.match(html, /name="kind" value="team" checked/);
  assert.match(html, /<div class="fb-match-only" hidden>/);
  assert.match(html, /Minutos de entreno/);
  assert.match(html, /id="fb-minutes" name="minutes"[^>]*value="75"/);
  assert.match(html, /name="rpe" value="6" checked/);
  assert.match(html, /name="feel" value="4" checked/);
  assert.match(html, /name="pain" value="rodilla" checked/);
  assert.match(html, /6 de 10 · Exigente/);
  assert.ok(!html.includes("<img"), "las notas se escapan");
  assert.match(html, /&lt;img/);
});

test("savedMessage resume lo guardado y avisa del récord", () => {
  assert.equal(
    savedMessage({ kind: "match", minutes: 90, rpe: 7, goalsFor: 2, goalsAgainst: 1 }, { record: true }),
    "Partido guardado: victoria 2–1, 90 min, carga 630 UA. ¡Tu récord de minutos en un partido!",
  );
  assert.equal(savedMessage({ kind: "team", minutes: 60, rpe: 5 }), "Entreno guardado: 60 min, carga 300 UA.");
});

test("shownPct parte de 0 y fbIcon devuelve SVG decorativos", () => {
  assert.equal(shownPct("fb-nunca-visto"), 0);
  for (const name of ["ball", "stopwatch", "gauge", "cone", "edit", "plus"]) {
    const svg = fbIcon(name, 20);
    assert.match(svg, /^<svg[^>]*aria-hidden="true"/, name);
  }
});

test("matchDayCard: invitación el día de partido y del entreno con el equipo; nada en días normales", () => {
  const state = base();
  assert.match(matchDayCard(appFor(state, SAT, SAT)), /¿Cómo fue el partido\?/);
  assert.match(matchDayCard(appFor(state, "2026-12-02", "2026-12-02")), /Anota el entreno con el equipo/);
  assert.equal(matchDayCard(appFor(state, MON, THU)), "");
  // día de partido futuro: sin botón de anotar
  const future = matchDayCard(appFor(state, SAT, THU));
  assert.match(future, /Día de partido/);
  assert.ok(!future.includes("data-fb-open"));
});

test("matchDayCard: resumen con resultado, datos y botón Editar", () => {
  const s = { kind: "match", minutes: 80, rpe: 8, goalsFor: 3, goalsAgainst: 1, goals: 1, position: "delantero", feel: 4, pain: ["isquios"], notes: "<b>", updatedAt: AT };
  const html = matchDayCard(appFor(base({ football: { sessions: { [SAT]: s } } }), SAT, SAT));
  assert.match(html, /Partido de hoy/);
  assert.match(html, /fb-result fb-res-win/);
  assert.match(html, /3–1/);
  assert.match(html, /640 UA/);
  assert.match(html, /Delantero · 1 gol/);
  assert.match(html, /Isquiotibiales/);
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /data-fb-open="2026-12-05"[^>]*>.*Editar el partido/);
});

test("loadCard: estado vacío sin datos y medidor con texto alternativo con datos", () => {
  assert.match(loadCard(appFor(base())), /Aún no hay carga registrada/);

  const sessions = {};
  for (let k = 1; k <= 4; k++) sessions[shift(MON, -7 * k)] = { kind: "team", minutes: 60, rpe: 5, updatedAt: AT };
  sessions[MON] = { kind: "team", minutes: 90, rpe: 6, updatedAt: AT };
  const state = base({
    football: { sessions },
    training: { logs: { [shift(MON, 1)]: { day: "strength", exercises: { a: { sets: [{ weight: 40, reps: 8 }] } } } } },
  });
  const html = loadCard(appFor(state));
  assert.match(html, /data-zone-to="spike"/); // 540 / 300 = 1,8
  assert.match(html, /Subida brusca/);
  assert.match(html, /role="img" aria-label="Carga por día de la semana del [^"]*lunes, 540 UA de entreno con el equipo; martes, sin carga \(gimnasio sin esfuerzo anotado\)/);
  assert.match(html, /Total de la semana: 540 UA\./);
  assert.match(html, /Ver los datos en una tabla/);
  assert.match(html, /Sin esfuerzo/);
  assert.match(html, /no tiene el esfuerzo anotado/);
  assert.match(html, /no un diagnóstico/);
  assert.equal(count(html, /class="fb-col/g), 7);
  assert.match(html, /Media de las 4 semanas anteriores: 300 UA/);
});

test("loadCard: sin semanas suficientes lo dice en lugar de inventar una zona", () => {
  const state = base({ football: { sessions: { [MON]: { kind: "team", minutes: 60, rpe: 5, updatedAt: AT } } } });
  const html = loadCard(appFor(state));
  assert.match(html, /data-zone-to="none"/);
  assert.match(html, /Faltan semanas para comparar/);
  assert.match(html, /Semanas anteriores con registros: 0 de 4/);
});

test("footballCards: temporada con últimos partidos editables y gráfico de 8 semanas", () => {
  const sessions = {
    "2026-11-21": { kind: "match", minutes: 90, rpe: 7, goalsFor: 2, goalsAgainst: 2, feel: 3, updatedAt: AT },
    "2026-11-28": { kind: "match", minutes: 70, rpe: 8, goalsFor: 1, goalsAgainst: 0, goals: 1, updatedAt: AT },
  };
  const built = new Map();
  const slot = (id, build) => {
    built.set(id, build);
    return `<div data-slot="${id}"></div>`;
  };
  const html = footballCards(appFor(base({ football: { sessions } })), slot);
  assert.match(html, /Temporada 2026\/27/);
  assert.match(html, /data-count="fb-k-matches" data-to="2"/);
  assert.match(html, /data-count="fb-k-minutes" data-to="160"/);
  assert.match(html, /1 victoria<\/b> · 1 empate · 0 derrotas/);
  assert.equal(count(html, /class="fb-match fx-press" data-fb-open=/g), 2);
  assert.match(html, /aria-label="Editar el partido del [^"]*: victoria 1–0, 70 min, 1 gol"/);
  assert.ok(built.has("fb-weeks"));
  const svg = built.get("fb-weeks")(320, 180, {});
  assert.match(svg, /<svg/);
  assert.match(html, /Carga semanal de las últimas 8 semanas: 2 semanas con registros/);
});

test("footballCards: temporada vacía invita a anotar", () => {
  const html = footballCards(appFor(base()), (id) => `<div data-slot="${id}"></div>`);
  assert.match(html, /Aún no hay partidos esta temporada/);
  assert.match(html, /Todavía no hay carga registrada/);
});
