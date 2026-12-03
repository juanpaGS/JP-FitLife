/* storage.js — dónde se guardan los datos de FitLife.
 *
 * IndexedDB es el almacenamiento principal. openStorage() devuelve una fachada
 * SÍNCRONA { getItem, setItem, removeItem } (lo que espera createStore) con una
 * caché en memoria que se hidrata desde IndexedDB al arrancar; las escrituras se
 * agrupan y se confirman en IndexedDB de forma asíncrona. Extras: flush(),
 * persist(), estimate(), clearAll(), mirrorUi(), kind, stale, foreign.
 *
 * Espejo en localStorage (decisión documentada):
 *  - «fitlife.personal.v1»: copia completa del estado mientras quepa (~5 MB).
 *    Sirve de diario síncrono (si la pestaña muere antes de que IndexedDB
 *    confirme, al arrancar se recupera de aquí) y mantiene funcionando una
 *    versión antigua de FitLife que siga en caché o abierta en otra pestaña.
 *    Si no cabe, se borra y el sello lo marca como «off»: solo queda IndexedDB.
 *  - «fitlife.storage»: sello { rev, mirror, len }. `rev` crece con cada
 *    escritura y permite saber qué copia es más nueva y si otra pestaña escribió.
 *  - «fitlife.ui»: preferencias de lectura (meta.ui) para el script en línea de
 *    index.html, que las aplica antes de pintar sin leer el estado completo.
 *  - Las copias de datos dañados (BACKUP_KEY…) pasan a vivir solo en IndexedDB.
 *
 * Al arrancar (reconcile, lógica pura):
 *  - IndexedDB vacío y localStorage con datos → se copian (migración).
 *  - El sello va por delante de IndexedDB → una escritura no llegó a confirmarse:
 *    gana localStorage.
 *  - Mismo `rev` pero texto distinto → lo escribió una versión antigua (que no
 *    actualiza el sello): gana localStorage, es lo último que hizo la persona.
 *  - Espejo «off» y texto en localStorage → una versión antigua empezó de cero:
 *    gana IndexedDB y ese texto se aparta (FOREIGN_KEY) para descargarlo.
 *  - Sin IndexedDB (o si no abre en `timeoutMs`): localStorage como antes. Si el
 *    espejo estaba «off» (los datos solo están en IndexedDB) no se arranca vacío:
 *    kind = "unavailable" y no se guarda nada hasta recargar.
 *
 * Varias pestañas: cada escritura se anuncia por BroadcastChannel y el sello
 * cambia en localStorage (evento «storage»). La pestaña que se queda atrás pasa a
 * `stale`: setItem lanza { code: "stale" } y se avisa con onStale() para recargar.
 *
 * Todo lo que toca el navegador se inyecta (backend, local, channel,
 * storageManager, target), así que la lógica se prueba en Node con dobles.
 */
import { STORAGE_KEY } from "./state.js";
import { num } from "./format.js";

export const STAMP_KEY = "fitlife.storage";
export const UI_KEY = "fitlife.ui";
export const FOREIGN_KEY = STORAGE_KEY + ".otra-version";
export const REV_KEY = "__rev";
export const DB_NAME = "fitlife";
export const DB_STORE = "kv";
export const CHANNEL_NAME = "fitlife-datos";
/** Límite práctico de localStorage (unos 5 MB). */
export const LOCAL_QUOTA = 5 * 1024 * 1024;

const OWNED = (key) => key === STORAGE_KEY || key.startsWith(STORAGE_KEY + ".");
const staleError = () => Object.assign(new Error("datos más nuevos en otra ventana"), { code: "stale" });

/* ------------------------------ utilidades ------------------------------ */
/** Bytes que ocupa un texto en UTF-8 (sin crear copias). */
export function utf8Bytes(text) {
  const s = String(text ?? "");
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}
/** 980 B · 120 KB · 1,2 MB · 2,4 GB (espacio duro: la cifra no se separa de la unidad). */
export function formatBytes(bytes) {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n < 1024) return `${num(n, 0)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${num(v, v < 10 ? 1 : 0)} ${units[u]}`;
}

