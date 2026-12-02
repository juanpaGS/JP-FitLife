/* charts.js — gráficos SVG accesibles generados como texto (sin DOM).
 *
 * Cada gráfico es un <svg role="img" aria-label="…"> con el resumen de la
 * tendencia; los datos exactos se ofrecen siempre en una tabla (dataTable).
 * El tamaño se pasa en píxeles CSS (viewBox = tamaño): así el texto del eje se
 * ve a 12 px reales cuando el ancho coincide con el contenedor.
 */
import { esc } from "./format.js";
import { asDate } from "./planner.js";

const MARGIN = { top: 14, right: 14, bottom: 30, left: 46 };
const FONT = 12;
const r1 = (n) => Math.round(n * 10) / 10;

/** Marcas "agradables" del eje Y: { min, max, ticks }. */
export function niceScale(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(r1(v * 1000) / 1000);
  return { min: lo, max: hi, ticks };
}

const plotBox = (width, height) => ({
  x0: MARGIN.left,
  x1: width - MARGIN.right,
  y0: MARGIN.top,
  y1: height - MARGIN.bottom,
});

function frame({ width, height, label, body, className = "" }) {
  return (
    `<svg class="chart ${className}" role="img" aria-label="${esc(label)}" ` +
    `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" focusable="false">${body}</svg>`
  );
}

function yAxis({ box, scale, format }) {
  const span = scale.max - scale.min || 1;
  const y = (v) => box.y1 - ((v - scale.min) / span) * (box.y1 - box.y0);
  const body = scale.ticks
    .map((t) => {
      const py = r1(y(t));
      return (
        `<line class="chart-grid" x1="${box.x0}" x2="${box.x1}" y1="${py}" y2="${py}"/>` +
        `<text class="chart-text" x="${box.x0 - 6}" y="${py + 4}" text-anchor="end" font-size="${FONT}">${esc(format(t))}</text>`
      );
    })
    .join("");
  return { y, body };
}

/** Elige qué etiquetas del eje X caben sin pisarse. */
export function labelIndexes(count, boxWidth, labelWidth) {
  if (count <= 0) return [];
  const fit = Math.max(1, Math.floor(boxWidth / labelWidth));
  const step = Math.max(1, Math.ceil(count / fit));
  const out = [];
  for (let i = count - 1; i >= 0; i -= step) out.unshift(i); // siempre incluye el último
  return out;
}

/**
 * Gráfico de línea con eje de fechas.
 * points: [{ x: 'YYYY-MM-DD', y: number }] ordenados; formatX(dateKey) -> texto.
 */
export function lineChart({ points, width = 640, height = 220, label, formatY, formatX, className = "" }) {
  const box = plotBox(width, height);
  const data = points.filter((p) => Number.isFinite(p.y) && /^\d{4}-\d{2}-\d{2}$/.test(p.x));
  if (!data.length) return "";
  const ys = data.map((p) => p.y);
  const scale = niceScale(Math.min(...ys), Math.max(...ys), 3);
  const { y, body: axis } = yAxis({ box, scale, format: formatY });
  const t = data.map((p) => asDate(p.x).getTime());
  const t0 = t[0];
  const span = t.at(-1) - t0;
  const x = (i) => (span ? box.x0 + ((t[i] - t0) / span) * (box.x1 - box.x0) : (box.x0 + box.x1) / 2);
  const path = data.map((p, i) => `${i ? "L" : "M"}${r1(x(i))} ${r1(y(p.y))}`).join(" ");
  const dots = data
    .map((p, i) => `<circle class="chart-dot" cx="${r1(x(i))}" cy="${r1(y(p.y))}" r="${data.length > 40 ? 2 : 3.5}"/>`)
    .join("");
  const last = data.length - 1;
  const lastLabel =
    `<text class="chart-text chart-strong" x="${r1(Math.min(x(last), box.x1 - 2))}" y="${r1(y(data[last].y) - 9)}" ` +
    `text-anchor="end" font-size="${FONT}">${esc(formatY(data[last].y))}</text>`;
  const labelIdx = labelIndexes(data.length, box.x1 - box.x0, 74);
  const xs = labelIdx
    .map((i) => {
      const anchor = i === 0 && labelIdx.length > 1 ? "start" : i === last ? "end" : "middle";
      return `<text class="chart-text" x="${r1(x(i))}" y="${height - 8}" text-anchor="${anchor}" font-size="${FONT}">${esc(formatX(data[i].x))}</text>`;
    })
    .join("");
  const body =
    axis +
    `<line class="chart-axis" x1="${box.x0}" x2="${box.x1}" y1="${box.y1}" y2="${box.y1}"/>` +
    (data.length > 1 ? `<path class="chart-line" d="${path}" fill="none"/>` : "") +
    dots +
    lastLabel +
    xs;
  return frame({ width, height, label, body, className: "chart-line-wrap " + className });
}

