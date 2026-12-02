/* app.js — orquesta el estado, la navegación y las pantallas.
 * La lógica está en módulos pequeños y probados (state, planner, body,
 * checkin, meta, charts, insights, forms, update, reminder); las pantallas
 * (panel, progress, profile) solo generan HTML y enlazan eventos. */
import { dateKey, asDate, shift, monday, sessions, actualDay } from "./planner.js";
import { icon } from "./icons.js";
import * as gym from "./training.js";
import * as food from "./nutrition.js";
import { createStore, normalizeState } from "./state.js";
import { esc, longDate } from "./format.js";
import { tabs, heading, safe } from "./ui.js";
import { notice, showBanner, hideBanner } from "./shell.js";
import { dashboardHTML, bindDashboard } from "./panel.js";
import { progressHTML, bindProgress, fillCharts } from "./progress.js";
import { profileHTML, bindProfile } from "./profile.js";
import { markExported, markSetup } from "./meta.js";
import { watchForUpdates, createUpdateChecker } from "./update.js";

/* ------------------------------ estado ---------------------------------- */
function getStorage() {
  try {
    const s = window.localStorage;
    s.getItem("fitlife.probe");
    return s;
  } catch {
    return null;
  }
}
const storage = getStorage() || {
  getItem: () => null,
  setItem() {
    throw new Error("sin almacenamiento");
  },
  removeItem() {},
};
// Cada módulo valida la forma interna de su espacio; si aún no exporta el
// validador, state.js usa una comprobación estructural de reserva.
const validators = { training: gym.isValidTrainingState, nutrition: food.isValidNutritionState };
const store = createStore(storage, validators);

const main = document.querySelector("main");
const today = () => dateKey(new Date());
let date = today();
const pageFromHash = () => (Object.hasOwn(tabs, location.hash.slice(1)) ? location.hash.slice(1) : "dashboard");
let page = pageFromHash();
let mounted;
let renderControl = new AbortController();

function save() {
  try {
    store.save();
  } catch (error) {
    notice(
      error.code === "blocked"
        ? "No se guardan cambios nuevos hasta que descargues la copia de los datos dañados (Mi perfil)."
        : "No se pudo guardar. Exporta una copia desde Mi perfil.",
    );
    throw error;
  }
}
const trySave = () => {
  try {
    save();
    return true;
  } catch {
    return false;
  }
};

/* El registro de entrenamiento con series fija el tipo de sesión del día. */
const loggedSets = (d, day) => safe(() => gym.trainingSummary({ date: d, day, state: store.state }).sets, 0);
const dayFor = (d) => actualDay(store.state, d, loggedSets);
const ctx = (d = date) => ({
  date: d,
  day: dayFor(d),
  dayForDate: dayFor,
  state: store.state,
  save,
  refresh: render,
  esc,
});