function safeGet(local, key) {
  try {
    return local ? local.getItem(key) : null;
  } catch {
    return null;
  }
}
function safeRemove(local, key) {
  try {
    local?.removeItem(key);
  } catch {
    /* nada que borrar */
  }
}
/** Sello del espejo: { rev, mirror: 'full'|'off', len } o null. */
export function readStamp(local) {
  try {
    const s = JSON.parse(safeGet(local, STAMP_KEY) || "null");
    if (!s || typeof s !== "object" || !Number.isFinite(s.rev)) return null;
    return { rev: s.rev, mirror: s.mirror === "off" ? "off" : "full", len: Number.isFinite(s.len) ? s.len : -1 };
  } catch {
    return null;
  }
}
/** Claves propias (STORAGE_KEY y derivadas) que hay en localStorage, salvo el estado. */
function localExtras(local) {
  const out = new Map();
  if (!local) return out;
  try {
    const keys = [];
    for (let i = 0; i < local.length; i++) keys.push(local.key(i));
    for (const k of keys) if (typeof k === "string" && OWNED(k) && k !== STORAGE_KEY) out.set(k, local.getItem(k));
  } catch {
    /* no se pueden enumerar: no hay extras que migrar */
  }
  return out;
}

/* ------------------------------ arranque ------------------------------ */
/**
 * Decide qué datos valen al arrancar, a partir de lo que hay en IndexedDB (Map
 * con REV_KEY incluido) y en localStorage. Pura. Devuelve:
 *   entries   Map clave → texto con el que se hidrata la caché
 *   writes    Map clave → texto|null a escribir en IndexedDB antes de usarla
 *   rev       revisión actual · idbRev: la confirmada en IndexedDB
 *   mirror    'full' | 'off' · writeMirror: rehacer el espejo de localStorage
 *   foreign   texto escrito por una versión antigua que no se pudo adoptar
 *   removeLocal  claves de localStorage que ya viven en IndexedDB
 *   how       'empty' | 'ok' | 'migrated' | 'journal' | 'old-version' | 'deleted' | 'foreign' | 'stale-mirror'
 */
export function reconcile({ idb, lsText = null, lsStamp = null, lsExtras = new Map() }) {
  const idbRev = Number(idb.get(REV_KEY)) || 0;
  const entries = new Map([...idb].filter(([k, v]) => k !== REV_KEY && typeof v === "string"));
  const writes = new Map();
  const take = (k, v) => {
    entries.set(k, v);
    writes.set(k, v);
  };
  const lsRev = lsStamp?.rev || 0;
  const mirror = lsStamp?.mirror === "off" ? "off" : "full";
  const ahead = Boolean(lsStamp) && lsRev > idbRev;
  const idbText = entries.get(STORAGE_KEY) ?? null;
  const removeLocal = [];
  let how = "ok";
  let foreign = null;
  let writeMirror = false;

  if (!entries.size) {
    if (lsText !== null || lsExtras.size) {
      how = "migrated";
      if (lsText !== null) take(STORAGE_KEY, lsText);
    } else how = "empty";
  } else if (lsText === null) {
    if (ahead && mirror === "full" && idbText !== null) {
      // Una sesión más reciente (sin IndexedDB) borró los datos: se respeta.
      how = "deleted";
      entries.delete(STORAGE_KEY);
      writes.set(STORAGE_KEY, null);
    } else writeMirror = mirror === "full" && idbText !== null;
  } else if (lsText === idbText) {
    how = "ok";
  } else if (mirror === "off") {
    how = "foreign";
    foreign = lsText;
    take(FOREIGN_KEY, lsText);
    removeLocal.push(STORAGE_KEY);
  } else if (ahead) {
    how = "journal";
    take(STORAGE_KEY, lsText);
  } else if (lsStamp && lsRev < idbRev && lsStamp.len === lsText.length) {
    how = "stale-mirror"; // el espejo se quedó atrás sin que nadie más escribiera
    writeMirror = true;
  } else {
    how = "old-version";
    take(STORAGE_KEY, lsText);
  }
  for (const [k, v] of lsExtras) {
    if (typeof v !== "string") continue;
    if ((!entries.has(k) || ahead || how === "migrated") && entries.get(k) !== v) take(k, v);
    removeLocal.push(k);
  }
  if (how === "migrated" && !writes.size) how = "empty";
  return {
    entries,
    writes,
    rev: Math.max(idbRev, lsRev) + (writes.size ? 1 : 0),
    idbRev,
    mirror,
    writeMirror,
    foreign,
    removeLocal,
    how,
  };
}

