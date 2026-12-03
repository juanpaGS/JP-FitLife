/* progress.js — pantalla «Progreso»: historial semanal, peso corporal, volumen,
 * alimentación frente a objetivo, marcas de campo y récords.
 * Los gráficos se dibujan con el ancho real de cada tarjeta (fillCharts). */
import { days, sessions, weekday, monday, shift, asDate } from "./planner.js";
import { esc, num, kg as fmtKg, shortDate, fullDate, longDate } from "./format.js";
import { btnClass, countHTML, emptyState, heading, ratio, ringHTML, safe, weekCard } from "./ui.js";
import { confirmButton } from "./shell.js";
import { barChart, chartWithTable, dataTable, lineChart } from "./charts.js";
import { recordWeight, removeWeight, weightEntries, weightSummary, weightWarning } from "./body.js";
import {
  FIELD_MARKS,
  FIELD_ORDER,
  fieldMarkText,
  fieldStats,
  fieldSummary,
  kindLabel,
  nutritionDays,
  nutritionSummaryText,
  personalRecords,
  trainingWeeks,
  volumeSummary,
} from "./insights.js";
import { autoClear, describedBy, errorSlot, showErrors } from "./forms.js";
import { icon } from "./icons.js";
import { bindFootball, footballCards } from "./football-ui.js";
import { celebrate } from "./motion.js";
import { compareText, fieldHint, ir1Stage, ir1Vo2, openFieldTest, parseFieldEntry, saveFieldMark } from "./fieldtests.js";
import { openWeekShare, shareCardHTML, weekSummary } from "./share.js";

let builders = new Map(); // id -> (width, height, { fontSize }) => svg
let chartFont = 13; // px reales del texto de los gráficos (crece con «Tamaño del texto»)

const slot = (id, build) => {
  builders.set(id, build);
  return `<div class="chart-slot" data-slot="${id}"></div>`;
};
const empty = (title, text) => emptyState(title, text);
const card = (id, inner, extra = "") => `<section class="card fx-glass ${extra}" aria-labelledby="${id}" data-reveal>${inner}</section>`;
const dm = (d) => `${asDate(d).getDate()}/${asDate(d).getMonth() + 1}`;

/**
 * Dibuja cada gráfico con el ancho que tiene su hueco (se repite al cambiar el tamaño).
 * Con `enter` la línea se dibuja y las barras crecen al entrar en pantalla (una sola vez).
 */
export function fillCharts(root, { enter = false } = {}) {
  root.querySelectorAll(".chart-slot[data-slot]").forEach((el) => {
    const build = builders.get(el.dataset.slot);
    if (!build) return;
    const width = Math.max(240, Math.min(960, Math.floor(el.clientWidth) || 640));
    const draw = () => (el.innerHTML = build(width, width < 420 ? 200 : 230, { fontSize: chartFont }));
    draw();
    // Las etiquetas se colocan según el tamaño real del texto: si la hoja de estilos
    // lo ha cambiado (p. ej. «Texto muy grande»), se vuelve a dibujar con la medida buena.
    const text = el.querySelector("text.chart-text");
    const fs = text ? parseFloat(getComputedStyle(text).fontSize) : NaN;
    if (Number.isFinite(fs) && fs > 0 && Math.abs(fs - chartFont) > 0.25) {
      chartFont = fs;
      draw();
    }
    if (!enter) return;
    const svg = el.querySelector("svg");
    if (!svg) return;
    if (typeof IntersectionObserver !== "function") return svg.classList.add("chart-enter");
    svg.style.visibility = "hidden";
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        svg.style.visibility = "";
        svg.classList.add("chart-enter");
      },
      { threshold: 0.25 },
    );
    io.observe(svg);
    setTimeout(() => {
      io.disconnect();
      svg.style.visibility = "";
    }, 4000);
  });
}

