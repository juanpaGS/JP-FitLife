// Alimentación (interfaz): fallos de guardado, validación de gramos, macros manuales, terminología,
// título único y escape del HTML con datos hostiles en todas las vistas. Se usa la raíz simulada de
// tests/helpers/nutrition-dom.mjs (mount() pinta una pasada sin navegador).
import test from "node:test";
import assert from "node:assert/strict";
import { __test as T, mount, isValidNutritionState } from "../nutrition.js";
import { fakeRoot, stubCtx } from "./helpers/nutrition-dom.mjs";

const DAY = "2026-03-04";
const VIEWS = ["today", "log", "week", "foods", "targets", "supplements"];

// FormData no admite objetos que no sean formularios reales: se sustituye por un lector mínimo.
class StubFormData {
  constructor(form) { this.values = (form && form.values) || {}; }
  get(name) { return Object.prototype.hasOwnProperty.call(this.values, name) ? this.values[name] : null; }
  getAll(name) { const value = this.values[name]; return value === undefined || value === null ? [] : [].concat(value); }
}

function withStubFormData(fn) {
  const real = globalThis.FormData;
  globalThis.FormData = StubFormData;
  try { return fn(); } finally { globalThis.FormData = real; }
}

function makeForm(kind, values) {
  return {
    tagName: "FORM",
    values,
    getAttribute: (name) => (name === "data-form" ? kind : null),
    querySelector: (selector) => {
      const name = (/\[name="([^"]+)"\]/.exec(selector) || [])[1];
      return name && Object.prototype.hasOwnProperty.call(values, name) ? { value: values[name], focus() {}, setAttribute() {}, removeAttribute() {} } : null;
    },
    querySelectorAll: () => [],
    closest: () => null,
  };
}

function submit(root, kind, values) {
  root.fire("submit", { target: makeForm(kind, values), preventDefault() {} });
}

function freshNs(extra) {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  return Object.assign(ns, extra || {});
}

function setup(extra, ctxExtra) {
  const ns = freshNs(extra);
  const root = fakeRoot();
  const ctx = stubCtx(ns, ctxExtra);
  mount(root, ctx);
  return { ns, root, ctx };
}

const textOf = (html) => html.replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ");

const arrozEntry = () => ({ id: "e1", foodId: "arroz", name: "Arroz blanco cocido", grams: 150, meal: "comida", per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }, source: "manual", createdAt: "2026-03-04T10:00:00.000Z" });

// ---------------------------------------------------------------------------------------------------
// A4: un guardado fallido no puede mostrarse como éxito

test("A4: si ctx.save falla (false o excepción) no hay mensaje de éxito y sí un aviso role=alert", () => {
  for (const failing of [() => false, () => { throw new Error("cuota"); }]) {
    const { root, ns } = setup({}, { save: failing });
    root.click({ "data-action": "nav", "data-view": "log" });
    withStubFormData(() => submit(root, "log-add", { foodId: "arroz", grams: "150" }));
    const html = root.innerHTML;
    assert.equal(ns.log[DAY].length, 1, "el dato queda en pantalla aunque no se guarde");
    assert.match(html, /role="alert"[^>]*><span><strong>No se ha guardado\./);
    assert.ok(!html.includes("Añadido al registro"), "no debe confirmar un guardado que no ocurrió");
  }
});

test("A4: con guardado correcto se confirma y no aparece el aviso de error", () => {
  const { root, ctx } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  withStubFormData(() => submit(root, "log-add", { foodId: "arroz", grams: "150" }));
  const html = root.innerHTML;
  assert.ok(html.includes("Añadido al registro: Arroz blanco cocido, 150 g."));
  assert.ok(!html.includes("No se ha guardado."));
  assert.ok(ctx.saves >= 1);
});

test("A4: al borrar y deshacer con el guardado roto tampoco se confirma nada", () => {
  const { root, ns } = setup({ log: { [DAY]: [arrozEntry()] } }, { save: () => false });
  root.click({ "data-action": "nav", "data-view": "log" });
  root.click({ "data-action": "log-delete", "data-entry-id": "e1", "data-date": DAY });
  assert.equal((ns.log[DAY] || []).length, 0);
  assert.ok(!root.innerHTML.includes("Entrada eliminada"));
  assert.match(root.innerHTML, /No se ha guardado\./);
});

