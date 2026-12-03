/* share.js — «Tu semana»: resumen semanal (lógica pura) e imagen para compartir.
 *
 * weekSummary() reúne la semana (lunes–domingo) de la fecha elegida: gimnasio
 * hecho frente a previsto, fútbol (si existe state.football), sueño y energía de
 * los check-ins, adherencia a la proteína y las kcal, cambio de peso y marcas de
 * campo nuevas. Todo es defensivo: los módulos pueden faltar o fallar y cualquier
 * sección del estado puede no existir o venir con otra forma.
 *
 * La imagen (1080×1350, formato vertical de redes) se dibuja en un <canvas> con el
 * estilo Fluid Glass. Por defecto NO incluye el nombre de la persona.
 */
import { monday, shift, asDate } from "./planner.js";
import { esc, num, signed, shortDate } from "./format.js";
import { isDateKey, isRecord } from "./state.js";
import { FIELD_MARKS, fieldMarkText, fieldMarksBetween, nutritionDays, trainingWeeks } from "./insights.js";
import { weightEntries } from "./body.js";
import { openDialog } from "./dialog.js";
import { icon } from "./icons.js";
import { reducedMotion } from "./motion.js";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const round1 = (n) => Math.round(n * 10) / 10;
const mean = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);
const GYM_DAYS = Object.freeze(["strength", "core", "activation"]);
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / DAY_MS);

/** «30 nov – 6 dic» (con el año si la semana no es del año actual o cruza de año). */
export function weekLabel(start, end, currentYear = new Date().getFullYear()) {
  const a = asDate(start);
  const b = asDate(end);
  const year = a.getFullYear() !== b.getFullYear() || b.getFullYear() !== currentYear;
  const fmt = (d, withYear) => d.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) }).replace(/\./g, "");
  return `${fmt(a, year && a.getFullYear() !== b.getFullYear())} – ${fmt(b, year)}`;
}

/* ------------------------------ secciones ------------------------------ */
/** Fútbol de la semana desde state.football.sessions (puede no existir). */
export function footballWeek(football, start, end) {
  const sessions = isRecord(football) && isRecord(football.sessions) ? football.sessions : null;
  if (!sessions) return null;
  const out = { minutes: 0, matches: 0, team: 0, goals: 0, assists: 0, wins: 0, draws: 0, losses: 0, rpe: [] };
  const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 50 ? v : 0);
  for (const [date, value] of Object.entries(sessions)) {
    if (!isDateKey(date) || date < start || date > end) continue;
    for (const s of Array.isArray(value) ? value : [value]) {
      if (!isRecord(s) || (s.kind !== "match" && s.kind !== "team")) continue;
      if (s.kind === "match") out.matches++;
      else out.team++;
      if (isNum(s.minutes) && s.minutes > 0 && s.minutes <= 300) out.minutes += s.minutes;
      if (isNum(s.rpe) && s.rpe >= 0 && s.rpe <= 10) out.rpe.push(s.rpe);
      out.goals += count(s.goals);
      out.assists += count(s.assists);
      if (s.kind === "match" && Number.isInteger(s.goalsFor) && Number.isInteger(s.goalsAgainst) && s.goalsFor >= 0 && s.goalsAgainst >= 0) {
        if (s.goalsFor > s.goalsAgainst) out.wins++;
        else if (s.goalsFor === s.goalsAgainst) out.draws++;
        else out.losses++;
      }
    }
  }
  if (!out.matches && !out.team) return null;
  const rpe = mean(out.rpe);
  return { ...out, minutes: Math.round(out.minutes), rpe: rpe === null ? null : round1(rpe) };
}

/** Media de sueño y energía de los check-ins de la semana. */
export function checkinWeek(checkins, keys) {
  if (!isRecord(checkins)) return null;
  const list = keys.map((d) => checkins[d]).filter((c) => isRecord(c) && isNum(c.sleepHours) && c.sleepHours >= 0 && c.sleepHours <= 16);
  if (!list.length) return null;
  const energy = list.map((c) => c.energy).filter((v) => Number.isInteger(v) && v >= 1 && v <= 5);
  return { count: list.length, sleep: round1(mean(list.map((c) => c.sleepHours))), energy: energy.length ? round1(mean(energy)) : null };
}

/**
 * Adherencia de la semana con los días de nutritionHistory: proteína «en objetivo»
 * si llega al 90 % del objetivo; kcal si queda a ±10 %.
 */
