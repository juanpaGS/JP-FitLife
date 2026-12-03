/* profile.js — pantalla «Mi perfil»: datos, recordatorio, copia de seguridad,
 * almacenamiento, importación (combinar o sustituir) y borrado de todos los datos. */
import { days, monday, matchFor } from "./planner.js";
import { esc, fullDate, longDate, plural } from "./format.js";
import { animateValues, barHTML, btnClass, heading } from "./ui.js";
import { autoClear, describedBy, errorSlot, parseProfileForm, showErrors } from "./forms.js";
import { buildReminder, isTime } from "./reminder.js";
import { backupReminder, markSetup, setUiPref, uiPrefs } from "./meta.js";
import { MAX_IMPORT_BYTES, importErrorMessage, importState } from "./state.js";
import { describeMerge, mergeErrorMessage, mergeState } from "./merge.js";
import { storageSummary } from "./storage.js";
import { openDialog } from "./dialog.js";
import { checkMark, icon, logo } from "./icons.js";
import { confirmButton } from "./shell.js";
import { celebrate, countUp, enter, pop } from "./motion.js";

export const APP_VERSION = "2.0";
const card = (tag, id, inner, extra = "", attrs = "") =>
  `<${tag} class="card fx-glass ${extra}" aria-labelledby="${id}" data-reveal ${attrs}>${inner}</${tag}>`;

const backupDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
};

function recoveredCard(app) {
  const backup = app.store.backup();
  if (!backup && !app.store.held) return "";
  const when = backup?.at && backupDate(backup.at);
  return (
    `<section class="card fx-glass warncard" aria-labelledby="corrupt-title" data-reveal><h2 id="corrupt-title">Copia de datos que no se pudieron leer</h2>` +
    `<p>${when ? `El ${esc(when)}` : "Hace un tiempo"} FitLife no pudo leer parte de los datos guardados y arrancó con valores por defecto. ` +
    `Guardamos el contenido original para que no se pierda. Puedes descargarlo y, si lo necesitas, pedir ayuda para recuperarlo.</p>` +
    `<div class="rowactions"><button type="button" class="${btnClass("btn")}" data-action="download-backup">${icon("download", 18)} Descargar copia</button>` +
    `<button type="button" class="textbtn danger" data-action="discard-backup">Eliminar esta copia</button></div></section>`
  );
}

/** Línea «Guardado en este dispositivo · 120 KB · protegido…» con la barra de uso. */
function storageInfoHTML(app) {
  const facade = app.storage;
  const info = facade?.lastEstimate || { kind: facade?.kind || "memory", bytes: null, persisted: null };
  const s = storageSummary(info);
  return (
    `<div class="storage-info fx-flat" id="storage-info" data-kind="${esc(info.kind)}">` +
    `<p class="storage-line"><span class="storage-dot" aria-hidden="true"></span><span id="storage-line">${esc(s.line)}</span></p>` +
    barHTML("storage", s.pct, "fx-bar-thin") +
    `<p class="hint" id="storage-detail"${s.detail ? "" : " hidden"}>${esc(s.detail)}</p>` +
    `<p class="hint" id="storage-advice"${s.advice ? "" : " hidden"}>${esc(s.advice)}</p></div>`
  );
}
/** Rellena la línea de almacenamiento cuando el navegador responde (estimate es asíncrono). */
function fillStorageInfo(root, app) {
  const box = root.querySelector("#storage-info");
  if (!box || typeof app.storage?.estimate !== "function") return;
  app.storage.estimate().then(
    (info) => {
      if (!box.isConnected) return;
      const s = storageSummary(info);
      box.dataset.kind = info.kind;
      box.querySelector("#storage-line").textContent = s.line;
      for (const [id, text] of [["#storage-detail", s.detail], ["#storage-advice", s.advice]]) {
        const el = box.querySelector(id);
        el.textContent = text;
        el.hidden = !text;
      }
      const bar = box.querySelector("[data-ring]");
      if (bar) bar.dataset.pct = String(s.pct);
      animateValues(box);
    },
    () => {},
  );
}