/** Resumen de la semana con anillo y contadores. */
function statsStrip(app) {
  const res = trainingWeeks(app.modules.gym, app.state, app.date, 1);
  const week = res.items.at(-1) || { sets: 0, sessions: 0 };
  const start = monday(app.date);
  const planned = Array.from({ length: 7 }, (_, i) => app.dayFor(shift(start, i))).filter((d) => ["strength", "core", "activation"].includes(d)).length;
  const goal = Math.max(planned, week.sessions);
  const entries = weightEntries(app.state).filter((e) => e.date <= app.date);
  const last = entries.at(-1);
  return (
    `<section class="stats" aria-label="Resumen de la semana">` +
    `<div class="card fx-glass stat" data-reveal><div class="ringbox">${ringHTML("p-sessions", ratio(week.sessions, goal))}<span aria-hidden="true">${countHTML("p-sessions", week.sessions)}</span></div>` +
    `<span><b class="sr-only">${week.sessions} de ${goal}</b><small>Sesiones esta semana</small><small aria-hidden="true">de ${goal} previstas</small></span></div>` +
    `<div class="card fx-glass stat" data-reveal><span>${countHTML("p-sets", week.sets)}<small>Series esta semana</small></span></div>` +
    `<div class="card fx-glass stat" data-reveal><span>${last ? countHTML("p-weight", last.kg, { decimals: 1, suffix: " kg" }) : "<b>—</b>"}<small>${last ? "Último peso · " + esc(shortDate(last.date)) : "Sin pesajes"}</small></span></div>` +
    `</section>`
  );
}

function historyCard(app) {
  const rows = Array.from({ length: 7 }, (_, i) => shift(monday(app.date), i))
    .map((d) => {
      const c = app.ctx(d);
      const n = safe(() => app.modules.food.nutritionSummary(c), { kcal: 0 });
      const t = safe(() => app.modules.gym.trainingSummary(c), { sets: 0 });
      const name = days[weekday(d)];
      return (
        `<div${d === app.date ? ' class="is-selected"' : ""}><span><b>${name}</b><small>${esc(sessions[c.day][0])}</small></span>` +
        `<button type="button" data-history="training" data-d="${d}" aria-label="Ver el entrenamiento del ${name.toLowerCase()}: ${t.sets} ${t.sets === 1 ? "serie" : "series"}">${t.sets} ${t.sets === 1 ? "serie" : "series"}</button>` +
        `<button type="button" data-history="nutrition" data-d="${d}" aria-label="Ver la alimentación del ${name.toLowerCase()}: ${Math.round(n.kcal || 0)} kilocalorías">${Math.round(n.kcal || 0)} kcal</button></div>`
      );
    })
    .join("");
  return card("history-title", `<h2 id="history-title">Historial semanal</h2><div class="history">${rows}</div>`);
}

