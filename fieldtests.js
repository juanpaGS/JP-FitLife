/* fieldtests.js — pruebas de campo con audio: test intermitente 2×20 m (nivel 1)
 * y sprint cronometrado.
 *
 * Arriba está la lógica pura (protocolo, tiempos, resultados y validación), que se
 * prueba en Node. Abajo, la pantalla de ejecución (DOM, Web Audio, voz, Wake Lock y
 * vibración), que solo se llama desde el navegador.
 *
 * Protocolo del test intermitente de recuperación, nivel 1 (Bangsbo y cols., 2008):
 *   - cada tramo son 2×20 m (ida y vuelta) a la velocidad del nivel;
 *   - tras cada tramo, 10 s de recuperación activa (2×5 m al trote);
 *   - distancia = tramos completados × 40 m; VO2máx ≈ distancia × 0,0084 + 36,4;
 *   - termina en el segundo aviso (llegar tarde dos veces a la línea). El tramo del
 *     primer aviso cuenta; el del segundo, no.
 * Estado: state.fieldTests['YYYY-MM-DD'].ir1 = metros (múltiplo de 40).
 */
import { isDateKey, validFieldMark } from "./state.js";
import { FIELD_RANGES, parseFieldMark } from "./forms.js";
import { FIELD_MARKS, fieldCompare, fieldMarkText } from "./insights.js";
import { esc, num, shortDate, longDate } from "./format.js";
import { icon } from "./icons.js";
import { celebrate, focusQuiet, reducedMotion } from "./motion.js";

/* =============================== lógica pura =============================== */

/** Niveles de velocidad: [nivel, km/h, tramos de 2×20 m]. */
export const IR1_STAGES = Object.freeze(
  [
    [5, 10, 1],
    [9, 12, 1],
    [11, 13, 2],
    [12, 13.5, 3],
    [13, 14, 4],
    [14, 14.5, 8],
    [15, 15, 8],
    [16, 15.5, 8],
    [17, 16, 8],
    [18, 16.5, 8],
    [19, 17, 8],
    [20, 17.5, 8],
    [21, 18, 8],
    [22, 18.5, 8],
    [23, 19, 8],
  ].map(([level, kmh, shuttles]) => Object.freeze({ level, kmh, shuttles })),
);
/** leg: metros hasta el giro; shuttle: metros por tramo; recovery: s; countdown: s antes del primer pitido. */
export const IR1 = Object.freeze({ leg: 20, shuttle: 40, recovery: 10, countdown: 3, vo2Slope: 0.0084, vo2Base: 36.4 });

let planCache = null;
/**
 * Los 91 tramos del test con sus tiempos (s desde el pitido de salida):
 * { index, level, kmh, shuttle (1..n dentro del nivel), shuttles, start, turn, arrive, end, distance }.
 * `end` = fin de la recuperación = salida del tramo siguiente.
 */
export function ir1Plan() {
  if (planCache) return planCache;
  const out = [];
  let t = 0;
  for (const stage of IR1_STAGES) {
    const run = IR1.shuttle / (stage.kmh / 3.6);
    for (let k = 1; k <= stage.shuttles; k++) {
      out.push(
        Object.freeze({
          index: out.length,
          level: stage.level,
          kmh: stage.kmh,
          shuttle: k,
          shuttles: stage.shuttles,
          start: t,
          turn: t + run / 2,
          arrive: t + run,
          end: t + run + IR1.recovery,
          distance: (out.length + 1) * IR1.shuttle,
        }),
      );
      t += run + IR1.recovery;
    }
  }
  return (planCache = Object.freeze(out));
}
/** Distancia máxima del test (m) y duración hasta la última llegada (s). */
export const ir1MaxDistance = () => ir1Plan().length * IR1.shuttle;
export const ir1Duration = () => ir1Plan().at(-1).arrive;

/**
 * Secuencia de pitidos con sus tiempos (s desde la salida), en orden:
 *   start       pitido de salida (primer tramo)
 *   turn        giro a 20 m
 *   arrive      llegada a 40 m (empieza la recuperación); `nextLevel` si el siguiente tramo cambia de nivel
 *   recoveryEnd fin de la recuperación = salida del tramo siguiente; `levelUp` si cambia de nivel
 * La última llegada lleva `last: true` (fin del test completo).
 */
export function ir1Events() {
  const plan = ir1Plan();
  const out = [];
  plan.forEach((s, i) => {
    const next = plan[i + 1];
    const levelUp = Boolean(next && next.level !== s.level);
    if (i === 0) out.push({ t: s.start, type: "start", index: 0, level: s.level, kmh: s.kmh, shuttle: 1 });
    out.push({ t: s.turn, type: "turn", index: i, level: s.level });
    out.push({
      t: s.arrive,
      type: "arrive",
      index: i,
      level: s.level,
      distance: s.distance,
      ...(levelUp ? { nextLevel: next.level, nextKmh: next.kmh } : {}),
      ...(next ? {} : { last: true }),
    });
    if (next)
      out.push({ t: s.end, type: "recoveryEnd", index: i, next: i + 1, level: next.level, kmh: next.kmh, shuttle: next.shuttle, levelUp });
  });
  return out;
}

/**
 * Señales de la pantalla: cuenta atrás (3-2-1 antes de la salida), pitidos y el
 * aviso de voz «Nivel N» 2 s después de la llegada previa a un cambio de nivel.
 */
export function ir1Cues({ countdown = IR1.countdown } = {}) {
  const cues = [];
  for (let n = countdown; n >= 1; n--) cues.push({ t: -n, type: "count", n });
  for (const ev of ir1Events()) {
    cues.push(ev);
    if (ev.type === "arrive" && ev.nextLevel) cues.push({ t: ev.t + 2, type: "say", level: ev.nextLevel, text: `Nivel ${ev.nextLevel}` });
  }
  return cues.sort((a, b) => a.t - b.t);
}