function backupCard(app) {
  const r = backupReminder(app.state, app.today);
  const last = app.state.meta?.lastExport;
  const lastText = last && !Number.isNaN(Date.parse(last)) ? `Última copia exportada: ${esc(backupDate(last))}.` : "Todavía no has exportado ninguna copia.";
  return (
    `<section class="card fx-glass backup" aria-labelledby="backup-title" data-reveal><h2 id="backup-title">Copia personal</h2>` +
    storageInfoHTML(app) +
    `<p>Tu historial se guarda solo en este dispositivo, sin cuentas ni servidores. Exporta una copia para llevarla a otro dispositivo o recuperar tus registros.</p>` +
    `<p class="muted" id="last-export">${lastText}</p>` +
    (r.due
      ? `<div class="callout" role="note"><b>Toca hacer una copia</b><p>${r.never ? `Llevas ${plural(r.days, "día", "días")} con datos sin copia.` : `Han pasado ${plural(r.days, "día", "días")} desde tu última copia y tienes datos nuevos.`}</p></div>`
      : "") +
    `<div class="rowactions"><button id="export" type="button" class="${btnClass("btn")}">${icon("download", 18)} Exportar copia</button>` +
    `<label class="filebtn fx-btn">${icon("upload", 18)} Importar copia<input type="file" id="import" accept=".json,application/json" aria-describedby="import-status import-ok"></label></div>` +
    `<p class="field-error" id="import-status" role="alert" hidden></p><p class="dialog-status" id="import-ok" role="status"></p>` +
    `<p class="hint">El archivo contiene datos personales: guárdalo en un lugar privado. Al importar podrás combinar la copia con tus datos o sustituirlos.</p></section>`
  );
}

/* --------------------------- importar una copia --------------------------- */
const importOption = (value, title, text, { checked = false, disabled = false, badge = "", extra = "" } = {}) =>
  `<label class="import-mode ${extra}"><input type="radio" name="import-mode" value="${value}" aria-describedby="import-${value}-desc"${checked ? " checked" : ""}${disabled ? " disabled" : ""}>` +
  `<span class="import-mode-text"><span class="import-mode-title">${esc(title)}${badge ? ` <span class="import-badge">${esc(badge)}</span>` : ""}</span>` +
  `<small id="import-${value}-desc">${esc(text)}</small></span></label>`;

const mergeDetail = (d) =>
  d.nothing ? d.text : [d.mergedText, d.conflictText, d.settingsText, d.adoptedText].filter(Boolean).join(" ");

/** Resumen de lo que hará «Combinar»: contadores (decorativos) y el texto completo. */
function importSummaryHTML(merge, prefer) {
  const d = describeMerge(merge.summary, prefer);
  const tiles = d.items.length
    ? `<ul class="import-tiles" aria-hidden="true">${d.items
        .map((i) => `<li class="fx-flat"><b class="num" data-to="${i.n}">${i.n}</b><span>${esc(i.label)}</span></li>`)
        .join("")}</ul><p class="sr-only">${esc(d.addedText)}</p>`
    : "";
  const rest = mergeDetail(d);
  const choice = d.needsChoice
    ? `<fieldset class="import-prefer"><legend>En los días que coinciden, conservar lo de</legend><div class="segmented">` +
      `<label><input type="radio" name="import-prefer" value="device"${prefer === "device" ? " checked" : ""}><span>Este dispositivo</span></label>` +
      `<label><input type="radio" name="import-prefer" value="copy"${prefer === "copy" ? " checked" : ""}><span>La copia</span></label></div></fieldset>`
    : "";
  return (
    `<section class="import-summary fx-flat" data-mode="merge" aria-labelledby="import-sum-title"><h3 id="import-sum-title">Qué cambiará</h3>` +
    tiles +
    `<p class="import-text" id="import-text" aria-live="polite"${rest ? "" : " hidden"}>${esc(rest)}</p>` +
    choice +
    `</section>`
  );
}

/**
 * Diálogo de importación: «Combinar con mis datos» (recomendado) o «Sustituir todo».
 * Devuelve { mode: 'merge'|'replace', prefer } o null si se cancela.
 */