function weightCard(app) {
  const entries = weightEntries(app.state);
  const warning = weightWarning(entries);
  const shown = entries.slice(-120);
  let body;
  if (!entries.length) {
    body = empty("Aún no hay pesajes", "Registra tu peso con la misma báscula y a una hora parecida para ver cómo evoluciona.");
  } else {
    const summary = weightSummary(shown);
    body =
      `<p class="chart-summary">${esc(summary)}</p>` +
      chartWithTable({
        svg: slot("weight", (w, h, opts) =>
          lineChart({
            ...opts,
            points: shown.map((e) => ({ x: e.date, y: e.kg })),
            width: w,
            height: h,
            label: summary,
            formatY: (v) => num(v, 1),
            formatX: shortDate,
          }),
        ),
        table: dataTable({
          caption: "Peso corporal registrado",
          headers: ["Fecha", "Peso", "Nota"],
          rows: [...shown].reverse().map((e) => [fullDate(e.date), fmtKg(e.kg), e.note || "—"]),
        }),
      }) +
      `<h3 class="listtitle">Últimos registros</h3><ul class="weightlist">${[...entries]
        .reverse()
        .slice(0, 8)
        .map(
          (e) =>
            `<li><span><b>${fmtKg(e.kg)}</b><small>${esc(fullDate(e.date))}${e.note ? " · " + esc(e.note) : ""}</small></span>` +
            `<button type="button" class="textbtn danger" data-weight-del="${e.date}" aria-label="Borrar el peso del ${esc(fullDate(e.date))}">Borrar</button></li>`,
        )
        .join("")}</ul>`;
  }
  return (
    `<section class="card fx-glass" aria-labelledby="weight-title" data-reveal><h2 id="weight-title" tabindex="-1">Peso corporal</h2>` +
    `<form id="weight" class="inlineform" novalidate><div class="field"><label for="weight-kg">Peso (kg)</label>` +
    `<input id="weight-kg" name="kg" type="text" inputmode="decimal" autocomplete="off" required ${describedBy("weight", "kg", "weight-kg-hint")}>` +
    `<span class="hint" id="weight-kg-hint">Entre 30 y 250, por ejemplo 71,5</span>${errorSlot("weight", "kg")}</div>` +
    `<div class="field"><label for="weight-note">Nota (opcional)</label><input id="weight-note" name="note" maxlength="120" autocomplete="off" ${describedBy("weight", "note")}>${errorSlot("weight", "note")}</div>` +
    `<button class="${btnClass("btn")}" type="submit">Guardar peso</button>${errorSlot("weight", "date")}</form>` +
    `<p class="hint">Se guardará para el ${esc(longDate(app.date))}. Cambia la fecha arriba para registrar otro día.</p>` +
    (warning ? `<div class="callout" role="note"><b>Cambio rápido de peso</b><p>${esc(warning.text)}</p></div>` : "") +
    body +
    `</section>`
  );
}

function volumeCard(app) {
  const res = trainingWeeks(app.modules.gym, app.state, app.date, 8);
  const worked = res.items.some((w) => w.sets > 0);
  let body;
  if (!res.available || !worked) {
    body = empty(
      "Todavía no hay series registradas",
      res.available
        ? "Cuando registres tus sesiones aparecerá aquí el volumen de las últimas 8 semanas."
        : "El resumen semanal no está disponible en esta versión.",
    );
  } else {
    const useKg = res.items.some((w) => w.volumeKg > 0);
    const metric = useKg ? "volumeKg" : "sets";
    const summary = volumeSummary(res.items);
    body =
      `<p class="chart-summary">${esc(summary)}</p>` +
      chartWithTable({
        svg: slot("volume", (w, h, opts) =>
          barChart({
            ...opts,
            bars: res.items.map((x) => ({ label: dm(x.weekStart), value: x[metric] })),
            width: w,
            height: h,
            label: `${summary} Eje vertical: ${useKg ? "kilos movidos (series × repeticiones × carga)" : "series"}.`,
            formatY: (v) => num(v, 0),
            valueLabels: true,
          }),
        ),
        table: dataTable({
          caption: "Volumen de entrenamiento por semana",
          headers: ["Semana del", "Series", "Ejercicios", "Sesiones", "Volumen (kg)"],
          rows: res.items.map((x) => [longDate(x.weekStart), num(x.sets, 0), num(x.exercises, 0), num(x.sessions, 0), num(x.volumeKg, 0)]),
        }),
      }) +
      `<p class="hint">${useKg ? "Volumen = series × repeticiones × carga. Compara semanas entre sí, no ejercicios distintos." : "Todavía no hay cargas en kilos: se muestran las series."}</p>`;
  }
  return card("volume-title", `<h2 id="volume-title">Volumen de entrenamiento</h2><p class="muted">Últimas 8 semanas, de la más antigua a la más reciente.</p>${body}`);
}

