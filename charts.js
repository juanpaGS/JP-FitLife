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
const LABEL_FONT = 13; // .chart-text en style.css (0.8125rem) con el texto a tamaño normal
const r1 = (n) => Math.round(n * 10) / 10;
let gradientCount = 0;
/**
 * Degradados de la serie principal (violeta → oro), con ids únicos por gráfico.
 * El de la línea va en coordenadas del dibujo (box): con objectBoundingBox una
 * serie plana (caja de alto 0) no se pintaría.
 */
function gradients(box = { x0: 0, x1: 1 }) {
  const n = ++gradientCount;
  const line = `chart-line-${n}`;
  const bar = `chart-bar-${n}`;
  const area = `chart-area-${n}`;
  return {
    ids: { line, bar, area },
    defs:
      `<defs><linearGradient id="${line}" gradientUnits="userSpaceOnUse" x1="${box.x0}" y1="0" x2="${box.x1}" y2="0"><stop offset="0" stop-color="#8F4FE6"/><stop offset="1" stop-color="#E6D08A"/></linearGradient>` +
      `<linearGradient id="${bar}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#6F1BC5"/><stop offset="1" stop-color="#B98CF5"/></linearGradient>` +
      `<linearGradient id="${area}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8F4FE6" stop-opacity=".55"/><stop offset="1" stop-color="#8F4FE6" stop-opacity="0"/></linearGradient></defs>`,
  };
}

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