async function askImport(app, fileName, result) {
  const merges = {
    device: mergeState(app.state, result.state, { prefer: "device", validators: app.validators }),
    copy: mergeState(app.state, result.state, { prefer: "copy", validators: app.validators }),
  };
  const canMerge = merges.device.ok && merges.copy.ok;
  let mode = canMerge ? "merge" : null;
  let prefer = "device";
  const dropped = result.dropped.length
    ? `<p class="muted">${result.dropped.length === 1 ? "Se ignorará 1 campo desconocido" : `Se ignorarán ${result.dropped.length} campos desconocidos`} del archivo.</p>`
    : "";
  const exportedBefore = app.state.meta?.lastExport;
  const mergeText = canMerge
    ? "Añade lo que falta y conserva lo que ya tienes en este dispositivo."
    : mergeErrorMessage(merges.device.ok ? merges.copy : merges.device);
  const choice = await openDialog({
    title: "Importar copia",
    className: "import-dialog",
    body:
      `<p class="import-file">${icon("upload", 18)}<span>Archivo <b>${esc(fileName)}</b>. ¿Cómo quieres usarlo?</span></p>${dropped}` +
      `<fieldset class="import-modes"><legend class="sr-only">Cómo importar la copia</legend>` +
      importOption("merge", "Combinar con mis datos", mergeText, { checked: canMerge, disabled: !canMerge, badge: "Recomendado", extra: "is-recommended" }) +
      importOption("replace", "Sustituir todo", "Borra los datos de este dispositivo y deja solo los de la copia.", { extra: "is-danger" }) +
      `</fieldset>` +
      (canMerge ? importSummaryHTML(merges.device, prefer) : "") +
      `<div class="callout import-warn" data-mode="replace" hidden><b>${icon("warn", 16)} No se puede deshacer</b>` +
      `<p>Los datos de este dispositivo se reemplazarán por los de la copia. Si quieres conservarlos, exporta antes una copia.</p></div>` +
      `<p id="dialog-status" role="status" class="dialog-status"></p>`,
    actions: [
      {
        value: "export",
        label: "Exportar mis datos actuales primero",
        kind: "ghost",
        keepOpen: true,
        onClick: (ev, dialog) => {
          app.exportCopy({ silent: true });
          dialog.querySelector("#dialog-status").innerHTML = `${checkMark(18)} Copia de tus datos actuales exportada.`;
        },
      },
      { value: "cancel", label: "Cancelar", kind: "ghost", autofocus: true },
      { value: "confirm", label: canMerge ? "Combinar datos" : "Sustituir mis datos", kind: canMerge ? "primary" : "danger" },
    ],
    onOpen: (dialog) => {
      const confirm = dialog.querySelector('[data-action="confirm"]');
      const sync = () => {
        const replace = mode === "replace";
        confirm.disabled = !mode;
        confirm.textContent = replace ? "Sustituir mis datos" : "Combinar datos";
        confirm.classList.toggle("fx-btn-gold", !replace);
        confirm.classList.toggle("dlg-primary", !replace);
        confirm.classList.toggle("dlg-danger", replace);
        dialog.querySelectorAll("[data-mode]").forEach((el) => {
          const show = el.dataset.mode === mode;
          if (show && el.hidden) {
            el.hidden = false;
            enter(el);
          } else el.hidden = !show;
        });
      };
      dialog.querySelectorAll('input[name="import-mode"]').forEach((input) =>
        input.addEventListener("change", () => {
          mode = input.value === "replace" ? "replace" : "merge";
          sync();
        }),
      );
      dialog.querySelectorAll('input[name="import-prefer"]').forEach((input) =>
        input.addEventListener("change", () => {
          prefer = input.value === "copy" ? "copy" : "device";
          const text = dialog.querySelector("#import-text");
          if (text) text.textContent = mergeDetail(describeMerge(merges[prefer].summary, prefer));
        }),
      );
      sync();
      dialog.querySelectorAll(".import-tiles [data-to]").forEach((el, i) =>
        setTimeout(() => el.isConnected && countUp(el, Number(el.dataset.to), { from: 0, dur: 900 }), 140 + i * 90),
      );
    },
  });
  if (choice !== "confirm" || !mode) {
    if (app.state.meta?.lastExport !== exportedBefore) app.render({ focus: "#import" });
    return null;
  }
  return { mode, prefer };
}