/** Índice del último tramo cuya salida es ≤ t (0 si t < 0). */
function shuttleIndexAt(t) {
  const plan = ir1Plan();
  if (!(t > 0)) return 0;
  let lo = 0;
  let hi = plan.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (plan[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Situación del test en el instante t (s desde la salida; negativo durante la cuenta atrás):
 * { phase: 'countdown'|'run'|'recovery'|'done', leg: 'out'|'back'|null, index, level, kmh,
 *   shuttle, shuttles, progress (0–1 de la fase), remaining (s de la fase), phaseLength,
 *   completed (tramos terminados), distance (m), next (tramo siguiente o null) }.
 */
export function ir1At(t) {
  const plan = ir1Plan();
  const i = shuttleIndexAt(t);
  const s = plan[i];
  const base = { index: i, level: s.level, kmh: s.kmh, shuttle: s.shuttle, shuttles: s.shuttles, next: plan[i + 1] || null };
  if (!(t >= 0)) {
    const left = Number.isFinite(t) ? -t : IR1.countdown;
    return { ...base, phase: "countdown", leg: null, progress: 1 - Math.min(left / IR1.countdown, 1), remaining: left, phaseLength: IR1.countdown, completed: 0, distance: 0 };
  }
  const run = s.arrive - s.start;
  if (t < s.arrive)
    return {
      ...base,
      phase: "run",
      leg: t < s.turn ? "out" : "back",
      progress: (t - s.start) / run,
      remaining: s.arrive - t,
      phaseLength: run,
      completed: i,
      distance: i * IR1.shuttle,
    };
  if (i === plan.length - 1)
    return { ...base, phase: "done", leg: null, progress: 1, remaining: 0, phaseLength: 0, completed: plan.length, distance: plan.length * IR1.shuttle };
  return {
    ...base,
    phase: "recovery",
    leg: null,
    progress: (t - s.arrive) / IR1.recovery,
    remaining: s.end - t,
    phaseLength: IR1.recovery,
    completed: i + 1,
    distance: (i + 1) * IR1.shuttle,
  };
}

/**
 * Tramo al que se atribuye un aviso pulsado en t: el que está en curso o el que
 * acaba de terminar (recuperación). En los primeros `grace` s de un tramo el aviso
 * se atribuye al anterior: llegó tarde y quien cronometra ha pulsado con retraso.
 */
export function ir1WarningIndex(t, grace = 1.5) {
  const plan = ir1Plan();
  const i = shuttleIndexAt(t);
  if (i > 0 && t - plan[i].start < grace) return i - 1;
  return i;
}

/**
 * Registra un aviso. Devuelve { warnings (índices de tramo), status, index }:
 *   'first'  primer aviso (el tramo cuenta);
 *   'out'    segundo aviso: el test termina y ese tramo no cuenta;
 *   'repeat' ya había un aviso en ese tramo (doble toque): se ignora.
 */
export function ir1Warn(warnings, t, grace) {
  const list = Array.isArray(warnings) ? warnings.filter(Number.isInteger) : [];
  const index = ir1WarningIndex(t, grace);
  if (list.includes(index)) return { warnings: list, status: "repeat", index };
  const next = [...list, index];
  return { warnings: next, status: next.length >= 2 ? "out" : "first", index };
}

/** VO2máx estimado (ml/kg/min, 1 decimal) o null si no hay ningún tramo. */
export function ir1Vo2(distance) {
  if (!Number.isFinite(distance) || distance < IR1.shuttle) return null;
  return Math.round((distance * IR1.vo2Slope + IR1.vo2Base) * 10) / 10;
}

/** Nivel y tramo del último tramo completado con esa distancia: { level, shuttle, label: '16.4' } o null. */
export function ir1Stage(distance) {
  const plan = ir1Plan();
  const n = distance / IR1.shuttle;
  if (!Number.isInteger(n) || n < 1 || n > plan.length) return null;
  const s = plan[n - 1];
  return { level: s.level, shuttle: s.shuttle, shuttles: s.shuttles, kmh: s.kmh, label: `${s.level}.${s.shuttle}` };
}

/**
 * Resultado del test. reason: 'warnings' (segundo aviso), 'stop' (lo termina la
 * persona en t) o 'complete' (los 91 tramos).
 */
export function ir1Outcome({ t, warnings = [], reason = "stop" } = {}) {
  const plan = ir1Plan();
  let completed;
  if (reason === "complete") completed = plan.length;
  else if (reason === "warnings" && warnings.length >= 2) completed = warnings[warnings.length - 1];
  else completed = ir1At(Number.isFinite(t) ? t : -1).completed;
  completed = Math.max(0, Math.min(plan.length, Math.trunc(completed) || 0));
  const distance = completed * IR1.shuttle;
  return { reason, completed, distance, stage: ir1Stage(distance), vo2: ir1Vo2(distance), warnings: Math.min(warnings.length, 2) };
}

/* ------------------------------ cronómetro ------------------------------ */
/** Distancias del cronómetro de sprint y la prueba en la que se guardan. */
export const SPRINT_TESTS = Object.freeze({ 30: "sprint30", 10: "sprint" });
/** Retraso aleatorio (s) entre «Preparados» y el pitido de salida. */
export const START_DELAY = Object.freeze({ min: 1.5, max: 4 });
export function startDelay(random = Math.random, { min = START_DELAY.min, max = START_DELAY.max } = {}) {
  let r = Number(random());
  if (!Number.isFinite(r)) r = 0.5;
  r = Math.min(Math.max(r, 0), 1);
  return min + r * (max - min);
}
/** Segundos truncados a centésimas (un cronómetro no redondea hacia arriba). */
export const toHundredths = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds * 100 + 1e-6) / 100 : 0);
/** Partes del cronómetro: { min, sec, cs, text } · 4523 ms -> '4,52'; 62350 ms -> '1:02,35'. */
export function clockParts(ms) {
  const total = Math.floor((Number.isFinite(ms) && ms > 0 ? ms : 0) / 10 + 1e-6); // centésimas
  const cs = total % 100;
  const secs = Math.floor(total / 100);
  const min = Math.floor(secs / 60);
  const sec = secs % 60;
  const pad = (n) => String(n).padStart(2, "0");
  const secText = min ? pad(sec) : String(sec);
  return { min, sec, cs, secText: min ? `${min}:${secText}` : secText, csText: pad(cs), text: `${min ? min + ":" + secText : secText},${pad(cs)}` };
}
export const formatClock = (ms) => clockParts(ms).text;

/* ------------------------------ validación ------------------------------ */
/** Rangos de entrada de las pruebas nuevas (las antiguas usan FIELD_RANGES de forms.js). */
export const FIELD_INPUT = Object.freeze({
  sprint30: Object.freeze({ min: 3, max: 10, unit: "s", label: "sprint de 30 m" }),
  ir1: Object.freeze({ min: 40, max: 5000, step: 40, unit: "m" }),
});
const ES = (n) => String(n).replace(".", ",");
/** Ayuda breve de cada prueba para el formulario. */
export function fieldHint(test) {
  if (test === "ir1") return "Metros del test: un múltiplo de 40, por ejemplo 1240";
  if (test === "sprint30") return `Entre ${FIELD_INPUT.sprint30.min} y ${FIELD_INPUT.sprint30.max} s, por ejemplo 4,35`;
  if (test === "sprint") return `Entre ${FIELD_RANGES.sprint.min} y ${FIELD_RANGES.sprint.max} s, por ejemplo 1,85`;
  if (test === "jump") return `Entre ${FIELD_RANGES.jump.min} y ${FIELD_RANGES.jump.max} cm, por ejemplo 230`;
  return "";
}
/**
 * Marca escrita o cronometrada -> { ok, value: { test, mark } } o { ok: false, errors }.
 * Sprint de 10 m y salto mantienen la validación de forms.js.
 */
export function parseFieldEntry(raw) {
  const test = raw?.test;
  if (test === "sprint" || test === "jump") return parseFieldMark(raw);
  if (test === "sprint30") {
    const r = FIELD_INPUT.sprint30;
    const text = String(raw?.mark ?? "").trim().replace(",", ".");
    const value = /^\d{1,2}(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
    if (!Number.isFinite(value) || value < r.min || value > r.max)
      return { ok: false, errors: { mark: `Escribe una marca entre ${ES(r.min)} y ${ES(r.max)} s para el ${r.label}, con hasta dos decimales.` } };
    return { ok: true, value: { test, mark: value } };
  }
  if (test === "ir1") {
    const r = FIELD_INPUT.ir1;
    // admite «1240», «1 240» y «1.240» (punto de miles)
    const text = String(raw?.mark ?? "").trim().replace(/\s/g, "").replace(/^(\d{1,2})\.(\d{3})$/, "$1$2");
    const value = /^\d{1,4}$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(value) || value < r.min || value > r.max || value % r.step !== 0)
      return {
        ok: false,
        errors: { mark: `Escribe los metros del test intermitente: un múltiplo de ${r.step} entre ${r.min} y ${r.max} (por ejemplo 1240).` },
      };
    return { ok: true, value: { test, mark: value } };
  }
  return { ok: false, errors: { test: "Elige una prueba." } };
}

/**
 * Guarda una marca en state.fieldTests[date][test]. Antes de escribir la compara
 * con las demás (fieldCompare). Devuelve { ok, compare, undo() } o { ok: false }.
 */
export function saveFieldMark(state, date, test, value) {
  if (!state || !isDateKey(date) || !validFieldMark(test, value)) return { ok: false };
  const compare = fieldCompare(state, test, value, date);
  const tests = state.fieldTests && typeof state.fieldTests === "object" ? state.fieldTests : (state.fieldTests = {});
  const day = tests[date] && typeof tests[date] === "object" ? tests[date] : (tests[date] = {});
  const had = Object.hasOwn(day, test);
  const before = day[test];
  day[test] = value;
  const undo = () => {
    if (had) day[test] = before;
    else {
      delete day[test];
      if (!Object.keys(day).length) delete tests[date];
    }
  };
  return { ok: true, compare, undo };
}

/** Texto de comparación con la marca anterior: «+160 m frente a 1080 m (3 nov)». */
export function compareText(test, value, compare) {
  const info = FIELD_MARKS[test];
  if (!info || !compare) return "";
  if (compare.replaces !== null && compare.replaces !== undefined && !compare.previous)
    return `Sustituye la marca de ese día (${fieldMarkText(test, compare.replaces)}).`;
  if (!compare.previous) return "Es tu primera marca en esta prueba.";
  const { previous } = compare;
  const diff = value - previous.value;
  const same = Math.abs(diff) < 10 ** -info.digits / 2;
  const word = same ? "Igual que" : compare.improved ? "Mejor que" : "Por debajo de";
  const delta = (diff > 0 ? "+" : "−") + fieldMarkText(test, Math.abs(diff));
  return `${word} tu marca anterior: ${same ? "" : delta + " frente a "}${fieldMarkText(test, previous.value)} (${shortDate(previous.date)}).`;
}

/* ========================== interfaz (solo navegador) ========================== */

const VIBRATE = { count: 40, turn: 80, arrive: [60, 50, 60], go: 250, level: [90, 50, 90, 50, 250], warn: [120, 60, 120], end: [300, 80, 300] };
function vibrate(pattern) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
  } catch {
    /* sin vibración */
  }
}
const perfNow = () => performance.now() / 1000;

