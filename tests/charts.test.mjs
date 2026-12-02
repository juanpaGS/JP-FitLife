import test from "node:test";
import assert from "node:assert/strict";
import { barChart, chartWithTable, dataTable, labelIndexes, lineChart, niceScale } from "../charts.js";
import {
  FIELD_TEST_INFO,
  fieldSeries,
  fieldSummary,
  kindLabel,
  nutritionDays,
  nutritionSummaryText,
  personalRecords,
  trainingWeeks,
  volumeSummary,
} from "../insights.js";

const fmt = (v) => String(v).replace(".", ",");
const noBad = (svg) => {
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  return svg;
};

test("niceScale produce marcas redondas que cubren los datos", () => {
  const s = niceScale(70.2, 71.0, 3);
  assert.ok(s.min <= 70.2 && s.max >= 71.0);
  assert.ok(s.ticks.length >= 2 && s.ticks.length <= 8);
  assert.deepEqual(s.ticks.slice(0, 2), [70, 70.5]);
  const flat = niceScale(71, 71);
  assert.ok(flat.min < 71 && flat.max > 71);
  const zero = niceScale(0, 0);
  assert.ok(zero.max > zero.min);
  assert.deepEqual(niceScale(NaN, 3).ticks, [0, 1]);
  const small = niceScale(1.88, 1.95, 3);
  assert.ok(small.min <= 1.88 && small.max >= 1.95);
});

test("labelIndexes no satura el eje y siempre incluye el último", () => {
  assert.deepEqual(labelIndexes(0, 300, 50), []);
  assert.deepEqual(labelIndexes(3, 300, 50), [0, 1, 2]);
  const many = labelIndexes(14, 300, 46);
  assert.equal(many.at(-1), 13);
  assert.ok(many.length <= 6);
});

test("gráfico de línea: svg accesible con resumen, puntos y ejes", () => {
  const svg = noBad(
    lineChart({
      points: [
        { x: "2026-11-01", y: 72 },
        { x: "2026-11-15", y: 71.4 },
        { x: "2026-12-01", y: 70.8 },
      ],
      label: "Peso: baja de 72 a 70,8 kg",
      formatY: fmt,
      formatX: (d) => d.slice(5),
    }),
  );
  assert.match(svg, /^<svg[^>]+role="img"[^>]+aria-label="Peso: baja de 72 a 70,8 kg"/);
  assert.equal((svg.match(/class="chart-dot"/g) || []).length, 3);
  assert.match(svg, /class="chart-line"/);
  assert.match(svg, /viewBox="0 0 640 220"/);
  assert.match(svg, />12-01</);
  // Texto del eje a 12 px como mínimo.
  for (const [, size] of svg.matchAll(/font-size="(\d+)"/g)) assert.ok(Number(size) >= 12);
  // Un solo punto: sin línea, con punto, sin NaN.
  const one = noBad(lineChart({ points: [{ x: "2026-12-01", y: 71 }], label: "x", formatY: fmt, formatX: String }));
  assert.doesNotMatch(one, /chart-line"/);
  assert.match(one, /chart-dot/);
  // Vacío o inválido: cadena vacía.
  assert.equal(lineChart({ points: [], label: "x", formatY: fmt, formatX: String }), "");
  assert.equal(lineChart({ points: [{ x: "hoy", y: 1 }, { x: "2026-12-01", y: NaN }], label: "x", formatY: fmt, formatX: String }), "");
});

test("el texto del aria-label y las etiquetas se escapan", () => {
  const svg = lineChart({
    points: [{ x: "2026-12-01", y: 1 }, { x: "2026-12-02", y: 2 }],
    label: 'a "b" <script>',
    formatY: fmt,
    formatX: () => "<b>",
  });
  assert.doesNotMatch(svg, /<script>|<b>/);
  assert.match(svg, /&lt;script&gt;/);
});

test("barras: valores, objetivos y días sin registro", () => {
  const bars = [
    { label: "1", value: 2400, target: 2700 },
    { label: "2", value: null, target: 2700 },
    { label: "3", value: 3000, target: 2900 },
  ];
  const svg = noBad(barChart({ bars, label: "Calorías", formatY: String, valueLabels: true }));
  assert.equal((svg.match(/class="chart-bar"/g) || []).length, 2);
  assert.equal((svg.match(/class="chart-missing"/g) || []).length, 1);
  assert.equal((svg.match(/class="chart-target"/g) || []).length, 3);
  assert.match(svg, /role="img"/);
  assert.equal(barChart({ bars: [], label: "x", formatY: String }), "");
  // Todo ceros no divide por cero.
  noBad(barChart({ bars: [{ label: "a", value: 0 }, { label: "b", value: 0 }], label: "x", formatY: String }));
  // Las barras nunca salen del área de dibujo.
  for (const [, h] of svg.matchAll(/class="chart-bar"[^>]*height="([\d.]+)"/g)) assert.ok(Number(h) <= 220);
  const narrow = noBad(barChart({ bars: Array.from({ length: 14 }, (_, i) => ({ label: String(i + 1), value: i * 100 })), width: 300, label: "x", formatY: String }));
  assert.ok((narrow.match(/<text class="chart-text" x="[\d.]+" y="212"/g) || []).length <= 6);
});

test("tabla alternativa con cabeceras y filas", () => {
  const html = dataTable({ caption: "Peso <kg>", headers: ["Fecha", "Peso"], rows: [["1 dic", "71,5 kg"], ["2 dic", "71,4 kg"]] });
  assert.match(html, /<caption>Peso &lt;kg&gt;<\/caption>/);
  assert.equal((html.match(/<th scope="col">/g) || []).length, 2);
  assert.equal((html.match(/<th scope="row">/g) || []).length, 2);
  const wrapped = chartWithTable({ svg: "<svg></svg>", table: html });
  assert.match(wrapped, /<details class="chartdata"><summary>Ver los datos en una tabla<\/summary>/);
});

/* ----------------------------- insights ---------------------------------- */
const gymOk = {
  trainingWeeks: (state, end, n) => [
    { weekStart: "2026-11-23", sets: 12, exercises: 4, sessions: 2, volumeKg: 4200 },
    { weekStart: "2026-11-30", sets: 0, exercises: 0, sessions: 0, volumeKg: 0 },
    { weekStart: "no-fecha", sets: 1 },
    null,
  ],
  personalRecords: () => [
    { exerciseId: "sq", name: "Sentadilla", variant: "", kind: "weight", value: 100, unit: "kg", date: "2026-11-20" },
    { exerciseId: "x", name: "Sin valor", kind: "weight", value: "alto", date: "2026-11-20" },
  ],
};
const foodOk = {
  nutritionHistory: (ctx, end, n) => [
    { date: "2026-12-01", kcal: 2500, protein: 120, carbs: 300, fat: 70, waterMl: 2000, logged: true, targets: { kcal: 2700, protein: 130, carbs: 400, fat: 60 } },
    { date: "2026-12-02", kcal: 0, protein: 0, carbs: 0, fat: 0, waterMl: 0, logged: false, targets: { kcal: 2700, protein: 130 } },
    { date: "mal", kcal: 1 },
  ],
};

test("insights: usa las funciones de los módulos y normaliza el resultado", () => {
  const w = trainingWeeks(gymOk, {}, "2026-12-02", 8);
  assert.equal(w.available, true);
  assert.equal(w.items.length, 2);
  assert.equal(w.items[0].volumeKg, 4200);
  const n = nutritionDays(foodOk, {}, "2026-12-02", 14);
  assert.equal(n.items.length, 2);
  assert.equal(n.items[1].logged, false);
  const r = personalRecords(gymOk, {}, 8);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].name, "Sentadilla");
});

