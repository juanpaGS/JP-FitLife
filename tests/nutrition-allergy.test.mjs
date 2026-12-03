// Alergias: texto libre, altramuz, trazas de Open Food Facts y escape de datos externos.
import test from "node:test";
import assert from "node:assert/strict";
import { __test as T, mount } from "../nutrition.js";
import { fakeRoot, stubCtx } from "./helpers/nutrition-dom.mjs";

const basePrefs = () => ({ ...T.createNutritionState().prefs });
const withAllergies = (text, extra) => ({ ...basePrefs(), customAllergies: text, ...(extra || {}) });
const excluded = (text) => T.FOODS.filter((food) => T.customAllergyMatch(food, withAllergies(text))).map((food) => food.id);
const idsOf = (text) => T.FOODS.filter((food) => !T.filterFoods([food], withAllergies(text)).length).map((food) => food.id);

test("customAllergyTokens separa por comas, punto y coma, saltos de línea, «y», «e» y barras", () => {
  assert.deepEqual(T.customAllergyTokens(withAllergies("kiwi y fresas")), ["kiwi", "fresas"]);
  assert.deepEqual(T.customAllergyTokens(withAllergies("mango; fresas, kiwi")), ["mango", "fresas", "kiwi"]);
  assert.deepEqual(T.customAllergyTokens(withAllergies("kiwi\nfresa")), ["kiwi", "fresa"]);
  assert.deepEqual(T.customAllergyTokens(withAllergies("huevo/lácteos")), ["huevo", "lacteos"]);
  assert.deepEqual(T.customAllergyTokens(withAllergies("  ")), []);
  assert.deepEqual(T.customAllergyTokens(withAllergies("kiwi, kiwi")), ["kiwi"]);
  assert.deepEqual(T.customAllergyTokens({}), []);
  assert.deepEqual(T.customAllergyTokens(null), []);
});

test("las alergias escritas excluyen cada fruta mencionada, en singular o plural", () => {
  for (const text of ["kiwi y fresas", "mango; fresas, kiwi", "kiwis, fresa"]) {
    const gone = excluded(text);
    const wanted = text.match(/kiwi|fresa|mango/g).map((w) => (w === "fresa" ? "fresa" : w));
    for (const word of wanted) {
      const present = T.FOODS.filter((food) => new RegExp(word, "i").test(T.norm(food.name)));
      for (const food of present) assert.ok(gone.includes(food.id), `«${text}» debería excluir ${food.id}`);
    }
  }
  // Un alimento sin relación no se excluye por error.
  assert.ok(!excluded("kiwi y fresas").includes("arroz-blanco"));
  assert.ok(!excluded("kiwi y fresas").includes("pollo-pechuga"));
});

test("«sin gluten» en un nombre no excluye al alimento cuando se evita el gluten escrito", () => {
  const prefs = withAllergies("gluten");
  const sinGluten = { id: "x", name: "Pasta sin gluten", ingredients: "maíz, arroz", tags: [], allergens: [], traces: [] };
  assert.equal(T.customAllergyMatch(sinGluten, prefs), false);
  const conGluten = { id: "y", name: "Pasta de trigo", ingredients: "trigo", tags: [], allergens: ["gluten"], traces: [] };
  assert.equal(T.customAllergyMatch(conGluten, prefs), true);
});

test("altramuz, altramuces y lupino se traducen al alérgeno altramuces", () => {
  for (const text of ["altramuz", "altramuces", "Alergia al lupino", "ALTRAMUZ"]) {
    assert.ok(T.customAllergenIds(withAllergies(text)).includes("altramuces"), text);
  }
  assert.ok(!T.customAllergenIds(withAllergies("kiwi")).includes("altramuces"));
  const flour = { id: "f", name: "Harina de altramuz", ingredients: "", tags: [], allergens: ["altramuces"], traces: [] };
  assert.ok(T.foodAllergenConflicts(flour, withAllergies("altramuz")).includes("altramuces"));
  assert.ok(T.foodAllergenConflicts(flour, { ...basePrefs(), allergens: ["altramuces"] }).includes("altramuces"));
});

test("las alergias escritas con palabras de familia (frutos de cáscara, lácteos, marisco) activan los alérgenos del catálogo", () => {
  assert.ok(T.customAllergenIds(withAllergies("frutos de cáscara")).includes("frutos-secos"));
  assert.ok(T.customAllergenIds(withAllergies("cacahuetes y frutos secos")).includes("cacahuete"));
  assert.ok(T.customAllergenIds(withAllergies("cacahuetes y frutos secos")).includes("frutos-secos"));
  assert.ok(T.customAllergenIds(withAllergies("Intolerancia a la lactosa")).includes("lactosa"));
  assert.ok(T.customAllergenIds(withAllergies("marisco")).includes("marisco"));
  assert.ok(T.customAllergenIds(withAllergies("mostaza e apio")).includes("apio"));
  assert.ok(idsOf("cacahuetes y frutos secos").length > 0);
});

test("trazas: un alimento con trazas del alérgeno se descarta igual que si lo contuviera", () => {
  const food = { id: "t", name: "Galleta", ingredients: "", tags: [], allergens: [], traces: ["frutos-secos"], group: "cereales", kind: "plant", noCook: true, prepMin: 0 };
  const prefs = { ...basePrefs(), allergens: ["frutos-secos"] };
  assert.deepEqual(T.foodTraceConflicts(food, prefs), ["frutos-secos"]);
  assert.deepEqual(T.foodAllergenConflicts(food, prefs), []);
  assert.equal(T.filterFoods([food], prefs).length, 0);
  assert.equal(T.filterFoods([food], basePrefs()).length, 1);
});