/** Voz opcional («Nivel 14»). En iOS la primera frase debe salir de un gesto. */
function speaker(enabled) {
  const synth = typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance === "function" ? speechSynthesis : null;
  let voice = null;
  const pick = () => {
    try {
      const list = synth?.getVoices?.() || [];
      voice = list.find((v) => /^es[-_]ES/i.test(v.lang)) || list.find((v) => /^es\b/i.test(v.lang)) || null;
    } catch {
      voice = null;
    }
  };
  pick();
  synth?.addEventListener?.("voiceschanged", pick);
  return {
    get enabled() {
      return Boolean(enabled && synth);
    },
    set enabled(on) {
      enabled = on;
    },
    say(text) {
      if (!enabled || !synth) return;
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = voice?.lang || "es-ES";
        if (voice) u.voice = voice;
        u.rate = 1.05;
        u.volume = 1;
        synth.speak(u);
      } catch {
        /* sin voz */
      }
    },
    stop() {
      try {
        synth?.cancel();
        synth?.removeEventListener?.("voiceschanged", pick);
      } catch {
        /* nada */
      }
    },
  };
}

/**
 * Motor de pitidos con Web Audio. Hay que crearlo dentro del gesto del usuario
 * (requisito de iOS). Los pitidos se programan en el reloj del AudioContext
 * (`when` en segundos de currentTime), nunca con setTimeout.
 */
function createAudio() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  // iOS 17+: que suene aunque el iPhone esté en modo silencio.
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch {
    /* API no disponible */
  }
  let ctx;
  try {
    ctx = new AC({ latencyHint: "interactive" });
  } catch {
    return null;
  }
  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(ctx.destination);
  ctx.resume?.().catch?.(() => {});
  try {
    // búfer silencioso: desbloquea la salida de audio en Safari
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(master);
    src.start(0);
  } catch {
    /* no hace falta en otros navegadores */
  }
  let pending = [];
  return {
    ctx,
    running: () => ctx.state === "running",
    resume: () => ctx.resume?.().catch?.(() => {}),
    /** Desfase (s) entre el reloj de audio y performance.now(): audio = página + offset. */
    offset() {
      try {
        const ts = ctx.getOutputTimestamp?.();
        if (ts && ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime - ts.performanceTime / 1000;
      } catch {
        /* sin marca de salida */
      }
      return ctx.currentTime - perfNow();
    },
    /** Pitido en `when` (s del AudioContext). */
    tone(when, freq, dur, { type = "triangle", gain = 0.5 } = {}) {
      const at = Math.max(when, ctx.currentTime + 0.005);
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(gain, at + 0.01);
      env.gain.setValueAtTime(gain, at + Math.max(0.02, dur - 0.03));
      env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(env);
      env.connect(master);
      osc.start(at);
      osc.stop(at + dur + 0.02);
      pending.push({ osc, at });
      if (pending.length > 40) pending = pending.filter((p) => p.at > ctx.currentTime - 1);
      return osc;
    },
    /** Cancela los pitidos aún no sonados. */
    cancel() {
      const now = ctx.currentTime;
      for (const p of pending) {
        if (p.at <= now) continue;
        try {
          p.osc.stop(0);
          p.osc.disconnect();
        } catch {
          /* ya parado */
        }
      }
      pending = [];
    },
    close() {
      this.cancel();
      setTimeout(() => {
        try {
          master.disconnect();
        } catch {
          /* ya desconectado */
        }
        ctx.close?.().catch?.(() => {});
      }, 1200);
      try {
        if (navigator.audioSession) navigator.audioSession.type = "auto";
      } catch {
        /* API no disponible */
      }
    },
  };
}

