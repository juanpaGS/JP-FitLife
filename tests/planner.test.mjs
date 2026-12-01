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
