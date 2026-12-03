// Comida escrita (foodtext.js): troceo, números, unidades, plurales, tildes, sinónimos,
// alimentos propios, confianza y límites. Se usa el catálogo real de nutrition.js.
import test from "node:test";
import assert from "node:assert/strict";
import { parseFoodText, splitFoodText, estimateGrams, normalizeText, singular, confidenceLevel, FOOD_TEXT_LIMITS } from "../foodtext.js";
import { __test as T } from "../nutrition.js";

const FOODS = T.allFoods(T.createNutritionState());
const byId = (id) => FOODS.find((f) => f.id === id);
const parse = (text, foods = FOODS) => parseFoodText(text, foods);
const one = (text, foods) => {
  const items = parse(text, foods);
  assert.equal(items.length, 1, `«${text}» debería dar un solo elemento: ${JSON.stringify(items)}`);
  return items[0];
};
const pick = (items) => items.map((i) => [i.foodId, i.grams]);

// --- Troceo -------------------------------------------------------------------------

test("troceo: «y», comas, «con», «+» y saltos de línea; conserva el texto original", () => {
  assert.deepEqual(splitFoodText("2 huevos y una tostada con aceite"), ["2 huevos", "una tostada", "aceite"]);
  assert.deepEqual(splitFoodText("arroz, pollo, brócoli"), ["arroz", "pollo", "brócoli"]);
  assert.deepEqual(splitFoodText("Dos huevos + café\n200 ml de leche"), ["Dos huevos", "café", "200 ml de leche"]);
  assert.deepEqual(splitFoodText("macarrones con tomate"), ["macarrones", "tomate"]);
});

test("troceo: los decimales con coma o punto no cortan («1,5 kg», «0.5 l»)", () => {
  assert.deepEqual(splitFoodText("1,5 kg de patatas y 0.5 l de leche"), ["1,5 kg de patatas", "0.5 l de leche"]);
});

test("troceo: «y medio» se queda con su alimento", () => {
  assert.deepEqual(splitFoodText("un plátano y medio"), ["un plátano y medio"]);
  assert.deepEqual(splitFoodText("un plátano y medio y un yogur"), ["un plátano y medio", "un yogur"]);
});

test("troceo: texto vacío, nulo o solo separadores no da fragmentos", () => {
  assert.deepEqual(splitFoodText(""), []);
  assert.deepEqual(splitFoodText(null), []);
  assert.deepEqual(splitFoodText(" , ;  + \n "), []);
  assert.deepEqual(parse(""), []);
  assert.deepEqual(parse("   "), []);
});

test("troceo: un alimento propio con «con» en el nombre no se parte", () => {
  const custom = T.normalizeCustomFood({ id: "custom-arroz-pollo", name: "Arroz con pollo de mamá", kcal: 160, protein: 9, carbs: 20, fat: 5, base: 300 }, 0);
  const foods = FOODS.concat([custom]);
  assert.deepEqual(splitFoodText("arroz con pollo de mamá y un yogur", foods), ["arroz con pollo de mamá", "un yogur"]);
  const items = parse("arroz con pollo de mamá y un yogur", foods);
  assert.deepEqual(pick(items), [["custom-arroz-pollo", 300], ["yogur-natural", 125]]);
  // Sin la lista de alimentos, sí se trocea.
  assert.deepEqual(splitFoodText("arroz con pollo de mamá"), ["arroz", "pollo de mamá"]);
});

// --- Ejemplo completo -------------------------------------------------------------

test("ejemplo: «2 huevos y una tostada con aceite»", () => {
  const items = parse("2 huevos y una tostada con aceite");
  assert.deepEqual(pick(items), [["huevo", 100], ["pan", 40], ["aceite", 10]]);
  assert.equal(items[0].quantity, 2);
  assert.ok(items.every((i) => i.level === "alta"));
});

test("ejemplo: «150 g de arroz, pechuga de pollo y un yogur»", () => {
  const items = parse("150 g de arroz, pechuga de pollo y un yogur");
  assert.deepEqual(pick(items), [["arroz", 150], ["pollo", 150], ["yogur-natural", 125]]);
  assert.equal(items[0].unit, "g");
  assert.equal(items[0].estimated, false);
  assert.equal(items[1].estimated, true, "sin cantidad: ración base, marcada como estimada");
});

// --- Números ------------------------------------------------------------------------

test("números en palabras: un/una/uno… diez", () => {
  assert.equal(one("un huevo").grams, 50);
  assert.equal(one("una manzana").foodId, "manzana");
  assert.equal(one("dos huevos").grams, 100);
  assert.equal(one("tres cucharadas de aceite").grams, 30);
  assert.equal(one("diez nueces").grams, 40);
});

test("medio, media, «un par de», fracciones y decimales con coma", () => {
  assert.deepEqual([one("medio plátano").foodId, one("medio plátano").grams], ["platano", 60]);
  assert.equal(one("media manzana").foodId, "manzana");
  assert.equal(one("un par de huevos").grams, 100);
  assert.equal(one("1/2 aguacate").grams, 75);
  assert.equal(one("1,5 kg de patatas").grams, 1500);
  assert.equal(one("0,5 l de leche").grams, 500);
  assert.equal(one("un plátano y medio").grams, 180);
});

