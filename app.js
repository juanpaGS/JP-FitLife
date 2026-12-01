import {
  days,
  sessions,
  dateKey,
  asDate,
  shift,
  weekday,
  monday,
  matchFor,
  dayType,
} from "./planner.js";
import { icon } from "./icons.js";
import * as gym from "./training.js";
import * as food from "./nutrition.js";

const key = "fitlife.personal.v1";
const defaults = () => ({
  version: 1,
  profile: {
    name: "",
    weight: 70,
    height: 175,
    birth: "",
    gymDays: [0, 1, 3, 4],
    footballDays: [2],
  },
  matches: {},
});
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const main = document.querySelector("main");
const tabs = {
  dashboard: "Mi panel",
  training: "Entrenamiento",
  nutrition: "Alimentación",
  progress: "Progreso",
  profile: "Mi perfil",
};
const fmt = (d, options) => asDate(d).toLocaleDateString("es-ES", options);
const today = () => dateKey(new Date());
let date = today(),
  page = Object.hasOwn(tabs, location.hash.slice(1))
    ? location.hash.slice(1)
    : "dashboard";
let noticeTimer;
let state = defaults();
try {
  const saved = localStorage.getItem(key);
  if (saved) {
    const candidate = JSON.parse(saved);
    validate(candidate);
    state = candidate;
  }
} catch {
  notice("No se pudo leer el perfil guardado.");
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch (error) {
    notice("No se pudo guardar. Exporta una copia desde Mi perfil.");
    throw error;
  }
}
function notice(message) {
  const el = document.querySelector("#notice");
  el.textContent = message;
  el.classList.add("visible");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.classList.remove("visible"), 4500);
}
function actualDay(d) {
  const log = state.training?.logs?.[d];
  return log &&
    Object.hasOwn(sessions, log.day) &&
    gym.trainingSummary({date:d,day:log.day,state}).sets > 0
    ? log.day
    : dayType(state, d);
}
const ctx = (d = date) => ({
  date: d,
  day: actualDay(d),
  dayForDate: actualDay,
  state,
  save,
  refresh: render,
  esc,
});
const navBtn = (id, label = tabs[id]) =>
  `<button data-page="${id}" class="nav ${page === id ? "active" : ""}" ${page === id ? 'aria-current="page"' : ""}>${icon(id)}<span>${label}</span></button>`;
const logo =
  '<div class="brand"><img src="./icons/icon-192.png" alt=""><b>FitLife</b></div>';
const typeIcon = {
  strength: "training",
  core: "bolt",
  football: "ball",
  match: "ball",
  recovery: "leaf",
  rest: "leaf",
  activation: "bolt",
};
function chrome() {
  document.querySelector("#sidebar").innerHTML =
    logo +
    '<div class="navlabel">ESPACIO PERSONAL</div><nav>' +
    Object.keys(tabs)
      .slice(0, 4)
      .map((id) => navBtn(id))
      .join("") +
    '</nav><div class="navfoot">' +
    navBtn("profile") +
    "</div>";
  document.querySelector("#top").innerHTML =
    `<span class="crumb">FitLife <i>/</i> <b>${tabs[page]}</b></span><div class="topactions"><label class="datecontrol">${icon("calendar", 16)} ${fmt(date, { day: "numeric", month: "short", year: "numeric" })}<input aria-label="Cambiar fecha" type="date" value="${date}" id="selected-date"></label><button class="avatar" data-page="profile" aria-label="Mi perfil">${esc((state.profile.name || "FL").slice(0, 2).toUpperCase())}</button></div>`;
  document.querySelector("#selected-date").onchange = (e) => {
    if (e.target.value) {
      date = e.target.value;
      render();
    }
  };
}
function week() {
  const start = monday(date),
    end = shift(start, 6);
  return `<section class="week card"><div class="weekhead"><h2>Mi semana</h2><div class="weekactions"><button aria-label="Semana anterior" data-shift="-7">${icon("left", 16)}</button><span>${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short" })}</span><button aria-label="Semana siguiente" data-shift="7">${icon("right", 16)}</button></div></div><div class="days">${days
    .map((name, i) => {
      const d = shift(start, i),
        t = actualDay(d);
      return `<button class="day ${date === d ? "selected" : ""}" data-date="${d}" aria-pressed="${date === d}" title="${name} · ${sessions[t][0]}"><small>${name.slice(0, 3)}</small><strong>${asDate(d).getDate()}</strong><span data-short="${({activation:"Activ.",recovery:"Recup.",rest:"Libre"})[t]||sessions[t][1]}"><i class="dot ${t}"></i>${sessions[t][1]}</span></button>`;
    })
    .join(
      "",
    )}</div><div class="fixture"><label>${icon("ball", 15)} Partido de esta semana <select id="fixture" aria-label="Partido de esta semana">${["Por confirmar o sin partido", ...days].map((s, i) => `<option value="${i - 1}" ${matchFor(state, date) === i - 1 ? "selected" : ""}>${s}</option>`).join("")}</select></label></div></section>`;
}
const goto = (p, label, style = "textbtn") =>
  `<button class="${style}" data-page="${p}">${label} ${icon("arrow", 17)}</button>`;