/* ------------------------------ IndexedDB ------------------------------ */
/**
 * Backend sobre IndexedDB: un almacén clave → texto y REV_KEY con la revisión.
 * write() comprueba en la misma transacción que nadie haya escrito una revisión
 * más nueva (si no, aborta con code 'stale').
 */
export function idbBackend(factory, { name = DB_NAME } = {}) {
  let db = null;
  let abandoned = false;
  const api = {
    onversionchange: null,
    open() {
      return new Promise((resolve, reject) => {
        let request;
        try {
          request = factory.open(name, 1);
        } catch (error) {
          reject(error);
          return;
        }
        request.onupgradeneeded = () => {
          const d = request.result;
          if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
        };
        request.onsuccess = () => {
          const d = request.result;
          if (abandoned) return d.close();
          db = d;
          db.onversionchange = () => {
            db?.close();
            db = null;
            api.onversionchange?.();
          };
          resolve();
        };
        request.onerror = () => reject(request.error || new Error("indexeddb open"));
      });
    },
    readAll() {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, "readonly");
        const store = tx.objectStore(DB_STORE);
        const keys = store.getAllKeys();
        const values = store.getAll();
        tx.oncomplete = () => resolve(new Map(keys.result.map((k, i) => [String(k), values.result[i]])));
        tx.onerror = tx.onabort = () => reject(tx.error || new Error("indexeddb read"));
      });
    },
    write({ clear = false, puts, rev, baseRev, force = false }) {
      return new Promise((resolve, reject) => {
        if (!db) return reject(Object.assign(new Error("indexeddb cerrada"), { code: "closed" }));
        let tx;
        try {
          tx = db.transaction(DB_STORE, "readwrite", { durability: "strict" });
        } catch {
          try {
            tx = db.transaction(DB_STORE, "readwrite");
          } catch (error) {
            return reject(error);
          }
        }
        const store = tx.objectStore(DB_STORE);
        let stale = false;
        const check = store.get(REV_KEY);
        check.onsuccess = () => {
          if (!force && (Number(check.result) || 0) > baseRev) {
            stale = true;
            tx.abort();
            return;
          }
          if (clear) store.clear();
          for (const [k, v] of puts) {
            if (v === null) store.delete(k);
            else store.put(v, k);
          }
          store.put(rev, REV_KEY);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(stale ? staleError() : tx.error || new Error("indexeddb write"));
      });
    },
    /** Tras un tiempo de espera: si la base llega a abrirse después, se cierra. */
    abandon() {
      abandoned = true;
      db?.close();
      db = null;
    },
    close() {
      db?.close();
      db = null;
    },
  };
  return api;
}

/* ------------------------------ fachada ------------------------------ */
/**
 * kind: 'indexeddb' (caché + IndexedDB + espejo), 'localstorage' (como antes),
 * 'unavailable' (los datos existen pero no se pueden abrir: lee y escribe con
 * error) o 'memory' (sin almacenamiento: no guarda).
 */