export function profileHTML(app) {
  const { state, date } = app;
  const p = state.profile;
  const picks = (key, label) =>
    `<fieldset><legend>${label}</legend><div class="checks">${days
      .map((d, i) => `<label><input type="checkbox" name="${key}" value="${i}" aria-label="${d}" ${p[key].includes(i) ? "checked" : ""}><span aria-hidden="true">${d.slice(0, 3)}</span></label>`)
      .join("")}</div></fieldset>`;
  const options = ["Sin confirmar o sin partido", ...days]
    .map((s, i) => `<option value="${i - 1}" ${matchFor(state, date) === i - 1 ? "selected" : ""}>${s}</option>`)
    .join("");
  return (
    heading("Mi perfil", "Configura tu semana y los datos que usas para planificar.") +
    recoveredCard(app) +
    `<form id="personal" class="card fx-glass" novalidate aria-labelledby="personal-title" data-reveal><h2 id="personal-title">Datos del deportista</h2><div class="formgrid">` +
    `<div class="field"><label for="p-name">Nombre</label><input id="p-name" name="name" maxlength="60" autocomplete="given-name" autocapitalize="words" enterkeyhint="next" value="${esc(p.name)}" ${describedBy("personal", "name")}>${errorSlot("personal", "name")}</div>` +
    `<div class="field"><label for="p-birth">Fecha de nacimiento</label><input id="p-birth" type="date" name="birth" max="${app.today}" autocomplete="bday" value="${esc(p.birth)}" ${describedBy("personal", "birth")}>${errorSlot("personal", "birth")}</div>` +
    `<div class="field"><label for="p-weight">Peso (kg)</label><input id="p-weight" name="weight" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" required value="${esc(String(p.weight).replace(".", ","))}" ${describedBy("personal", "weight", "p-weight-hint")}>` +
    `<span class="hint" id="p-weight-hint">Entre 30 y 250. Si registras tu peso en Progreso, este valor se actualiza solo.</span>${errorSlot("personal", "weight")}</div>` +
    `<div class="field"><label for="p-height">Altura (cm)</label><input id="p-height" name="height" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" required value="${p.height}" ${describedBy("personal", "height", "p-height-hint")}><span class="hint" id="p-height-hint">Entre 120 y 240, por ejemplo 178</span>${errorSlot("personal", "height")}</div></div>` +
    `<h2>Disponibilidad semanal</h2>${picks("gymDays", "Días disponibles para el gimnasio")}${picks("footballDays", "Entrenamientos con el equipo")}` +
    `<div class="field"><label for="p-match">Partido de la semana del ${esc(longDate(monday(date)).replace(/^[^,]+, /, ""))}</label><select id="p-match" name="match">${options}</select></div>` +
    `<p class="muted">Al elegir un partido, se ajustan la víspera, la recuperación y los objetivos de alimentación.</p><button class="${btnClass("btn")}" type="submit">Guardar perfil</button></form>` +
    readingCard(app) +
    card(
      "form",
      "reminder-title",
      `<h2 id="reminder-title">Recordatorio diario</h2>` +
        `<p>Elige una hora y abre el archivo en tu calendario para activar el aviso de registro.</p>` +
        `<div class="field"><label for="reminder-hour">Hora</label><input id="reminder-hour" type="time" name="hour" value="21:00" required ${describedBy("reminder", "hour")}>${errorSlot("reminder", "hour")}</div>` +
        `<button class="${btnClass("ghost")}" type="submit">${icon("bell", 18)} Descargar aviso</button>`,
      "",
      'id="reminder" novalidate',
    ) +
    backupCard(app) +
    aboutCard() +
    `<section class="card fx-glass dangerzone" aria-labelledby="danger-title" data-reveal><h2 id="danger-title">Borrar mis datos</h2>` +
    `<p>Elimina de este dispositivo tu perfil, entrenamientos, comidas, pesos, check-ins y marcas. Antes te ofreceremos exportar una copia.</p>` +
    `<button type="button" class="btn danger fx-btn" id="wipe">${icon("trash", 18)} Borrar todos mis datos</button></section>`
  );
}

/** «Lectura y accesibilidad»: tamaño del texto, contraste alto y movimiento reducido. */
function readingCard(app) {
  const ui = uiPrefs(app.state);
  const size = [
    ["normal", "Normal"],
    ["large", "Grande"],
    ["xlarge", "Muy grande"],
  ]
    .map(
      ([v, label]) =>
        `<label data-size="${v}"><input type="radio" name="ui-text" value="${v}" ${ui.text === v ? "checked" : ""}><span>${label}</span></label>`,
    )
    .join("");
  return card(
    "section",
    "reading-title",
    `<span class="eyebrow">${icon("text", 16)} AJUSTES</span><h2 id="reading-title">Lectura y accesibilidad</h2>` +
      `<fieldset class="reading-size"><legend>Tamaño del texto</legend><div class="segmented" role="radiogroup" aria-label="Tamaño del texto">${size}</div></fieldset>` +
      `<label class="switchrow"><span><b>Contraste alto</b><small>Superficies opacas, bordes marcados y texto blanco.</small></span>` +
      `<input type="checkbox" role="switch" id="ui-contrast" ${ui.contrast ? "checked" : ""}></label>` +
      `<label class="switchrow"><span><b>Reducir movimiento</b><small>Quita animaciones y transiciones. También se respeta el ajuste del sistema.</small></span>` +
      `<input type="checkbox" role="switch" id="ui-motion" ${ui.motion === "reduced" ? "checked" : ""}></label>` +
      `<p class="preview" aria-hidden="true"><b>Vista previa:</b> así se leen los textos de FitLife con estos ajustes.</p>` +
      `<p class="dialog-status" id="reading-status" role="status"></p>` +
      `<div class="rowactions"><button type="button" class="${btnClass("ghost")}" data-action="tour">${icon("sparkle", 18)} Ver el recorrido de nuevo</button></div>`,
  );
}