function nutritionCard(app) {
  const res = nutritionDays(app.modules.food, app.ctx(), app.date, 14);
  const logged = res.items.filter((d) => d.logged);
  let body;
  if (!res.available || !logged.length) {
    body = empty(
      "Sin comidas registradas",
      res.available
        ? "Registra tus comidas en Alimentación y compararás calorías y proteína con tu objetivo de los últimos 14 días."
        : "El historial de alimentación no está disponible en esta versión.",
    );
  } else {
    const chart = (id, key, title, unit) => {
      const summary = nutritionSummaryText(res.items, key, title, unit);
      return (
        `<h3 class="listtitle">${title}</h3><p class="chart-summary">${esc(summary)}</p>` +
        slot(id, (w, h, opts) =>
          barChart({
            ...opts,
            bars: res.items.map((d) => ({ label: dm(d.date), value: d.logged ? d[key] : null, target: d.targets[key] ?? undefined })),
            width: w,
            height: h,
            label: `${summary} Las barras son lo registrado; la marca horizontal, el objetivo de cada día.`,
            formatY: (v) => num(v, 0),
          }),
        )
      );
    };
    body =
      `<ul class="legend" aria-label="Leyenda"><li><span class="swatch swatch-bar" aria-hidden="true"></span>Registrado</li><li><span class="swatch swatch-target" aria-hidden="true"></span>Objetivo del día</li><li><span class="swatch swatch-missing" aria-hidden="true"></span>Sin registro</li></ul>` +
      chart("kcal", "kcal", "Calorías", "kcal") +
      chart("protein", "protein", "Proteína", "g") +
      `<details class="chartdata"><summary>Ver los datos en una tabla</summary>${dataTable({
        caption: "Alimentación de los últimos 14 días",
        headers: ["Día", "Estado", "kcal", "Objetivo kcal", "Proteína (g)", "Objetivo proteína (g)", "Agua (ml)"],
        rows: res.items.map((d) => [
          fullDate(d.date),
          d.logged ? "Registrado" : "Sin registro",
          d.logged ? num(d.kcal, 0) : "—",
          d.targets.kcal ? num(d.targets.kcal, 0) : "—",
          d.logged ? num(d.protein, 0) : "—",
          d.targets.protein ? num(d.targets.protein, 0) : "—",
          d.waterMl ? num(d.waterMl, 0) : "—",
        ]),
      })}</details>`;
  }
  return card("nutri-title", `<h2 id="nutri-title">Alimentación frente a objetivo</h2><p class="muted">Últimos 14 días hasta la fecha seleccionada. Los objetivos son orientativos.</p>${body}`);
}

/** Una prueba de campo: última marca, mejor marca y mini gráfica de evolución. */
function fieldTile(app, test) {
  const info = FIELD_MARKS[test];
  const { series, last, best } = fieldStats(app.state, test, app.date);
  const title = `ft-tile-${test}-title`;
  let body;
  if (!last) {
    body = `<p class="ft-tile-empty">Sin marcas todavía.</p>`;
  } else {
    const summary = fieldSummary(test, series);
    const stage = test === "ir1" ? ir1Stage(last.value) : null;
    const vo2 = test === "ir1" ? ir1Vo2(last.value) : null;
    const list = [...series].reverse().slice(0, 12);
    body =
      `<dl class="ft-tile-figs"><div><dt>Última</dt><dd><b>${esc(fieldMarkText(test, last.value))}</b><small>${esc(shortDate(last.date))}</small></dd></div>` +
      `<div class="is-best"><dt>Mejor</dt><dd><b>${esc(fieldMarkText(test, best.value))}</b><small>${esc(shortDate(best.date))}</small></dd></div></dl>` +
      (stage ? `<p class="ft-tile-extra">Nivel ${esc(stage.label)}${vo2 ? ` · VO2máx estimado ${num(vo2, 1)} ml/kg/min` : ""}</p>` : "") +
      (series.length > 1
        ? `<p class="sr-only">${esc(summary)}</p>` +
          chartWithTable({
            svg: slot("field-" + test, (w, h, opts) =>
              lineChart({
                ...opts,
                points: series.map((p) => ({ x: p.date, y: p.value })),
                width: w,
                height: 140,
                label: summary,
                formatY: (v) => num(v, info.digits),
                formatX: shortDate,
                className: "ft-mini",
              }),
            ),
            table: dataTable({
              caption: info.name,
              headers: ["Fecha", `Marca (${info.unit})`],
              rows: list.map((p) => [fullDate(p.date), num(p.value, info.digits)]),
            }),
          })
        : `<p class="hint">Repite la prueba en unas semanas para ver la evolución.</p>`);
  }
  return `<li class="ft-tile fx-flat" id="ft-tile-${test}" aria-labelledby="${title}"><h3 id="${title}">${esc(info.name)}</h3>${body}</li>`;
}

