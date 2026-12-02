import test from "node:test";
import assert from "node:assert/strict";
import { dayType, monday, shift, weekday } from "../planner.js";
const week = "2026-11-30";
const setup = () => ({
  profile: { gymDays: [0, 1, 3, 4], footballDays: [2] },
  matches: {},
});
test("el día de partido recalcula víspera y recuperación entre semanas", () => {
  const s = setup();
  s.matches[week] = 6;
  assert.equal(dayType(s, "2026-12-06"), "match");
  assert.equal(dayType(s, "2026-12-07"), "recovery");
  s.matches[week] = 5;
  assert.equal(dayType(s, "2026-12-04"), "activation");
  assert.equal(dayType(s, "2026-12-06"), "recovery");
});
test("prioriza el equipo y modera la fuerza antes de fútbol", () => {
  const s = setup();
  assert.equal(dayType(s, "2026-12-02"), "football");
  assert.equal(dayType(s, "2026-12-01"), "core");
  assert.equal(dayType(s, "2026-11-30"), "strength");
  s.profile.gymDays = [];
  assert.equal(dayType(s, "2026-11-30"), "rest");
});
test("calendario local al cambiar de año y horario", () => {
  assert.equal(monday("2027-01-01"), "2026-12-28");
  assert.equal(shift("2026-03-28", 2), "2026-03-30");
  assert.equal(weekday("2026-10-25"), 6);
});

/* ---------- espaciado de fuerza entre semanas ---------- */
import { actualDay, sessions } from "../planner.js";
const mk = (gymDays, footballDays = [], matches = {}) => ({
  profile: { gymDays, footballDays },
  matches,
});
const range = (from, count) => Array.from({ length: count }, (_, i) => shift(from, i));
const types = (s, from, count) => range(from, count).map((d) => dayType(s, d));

test("fuerza el domingo no vuelve a caer el lunes (cruce de semana)", () => {
  // Sábado con el equipo, gimnasio domingo y lunes.
  const s = mk([6, 0], [5]);
  assert.equal(dayType(s, "2026-11-29"), "strength"); // domingo
  assert.equal(dayType(s, "2026-11-30"), "core"); // lunes: se respeta el espaciado
  assert.equal(dayType(s, "2026-12-06"), "strength"); // domingo siguiente
  assert.equal(dayType(s, "2026-12-07"), "core");
});

test("cruce de mes y de año: sin fuerza en días seguidos y como mucho 2 por semana", () => {
  const s = mk([0, 1, 2, 3, 4, 5, 6]);
  for (const start of ["2026-11-23", "2026-12-21", "2027-02-22", "2028-02-21"]) {
    const list = types(s, start, 28);
    list.forEach((t, i) => {
      if (t === "strength") assert.notEqual(list[i + 1], "strength", `${start} +${i}`);
    });
    for (let w = 0; w < 4; w++)
      assert.ok(list.slice(w * 7, w * 7 + 7).filter((t) => t === "strength").length <= 2);
  }
  // Fin de año: lunes 28 dic 2026 a domingo 3 ene 2027.
  const wk = types(s, "2026-12-28", 14);
  assert.deepEqual(wk.slice(0, 7), ["strength", "core", "strength", "core", "core", "core", "core"]);
});

test("el espaciado cruza la semana con gimnasio sábado y domingo", () => {
  // Fútbol el lunes y el miércoles: fuerza el sábado, core el domingo.
  const sat = mk([5, 6], [0, 2]);
  assert.deepEqual(types(sat, "2026-12-05", 2), ["strength", "core"]);
  // Sin fútbol el lunes siguiente, el sábado está bloqueado por el equipo del domingo.
  const sun = mk([5, 6, 0], [6]);
  assert.equal(dayType(sun, "2026-12-06"), "football");
  assert.equal(dayType(sun, "2026-12-07"), "strength");
  // Sábado de fuerza + domingo de gimnasio: el lunes puede volver a entrenar fuerza.
  const both = mk([5, 6, 0]);
  assert.deepEqual(types(both, "2026-12-05", 3), ["strength", "core", "strength"]);
});

test("partido sábado o domingo: víspera, recuperación y espaciado", () => {
  const sat = mk([0, 1, 3, 4, 5, 6], [2], { "2026-11-30": 5 });
  assert.equal(dayType(sat, "2026-12-04"), "activation");
  assert.equal(dayType(sat, "2026-12-05"), "match");
  assert.equal(dayType(sat, "2026-12-06"), "recovery");
  assert.equal(dayType(sat, "2026-12-03"), "core"); // dos días antes del partido no hay fuerza
  assert.equal(dayType(sat, "2026-12-07"), "strength"); // el domingo fue recuperación, no fuerza
  const sun = mk([0, 1, 3, 4, 5, 6], [2], { "2026-11-30": 6 });
  assert.equal(dayType(sun, "2026-12-05"), "activation");
  assert.equal(dayType(sun, "2026-12-06"), "match");
  assert.equal(dayType(sun, "2026-12-07"), "recovery");
  assert.equal(dayType(sun, "2026-12-04"), "core");
  // Partido el lunes: el domingo anterior es la víspera y el sábado no tiene fuerza.
  const mon = mk([0, 1, 5, 6], [], { "2026-12-07": 0 });
  assert.equal(dayType(mon, "2026-12-05"), "core");
  assert.equal(dayType(mon, "2026-12-06"), "activation");
  assert.equal(dayType(mon, "2026-12-07"), "match");
});

