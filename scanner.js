// Escáner de códigos de barras con la cámara (EAN-13, EAN-8, UPC-A y UPC-E).
// Usa BarcodeDetector si el navegador lo trae; si no (Safari en iPhone y Mac),
// carga bajo demanda el lector zxing-wasm guardado en vendor/ (MIT, sin red:
// el .wasm se pide al propio sitio y el service worker lo deja en caché).
// Las funciones puras (dígito de control, errores) se exportan para las pruebas.

import { haptic, pop, reducedMotion } from "./motion.js";

const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];
const ZXING_FORMATS = ["EAN13", "EAN8", "UPCA", "UPCE"];
const ZXING_MODULE = "./vendor/zxing-wasm/es/reader/index.js";
const ZXING_WASM = "./vendor/zxing-wasm/reader/zxing_reader.wasm";
const NATIVE_INTERVAL = 140;
const WASM_INTERVAL = 260;
const MAX_SIDE = 960;

// --- Códigos: formato y dígito de control --------------------------------------

// Normaliza el nombre del formato (BarcodeDetector: «ean_13»; zxing: «EAN13» o «EAN-13»).
export function normalizeFormat(format) {
  const f = String(format || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (f === "ean13") return "ean_13";
  if (f === "ean8") return "ean_8";
  if (f === "upca") return "upc_a";
  if (f === "upce") return "upc_e";
  return "";
}

// Dígito de control GTIN (módulo 10, pesos 3 y 1 desde la derecha).
export function gtinCheckOk(digits) {
  const code = String(digits || "");
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  let sum = 0;
  let weight = 3;
  for (let i = code.length - 2; i >= 0; i -= 1) {
    sum += Number(code.charAt(i)) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === Number(code.charAt(code.length - 1));
}

// UPC-E (8 dígitos: sistema 0/1 + 6 + control) → UPC-A de 12 dígitos, o "".
export function expandUpcE(code) {
  const c = String(code || "");
  if (!/^[01]\d{7}$/.test(c)) return "";
  const d = c.slice(1, 7);
  const last = d.charAt(5);
  let body;
  if (last <= "2") body = d.slice(0, 2) + last + "0000" + d.slice(2, 5);
  else if (last === "3") body = d.slice(0, 3) + "00000" + d.slice(3, 5);
  else if (last === "4") body = d.slice(0, 4) + "00000" + d.charAt(4);
  else body = d.slice(0, 5) + "0000" + last;
  return c.charAt(0) + body + c.charAt(7);
}

// Devuelve el código listo para buscar (UPC-E se expande a UPC-A) o "" si no
// es un código de producto válido.
export function validRetailBarcode(raw, format) {
  const text = String(raw == null ? "" : raw).trim();
  if (!/^[\d\s-]+$/.test(text)) return "";
  const digits = text.replace(/\D/g, "");
  const f = normalizeFormat(format);
  if (f === "upc_e" || (!f && digits.length === 8 && !gtinCheckOk(digits))) {
    const upcA = expandUpcE(digits);
    return upcA && gtinCheckOk(upcA) ? upcA : "";
  }
  const lengths = { ean_8: 8, upc_a: 12, ean_13: 13 };
  if (f && lengths[f] !== digits.length) {
    // Algunos lectores dan el UPC-A con un 0 delante (como EAN-13).
    if (f === "upc_a" && digits.length === 13 && digits.charAt(0) === "0") return gtinCheckOk(digits) ? digits.slice(1) : "";
    return "";
  }
  if ([8, 12, 13].indexOf(digits.length) < 0) return "";
  return gtinCheckOk(digits) ? digits : "";
}

// --- Errores de cámara ---------------------------------------------------------------

export function platformOf(nav) {
  const n = nav || {};
  const ua = String(n.userAgent || "");
  const touchMac = /Macintosh/.test(ua) && Number(n.maxTouchPoints) > 1;
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return "ios";
  if (/Macintosh|Mac OS X/.test(ua)) return "mac";
  return "other";
}

const MANUAL = "Mientras tanto, escribe los números que aparecen bajo las barras en «Código de barras».";
const DENIED_HELP = {
  ios: "En el iPhone: en Safari, toca «aA» (o «···») junto a la dirección › Ajustes del sitio web › Cámara › Permitir. Si abres FitLife desde la pantalla de inicio: Ajustes › Apps › Safari › Cámara › Preguntar o Permitir. Después vuelve a abrir el escáner.",
  mac: "En el Mac: Safari › Ajustes › Sitios web › Cámara › Permitir para este sitio (en Chrome, el icono a la izquierda de la dirección). Revisa también Ajustes del Sistema › Privacidad y seguridad › Cámara.",
  other: "Permite la cámara en los ajustes del sitio de tu navegador y vuelve a abrir el escáner."
};

// Traduce un error (o la falta de soporte) a un mensaje claro en español.
// env: { secure, mediaDevices, platform }.
export function cameraErrorInfo(error, env) {
  const e = env || {};
  const name = error && typeof error === "object" ? String(error.name || "") : String(error || "");
  const retry = function (info) { return Object.assign({ manual: MANUAL, retry: false, help: "" }, info); };
  if (e.secure === false || name === "insecure") {
    return retry({ code: "insecure", title: "La cámara necesita una conexión segura", message: "El navegador solo deja usar la cámara en páginas con https. Abre FitLife desde su dirección segura (https://…)." });
  }
  if (e.mediaDevices === false || name === "unsupported") {
    return retry({ code: "unsupported", title: "Este navegador no permite usar la cámara aquí", message: "Actualiza el navegador o prueba con Safari o Chrome." });
  }
  if (/^(NotAllowedError|PermissionDeniedError|SecurityError)$/.test(name)) {
    return retry({ code: "denied", title: "Permiso de cámara denegado", message: "FitLife no puede usar la cámara porque el permiso está bloqueado.", help: DENIED_HELP[e.platform] || DENIED_HELP.other });
  }
  if (/^(NotFoundError|DevicesNotFoundError|OverconstrainedError|ConstraintNotSatisfiedError)$/.test(name)) {
    return retry({ code: "nocamera", title: "No se encuentra ninguna cámara", message: "Este dispositivo no tiene una cámara disponible o está desactivada." });
  }
  if (/^(NotReadableError|TrackStartError|AbortError)$/.test(name)) {
    return retry({ code: "busy", title: "La cámara está ocupada", message: "Otra aplicación o pestaña la está usando. Ciérrala y vuelve a intentarlo.", retry: true });
  }
  if (name === "library") {
    return retry({ code: "library", title: "No se pudo preparar el lector", message: "El lector de códigos aún no está guardado en este dispositivo. Abre el escáner una vez con conexión para descargarlo.", retry: true });
  }
  return retry({ code: "unknown", title: "No se pudo abrir la cámara", message: "Ha ocurrido un error inesperado al iniciar la cámara.", retry: true });
}

// --- Lectores ------------------------------------------------------------------------

function testHooks(options) {
  if (options && options.test) return options.test;
  try { return (typeof window !== "undefined" && window.__fitlifeScannerTest) || null; } catch (error) { return null; }
}

let zxingPromise = null;
function loadZxing() {
  if (!zxingPromise) {
    zxingPromise = import(ZXING_MODULE).then(function (zx) {
      const wasm = new URL(ZXING_WASM, import.meta.url).href;
      // Sin esto la librería pediría el .wasm a un CDN externo.
      return Promise.resolve(zx.prepareZXingModule({
        overrides: { locateFile: function (path, prefix) { return /\.wasm$/.test(path) ? wasm : prefix + path; } },
        fireImmediately: true
      })).then(function () { return zx; });
    }).catch(function (error) {
      zxingPromise = null;
      throw error;
    });
  }
  return zxingPromise;
}

// Crea la función detect(video) → { text, format } | null.
async function createReader(options) {
  const hooks = testHooks(options);
  if (hooks && typeof hooks.detect === "function") {
    return { kind: "test", interval: 120, detect: async function (video) { return hooks.detect(video); } };
  }
  const Native = typeof window !== "undefined" ? window.BarcodeDetector : undefined;
  if (typeof Native === "function") {
    try {
      const supported = typeof Native.getSupportedFormats === "function" ? await Native.getSupportedFormats() : NATIVE_FORMATS;
      const formats = NATIVE_FORMATS.filter(function (f) { return supported.indexOf(f) >= 0; });
      if (formats.length) {
        const detector = new Native({ formats: formats });
        return {
          kind: "native",
          interval: NATIVE_INTERVAL,
          detect: async function (video) {
            const found = await detector.detect(video);
            const first = found && found[0];
            return first ? { text: first.rawValue, format: first.format } : null;
          }
        };
      }
    } catch (error) { /* se usa zxing */ }
  }
  const zx = await loadZxing();
  let canvas = null;
  let context = null;
  return {
    kind: "wasm",
    interval: WASM_INTERVAL,
    detect: async function (video) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return null;
      const scale = Math.min(1, MAX_SIDE / Math.max(vw, vh));
      const w = Math.round(vw * scale);
      const h = Math.round(vh * scale);
      if (!canvas) {
        canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
        context = canvas.getContext("2d", { willReadFrequently: true });
      }
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      context.drawImage(video, 0, 0, w, h);
      const results = await zx.readBarcodes(context.getImageData(0, 0, w, h), { formats: ZXING_FORMATS, tryHarder: true, maxNumberOfSymbols: 1 });
      const first = results && results.find(function (r) { return r && r.isValid !== false && r.text; });
      return first ? { text: first.text, format: first.format } : null;
    }
  };
}

// --- Hoja a pantalla completa --------------------------------------------------------------

const SHEET_HTML =
  "<div class=\"nutri-scan-stage\">" +
    "<video class=\"nutri-scan-video\" playsinline muted autoplay aria-hidden=\"true\"></video>" +
    "<div class=\"nutri-scan-frame\" aria-hidden=\"true\"><span class=\"nutri-scan-line\"></span></div>" +
  "</div>" +
  "<div class=\"nutri-scan-panel\">" +
    "<h2 class=\"nutri-scan-title\" id=\"nutri-scan-title\" tabindex=\"-1\">Escanear código de barras</h2>" +
    "<p class=\"nutri-scan-hint\" id=\"nutri-scan-hint\">Apunta al código de barras</p>" +
    "<p class=\"nutri-scan-status\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></p>" +
    "<div class=\"nutri-scan-error\" role=\"alert\" hidden>" +
      "<p class=\"nutri-scan-error-title\"></p><p class=\"nutri-scan-error-text\"></p><p class=\"nutri-scan-error-help\"></p><p class=\"nutri-scan-error-manual\"></p>" +
    "</div>" +
    "<div class=\"nutri-scan-actions\">" +
      "<button class=\"fx-btn fx-btn-ghost nutri-scan-btn\" type=\"button\" data-scan=\"torch\" aria-pressed=\"false\" hidden>Linterna</button>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-scan-btn\" type=\"button\" data-scan=\"retry\" hidden>Reintentar</button>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-scan-btn\" type=\"button\" data-scan=\"manual\" hidden>Escribir el código</button>" +
      "<button class=\"fx-btn fx-btn-gold nutri-scan-btn\" type=\"button\" data-scan=\"close\">Cerrar</button>" +
    "</div>" +
  "</div>";

let active = null;

export function isScannerOpen() { return !!active; }
export function closeScanner(reason) { if (active) active.close(reason || "external"); }

// Abre el escáner. options:
//   onDetect(code)          código válido (ya comprobado el dígito de control)
//   onManual()              el usuario prefiere escribirlo
//   onClose(reason)         al cerrarse por cualquier motivo
//   returnFocus             elemento que recupera el foco al cerrar
//   test                    { getUserMedia(), detect(video) } para pruebas
export function openScanner(options) {
  const opts = options || {};
  if (active) active.close("replaced");
  if (typeof document === "undefined") return null;
  const hooks = testHooks(opts);
  const sheet = document.createElement("div");
  sheet.className = "nutri-scan fx-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "nutri-scan-title");
  sheet.setAttribute("aria-describedby", "nutri-scan-hint");
  sheet.innerHTML = SHEET_HTML;
  const q = function (sel) { return sheet.querySelector(sel); };
  const video = q(".nutri-scan-video");
  const frame = q(".nutri-scan-frame");
  const status = q(".nutri-scan-status");
  const errorBox = q(".nutri-scan-error");
  const buttons = { torch: q("[data-scan=\"torch\"]"), retry: q("[data-scan=\"retry\"]"), manual: q("[data-scan=\"manual\"]"), close: q("[data-scan=\"close\"]") };
  const opener = opts.returnFocus || (document.activeElement !== document.body ? document.activeElement : null);

  let stream = null;
  let track = null;
  let reader = null;
  let timer = 0;
  let lineTimer = 0;
  let busy = false;
  let closed = false;
  let torchOn = false;
  let session = 0;
  let sayTimer = 0;
  const inerted = [];

  // Se vacía y se vuelve a escribir para que el lector de pantalla lo anuncie de nuevo.
  function say(text) {
    clearTimeout(sayTimer);
    status.textContent = "";
    sayTimer = setTimeout(function () { if (!closed) status.textContent = text; }, 30);
  }

  function stopCamera() {
    clearTimeout(timer);
    timer = 0;
    session += 1;
    if (stream) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (error) { /* ya parada */ }
    }
    stream = null;
    track = null;
    try { video.pause(); } catch (error) { /* sin vídeo */ }
    video.srcObject = null;
    sheet.classList.remove("is-live");
    buttons.torch.hidden = true;
  }

  function showError(info) {
    stopCamera();
    // Un «Abriendo la cámara…» pendiente no debe aparecer junto al error.
    clearTimeout(sayTimer);
    status.textContent = "";
    sheet.classList.add("has-error");
    errorBox.hidden = false;
    q(".nutri-scan-error-title").textContent = info.title;
    q(".nutri-scan-error-text").textContent = info.message;
    q(".nutri-scan-error-help").textContent = info.help || "";
    q(".nutri-scan-error-help").hidden = !info.help;
    q(".nutri-scan-error-manual").textContent = info.manual;
    q(".nutri-scan-hint").hidden = true;
    buttons.retry.hidden = !info.retry;
    buttons.manual.hidden = false;
    sheet.setAttribute("data-error", info.code);
    haptic("warning");
    // El aviso (role="alert") se lee solo; el foco va a la acción más útil.
    focus(buttons.manual);
  }

  function clearError() {
    sheet.classList.remove("has-error");
    sheet.removeAttribute("data-error");
    errorBox.hidden = true;
    q(".nutri-scan-hint").hidden = false;
    buttons.retry.hidden = true;
    buttons.manual.hidden = true;
  }

  function focus(element) {
    if (!element || closed) return;
    try { element.focus({ preventScroll: true }); } catch (error) { element.focus(); }
  }

  function environment() {
    return {
      secure: hooks && typeof hooks.secure === "boolean" ? hooks.secure : (typeof window === "undefined" || window.isSecureContext !== false),
      mediaDevices: !!(hooks && hooks.getUserMedia) || !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function"),
      platform: platformOf(navigator)
    };
  }

  async function getStream() {
    if (hooks && typeof hooks.getUserMedia === "function") return hooks.getUserMedia();
    const constraints = { audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } };
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      // Cámaras que no aceptan las preferencias: se reintenta sin ellas.
      if (error && error.name === "OverconstrainedError") return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      throw error;
    }
  }

  function setupTorch() {
    let caps = null;
    try { caps = track && typeof track.getCapabilities === "function" ? track.getCapabilities() : null; } catch (error) { caps = null; }
    buttons.torch.hidden = !(caps && caps.torch);
  }

  async function toggleTorch() {
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      buttons.torch.setAttribute("aria-pressed", next ? "true" : "false");
      buttons.torch.textContent = next ? "Apagar linterna" : "Linterna";
      say(next ? "Linterna encendida." : "Linterna apagada.");
    } catch (error) {
      buttons.torch.hidden = true;
      say("La linterna no está disponible en esta cámara.");
    }
  }

  // La línea de barrido se mueve unos segundos y se para (y nunca con movimiento reducido).
  function startLine() {
    clearTimeout(lineTimer);
    frame.classList.remove("is-idle");
    if (reducedMotion()) { frame.classList.add("is-idle"); return; }
    frame.classList.add("is-sweeping");
    lineTimer = setTimeout(function () { frame.classList.remove("is-sweeping"); frame.classList.add("is-idle"); }, 6000);
  }

  async function start() {
    const mine = ++session;
    clearError();
    const env = environment();
    if (!env.secure) { showError(cameraErrorInfo("insecure", env)); return; }
    if (!env.mediaDevices) { showError(cameraErrorInfo("unsupported", env)); return; }
    say("Abriendo la cámara…");
    try {
      const s = await getStream();
      if (closed || mine !== session) { try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (error) { /* nada */ } return; }
      stream = s;
      track = stream.getVideoTracks ? stream.getVideoTracks()[0] || null : null;
      video.srcObject = stream;
      try { await video.play(); } catch (error) { /* autoplay silenciado: el vídeo arranca igual */ }
      if (closed || mine !== session) return;
      sheet.classList.add("is-live");
      setupTorch();
      startLine();
    } catch (error) {
      if (!closed && mine === session) showError(cameraErrorInfo(error, env));
      return;
    }
    try {
      if (!reader) {
        say("Preparando el lector…");
        reader = await createReader(opts);
      }
    } catch (error) {
      if (!closed && mine === session) showError(cameraErrorInfo("library", env));
      return;
    }
    if (closed || mine !== session) return;
    say("Cámara lista. Apunta al código de barras.");
    loop(mine);
  }

  function loop(mine) {
    if (closed || mine !== session) return;
    timer = setTimeout(async function () {
      if (closed || mine !== session || busy) { loop(mine); return; }
      if (video.readyState < 2) { loop(mine); return; }
      busy = true;
      let found = null;
      try { found = await reader.detect(video); } catch (error) { found = null; }
      busy = false;
      if (closed || mine !== session) return;
      const value = found && typeof found === "object" ? found.text : found;
      const code = validRetailBarcode(value, found && found.format);
      if (code) { detected(code); return; }
      loop(mine);
    }, reader.interval);
  }

  function detected(code) {
    session += 1;
    sheet.classList.add("is-found");
    frame.classList.remove("is-sweeping");
    haptic("success");
    pop(frame);
    say("Código leído: " + code + ".");
    stopCamera();
    setTimeout(function () {
      // Si entretanto se cerró (Cerrar, Escape o cambio de pantalla), no se busca nada.
      if (closed) return;
      close("detected");
      if (typeof opts.onDetect === "function") opts.onDetect(code);
    }, reducedMotion() ? 60 : 420);
  }

  // Foco atrapado en la hoja (Tab y Mayús+Tab) y Escape para cerrar.
  function onKey(event) {
    if (event.key === "Escape") { event.preventDefault(); close("escape"); return; }
    if (event.key !== "Tab") return;
    const items = Array.prototype.filter.call(sheet.querySelectorAll("button"), function (el) { return !el.hidden && !el.disabled; });
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || !sheet.contains(document.activeElement))) { event.preventDefault(); focus(last); }
    else if (!event.shiftKey && (document.activeElement === last || !sheet.contains(document.activeElement))) { event.preventDefault(); focus(first); }
  }

  function onClick(event) {
    const button = event.target && event.target.closest ? event.target.closest("[data-scan]") : null;
    if (!button || !sheet.contains(button)) return;
    const what = button.getAttribute("data-scan");
    if (what === "close") close("close");
    else if (what === "torch") toggleTorch();
    else if (what === "retry") start();
    else if (what === "manual") { close("manual"); if (typeof opts.onManual === "function") opts.onManual(); }
  }

  // Al ocultar la página, cambiar de pantalla o navegar, la cámara se apaga siempre.
  function onHidden() { if (document.visibilityState === "hidden") close("hidden"); }
  function onLeave() { close("navigation"); }

  function close(reason) {
    if (closed) return;
    closed = true;
    clearTimeout(lineTimer);
    clearTimeout(sayTimer);
    stopCamera();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onLeave);
    window.removeEventListener("hashchange", onLeave);
    window.removeEventListener("popstate", onLeave);
    sheet.removeEventListener("click", onClick);
    inerted.forEach(function (item) {
      item.el.removeAttribute("inert");
      if (item.aria === null) item.el.removeAttribute("aria-hidden"); else item.el.setAttribute("aria-hidden", item.aria);
    });
    const remove = function () { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); };
    if (reason !== "navigation" && reason !== "hidden" && !reducedMotion() && typeof sheet.animate === "function") {
      const anim = sheet.animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 220, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" });
      anim.onfinish = remove;
      anim.oncancel = remove;
    } else remove();
    if (active && active.sheet === sheet) active = null;
    if (reason !== "manual" && reason !== "detected" && opener && opener.isConnected && typeof opener.focus === "function") {
      try { opener.focus({ preventScroll: true }); } catch (error) { opener.focus(); }
    }
    if (typeof opts.onClose === "function") opts.onClose(reason);
  }

  // El resto de la página queda inerte mientras la hoja está abierta.
  Array.prototype.forEach.call(document.body.children, function (el) {
    if (el === sheet || el.hasAttribute("inert") || el.tagName === "SCRIPT") return;
    inerted.push({ el: el, aria: el.getAttribute("aria-hidden") });
    el.setAttribute("inert", "");
    el.setAttribute("aria-hidden", "true");
  });
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onLeave);
  window.addEventListener("hashchange", onLeave);
  window.addEventListener("popstate", onLeave);
  focus(q("#nutri-scan-title"));
  active = { sheet: sheet, close: close };
  start();
  return { close: close, element: sheet };
}