export function createFacade({
  kind,
  backend = null,
  local = null,
  channel = null,
  storageManager = null,
  target = null,
  entries = new Map(),
  rev = 0,
  committedRev = rev,
  mirror = "full",
  mirrorLen = -1,
  problem = "",
  delayMs = 25,
  tabId = Math.random().toString(36).slice(2),
  onError = null,
  onStale = null,
} = {}) {
  const cache = new Map(entries);
  let pending = new Map(); // clave → texto | null (borrar)
  let clearFirst = false;
  let timer = null;
  let writing = null;
  let waiters = [];
  let lastOk = true;
  let reported = false;
  let persistAsked = false;
  // Longitud del texto que no cupo en el espejo: no se reintenta hasta que encoja.
  let failedAt = mirror === "off" ? (entries.get(STORAGE_KEY)?.length ?? 0) : 0;
  const idb = kind === "indexeddb";
  const persistent = kind === "indexeddb" || kind === "localstorage";

  const facade = {
    kind,
    problem,
    stale: false,
    foreign: null,
    lastEstimate: null,
    get rev() {
      return rev;
    },
    get mirror() {
      return mirror;
    },

    getItem(key) {
      if (kind === "unavailable") throw Object.assign(new Error("base de datos no disponible"), { code: "unavailable" });
      if (idb) return cache.has(key) ? cache.get(key) : null;
      if (kind === "localstorage") return local.getItem(key);
      return null;
    },

    setItem(key, value) {
      const text = String(value);
      if (!persistent) throw Object.assign(new Error("sin almacenamiento"), { code: "storage" });
      checkFresh();
      if (idb) {
        rev += 1;
        cache.set(key, text);
        pending.set(key, text);
        if (key === STORAGE_KEY) writeMirror(text);
        else writeStamp();
        schedule();
      } else {
        local.setItem(key, text); // si falla, lanza: save() avisa
        rev += 1;
        if (key === STORAGE_KEY) mirrorLen = text.length;
        writeStamp();
        firstSaved();
      }
      announce("write");
    },

    removeItem(key) {
      if (!persistent) return;
      if (idb) {
        rev += 1;
        cache.delete(key);
        pending.set(key, null);
        if (key === STORAGE_KEY) {
          safeRemove(local, STORAGE_KEY);
          mirrorLen = -1;
        }
        writeStamp();
        schedule();
      } else {
        local.removeItem(key);
        rev += 1;
        writeStamp();
      }
      announce("write");
    },

    /** Borrado total: base de datos, espejo y preferencias de lectura. */
    clearAll() {
      if (!persistent) return Promise.resolve(true);
      rev = Math.max(rev, readStamp(local)?.rev || 0) + 1;
      facade.stale = false;
      facade.foreign = null;
      safeRemove(local, STORAGE_KEY);
      safeRemove(local, UI_KEY);
      mirror = "full";
      mirrorLen = -1;
      if (idb) {
        cache.clear();
        pending = new Map();
        clearFirst = true;
      } else for (const k of localExtras(local).keys()) safeRemove(local, k);
      writeStamp();
      announce("wipe");
      return idb ? facade.flush() : Promise.resolve(true);
    },

    /** Espera a que lo pendiente llegue a IndexedDB. Resuelve true si todo se confirmó. */
    flush() {
      if (!idb) return Promise.resolve(lastOk);
      return new Promise((resolve) => {
        waiters.push(resolve);
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (!writing) commit();
      });
    },

    /** Pide al navegador que no borre los datos por falta de espacio. */
    async persist() {
      try {
        if (!storageManager?.persist) return false;
        if (await storageManager.persisted?.()) return true;
        return (await storageManager.persist()) === true;
      } catch {
        return false;
      }
    },

    /** { kind, bytes, usage, quota, persisted } · bytes = lo que ocupan los datos de FitLife. */
    async estimate() {
      let bytes = 0;
      if (idb) for (const [k, v] of cache) bytes += utf8Bytes(k) + utf8Bytes(v);
      else if (kind === "localstorage") {
        const all = new Map([[STORAGE_KEY, safeGet(local, STORAGE_KEY)], ...localExtras(local)]);
        for (const [k, v] of all) if (typeof v === "string") bytes += utf8Bytes(k) + utf8Bytes(v);
      }
      let usage = null;
      let quota = null;
      let persisted = null;
      try {
        const e = await storageManager?.estimate?.();
        if (Number.isFinite(e?.usage)) usage = e.usage;
        if (Number.isFinite(e?.quota)) quota = e.quota;
      } catch {
        /* sin estimación */
      }
      try {
        // Sin la API no hay protección que pedir: se informa como «no».
        persisted = storageManager?.persisted ? (await storageManager.persisted()) === true : false;
      } catch {
        persisted = null;
      }
      facade.lastEstimate = { kind, bytes, usage, quota, persisted };
      return facade.lastEstimate;
    },

    /** Copia las preferencias de lectura para el script en línea de index.html. */
    mirrorUi(prefs) {
      if (!local || !persistent) return;
      try {
        const text = JSON.stringify(prefs || {});
        if (local.getItem(UI_KEY) !== text) local.setItem(UI_KEY, text);
      } catch {
        /* sin hueco: el arranque las aplica igualmente al cargar app.js */
      }
    },

    /** Datos de una versión antigua ya descargados o descartados. */
    dropForeign() {
      facade.foreign = null;
      if (idb && cache.has(FOREIGN_KEY)) facade.removeItem(FOREIGN_KEY);
    },

    /** Otra pestaña (o versión) tiene datos más nuevos. */
    markStale(reason = "other") {
      if (facade.stale) return;
      facade.stale = true;
      try {
        onStale?.(reason);
      } catch {
        /* el aviso es informativo */
      }
    },

    /** Encola escrituras directas en IndexedDB (migración al arrancar). */
    queue(writes) {
      for (const [k, v] of writes) pending.set(k, v);
      if (pending.size) schedule();
    },

    /** Rehace el espejo de localStorage sin cambiar la revisión. */
    refreshMirror() {
      const text = cache.get(STORAGE_KEY);
      if (idb && typeof text === "string") writeMirror(text);
    },

    close({ keepChannel = false } = {}) {
      if (timer) clearTimeout(timer);
      if (channel && channel.onmessage === onMessage) channel.onmessage = null;
      try {
        if (!keepChannel) channel?.close?.();
      } catch {
        /* ya cerrado */
      }
      target?.removeEventListener?.("storage", onStorage);
      target?.removeEventListener?.("pagehide", onHide);
      target?.document?.removeEventListener?.("visibilitychange", onVisibility);
      backend?.close?.();
    },
  };

  function checkFresh() {
    if (facade.stale) throw staleError();
    const s = readStamp(local);
    if (s && s.rev > rev) {
      facade.markStale("other-tab");
      throw staleError();
    }
  }
  function writeStamp() {
    if (!local) return;
    try {
      local.setItem(STAMP_KEY, JSON.stringify({ rev, mirror, len: mirrorLen }));
    } catch {
      /* el sello es pequeño; si no cabe, IndexedDB manda */
    }
  }
  function writeMirror(text) {
    if (!local) return;
    if (mirror === "off" && failedAt && text.length >= failedAt) return writeStamp();
    try {
      local.setItem(STORAGE_KEY, text);
      mirror = "full";
      mirrorLen = text.length;
      failedAt = 0;
    } catch {
      safeRemove(local, STORAGE_KEY);
      mirror = "off";
      mirrorLen = -1;
      failedAt = text.length;
    }
    writeStamp();
  }
  function announce(type) {
    try {
      channel?.postMessage({ type, rev, tab: tabId });
    } catch {
      /* canal cerrado */
    }
  }
  function firstSaved() {
    if (persistAsked) return;
    persistAsked = true;
    facade.persist().catch(() => {});
  }
  function report(error) {
    if (reported) return;
    reported = true;
    try {
      onError?.({ error, mirrored: mirror === "full" && mirrorLen >= 0 });
    } catch {
      /* el aviso es informativo */
    }
  }
  function schedule() {
    if (timer || writing) return;
    timer = setTimeout(() => {
      timer = null;
      commit();
    }, delayMs);
  }
  async function commit() {
    const done = waiters;
    waiters = [];
    if (!pending.size && !clearFirst) {
      done.forEach((r) => r(lastOk));
      return;
    }
    const batch = { clear: clearFirst, force: clearFirst, puts: pending, rev, baseRev: committedRev };
    pending = new Map();
    clearFirst = false;
    let ok = true;
    writing = Promise.resolve().then(() => backend.write(batch));
    try {
      await writing;
      committedRev = batch.rev;
      reported = false;
      firstSaved();
    } catch (error) {
      ok = false;
      if (error?.code === "stale") facade.markStale("other-tab");
      else {
        // Se reintentará con la próxima escritura o al pedir flush().
        for (const [k, v] of batch.puts) if (!pending.has(k)) pending.set(k, v);
        if (batch.clear) clearFirst = true;
        report(error);
      }
    }
    writing = null;
    lastOk = ok;
    done.forEach((r) => r(ok));
    if (waiters.length) commit();
    else if (ok && (pending.size || clearFirst)) schedule();
  }

  /* Avisos de otras pestañas: BroadcastChannel y, como reserva, el evento storage. */
  const known = () => (idb ? cache.get(STORAGE_KEY) ?? null : undefined);
  function onStorage(e) {
    if (e.storageArea && local && e.storageArea !== local) return;
    if (e.key === STAMP_KEY) {
      const s = readStamp({ getItem: () => e.newValue });
      if (s && s.rev > rev) facade.markStale("other-tab");
    } else if (e.key === STORAGE_KEY && e.newValue !== null) {
      // Una versión antigua no actualiza el sello: basta con que el texto cambie.
      const mine = known();
      if (mine === undefined ? e.newValue !== e.oldValue : e.newValue !== mine) facade.markStale("old-version");
    }
  }
  const onHide = () => idb && facade.flush();
  const onVisibility = () => target?.document?.visibilityState === "hidden" && onHide();
  function onMessage(e) {
    const m = e?.data;
    if (!m || m.tab === tabId || !Number.isFinite(m.rev)) return;
    if (m.rev > rev) facade.markStale(m.type === "wipe" ? "wipe" : "other-tab");
  }
  if (persistent) {
    if (channel) channel.onmessage = onMessage;
    target?.addEventListener?.("storage", onStorage);
    target?.addEventListener?.("pagehide", onHide);
    target?.document?.addEventListener?.("visibilitychange", onVisibility);
  }
  if (backend) backend.onversionchange = () => facade.markStale("version");
  return facade;
}