/** Sonido de cada señal: giro (agudo y corto), llegada (doble), salida (largo) y cambio de nivel (tres notas que suben). */
function playCue(audio, cue, when) {
  if (cue.type === "count") audio.tone(when, 660, 0.12, { gain: 0.35 });
  else if (cue.type === "turn") audio.tone(when, 1480, 0.11, { type: "sine", gain: 0.7 });
  else if (cue.type === "arrive") {
    audio.tone(when, 990, 0.09, { gain: 0.6 });
    audio.tone(when + 0.16, 990, 0.09, { gain: 0.6 });
    if (cue.last) audio.tone(when + 0.4, 523, 0.6, { type: "square", gain: 0.18 });
  } else if (cue.type === "start" || cue.type === "recoveryEnd") {
    if (cue.levelUp) {
      audio.tone(when - 0.36, 784, 0.12, { type: "square", gain: 0.16 });
      audio.tone(when - 0.18, 988, 0.12, { type: "square", gain: 0.16 });
      audio.tone(when, 1319, 0.42, { type: "square", gain: 0.2 });
    } else audio.tone(when, 880, 0.36, { type: "square", gain: 0.2 });
  }
}

/** Mantiene la pantalla encendida mientras dura la prueba (si el navegador lo permite). */
function screenLock() {
  let sentinel = null;
  let wanted = false;
  const request = async () => {
    if (!wanted || sentinel || document.visibilityState !== "visible") return;
    try {
      sentinel = (await navigator.wakeLock?.request?.("screen")) || null;
      sentinel?.addEventListener?.("release", () => (sentinel = null));
    } catch {
      sentinel = null;
    }
  };
  const onVisible = () => request();
  return {
    on() {
      wanted = true;
      document.addEventListener("visibilitychange", onVisible);
      request();
    },
    off() {
      wanted = false;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release?.().catch?.(() => {});
      sentinel = null;
    },
  };
}

/**
 * Pantalla completa (un <dialog> modal propio: atrapa el foco y deja el resto inerte).
 * Devuelve utilidades para cambiar de vista, anunciar y cerrar.
 */