test("A4: tras borrar con guardado correcto, «Deshacer» recupera la entrada", () => {
  const { root, ns } = setup({ log: { [DAY]: [arrozEntry()] } });
  root.click({ "data-action": "nav", "data-view": "log" });
  root.click({ "data-action": "log-delete", "data-entry-id": "e1", "data-date": DAY });
  assert.equal((ns.log[DAY] || []).length, 0);
  assert.ok(root.innerHTML.includes("Entrada eliminada: Arroz blanco cocido."));
  assert.ok(root.innerHTML.includes("data-action=\"undo\""));
  root.click({ "data-action": "undo" });
  assert.equal(ns.log[DAY].length, 1);
  assert.equal(ns.log[DAY][0].id, "e1");
});

// ---------------------------------------------------------------------------------------------------
// B6: gramos del registro (1 a 5000 g) con mensaje visible y sin tocar el valor guardado

function gramsControl(value) {
  const attrs = { "data-action": "log-grams", "data-entry-id": "e1", "data-date": DAY };
  const error = { id: "row-error-e1", textContent: "", hidden: true };
  const li = { querySelector: (selector) => (selector === ".nutri-row-error" ? error : null) };
  const control = {
    tagName: "INPUT",
    value,
    attrs,
    error,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
    setAttribute(name, val) { this.attrs[name] = val; },
    removeAttribute(name) { delete this.attrs[name]; },
    closest(selector) { return selector === "[data-action]" ? this : selector === "li" ? li : null; },
  };
  return control;
}

test("B6: gramos fuera de 1–5000 g (o no numéricos) muestran el error y conservan el valor guardado", () => {
  for (const bad of ["0", "-5", "5001", "abc", "", "1e9"]) {
    const { root, ns } = setup({ log: { [DAY]: [arrozEntry()] } });
    const control = gramsControl(bad);
    root.fire("change", { target: control });
    assert.equal(ns.log[DAY][0].grams, 150, `«${bad}» no debe cambiar los gramos`);
    assert.equal(control.error.hidden, false, `«${bad}» debe mostrar el error`);
    assert.match(control.error.textContent, /entre 1 y 5\.?000 g/, `«${bad}»: ${control.error.textContent}`);
    assert.match(control.error.textContent, /Se mantiene 150 g/);
    assert.equal(control.attrs["aria-invalid"], "true");
    assert.equal(control.attrs["aria-describedby"], "row-error-e1");
  }
});

test("B6: una cantidad válida se guarda con un decimal y retira el error", () => {
  const { root, ns, ctx } = setup({ log: { [DAY]: [arrozEntry()] } });
  const control = gramsControl("0");
  root.fire("change", { target: control });
  assert.equal(control.error.hidden, false);
  control.value = "250.04";
  root.fire("change", { target: control });
  assert.equal(ns.log[DAY][0].grams, 250);
  assert.equal(control.error.hidden, true);
  assert.equal(control.error.textContent, "");
  assert.equal(control.attrs["aria-invalid"], undefined);
  assert.equal(control.value, "250");
  assert.ok(ctx.saves >= 1);
});

test("B6: los límites 1 y 5000 g son válidos", () => {
  for (const edge of ["1", "5000"]) {
    const { root, ns } = setup({ log: { [DAY]: [arrozEntry()] } });
    const control = gramsControl(edge);
    root.fire("change", { target: control });
    assert.equal(ns.log[DAY][0].grams, Number(edge));
    assert.equal(control.error.hidden, true);
  }
});

test("B6: el formulario de alta rechaza gramos inválidos sin añadir nada", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  for (const bad of ["0", "5001", "-1", "x"]) {
    withStubFormData(() => submit(root, "log-add", { foodId: "arroz", grams: bad }));
    assert.equal(Object.keys(ns.log).length, 0, `«${bad}» no debe registrar nada`);
  }
});

// ---------------------------------------------------------------------------------------------------
// M12: macros manuales que no cuadran con las kcal

