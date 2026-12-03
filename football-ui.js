/* football-ui.js — interfaz de la carga del futbolista y de la ficha de partido.
 *
 * Genera HTML como texto (sin estado propio salvo el color de zona mostrado) y enlaza
 * los eventos. La lógica está en football.js (pura y probada).
 *   matchDayCard(app)          Mi panel: invitación o resumen del partido/entreno del día
 *   loadCard(app)              Mi panel: «Carga de la semana» (medidor, barras por día, consejo)
 *   footballCards(app, slot)   Progreso: «Temporada» y «Carga por semanas» (slot de progress.js)
 *   bindFootball(root, app)    abre la ficha ([data-fb-open]) y anima el color de la zona
 *   openSessionDialog(app, date, { focus })   ficha en diálogo: alta, edición y borrado
 */
import { days, weekday, asDate, shift } from "./planner.js";
import { icon } from "./icons.js";
import { esc, num, plural, shortDate, fullDate, longDate } from "./format.js";
import { barHTML, btnClass, countHTML, emptyState, ringHTML } from "./ui.js";
import { openDialog } from "./dialog.js";
import { celebrate, pop } from "./motion.js";
import { autoClear, describedBy, errorSlot, showErrors } from "./forms.js";
import { barChart, chartWithTable, dataTable } from "./charts.js";
import {
  FEEL_LABELS,
  KINDS,
  LIMITS,
  NOT_MEDICAL,
  PAIN_ZONES,
  POSITIONS,
  RESULT_LABELS,
  RPE_LABELS,
  ZONE_LIMITS,
  getSession,
  isMinutesRecord,
  lastPosition,
  loadReport,
  parseSession,
  nextMatchIn,
  removeSession,
  resultOf,
  saveSession,
  seasonSummary,
  sessionLoad,
  sleepFeel,
  weeklyLoads,
} from "./football.js";