export function nutritionWeek(items) {
  const logged = (Array.isArray(items) ? items : []).filter((d) => isRecord(d) && d.logged === true);
  if (!logged.length) return null;
  const withProtein = logged.filter((d) => isNum(d.targets?.protein) && d.targets.protein > 0);
  const withKcal = logged.filter((d) => isNum(d.targets?.kcal) && d.targets.kcal > 0);
  return {
    loggedDays: logged.length,
    proteinDays: withProtein.length,
    proteinHit: withProtein.filter((d) => d.protein >= d.targets.protein * 0.9).length,
    kcalDays: withKcal.length,
    kcalHit: withKcal.filter((d) => Math.abs(d.kcal - d.targets.kcal) <= d.targets.kcal * 0.1).length,
    avgProtein: Math.round(mean(logged.map((d) => (isNum(d.protein) ? d.protein : 0)))),
    avgKcal: Math.round(mean(logged.map((d) => (isNum(d.kcal) ? d.kcal : 0)))),
  };
}

/**
 * Peso: último pesaje de la semana y cambio frente al último anterior al lunes (si
 * es de las 2 semanas previas) o, si no lo hay, frente al primero de la semana.
 */
export function weightWeek(entries, start, end) {
  const list = Array.isArray(entries) ? entries.filter((e) => isRecord(e) && isDateKey(e.date) && isNum(e.kg)) : [];
  const inWeek = list.filter((e) => e.date >= start && e.date <= end);
  if (!inWeek.length) return null;
  const last = inWeek.at(-1);
  const before = list.filter((e) => e.date < start).at(-1);
  const base = before && daysBetween(before.date, start) <= 14 ? before : inWeek.length > 1 ? inWeek[0] : null;
  return { kg: last.kg, date: last.date, delta: base ? round1(last.kg - base.kg) : null, from: base ? base.date : null };
}

/**
 * Resumen de la semana de `date`.
 * input: { state, date, gym, food, ctx (contexto para nutritionHistory), dayFor(date) -> tipo de sesión }
 */
export function weekSummary({ state, date, gym, food, ctx, dayFor } = {}) {
  const start = monday(isDateKey(date) ? date : new Date().toISOString().slice(0, 10));
  const end = shift(start, 6);
  const keys = Array.from({ length: 7 }, (_, i) => shift(start, i));
  const weeks = trainingWeeks(gym, state, end, 1);
  const week = weeks.items.find((w) => w.weekStart === start) || null;
  let planned = 0;
  if (typeof dayFor === "function")
    for (const d of keys) {
      try {
        if (GYM_DAYS.includes(dayFor(d))) planned++;
      } catch {
        /* calendario no disponible para ese día */
      }
    }
  const sessions = week?.sessions ?? 0;
  let marks = [];
  try {
    marks = fieldMarksBetween(state, start, end);
  } catch {
    marks = [];
  }
  let weight = null;
  try {
    weight = weightWeek(weightEntries(state), start, end);
  } catch {
    weight = null;
  }
  const name = typeof state?.profile?.name === "string" ? state.profile.name.trim().slice(0, 40) : "";
  return {
    start,
    end,
    label: weekLabel(start, end),
    training: {
      available: weeks.available,
      sessions,
      planned,
      goal: Math.max(planned, sessions),
      sets: week?.sets ?? 0,
      volumeKg: Math.round(week?.volumeKg ?? 0),
    },
    football: footballWeek(state?.football, start, end),
    checkins: checkinWeek(state?.checkins, keys),
    nutrition: nutritionWeek(nutritionDays(food, ctx, end, 7).items),
    weight,
    marks,
    name,
  };
}

/* ------------------------------ presentación ------------------------------ */
const plural = (n, one, many) => `${num(n, 0)} ${n === 1 ? one : many}`;

/**
 * Cifras de la imagen y de la tarjeta, en orden de importancia (máximo 6).
 * Cada una: { key, label, value, unit, sub, spoken }.
 */