test("M12: macroKcalGap avisa solo si la diferencia supera el 5 % y hay datos completos", () => {
  const ok = T.macroKcalGap({ kcal: 2000, protein: 150, carbs: 200, fat: 60 }); // 600 + 800 + 540 = 1940
  assert.equal(ok.macroKcal, 1940);
  assert.equal(ok.mismatch, false);
  const bad = T.macroKcalGap({ kcal: 2500, protein: 150, carbs: 200, fat: 60 });
  assert.equal(bad.mismatch, true);
  assert.equal(bad.diff, 1940 - 2500);
  assert.ok(bad.pct > 5);
  assert.equal(T.macroKcalGap({ kcal: 2000, protein: 0, carbs: 200, fat: 60 }).mismatch, false, "faltan macros: sin aviso");
  assert.equal(T.macroKcalGap({ kcal: 0, protein: 100, carbs: 100, fat: 50 }).mismatch, false, "sin kcal: sin aviso");
  assert.equal(T.macroKcalGap(null).mismatch, false);
  assert.equal(T.macroKcalGap({ kcal: "x", protein: NaN, carbs: Infinity, fat: -1 }).mismatch, false);
  // Justo en el límite del 5 % no avisa.
  assert.equal(T.macroKcalGap({ kcal: 2000, protein: 100, carbs: 150, fat: 111.11 }).mismatch, false);
});

test("M12: guardar objetivos manuales que no cuadran avisa y explica; si cuadran, no", () => {
  const mismatch = setup();
  mismatch.root.click({ "data-action": "nav", "data-view": "targets" });
  withStubFormData(() => submit(mismatch.root, "targets", { weight: "78", goal: "mantener", targetMode: "manual", targetKcal: "3500", targetProtein: "150", targetCarbs: "200", targetFat: "60" }));
  assert.equal(mismatch.ns.prefs.targetMode, "manual");
  assert.equal(mismatch.ns.prefs.manualTargets.kcal, 3500, "se respeta lo que escribió la persona");
  const warned = mismatch.root.innerHTML;
  assert.match(warned, /nutri-notice-warning/);
  assert.match(warned, /Los macros suman 1940 kcal/);
  assert.match(warned, /Las calorías y los macros no cuadran/, "el aviso también queda junto al formulario");

  const fine = setup();
  fine.root.click({ "data-action": "nav", "data-view": "targets" });
  withStubFormData(() => submit(fine.root, "targets", { weight: "78", goal: "mantener", targetMode: "manual", targetKcal: "1940", targetProtein: "150", targetCarbs: "200", targetFat: "60" }));
  assert.ok(fine.root.innerHTML.includes("Objetivos guardados."));
  assert.ok(!/no cuadran/.test(fine.root.innerHTML));
});

test("M12: el modo manual exige los cuatro valores y enfoca el que falta", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "targets" });
  withStubFormData(() => submit(root, "targets", { weight: "78", goal: "mantener", targetMode: "manual", targetKcal: "2500", targetProtein: "150", targetCarbs: "", targetFat: "60" }));
  assert.equal(ns.prefs.targetMode, "auto", "no se guarda un modo manual incompleto");
});

// ---------------------------------------------------------------------------------------------------
// M1 y terminología

test("M1: cada vista tiene un único h2 (el título) y la cabecera no repite la fecha", () => {
  const { root } = setup({ log: { [DAY]: [arrozEntry()] } });
  for (const view of VIEWS) {
    root.click({ "data-action": "nav", "data-view": view });
    const html = root.innerHTML;
    assert.equal((html.match(/<h2[\s>]/g) || []).length, 1, `${view}: un solo h2`);
    assert.match(html, /<h2 id="nutri-title" tabindex="-1">/);
    const head = html.slice(html.indexOf("data-part=\"head\""), html.indexOf("data-part=\"nav\""));
    assert.ok(!/2026|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre/i.test(head), `${view}: la cabecera no lleva fecha`);
  }
});

test("terminología: «Alimentación», «hidratos» y «grasas»; sin «Nutrición» ni restos en inglés", () => {
  const { root } = setup({ log: { [DAY]: [arrozEntry()] } });
  for (const view of VIEWS) {
    root.click({ "data-action": "nav", "data-view": view });
    const html = root.innerHTML;
    const text = textOf(html);
    assert.ok(!/nutrici[oó]n/i.test(text), `${view}: aparece «Nutrición»`);
    assert.ok(!/\b(carbs|carbohydrates?|fats?|protein|snack|breakfast|lunch|dinner|serving|portion|daily|weekly)\b/i.test(text.replace(/Open Food Facts/g, "")), `${view}: texto en inglés`);
    assert.ok(!/\bcarbohidratos\b/i.test(text), `${view}: usa «hidratos»`);
    assert.ok(/aria-label="Secciones de alimentación"/.test(html), `${view}: la navegación se llama «alimentación»`);
  }
  root.click({ "data-action": "nav", "data-view": "today" });
  const today = textOf(root.innerHTML);
  assert.match(today, /Hidratos/);
  assert.match(today, /Grasas/);
});

