/* app.js — orquesta el estado, la navegación y las pantallas.
 * La lógica está en módulos pequeños y probados (state, planner, body,
 * checkin, meta, charts, insights, forms, update, reminder); las pantallas
 * (panel, progress, profile) solo generan HTML y enlazan eventos.
 *
 * Entrenamiento y Alimentación son los módulos más pesados (~400 KB): se cargan
 * con import() solo cuando una pantalla los necesita (con esqueleto mientras
 * tanto) y se precargan en segundo plano tras el primer pintado. */
import { dateKey, sessions, actualDay, shift, monday } from "./planner.js";
import { icon, logo } from "./icons.js";
import { createStore, isDateKey, normalizeState } from "./state.js";
import { openStorage } from "./storage.js";
import { esc, longDate } from "./format.js";
import {
  tabs,
  shortTabs,
  TAB_ORDER,
  heading,
  safe,
  tabDirection,
  dateDirection,
  animateValues,
  resetValues,
  placeDayBlob,
  skeletonHTML,
} from "./ui.js";
import { notice, showBanner, hideBanner, progressStart, progressDone } from "./shell.js";
import { dashboardHTML, bindDashboard } from "./panel.js";
import { progressHTML, bindProgress, fillCharts } from "./progress.js";
import { profileHTML, bindProfile } from "./profile.js";
import { markExported, markSetup, shouldShowTour, uiAttributes, uiPrefs } from "./meta.js";
import { watchForUpdates, createUpdateChecker } from "./update.js";
import { initMotion, hideSplash, reveal, settle, viewTransition, reducedMotion, captureSkeleton, releaseSkeleton } from "./motion.js";
import { startTour } from "./tour.js";

/* ------------------------------ estado ---------------------------------- */
// IndexedDB con espejo en localStorage (storage.js). El estado se lee después de
// abrir la base de datos; la pantalla de carga cubre esa espera (unos milisegundos).
const storage = await openStorage({ onError: storageFailed, onStale: storageStale });
// Los validadores de entrenamiento y alimentación viven en sus módulos, que se
// cargan después: hasta entonces esas secciones se conservan tal cual y se
// revalidan (store.adoptValidators) en cuanto llega cada módulo.
const DEFER = () => true;
const validators = { training: DEFER, nutrition: DEFER };
const store = createStore(storage, validators);

/** Una escritura asíncrona en IndexedDB falló (la del momento ya se dio por guardada). */
function storageFailed({ mirrored } = {}) {
  notice(
    mirrored
      ? "No se pudo guardar en la base de datos del dispositivo. De momento queda una copia en el navegador: exporta una copia desde Mi perfil por si acaso."
      : "No se pudo guardar. Exporta una copia desde Mi perfil.",
    { kind: "warn" },
  );
}
/** Otra pestaña (u otra versión de FitLife) guardó datos más nuevos. */
function storageStale() {
  showBanner({
    id: "stale",
    kind: "warn",
    role: "alert",
    text: "<b>Tus datos han cambiado en otra ventana de FitLife.</b> Recarga para ver la versión más reciente; mientras tanto, aquí no se guardarán cambios.",
    actions: [{ id: "reload", label: "Recargar", primary: true, onClick: () => location.reload() }],
  });
}

/* ---------------------- módulos pesados (carga diferida) ---------------------- */
const loaded = { gym: null, food: null };
const loading = {};
const NEEDS = { dashboard: ["gym", "food"], progress: ["gym", "food"], training: ["gym"], nutrition: ["gym", "food"], profile: [] };
function adopt() {
  const dropped = store.adoptValidators({
    ...(loaded.gym ? { training: loaded.gym.isValidTrainingState } : {}),
    ...(loaded.food ? { nutrition: loaded.food.isValidNutritionState } : {}),
  });
  if (dropped.length) announceLoad();
}
function load(name) {
  loading[name] ||= (name === "gym" ? import("./training.js") : import("./nutrition.js")).then(
    (mod) => {
      loaded[name] = mod;
      adopt();
      return mod;
    },
    (error) => {
      delete loading[name]; // se reintentará en la próxima navegación
      throw error;
    },
  );
  return loading[name];
}
const ready = (list) => list.every((n) => loaded[n]);
const ensure = (list) => Promise.all(list.map(load));