export function shareTiles(summary) {
  if (!summary) return [];
  const tiles = [];
  const t = summary.training;
  if (t && (t.available || t.goal > 0)) {
    const detail = t.sets
      ? `${plural(t.sets, "serie", "series")}${t.volumeKg > 0 ? ` · ${num(t.volumeKg, 0)} kg movidos` : ""}`
      : "Sin series registradas";
    tiles.push({
      key: "gym",
      label: "Gimnasio",
      value: t.goal ? `${t.sessions}/${t.goal}` : String(t.sessions),
      unit: (t.goal || t.sessions) === 1 ? "sesión" : "sesiones",
      sub: detail,
      spoken:
        `Gimnasio: ${t.goal ? `${t.sessions} de ${t.goal} sesiones previstas` : plural(t.sessions, "sesión", "sesiones")}` +
        (t.sets ? `, ${plural(t.sets, "serie", "series")}${t.volumeKg > 0 ? ` y ${num(t.volumeKg, 0)} kilos de volumen` : ""}` : ", sin series registradas"),
    });
  }
  const f = summary.football;
  if (f) {
    const parts = [];
    if (f.matches) parts.push(plural(f.matches, "partido", "partidos"));
    if (f.team) parts.push(plural(f.team, "entreno", "entrenos"));
    if (f.goals) parts.push(plural(f.goals, "gol", "goles"));
    if (f.assists) parts.push(plural(f.assists, "asistencia", "asistencias"));
    const record = f.wins + f.draws + f.losses ? `${f.wins}V ${f.draws}E ${f.losses}D` : "";
    tiles.push({
      key: "football",
      label: "Fútbol",
      value: num(f.minutes, 0),
      unit: "min",
      sub: [parts.join(" · "), record].filter(Boolean).join(" · "),
      spoken:
        `Fútbol: ${plural(f.minutes, "minuto", "minutos")}, ${parts.join(", ")}` +
        (record ? `; ${plural(f.wins, "victoria", "victorias")}, ${plural(f.draws, "empate", "empates")} y ${plural(f.losses, "derrota", "derrotas")}` : ""),
    });
  }
  const c = summary.checkins;
  if (c) {
    tiles.push({
      key: "sleep",
      label: "Sueño medio",
      value: num(c.sleep, 1),
      unit: "h",
      sub: `${c.energy !== null ? `Energía ${num(c.energy, 1)}/5 · ` : ""}${plural(c.count, "check-in", "check-ins")}`,
      spoken: `Sueño medio: ${num(c.sleep, 1)} horas${c.energy !== null ? `, energía ${num(c.energy, 1)} sobre 5` : ""}`,
    });
  }
  const n = summary.nutrition;
  if (n) {
    if (n.proteinDays)
      tiles.push({
        key: "protein",
        label: "Proteína en objetivo",
        value: `${n.proteinHit}/${n.proteinDays}`,
        unit: "días",
        sub: `Media ${num(n.avgProtein, 0)} g · ${num(n.avgKcal, 0)} kcal`,
        spoken: `Proteína en objetivo ${n.proteinHit} de ${n.proteinDays} días, media de ${n.avgProtein} gramos`,
      });
    else
      tiles.push({
        key: "protein",
        label: "Comidas registradas",
        value: String(n.loggedDays),
        unit: n.loggedDays === 1 ? "día" : "días",
        sub: `Media ${num(n.avgKcal, 0)} kcal · ${num(n.avgProtein, 0)} g de proteína`,
        spoken: `Comidas registradas ${n.loggedDays} días, media de ${n.avgKcal} kilocalorías`,
      });
  }
  const w = summary.weight;
  if (w) {
    tiles.push({
      key: "weight",
      label: w.delta !== null ? "Cambio de peso" : "Peso",
      value: w.delta !== null ? signed(w.delta, 1) : num(w.kg, 1),
      unit: "kg",
      sub: `${num(w.kg, 1)} kg el ${shortDate(w.date)}`,
      spoken:
        w.delta === null
          ? `Peso: ${num(w.kg, 1)} kilos el ${shortDate(w.date)}`
          : `Peso: ${w.delta === 0 ? "sin cambios" : `${w.delta < 0 ? "bajada" : "subida"} de ${num(Math.abs(w.delta), 1)} kilos`}, ${num(w.kg, 1)} kilos el ${shortDate(w.date)}`,
    });
  }
  const marks = Array.isArray(summary.marks) ? summary.marks : [];
  if (marks.length) {
    const bests = marks.filter((m) => m.isBest);
    const shownMark = bests.at(-1) || marks.at(-1);
    const info = FIELD_MARKS[shownMark.test];
    tiles.push({
      key: "marks",
      label: bests.length ? (bests.length === 1 ? "Récord de campo" : "Récords de campo") : marks.length === 1 ? "Marca de campo" : "Marcas de campo",
      value: String(bests.length || marks.length),
      unit: "",
      sub: `${info?.short || "Marca"} ${fieldMarkText(shownMark.test, shownMark.value)}${shownMark.isBest && !bests.length ? " · mejor marca" : ""}`,
      spoken: `${bests.length ? `${bests.length} ${bests.length === 1 ? "récord" : "récords"} de campo` : `${marks.length} ${marks.length === 1 ? "marca" : "marcas"} de campo`}: ${info?.short || ""} ${fieldMarkText(shownMark.test, shownMark.value)}`,
    });
  }
  return tiles.slice(0, 6);
}