function dashboard(c) {
  const [title, , desc] = sessions[c.day],
    n = food.nutritionSummary(c),
    tr = gym.trainingSummary(c);
  main.innerHTML = `<div class="heading"><span class="eyebrow"><i></i> PANEL DE RENDIMIENTO</span><h1>${state.profile.name ? "Hola, " + esc(state.profile.name.split(" ")[0]) : "Mi panel"}</h1><p>Tu entrenamiento y alimentación, día a día.</p></div>
 <section class="hero"><div class="hero-text"><span class="herotag">${icon(typeIcon[c.day], 15)} SESIÓN DEL DÍA</span><h2>${title}</h2><p>${desc}</p>${goto("training", "Ver mi sesión", "limebtn")}</div><div class="photocap">FITLIFE &nbsp;/&nbsp; FÚTBOL</div></section>${week()}
 <div class="duo"><section class="card balance"><span class="eyebrow">${icon("nutrition", 16)} ALIMENTACIÓN</span><h2>Balance del día</h2><div class="energy"><b>${Math.round(n.kcal || 0)}</b><span> / ${Math.round(n.targets.kcal)} kcal</span></div><div class="macros">${[
   ["protein", "Proteína"],
   ["carbs", "Carbohidratos"],
   ["fat", "Grasas"],
 ]
   .map(
     ([k, label]) =>
       `<div><div class="track"><i style="width:${Math.min(100, (100 * n[k]) / (n.targets[k] || 1))}%"></i></div><b>${label}</b><small>${Math.round(n[k])} / ${n.targets[k]} g</small></div>`,
   )
   .join("")}</div>${goto("nutrition", "Registrar comida")}</section>
 <section class="card trainingcard"><span class="eyebrow">${icon("progress", 16)} ENTRENAMIENTO</span><h2>Diario de cargas</h2><div class="energy"><b>${tr.sets}</b><span> ${tr.sets === 1 ? "serie registrada" : "series registradas"}</span></div><p class="muted">Consulta tus repeticiones y cargas para seguir tu evolución en el gimnasio.</p>${goto("progress", "Ver progreso")}</section></div>${!state.profile.name ? '<div class="setup"><span>Perfil de ejemplo · Personaliza los objetivos con tus datos.</span>' + goto("profile", "Configurar perfil") + "</div>" : ""}`;
}
function progress() {
  const dates = Array.from({ length: 7 }, (_, i) => shift(monday(date), i));
  main.innerHTML =
    heading("Progreso", "Tus registros de la semana seleccionada.") +
    week() +
    '<section class="card"><h2>Historial semanal</h2><div class="history">' +
    dates
      .map((d) => {
        const c = ctx(d),
          n = food.nutritionSummary(c),
          t = gym.trainingSummary(c);
        return `<div><span><b>${days[weekday(d)]}</b><small>${sessions[c.day][0]}</small></span><button data-history="training" data-d="${d}">${t.sets} series</button><button data-history="nutrition" data-d="${d}">${Math.round(n.kcal)} kcal</button></div>`;
      })
      .join("") +
    "</div></section>";
}
const heading = (title, desc) =>
  `<div class="heading"><span class="eyebrow"><i></i> FITLIFE</span><h1>${title}</h1><p>${desc}</p></div>`;
