/* panel.js — pantalla «Mi panel»: primeros pasos, sesión del día, ficha del
 * partido, check-in, semana, carga de la semana, balance de alimentación y
 * recordatorio de copia. */
import { sessions, monday, shift } from "./planner.js";
import { icon } from "./icons.js";
import { esc, num, longDate, shortDate, plural } from "./format.js";
import { barHTML, btnClass, countHTML, goto, heading, ratio, ringHTML, safe, typeIcon, weekCard } from "./ui.js";
import { confirmButton } from "./shell.js";
import { adviceFor, getCheckin, saveCheckin } from "./checkin.js";
import { backupReminder, markSetup, setupSteps, showSetup, snoozeBackup } from "./meta.js";
import { autoClear, describedBy, errorSlot, showErrors } from "./forms.js";
import { bindFootball, loadCard, matchDayCard } from "./football-ui.js";

const EMPTY_SUMMARY = { kcal: 0, protein: 0, carbs: 0, fat: 0, targets: { kcal: 0, protein: 0, carbs: 0, fat: 0 } };

function setupCard(app) {
  const { state } = app;
  const { steps } = setupSteps(state);
  const sample = !state.profile.name;
  const items = steps
    .map((s, i) => {
      const action = s.done
        ? ""
        : s.id === "week"
          ? `<button type="button" class="textbtn" data-action="focus-fixture">Elegir partido ${icon("arrow", 17)}</button>` +
            `<button type="button" class="textbtn" data-action="week-done">Sin partido esta semana</button>`
          : goto(s.page, s.id === "profile" ? "Completar perfil" : "Abrir cuestionario");
      return (
        `<li class="step ${s.done ? "done" : "todo"}"><span class="stepmark" aria-hidden="true">${s.done ? icon("check", 16) : i + 1}</span>` +
        `<div class="stepbody"><b>${esc(s.title)}</b><span class="sr-only"> (${s.done ? "hecho" : "pendiente"})</span><p>${esc(s.text)}</p>` +
        `<div class="stepactions">${action}</div></div></li>`
      );
    })
    .join("");
  return (
    `<section class="card fx-glass setup-card" aria-labelledby="setup-title" data-reveal><span class="eyebrow">${icon("bolt", 16)} PRIMEROS PASOS</span>` +
    `<h2 id="setup-title">Personaliza FitLife en tres pasos</h2>` +
    (sample
      ? `<p class="muted">Ahora ves un <b>perfil de ejemplo</b> (${num(state.profile.weight, 0)} kg, ${state.profile.height} cm, sin nombre): los objetivos son genéricos hasta que completes tus datos.</p>`
      : "") +
    `<ol class="steps">${items}</ol>` +
    `<button type="button" class="textbtn" data-action="dismiss-setup">Ocultar esta guía</button></section>`
  );
}

function adviceHTML(advice) {
  if (!advice) return "";
  const label = { ok: "Todo en rango", watch: "Atención a las sensaciones", soft: "Sugerencia para hoy" }[advice.level];
  return (
    `<div class="advice advice-${advice.level}" id="advice" tabindex="-1"><span class="advice-label">${icon(advice.level === "ok" ? "check" : "leaf", 16)} ${label}</span>` +
    `<h3>${esc(advice.title)}</h3><p class="advice-why">Por qué:</p><ul>${advice.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` +
    (advice.tip ? `<p>${esc(advice.tip)}</p>` : "") +
    `<p class="muted">${esc(advice.note)}</p></div>`
  );
}