test("terminología: el asistente de configuración también usa «alimentación»", () => {
  const ns = T.createNutritionState();
  const root = fakeRoot();
  mount(root, stubCtx(ns));
  const html = root.innerHTML;
  assert.match(html, /Configura tu alimentación/);
  assert.ok(!/nutrici[oó]n/i.test(textOf(html)));
  assert.equal((html.match(/<h2[\s>]/g) || []).length, 1);
});

// ---------------------------------------------------------------------------------------------------
// Escape del HTML con datos hostiles (nombres, marcas, notas, alergias, suplementos, OFF) en cada vista

const HOSTILE = "<img src=x onerror=alert(1)>\"'><script>alert(2)</script>";
const HOSTILE_ATTR = "x\" onfocus=\"alert(3)\" autofocus=\"";

function hostileState() {
  const ns = freshNs();
  ns.prefs.customAllergies = HOSTILE;
  ns.prefs.supplements = [
    { id: "custom-1", name: HOSTILE, enabled: true, dose: HOSTILE_ATTR, notes: HOSTILE },
    { id: "creatina", name: "Creatina monohidrato", enabled: true, dose: HOSTILE_ATTR, notes: HOSTILE },
  ];
  ns.customFoods = [{
    id: "custom-1", name: HOSTILE, brand: HOSTILE_ATTR, group: "otros", role: "protein", kind: "unknown",
    kcal: 300, protein: 20, carbs: 20, fat: 10, allergens: ["soja"], traces: ["frutos-secos"], slots: ["merienda"],
    base: 50, min: 20, max: 100, tags: [], prepMin: 0, noCook: true, ingredients: HOSTILE, notes: HOSTILE,
    barcode: "8412345678905", source: "openfoodfacts", dietOk: false,
  }];
  ns.favorites = ["custom-1", "pollo"];
  ns.log = { [DAY]: [
    { id: "h1", foodId: "custom-1", name: HOSTILE, grams: 80, meal: "merienda", per100: { kcal: 300, protein: 20, carbs: 20, fat: 10 }, source: "manual", createdAt: "2026-03-04T10:00:00.000Z" },
    { id: "h2", foodId: "", name: HOSTILE_ATTR, meal: "cena", kcal: 400, protein: 10, carbs: 40, fat: 10, source: "free", createdAt: "2026-03-04T11:00:00.000Z" },
  ] };
  return ns;
}