/** Texto alternativo de la imagen. El nombre solo aparece si se ha elegido incluirlo. */
export function shareAltText(summary, { includeName = false } = {}) {
  const tiles = shareTiles(summary);
  const who = includeName && summary?.name ? ` de ${summary.name}` : "";
  const head = `Resumen semanal${who} en FitLife, semana del ${summary?.label || ""}.`;
  return tiles.length ? `${head} ${tiles.map((t) => t.spoken).join(". ")}.` : `${head} Aún no hay registros esta semana.`;
}
export const shareFileName = (summary) => `fitlife-semana-${summary?.start || "resumen"}.png`;
export const shareTitle = (summary) => `Mi semana en FitLife (${summary?.label || ""})`;

/** Medidas del lienzo y posición de las tarjetas (2 columnas; la última ocupa las dos si son impares). */
export const SHARE_SIZE = Object.freeze({ width: 1080, height: 1350, pad: 72, gap: 24, top: 430, bottom: 1196 });
export function shareLayout(count, size = SHARE_SIZE) {
  const n = Math.max(0, Math.min(6, Math.trunc(count) || 0));
  if (!n) return [];
  const rows = Math.ceil(n / 2);
  const inner = size.width - size.pad * 2;
  const colW = (inner - size.gap) / 2;
  const area = size.bottom - size.top;
  const rowH = Math.min(320, (area - size.gap * (rows - 1)) / rows);
  const top = size.top + Math.max(0, (area - rows * rowH - size.gap * (rows - 1)) / 2);
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / 2);
    const full = i === n - 1 && n % 2 === 1;
    return {
      x: size.pad + (full ? 0 : (i % 2) * (colW + size.gap)),
      y: top + row * (rowH + size.gap),
      w: full ? inner : colW,
      h: rowH,
    };
  });
}

/** Tarjeta «Tu semana» de Progreso (HTML). */
export function shareCardHTML(summary) {
  const tiles = shareTiles(summary).slice(0, 4);
  const body = tiles.length
    ? `<ul class="share-mini">${tiles
        .map(
          (t) =>
            `<li class="fx-flat"><b>${esc(t.value)}${t.unit ? `<small> ${esc(t.unit)}</small>` : ""}</b><span>${esc(t.label)}</span></li>`,
        )
        .join("")}</ul>`
    : `<p class="muted">Aún no hay registros esta semana. La imagen saldrá con lo que vayas anotando.</p>`;
  return (
    `<section class="card fx-glass share-card" aria-labelledby="share-title" data-reveal>` +
    `<div class="share-head"><h2 id="share-title">Tu semana</h2><span class="share-range">${esc(summary.label)}</span></div>` +
    body +
    `<button type="button" class="btn fx-btn fx-btn-gold" id="share-week" data-share-week>${icon("upload", 18)} Crear imagen para compartir</button>` +
    `<p class="hint">La imagen se genera en tu dispositivo. Tu nombre solo aparece si lo eliges.</p></section>`
  );
}

/* ============================ lienzo (navegador) ============================ */
const C = {
  cream: "#FFF4D6",
  muted: "#EFE6F7",
  goldText: "#F3E3A8",
  gold: "#D2B55B",
  violet: "#6F1BC5",
  violetDeep: "#4A0A7A",
  night: "#24003D",
};
const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif';
const BODY = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
/** Ajusta el tamaño de letra hasta que el texto quepa en `max` px. */
function fit(ctx, text, max, size, weight, family) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 18 && ctx.measureText(text).width > max) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}
function spaced(ctx, px) {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
}
function ellipsis(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

/** Parte el texto en un máximo de `max` líneas; la última lleva «…» si no cabe. */
function wrap(ctx, text, width, max) {
  const words = String(text).split(" ");
  const lines = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = words[i];
      if (lines.length === max - 1) {
        line = words.slice(i).join(" ");
        break;
      }
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, max).map((l, i, all) => (i === all.length - 1 ? ellipsis(ctx, l, width) : l));
}