/* ------------------------------- iconos ------------------------------- */
// Mismo trazo que icons.js (24×24, línea de 1,7, extremos redondeados).
const FB_PATHS = {
  stopwatch: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6m6.2.8 1.6-1.6"/>',
  gauge: '<path d="M3.5 16a8.5 8.5 0 1 1 17 0"/><path d="m12 16 4.5-5.5"/><circle cx="12" cy="16" r="1.2"/>',
  cone: '<path d="M9.2 4h5.6l3.9 15H5.3zM7.7 9.5h8.6M6.3 14.5h11.4M3 19.5h18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zm9.5-13.5 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
export const fbIcon = (name, size = 20) =>
  name === "ball"
    ? icon("ball", size)
    : `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${FB_PATHS[name] || ""}</svg>`;
const kindIcon = (kind, size) => fbIcon(kind === "match" ? "ball" : "cone", size);

/* ------------------------------ utilidades ------------------------------ */
const ua = (n) => `${num(Math.round(n), 0)} UA`;
const dm = (d) => `${asDate(d).getDate()}/${asDate(d).getMonth() + 1}`;
const dayName = (d) => days[weekday(d)].toLowerCase();
const LETTERS = ["L", "M", "X", "J", "V", "S", "D"];
const PART_LABELS = { gym: "gimnasio", team: "entreno con el equipo", match: "partido" };
const scoreText = (s) => `${s.goalsFor}–${s.goalsAgainst}`;

/** Último --pct mostrado de un indicador (lo recuerda ui.js; 0 al entrar en la pantalla). */
export function shownPct(key) {
  const m = /--pct:([0-9.]+)/.exec(barHTML(key, 0));
  return m ? Number(m[1]) : 0;
}
// Zona que se ve ahora en el medidor: al repintar, el color pasa de esta a la nueva con transición.
let shownZone = "none";

/* ======================= Mi panel: ficha del día ======================= */
function factsHTML(s) {
  const facts = [
    [fbIcon("stopwatch", 16) + " Minutos", `${num(s.minutes, 0)} min`],
    ["Esfuerzo", `${s.rpe}/10 · ${RPE_LABELS[s.rpe]}`],
    ...(s.feel ? [["Sensación", FEEL_LABELS[s.feel]]] : []),
    ["Carga", ua(sessionLoad(s))],
  ];
  return `<dl class="fb-facts">${facts.map(([k, v]) => `<div class="fx-flat"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
}

function resultHTML(s, date) {
  const r = resultOf(s);
  if (!r) return "";
  return (
    `<p class="fb-result fb-res-${r}" data-fb-result="${date}"><span class="fb-res-mark" aria-hidden="true">${RESULT_LABELS[r][0]}</span>` +
    `<span>${RESULT_LABELS[r]}</span> <b>${scoreText(s)}</b></p>`
  );
}

function painHTML(list) {
  if (!list?.length) return "";
  return `<p class="fb-painline"><span class="muted">Molestias:</span> ${list.map((z) => `<span class="fb-tag">${esc(PAIN_ZONES[z])}</span>`).join(" ")}</p>`;
}

/** Tarjeta del día: resumen si hay ficha; invitación si el plan marca partido o entreno con el equipo. */
export function matchDayCard(app) {
  const { date, today } = app;
  const s = getSession(app.state, date);
  const planned = app.dayFor(date);
  const plannedKind = planned === "match" ? "match" : planned === "football" ? "team" : "";
  if (!s && !plannedKind) return "";
  const kind = s ? s.kind : plannedKind;
  const when = date === today ? "de hoy" : `del ${dayName(date)}`;
  const eyebrow = kind === "match" ? "FICHA DEL PARTIDO" : "ENTRENO CON EL EQUIPO";
  const open = (label, style) =>
    `<button type="button" class="${btnClass(style)}" data-fb-open="${date}" data-fb-focus="#fb-day-title">${fbIcon(s ? "edit" : "plus", 18)} ${esc(label)}</button>`;
  let body;
  if (s) {
    const extra = [
      s.position ? POSITIONS[s.position] : "",
      s.goals ? plural(s.goals, "gol", "goles") : "",
      s.assists ? plural(s.assists, "asistencia", "asistencias") : "",
    ].filter(Boolean);
    body =
      `<h2 id="fb-day-title" tabindex="-1">${kind === "match" ? "Partido" : "Entreno"} ${esc(when)}</h2>` +
      resultHTML(s, date) +
      factsHTML(s) +
      (extra.length ? `<p class="fb-extra">${esc(extra.join(" · "))}</p>` : "") +
      painHTML(s.pain) +
      (s.notes ? `<p class="fb-notes muted">«${esc(s.notes)}»</p>` : "") +
      `<div class="rowactions">${open(kind === "match" ? "Editar el partido" : "Editar el entreno", "ghost")}</div>`;
  } else if (date > today) {
    body =
      `<h2 id="fb-day-title" tabindex="-1">${kind === "match" ? "Día de partido" : "Entreno con el equipo"}</h2>` +
      `<p class="muted">Cuando termine, anota aquí los minutos, el esfuerzo y cómo te encontraste: así la carga de la semana incluye el fútbol.</p>`;
  } else {
    body =
      `<h2 id="fb-day-title" tabindex="-1">${kind === "match" ? "¿Cómo fue el partido?" : "Anota el entreno con el equipo"}</h2>` +
      `<p class="muted">Minutos, esfuerzo y sensaciones en menos de un minuto. Así la carga de la semana tiene en cuenta el fútbol, no solo el gimnasio.</p>` +
      `<div class="rowactions">${open(kind === "match" ? "Anotar el partido" : "Anotar el entreno", "btn")}</div>`;
  }
  return (
    `<section class="card fx-glass fb-day${s ? "" : " fb-invite"}" aria-labelledby="fb-day-title" data-reveal>` +
    `<span class="eyebrow">${kindIcon(kind, 16)} ${eyebrow}</span>${body}</section>`
  );
}

/* ===================== Mi panel: carga de la semana ===================== */
function dayBarsHTML(report, app) {
  const w = report.current;
  const max = Math.max(1, ...w.days.map((d) => d.total));
  const cols = w.days
    .map((d, i) => {
      const parts = ["match", "team", "gym"].filter((k) => d[k] > 0);
      const segs = parts.map((k) => `<i class="fb-seg fb-seg-${k}" style="flex-grow:${d[k]}"></i>`).join("");
      const key = `fb-day-${i}`;
      const cls = ["fb-col", d.date === app.date ? "is-selected" : "", d.date === app.today ? "is-today" : "", d.missingRpe && !d.total ? "is-missing" : ""]
        .filter(Boolean)
        .join(" ");
      return (
        `<div class="${cls}" style="--i:${i}"><div class="fb-stack" data-ring="${key}" data-pct="${d.total / max}" style="--pct:${shownPct(key)}">${segs}</div>` +
        (d.missingRpe && !d.total ? '<span class="fb-missing">?</span>' : "") +
        `</div>`
      );
    })
    .join("");
  const labels = w.days
    .map((d, i) => `<span class="${d.date === app.date ? "is-selected" : ""}${d.date === app.today ? " is-today" : ""}">${LETTERS[i]}</span>`)
    .join("");
  const alt =
    `Carga por día de la semana del ${shortDate(w.start)} al ${shortDate(w.end)}: ` +
    w.days
      .map((d) => {
        const parts = ["gym", "team", "match"].filter((k) => d[k] > 0);
        const name = dayName(d.date);
        if (!d.total) return `${name}, sin carga${d.missingRpe ? " (gimnasio sin esfuerzo anotado)" : ""}`;
        const detail =
          parts.length === 1 ? ` de ${PART_LABELS[parts[0]]}` : ` (${parts.map((k) => `${PART_LABELS[k]} ${ua(d[k])}`).join(" y ")})`;
        return `${name}, ${ua(d.total)}${detail}${d.estimated ? ", duración del gimnasio estimada" : ""}`;
      })
      .join("; ") +
    `. Total de la semana: ${ua(w.total)}.`;
  const legend =
    `<ul class="legend fb-legend" aria-label="Leyenda de las barras">` +
    [
      ["gym", "Gimnasio"],
      ["team", "Entreno con el equipo"],
      ["match", "Partido"],
    ]
      .map(([k, label]) => `<li><span class="fb-swatch fb-seg-${k}" aria-hidden="true"></span>${label}</li>`)
      .join("") +
    `</ul>`;
  const cell = (d, k) => {
    if (k === "gym" && d.missingRpe && !d.gym) return "Sin esfuerzo";
    if (!d[k]) return "—";
    return num(d[k], 0) + (k === "gym" && d.estimated ? " (estimada)" : "");
  };
  const table = dataTable({
    caption: `Carga por día (UA), semana del ${shortDate(w.start)}`,
    headers: ["Día", "Gimnasio", "Equipo", "Partido", "Total"],
    rows: w.days.map((d) => [`${days[weekday(d.date)]} ${asDate(d.date).getDate()}`, cell(d, "gym"), cell(d, "team"), cell(d, "match"), num(d.total, 0)]),
  });
  return (
    `<figure class="fb-days" role="img" aria-label="${esc(alt)}"><div class="fb-days-plot" aria-hidden="true">${cols}</div>` +
    `<div class="fb-days-labels" aria-hidden="true">${labels}</div></figure>` +
    legend +
    `<details class="chartdata"><summary>Ver los datos en una tabla</summary>${table}</details>`
  );
}

function gaugeHTML(report) {
  const zone = report.zone || "none";
  const pct = report.ratio === null ? 0 : Math.min(report.ratio / 2, 1);
  const from = shownPct("fb-acwr") > 0 ? shownZone : "none";
  shownZone = zone;
  return (
    `<div class="fb-gauge" data-zone="${from}" data-zone-to="${zone}">${ringHTML("fb-acwr", pct)}` +
    // franja «en tu rango» (0,8–1,3) dentro del medidor
    `<svg class="fb-band" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="14.5" pathLength="1" ` +
    `stroke-dasharray="${((ZONE_LIMITS.high - ZONE_LIMITS.low) / 2) * 0.75} 1" stroke-dashoffset="${-(ZONE_LIMITS.low / 2) * 0.75}"/></svg>` +
    `<span aria-hidden="true">${report.ratio === null ? "<b>—</b>" : countHTML("fb-acwr", report.ratio, { decimals: 2 })}<small>${report.ratio === null ? "sin datos" : "× tu media"}</small></span></div>`
  );
}

/** Tarjeta «Carga de la semana»: medidor de la relación aguda:crónica, barras por día y consejo. */
export function loadCard(app) {
  const { state, date, today } = app;
  const report = loadReport(state, date, today);
  const w = report.current;
  const zone = report.zone || "none";
  const nothing = !w.hasData && !w.missingRpe && report.weeksWithData === 0;
  const next = nextMatchIn(state, date);
  const nextText =
    next === null ? "" : next === 0 ? "Hoy hay partido." : next === 1 ? "Mañana hay partido." : `Próximo partido: el ${dayName(shift(date, next))} (en ${next} días).`;
  const canLog = date <= today && !getSession(state, date) && !["match", "football"].includes(app.dayFor(date));
  const summary =
    `<p class="fb-zone" data-zone="${zone}">${esc(report.label)}</p>` +
    `<p class="fb-week-ua"><b>${ua(w.total)}</b> <span>esta semana</span></p>` +
    `<p class="muted fb-week-avg">${report.enough ? `Media de las 4 semanas anteriores: ${ua(report.chronic)}.` : `Semanas anteriores con registros: ${report.weeksWithData} de 4.`}</p>`;
  const sr =
    `<p class="sr-only">${report.enough ? `Relación entre la carga de esta semana y tu media: ${num(report.ratio, 2)}. Zona: ${esc(report.label)}.` : "Faltan semanas para comparar."}</p>`;
  const body = nothing
    ? emptyState(
        "Aún no hay carga registrada",
        "Valora el esfuerzo (y la duración) al cerrar cada sesión de gimnasio y anota tus partidos y entrenos con el equipo: aquí verás cuánto cargas cada semana.",
      )
    : `<div class="fb-load-top">${gaugeHTML(report)}<div class="fb-load-text">${summary}</div></div>${sr}` +
      dayBarsHTML(report, app) +
      `<div class="fb-advice" data-zone="${zone}" id="fb-advice"><p class="fb-advice-title">${icon(zone === "ok" ? "check" : "leaf", 16)} ${report.enough ? "Consejo para esta semana" : "Cómo funciona"}</p>` +
      `<p>${esc(report.advice)}</p>${nextText ? `<p>${esc(nextText)}</p>` : ""}<p class="muted">${esc(NOT_MEDICAL)} El plan no cambia solo: decides tú.</p></div>` +
      (report.notes.length ? `<ul class="fb-notes-list">${report.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "");
  return (
    `<section class="card fx-glass fb-load" aria-labelledby="fb-load-title" data-reveal><span class="eyebrow">${fbIcon("gauge", 16)} CARGA DEL FUTBOLISTA</span>` +
    `<h2 id="fb-load-title" tabindex="-1">Carga de la semana</h2>` +
    body +
    `<p class="hint">UA (unidades de carga) = minutos × esfuerzo de 1 a 10. Suma gimnasio, entrenos con el equipo y partidos, de lunes a domingo.</p>` +
    (canLog
      ? `<div class="rowactions"><button type="button" class="textbtn" data-fb-open="${date}" data-fb-focus="#fb-load-title">${fbIcon("plus", 18)} Anotar un partido o entreno este día</button></div>`
      : "") +
    `</section>`
  );
}

/* ======================== Progreso: temporada y semanas ======================== */
function recentHTML(list) {
  return (
    `<ul class="fb-matches">` +
    list
      .map((m) => {
        const r = m.result;
        const bits = [`${num(m.minutes, 0)} min`, m.feel ? `sensación ${m.feel}/5` : "", m.goals ? plural(m.goals, "gol", "goles") : "", m.assists ? plural(m.assists, "asistencia", "asistencias") : ""].filter(Boolean);
        const label = `Editar el partido del ${fullDate(m.date)}: ${r ? `${RESULT_LABELS[r].toLowerCase()} ${scoreText(m)}, ` : ""}${bits.join(", ")}`;
        return (
          `<li><button type="button" class="fb-match fx-press" data-fb-open="${m.date}" aria-label="${esc(label)}">` +
          `<span class="fb-res-mark fb-res-${r || "none"}" ${r ? `data-fb-result="${m.date}"` : ""} aria-hidden="true">${r ? RESULT_LABELS[r][0] : "·"}</span>` +
          `<span class="fb-match-text" aria-hidden="true"><b>${esc(shortDate(m.date))}${r ? ` · ${scoreText(m)}` : ""}</b><small>${esc(bits.join(" · "))}</small></span>` +
          `<span class="fb-match-edit" aria-hidden="true">${fbIcon("edit", 18)}</span></button></li>`
        );
      })
      .join("") +
    `</ul>`
  );
}

function seasonCard(app) {
  const { state, date, today } = app;
  const s = seasonSummary(state, date);
  const sleep = sleepFeel(state, date);
  const canLog = date <= today;
  const addButton = canLog
    ? `<button type="button" class="${btnClass("ghost")}" data-fb-open="${date}" data-fb-focus="#fb-season-title">${fbIcon("plus", 18)} Anotar el ${esc(shortDate(date))}</button>`
    : "";
  let body;
  if (!s.matches && !s.teamSessions) {
    body =
      emptyState(
        "Aún no hay partidos esta temporada",
        "Anota cada partido desde Mi panel el día que juegas: minutos, esfuerzo, resultado y sensaciones. Aquí verás el resumen de la temporada.",
      ) + (addButton ? `<div class="rowactions">${addButton}</div>` : "");
  } else {
    const kpis = [
      ["fb-k-matches", s.matches, "Partidos"],
      ["fb-k-minutes", s.minutes, "Minutos"],
      ["fb-k-goals", s.goals, "Goles"],
      ["fb-k-assists", s.assists, "Asistencias"],
    ]
      .map(([k, v, label]) => `<div class="fb-kpi fx-flat"><dt>${label}</dt><dd>${countHTML(k, v)}</dd></div>`)
      .join("");
    const total = Math.max(1, s.withResult);
    const record = s.withResult
      ? `<div class="fb-wdl"><p><b>${plural(s.wins, "victoria", "victorias")}</b> · ${plural(s.draws, "empate", "empates")} · ${plural(s.losses, "derrota", "derrotas")}` +
        ` <span class="muted">(de ${plural(s.withResult, "partido", "partidos")} con resultado)</span></p>` +
        `<div class="fb-wdl-bar" aria-hidden="true">${[
          ["win", s.wins],
          ["draw", s.draws],
          ["loss", s.losses],
        ]
          .filter(([, n]) => n)
          .map(([k, n]) => `<i class="fb-res-${k}" style="flex-grow:${n / total}"></i>`)
          .join("")}</div></div>`
      : `<p class="muted">Añade el resultado de tus partidos para ver victorias, empates y derrotas.</p>`;
    const lines = [
      s.feelAvg !== null ? `<li><b>Sensación media:</b> ${num(s.feelAvg, 1)} de 5 (${plural(s.feelCount, "partido", "partidos")}).</li>` : "",
      s.pain.length ? `<li><b>Molestias más repetidas:</b> ${s.pain.map((p) => `${esc(p.label)} (${p.count})`).join(", ")}.</li>` : "",
      s.teamSessions ? `<li><b>Entrenos con el equipo:</b> ${s.teamSessions} (${num(s.teamMinutes, 0)} min).</li>` : "",
      `<li><b>Sueño y sensación:</b> ${esc(sleep.text)}</li>`,
    ].join("");
    body =
      `<dl class="fb-kpis">${kpis}</dl><p class="sr-only">${plural(s.matches, "partido", "partidos")}, ${num(s.minutes, 0)} minutos, ${plural(s.goals, "gol", "goles")} y ${plural(s.assists, "asistencia", "asistencias")} esta temporada.</p>` +
      record +
      `<ul class="fb-season-lines">${lines}</ul>` +
      (s.recent.length
        ? `<h3 class="listtitle">Últimos partidos</h3><p class="hint">Pulsa un partido para editarlo.</p>${recentHTML(s.recent)}`
        : "") +
      (addButton && !getSession(state, date) ? `<div class="rowactions">${addButton}</div>` : "");
  }
  return (
    `<section class="card fx-glass fb-season" aria-labelledby="fb-season-title" data-reveal><span class="eyebrow">${fbIcon("ball", 16)} FÚTBOL</span>` +
    `<h2 id="fb-season-title" tabindex="-1">Temporada ${esc(s.label)}</h2>` +
    `<p class="muted">De julio a junio, hasta el ${esc(fullDate(date))}.</p>${body}</section>`
  );
}

function weeksCard(app, slot) {
  const weeks = weeklyLoads(app.state, app.date, 8);
  const withData = weeks.filter((w) => w.hasData);
  let body;
  if (!withData.length) {
    body = emptyState(
      "Todavía no hay carga registrada",
      "Cuando valores el esfuerzo de tus sesiones y anotes partidos y entrenos, aquí verás la carga de las últimas 8 semanas.",
    );
  } else {
    const avg = Math.round(withData.reduce((t, w) => t + w.total, 0) / withData.length);
    const best = withData.reduce((a, b) => (b.total > a.total ? b : a));
    const summary =
      `Carga semanal de las últimas 8 semanas: ${plural(withData.length, "semana", "semanas")} con registros y una media de ${ua(avg)}. ` +
      `Semana más alta: la del ${shortDate(best.start)}, con ${ua(best.total)}.`;
    body =
      `<p class="chart-summary">${esc(summary)}</p>` +
      `<ul class="legend" aria-label="Leyenda"><li><span class="swatch swatch-bar" aria-hidden="true"></span>Carga de la semana</li>` +
      `<li><span class="swatch swatch-target" aria-hidden="true"></span>Media (${ua(avg)})</li><li><span class="swatch swatch-missing" aria-hidden="true"></span>Sin registro</li></ul>` +
      chartWithTable({
        svg: slot("fb-weeks", (width, height, opts) =>
          barChart({
            ...opts,
            bars: weeks.map((x) => ({ label: dm(x.start), value: x.hasData ? x.total : null, target: avg })),
            width,
            height,
            label: `${summary} Eje vertical: unidades de carga (minutos × esfuerzo). La marca discontinua es la media de las semanas con registros.`,
            formatY: (v) => num(v, 0),
          }),
        ),
        table: dataTable({
          caption: "Carga por semana (UA)",
          headers: ["Semana del", "Gimnasio", "Equipo", "Partido", "Total"],
          rows: weeks.map((x) => [
            longDate(x.start),
            num(x.gym, 0),
            num(x.team, 0),
            num(x.match, 0),
            x.hasData ? num(x.total, 0) : "Sin registro",
          ]),
        }),
      }) +
      (weeks.some((w) => w.missingRpe) ? `<p class="hint">Las sesiones de gimnasio sin esfuerzo anotado no cuentan.</p>` : "");
  }
  return (
    `<section class="card fx-glass fb-weeks" aria-labelledby="fb-weeks-title" data-reveal><h2 id="fb-weeks-title">Carga por semanas</h2>` +
    `<p class="muted">Gimnasio, entrenos con el equipo y partidos (minutos × esfuerzo), de la semana más antigua a la más reciente.</p>${body}</section>`
  );
}

/** Tarjetas de Progreso. `slot(id, build)` es el registro de gráficos de progress.js. */
export function footballCards(app, slot) {
  return seasonCard(app) + weeksCard(app, slot);
}

/* ============================== ficha (diálogo) ============================== */
function scaleHTML(name, legend, low, high, max, value, { optional = false, labels = {} } = {}) {
  const opts = Array.from({ length: max }, (_, i) => i + 1)
    .map(
      (n) =>
        `<label><input type="radio" name="${name}" value="${n}" ${value === n ? "checked" : ""}><span><span class="sr-only">${n} de ${max}${labels[n] ? ", " + esc(labels[n]) : ""}</span><span aria-hidden="true">${n}</span></span></label>`,
    )
    .join("");
  return (
    `<fieldset class="scale fb-scale" ${describedBy("fb", name, `fb-${name}-help`)}><legend>${legend}${optional ? " <small>(opcional)</small>" : ""}</legend>` +
    `<p class="scale-help" id="fb-${name}-help"><span>1 = ${low}</span><span>${max} = ${high}</span></p><div class="scale-opts">${opts}</div>${errorSlot("fb", name)}</fieldset>`
  );
}
const numField = (name, label, value, hint = "") =>
  `<div class="field"><label for="fb-${name}">${label}</label><input id="fb-${name}" name="${name}" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" value="${esc(value)}" ${describedBy("fb", name, hint ? `fb-${name}-hint` : "")}>` +
  (hint ? `<span class="hint" id="fb-${name}-hint">${hint}</span>` : "") +
  `${errorSlot("fb", name)}</div>`;
const rpeText = (n) => (n ? `${n} de 10 · ${RPE_LABELS[n]}` : "Sin elegir");
const minutesLabel = (kind) => (kind === "match" ? "Minutos jugados" : "Minutos de entreno");
const minutesHint = (kind) =>
  kind === "match" ? "De 0 a 150, los que estuviste en el campo (0 si no saliste)." : "De 0 a 150, la duración del entreno.";

/** Formulario de la ficha (HTML). `s` es la ficha guardada (o null); `kind` y `position`, los valores propuestos. */
export function sessionFormHTML({ date, s = null, kind = "match", position = "" }) {
  const v = (k) => (s && s[k] !== undefined ? String(s[k]) : "");
  const k = s?.kind || kind;
  const pos = s ? s.position || "" : position;
  const kinds = Object.entries(KINDS)
    .map(
      ([key, label]) =>
        `<label><input type="radio" name="kind" value="${key}" ${key === k ? "checked" : ""}><span>${kindIcon(key, 20)}${esc(label)}</span></label>`,
    )
    .join("");
  const positions =
    `<option value="">Sin indicar</option>` +
    Object.entries(POSITIONS)
      .map(([key, label]) => `<option value="${key}" ${key === pos ? "selected" : ""}>${label}</option>`)
      .join("");
  const chips = Object.entries(PAIN_ZONES)
    .map(
      ([key, label]) =>
        `<label class="fb-chip"><input type="checkbox" name="pain" value="${key}" ${s?.pain?.includes(key) ? "checked" : ""}>` +
        `<span><svg class="fb-chip-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>${label}</span></label>`,
    )
    .join("");
  const notes = s?.notes || "";
  return (
    `<p class="fb-intro" id="fb-intro">${esc(longDate(date))}. Se guarda solo en este dispositivo.</p>${errorSlot("fb", "date")}` +
    `<fieldset class="fb-kind" ${describedBy("fb", "kind")}><legend>Tipo de sesión</legend><div class="fb-kind-opts">${kinds}</div>${errorSlot("fb", "kind")}</fieldset>` +
    numField("minutes", `<span data-fb-minutes-label>${minutesLabel(k)}</span>`, v("minutes"), `<span data-fb-minutes-hint>${minutesHint(k)}</span>`) +
    scaleHTML("rpe", "Esfuerzo de la sesión", "muy suave", "máximo", 10, s?.rpe, { labels: RPE_LABELS }) +
    `<p class="hint fb-rpe-text" id="fb-rpe-text" aria-hidden="true">${esc(rpeText(s?.rpe))}</p>` +
    `<div class="fb-match-only" ${k === "match" ? "" : "hidden"}>` +
    `<div class="field"><label for="fb-position">Posición <small>(opcional)</small></label><select id="fb-position" name="position" ${describedBy("fb", "position")}>${positions}</select>${errorSlot("fb", "position")}</div>` +
    `<fieldset class="fb-pair"><legend>Resultado <small>(opcional)</small></legend><div class="fb-pair-grid">` +
    numField("goalsFor", "A favor", v("goalsFor")) +
    numField("goalsAgainst", "En contra", v("goalsAgainst")) +
    `</div></fieldset>` +
    `<fieldset class="fb-pair"><legend>Tu aportación <small>(opcional)</small></legend><div class="fb-pair-grid">` +
    numField("goals", "Goles", v("goals")) +
    numField("assists", "Asistencias", v("assists")) +
    `</div></fieldset></div>` +
    scaleHTML("feel", "¿Cómo te encontraste?", "muy mal", "muy bien", 5, s?.feel, { optional: true, labels: FEEL_LABELS }) +
    `<fieldset class="fb-chips" ${describedBy("fb", "pain", "fb-pain-help")}><legend>Molestias <small>(opcional)</small></legend>` +
    `<p class="hint" id="fb-pain-help">Marca las zonas donde notaste molestias. Puedes elegir varias.</p><div class="fb-chip-list">${chips}</div>${errorSlot("fb", "pain")}</fieldset>` +
    `<div class="field"><label for="fb-notes">Notas <small>(opcional)</small></label><textarea id="fb-notes" name="notes" rows="2" maxlength="${LIMITS.notes}" ${describedBy("fb", "notes", "fb-notes-count")}>${esc(notes)}</textarea>` +
    `<span class="hint" id="fb-notes-count">${notes.length} de ${LIMITS.notes} caracteres</span>${errorSlot("fb", "notes")}</div>`
  );
}

/** Valores del formulario tal cual (texto), para parseSession. */
function readForm(form) {
  const f = new FormData(form);
  const raw = {};
  for (const key of ["kind", "minutes", "rpe", "position", "goalsFor", "goalsAgainst", "goals", "assists", "feel", "notes"]) raw[key] = f.get(key) ?? "";
  raw.pain = f.getAll("pain");
  return raw;
}

/** Mensaje del aviso tras guardar. */
export function savedMessage(s, { record = false } = {}) {
  const r = resultOf(s);
  const what = s.kind === "match" ? "Partido guardado" : "Entreno guardado";
  const parts = [r ? `${RESULT_LABELS[r].toLowerCase()} ${scoreText(s)}` : "", `${num(s.minutes, 0)} min`, `carga ${ua(sessionLoad(s))}`].filter(Boolean);
  return `${what}: ${parts.join(", ")}.${record ? " ¡Tu récord de minutos en un partido!" : ""}`;
}

function afterRender(app, date, focus) {
  // Si el elemento a enfocar ya no existe (p. ej. tras borrar), el foco va al título de la tarjeta o de la página.
  const main = document.querySelector("main");
  if (!main?.contains(document.activeElement) || document.activeElement === main)
    (document.querySelector(focus) || document.querySelector("#fb-day-title, #fb-load-title, #fb-season-title, #page-title"))?.focus();
}

/**
 * Ficha en diálogo para `date`: alta o edición, con validación y borrado con confirmación.
 * `focus`: selector que recibe el foco tras guardar (el diálogo devuelve el foco al botón que lo abrió).
 */
export function openSessionDialog(app, date, { focus = "#page-title" } = {}) {
  const existing = getSession(app.state, date);
  const planned = app.dayFor(date);
  const kind = existing?.kind || (planned === "football" ? "team" : "match");
  let raw = null;
  const actions = [
    { value: "cancel", label: "Cancelar", kind: "ghost" },
    ...(existing ? [{ value: "delete", label: "Borrar ficha", kind: "danger" }] : []),
    { value: "save", label: existing ? "Guardar cambios" : "Guardar", kind: "primary" },
  ];
  return openDialog({
    title: existing ? `Editar la ficha` : `Nueva ficha de fútbol`,
    body: sessionFormHTML({ date, s: existing, kind, position: lastPosition(app.state, date) }),
    actions,
    className: "fb-sheet",
    onOpen(dialog) {
      const form = dialog.querySelector("form");
      if (!form) return;
      dialog.setAttribute("aria-describedby", "fb-intro");
      autoClear(form);
      const save = form.querySelector('button[value="save"]');
      form.addEventListener("change", (e) => {
        const t = e.target;
        if (t.name === "kind") {
          const match = t.value === "match";
          form.querySelector(".fb-match-only").hidden = !match;
          form.querySelector("[data-fb-minutes-label]").textContent = minutesLabel(t.value);
          form.querySelector("[data-fb-minutes-hint]").textContent = minutesHint(t.value);
        } else if (t.name === "rpe") form.querySelector("#fb-rpe-text").textContent = rpeText(Number(t.value));
      });
      form.addEventListener("input", (e) => {
        if (e.target.name === "notes") form.querySelector("#fb-notes-count").textContent = `${e.target.value.length} de ${LIMITS.notes} caracteres`;
      });
      // Intro en un campo = guardar (sin esto, el envío implícito pulsaría «Cancelar», el primer botón).
      form.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
        e.preventDefault();
        form.requestSubmit ? form.requestSubmit(save) : save.click();
      });
      form.addEventListener("submit", (e) => {
        if (e.submitter?.value !== "save") return;
        const values = readForm(form);
        const check = parseSession(values, date, app.today);
        if (!check.ok) {
          e.preventDefault();
          showErrors(form, check.errors);
          return;
        }
        raw = values;
      });
    },
  }).then((answer) => {
    if (answer === "delete") return confirmDelete(app, date, focus);
    if (answer !== "save" || !raw) return null;
    const record = raw.kind === "match" && existing?.minutes !== Number(raw.minutes) && isMinutesRecord(app.state, date, Number(raw.minutes));
    const before = existing ? { ...existing } : null;
    const result = saveSession(app.state, date, raw, app.today);
    if (!result.ok) return null;
    if (!app.save()) {
      // No se pudo guardar: el estado vuelve a como estaba.
      if (before) app.state.football.sessions[date] = before;
      else removeSession(app.state, date);
      return null;
    }
    app.render({ focus });
    afterRender(app, date, focus);
    const s = result.value;
    const win = resultOf(s) === "win";
    const target = document.querySelector(`[data-fb-result="${date}"]`) || document.querySelector(focus);
    if (target) pop(target);
    if (target && (win || record)) celebrate(target, { count: record && win ? 26 : 18 });
    app.notice(savedMessage(s, { record }), { kind: "success" });
    return s;
  });
}

function confirmDelete(app, date, focus) {
  const s = getSession(app.state, date);
  if (!s) return Promise.resolve(null);
  return openDialog({
    title: "Borrar la ficha",
    body:
      `<p>Se borrarán los minutos, el esfuerzo y el resto de datos del ${s.kind === "match" ? "partido" : "entreno"} del ${esc(longDate(date))}. La carga de esa semana dejará de incluirlo.</p>` +
      `<p>Esta acción no se puede deshacer.</p>`,
    actions: [
      { value: "cancel", label: "Cancelar", kind: "ghost", autofocus: true },
      { value: "confirm", label: "Borrar ficha", kind: "danger" },
    ],
  }).then((answer) => {
    // Si se arrepiente, vuelve a la ficha tal como estaba guardada.
    if (answer !== "confirm") return openSessionDialog(app, date, { focus });
    const before = { ...s };
    removeSession(app.state, date);
    if (!app.save()) {
      app.state.football.sessions[date] = before;
      return null;
    }
    app.render({ focus });
    afterRender(app, date, focus);
    app.notice(`Ficha del ${fullDate(date)} borrada.`, { kind: "success" });
    return null;
  });
}

/* ================================ eventos ================================ */
/** Enlaza los botones [data-fb-open] y la transición de color del medidor. */
export function bindFootball(root, app) {
  root.addEventListener(
    "click",
    (e) => {
      const b = e.target.closest?.("[data-fb-open]");
      if (!b || !root.contains(b)) return;
      const date = b.dataset.fbOpen;
      openSessionDialog(app, date, { focus: b.dataset.fbFocus || `[data-fb-open="${date}"]` });
    },
    { signal: app.signal },
  );
  const gauge = root.querySelector(".fb-gauge[data-zone-to]");
  if (gauge && gauge.dataset.zone !== gauge.dataset.zoneTo) {
    // dos fotogramas: el primero pinta el color anterior y el segundo inicia la transición
    const swap = () => (gauge.dataset.zone = gauge.dataset.zoneTo);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(swap));
    else swap();
  }
}