test("Open Food Facts: traces_tags y allergens_tags se leen por separado y no se duplican", () => {
  const product = T.productFromOff("8412345678905", {
    product_name: "Barrita",
    brands: "Marca",
    nutriments: { "energy-kcal_100g": 400, proteins_100g: 8, carbohydrates_100g: 60, fat_100g: 14 },
    allergens_tags: ["en:milk", "en:gluten"],
    traces_tags: ["en:nuts", "en:milk", "en:some-unknown-thing"],
  });
  assert.deepEqual(product.allergens.sort(), ["gluten", "lactosa"]);
  assert.deepEqual(product.traces, ["frutos-secos"]);
  assert.ok(product.otherTraces.includes("some unknown thing"));
  assert.equal(product.complete, true);
  const prefs = { ...basePrefs(), allergens: ["frutos-secos", "lactosa"] };
  const check = T.productAllergyCheck(product, prefs);
  assert.deepEqual(check.contains, ["lactosa"]);
  assert.deepEqual(check.traces, ["frutos-secos"]);
});

test("Open Food Facts: datos incompletos o hostiles no producen valores inválidos", () => {
  const product = T.productFromOff("123", {
    product_name: "x".repeat(500),
    brands: "y".repeat(500),
    nutriments: { "energy-kcal_100g": -50, proteins_100g: "abc", carbohydrates_100g: Infinity },
    allergens_tags: "en:milk, en:eggs",
    traces_tags: 42,
  });
  assert.equal(product.name.length, 120);
  assert.equal(product.brand.length, 80);
  assert.equal(product.complete, false);
  for (const key of ["kcal", "protein", "carbs", "fat"]) assert.ok(Number.isFinite(product[key]) && product[key] >= 0, key);
  assert.deepEqual(product.allergens.sort(), ["huevo", "lactosa"]);
  assert.deepEqual(T.mapOffTags(null), { ids: [], other: [] });
  assert.equal(T.productFromOff("1", { nutriments: null }).name, "Producto sin nombre");
});

test("Open Food Facts: la búsqueda por código interpreta 404, errores de red y respuestas válidas", async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ status: 404, ok: false, json: async () => ({}) });
    assert.equal((await T.lookupBarcode("1")).status, "notfound");
    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ status: 0 }) });
    assert.equal((await T.lookupBarcode("2")).status, "notfound");
    globalThis.fetch = async () => { throw new TypeError("sin red"); };
    const failed = await T.lookupBarcode("3");
    assert.equal(failed.status, "error");
    assert.match(failed.message, /Open Food Facts/);
    globalThis.fetch = async () => ({ status: 500, ok: false, json: async () => ({}) });
    assert.equal((await T.lookupBarcode("4")).status, "error");
    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ status: 1, product: { product_name: "Bebida", nutriments: {}, traces_tags: ["en:soybeans"] } }) });
    const found = await T.lookupBarcode("5");
    assert.equal(found.status, "found");
    assert.deepEqual(found.product.traces, ["soja"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("la vista de producto de Open Food Facts avisa con role=alert de alérgenos y trazas, y escapa el HTML", async () => {
  const realFetch = globalThis.fetch;
  const hostile = '<img src=x onerror="alert(1)">';
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    json: async () => ({
      status: 1,
      product: {
        product_name: hostile,
        brands: hostile,
        nutriments: { "energy-kcal_100g": 300, proteins_100g: 10, carbs_100g: 1, carbohydrates_100g: 40, fat_100g: 5 },
        allergens_tags: ["en:milk"],
        traces_tags: ["en:peanuts", "en:" + hostile],
        ingredients_text: hostile,
      },
    }),
  });
  try {
    const ns = T.createNutritionState();
    ns.onboarded = true;
    ns.prefs.allergens = ["lactosa", "cacahuete"];
    const root = fakeRoot();
    const ctx = stubCtx(ns);
    mount(root, ctx);
    root.click({ "data-action": "nav", "data-view": "foods" });
    const code = root.element("input", { name: "barcode" }, { value: "8412345678905" });
    const form = {
      tagName: "FORM",
      querySelector: (selector) => (/barcode/.test(selector) ? code : null),
      querySelectorAll: () => [],
      getAttribute: (name) => (name === "data-form" ? "barcode-search" : null),
      closest: () => null,
    };
    root.fire("submit", { target: form, preventDefault() {} });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const html = root.innerHTML;
    assert.match(html, /role="alert"[^>]*>\s*<strong>Atención/, "el aviso de alergia es una alerta");
    assert.match(html, /Contiene: [^<]*[Ll]actosa/);
    assert.match(html, /trazas de: [^<]*[Cc]acahuete/i);
    assert.ok(!html.includes("<img src=x"), "el HTML externo debe ir escapado");
    assert.ok(!/<img[^>]*onerror/i.test(html), "no puede quedar un atributo onerror activo");
    assert.ok(html.includes("&lt;img src=x"), "el texto se muestra tal cual, escapado");
  } finally {
    globalThis.fetch = realFetch;
  }
});