function aboutCard() {
  return card(
    "section",
    "about-title",
    `<div class="aboutrow">${logo(52)}<div><h2 id="about-title">Acerca de FitLife</h2><p class="muted">Versión ${APP_VERSION}. Tus datos se quedan en este dispositivo.</p></div></div>` +
      `<button type="button" class="${btnClass("ghost")}" data-action="about">${icon("info", 18)} Más información</button>`,
  );
}

export function bindProfile(root, app) {
  const form = root.querySelector("#personal");
  autoClear(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const parsed = parseProfileForm(
      { name: f.get("name"), birth: f.get("birth"), weight: f.get("weight"), height: f.get("height"), gymDays: f.getAll("gymDays"), footballDays: f.getAll("footballDays") },
      app.today,
    );
    if (!parsed.ok) return showErrors(form, parsed.errors);
    Object.assign(app.state.profile, parsed.value);
    markSetup(app.state, "profile");
    const match = Number(f.get("match"));
    if (match !== matchFor(app.state, app.date)) {
      app.state.matches[monday(app.date)] = match;
      markSetup(app.state, "week");
    }
    if (!app.save()) return;
    app.render({ focus: '#personal [type="submit"]' });
    app.notice("Perfil y calendario guardados.", { kind: "success" });
    confirmButton(root.querySelector('#personal [type="submit"]'));
  });

  const reminder = root.querySelector("#reminder");
  autoClear(reminder);
  reminder.addEventListener("submit", (e) => {
    e.preventDefault();
    const time = new FormData(reminder).get("hour");
    if (!isTime(time)) return showErrors(reminder, { hour: "Elige una hora válida, por ejemplo 21:00." });
    app.download("fitlife-recordatorio.ics", "text/calendar;charset=utf-8", buildReminder(time, app.today));
  });

  root.querySelector("#export").addEventListener("click", () => {
    app.exportCopy();
    confirmButton(root.querySelector("#export"), "Exportada");
  });
  fillStorageInfo(root, app);

  // Lectura y accesibilidad: se aplica en vivo y se guarda al momento.
  const reading = (key, value, message) => {
    if (!setUiPref(app.state, key, value)) return;
    app.applyUi();
    const ok = app.save();
    const status = root.querySelector("#reading-status");
    if (status) status.innerHTML = ok ? `${checkMark(18)} ${esc(message)}` : "";
  };
  root.querySelectorAll('input[name="ui-text"]').forEach((input) =>
    input.addEventListener("change", () => {
      const names = { normal: "normal", large: "grande", xlarge: "muy grande" };
      reading("text", input.value, `Tamaño del texto: ${names[input.value]}.`);
    }),
  );
  root.querySelector("#ui-contrast")?.addEventListener("change", (e) =>
    reading("contrast", e.target.checked, e.target.checked ? "Contraste alto activado." : "Contraste alto desactivado."),
  );
  root.querySelector("#ui-motion")?.addEventListener("change", (e) =>
    reading("motion", e.target.checked ? "reduced" : "system", e.target.checked ? "Movimiento reducido." : "Movimiento según el sistema."),
  );

  const status = root.querySelector("#import-status");
  const fail = (message) => {
    status.textContent = message;
    status.hidden = false;
    app.notice(message);
  };
  root.querySelector("#import").addEventListener("change", async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    status.hidden = true;
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) return fail(importErrorMessage({ code: "too-large" }));
      // Los validadores de entrenamiento y alimentación llegan con sus módulos: se esperan antes de validar.
      await app.ensureModules();
      const result = importState(await file.text(), app.validators);
      if (!result.ok) return fail(importErrorMessage(result));
      const choice = await askImport(app, file.name, result);
      if (!choice) return;
      let message;
      if (choice.mode === "merge") {
        // Se recalcula con el estado actual (pudo cambiar mientras el diálogo estaba abierto).
        const merged = mergeState(app.state, result.state, { prefer: choice.prefer, validators: app.validators });
        if (!merged.ok) return fail(mergeErrorMessage(merged));
        message = describeMerge(merged.summary, choice.prefer).doneText;
        if (merged.changed && !app.replaceState(merged.state)) return;
      } else {
        if (!app.replaceState(result.state)) return;
        message = `Copia de «${file.name}» importada: tus datos se han sustituido.`;
      }
      // Se espera a que la base de datos confirme la escritura antes de celebrar.
      const committed = (await app.storage?.flush?.()) !== false;
      app.render({ focus: "#page-title" });
      if (!committed) return;
      app.notice(message, { kind: "success" });
      const ok = document.querySelector("#import-ok");
      if (ok) {
        ok.innerHTML = `${checkMark(18)} ${esc(message)}`;
        pop(ok);
        celebrate(ok.querySelector("svg") || ok, { count: 18 });
      }
    } catch {
      fail("No se pudo leer el archivo. Elige una copia exportada desde FitLife.");
    } finally {
      input.value = "";
    }
  });

  root.addEventListener(
    "click",
    (e) => {
      const act = e.target.closest("[data-action]")?.dataset.action;
      if (act === "download-backup") {
        const backup = app.store.backup();
        const text = backup?.text || app.store.held;
        if (!text) return;
        app.download("fitlife-datos-danados.json", "application/json", text);
        if (app.store.blocked) {
          app.store.release();
          app.notice("Copia descargada. Ya se pueden guardar cambios.", { kind: "success" });
        }
      } else if (act === "discard-backup") {
        app.store.discardBackup();
        app.store.release();
        app.render({ focus: "#page-title" });
        app.notice("Copia eliminada.", { kind: "success" });
      } else if (act === "tour") {
        app.startTour();
      } else if (act === "about") {
        openDialog({
          title: "Acerca de FitLife",
          className: "about",
          body:
            `${logo(88, "about-mark")}<p class="fx-wordmark">FitLife</p>` +
            `<p>Planificador de gimnasio y alimentación para futbolistas.</p>` +
            `<dl><dt>Versión</dt><dd>${APP_VERSION} · «Fluid Glass»</dd><dt>Datos</dt><dd>Solo en este dispositivo, sin cuentas ni servidores.</dd>` +
            `<dt>Fuentes</dt><dd>Barlow Condensed (licencia OFL).</dd></dl>` +
            `<p class="muted">Las pautas son orientativas y no sustituyen el consejo de un profesional sanitario o de tu cuerpo técnico.</p>`,
          actions: [{ value: "ok", label: "Cerrar", kind: "primary", autofocus: true }],
        });
      }
    },
    { signal: app.signal },
  );

  root.querySelector("#wipe").addEventListener("click", async () => {
    const exportedBefore = app.state.meta?.lastExport;
    const choice = await openDialog({
      title: "¿Borrar todos tus datos?",
      body:
        `<p>Se eliminarán de este dispositivo tu perfil, entrenamientos, comidas, pesos, check-ins y marcas. <b>No se puede deshacer.</b></p>` +
        `<p>Te recomendamos exportar una copia antes.</p><p id="dialog-status" role="status" class="dialog-status"></p>` +
        `<label class="ack"><input type="checkbox" id="dialog-ack"> Entiendo que se borrarán mis datos.</label>`,
      actions: [
        { value: "export", label: "Exportar copia primero", kind: "ghost", keepOpen: true, onClick: (ev, dialog) => { app.exportCopy({ silent: true }); dialog.querySelector("#dialog-status").innerHTML = `${checkMark(18)} Copia exportada. Revisa tus descargas antes de borrar.`; } },
        { value: "cancel", label: "Cancelar", kind: "ghost", autofocus: true },
        { value: "delete", label: "Sí, borrar todo", kind: "danger" },
      ],
      onOpen: (dialog) => {
        const del = dialog.querySelector('[data-action="delete"]');
        del.disabled = true;
        dialog.querySelector("#dialog-ack").addEventListener("change", (ev) => (del.disabled = !ev.target.checked));
      },
    });
    if (choice !== "delete") {
      if (app.state.meta?.lastExport !== exportedBefore) app.render({ focus: "#wipe" });
      return;
    }
    app.wipeAll();
  });
}