/* ------------------------------ apertura ------------------------------ */
function defaultLocal() {
  try {
    const s = globalThis.localStorage;
    s.getItem("fitlife.probe");
    return s;
  } catch {
    return null;
  }
}
function defaultChannel() {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL_NAME) : null;
  } catch {
    return null;
  }
}
function withTimeout(promise, ms) {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  let id;
  return Promise.race([
    promise.finally(() => clearTimeout(id)),
    new Promise((_, reject) => {
      id = setTimeout(() => reject(Object.assign(new Error("indexeddb no responde"), { code: "timeout" })), ms);
    }),
  ]);
}

/**
 * Abre el almacenamiento y devuelve la fachada (nunca rechaza). Opciones
 * inyectables para pruebas: backend, indexedDB, local, channel, storageManager,
 * target, timeoutMs, delayMs, onError({error, mirrored}), onStale(reason).
 */
export async function openStorage(options = {}) {
  const {
    indexedDB: factory = globalThis.indexedDB,
    local = defaultLocal(),
    channel = defaultChannel(),
    storageManager = globalThis.navigator?.storage ?? null,
    target = typeof window !== "undefined" ? window : null,
    timeoutMs = 3000,
    delayMs = 25,
    onError = null,
    onStale = null,
  } = options;
  const backend = "backend" in options ? options.backend : factory ? idbBackend(factory) : null;
  // Un fallo durante la migración del arranque no se anuncia: se sigue con localStorage.
  let booting = true;
  const reportError = (info) => !booting && onError?.(info);
  const common = { local, channel, storageManager, target, delayMs, onError: reportError, onStale };
  const lsStamp = readStamp(local);
  const lsText = safeGet(local, STORAGE_KEY);

  let idb = null;
  let failure = null;
  if (backend) {
    try {
      idb = await withTimeout(
        Promise.resolve().then(() => backend.open()).then(() => backend.readAll()),
        timeoutMs,
      );
    } catch (error) {
      failure = error;
      backend.abandon?.();
    }
  }
  const fallback = (problem) => {
    // Los datos solo están en IndexedDB (no cabían en localStorage): no se arranca vacío.
    if (lsStamp?.mirror === "off" && lsText === null)
      return createFacade({ kind: "unavailable", problem: "idb", ...common });
    if (local) return createFacade({ kind: "localstorage", rev: lsStamp?.rev || 0, problem, ...common });
    return createFacade({ kind: "memory", problem, ...common });
  };
  if (!idb) {
    booting = false;
    return fallback(failure ? "idb" : "");
  }

  const plan = reconcile({ idb, lsText, lsStamp, lsExtras: localExtras(local) });
  const facade = createFacade({
    kind: "indexeddb",
    backend,
    entries: plan.entries,
    rev: plan.rev,
    committedRev: plan.idbRev,
    mirror: plan.mirror,
    mirrorLen: plan.mirror === "full" && lsText !== null && !plan.removeLocal.includes(STORAGE_KEY) ? lsText.length : -1,
    ...common,
  });
  facade.foreign = plan.entries.get(FOREIGN_KEY) ?? null;
  if (plan.writes.size) {
    facade.queue(plan.writes);
    if (!(await facade.flush())) {
      // IndexedDB abre pero no deja escribir: se sigue como antes, con localStorage.
      facade.close({ keepChannel: true });
      booting = false;
      return fallback("idb");
    }
  }
  booting = false;
  for (const k of plan.removeLocal) safeRemove(local, k);
  if (plan.writeMirror || plan.how === "migrated" || plan.how === "deleted" || plan.writes.size) {
    if (plan.how === "deleted") safeRemove(local, STORAGE_KEY);
    facade.refreshMirror();
  }
  return facade;
}