function fieldCard(app) {
  const options = FIELD_ORDER.map((k) => `<option value="${k}">${esc(FIELD_MARKS[k].name)} (${FIELD_MARKS[k].unit})</option>`).join("");
  return (
    `<section class="card fx-glass ft-card" aria-labelledby="field-title" data-reveal><h2 id="field-title" tabindex="-1">Rendimiento en el campo</h2>` +
    `<p class="muted">Compara tus marcas usando la misma superficie, calentamiento y método de medición. Una mejora no demuestra por sí sola que el gimnasio la haya causado.</p>` +
    `<div class="ft-actions">` +
    `<button type="button" class="btn fx-btn fx-btn-gold" id="ft-open-ir1" data-ft-open="ir1">${icon("bolt", 20)} Test intermitente</button>` +
    `<button type="button" class="btn ghost fx-btn" id="ft-open-sprint" data-ft-open="sprint30">${icon("clock", 20)} Cronómetro de sprint</button></div>` +
    `<p class="hint">El test se hace con pitidos: sube el volumen. Necesitas unos 30 m de espacio y conos.</p>` +
    `<ul class="ft-tiles">${FIELD_ORDER.map((test) => fieldTile(app, test)).join("")}</ul>` +
    `<details class="ft-manual"><summary>Anotar una marca a mano</summary>` +
    `<form id="fieldtest" class="inlineform" novalidate><div class="field"><label for="field-test">Prueba</label><select id="field-test" name="test">${options}</select></div>` +
    `<div class="field"><label for="field-mark">Marca</label><input id="field-mark" name="mark" type="text" inputmode="decimal" autocomplete="off" required ${describedBy("fieldtest", "mark", "field-mark-hint")}>` +
    `<span class="hint" id="field-mark-hint">${esc(fieldHint(FIELD_ORDER[0]))}</span>${errorSlot("fieldtest", "mark")}</div>` +
    `<button class="${btnClass("btn")}" type="submit">Guardar marca</button></form>` +
    `<p class="hint">Se guardará para el ${esc(longDate(app.date))}.</p></details>` +
    `</section>`
  );
}

/** «Tu semana»: resumen e imagen para compartir. */
function shareCard(app) {
  const end = shift(monday(app.date), 6);
  const summary = safe(
    () => weekSummary({ state: app.state, date: app.date, gym: app.modules.gym, food: app.modules.food, ctx: app.ctx(end), dayFor: app.dayFor }),
    null,
  );
  return summary ? shareCardHTML(summary) : "";
}

function recordsCard(app) {
  const res = personalRecords(app.modules.gym, app.state, 8);
  const body = res.items.length
    ? `<ul class="records">${res.items
        .map(
          (r) =>
            `<li><span class="recicon" aria-hidden="true">${icon("flame", 18)}</span><span><b>${esc(r.name)}${r.variant && r.variant !== "base" ? ` <small>(${esc(r.variant)})</small>` : ""}</b>` +
            `<small>${esc(kindLabel(r.kind))} · ${esc(fullDate(r.date))}</small></span><strong>${num(r.value, 2)} ${esc(r.unit)}</strong></li>`,
        )
        .join("")}</ul>`
    : empty(
        "Todavía no hay récords",
        res.available ? "Aparecerán cuando registres cargas y repeticiones en tus sesiones." : "La lista de récords no está disponible en esta versión.",
      );
  return card("records-title", `<h2 id="records-title">Récords personales</h2>${body}`);
}

