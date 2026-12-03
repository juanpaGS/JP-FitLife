import test from "node:test";
import assert from "node:assert/strict";
import { barChart, chartWithTable, dataTable, endLabelPlacement, labelIndexes, lineChart, niceScale, textWidth } from "../charts.js";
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

/* ------------------- etiqueta del último punto (QA M4) ------------------- */
const BOX = { x0: 46, x1: 244, y0: 14, y1: 170 };
// ¿La polilínea (más el radio de los puntos) pisa la caja de tinta de la etiqueta?
function crosses(pts, place, textW, fontSize = 13) {
  const left = place.anchor === "middle" ? place.x - textW / 2 : place.x - textW;
  const box = { x0: left - 4.5, x1: left + textW + 4.5, y0: place.y - fontSize * 0.75 - 4.5, y1: place.y + 4.5 };
  const inside = (p) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
  if (pts.some(inside)) return true;
  for (let i = 1; i < pts.length; i++)
    for (let t = 0; t <= 1; t += 0.01) if (inside({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t })) return true;
  return false;
}
const within = (place, fontSize = 13) => place.y - fontSize * 0.75 >= 2 && place.y <= BOX.y1 - 3;

test("etiqueta final: al lado contrario de la línea y dentro del dibujo", () => {
  const w = textWidth("4,8");
  assert.ok(w >= 13 * 1.5 && w <= 13 * 2.5);
  const cases = {
    // la línea baja hasta el punto (captura de QA: 4,9 → 4,8): debajo
    baja: { pts: [{ x: 46, y: 14 }, { x: 244, y: 118 }], side: "below" },
    // sube hasta el punto: encima
    sube: { pts: [{ x: 46, y: 150 }, { x: 244, y: 60 }], side: "above" },
    // plana: encima
    plana: { pts: [{ x: 46, y: 92 }, { x: 145, y: 92 }, { x: 244, y: 92 }], side: "above" },
    // sube hasta el borde superior: no cabe encima → debajo de la línea
    techo: { pts: [{ x: 46, y: 170 }, { x: 244, y: 14 }], side: "below" },
    // baja hasta el eje: no cabe debajo → encima de la línea
    suelo: { pts: [{ x: 46, y: 14 }, { x: 244, y: 170 }], side: "above" },
    // muchos puntos con un pico hacia abajo justo antes del último: encima
    pico: { pts: [...Array.from({ length: 28 }, (_, i) => ({ x: 46 + i * 7, y: 60 + (i % 2) * 6 })), { x: 237, y: 140 }, { x: 244, y: 50 }], side: "above" },
  };
  for (const [name, { pts, side }] of Object.entries(cases)) {
    for (const fontSize of [13, 16.25]) {
      const textW = textWidth("71,4", fontSize);
      const place = endLabelPlacement({ pts, box: BOX, textW, fontSize });
      assert.equal(place.side, side, `${name} @${fontSize}px`);
      assert.equal(place.anchor, "end");
      assert.ok(within(place, fontSize), `${name} @${fontSize}px dentro del dibujo`);
      assert.ok(!crosses(pts, place, textW, fontSize), `${name} @${fontSize}px no pisa la línea`);
      assert.ok(place.x <= BOX.x1 - 2);
    }
  }
  // Un solo punto: centrada encima, sin salirse por los lados.
  const one = endLabelPlacement({ pts: [{ x: 145, y: 92 }], box: BOX, textW: 30 });
  assert.deepEqual([one.anchor, one.side, one.x], ["middle", "above", 145]);
  const corner = endLabelPlacement({ pts: [{ x: 244, y: 92 }], box: BOX, textW: 30 });
  assert.ok(corner.x + 15 <= BOX.x1);
});

test("gráfico de línea: la etiqueta final no la cruza la línea y lleva el degradado en coordenadas del dibujo", () => {
  const svg = lineChart({
    points: [{ x: "2026-11-12", y: 4.9 }, { x: "2026-11-26", y: 4.8 }],
    width: 258,
    height: 200,
    label: "Sprint",
    formatY: fmt,
    formatX: String,
  });
  const dots = [...svg.matchAll(/class="chart-dot" cx="([\d.]+)" cy="([\d.]+)"/g)].map((m) => +m[2]);
  const [, , ly] = svg.match(/class="chart-text chart-strong" x="([\d.]+)" y="([\d.]+)"/);
  assert.ok(+ly - 13 * 0.75 > dots[1], "baja hasta el último punto: la etiqueta va debajo");
  assert.match(svg, />4,8</);
  // Serie plana: con objectBoundingBox (caja de alto 0) la línea no se pintaría.
  const flat = lineChart({ points: [{ x: "2026-11-01", y: 70 }, { x: "2026-11-02", y: 70 }], label: "x", formatY: fmt, formatX: String });
  assert.match(flat, /<linearGradient id="chart-line-\d+" gradientUnits="userSpaceOnUse"/);
  noBad(flat);
});

test("barras: las cifras no se salen del dibujo ni se pisan entre vecinas", () => {
  // 15 es justo el máximo de la escala: la cifra no cabe encima y va dentro de la barra.
  const svg = noBad(barChart({ bars: [{ label: "a", value: 15 }, { label: "b", value: 5 }], width: 640, height: 220, label: "x", formatY: String, valueLabels: true }));
  for (const [, y] of svg.matchAll(/class="chart-text chart-strong" x="[\d.]+" y="([\d.]+)"/g)) assert.ok(+y - 13 * 0.75 >= 2 && +y <= 220 - 30);
  // Cifras anchas en huecos estrechos: no se muestran (se leen en la tabla).
  const many = barChart({ bars: Array.from({ length: 8 }, (_, i) => ({ label: String(i), value: 4000 + i })), width: 390, label: "x", formatY: String, valueLabels: true, fontSize: 16.25 });
  assert.doesNotMatch(many, /chart-strong/);
  const roomy = barChart({ bars: Array.from({ length: 8 }, (_, i) => ({ label: String(i), value: 4000 + i })), width: 900, label: "x", formatY: String, valueLabels: true });
  assert.equal((roomy.match(/chart-strong/g) || []).length, 8);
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