/**
 * Barras con marca de objetivo opcional.
 * bars: [{ label, value: number|null, target?: number }]  (null = sin registro)
 */
export function barChart({ bars, width = 640, height = 220, label, formatY, valueLabels = false, className = "" }) {
  const box = plotBox(width, height);
  if (!bars.length) return "";
  const numbers = bars.flatMap((b) => [b.value, b.target]).filter(Number.isFinite);
  const scale = niceScale(0, Math.max(...numbers, 1), 3);
  const { y, body: axis } = yAxis({ box, scale, format: formatY });
  const slot = (box.x1 - box.x0) / bars.length;
  const bw = Math.max(4, Math.min(48, slot * 0.62));
  const cx = (i) => box.x0 + slot * (i + 0.5);
  let shapes = "";
  bars.forEach((b, i) => {
    const left = r1(cx(i) - bw / 2);
    if (Number.isFinite(b.value)) {
      const top = r1(y(b.value));
      shapes += `<rect class="chart-bar" x="${left}" y="${top}" width="${r1(bw)}" height="${r1(Math.max(0, box.y1 - top))}" rx="2"/>`;
      if (valueLabels && bw >= 22)
        shapes += `<text class="chart-text chart-strong" x="${r1(cx(i))}" y="${r1(top - 5)}" text-anchor="middle" font-size="${FONT}">${esc(formatY(b.value))}</text>`;
    } else {
      shapes += `<rect class="chart-missing" x="${left}" y="${r1(box.y1 - 4)}" width="${r1(bw)}" height="4" rx="1"/>`;
    }
    if (Number.isFinite(b.target)) {
      const ty = r1(y(b.target));
      shapes += `<line class="chart-target" x1="${r1(cx(i) - bw / 2 - 3)}" x2="${r1(cx(i) + bw / 2 + 3)}" y1="${ty}" y2="${ty}"/>`;
    }
  });
  const labelIdx = labelIndexes(bars.length, box.x1 - box.x0, 46);
  const xs = labelIdx
    .map((i) => `<text class="chart-text" x="${r1(cx(i))}" y="${height - 8}" text-anchor="middle" font-size="${FONT}">${esc(bars[i].label)}</text>`)
    .join("");
  const body = axis + `<line class="chart-axis" x1="${box.x0}" x2="${box.x1}" y1="${box.y1}" y2="${box.y1}"/>` + shapes + xs;
  return frame({ width, height, label, body, className: "chart-bars-wrap " + className });
}

/** Tabla accesible con los mismos datos que el gráfico. */
export function dataTable({ caption, headers, rows }) {
  return (
    `<table class="datatable"><caption>${esc(caption)}</caption><thead><tr>` +
    headers.map((h) => `<th scope="col">${esc(h)}</th>`).join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" +
          row.map((cell, i) => (i === 0 ? `<th scope="row">${esc(cell)}</th>` : `<td>${esc(cell)}</td>`)).join("") +
          "</tr>",
      )
      .join("") +
    "</tbody></table>"
  );
}

/** Gráfico + tabla alternativa dentro de un <details>. */
export function chartWithTable({ svg, table, summaryLabel = "Ver los datos en una tabla" }) {
  return (
    `<figure class="chartbox">${svg}</figure>` +
    `<details class="chartdata"><summary>${esc(summaryLabel)}</summary>${table}</details>`
  );
}