export function progressHTML(app) {
  builders = new Map();
  return (
    heading("Progreso", "Tus registros y tendencias hasta la fecha seleccionada.") +
    statsStrip(app) +
    weekCard(app) +
    shareCard(app) +
    historyCard(app) +
    weightCard(app) +
    volumeCard(app) +
    footballCards(app, slot) +
    nutritionCard(app) +
    fieldCard(app) +
    recordsCard(app)
  );
}

export function bindProgress(root, app, { enter = false } = {}) {
  fillCharts(root, { enter });
  bindFootball(root, app);
  const weight = root.querySelector("#weight");
  if (weight) {
    autoClear(weight);
    weight.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(weight);
      const result = recordWeight(app.state, { date: app.date, kg: f.get("kg"), note: f.get("note") }, app.today);
      if (!result.ok) return showErrors(weight, { [result.field]: result.error });
      if (!app.save()) return;
      app.render({ focus: "#weight-kg" });
      app.notice(`Peso guardado: ${fmtKg(result.kg)}.${result.profileUpdated ? " Se ha actualizado el peso de tu perfil." : ""}`, { kind: "success" });
      confirmButton(root.querySelector('#weight [type="submit"]'));
    });
  }
  const field = root.querySelector("#fieldtest");
  if (field) {
    autoClear(field);
    const hint = field.querySelector("#field-mark-hint");
    field.querySelector("#field-test")?.addEventListener("change", (e) => {
      if (hint) hint.textContent = fieldHint(e.target.value);
      field.querySelector("#field-mark").inputMode = e.target.value === "ir1" ? "numeric" : "decimal";
    });
    field.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(field);
      const parsed = parseFieldEntry({ test: f.get("test"), mark: f.get("mark") });
      if (!parsed.ok) return showErrors(field, parsed.errors);
      const { test, mark } = parsed.value;
      const saved = saveFieldMark(app.state, app.date, test, mark);
      if (!saved.ok) return showErrors(field, { mark: "No se pudo guardar esa marca." });
      if (!app.save()) return saved.undo();
      app.render();
      // El formulario está dentro de un desplegable: se reabre para devolver el foco al campo.
      const form = root.querySelector("#fieldtest");
      form?.closest("details")?.setAttribute("open", "");
      const select = form?.querySelector("#field-test");
      if (select) {
        select.value = test;
        select.dispatchEvent(new Event("change"));
      }
      form?.querySelector("#field-mark")?.focus();
      const info = FIELD_MARKS[test];
      app.notice(
        saved.compare.isBest
          ? `¡Nueva mejor marca! ${info.name}: ${fieldMarkText(test, mark)}.`
          : `${info.name}: ${fieldMarkText(test, mark)} guardado. ${compareText(test, mark, saved.compare)}`,
        { kind: "success" },
      );
      confirmButton(form?.querySelector('[type="submit"]'));
      if (saved.compare.isBest) celebrate(root.querySelector(`#ft-tile-${test}`), { count: 22 });
    });
  }
  root.addEventListener(
    "click",
    (e) => {
      const open = e.target.closest("[data-ft-open]");
      if (open) return void openFieldTest(app, open.dataset.ftOpen, open);
      if (e.target.closest("[data-share-week]")) return void openWeekShare(app);
      const del = e.target.closest("[data-weight-del]");
      if (!del) return;
      const date = del.dataset.weightDel;
      const result = removeWeight(app.state, date);
      if (!result.ok || !app.save()) return;
      app.notice(`Peso del ${fullDate(date)} borrado.${result.profileUpdated ? " Tu perfil vuelve al pesaje anterior." : ""}`, { kind: "success" });
      app.render({ focus: "#weight-title" });
    },
    { signal: app.signal },
  );
}