/* ------------------------------ fecha ---------------------------------- */
const today = () => dateKey(new Date());
const DATE_KEY = "fitlife.fecha";
// La fecha elegida sobrevive a una recarga de la pestaña, pero solo el mismo día.
function restoreDate() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DATE_KEY) || "null");
    if (saved && saved.on === today() && isDateKey(saved.date)) return saved.date;
  } catch {
    /* sin sessionStorage */
  }
  return today();
}
function rememberDate() {
  try {
    sessionStorage.setItem(DATE_KEY, JSON.stringify({ date, on: today() }));
  } catch {
    /* sin sessionStorage */
  }
}

const main = document.querySelector("main");
let date = restoreDate();
const pageFromHash = () => (Object.hasOwn(tabs, location.hash.slice(1)) ? location.hash.slice(1) : "dashboard");
let page = pageFromHash();
let mounted;
let renderControl = new AbortController();
let renderToken = 0;

function save() {
  try {
    store.save();
  } catch (error) {
    notice(
      error.code === "blocked"
        ? "No se guardan cambios nuevos hasta que descargues la copia de los datos dañados (Mi perfil)."
        : error.code === "stale"
          ? "No se ha guardado: tus datos cambiaron en otra ventana. Recarga FitLife para seguir."
          : "No se pudo guardar. Exporta una copia desde Mi perfil.",
      { kind: "warn" },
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
const loggedSets = (d, day) => (loaded.gym ? safe(() => loaded.gym.trainingSummary({ date: d, day, state: store.state }).sets, 0) : 0);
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

/** Aplica las preferencias de lectura a <html> (también lo hace el script de index.html antes de pintar). */
function applyUi(prefs = uiPrefs(store.state)) {
  const root = document.documentElement;
  for (const [attr, value] of Object.entries(uiAttributes(prefs))) {
    if (value) root.setAttribute(attr, value);
    else root.removeAttribute(attr);
  }
  storage.mirrorUi(prefs); // para el script de index.html en el próximo arranque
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
  get page() {
    return page;
  },
  store,
  /** Fachada de almacenamiento (storage.js): kind, flush(), estimate(), persist(). */
  storage,
  validators,
  /** Módulos de entrenamiento y alimentación (objetos vacíos mientras no han cargado). */
  get modules() {
    return { gym: loaded.gym || {}, food: loaded.food || {} };
  },
  /** Carga ambos módulos y sus validadores (p. ej. antes de importar una copia). */
  ensureModules: () => ensure(["gym", "food"]),
  ctx,
  dayFor,
  save: trySave,
  render,
  notice,
  download,
  applyUi,
  startTour: () => startTour(app),
  exportCopy({ silent = false } = {}) {
    markExported(store.state);
    trySave();
    download("fitlife-" + today() + ".json", "application/json", JSON.stringify(normalizeState(store.state), null, 2));
    if (!silent) {
      render();
      notice("Copia exportada. Guárdala en un lugar privado.", { kind: "success" });
    }
    return true;
  },
  replaceState(next) {
    const previous = store.state;
    try {
      store.replace(next);
    } catch (error) {
      store.state = previous;
      notice(
        error.code === "blocked"
          ? "Descarga primero la copia de los datos dañados (Mi perfil)."
          : error.code === "stale"
            ? "No se ha importado: tus datos cambiaron en otra ventana. Recarga FitLife e inténtalo de nuevo."
            : "No se pudo guardar la copia importada.",
        { kind: "warn" },
      );
      return false;
    }
    date = today();
    rememberDate();
    hideBanner("data");
    applyUi();
    return true;
  },
  wipeAll() {
    store.wipe();
    hideBanner("data");
    date = today();
    rememberDate();
    page = "dashboard";
    history.replaceState(null, "", "#dashboard");
    applyUi();
    render({ focus: "#page-title", enter: true });
    notice("Se han borrado todos tus datos de este dispositivo.", { kind: "success" });
  },
};

/* ------------------------------ cabecera y barra -------------------------------- */
let shellBuilt = false;
function buildShell() {
  const items = TAB_ORDER.map(
    (id) =>
      `<li><a class="nav" href="#${id}" data-page="${id}">${icon(id, 22)}<span class="nav-label"><span class="nav-full">${tabs[id]}</span>` +
      `<span class="nav-short" aria-hidden="true">${shortTabs[id]}</span></span></a></li>`,
  ).join("");
  const sidebar = document.querySelector("#sidebar");
  sidebar.classList.add("fx-glass-strong");
  sidebar.innerHTML =
    `<a class="brand" href="#dashboard" data-page="dashboard" aria-label="FitLife, ir a Mi panel">${logo(40)}<b class="fx-wordmark" aria-hidden="true">FitLife</b></a>` +
    '<div class="navlabel" aria-hidden="true">ESPACIO PERSONAL</div>' +
    `<div class="navwrap"><span class="nav-blob" aria-hidden="true"></span><ul class="navlist">${items}</ul></div>`;
  const top = document.querySelector("#top");
  top.classList.add("fx-glass-strong");
  top.innerHTML =
    `<a class="top-brand" href="#dashboard" data-page="dashboard" aria-label="FitLife, ir a Mi panel">${logo(34)}</a>` +
    `<p class="top-title" aria-hidden="true"></p><div class="topactions">` +
    `<label class="datecontrol" for="selected-date"><span class="sr-only">Fecha seleccionada: </span>${icon("calendar", 18)} ` +
    `<span class="datetext"></span><input type="date" id="selected-date"></label>` +
    `<a class="avatar" href="#profile" data-page="profile"><span aria-hidden="true" class="initials"></span><span class="sr-only">Mi perfil</span></a></div>`;
  const input = top.querySelector("#selected-date");
  input.addEventListener("change", (e) => {
    if (e.target.value && isDateKey(e.target.value)) changeDate(e.target.value, { focus: "#selected-date" });
  });
  input.addEventListener("click", () => {
    try {
      input.showPicker?.();
    } catch {
      /* el navegador no permite abrir el selector desde aquí */
    }
  });
  addEventListener("resize", () => placeNavBlob(false));
  shellBuilt = true;
}

let blobAt = null; // posición anterior del indicador líquido
function placeNavBlob(animate = true) {
  const list = document.querySelector("#sidebar .navwrap");
  const blob = list?.querySelector(".nav-blob");
  const link = list?.querySelector('.nav[aria-current="page"]');
  if (!blob) return;
  if (!link) {
    blob.style.opacity = "0";
    return;
  }
  blob.style.opacity = "";
  const next = { x: link.offsetLeft, y: link.offsetTop, w: link.offsetWidth, h: link.offsetHeight };
  blob.style.setProperty("--x", next.x + "px");
  blob.style.setProperty("--y", next.y + "px");
  blob.style.setProperty("--w", next.w + "px");
  blob.style.setProperty("--h", next.h + "px");
  const prev = blobAt;
  blobAt = next;
  if (!animate || !prev || reducedMotion() || typeof blob.animate !== "function") return;
  if (prev.x === next.x && prev.y === next.y) return;
  // gota que se estira hacia la pestaña nueva y se recoge con un muelle
  const horizontal = prev.y === next.y;
  const mid = horizontal
    ? `translate(${(prev.x + next.x) / 2}px, ${next.y}px) scaleX(${1 + Math.min(Math.abs(next.x - prev.x) / next.w, 2) * 0.35}) scaleY(.86)`
    : `translate(${next.x}px, ${(prev.y + next.y) / 2}px) scaleY(${1 + Math.min(Math.abs(next.y - prev.y) / next.h, 3) * 0.25}) scaleX(.94)`;
  blob.animate(
    [{ transform: `translate(${prev.x}px, ${prev.y}px)` }, { transform: mid, offset: 0.4 }, { transform: `translate(${next.x}px, ${next.y}px)` }],
    { duration: 560, easing: "cubic-bezier(.34,1.45,.64,1)" },
  );
}

function chrome() {
  if (!shellBuilt) buildShell();
  const p = store.state.profile;
  document.querySelectorAll("#sidebar .nav, #top .avatar").forEach((a) => {
    if (a.dataset.page === page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  const top = document.querySelector("#top");
  top.querySelector(".top-title").textContent = tabs[page];
  // «3 dic»; el año solo aparece si no es el actual (deja sitio al título compacto)
  const shown = new Date(date + "T12:00:00");
  top.querySelector(".datetext").textContent = shown.toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    ...(shown.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
  const input = top.querySelector("#selected-date");
  if (input.value !== date) input.value = date;
  top.querySelector(".initials").textContent = (p.name || "FL").trim().slice(0, 2).toUpperCase() || "FL";
  placeNavBlob(true);
}

/* Título grande que se contrae en la cabecera al desplazar (estilo iOS). */
let titleObserver;
function watchTitle() {
  const root = document.documentElement;
  titleObserver?.disconnect();
  const title = document.querySelector("#page-title");
  if (!title || typeof IntersectionObserver !== "function") return;
  titleObserver = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting && entry.boundingClientRect.top < 80) root.dataset.titleOff = "";
      else delete root.dataset.titleOff;
    },
    { rootMargin: "-64px 0px 0px 0px" },
  );
  titleObserver.observe(title);
}

/* ------------------------------ pintado -------------------------------- */
/** Recuerda el control con el foco para devolverlo tras repintar (por id o data-focus). */
function focusKey() {
  const el = document.activeElement;
  if (!el || !main.contains(el) || el === main) return null;
  if (el.id) return "#" + CSS.escape(el.id);
  if (el.dataset?.focus) return `[data-focus="${CSS.escape(el.dataset.focus)}"]`;
  if (el.dataset?.action) return `[data-action="${CSS.escape(el.dataset.action)}"]`;
  if (el.dataset?.date) return `.day[data-date="${el.dataset.date}"]`;
  return null;
}

function render(options = {}) {
  const opts = options && typeof options === "object" && !(options instanceof Event) ? options : {};
  const token = ++renderToken;
  const restore = opts.focus || focusKey();
  const prevDay = opts.fromDay ?? -1;
  renderControl.abort();
  renderControl = new AbortController();
  mounted?.destroy?.();
  mounted = null;
  document.querySelector("#module")?.__nutriCleanup?.();
  chrome();
  document.title = `${tabs[page]} · FitLife`;
  main.className = "page-" + page;
  const need = NEEDS[page] || [];
  if (!ready(need)) {
    // Esqueleto mientras llega el módulo pesado; después se pinta de verdad.
    main.innerHTML = skeletonHTML(tabs[page]);
    main.setAttribute("aria-busy", "true");
    progressStart();
    ensure(need).then(
      () => token === renderToken && render({ ...opts, focus: opts.focus || restore }),
      () => {
        if (token !== renderToken) return;
        main.removeAttribute("aria-busy");
        progressDone();
        main.innerHTML =
          heading(tabs[page], "No se pudo cargar esta sección.") +
          `<section class="card fx-glass"><p>Comprueba la conexión y vuelve a intentarlo.</p><button type="button" class="btn fx-btn fx-btn-gold" data-action="retry">Reintentar</button></section>`;
        main.querySelector('[data-action="retry"]').addEventListener("click", () => render({ enter: true }));
      },
    );
    return;
  }
  main.removeAttribute("aria-busy");
  // Si había esqueleto, se queda encima un instante y se funde mientras aparece el contenido.
  const skeleton = captureSkeleton(main);
  if (opts.enter) resetValues();
  if (page === "dashboard") {
    main.innerHTML = dashboardHTML(app);
    bindDashboard(main, app);
  } else if (page === "progress") {
    main.innerHTML = progressHTML(app);
    bindProgress(main, app, { enter: Boolean(opts.enter) });
  } else if (page === "profile") {
    main.innerHTML = profileHTML(app);
    bindProfile(main, app);
  } else {
    main.innerHTML =
      heading(tabs[page], longDate(date) + " · " + sessions[dayFor(date)][0]) + '<div id="module"></div>';
    const mod = page === "training" ? loaded.gym : loaded.food;
    try {
      mounted = mod.mount(document.querySelector("#module"), ctx());
    } catch {
      document.querySelector("#module").innerHTML =
        `<section class="card"><p>Esta sección no se pudo mostrar. Tus datos siguen guardados.</p></section>`;
    }
  }
  // Revelado escalonado solo al entrar en una pantalla, nunca al repintar por un cambio.
  if (opts.enter) reveal(main);
  else settle(main);
  releaseSkeleton(skeleton, main);
  animateValues(main);
  placeDayBlob(main, prevDay, !opts.enter);
  watchTitle();
  progressDone();
  if (restore) {
    const target = main.querySelector(restore) || document.querySelector(restore);
    target?.focus({ preventScroll: !opts.focus });
  }
}

/* ------------------------------ navegación ------------------------------ */
function move(id, { push = true } = {}) {
  if (!Object.hasOwn(tabs, id)) return;
  const changed = id !== page;
  const dir = tabDirection(page, id);
  if (push && changed) history.pushState(null, "", "#" + id);
  progressStart();
  viewTransition(() => {
    page = id;
    render({ enter: changed });
    window.scrollTo(0, 0);
    delete document.documentElement.dataset.titleOff; // arriba del todo: vuelve el título grande
    // El foco pasa al título de la página: se anuncia y el siguiente Tab entra en el contenido.
    (document.querySelector("#page-title") || main).focus({ preventScroll: true });
  }, dir, { kind: "tab" });
  const link = document.querySelector(`#sidebar .nav[data-page="${id}"]`);
  if (changed && link && !reducedMotion()) {
    link.classList.remove("bump");
    void link.offsetWidth;
    link.classList.add("bump");
  }
}

function changeDate(next, { focus, scope } = {}) {
  if (!isDateKey(next) || next === date) return;
  const dir = dateDirection(date, next);
  const fromDay = [...main.querySelectorAll(".days .day")].findIndex((d) => d.classList.contains("selected"));
  const root = document.documentElement;
  if (scope) root.dataset.vtScope = scope;
  const t = viewTransition(() => {
    date = next;
    rememberDate();
    render({ focus, fromDay: scope === "day" ? fromDay : -1 });
  }, dir, { kind: "date" });
  if (t) t.finished.finally(() => delete root.dataset.vtScope).catch(() => {});
  else delete root.dataset.vtScope;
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
    rememberDate();
    move(b.dataset.history);
  } else if (b.matches(".day[data-date]")) {
    changeDate(b.dataset.date, { focus: `.day[data-date="${b.dataset.date}"]`, scope: "day" });
  } else if (b.matches(".weekactions [data-shift]")) {
    changeDate(shift(date, Number(b.dataset.shift)), { focus: `.weekactions [data-shift="${b.dataset.shift}"]` });
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id !== "fixture") return;
  store.state.matches[monday(date)] = Number(e.target.value);
  markSetup(store.state, "week");
  if (!trySave()) return;
  render({ focus: "#fixture" });
  notice("Semana adaptada al partido.", { kind: "success" });
});
// Atrás/adelante del navegador y cambios manuales del hash.
const onHistory = () => {
  const next = pageFromHash();
  if (next !== page) move(next, { push: false });
};
window.addEventListener("popstate", onHistory);
window.addEventListener("hashchange", onHistory);

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (page === "progress") fillCharts(main);
    placeDayBlob(main, -1, false);
  }, 150);
});