/** Logotipo de FitLife (mismo dibujo que assets/logo.svg). */
function drawLogo(ctx, x, y, size) {
  const k = size / 512;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  const bg = ctx.createLinearGradient(51, 0, 461, 512);
  bg.addColorStop(0, C.violet);
  bg.addColorStop(0.55, C.violetDeep);
  bg.addColorStop(1, C.night);
  roundRect(ctx, 0, 0, 512, 512, 118);
  ctx.fillStyle = bg;
  ctx.fill();
  const rim = ctx.createLinearGradient(0, 0, 512, 512);
  rim.addColorStop(0, "rgba(255,244,214,.95)");
  rim.addColorStop(0.45, "rgba(210,181,91,.15)");
  rim.addColorStop(1, "rgba(224,124,255,.55)");
  roundRect(ctx, 5, 5, 502, 502, 113);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = C.cream;
  ctx.lineWidth = 64;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(178, 372);
  ctx.lineTo(178, 154);
  ctx.lineTo(302, 154);
  ctx.moveTo(178, 262);
  ctx.lineTo(288, 262);
  ctx.stroke();
  const gold = ctx.createLinearGradient(0, 114, 0, 194);
  gold.addColorStop(0, "#F2E2A6");
  gold.addColorStop(0.55, C.gold);
  gold.addColorStop(1, "#A88A32");
  ctx.beginPath();
  ctx.arc(372, 154, 40, 0, Math.PI * 2);
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.restore();
}

function drawBackground(ctx, W, H) {
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, "#2A0047");
  base.addColorStop(0.46, C.night);
  base.addColorStop(1, "#170026");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  const blob = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(36,0,61,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  blob(160, 80, 760, "rgba(111,27,197,.62)");
  blob(1020, 1300, 820, "rgba(74,10,122,.9)");
  blob(640, 760, 560, "rgba(210,181,91,.12)");
}

/** Tarjeta de vidrio con borde iridiscente. */
function drawGlass(ctx, x, y, w, h, r) {
  ctx.save();
  ctx.shadowColor = "rgba(10,0,20,.55)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = "rgba(36,0,61,.62)";
  ctx.fill();
  ctx.restore();
  const fill = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  fill.addColorStop(0, "rgba(255,244,214,.15)");
  fill.addColorStop(0.36, "rgba(255,244,214,.04)");
  fill.addColorStop(1, "rgba(111,27,197,.24)");
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  const rim = ctx.createLinearGradient(x, y, x + w, y + h);
  rim.addColorStop(0, "rgba(255,244,214,.75)");
  rim.addColorStop(0.25, "rgba(210,181,91,.65)");
  rim.addColorStop(0.5, "rgba(143,79,230,.25)");
  rim.addColorStop(0.72, "rgba(224,124,255,.55)");
  rim.addColorStop(1, "rgba(150,200,255,.5)");
  roundRect(ctx, x + 1.5, y + 1.5, w - 3, h - 3, r - 1.5);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 3;
  ctx.stroke();
}

/**
 * Dibuja el resumen en un canvas de 1080×1350. options: { includeName, today }.
 * Se puede llamar sin fuentes cargadas (usa la de reserva), pero openWeekShare
 * espera a Barlow Condensed antes de dibujar.
 */