function scale(name, legend, low, high, value, { optional = false } = {}) {
  const id = `checkin-${name}`;
  const opts = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<label><input type="radio" name="${name}" value="${n}" ${value === n ? "checked" : ""}><span><span class="sr-only">${n} de 5</span><span aria-hidden="true">${n}</span></span></label>`,
    )
    .join("");
  return (
    `<fieldset class="scale" ${describedBy("checkin", name, id + "-help")}><legend>${legend} <small>${optional ? "(opcional)" : ""}</small></legend>` +
    `<p class="scale-help" id="${id}-help"><span>1 = ${low}</span><span>5 = ${high}</span></p><div class="scale-opts">${opts}</div>${errorSlot("checkin", name)}</fieldset>`
  );
}

function checkinCard(app) {
  const { state, date, today } = app;
  const current = getCheckin(state, date);
  const label = date === today ? "hoy" : `el ${longDate(date)}`;
  if (date > today)
    return `<section class="card fx-glass checkin" aria-labelledby="checkin-title" data-reveal><h2 id="checkin-title">Check-in diario</h2><p class="muted">El check-in se hace el mismo día o después. Elige hoy o un día pasado en tu semana para registrarlo.</p></section>`;
  return (
    `<section class="card fx-glass checkin" aria-labelledby="checkin-title" data-reveal><span class="eyebrow">${icon("clock", 16)} CHECK-IN DIARIO</span>` +
    `<h2 id="checkin-title">¿Cómo te encuentras ${esc(label)}?</h2>` +
    `<p class="muted">Tarda menos de un minuto. Solo te sugerimos cómo ajustar el esfuerzo y te explicamos por qué: el plan no cambia solo.</p>` +
    `<form id="checkin" novalidate><div class="field"><label for="checkin-sleep">Horas de sueño de la última noche</label>` +
    `<input id="checkin-sleep" name="sleepHours" type="text" inputmode="decimal" autocomplete="off" required value="${current ? esc(String(current.sleepHours).replace(".", ",")) : ""}" ${describedBy("checkin", "sleepHours", "checkin-sleep-hint")}>` +
    `<span class="hint" id="checkin-sleep-hint">Por ejemplo 7,5</span>${errorSlot("checkin", "sleepHours")}</div>` +
    scale("energy", "Energía", "muy baja", "muy alta", current?.energy) +
    scale("soreness", "Dolor muscular", "ninguno", "muy fuerte", current?.soreness) +
    scale("mood", "Ánimo", "muy bajo", "muy alto", current?.mood, { optional: true }) +
    `<button class="${btnClass("btn")}" type="submit">${current ? "Actualizar check-in" : "Guardar check-in"}</button></form>` +
    adviceHTML(current ? adviceFor(current, app.ctx().day) : null) +
    `</section>`
  );
}

function reminderCard(app) {
  const r = backupReminder(app.state, app.today);
  if (!r.due) return "";
  const when = r.never
    ? `Llevas ${plural(r.days, "día", "días")} registrando datos y todavía no has exportado ninguna copia.`
    : `Tu última copia es de hace ${plural(r.days, "día", "días")} y desde entonces has añadido datos.`;
  return (
    `<section class="card fx-glass reminder" aria-labelledby="reminder-title" data-reveal><span class="eyebrow">${icon("bell", 16)} COPIA DE SEGURIDAD</span><h2 id="reminder-title">Haz una copia de tus datos</h2>` +
    `<p>${when} Tus datos viven solo en este navegador: una copia te protege si se borra el almacenamiento o cambias de móvil.</p>` +
    `<div class="rowactions"><button type="button" class="${btnClass("btn")}" data-action="export-now">${icon("download", 18)} Exportar copia ahora</button>` +
    `<button type="button" class="textbtn" data-action="snooze-backup">Recordármelo en 7 días</button></div></section>`
  );
}

function waterRow(n) {
  const w = n.water;
  if (!w || !Number.isFinite(w.ml) || !(w.target > 0)) return "";
  const litres = (v) => num(v / 1000, 1);
  return `<div class="water"><b>Agua</b>${barHTML("water", ratio(w.ml, w.target), "fx-bar-cool")}<small>${litres(w.ml)} / ${litres(w.target)} L</small></div>`;
}

const GYM_DAYS = new Set(["strength", "core", "activation"]);
/** Sesiones de gimnasio hechas y previstas en la semana de `date`. */
function weekSessions(app) {
  const start = monday(app.date);
  let planned = 0;
  let done = 0;
  for (let i = 0; i < 7; i++) {
    const d = shift(start, i);
    const day = app.dayFor(d);
    const sets = safe(() => app.modules.gym.trainingSummary({ date: d, day, state: app.state }).sets, 0);
    if (GYM_DAYS.has(day)) planned++;
    if (sets > 0) done++;
  }
  return { planned: Math.max(planned, done), done };
}

export function dashboardHTML(app) {
  const { state, date, today } = app;
  const c = app.ctx();
  const [title, , desc] = sessions[c.day];
  const n = safe(() => app.modules.food.nutritionSummary(c), EMPTY_SUMMARY);
  const tr = safe(() => app.modules.gym.trainingSummary(c), { sets: 0, exercises: 0 });
  const wk = weekSessions(app);
  const first = state.profile.name.split(" ")[0];
  const tag = date === today ? "SESIÓN DE HOY" : `SESIÓN DEL ${shortDate(date).toUpperCase()}`;
  const kcal = Math.round(n.kcal || 0);
  const kcalTarget = Math.round(n.targets?.kcal || 0);
  const macros = [
    ["protein", "Proteína"],
    ["carbs", "Hidratos"],
    ["fat", "Grasas"],
  ]
    .map(([k, label]) => {
      const target = n.targets?.[k] || 0;
      return `<div>${barHTML("macro-" + k, ratio(n[k] || 0, target))}<b>${label}</b><small>${Math.round(n[k] || 0)} / ${Math.round(target)} g</small></div>`;
    })
    .join("");
  return (
    heading(first ? `Hola, ${first}` : "Mi panel", "Tu entrenamiento y alimentación, día a día.", "PANEL DE RENDIMIENTO") +
    (showSetup(state) ? setupCard(app) : "") +
    `<section class="hero" aria-labelledby="hero-title" data-reveal><div class="hero-media" aria-hidden="true"></div><div class="hero-text"><span class="herotag">${icon(typeIcon[c.day], 16)} ${esc(tag)}</span>` +
    `<h2 id="hero-title">${esc(title)}</h2><p>${esc(desc)}</p>${goto("training", "Ver mi sesión", "limebtn")}</div>` +
    `<div class="photocap" aria-hidden="true">FITLIFE &nbsp;/&nbsp; FÚTBOL</div></section>` +
    matchDayCard(app) +
    checkinCard(app) +
    weekCard(app) +
    loadCard(app) +
    `<div class="duo"><section class="card fx-glass balance" aria-labelledby="balance-title" data-reveal><span class="meal" aria-hidden="true"></span><span class="eyebrow">${icon("nutrition", 16)} ALIMENTACIÓN</span><h2 id="balance-title">Balance del día</h2>` +
    `<div class="summary"><div class="ringbox">${ringHTML("kcal", ratio(kcal, kcalTarget))}<span aria-hidden="true">${countHTML("kcal", kcal)}<small>kcal</small></span></div>` +
    `<p class="energy"><span class="sr-only">${kcal} de ${kcalTarget} kilocalorías</span><span aria-hidden="true">de ${kcalTarget} kcal<br>${kcalTarget ? Math.round(ratio(kcal, kcalTarget) * 100) + " % del objetivo" : ""}</span></p></div>` +
    `<div class="macros">${macros}</div>${waterRow(n)}${goto("nutrition", "Registrar comida")}</section>` +
    `<section class="card fx-glass trainingcard" aria-labelledby="diary-title" data-reveal><span class="eyebrow">${icon("progress", 16)} ENTRENAMIENTO</span><h2 id="diary-title">Diario de cargas</h2>` +
    `<div class="summary"><div class="ringbox">${ringHTML("week", ratio(wk.done, wk.planned))}<span aria-hidden="true">${countHTML("week-done", wk.done)}<small>de ${wk.planned}</small></span></div>` +
    `<p class="energy"><span class="sr-only">${plural(wk.done, "sesión", "sesiones")} de ${wk.planned} previstas esta semana. ${plural(tr.sets, "serie registrada", "series registradas")} este día.</span>` +
    `<span aria-hidden="true">sesiones esta semana<br>${countHTML("sets", tr.sets, { tag: "b" })} ${tr.sets === 1 ? "serie" : "series"} este día</span></p></div>` +
    `<p class="muted">${tr.sets ? "Consulta tus repeticiones y cargas para seguir tu evolución en el gimnasio." : "Aún no hay series en este día. Cuando registres tu sesión, aquí verás el resumen."}</p>${goto("progress", "Ver progreso")}</section></div>` +
    reminderCard(app)
  );
}

export function bindDashboard(root, app) {
  bindFootball(root, app);
  const form = root.querySelector("#checkin");
  if (form) {
    autoClear(form);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const raw = Object.fromEntries(["sleepHours", "energy", "soreness", "mood"].map((k) => [k, f.get(k) ?? ""]));
      const result = saveCheckin(app.state, app.date, raw, app.today);
      if (!result.ok) return showErrors(form, result.errors);
      if (!app.save()) return;
      app.render({ focus: "#advice" });
      app.notice("Check-in guardado.", { kind: "success" });
      confirmButton(root.querySelector('#checkin [type="submit"]'), "Guardado");
    });
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-action]");
    if (!b) return;
    const act = b.dataset.action;
    if (act === "dismiss-setup") {
      markSetup(app.state, "dismissed");
      if (app.save()) app.render({ focus: "#page-title" });
    } else if (act === "week-done") {
      markSetup(app.state, "week");
      if (app.save()) app.render({ focus: "#page-title" });
    } else if (act === "focus-fixture") {
      const select = root.querySelector("#fixture");
      select?.scrollIntoView({ block: "center" });
      select?.focus();
    } else if (act === "export-now") app.exportCopy();
    else if (act === "snooze-backup") {
      snoozeBackup(app.state, app.today);
      if (app.save()) app.render({ focus: "#page-title" });
    }
  }, { signal: app.signal });
}
