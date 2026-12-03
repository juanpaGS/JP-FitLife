// Alimentación (interfaz) de las novedades de comodidad diaria: «Compra», «Escribe lo que has comido»
// y el botón del escáner. Se usa la raíz simulada de tests/helpers/nutrition-dom.mjs (sin navegador).
import test from "node:test";
import assert from "node:assert/strict";
import { __test as T, mount, isValidNutritionState } from "../nutrition.js";
import { fakeRoot, stubCtx } from "./helpers/nutrition-dom.mjs";

const DAY = "2026-03-04";
const WEEK = "2026-03-02";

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
  withStubFormData(() => root.fire("submit", { target: makeForm(kind, values), preventDefault() {} }));
}

function setup(extra, ctxExtra) {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  Object.assign(ns, extra || {});
  const root = fakeRoot();
  const ctx = stubCtx(ns, ctxExtra);
  mount(root, ctx);
  return { ns, root, ctx };
}

const textOf = (html) => html.replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ");
const ids = (html) => Array.from(html.matchAll(/data-action="shop-toggle" data-food-id="([^"]+)"/g), (m) => m[1]);

// Control con lo mínimo que usan los manejadores de errores por fila.
const control = (root, tag, attrs, value) => root.element(tag, attrs, { value, setAttribute() {}, removeAttribute() {} });

function toggle(root, id, checked) {
  root.fire("change", { target: root.element("input", { "data-action": "shop-toggle", "data-food-id": id }, { type: "checkbox", checked }) });
}

const HOSTILE = "<img src=x onerror=alert(1)>\"'><script>alert(2)</script>";
const ACTIVE_HTML = [/<img[\s>]/i, /<script[\s>]/i, /<[^>]+\son\w+\s*=\s*["']/i];
function assertSafe(html, label) {
  for (const pattern of ACTIVE_HTML) assert.ok(!pattern.test(html), `${label}: HTML activo (${pattern})`);
}

// --- Compra ---------------------------------------------------------------------------------------

test("Compra: está en la navegación entre «Semana» y «Alimentos»", () => {
  const { root } = setup();
  const html = root.innerHTML;
  const nav = html.slice(html.indexOf("data-part=\"nav\""));
  const order = ["Semana", "Compra", "Alimentos"].map((label) => nav.indexOf(">" + label + "<"));
  assert.ok(order.every((i) => i > 0), "las tres pestañas existen");
  assert.ok(order[0] < order[1] && order[1] < order[2], "Compra va tras Semana");
  assert.match(nav, /data-view="shopping"/);
});

test("Compra: un solo h2, título de la lista, casillas reales y textos en español", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "shopping" });
  const html = root.innerHTML;
  assert.equal((html.match(/<h2[\s>]/g) || []).length, 1);
  assert.match(html, /<h2 id="nutri-title" tabindex="-1">/);
  assert.match(html, /id="nutri-shop-title"[^>]*>Lista de la compra</);
  assert.match(html, /Semana del 2 al 8 de marzo \(esta semana\)/);
  const list = ids(html);
  assert.ok(list.length >= 6, "hay productos de toda la semana");
  assert.equal(new Set(list).size, list.length, "sin productos repetidos");
  assert.match(html, /<input[^>]*type="checkbox"[^>]*data-action="shop-toggle"|<input[^>]*data-action="shop-toggle"[^>]*type="checkbox"/);
  assert.match(html, /role="group"/, "cada sección es un grupo");
  assert.match(html, /data-action="shop-share"[^>]*>Compartir lista</);
  assert.match(html, /data-action="shop-copy"[^>]*>Copiar</);
  assert.match(html, /0 de \d+ productos comprados/);
  const text = textOf(html);
  assert.ok(!/nutrici[oó]n/i.test(text));
  assert.ok(!/\b(shopping|list|carbs|fats?|protein|serving|portion|weekly)\b/i.test(text.replace(/Open Food Facts/g, "")), "sin restos en inglés");
});

test("Compra: marcar y desmarcar guarda por semana en state.nutrition.shopping", () => {
  const { root, ns, ctx } = setup();
  root.click({ "data-action": "nav", "data-view": "shopping" });
  const [first, second] = ids(root.innerHTML);
  const saves = ctx.saves;
  toggle(root, first, true);
  assert.deepEqual(ns.shopping.weeks[WEEK].checked, [first]);
  assert.ok(ctx.saves > saves, "se guarda");
  assert.match(root.innerHTML, new RegExp(`data-food-id="${first}"[^>]*checked|checked[^>]*data-food-id="${first}"`));
  toggle(root, second, true);
  assert.deepEqual(ns.shopping.weeks[WEEK].checked.slice().sort(), [first, second].sort());
  toggle(root, first, false);
  assert.deepEqual(ns.shopping.weeks[WEEK].checked, [second]);
  assert.equal(isValidNutritionState(ns), true, "el estado sigue siendo válido");
  // Un id que no está en la lista no se guarda.
  toggle(root, "no-existe", true);
  assert.deepEqual(ns.shopping.weeks[WEEK].checked, [second]);
});