function createStage({ title, kind, opener, onClose }) {
  const dialog = document.createElement("dialog");
  dialog.className = "ft-stage";
  dialog.dataset.kind = kind;
  dialog.setAttribute("aria-labelledby", "ft-title");
  dialog.innerHTML =
    `<div class="ft-flash" aria-hidden="true"></div><div class="ft-shell">` +
    `<header class="ft-top"><div class="ft-titles"><p class="ft-eyebrow">Prueba de campo</p><h2 id="ft-title" tabindex="-1">${esc(title)}</h2></div>` +
    `<button type="button" class="ft-close fx-press" data-ft-close aria-label="Cerrar">${icon("close", 22)}</button></header>` +
    `<div class="ft-view"></div><p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-ft-live></p></div>`;
  document.body.append(dialog);
  const view = dialog.querySelector(".ft-view");
  const live = dialog.querySelector("[data-ft-live]");
  let locked = false;
  let closed = false;
  let liveTimer = 0;
  const stage = {
    dialog,
    view,
    q: (sel) => dialog.querySelector(sel),
    set locked(v) {
      locked = v;
      dialog.querySelector("[data-ft-close]").hidden = v;
    },
    get locked() {
      return locked;
    },
    show(html, name) {
      view.innerHTML = html;
      view.dataset.view = name;
      dialog.dataset.view = name;
      if (!reducedMotion()) {
        view.classList.remove("ft-swap");
        void view.offsetWidth;
        view.classList.add("ft-swap");
      }
    },
    /** Anuncio por el lector de pantalla (se vacía antes para que se repitan mensajes iguales). */
    say(text) {
      clearTimeout(liveTimer);
      live.textContent = "";
      liveTimer = setTimeout(() => (live.textContent = text), 60);
    },
    flash() {
      if (reducedMotion()) return;
      const el = dialog.querySelector(".ft-flash");
      el.classList.remove("on");
      void el.offsetWidth;
      el.classList.add("on");
    },
    close() {
      if (closed) return;
      if (dialog.open) dialog.close();
      else finish();
    },
  };
  const finish = () => {
    if (closed) return;
    closed = true;
    clearTimeout(liveTimer);
    onClose?.();
    dialog.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  dialog.addEventListener("close", finish);
  dialog.addEventListener("cancel", (e) => {
    // Escape no corta una prueba en marcha: hay que pulsar «Terminar».
    if (!locked) return;
    e.preventDefault();
    stage.say("La prueba sigue en marcha. Pulsa Terminar para acabarla.");
  });
  dialog.querySelector("[data-ft-close]").addEventListener("click", () => !locked && stage.close());
  dialog.showModal();
  return stage;
}

/** Fecha en la que se guarda: la elegida en la app, salvo que sea futura (entonces, hoy). */
const saveDateFor = (app) => (app.date > app.today ? app.today : app.date);

/** Guarda la marca, repinta Progreso y celebra si es la mejor. Devuelve true si se guardó. */
function commitMark(app, test, value, date) {
  const saved = saveFieldMark(app.state, date, test, value);
  if (!saved.ok) return false;
  if (!app.save()) {
    saved.undo();
    return false;
  }
  const info = FIELD_MARKS[test];
  const best = saved.compare.isBest;
  const focus = test === "ir1" ? "#ft-open-ir1" : "#ft-open-sprint";
  if (app.page === "progress") app.render({ focus });
  app.notice(
    best
      ? `¡Nueva mejor marca! ${info.name}: ${fieldMarkText(test, value)}.`
      : `${info.name}: ${fieldMarkText(test, value)} guardado para el ${longDate(date)}.`,
    { kind: "success" },
  );
  if (best) celebrateTile(test);
  return true;
}
/** Chispas doradas sobre la tarjeta de la prueba (fuera del diálogo, que ya se ha cerrado). */
function celebrateTile(test) {
  const tile = document.querySelector(`#ft-tile-${test}`);
  tile?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  tile?.classList.add("ft-best-glow");
  setTimeout(() => tile?.classList.remove("ft-best-glow"), 2400);
  celebrate(tile, { count: 22 });
}

/* ------------------------- test intermitente 2×20 m ------------------------- */
const IR1_TITLE = FIELD_MARKS.ir1.name;
const HOWTO = `
<details class="ft-howto"><summary>Antes de empezar: material, montaje y calentamiento</summary>
<ol>
<li><b>Material y espacio.</b> 4–6 conos, una cinta métrica y unos 30 m de terreno llano y que no resbale (césped o pista). Una persona que vigile las llegadas y lleve el móvil.</li>
<li><b>Montaje.</b> Marca la línea de salida y llegada (A) y otra a <b>20 m</b> (B) para el giro. Pon un tercer cono <b>5 m por detrás</b> de A (C): es la zona de recuperación.</li>
<li><b>Calentamiento.</b> 8–10 min de trote suave, movilidad de cadera y tobillo y 2–3 aceleraciones progresivas de 20 m.</li>
<li><b>Cada tramo.</b> Con el pitido sales de A, giras en B al pitido de giro y vuelves a A antes del doble pitido de llegada. Después tienes 10 s para trotar hasta C y volver a A antes del siguiente pitido.</li>
<li><b>Avisos.</b> Si no llegas a A a tiempo, quien vigila pulsa «Aviso». El segundo aviso termina el test. Puedes parar antes con «Terminar».</li>
<li><b>Sonido.</b> Sube el volumen. En iPhone, con iOS reciente suena aunque esté en silencio; si no oyes nada, desactiva el modo silencio o usa un altavoz.</li>
</ol>
<p>No hagas el test con molestias, enfermo o tras semanas sin entrenar. Para si notas dolor en el pecho, mareo o una falta de aire fuera de lo normal.</p>
</details>`;

export function openIr1(app, { opener = document.activeElement } = {}) {
  const date = saveDateFor(app);
  const cues = ir1Cues();
  const lastArrive = ir1Duration();
  let audio = null;
  let voice = null;
  let raf = 0;
  let ticker = 0;
  let t0 = 0; // performance.now()/1000 del pitido de salida
  let nextAudio = 0;
  let nextCue = 0;
  let warnings = [];
  let running = false;
  let outcome = null;
  let stopArmed = 0;
  let shown = {};
  const lock = screenLock();
  const reduced = reducedMotion();

  const cleanup = () => {
    running = false;
    cancelAnimationFrame(raf);
    clearInterval(ticker);
    clearTimeout(stopArmed);
    lock.off();
    audio?.close();
    audio = null;
    voice?.stop();
    document.removeEventListener("visibilitychange", onVisibility);
  };
  const stage = createStage({ title: IR1_TITLE, kind: "ir1", opener, onClose: cleanup });
  const onVisibility = () => {
    if (document.visibilityState === "visible" && running) {
      audio?.resume();
      tick();
    }
  };

  const intro = () => {
    stage.locked = false;
    stage.show(
      `<div class="ft-intro"><p class="ft-lead">Carreras de ida y vuelta de 20 m cada vez más rápidas, con 10 s de recuperación entre tramos. ` +
        `Empieza a 10 km/h y termina en el segundo aviso o cuando no puedas seguir.</p>${HOWTO}` +
        `<label class="ft-check"><input type="checkbox" id="ft-voice" checked> <span>Anunciar cada nivel con voz</span></label>` +
        `<button type="button" class="btn fx-btn fx-btn-gold ft-go" data-ft-action="go">${icon("bolt", 20)} Empezar el test</button>` +
        `<p class="hint">El resultado se guardará para el ${esc(longDate(date))}.</p></div>`,
      "intro",
    );
    focusQuiet(stage.q('[data-ft-action="go"]'));
  };

  const start = () => {
    // Todo lo que exige un gesto (audio, voz, pantalla encendida) se hace aquí.
    voice = speaker(stage.q("#ft-voice")?.checked !== false);
    audio = createAudio();
    voice.say("Preparados");
    lock.on();
    document.addEventListener("visibilitychange", onVisibility);
    t0 = perfNow() + IR1.countdown;
    nextAudio = 0;
    nextCue = 0;
    warnings = [];
    shown = {};
    running = true;
    stage.locked = true;
    stage.show(
      `<div class="ft-countdown"><p class="ft-count" aria-hidden="true"><b data-ft="count">${IR1.countdown}</b></p>` +
        `<p class="ft-ready">Colócate en la línea de salida</p>` +
        (audio ? "" : `<p class="hint">Este navegador no puede reproducir pitidos: sigue el anillo y los avisos en pantalla.</p>`) +
        `</div>`,
      "countdown",
    );
    stage.q("#ft-title").focus({ preventScroll: true });
    stage.say(`Empieza en ${IR1.countdown} segundos. Colócate en la línea de salida.`);
    ticker = setInterval(tick, 200);
    tick();
    loop();
  };

  /** Programa los pitidos de los próximos segundos en el reloj de audio. */
  const schedule = () => {
    if (!audio) return;
    if (!audio.running()) audio.resume();
    const now = perfNow();
    const offset = audio.offset();
    while (nextAudio < cues.length) {
      const cue = cues[nextAudio];
      const at = t0 + cue.t;
      if (at > now + 1.5) break;
      nextAudio++;
      if (at < now - 0.08 || cue.type === "say") continue; // perdido (pantalla en segundo plano)
      playCue(audio, cue, at + offset);
    }
  };

  /** Señales de pantalla, vibración y voz al llegar su momento. */
  const handleCue = (cue, late) => {
    if (cue.type === "count") {
      const el = stage.q('[data-ft="count"]');
      if (el) {
        el.textContent = String(cue.n);
        if (!reduced) {
          el.classList.remove("beat");
          void el.offsetWidth;
          el.classList.add("beat");
        }
      }
      if (!late) vibrate(VIBRATE.count);
      return;
    }
    if (cue.type === "say") return late || voice?.say(cue.text);
    if (cue.type === "turn") return late || vibrate(VIBRATE.turn);
    if (cue.type === "arrive") return late || vibrate(VIBRATE.arrive);
    if (cue.type === "start") {
      runView();
      stage.say(`Ya. Nivel ${cue.level}, ${num(cue.kmh, 1)} kilómetros por hora.`);
      return late || vibrate(VIBRATE.go);
    }
    if (cue.type === "recoveryEnd") {
      if (cue.levelUp) {
        stage.say(`Nivel ${cue.level}, ${num(cue.kmh, 1)} kilómetros por hora.`);
        stage.flash();
        const lv = stage.q('[data-ft="level"]');
        if (lv && !reduced) {
          lv.classList.remove("ft-levelup");
          void lv.offsetWidth;
          lv.classList.add("ft-levelup");
        }
      }
      if (!late) vibrate(cue.levelUp ? VIBRATE.level : VIBRATE.go);
    }
  };

  const tick = () => {
    if (!running) return;
    schedule();
    const t = perfNow() - t0;
    while (nextCue < cues.length && cues[nextCue].t <= t) {
      handleCue(cues[nextCue], t - cues[nextCue].t > 1);
      nextCue++;
    }
    if (t >= lastArrive) finish("complete");
  };

  const loop = () => {
    if (!running) return;
    tick();
    if (running && stage.view.dataset.view === "run") paint(perfNow() - t0);
    raf = requestAnimationFrame(loop);
  };

  const runView = () => {
    shown = {};
    stage.show(
      `<div class="ft-run">` +
        `<p class="ft-level"><span>Nivel</span> <b data-ft="level">5</b></p>` +
        `<p class="ft-sub"><span data-ft="shuttle">Tramo 1 de 1</span> · <span data-ft="speed">10 km/h</span></p>` +
        `<div class="ft-ring" data-phase="run" role="timer" aria-live="off" aria-label="Tiempo del tramo">` +
        `<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ft-ring-track" cx="60" cy="60" r="52"/><circle class="ft-ring-arc" cx="60" cy="60" r="52" pathLength="1"/></svg>` +
        `<p class="ft-ring-text"><b data-ft="phase">Ida</b><span><span data-ft="remain">0</span><small> s</small></span></p></div>` +
        `<p class="ft-next" data-ft="next"></p>` +
        `<dl class="ft-stats"><div><dt>Distancia</dt><dd data-ft="distance">0 m</dd></div><div><dt>Avisos</dt><dd data-ft="warns">0 de 2</dd></div></dl>` +
        `<div class="ft-controls"><button type="button" class="ft-warn fx-press" data-ft-action="warn" data-count="0"><span data-ft="warn-label">Aviso</span><small data-ft="warn-hint">Llegó tarde a la línea</small></button>` +
        `<button type="button" class="ft-stop fx-press" data-ft-action="stop"><span data-ft="stop-label">Terminar</span></button></div>` +
        `</div>`,
      "run",
    );
    focusQuiet(stage.q('[data-ft-action="warn"]'));
    paint(perfNow() - t0);
  };

  const setText = (key, text) => {
    if (shown[key] === text) return;
    shown[key] = text;
    const el = stage.q(`[data-ft="${key}"]`);
    if (el) el.textContent = text;
  };
  const paint = (t) => {
    const at = ir1At(t);
    if (at.phase === "countdown") return;
    setText("level", String(at.level));
    setText("shuttle", `Tramo ${at.shuttle} de ${at.shuttles}`);
    setText("speed", `${num(at.kmh, 1)} km/h`);
    setText("distance", `${num(at.distance, 0)} m`);
    setText("warns", `${warnings.length} de 2`);
    const phase = at.phase === "recovery" ? "Recupera" : at.leg === "out" ? "Ida" : "Vuelta";
    setText("phase", phase);
    setText("remain", String(Math.max(0, Math.ceil(at.remaining - 0.05))));
    setText(
      "next",
      at.phase === "recovery" && at.next
        ? `Siguiente: nivel ${at.next.level}, tramo ${at.next.shuttle} de ${at.next.shuttles}${at.next.level !== at.level ? " · ¡sube la velocidad!" : ""}`
        : at.leg === "out"
          ? "Gira en la línea de 20 m con el pitido"
          : "Vuelve a la salida antes del doble pitido",
    );
    const ring = stage.q(".ft-ring");
    if (!ring) return;
    if (ring.dataset.phase !== at.phase) ring.dataset.phase = at.phase;
    // El anillo se vacía durante el tramo y durante la recuperación. Con movimiento
    // reducido avanza a saltos de un segundo (sin animación continua).
    const left = at.phaseLength ? at.remaining / at.phaseLength : 0;
    const pct = reduced ? Math.ceil(at.remaining - 0.05) / Math.max(1, Math.ceil(at.phaseLength)) : left;
    const value = Math.min(Math.max(pct, 0), 1).toFixed(reduced ? 2 : 4);
    if (shown.pct !== value) {
      shown.pct = value;
      ring.style.setProperty("--left", value);
    }
  };

  const warn = () => {
    if (!running) return;
    const t = perfNow() - t0;
    if (t < 0) return;
    const r = ir1Warn(warnings, t);
    if (r.status === "repeat") return stage.say("El aviso de este tramo ya está anotado.");
    warnings = r.warnings;
    vibrate(VIBRATE.warn);
    if (r.status === "out") return finish("warnings");
    const s = ir1Plan()[r.index];
    const button = stage.q('[data-ft-action="warn"]');
    button.dataset.count = "1";
    setText("warn-label", "2.º aviso");
    setText("warn-hint", "Termina el test");
    setText("warns", "1 de 2");
    if (audio) audio.tone(audio.ctx.currentTime + 0.01, 330, 0.25, { type: "square", gain: 0.16 });
    stage.say(`Primer aviso en el nivel ${s.level}, tramo ${s.shuttle}. Con el segundo aviso termina el test.`);
  };

  const stop = () => {
    if (!running) return;
    if (!stopArmed) {
      setText("stop-label", "¿Terminar? Toca otra vez");
      stage.q('[data-ft-action="stop"]').dataset.armed = "";
      stage.say("Toca otra vez Terminar para acabar el test.");
      stopArmed = setTimeout(() => {
        stopArmed = 0;
        setText("stop-label", "Terminar");
        delete stage.q('[data-ft-action="stop"]')?.dataset.armed;
      }, 3000);
      return;
    }
    clearTimeout(stopArmed);
    stopArmed = 0;
    finish("stop");
  };

  const finish = (reason) => {
    if (!running) return;
    const t = perfNow() - t0;
    outcome = ir1Outcome({ t, warnings, reason });
    running = false;
    cancelAnimationFrame(raf);
    clearInterval(ticker);
    if (audio) {
      audio.cancel();
      if (reason !== "complete") audio.tone(audio.ctx.currentTime + 0.02, 440, 0.7, { type: "square", gain: 0.18 });
    }
    vibrate(VIBRATE.end);
    voice?.say(outcome.distance ? `Fin del test. ${outcome.distance} metros.` : "Fin del test.");
    lock.off();
    result();
  };

  const result = () => {
    stage.locked = true; // hasta guardar o descartar
    const { distance, stage: lv, vo2 } = outcome;
    const why = { warnings: "Segundo aviso", stop: "Terminado a mano", complete: "Has completado todos los niveles" }[outcome.reason];
    if (!distance) {
      stage.locked = false;
      stage.show(
        `<div class="ft-result"><h3 id="ft-result-title" tabindex="-1">Sin tramos completados</h3>` +
          `<p>${esc(why)} antes de terminar el primer tramo. No hay marca que guardar.</p>` +
          `<div class="ft-controls"><button type="button" class="btn fx-btn fx-btn-gold" data-ft-action="again">Volver a empezar</button>` +
          `<button type="button" class="btn ghost fx-btn" data-ft-action="close">Cerrar</button></div></div>`,
        "result",
      );
      stage.q("#ft-result-title").focus();
      stage.say("Test terminado sin tramos completados.");
      return;
    }
    const compare = fieldCompare(app.state, "ir1", distance, date);
    const cmp = compareText("ir1", distance, compare);
    stage.show(
      `<div class="ft-result"><p class="ft-eyebrow">${esc(why)}</p><h3 id="ft-result-title" tabindex="-1">Resultado</h3>` +
        `<p class="ft-big"><b>${num(distance, 0)}</b><span> m</span></p>` +
        (compare.isBest ? `<p class="ft-badge">${icon("sparkle", 18)} Nueva mejor marca</p>` : "") +
        `<dl class="ft-figs"><div><dt>Nivel alcanzado</dt><dd>${esc(lv?.label || "—")}</dd></div>` +
        `<div><dt>VO2máx estimado</dt><dd>${num(vo2, 1)}<small> ml/kg/min</small></dd></div>` +
        `<div><dt>Tramos</dt><dd>${outcome.completed}</dd></div></dl>` +
        `<p class="ft-compare">${esc(cmp)}</p>` +
        `<p class="hint">El VO2máx es una estimación a partir de la distancia (fórmula de Bangsbo y cols., 2008): sirve para comparar tus propias marcas, no sustituye a una prueba de laboratorio.</p>` +
        `<div class="ft-controls"><button type="button" class="btn fx-btn fx-btn-gold" data-ft-action="save">${icon("check", 20)} Guardar resultado</button>` +
        `<button type="button" class="btn ghost fx-btn" data-ft-action="discard">Descartar</button></div>` +
        `<p class="hint">Se guardará para el ${esc(longDate(date))}${compare.replaces !== null ? " y sustituirá la marca de ese día" : ""}.</p></div>`,
      "result",
    );
    stage.q("#ft-result-title").focus();
    stage.say(`Test terminado. ${distance} metros, nivel ${lv?.label || ""}. VO2 máximo estimado ${num(vo2, 1)}. ${cmp}`);
  };

  stage.dialog.addEventListener("click", (e) => {
    const action = e.target.closest("[data-ft-action]")?.dataset.ftAction;
    if (!action) return;
    if (action === "go") start();
    else if (action === "warn") warn();
    else if (action === "stop") stop();
    else if (action === "again") intro();
    else if (action === "close") stage.close();
    else if (action === "discard") {
      stage.locked = false;
      stage.close();
      app.notice("Resultado descartado.");
    } else if (action === "save") {
      stage.locked = false;
      stage.close();
      commitMark(app, "ir1", outcome.distance, date);
    }
  });
  // Si el audio se ha quedado en pausa (iOS), cualquier toque lo reactiva.
  const wakeAudio = () => audio && !audio.running() && audio.resume();
  stage.dialog.addEventListener("touchend", wakeAudio, { passive: true });
  stage.dialog.addEventListener("click", wakeAudio);
  intro();
  return stage;
}

/* --------------------------------- sprint --------------------------------- */
export function openSprint(app, { opener = document.activeElement, distance = 30 } = {}) {
  const date = saveDateFor(app);
  let dist = SPRINT_TESTS[distance] ? Number(distance) : 30;
  let beep = true;
  let phase = "idle"; // idle | armed | running
  let startAt = 0; // performance.now()/1000 de la salida
  let attempts = [];
  let audio = null;
  let raf = 0;
  let armTimer = 0;
  let pendingTone = null;
  let quietUntil = 0;
  let lastPointer = -1;
  const cleanup = () => {
    cancelAnimationFrame(raf);
    clearTimeout(armTimer);
    audio?.close();
    audio = null;
  };
  const stage = createStage({ title: "Sprint cronometrado", kind: "sprint", opener, onClose: cleanup });
  // Se abre desde un clic: es el momento de crear el audio (iOS lo exige dentro de un gesto).
  audio = createAudio();
  const wakeAudio = () => audio && !audio.running() && audio.resume();
  stage.dialog.addEventListener("touchend", wakeAudio, { passive: true });
  stage.dialog.addEventListener("click", wakeAudio);
  const test = () => SPRINT_TESTS[dist];
  const best = () => (attempts.length ? Math.min(...attempts) : null);

  stage.show(
    `<div class="ft-sprint">` +
      `<div class="ft-options"><fieldset class="ft-seg"><legend>Distancia</legend>` +
      [30, 10]
        .map((d) => `<label><input type="radio" name="ft-dist" value="${d}"${d === dist ? " checked" : ""}> <span>${d} m</span></label>`)
        .join("") +
      `</fieldset><label class="ft-check"><input type="checkbox" id="ft-beep" checked> <span>Salida con pitido tras un retraso aleatorio</span></label></div>` +
      `<p class="ft-clock" role="timer" aria-live="off" aria-label="Cronómetro"><b data-ft="sec">0</b><span class="ft-comma">,</span><b data-ft="cs">00</b><small> s</small></p>` +
      `<button type="button" class="ft-pad" data-ft-action="pad" data-state="idle"><span data-ft="pad-label">Preparados</span><small data-ft="pad-hint"></small></button>` +
      `<ol class="ft-attempts" aria-label="Intentos de esta sesión"></ol>` +
      `<p class="field-error" id="ft-sprint-error" hidden></p>` +
      `<div class="ft-controls"><button type="button" class="btn fx-btn fx-btn-gold" data-ft-action="save" aria-describedby="ft-sprint-error ft-sprint-date" disabled>Guardar como marca de sprint</button>` +
      `<button type="button" class="btn ghost fx-btn" data-ft-action="reset" disabled>Borrar intentos</button></div>` +
      `<p class="hint" id="ft-sprint-date">Se guarda el mejor intento para el ${esc(longDate(date))}.</p>` +
      `<details class="ft-howto"><summary>Cómo cronometrar</summary><ol>` +
      `<li>Mide la distancia con cinta y marca salida y meta con conos. Calienta antes con 2–3 aceleraciones.</li>` +
      `<li>Quien cronometra se coloca a la altura de la meta, de lado, con el móvil.</li>` +
      `<li>Con pitido: pulsa «Preparados». El pitido suena tras un retraso aleatorio y el cronómetro arranca solo con él.</li>` +
      `<li>Sin pitido: pulsa «Salida» en el primer movimiento de quien corre.</li>` +
      `<li>Toca la pantalla cuando el pecho cruce la meta. Descansa 2–3 min entre intentos; se guarda el mejor.</li></ol>` +
      `<p>El cronometraje a mano depende de los reflejos de quien toca: compara solo marcas tomadas del mismo modo.</p></details>` +
      `</div>`,
    "sprint",
  );
  const pad = stage.q('[data-ft-action="pad"]');
  const setPad = (state, label, hint) => {
    pad.dataset.state = state;
    stage.q('[data-ft="pad-label"]').textContent = label;
    stage.q('[data-ft="pad-hint"]').textContent = hint;
  };
  const paintClock = (ms) => {
    const p = clockParts(ms);
    stage.q('[data-ft="sec"]').textContent = p.secText;
    stage.q('[data-ft="cs"]').textContent = p.csText;
  };
  const idle = () => {
    phase = "idle";
    stage.locked = false;
    stage.q(".ft-options").removeAttribute("inert");
    if (beep) setPad("idle", "Preparados", "Sonará un pitido entre 1,5 y 4 s después");
    else setPad("idle", "Salida", "Toca en el primer movimiento de quien corre");
  };
  const renderAttempts = () => {
    const b = best();
    stage.q(".ft-attempts").innerHTML = attempts
      .map((s, i) => `<li${s === b ? ' class="is-best"' : ""}><span>Intento ${i + 1}</span><b>${esc(fieldMarkText("sprint", s))}</b>${s === b ? "<small>mejor</small>" : ""}</li>`)
      .join("");
    const save = stage.q('[data-ft-action="save"]');
    save.disabled = !attempts.length;
    save.textContent = attempts.length ? `Guardar como marca de sprint (${dist} m) · ${fieldMarkText("sprint", b)}` : "Guardar como marca de sprint";
    stage.q('[data-ft-action="reset"]').disabled = !attempts.length;
  };
  const clearError = () => {
    const err = stage.q("#ft-sprint-error");
    err.hidden = true;
    err.textContent = "";
  };
  const go = () => {
    phase = "running";
    setPad("running", "Parar", "Toca cuando cruce la meta");
    vibrate(VIBRATE.go);
    stage.say("Ya.");
    const frame = () => {
      if (phase !== "running") return;
      paintClock((perfNow() - startAt) * 1000);
      raf = requestAnimationFrame(frame);
    };
    frame();
  };
  const arm = () => {
    clearError();
    stage.locked = true;
    stage.q(".ft-options").setAttribute("inert", "");
    paintClock(0);
    if (!beep) {
      startAt = perfNow();
      go();
      return;
    }
    audio ||= createAudio();
    phase = "armed";
    setPad("armed", "Listos…", "Toca para cancelar la salida");
    stage.say("Listos.");
    const delay = startDelay();
    startAt = perfNow() + delay;
    pendingTone = audio ? audio.tone(startAt + audio.offset(), 1046, 0.32, { type: "square", gain: 0.22 }) : null;
    armTimer = setTimeout(go, delay * 1000);
  };
  const cancelArm = () => {
    clearTimeout(armTimer);
    try {
      pendingTone?.stop(0);
    } catch {
      /* ya sonó */
    }
    pendingTone = null;
    idle();
    stage.say("Salida cancelada.");
  };
  const stopAt = (stamp) => {
    cancelAnimationFrame(raf);
    const seconds = toHundredths(stamp - startAt);
    paintClock(seconds * 1000);
    quietUntil = perfNow() + 0.6; // evita empezar otro intento con un toque doble
    idle();
    if (seconds < 0.8) {
      stage.say("Intento descartado: demasiado corto.");
      return;
    }
    attempts = [...attempts, seconds].slice(-10);
    renderAttempts();
    stage.say(`${fieldMarkText("sprint", seconds).replace(" s", "")} segundos. Mejor intento: ${fieldMarkText("sprint", best()).replace(" s", "")} segundos.`);
  };
  const act = (stamp) => {
    if (perfNow() < quietUntil) return;
    if (phase === "idle") arm();
    else if (phase === "armed") cancelArm();
    else if (phase === "running") stopAt(stamp);
  };
  // pointerdown: el tiempo de parada es el del toque (event.timeStamp), no el del clic al soltar.
  pad.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    lastPointer = perfNow();
    const stamp = Number.isFinite(e.timeStamp) && Math.abs(e.timeStamp / 1000 - perfNow()) < 1 ? e.timeStamp / 1000 : perfNow();
    act(stamp);
  });
  // Teclado (Espacio/Intro) y lectores de pantalla llegan solo como clic; el clic que
  // sigue a un toque ya atendido en pointerdown se ignora.
  pad.addEventListener("click", () => {
    if (perfNow() - lastPointer < 1) return;
    act(perfNow());
  });
  stage.dialog.addEventListener("change", (e) => {
    if (e.target.name === "ft-dist") {
      dist = Number(e.target.value);
      clearError();
      renderAttempts();
    } else if (e.target.id === "ft-beep") {
      beep = e.target.checked;
      if (phase === "idle") idle();
    }
  });
  stage.dialog.addEventListener("click", (e) => {
    const action = e.target.closest("[data-ft-action]")?.dataset.ftAction;
    if (action === "reset") {
      attempts = [];
      renderAttempts();
      clearError();
      paintClock(0);
      stage.say("Intentos borrados.");
      focusQuiet(pad);
    } else if (action === "save") {
      const value = best();
      const parsed = parseFieldEntry({ test: test(), mark: value === null ? "" : value.toFixed(2) });
      if (!parsed.ok) {
        const err = stage.q("#ft-sprint-error");
        err.textContent = parsed.errors.mark || parsed.errors.test;
        err.hidden = false;
        stage.say(err.textContent);
        return;
      }
      stage.close();
      commitMark(app, parsed.value.test, parsed.value.mark, date);
    }
  });
  idle();
  renderAttempts();
  focusQuiet(pad);
  return stage;
}

/** Abre la prueba pedida desde un botón de Progreso. */
export function openFieldTest(app, kind, opener) {
  if (kind === "ir1") return openIr1(app, { opener });
  return openSprint(app, { opener, distance: kind === "sprint" ? 10 : 30 });
}