test("invariantes del calendario con todas las combinaciones de gimnasio", () => {
  const weeks = 12;
  const start = "2026-12-14"; // cruza el cambio de año
  for (const football of [[], [2], [1, 3]]) {
    for (const match of [-1, 0, 2, 5, 6]) {
      for (let mask = 0; mask < 128; mask++) {
        const gymDays = [0, 1, 2, 3, 4, 5, 6].filter((i) => mask & (1 << i));
        const matches = match < 0 ? {} : { "2026-12-28": match, "2027-01-04": match };
        const s = mk(gymDays, football, matches);
        const list = types(s, start, weeks * 7);
        list.forEach((t, i) => {
          const d = shift(start, i);
          const w = weekday(d);
          if (t === "strength") {
            assert.ok(gymDays.includes(w), `${d} fuerza sin gimnasio`);
            assert.ok(!football.includes(w));
            assert.notEqual(list[i + 1], "strength", `${d}: fuerza en días seguidos`);
            assert.ok(!football.includes((w + 1) % 7), `${d}: fuerza antes del equipo`);
            assert.notEqual(dayType(s, shift(d, 2)), "match");
            assert.notEqual(dayType(s, shift(d, 1)), "match");
          }
          if (t === "match") {
            assert.ok(["football", "recovery"].includes(dayType(s, shift(d, 1))));
            assert.ok(["football", "activation", "rest"].includes(dayType(s, shift(d, -1))));
          }
        });
        for (let w = 0; w < weeks; w++) {
          const n = list.slice(w * 7, w * 7 + 7).filter((t) => t === "strength").length;
          assert.ok(n <= 2, `semana ${w}: ${n} sesiones de fuerza`);
        }
      }
    }
  }
});

test("el resultado depende solo de la fecha, no del orden de las consultas", async () => {
  const s = mk([0, 1, 2, 6], [], { "2027-01-04": 3 });
  const a = await import("../planner.js?orden=a");
  const b = await import("../planner.js?orden=b");
  const dates = range("2026-12-01", 90);
  const forward = dates.map((d) => a.dayType(s, d));
  const backward = dates.slice().reverse().map((d) => b.dayType(s, d)).reverse();
  assert.deepEqual(forward, backward);
  // Consultar una fecha lejana primero no cambia el pasado.
  const c = await import("../planner.js?orden=c");
  c.dayType(s, "2040-06-15");
  assert.deepEqual(dates.map((d) => c.dayType(s, d)), forward);
});

test("la caché se invalida al cambiar el calendario y tolera datos incompletos", () => {
  const s = mk([0, 2]);
  assert.equal(dayType(s, "2026-11-30"), "strength");
  s.profile.gymDays = [1];
  assert.equal(dayType(s, "2026-11-30"), "rest");
  s.matches["2026-11-30"] = 0;
  assert.equal(dayType(s, "2026-11-30"), "match");
  assert.equal(dayType({ profile: {}, matches: null }, "2026-11-30"), "rest");
  assert.equal(dayType(s, "no-es-fecha"), "rest");
});

test("el registro con series fija el tipo de sesión del día", () => {
  const s = mk([0, 1, 3, 4], [2]);
  s.training = { logs: { "2026-12-03": { day: "core", exercises: {} } } };
  const sets = { n: 3 };
  const count = (date, day) => (date === "2026-12-03" && day === "core" ? sets.n : 0);
  assert.equal(dayType(s, "2026-12-03"), "strength");
  assert.equal(actualDay(s, "2026-12-03", count), "core");
  sets.n = 0; // sin series completadas manda el plan
  assert.equal(actualDay(s, "2026-12-03", count), "strength");
  s.training.logs["2026-12-03"].day = "inventado";
  sets.n = 5;
  assert.equal(actualDay(s, "2026-12-03", count), "strength");
  s.training.logs["2026-12-03"].day = "__proto__";
  assert.equal(actualDay(s, "2026-12-03", count), "strength");
  s.training.logs["2026-12-03"].day = "core";
  assert.equal(actualDay(s, "2026-12-03", () => { throw new Error("x"); }), "strength");
  assert.equal(actualDay(s, "2026-12-03"), "strength");
  assert.ok(Object.keys(sessions).includes(actualDay(s, "2026-12-02", count)));
});