/* Parallax suave del héroe (solo transform, oyente pasivo). */
let parallaxFrame = 0;
addEventListener(
  "scroll",
  () => {
    if (parallaxFrame || reducedMotion()) return;
    parallaxFrame = requestAnimationFrame(() => {
      parallaxFrame = 0;
      const media = main.querySelector(".hero-media");
      if (!media) return;
      const y = Math.min(window.scrollY, 400);
      media.style.setProperty("--py", (y * 0.12).toFixed(1) + "px");
    });
  },
  { passive: true },
);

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
        notice("Copia descargada. Ya se pueden guardar cambios.", { kind: "success" });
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
  } else if (storage.kind === "unavailable") {
    showBanner({
      id: "data",
      kind: "warn",
      role: "alert",
      text: "No se pudo abrir la base de datos de FitLife. Tus datos siguen guardados en este dispositivo: recarga la página. Hasta entonces no se guardarán cambios.",
      actions: [{ id: "reload", label: "Recargar", primary: true, onClick: () => location.reload() }],
    });
  } else if (store.status === "unavailable" || storage.kind === "memory") {
    showBanner({
      id: "data",
      kind: "warn",
      role: "alert",
      text: "Este navegador no permite guardar datos: lo que registres se perderá al cerrar. Exporta una copia desde Mi perfil para conservarlo.",
      actions: [ok],
    });
  }
  if (storage.foreign)
    showBanner({
      id: "foreign",
      kind: "warn",
      role: "alert",
      text: "Una versión anterior de FitLife guardó cambios en este navegador que no están en tus datos. Descárgalos y usa «Importar copia → Combinar» en Mi perfil para recuperarlos.",
      actions: [
        {
          id: "download",
          label: "Descargar",
          primary: true,
          onClick: () => {
            app.download("fitlife-version-anterior.json", "application/json", storage.foreign);
            storage.dropForeign();
            hideBanner("foreign");
            notice("Datos de la versión anterior descargados.", { kind: "success" });
          },
        },
        { id: "discard", label: "Descartar", onClick: () => (storage.dropForeign(), hideBanner("foreign")) },
      ],
    });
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
    .catch(() => {
      /* Sin service worker la app funciona igual; solo falta el modo sin conexión. No se molesta con un aviso. */
    });
}

applyUi();
announceLoad();
initMotion();
render({ enter: true });
hideSplash();
// Precarga en segundo plano de los módulos que aún no hacen falta.
const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
// (después de retirar la pantalla de carga, para no competir con el primer pintado)
setTimeout(() => idle(() => ensure(["gym", "food"]).catch(() => {})), 2000);
// Recorrido guiado de primer uso (solo al entrar por Mi panel, tras la pantalla de carga).
if (shouldShowTour(store.state) && page === "dashboard")
  setTimeout(() => page === "dashboard" && !document.querySelector("dialog[open]") && app.startTour(), reducedMotion() ? 300 : 1400);
registerWorker();