test("multiplicadores: «huevos x3» y «media docena de huevos»", () => {
  assert.equal(one("huevos x3").grams, 150);
  assert.equal(one("media docena de huevos").grams, 300);
});

test("una cifra de 20 o más sin unidad son gramos", () => {
  const item = one("200 pollo");
  assert.equal(item.foodId, "pollo");
  assert.equal(item.grams, 200);
});

// --- Unidades -----------------------------------------------------------------------

test("unidades de masa y volumen: g, gr, gramos, kg, ml, l", () => {
  assert.equal(one("250 gr de pollo").grams, 250);
  assert.equal(one("80 gramos de avena").grams, 80);
  assert.equal(one("80g de avena").grams, 80, "número pegado a la unidad");
  assert.equal(one("1 kg de patatas").grams, 1000);
  assert.equal(one("200 ml de leche").grams, 200);
  assert.equal(one("1 l de leche").grams, 1000);
});

test("medidas caseras: vaso, taza, cucharada, cucharadita, puñado, plato", () => {
  assert.deepEqual([one("un vaso de leche").foodId, one("un vaso de leche").grams], ["leche", 250]);
  assert.equal(one("una cucharadita de miel").foodId, "miel");
  assert.equal(one("un puñado de almendras").grams, 30);
  assert.equal(one("un plato de lentejas").grams, 200);
  assert.ok(one("una taza de avena").grams > 0);
  assert.equal(one("dos cucharadas de aceite").grams, 20, "el aceite usa su propia cucharada (10 g)");
});

test("unidades y piezas en plural: lonchas, latas, unidades", () => {
  assert.deepEqual([one("2 lonchas de pavo").foodId, one("2 lonchas de pavo").grams], ["pavo-lonchas", 40]);
  assert.equal(one("una lata de atún").foodId, "atun");
  assert.equal(one("3 unidades de huevo").grams, 150);
});

test("tamaños: grande y pequeño ajustan la ración", () => {
  const normal = one("un plátano").grams;
  assert.equal(one("2 plátanos grandes").grams, Math.round(normal * 2 * 1.25));
  assert.ok(one("una manzana pequeña").grams < one("una manzana").grams);
});

test("sin cantidad se usa la ración base del alimento (o la ración casera)", () => {
  const pollo = one("pollo");
  assert.equal(pollo.grams, byId("pollo").base);
  assert.equal(pollo.estimated, true);
  assert.equal(one("unas fresas").grams, byId("fresas").base, "plural sin cantidad: es el alimento, no la unidad");
});

test("platos: «una ensalada» cuenta raciones, no lechugas enteras", () => {
  const salad = one("una ensalada");
  assert.equal(salad.foodId, "lechuga");
  assert.equal(salad.grams, byId("lechuga").base);
  assert.equal(one("dos ensaladas").grams, byId("lechuga").base * 2);
});

// --- Coincidencias ------------------------------------------------------------------

test("tildes y mayúsculas no importan", () => {
  assert.equal(one("PLÁTANO").foodId, "platano");
  assert.equal(one("platano").foodId, "platano");
  assert.equal(one("Brócoli").foodId, one("brocoli").foodId);
});

test("plurales y singulares", () => {
  assert.equal(singular("yogures"), "yogur");
  assert.equal(singular("nueces"), "nuez");
  assert.equal(singular("filetes"), "filete");
  assert.equal(one("yogures").foodId, one("yogur").foodId);
  assert.equal(one("lentejas").foodId, "lentejas");
});

test("sinónimos: tostada→pan, macarrones→pasta, pechuga→pollo, batata→boniato", () => {
  assert.equal(one("una tostada").foodId, "pan");
  assert.equal(one("macarrones").foodId, "pasta");
  assert.equal(one("pechuga de pollo").foodId, "pollo");
  assert.equal(one("batata").foodId, "boniato");
  assert.equal(one("un yogur").foodId, "yogur-natural");
});

test("una falta de ortografía se reconoce con confianza media", () => {
  const item = one("platno");
  assert.equal(item.foodId, "platano");
  assert.equal(item.level, "media");
});

test("lo que no está en el catálogo queda sin reconocer (y no se confunde)", () => {
  for (const text of ["pizza", "sushi", "kombucha"]) {
    const item = one(text);
    assert.equal(item.foodId, null, text);
    assert.equal(item.grams, null, text);
    assert.equal(item.confidence, 0, text);
    assert.ok(Array.isArray(item.suggestions));
  }
  assert.notEqual(one("agua").foodId, "aguacate");
  assert.notEqual(one("pasta").foodId, "aguacate", "«pasta» no es «palta»");
});

test("bebidas sin calorías apreciables: se reconocen pero no suman (negligible)", () => {
  for (const text of ["café", "un café solo", "2 cafés", "un té", "una taza de té", "un vaso de agua", "infusiones", "manzanilla"]) {
    const item = one(text);
    assert.equal(item.negligible, true, text);
    assert.equal(item.foodId, null, text);
    assert.equal(item.grams, 0, text);
    assert.equal(item.level, "alta", text);
  }
  assert.ok(!("negligible" in one("pizza")), "lo desconocido no es «negligible»");
  assert.ok(!("negligible" in one("aguacate")), "«aguacate» no es «agua»");
});