test("Compra: marcar todo deja la lista y cada sección completas", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "shopping" });
  const all = ids(root.innerHTML);
  for (const id of all) toggle(root, id, true);
  assert.equal(ns.shopping.weeks[WEEK].checked.length, all.length);
  const html = root.innerHTML;
  assert.match(html, /nutri-shop-summary is-complete/);
  assert.match(html, /Todo comprado: (\d+) de \1/);
  assert.match(html, /data-pct="1"/, "el anillo llega al 100 %");
  assert.ok(!/data-shop-badge>\d+ de \d+</.test(html), "todas las secciones completas");
});

test("Compra: cambiar de semana muestra otra lista con sus propias casillas", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "shopping" });
  toggle(root, ids(root.innerHTML)[0], true);
  root.click({ "data-action": "shop-week", "data-by": "1" });
  let html = root.innerHTML;
  assert.match(html, /Semana del 9 al 15 de marzo\./);
  assert.ok(!/ checked/.test(html.slice(html.indexOf("nutri-shop-groups"))), "la semana siguiente empieza sin marcar");
  assert.match(html, /data-action="shop-week" data-by="0"(?![^>]*disabled)/, "«Esta semana» se puede pulsar");
  root.click({ "data-action": "shop-week", "data-by": "0" });
  html = root.innerHTML;
  assert.match(html, /\(esta semana\)/);
  assert.equal(ns.shopping.weeks[WEEK].checked.length, 1, "lo marcado se conserva");
});

test("Compra: la navegación de semanas tiene un límite", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "shopping" });
  for (let i = 0; i < 20; i++) root.click({ "data-action": "shop-week", "data-by": "1" });
  assert.match(root.innerHTML, /data-by="1"[^>]*disabled/, "«Siguiente» se desactiva en el límite");
});

test("Compra: sin propuestas posibles se ve el estado vacío con salida a preferencias", () => {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  ns.prefs.availability = [];
  ns.prefs.avoidFoodIds = T.allFoods(ns).map((f) => f.id);
  const root = fakeRoot();
  mount(root, stubCtx(ns));
  root.click({ "data-action": "nav", "data-view": "shopping" });
  const html = root.innerHTML;
  assert.match(html, /No hay lista para esta semana/);
  assert.match(html, /data-action="edit-prefs"/);
  assert.ok(!/shop-toggle/.test(html));
});

test("Compra: los datos antiguos sin «shopping» siguen funcionando", () => {
  const ns = T.createNutritionState();
  ns.onboarded = true;
  delete ns.shopping;
  assert.equal(isValidNutritionState(ns), true);
  const root = fakeRoot();
  const ctx = stubCtx(ns);
  mount(root, ctx);
  root.click({ "data-action": "nav", "data-view": "shopping" });
  assert.match(root.innerHTML, /Lista de la compra/);
  assert.deepEqual(ctx.state.nutrition.shopping.weeks, {});
});

// --- Comida escrita -------------------------------------------------------------------------------

test("Registro: la tarjeta «Escribe lo que has comido» tiene campo, comida y botón", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  const html = root.innerHTML;
  assert.match(html, /Escribe lo que has comido/);
  assert.match(html, /<form[^>]*data-form="food-text"/);
  assert.match(html, /<label[^>]*for="nutri-text"/);
  assert.match(html, /<textarea[^>]*id="nutri-text"[^>]*maxlength="600"/);
  assert.match(html, /<select[^>]*id="nutri-text-meal"/);
  assert.match(html, />Revisar alimentos</);
});

test("Registro: el texto se revisa en una vista previa y se añade con origen «text»", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "2 huevos y una tostada con aceite", meal: "desayuno" });
  let html = root.innerHTML;
  assert.match(html, /id="nutri-text-preview-title"/);
  assert.match(html, />Añadir 3 alimentos</);
  assert.match(html, /id="nutri-text-t0-grams"[^>]*value="100"/, "2 huevos = 2 × 50 g");
  assert.match(html, /kcal/);
  assert.equal((ns.log[DAY] || []).length, 0, "la vista previa no añade nada todavía");
  root.click({ "data-action": "text-add" });
  const entries = ns.log[DAY];
  assert.equal(entries.length, 3);
  assert.ok(entries.every((e) => e.source === "text" && e.meal === "desayuno"));
  assert.deepEqual(entries.map((e) => e.foodId), ["huevo", "pan", "aceite"]);
  assert.equal(isValidNutritionState(ns), true);
  html = root.innerHTML;
  assert.ok(!/id="nutri-text-preview-title"/.test(html), "la vista previa se cierra");
  assert.match(html, /Añadidos al registro/);
});