function download(filename, mime, contents) {
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Interfaz que reciben las pantallas. */
const app = {
  get state() {
    return store.state;
  },
  get date() {
    return date;
  },
  get today() {
    return today();
  },
  get signal() {
    return renderControl.signal;
  },
  store,
  validators,
  modules: { gym, food },
  ctx,
  dayFor,
  save: trySave,
  render,
  notice,
  download,
  exportCopy({ silent = false } = {}) {
    markExported(store.state);
    trySave();
    download("fitlife-" + today() + ".json", "application/json", JSON.stringify(normalizeState(store.state), null, 2));
    if (!silent) {
      render();
      notice("Copia exportada. Guárdala en un lugar privado.");
    }
    return true;
  },
  replaceState(next) {
    const previous = store.state;
    try {
      store.replace(next);
    } catch (error) {
      store.state = previous;
      notice(error.code === "blocked" ? "Descarga primero la copia de los datos dañados (Mi perfil)." : "No se pudo guardar la copia importada.");
      return false;
    }
    date = today();
    hideBanner("data");
    return true;
  },
  wipeAll() {
    store.wipe();
    hideBanner("data");
    date = today();
    page = "dashboard";
    history.replaceState(null, "", "#dashboard");
    render({ focus: "#page-title" });
    notice("Se han borrado todos tus datos de este dispositivo.");
  },
};

/* ------------------------------ interfaz -------------------------------- */
const navLink = (id) =>
  `<a class="nav" href="#${id}" data-page="${id}"${page === id ? ' aria-current="page"' : ""}>${icon(id)}<span>${tabs[id]}</span></a>`;

function chrome() {
  const p = store.state.profile;
  document.querySelector("#sidebar").innerHTML =
    '<div class="brand"><img src="./icons/icon-192.png" alt=""><b>FitLife</b></div>' +
    '<div class="navlabel" aria-hidden="true">ESPACIO PERSONAL</div>' +
    Object.keys(tabs).slice(0, 4).map(navLink).join("") +
    `<div class="navfoot">${navLink("profile")}</div>`;
  const initials = esc((p.name || "FL").slice(0, 2).toUpperCase());
  document.querySelector("#top").innerHTML =
    `<span class="crumb">FitLife <i aria-hidden="true">/</i> <b>${tabs[page]}</b></span><div class="topactions">` +
    `<label class="datecontrol" for="selected-date"><span class="sr-only">Fecha seleccionada: </span>${icon("calendar", 16)} ` +
    `<span>${asDate(date).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}</span>` +
    `<input type="date" value="${date}" id="selected-date"></label>` +
    `<a class="avatar" href="#profile" data-page="profile"${page === "profile" ? ' aria-current="page"' : ""}><span aria-hidden="true">${initials}</span><span class="sr-only">Mi perfil</span></a></div>`;
  const input = document.querySelector("#selected-date");
  input.addEventListener("change", (e) => {
    if (e.target.value) {
      date = e.target.value;
      render({ focus: "#selected-date" });
    }
  });
  input.addEventListener("click", () => {
    try {
      input.showPicker?.();
    } catch {
      /* el navegador no permite abrir el selector desde aquí */
    }
  });
}

function render(options = {}) {
  const focus = options && typeof options === "object" ? options.focus : undefined;
  renderControl.abort();
  renderControl = new AbortController();
  mounted?.destroy?.();
  mounted = null;
  document.querySelector("#module")?.__nutriCleanup?.();
  chrome();
  document.title = `${tabs[page]} · FitLife`;
  main.className = "page-" + page;
  if (page === "dashboard") {
    main.innerHTML = dashboardHTML(app);
    bindDashboard(main, app);
  } else if (page === "progress") {
    main.innerHTML = progressHTML(app);
    bindProgress(main, app);
  } else if (page === "profile") {
    main.innerHTML = profileHTML(app);
    bindProfile(main, app);
  } else {
    main.innerHTML =
      heading(tabs[page], longDate(date) + " · " + sessions[dayFor(date)][0]) + '<div id="module"></div>';
    mounted = (page === "training" ? gym : food).mount(document.querySelector("#module"), ctx());
  }
  if (focus) document.querySelector(focus)?.focus({ preventScroll: false });
}

function move(id, { push = true } = {}) {
  if (!Object.hasOwn(tabs, id)) return;
  const changed = id !== page;
  page = id;
  if (push && changed) history.pushState(null, "", "#" + id);
  render();
  window.scrollTo(0, 0);
  // El foco pasa al título de la página: se anuncia y el siguiente Tab entra en el contenido.
  (document.querySelector("#page-title") || main).focus({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-page]");
  if (link) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    return move(link.dataset.page);
  }
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.history) {
    date = b.dataset.d;
    move(b.dataset.history);
  } else if (b.matches(".day[data-date]")) {
    date = b.dataset.date;
    render({ focus: `.day[data-date="${date}"]` });
  } else if (b.matches(".weekactions [data-shift]")) {
    date = shift(date, Number(b.dataset.shift));
    render({ focus: `.weekactions [data-shift="${b.dataset.shift}"]` });
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id !== "fixture") return;
  store.state.matches[monday(date)] = Number(e.target.value);
  markSetup(store.state, "week");
  if (!trySave()) return;
  render({ focus: "#fixture" });
  notice("Semana adaptada al partido.");
});
window.addEventListener("popstate", () => {
  page = pageFromHash();
  render();
  (document.querySelector("#page-title") || main).focus({ preventScroll: true });
});
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => page === "progress" && fillCharts(main), 150);
});

/* --------------------- avisos de datos al arrancar ----------------------- */
function announceLoad() {
  const download = {
    id: "download",
    label: "Descargar copia",
    primary: true,
    onClick: () => {
      const text = store.backup()?.text || store.held;
      if (!text) return;
      app.download("fitlife-datos-danados.json", "application/json", text);
      if (store.blocked) {
        store.release();
        notice("Copia descargada. Ya se pueden guardar cambios.");
      }
    },
  };
  const ok = { id: "ok", label: "Entendido", onClick: () => hideBanner("data") };
  if (store.status === "reset" || store.status === "recovered") {
    const what =
      store.status === "reset"
        ? "No pudimos leer los datos guardados y hemos empezado con valores por defecto."
        : "Una parte de tus datos guardados no se pudo leer y se ha descartado; el resto se conserva.";
    showBanner({
      id: "data",
      kind: "warn",
      role: "alert",
      text: store.blocked
        ? `${what} <b>No hemos podido guardar una copia del original:</b> descárgala ahora; hasta entonces no se guardarán cambios nuevos.`
        : `${what} Hemos guardado una copia del contenido original en este navegador; también puedes descargarla desde Mi perfil.`,
      actions: [download, ok],
    });
  } else if (store.status === "unavailable" || !getStorage()) {
    showBanner({
      id: "data",
      kind: "warn",
      role: "alert",
      text: "Este navegador no permite guardar datos: lo que registres se perderá al cerrar. Exporta una copia desde Mi perfil para conservarlo.",
      actions: [ok],
    });
  }
}

/* ------------------------- service worker ------------------------------- */
function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("./sw.js")
    .then((registration) => {
      watchForUpdates({
        container: navigator.serviceWorker,
        registration,
        reload: () => location.reload(),
        onAvailable: (apply) =>
          showBanner({
            id: "update",
            role: "status",
            text: "Hay una versión nueva de FitLife disponible.",
            actions: [{ id: "update", label: "Actualizar", primary: true, onClick: apply }],
          }),
      });
      const check = createUpdateChecker(registration);
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
    })
    .catch(() => notice("El modo sin conexión todavía no está disponible."));
}

announceLoad();
render();
registerWorker();