export function drawShareImage(canvas, summary, { includeName = false, today = "" } = {}) {
  const { width: W, height: H, pad } = SHARE_SIZE;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  drawBackground(ctx, W, H);
  // cabecera
  drawLogo(ctx, pad, pad, 104);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.cream;
  ctx.font = `800 54px ${DISPLAY}`;
  spaced(ctx, 9);
  ctx.fillText("FITLIFE", pad + 132, pad + 72);
  ctx.textAlign = "right";
  ctx.fillStyle = C.goldText;
  ctx.font = `700 30px ${DISPLAY}`;
  spaced(ctx, 5);
  ctx.fillText("RESUMEN SEMANAL", W - pad, pad + 66);
  ctx.textAlign = "left";
  spaced(ctx, 0);
  // barra dorada y título
  const bar = ctx.createLinearGradient(pad, 0, pad + 120, 0);
  bar.addColorStop(0, "#ECD998");
  bar.addColorStop(1, C.gold);
  ctx.fillStyle = bar;
  roundRect(ctx, pad, 238, 84, 8, 4);
  ctx.fill();
  const title = String(summary?.label || "").toUpperCase();
  ctx.fillStyle = C.cream;
  fit(ctx, title, W - pad * 2, 124, 700, DISPLAY);
  ctx.fillText(title, pad, 352);
  const who = includeName && summary?.name ? `La semana de ${summary.name}` : "Mi semana de entrenamiento";
  ctx.fillStyle = C.muted;
  ctx.font = `600 36px ${BODY}`;
  ctx.fillText(ellipsis(ctx, who, W - pad * 2), pad, 404);
  // tarjetas
  const tiles = shareTiles(summary);
  const rects = shareLayout(tiles.length);
  tiles.forEach((tile, i) => {
    const r = rects[i];
    drawGlass(ctx, r.x, r.y, r.w, r.h, 40);
    const ix = r.x + 36;
    const iw = r.w - 72;
    ctx.fillStyle = C.goldText;
    ctx.font = `700 28px ${DISPLAY}`;
    spaced(ctx, 3.5);
    ctx.fillText(ellipsis(ctx, tile.label.toUpperCase(), iw), ix, r.y + 60);
    spaced(ctx, 0);
    // cifra grande + unidad
    const roomy = r.h >= 300;
    const valueSize = roomy ? 132 : Math.min(112, r.h * 0.44);
    const unit = tile.unit ? ` ${tile.unit}` : "";
    ctx.font = `600 46px ${DISPLAY}`;
    const unitW = unit ? ctx.measureText(unit).width : 0;
    const size = fit(ctx, tile.value, iw - unitW, valueSize, 700, DISPLAY);
    const vy = r.y + 60 + size * 0.95;
    ctx.fillStyle = C.cream;
    ctx.fillText(tile.value, ix, vy);
    const vw = ctx.measureText(tile.value).width;
    if (unit) {
      ctx.fillStyle = C.muted;
      ctx.font = `600 46px ${DISPLAY}`;
      ctx.fillText(unit, ix + vw, vy);
    }
    ctx.fillStyle = C.muted;
    ctx.font = `500 29px ${BODY}`;
    // detalle en una o dos líneas según el alto de la tarjeta
    const lines = wrap(ctx, tile.sub, iw, roomy ? 2 : 1);
    lines.forEach((line, k) => ctx.fillText(line, ix, Math.min(r.y + r.h - 34 - (lines.length - 1 - k) * 38, vy + 52 + k * 38)));
  });
  if (!tiles.length) {
    drawGlass(ctx, pad, SHARE_SIZE.top, W - pad * 2, 300, 40);
    ctx.fillStyle = C.cream;
    ctx.font = `700 64px ${DISPLAY}`;
    ctx.fillText("Semana por estrenar", pad + 44, SHARE_SIZE.top + 130);
    ctx.fillStyle = C.muted;
    ctx.font = `500 32px ${BODY}`;
    ctx.fillText("Aún no hay registros esta semana.", pad + 44, SHARE_SIZE.top + 190);
  }
  // pie
  ctx.fillStyle = "rgba(255,244,214,.18)";
  ctx.fillRect(pad, H - 112, W - pad * 2, 2);
  ctx.fillStyle = C.muted;
  ctx.font = `500 26px ${BODY}`;
  ctx.fillText("Gimnasio, fútbol y alimentación · FitLife", pad, H - 62);
  if (today) {
    ctx.textAlign = "right";
    ctx.fillText(`Generado el ${shortDate(today)}`, W - pad, H - 62);
    ctx.textAlign = "left";
  }
  return canvas;
}

const toBlob = (canvas) =>
  new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === "function") canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/png");
    else reject(new Error("toBlob"));
  });
async function displayFont() {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const timeout = new Promise((resolve) => setTimeout(resolve, 2500));
  try {
    await Promise.race([Promise.all([document.fonts.load(`700 124px ${DISPLAY}`), document.fonts.load(`800 54px ${DISPLAY}`)]), timeout]);
  } catch {
    /* se dibuja con la fuente de reserva */
  }
}
function canShareFiles() {
  try {
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") return false;
    return navigator.canShare({ files: [new File([new Uint8Array(1)], "prueba.png", { type: "image/png" })] });
  } catch {
    return false;
  }
}