test("Registro: cambiar gramos y alimento en la vista previa", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "arroz con pollo", meal: "comida" });
  root.fire("change", { target: control(root, "input", { "data-action": "text-grams", "data-key": "t1" }, "180") });
  assert.match(root.innerHTML, /id="nutri-text-t1-grams"[^>]*value="180"/);
  root.fire("change", { target: control(root, "input", { "data-action": "text-grams", "data-key": "t1" }, "9000") });
  root.fire("change", { target: control(root, "select", { "data-action": "text-food", "data-key": "t0" }, "pasta") });
  root.click({ "data-action": "text-add" });
  const entries = ns.log[DAY];
  assert.deepEqual(entries.map((e) => [e.foodId, e.grams]), [["pasta", entries[0].grams], ["pollo", 180]], "9000 g no se acepta");
});

test("Registro: lo no reconocido se marca y puede pasar a comida libre o quitarse", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "un plátano, xyzzy y croqueta de pulpo rara", meal: "merienda" });
  let html = root.innerHTML;
  assert.match(html, /No reconocido/);
  assert.match(html, /data-action="text-free"/);
  const unknownKey = (/data-action="text-free" data-key="([^"]+)"/.exec(html) || [])[1];
  assert.ok(unknownKey);
  root.click({ "data-action": "text-free", "data-key": unknownKey });
  html = root.innerHTML;
  assert.match(html, /<details[^>]*data-key="free"[^>]*open/, "se abre «Comida libre»");
  assert.match(html, /id="free-name"[^>]*value="Xyzzy"/, "con el nombre ya escrito");
  const left = (/data-action="text-remove" data-key="([^"]+)"/g);
  const keys = Array.from(html.matchAll(left), (m) => m[1]);
  for (const key of keys) if (key !== "t0") root.click({ "data-action": "text-remove", "data-key": key });
  root.click({ "data-action": "text-add" });
  assert.deepEqual(ns.log[DAY].map((e) => [e.foodId, e.meal]), [["platano", "merienda"]]);
});

test("Registro: texto vacío avisa y descartar no añade nada", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "   ", meal: "cena" });
  assert.ok(!/id="nutri-text-preview-title"/.test(root.innerHTML), "sin texto no hay vista previa");
  submit(root, "food-text", { text: "yogur", meal: "cena" });
  assert.match(root.innerHTML, /Añadir 1 alimento</);
  root.click({ "data-action": "text-discard" });
  assert.ok(!/id="nutri-text-preview-title"/.test(root.innerHTML));
  assert.equal((ns.log[DAY] || []).length, 0);
});

test("Registro: café solo, té o agua no se suman y se explica en la vista previa", () => {
  const { root, ns } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "un café, 2 huevos y un vaso de agua", meal: "desayuno" });
  const html = root.innerHTML;
  assert.match(html, />Añadir 1 alimento</);
  assert.match(html, /No se suma «un café» y «un vaso de agua»: sin calorías apreciables\./);
  assert.ok(!/No reconocido/.test(html), "no se marcan como desconocidos");
  root.click({ "data-action": "text-add" });
  assert.deepEqual(ns.log[DAY].map((e) => e.foodId), ["huevo"]);
  // Solo bebidas sin calorías: no hay vista previa ni entradas.
  submit(root, "food-text", { text: "un té", meal: "cena" });
  assert.ok(!/id="nutri-text-preview-title"/.test(root.innerHTML));
  assert.equal(ns.log[DAY].length, 1);
});

test("Registro: el texto hostil se muestra escapado en la vista previa", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "log" });
  submit(root, "food-text", { text: "pollo y " + HOSTILE, meal: "cena" });
  const html = root.innerHTML;
  assertSafe(html, "vista previa");
  assert.match(html, /&lt;img src=x/);
});

// --- Escáner --------------------------------------------------------------------------------------

test("Alimentos: «Escanear con la cámara» junto a la búsqueda por código", () => {
  const { root } = setup();
  root.click({ "data-action": "nav", "data-view": "foods" });
  const html = root.innerHTML;
  const form = html.slice(html.indexOf("data-form=\"barcode-search\""));
  assert.match(form, /data-action="scan-open"[^>]*aria-haspopup="dialog"[^>]*>[\s\S]*?Escanear con la cámara/);
  assert.match(form, /type="submit"[^>]*>Buscar producto</);
  // Sin navegador no se abre nada ni falla.
  assert.doesNotThrow(() => root.click({ "data-action": "scan-open" }));
});