function frame({ width, height, label, body, className = "", defs = "" }) {
  return (
    `<svg class="chart ${className}" role="img" aria-label="${esc(label)}" ` +
    `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" focusable="false">${defs}${body}</svg>`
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

/**
 * Ancho aproximado (px) de una etiqueta de cifras en negrita. Por exceso: sirve
 * para dejar sitio, no para maquetar al píxel (no hay DOM con el que medir).
 */
export function textWidth(text, fontSize = LABEL_FONT) {
  let em = 0;
  for (const ch of String(text)) em += /[.,:;'\s]/.test(ch) ? 0.34 : 0.7;
  return em * fontSize;
}

/** Tramo vertical [lo, hi] que ocupa la polilínea pts entre x = a y x = b (vértices y cortes). */
function lineSpan(pts, a, b) {
  let lo = Infinity;
  let hi = -Infinity;
  const take = (v) => {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  };
  pts.forEach((q, i) => {
    if (q.x >= a && q.x <= b) take(q.y);
    const o = pts[i - 1];
    if (!o) return;
    for (const edge of [a, b]) if ((o.x - edge) * (q.x - edge) < 0) take(o.y + ((q.y - o.y) * (edge - o.x)) / (q.x - o.x));
  });
  return { lo, hi };
}

/**
 * Coloca la etiqueta del último punto del lado contrario a la línea, sin salirse del dibujo.
 * pts: [{x, y}] en coordenadas del SVG (el último es el etiquetado); box: área de dibujo.
 * Mira qué hueco vertical ocupa la línea (y sus puntos) bajo el ancho de la etiqueta y
 * prueba encima y debajo de ese hueco: gana la opción que cabe más cerca del punto; a
 * igualdad, la contraria al último tramo (si baja hasta el punto, debajo; si sube o es
 * plano, encima). Si no cabe en ningún lado, se queda donde hay más sitio, dentro del
 * dibujo (el halo de .chart-strong la mantiene legible aunque la cruce una línea).
 * Devuelve { x, y (línea base), anchor, side }.
 */
export function endLabelPlacement({ pts, box, textW, fontSize = LABEL_FONT, clear = 7, top = 2 }) {
  const p = pts.at(-1);
  const asc = fontSize * 0.75; // altura de las cifras sobre la línea base
  const bottom = box.y1 - 3; // la base no toca el eje X (ni sus etiquetas, que van debajo)
  let x;
  let anchor;
  let left;
  let right;
  if (pts.length === 1) {
    anchor = "middle";
    x = Math.min(Math.max(p.x, box.x0 + textW / 2), box.x1 - textW / 2);
    [left, right] = [x - textW / 2, x + textW / 2];
  } else {
    anchor = "end";
    x = Math.min(p.x, box.x1 - 2);
    [left, right] = [x - textW, x];
  }
  const near = lineSpan(pts, left - 5, right + 5); // ±5: radio del punto y halo
  const lo = Number.isFinite(near.lo) ? Math.min(near.lo, p.y) : p.y;
  const hi = Number.isFinite(near.hi) ? Math.max(near.hi, p.y) : p.y;
  const above = { side: "above", y: lo - clear, room: lo - clear - asc - top };
  const below = { side: "below", y: hi + clear + asc, room: bottom - (hi + clear + asc) };
  above.dist = p.y - above.y;
  below.dist = below.y - asc - p.y;
  const prev = pts.at(-2);
  const prefer = prev && prev.y < p.y - 0.5 ? "below" : "above"; // la línea llega desde arriba → debajo
  const fits = [above, below].filter((c) => c.room >= 0);
  fits.sort((m, n) => (Math.abs(m.dist - n.dist) > 2 ? m.dist - n.dist : m.side === prefer ? -1 : 1));
  const pick = fits[0] || (above.room >= below.room ? above : below);
  const y = Math.min(Math.max(pick.y, top + asc), bottom);
  return { x: r1(x), y: r1(y), anchor, side: pick.side };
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
 * fontSize: px reales del texto (la hoja de estilos lo escala con «Tamaño del texto»).
 */
export function lineChart({ points, width = 640, height = 220, label, formatY, formatX, className = "", fontSize = LABEL_FONT }) {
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
  const g = gradients(box);
  const area = `${path} L${r1(x(data.length - 1))} ${box.y1} L${r1(x(0))} ${box.y1} Z`;
  const dots = data
    .map((p, i) => `<circle class="chart-dot" cx="${r1(x(i))}" cy="${r1(y(p.y))}" r="${data.length > 40 ? 2 : 3.5}"/>`)
    .join("");
  const last = data.length - 1;
  const lastText = formatY(data[last].y);
  const end = endLabelPlacement({
    pts: data.map((p, i) => ({ x: x(i), y: y(p.y) })),
    box,
    textW: textWidth(lastText, fontSize),
    fontSize,
  });
  const lastLabel =
    `<text class="chart-text chart-strong" x="${end.x}" y="${end.y}" ` +
    `text-anchor="${end.anchor}" font-size="${FONT}">${esc(lastText)}</text>`;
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
    (data.length > 1
      ? `<path class="chart-area" d="${area}" fill="url(#${g.ids.area})" stroke="none"/>` +
        `<path class="chart-line" d="${path}" fill="none" pathLength="1" style="stroke:url(#${g.ids.line})"/>`
      : "") +
    dots +
    lastLabel +
    xs;
  return frame({ width, height, label, body, className: "chart-line-wrap " + className, defs: g.defs });
}

/**
 * Barras con marca de objetivo opcional.
 * bars: [{ label, value: number|null, target?: number }]  (null = sin registro)
 */
export function barChart({ bars, width = 640, height = 220, label, formatY, valueLabels = false, className = "", fontSize = LABEL_FONT }) {
  const box = plotBox(width, height);
  if (!bars.length) return "";
  const numbers = bars.flatMap((b) => [b.value, b.target]).filter(Number.isFinite);
  const scale = niceScale(0, Math.max(...numbers, 1), 3);
  const { y, body: axis } = yAxis({ box, scale, format: formatY });
  const slot = (box.x1 - box.x0) / bars.length;
  const bw = Math.max(4, Math.min(48, slot * 0.62));
  const cx = (i) => box.x0 + slot * (i + 0.5);
  // Cifras sobre las barras solo si todas caben en su hueco sin pisar a la vecina.
  const showValues =
    valueLabels && bw >= 22 && bars.every((b) => !Number.isFinite(b.value) || textWidth(formatY(b.value), fontSize) <= slot - 4);
  const asc = fontSize * 0.75;
  let shapes = "";
  const g = gradients();
  bars.forEach((b, i) => {
    const left = r1(cx(i) - bw / 2);
    if (Number.isFinite(b.value)) {
      const top = r1(y(b.value));
      shapes += `<rect class="chart-bar" x="${left}" y="${top}" width="${r1(bw)}" height="${r1(Math.max(0, box.y1 - top))}" rx="${r1(Math.min(6, bw / 4))}" style="fill:url(#${g.ids.bar});--i:${i}"/>`;
      // Encima de la barra; si no cabe dentro del dibujo, dentro de la barra (el halo la hace legible).
      const ty = top - 6 - asc >= 2 ? top - 6 : Math.min(top + 6 + asc, box.y1 - 3);
      if (showValues)
        shapes += `<text class="chart-text chart-strong" x="${r1(cx(i))}" y="${r1(ty)}" text-anchor="middle" font-size="${FONT}">${esc(formatY(b.value))}</text>`;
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
  return frame({ width, height, label, body, className: "chart-bars-wrap " + className, defs: g.defs });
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