test("café con leche, té con leche y cortado: la leche de la taza, sin trocear por «con»", () => {
  assert.deepEqual(splitFoodText("un café con leche y una tostada con tomate"), ["un café con leche", "una tostada", "tomate"]);
  assert.deepEqual(pick(parse("un café con leche")), [["leche", 100]]);
  assert.deepEqual(pick(parse("2 cafés con leche")), [["leche", 200]]);
  assert.deepEqual(pick(parse("un cortado")), [["leche", 40]]);
  assert.deepEqual(pick(parse("un té con leche")), [["leche", 60]]);
  assert.deepEqual(pick(parse("un vaso de leche")), [["leche", 250]], "la leche sola sigue siendo un vaso");
  // Un alimento propio con ese nombre manda.
  const custom = T.normalizeCustomFood({ id: "custom-cafe", name: "Café con leche de máquina", kcal: 40, protein: 2, carbs: 4, fat: 1.5, base: 200 }, 0);
  assert.equal(one("café con leche de máquina", FOODS.concat([custom])).foodId, "custom-cafe");
});

test("mezcla de reconocidos y no reconocidos mantiene el orden", () => {
  const items = parse("Dos huevos + pizza\n200 ml de leche");
  assert.deepEqual(items.map((i) => i.foodId), ["huevo", null, "leche"]);
  assert.deepEqual(items.map((i) => i.text), ["Dos huevos", "pizza", "200 ml de leche"]);
});

test("los alimentos propios se reconocen por su nombre", () => {
  const custom = T.normalizeCustomFood({ id: "custom-batido", name: "Batido casero de fresa", kcal: 90, protein: 6, carbs: 12, fat: 2, base: 250 }, 0);
  const item = one("un batido casero de fresa", FOODS.concat([custom]));
  assert.equal(item.foodId, "custom-batido");
  assert.equal(item.grams, 250);
});

// --- Confianza, sugerencias y límites ----------------------------------------------------

test("confianza entre 0 y 1 con nivel alta/media/baja", () => {
  assert.equal(confidenceLevel(0.95), "alta");
  assert.equal(confidenceLevel(0.8), "alta");
  assert.equal(confidenceLevel(0.7), "media");
  assert.equal(confidenceLevel(0.6), "media");
  assert.equal(confidenceLevel(0.3), "baja");
  for (const item of parse("2 huevos, una ensalada, platno, café y 150 g de arroz")) {
    assert.ok(item.confidence >= 0 && item.confidence <= 1, item.text);
    assert.equal(item.level, confidenceLevel(item.confidence), item.text);
  }
  assert.ok(one("150 g de arroz").confidence > one("una ensalada").confidence);
});

test("sugerencias: ids del catálogo, distintos del elegido", () => {
  const item = one("150 g de arroz");
  assert.ok(item.suggestions.length > 0);
  assert.ok(item.suggestions.every((id) => byId(id) && id !== item.foodId));
});

test("límites: texto, número de elementos y gramos máximos", () => {
  assert.equal(FOOD_TEXT_LIMITS.maxText, 600);
  const many = Array.from({ length: 50 }, () => "huevo").join(", ");
  assert.ok(parse(many).length <= FOOD_TEXT_LIMITS.maxItems);
  assert.equal(one("20 kg de arroz").grams, FOOD_TEXT_LIMITS.maxGrams);
  const long = "arroz ".repeat(400);
  assert.ok(splitFoodText(long).join(" ").length <= FOOD_TEXT_LIMITS.maxText);
});

test("entradas hostiles: no lanza y devuelve texto plano", () => {
  for (const text of ["<img src=x onerror=alert(1)>", "__proto__", "constructor y prototype", "😀😀 y 🍌", 42, undefined, {}]) {
    const items = parseFoodText(text, FOODS);
    assert.ok(Array.isArray(items));
    items.forEach((i) => assert.equal(typeof i.text, "string"));
  }
  assert.deepEqual(parseFoodText("huevo", null).map((i) => i.foodId), [null]);
});

test("normalizeText conserva la longitud (para recortar el original)", () => {
  const text = "Plátanos, CAFÉ y Ñoquis";
  assert.equal(normalizeText(text).length, text.length);
  assert.equal(normalizeText(text), "platanos, cafe y noquis");
});

// --- Gramos al cambiar de alimento -------------------------------------------------------

test("estimateGrams recalcula con el texto original al elegir otro alimento", () => {
  assert.equal(estimateGrams("2 tostadas", byId("pan-centeno"), FOODS), 80);
  assert.equal(estimateGrams("medio vaso", byId("kefir"), FOODS), 100);
  assert.equal(estimateGrams("200 g de pizza", byId("pan"), FOODS), 200);
  assert.equal(estimateGrams("pizza", byId("pan"), FOODS), byId("pan").base);
  assert.equal(estimateGrams("algo", null, FOODS), null);
});