test("insights: si las funciones no existen, fallan o devuelven otra forma, la sección queda no disponible", () => {
  for (const mod of [undefined, {}, { trainingWeeks: 3 }, { trainingWeeks: () => { throw new Error("x"); } }, { trainingWeeks: () => ({}) }]) {
    const w = trainingWeeks(mod, {}, "2026-12-02");
    assert.deepEqual([w.available, w.items], [false, []]);
  }
  assert.deepEqual(nutritionDays({}, {}, "2026-12-02").items, []);
  assert.deepEqual(personalRecords(null, {}).items, []);
  // Vacío pero disponible.
  const empty = trainingWeeks({ trainingWeeks: () => [] }, {}, "2026-12-02");
  assert.deepEqual([empty.available, empty.items], [true, []]);
});

test("textos de resumen para los aria-label", () => {
  const w = trainingWeeks(gymOk, {}, "2026-12-02").items;
  assert.match(volumeSummary(w), /1 con entrenamiento y 12 series/);
  assert.match(volumeSummary([]), /Sin series/);
  const n = nutritionDays(foodOk, {}, "2026-12-02").items;
  assert.match(nutritionSummaryText(n, "kcal", "Calorías", "kcal"), /1 de 2 días registrados, media de 2500 kcal frente a un objetivo medio de 2700 kcal/);
  assert.match(nutritionSummaryText([], "kcal", "Calorías", "kcal"), /sin días registrados/);
  assert.match(nutritionSummaryText(n.map((d) => ({ ...d, targets: { kcal: null } })), "kcal", "Calorías", "kcal"), /media de 2500 kcal\.$/);
  assert.equal(kindLabel("weight"), "Carga máxima");
  assert.equal(kindLabel("raro"), "raro");
  assert.equal(kindLabel(""), "Récord");
});

test("marcas de campo: serie hasta la fecha y resumen según el sentido de la mejora", () => {
  const state = {
    fieldTests: {
      "2026-10-01": { sprint: 1.95, jump: 230 },
      "2026-11-01": { sprint: 1.88 },
      "2026-12-20": { sprint: 1.8 },
    },
  };
  const sprint = fieldSeries(state, "sprint", "2026-12-02");
  assert.deepEqual(sprint.map((p) => p.value), [1.95, 1.88]);
  assert.match(fieldSummary("sprint", sprint), /de 1,95 s el 1 oct a 1,88 s el 1 nov \(−0,07 s\)\. Mejor marca: 1,88 s/);
  assert.match(fieldSummary("jump", fieldSeries(state, "jump", "2026-12-02")), /230 cm el 1 oct\./);
  assert.match(fieldSummary("jump", []), /sin marcas/);
  assert.deepEqual(Object.keys(FIELD_TEST_INFO), ["sprint", "jump"]);
  assert.deepEqual(fieldSeries({}, "sprint", "2026-12-02"), []);
});