const ACTIVE_HTML = [
  /<img[\s>]/i,
  /<script[\s>]/i,
  /<[^>]+\son\w+\s*=\s*["']/i,
  /\sonfocus=["']alert/i,
];

function assertSafe(html, label) {
  for (const pattern of ACTIVE_HTML) assert.ok(!pattern.test(html), `${label}: HTML activo (${pattern}) en ${(html.match(pattern) || [""])[0]}`);
}

test("el estado hostil es válido para el validador (solo texto)", () => {
  assert.equal(isValidNutritionState(hostileState()), true);
});

test("escape: ninguna vista deja HTML activo con nombres, marcas, notas y alergias hostiles", () => {
  const ns = hostileState();
  const root = fakeRoot();
  mount(root, stubCtx(ns));
  let seen = 0;
  for (const view of VIEWS) {
    root.click({ "data-action": "nav", "data-view": view });
    const html = root.innerHTML;
    assertSafe(html, view);
    if (html.includes("&lt;img src=x")) seen += 1;
  }
  assert.ok(seen >= 3, "el texto hostil se muestra escapado en varias vistas (registro, alimentos, suplementos…)");
});

test("escape: el asistente de configuración, los avisos y las confirmaciones tampoco lo permiten", () => {
  const ns = hostileState();
  ns.onboarded = false;
  const root = fakeRoot();
  mount(root, stubCtx(ns));
  assertSafe(root.innerHTML, "configuración");

  const done = hostileState();
  const live = fakeRoot();
  mount(live, stubCtx(done));
  live.click({ "data-action": "nav", "data-view": "foods" });
  live.click({ "data-action": "delete-custom", "data-food-id": "custom-1" });
  assertSafe(live.innerHTML, "confirmación de borrado");
  assert.match(live.innerHTML, /nutri-confirm/);
  live.click({ "data-action": "nav", "data-view": "log" });
  live.click({ "data-action": "log-delete", "data-entry-id": "h1", "data-date": DAY });
  assertSafe(live.innerHTML, "aviso de borrado");
  assert.match(live.innerHTML, /Entrada eliminada: &lt;img/);
});

test("escape: un producto de Open Food Facts con HTML se muestra como texto en el formulario de guardado", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    json: async () => ({ status: 1, product: { product_name: HOSTILE, brands: HOSTILE_ATTR, nutriments: { "energy-kcal_100g": 250, proteins_100g: 8, carbohydrates_100g: 30, fat_100g: 9 }, ingredients_text: HOSTILE } }),
  });
  try {
    const { root } = setup();
    root.click({ "data-action": "nav", "data-view": "foods" });
    withStubFormData(() => submit(root, "barcode-search", { barcode: "8412345678905" }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assertSafe(root.innerHTML, "producto OFF");
    assert.ok(root.innerHTML.includes("&lt;img src=x"));
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------------------------------------------------------------------------------------------------
// Favoritos y recientes desde la interfaz

test("favoritos: la estrella se marca, aparece en el registro y se quita sin duplicar", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "foods" });
  root.click({ "data-action": "toggle-fav", "data-food-id": "pollo" });
  assert.deepEqual(ns.favorites, ["pollo"]);
  assert.match(root.innerHTML, /data-action="toggle-fav" data-food-id="pollo"[^>]*aria-pressed="true"/);
  root.click({ "data-action": "nav", "data-view": "log" });
  assert.match(root.innerHTML, /data-action="quick-add"/);
  root.click({ "data-action": "nav", "data-view": "foods" });
  root.click({ "data-action": "toggle-fav", "data-food-id": "pollo" });
  assert.deepEqual(ns.favorites, []);
  root.click({ "data-action": "toggle-fav", "data-food-id": "no-existe" });
  assert.deepEqual(ns.favorites, [], "un alimento desconocido no se añade");
});

test("favoritos: un fallo al guardar no impide actualizar la estrella pero no se anuncia como hecho", () => {
  const { root, ns } = setup({}, { save: () => false });
  root.click({ "data-action": "nav", "data-view": "foods" });
  root.click({ "data-action": "toggle-fav", "data-food-id": "pollo" });
  assert.deepEqual(ns.favorites, ["pollo"]);
  assert.match(root.innerHTML, /No se ha guardado\./);
});

test("registro rápido: añadir un favorito crea la entrada con la ración habitual", () => {
  const { root, ns } = setup({ favorites: ["pollo"] });
  root.click({ "data-action": "nav", "data-view": "log" });
  const match = root.innerHTML.match(/data-action="quick-add"[^>]*data-key="([^"]+)"|data-key="([^"]+)"[^>]*data-action="quick-add"/);
  assert.ok(match, "hay un botón de añadido rápido");
  root.click({ "data-action": "quick-add", "data-key": match[1] || match[2] });
  assert.equal(ns.log[DAY].length, 1);
  assert.equal(ns.log[DAY][0].foodId, "pollo");
});

// ---------------------------------------------------------------------------------------------------
// Estructura accesible mínima

test("accesibilidad: avisos con role, región viva persistente y tablas con región enfocable", () => {
  const { root } = setup({ log: { [DAY]: [arrozEntry()] } });
  assert.match(root.innerHTML, /class="nutri-live" role="status" aria-live="polite"/);
  root.click({ "data-action": "nav", "data-view": "week" });
  assert.match(root.innerHTML, /class="nutri-table-wrap" role="region" aria-label="[^"]+" tabindex="0"/);
  root.click({ "data-action": "nav", "data-view": "targets" });
  assert.match(root.innerHTML, /class="nutri-table-wrap" role="region" aria-label="[^"]+" tabindex="0"/);
  assert.match(root.innerHTML, /data-region="targetwarn"[^>]*aria-live="polite"/);
});

test("accesibilidad: los enlaces a fuentes se abren en pestaña nueva y lo anuncian", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "foods" });
  const links = root.innerHTML.match(/<a class="nutri-src"[^>]*>/g) || [];
  assert.ok(links.length >= 2);
  for (const link of links) assert.match(link, /target="_blank" rel="noopener noreferrer"/);
  assert.match(root.innerHTML, /\(se abre en una pestaña nueva\)/);
});