function download(filename, mime, contents) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function profile() {
  const p = state.profile;
  const picks = (key, label) =>
    `<fieldset><legend>${label}</legend><div class="checks">${days.map((d, i) => `<label><input type="checkbox" name="${key}" value="${i}" ${p[key].includes(i) ? "checked" : ""}>${d.slice(0, 3)}</label>`).join("")}</div></fieldset>`;
  main.innerHTML =
    heading(
      "Mi perfil",
      "Configura tu semana y los datos que usas para planificar.",
    ) +
    `<form id="personal" class="card"><h2>Datos del deportista</h2><div class="formgrid"><label>Nombre<input name="name" maxlength="60" value="${esc(p.name)}"></label><label>Fecha de nacimiento<input type="date" name="birth" max="${today()}" value="${esc(p.birth)}"></label><label>Peso (kg)<input required type="number" step=".1" min="30" max="250" name="weight" value="${p.weight}"></label><label>Altura (cm)<input required type="number" min="120" max="240" name="height" value="${p.height}"></label></div><h2>Disponibilidad semanal</h2>${picks("gymDays", "Días disponibles para el gimnasio")}${picks("footballDays", "Entrenamientos con el equipo")}<label>Partido de la semana del ${fmt(monday(date), { day: "numeric", month: "long" })}<select name="match">${["Sin confirmar o sin partido", ...days].map((s, i) => `<option value="${i - 1}" ${matchFor(state, date) === i - 1 ? "selected" : ""}>${s}</option>`).join("")}</select></label><p class="muted">Al elegir un partido, se ajustan la víspera, la recuperación y los objetivos de alimentación.</p><button class="btn">Guardar perfil</button></form>
 <form class="card" id="reminder"><h2>Recordatorio diario</h2><p>Elige una hora y abre el archivo en tu calendario para activar el aviso de registro.</p><label>Hora <input type="time" name="hour" value="21:00" required></label> <button class="btn">Descargar aviso</button></form>
 <section class="card backup"><h2>Copia personal</h2><p>Tu historial se guarda en este navegador. Exporta una copia para llevarla al iPhone o recuperar tus registros.</p><button id="export" class="btn">Exportar copia</button> <label class="filebtn">Importar copia<input type="file" id="import" accept=".json,application/json"></label></section>`;
  document.querySelector("#personal").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    Object.assign(p, {
      name: f.get("name").trim(),
      birth: f.get("birth"),
      weight: Number(f.get("weight")),
      height: Number(f.get("height")),
      gymDays: f.getAll("gymDays").map(Number),
      footballDays: f.getAll("footballDays").map(Number),
    });
    state.matches[monday(date)] = Number(f.get("match"));
    save();
    render();
    notice("Perfil y calendario guardados.");
  };
  document.querySelector("#export").onclick = () =>
    download(
      "fitlife-" + today() + ".json",
      "application/json",
      JSON.stringify(state, null, 2),
    );
  document.querySelector("#reminder").onsubmit = (e) => {
    e.preventDefault();
    const time = new FormData(e.target).get("hour");
    const start =
      today().replaceAll("-", "") + "T" + time.replace(":", "") + "00";
    const stamp =
      new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const calendar = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//FitLife//Calendario//ES",
      "BEGIN:VEVENT",
      "UID:diario-" + time.replace(":", "") + "@fitlife.local",
      "DTSTAMP:" + stamp,
      "DTSTART:" + start,
      "DURATION:PT5M",
      "RRULE:FREQ=DAILY",
      "SUMMARY:FitLife · Registrar mi día",
      "DESCRIPTION:Revisar las comidas y las series registradas.",
      "BEGIN:VALARM",
      "TRIGGER:PT0S",
      "ACTION:DISPLAY",
      "DESCRIPTION:Revisar FitLife",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    download(
      "fitlife-recordatorio.ics",
      "text/calendar;charset=utf-8",
      calendar,
    );
  };
  document.querySelector("#import").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 5000000) throw Error();
      const v = JSON.parse(await file.text());
      validate(v);
      if (!confirm("¿Sustituir los datos de este dispositivo por esta copia?"))
        return;
      state = v;
      save();
      render();
      notice("Copia importada.");
    } catch {
      notice("El archivo no es una copia válida de FitLife.");
    }
  };
}
const fieldTests = {
  sprint: ["Sprint de 10 m", "s"],
  jump: ["Salto horizontal", "cm"],
};
function renderTests() {
  const section = document.createElement("section");
  section.className = "card";
  const entries = Object.entries(state.fieldTests || {})
    .filter(([d]) => d <= date)
    .sort(([a], [b]) => b.localeCompare(a));
  section.innerHTML = `<h2>Rendimiento en el campo</h2><p class="muted">Compara tus marcas usando la misma superficie, calentamiento y método de medición.</p><form class="testform"><label>Prueba<select name="test"><option value="sprint">Sprint de 10 m (s)</option><option value="jump">Salto horizontal (cm)</option></select></label><label>Marca<input name="mark" required type="number" step=".01" min=".01" max="500"></label><button class="btn">Guardar marca</button></form><div class="history">${entries
    .slice(0, 12)
    .map(([d, marks]) =>
      Object.entries(marks)
        .filter(([k, v]) => fieldTests[k] && Number.isFinite(v))
        .map(
          ([k, v]) =>
            `<div><span>${fieldTests[k][0]}<small>${fmt(d, { day: "numeric", month: "short", year: "numeric" })}</small></span><b>${v} ${fieldTests[k][1]}</b></div>`,
        )
        .join(""),
    )
    .join("")}</div>`;
  main.append(section);
  section.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const tests = (state.fieldTests ||= {});
    (tests[date] ||= {})[f.get("test")] = Number(f.get("mark"));
    save();
    render();
    notice("Marca guardada para la fecha seleccionada.");
  };
}
function validate(v) {
  const p = v?.profile;
  const record = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const dated = (entries, check) =>
    record(entries) &&
    Object.entries(entries).every(
      ([d, value]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d) &&
        dateKey(asDate(d)) === d &&
        check(value),
    );
  if (!v || !dated(v.matches, (n) => Number.isInteger(n) && n >= -1 && n <= 6))
    throw Error();
  if (
    v.fieldTests &&
    !dated(
      v.fieldTests,
      (result) =>
        record(result) &&
        Object.entries(result).every(
          ([k, n]) => ["sprint", "jump"].includes(k) && Number.isFinite(n),
        ),
    )
  )
    throw Error();
  if (
    v.training?.logs &&
    !dated(
      v.training.logs,
      (entry) =>
        record(entry) &&
        record(entry.exercises || {}) &&
        Object.values(entry.exercises || {}).every(
          (e) => record(e) && Array.isArray(e.sets || []),
        ),
    )
  )
    throw Error();
  if (
    v.nutrition?.log &&
    !dated(
      v.nutrition.log,
      (entries) => Array.isArray(entries) && entries.every(record),
    )
  )
    throw Error();
  if (
    v.version !== 1 ||
    !p ||
    typeof p.name !== "string" ||
    typeof p.birth !== "string" ||
    !(Number.isFinite(p.weight) && p.weight >= 30 && p.weight <= 250) ||
    !(Number.isInteger(p.height) && p.height >= 120 && p.height <= 240) ||
    !["gymDays", "footballDays"].every(
      (k) =>
        Array.isArray(p[k]) &&
        p[k].every((i) => Number.isInteger(i) && i >= 0 && i < 7),
    ) ||
    !v.matches ||
    typeof v.matches !== "object" ||
    Array.isArray(v.matches)
  )
    throw Error();
}
let mounted;
function render() {
  mounted?.destroy?.();
  mounted = null;
  document.querySelector("#module")?.__nutriCleanup?.();
  chrome();
  main.className = "page-" + page;
  if (page === "dashboard") dashboard(ctx());
  else if (page === "progress") {
    progress();
    renderTests();
  } else if (page === "profile") profile();
  else {
    main.innerHTML =
      heading(
        tabs[page],
        fmt(date, { weekday: "long", day: "numeric", month: "long" }) +
          " · " +
          sessions[actualDay(date)][0],
      ) + '<div id="module"></div>';
    mounted = (page === "training" ? gym : food).mount(
      document.querySelector("#module"),
      ctx(),
    );
  }
}
function move(id) {
  if (!Object.hasOwn(tabs, id)) return;
  page = id;
  history.replaceState(null, "", "#" + id);
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.page) move(b.dataset.page);
  else if (b.dataset.history) {
    date = b.dataset.d;
    move(b.dataset.history);
  } else if (b.matches(".day[data-date], .weekactions [data-shift]")) {
    date = b.dataset.date || shift(date, Number(b.dataset.shift));
    render();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "fixture") {
    state.matches[monday(date)] = Number(e.target.value);
    save();
    render();
    notice("Semana adaptada al partido.");
  }
});
render();
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => notice("El modo sin conexión todavía no está disponible."));