/* ------------------------- resumen para «Mi perfil» ------------------------- */
const PLACE = {
  indexeddb: "Guardado en este dispositivo",
  localstorage: "Guardado en este navegador (modo básico)",
  unavailable: "No se pudo abrir la base de datos de este dispositivo",
  memory: "Este navegador no permite guardar datos",
};
/**
 * Línea de estado del almacenamiento: { line, detail, pct, advice }.
 * `pct` es la proporción para la barra (con un mínimo visible si hay algo).
 */
export function storageSummary(info = {}) {
  const { kind = "memory", bytes = null, usage = null, quota = null, persisted = null } = info || {};
  const place = PLACE[kind] || PLACE.memory;
  const known = Number.isFinite(bytes);
  const guard = persisted === null ? "comprobando…" : persisted ? "sí" : "no";
  const saves = kind === "indexeddb" || kind === "localstorage";
  const line = saves ? `${place} · ${known ? formatBytes(bytes) : "calculando…"} · protegido contra borrado automático: ${guard}` : place;
  let pct = 0;
  let detail = "";
  if (kind === "localstorage" && known) {
    pct = bytes / LOCAL_QUOTA;
    detail = `Tus datos ocupan ${formatBytes(bytes)} de unos 5 MB disponibles en este modo.`;
  } else if (kind === "indexeddb" && Number.isFinite(quota) && quota > 0 && Number.isFinite(usage) && usage >= 0) {
    pct = usage / quota;
    detail = `FitLife ocupa ${formatBytes(usage)} en total (datos y app sin conexión) de ${formatBytes(quota)} disponibles.`;
  } else if (kind === "unavailable") detail = "Tus datos siguen guardados. Recarga la página para volver a abrirlos.";
  else if (kind === "memory") detail = "Lo que registres se perderá al cerrar. Exporta una copia para conservarlo.";
  pct = Math.min(1, Math.max(0, Number.isFinite(pct) ? pct : 0));
  if (pct > 0 && pct < 0.015) pct = 0.015;
  const advice =
    saves && persisted === false
      ? "Si el dispositivo se queda sin espacio, el navegador podría borrar tus datos. Exporta una copia de vez en cuando (en iPhone, abre FitLife desde la pantalla de inicio)."
      : "";
  return { line, detail, pct, advice };
}