/** Vista previa en un diálogo con «Compartir» (si el sistema admite archivos) y «Descargar imagen». */
export function openWeekShare(app) {
  const end = shift(monday(app.date), 6);
  let summary;
  try {
    summary = weekSummary({ state: app.state, date: app.date, gym: app.modules.gym, food: app.modules.food, ctx: app.ctx(end), dayFor: app.dayFor });
  } catch {
    app.notice("No se pudo preparar el resumen de la semana.", { kind: "warn" });
    return;
  }
  const shareOk = canShareFiles();
  const canvas = document.createElement("canvas");
  let includeName = false;
  let current = null; // { url, file, blob }
  let building = null;
  let dialogEl = null;
  const status = (text) => {
    const el = dialogEl?.querySelector(".share-status");
    if (!el) return;
    el.textContent = "";
    setTimeout(() => (el.textContent = text), 60);
  };
  const build = async () => {
    await displayFont();
    drawShareImage(canvas, summary, { includeName, today: app.today });
    const blob = await toBlob(canvas);
    const file = typeof File === "function" ? new File([blob], shareFileName(summary), { type: "image/png" }) : null;
    if (current) URL.revokeObjectURL(current.url);
    current = { blob, file, url: URL.createObjectURL(blob) };
    const img = dialogEl?.querySelector(".share-img");
    if (img) {
      img.alt = shareAltText(summary, { includeName });
      img.src = current.url;
      img.hidden = false;
      img.classList.remove("in");
      void img.offsetWidth;
      if (!reducedMotion()) img.classList.add("in");
      img.closest(".share-frame")?.removeAttribute("aria-busy");
    }
    return current;
  };
  const rebuild = () => {
    building = build().catch(() => {
      status("No se pudo generar la imagen en este navegador.");
      return null;
    });
    return building;
  };
  const download = async () => {
    const ready = current || (await building);
    if (!ready) return;
    const a = document.createElement("a");
    a.href = ready.url;
    a.download = shareFileName(summary);
    document.body.append(a);
    a.click();
    a.remove();
    status("Imagen descargada.");
  };
  const share = async () => {
    // Si la imagen ya está lista, navigator.share se llama dentro del mismo gesto (lo exige Safari).
    const ready = current || (await building);
    if (!ready?.file) return download();
    try {
      await navigator.share({ files: [ready.file], title: shareTitle(summary), text: shareTitle(summary) });
      status("Imagen compartida.");
    } catch (error) {
      if (error?.name === "AbortError") return;
      status("No se pudo abrir el menú de compartir. Descarga la imagen y compártela desde tus fotos.");
    }
  };
  const nameControl = summary.name
    ? `<label class="ack share-name"><input type="checkbox" id="share-include-name"> <span>Incluir mi nombre (${esc(summary.name)})</span></label>`
    : `<p class="hint">La imagen no incluye tu nombre.</p>`;
  openDialog({
    title: "Tu semana",
    className: "share-dialog",
    body:
      `<p class="muted">Semana del ${esc(summary.label)}. Revisa la imagen antes de compartirla.</p>` +
      `<figure class="share-frame" aria-busy="true"><img class="share-img" alt="" width="1080" height="1350" hidden></figure>` +
      nameControl +
      `<p class="share-status" role="status" aria-live="polite"></p>`,
    actions: [
      ...(shareOk ? [{ value: "share", label: "Compartir", kind: "primary", keepOpen: true, onClick: () => share() }] : []),
      { value: "download", label: "Descargar imagen", kind: shareOk ? "ghost" : "primary", keepOpen: true, onClick: () => download() },
      { value: "close", label: "Cerrar", kind: "ghost" },
    ],
    onOpen: (dialog) => {
      dialogEl = dialog;
      dialog.querySelector("#share-include-name")?.addEventListener("change", (e) => {
        includeName = e.target.checked;
        rebuild().then((r) => r && status(includeName ? "Imagen actualizada con tu nombre." : "Imagen actualizada sin tu nombre."));
      });
      rebuild();
    },
  }).then(() => {
    Promise.resolve(building).finally(() => {
      if (current) URL.revokeObjectURL(current.url);
      current = null;
    });
  });
}
