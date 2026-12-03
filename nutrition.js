/**
 * nutrition.js
 * Módulo de alimentación de FitLife (sin dependencias externas). Usa ./motion.js para las
 * animaciones, ./foodtext.js (comida escrita), ./shopping.js (lista de la compra) y ./scanner.js
 * (escáner de códigos de barras con la cámara).
 *
 * Integración en el navegador (sin dependencias):
 *   <link rel="stylesheet" href="./nutrition.css">
 *   import { mount, nutritionSummary, nutritionHistory, isValidNutritionState } from "./nutrition.js";
 *
 * mount(root, ctx):
 *   ctx.date    fecha YYYY-MM-DD
 *   ctx.day     strength | core | football | match | activation | recovery | rest
 *   ctx.dayForDate(date)  (opcional) tipo de día de cualquier fecha
 *   ctx.state   objeto persistido (se usa state.profile y state.nutrition)
 *   ctx.save()  persiste el estado
 *   ctx.refresh() vuelve a montar/rendizar la vista actual
 *   ctx.esc()   escapa HTML
 *
 * Contratos públicos para otros módulos:
 *   nutritionSummary(ctx) -> { kcal, protein, carbs, fat, targets: { kcal, protein, carbs, fat }, water: { ml, target } }
 *   nutritionHistory(ctx, endDate, count) -> [{ date, kcal, protein, carbs, fat, waterMl, logged, targets }] (más antiguo primero)
 *   isValidNutritionState(value) -> boolean (forma interna de state.nutrition)
 *
 * Forma persistida de state.nutrition (todo lo nuevo es aditivo):
 *   prefs, customFoods, log { fecha: [entrada] }, ui, variants,
 *   water { fecha: ml }, waterSteps { fecha: [ml añadidos] }, favorites [foodId],
 *   shopping { weeks: { lunes YYYY-MM-DD: { checked: [foodId] } } } (lista de la compra marcada)
 *
 * Los objetivos son orientativos. No son diagnóstico ni pauta médica.
 */

import { countUp, ring, pop, celebrate, haptic, enter, flip, reveal, viewTransition, reducedMotion } from "./motion.js";
import { parseFoodText, estimateGrams, FOOD_TEXT_LIMITS } from "./foodtext.js";
import { weekStartOf, weekDatesOf, shiftWeek, weeksBetween, buildShoppingList, shoppingProgress, shoppingText, createShoppingState, normalizeShopping, isValidShopping, toggleShoppingItem, checkedFor } from "./shopping.js";
import { openScanner, closeScanner } from "./scanner.js";

const NUTRI_KEY = "nutrition";
const VIEWS = ["today", "log", "week", "shopping", "foods", "targets", "supplements"];
const ALL_SLOTS = ["desayuno", "media-manana", "comida", "merienda", "cena"];

const DAYS = {
  strength: { label: "Fuerza", guide: "Reparte proteína en todas las comidas y coloca los hidratos alrededor del entrenamiento." },
  core: { label: "Core", guide: "Mantén proteína y verduras; ajusta los hidratos según el hambre y la sesión." },
  football: { label: "Fútbol", guide: "Sube los hidratos de forma progresiva. Una comida completa 2–3 h antes suele sentar mejor que algo nuevo justo antes." },
  match: { label: "Partido", guide: "Hidratos antes, durante y después. El día del partido no estrenes alimentos ni suplementos." },
  activation: { label: "Activación", guide: "Hidratos moderados y buena hidratación. No necesitas una carga extra para una sesión corta." },
  recovery: { label: "Recuperación", guide: "Proteína e hidratos en las horas posteriores. Reparte el resto del día con normalidad." },
  rest: { label: "Descanso", guide: "Proteína y verduras, hidratos según hambre y actividad. El descanso también entrena." }
};

const SLOTS = {
  desayuno: { label: "Desayuno" },
  "media-manana": { label: "Media mañana" },
  comida: { label: "Comida" },
  merienda: { label: "Merienda" },
  cena: { label: "Cena" }
};

// Los 14 alérgenos de declaración obligatoria en la UE (Reglamento 1169/2011).
// Los ids se conservan tal cual porque los datos guardados los usan.
const ALLERGENS = [
  { id: "gluten", label: "Cereales con gluten", detail: "trigo, cebada, centeno, espelta y avena no certificada" },
  { id: "lactosa", label: "Leche y lácteos (lactosa)", detail: "leche, yogur, queso y proteína de suero" },
  { id: "huevo", label: "Huevo" },
  { id: "frutos-secos", label: "Frutos de cáscara", detail: "almendras, avellanas, nueces, anacardos, pistachos" },
  { id: "cacahuete", label: "Cacahuetes" },
  { id: "soja", label: "Soja" },
  { id: "pescado", label: "Pescado" },
  { id: "marisco", label: "Crustáceos (marisco)", detail: "gambas, langostinos, cangrejo, cigalas" },
  { id: "moluscos", label: "Moluscos", detail: "mejillones, calamares, pulpo, almejas" },
  { id: "sesamo", label: "Sésamo" },
  { id: "mostaza", label: "Mostaza" },
  { id: "apio", label: "Apio" },
  { id: "sulfitos", label: "Sulfitos", detail: "dióxido de azufre, más de 10 mg/kg" },
  { id: "altramuces", label: "Altramuces (lupino)" }
];
const ALLERGEN_IDS = ALLERGENS.map(function (a) { return a.id; });

// Términos habituales -> alérgeno del catálogo. Las claves van sin tildes y en singular.
// Lo que no mapea a ningún alérgeno (kiwi, fresa, mango, plátano, aguacate, castaña,
// cacao...) se excluye igualmente por coincidencia de palabra con el nombre, los
// ingredientes, las etiquetas y los alérgenos/trazas del alimento.
const CUSTOM_TERM_MAP = {
  leche: ["lactosa"], lactosa: ["lactosa"], lacteo: ["lactosa"], queso: ["lactosa"], yogur: ["lactosa"], mantequilla: ["lactosa"],
  nata: ["lactosa"], suero: ["lactosa"], caseina: ["lactosa"], whey: ["lactosa"], requeson: ["lactosa"], kefir: ["lactosa"], cuajada: ["lactosa"],
  gluten: ["gluten"], trigo: ["gluten"], cebada: ["gluten"], centeno: ["gluten"], espelta: ["gluten"], kamut: ["gluten"], avena: ["gluten"], seitan: ["gluten"],
  huevo: ["huevo"], clara: ["huevo"], yema: ["huevo"], albumina: ["huevo"],
  "frutos secos": ["frutos-secos"], "frutos de cascara": ["frutos-secos"], nuez: ["frutos-secos"], almendra: ["frutos-secos"], avellana: ["frutos-secos"],
  anacardo: ["frutos-secos"], pistacho: ["frutos-secos"], pecana: ["frutos-secos"], macadamia: ["frutos-secos"],
  cacahuete: ["cacahuete"], mani: ["cacahuete"], cacahuate: ["cacahuete"],
  soja: ["soja"], soya: ["soja"], tofu: ["soja"], tempeh: ["soja"], edamame: ["soja"], miso: ["soja"],
  legumbre: ["soja", "cacahuete", "altramuces"],
  pescado: ["pescado"], atun: ["pescado"], salmon: ["pescado"], merluza: ["pescado"], bacalao: ["pescado"], sardina: ["pescado"],
  anchoa: ["pescado"], boqueron: ["pescado"], caballa: ["pescado"], trucha: ["pescado"], dorada: ["pescado"], lubina: ["pescado"],
  marisco: ["marisco", "moluscos"], crustaceo: ["marisco"], gamba: ["marisco"], langostino: ["marisco"], cangrejo: ["marisco"], langosta: ["marisco"],
  camaron: ["marisco"], cigala: ["marisco"], bogavante: ["marisco"], centollo: ["marisco"],
  molusco: ["moluscos"], mejillon: ["moluscos"], almeja: ["moluscos"], calamar: ["moluscos"], pulpo: ["moluscos"], sepia: ["moluscos"],
  ostra: ["moluscos"], vieira: ["moluscos"], berberecho: ["moluscos"], caracol: ["moluscos"],
  sesamo: ["sesamo"], ajonjoli: ["sesamo"], tahini: ["sesamo"], tahina: ["sesamo"],
  mostaza: ["mostaza"], apio: ["apio"], apionabo: ["apio"],
  sulfito: ["sulfitos"], "dioxido de azufre": ["sulfitos"],
  altramuz: ["altramuces"], lupino: ["altramuces"], lupin: ["altramuces"]
};

// «latex fruta» se expande a las frutas que suelen dar reacción cruzada.
const CUSTOM_TERM_EXPANSIONS = {
  latex: ["aguacate", "platano", "kiwi", "castana", "mango", "papaya", "higo"]
};

const ALLERGY_STOPWORDS = ["alergia", "alergico", "alergica", "alergias", "intolerancia", "intolerante", "los", "las", "del", "con", "sin", "por", "mis", "una", "uno", "que", "fruta", "frutas"];

const GROUPS = {
  carne: { label: "Carne" },
  pescado: { label: "Pescado y marisco" },
  "huevos-lacteos": { label: "Huevos y lácteos" },
  legumbres: { label: "Legumbres" },
  cereales: { label: "Cereales y tubérculos" },
  "frutas-verduras": { label: "Frutas y verduras" },
  "frutos-secos": { label: "Frutos secos" },
  grasas: { label: "Aceites y semillas" },
  otros: { label: "Otros / procesados" }
};

const DIETS = {
  omnivoro: { label: "Omnívoro", detail: "Come de todo." },
  pescetariano: { label: "Pescetariano", detail: "Pescado y marisco, sin carne." },
  vegetariano: { label: "Vegetariano", detail: "Sin carne ni pescado; admite huevo y lácteos." },
  vegano: { label: "Vegano", detail: "Solo alimentos de origen vegetal." }
};

const GOALS = {
  mantener: { label: "Mantener", detail: "Sin déficit ni superávit intencionado." },
  cut: { label: "Reducir grasa", detail: "Déficit moderado: menos hidratos y algo menos de grasa." },
  gain: { label: "Ganar masa", detail: "Superávit moderado: más hidratos y algo más de grasa." }
};

const KITCHENS = {
  completa: { label: "Cocina completa", detail: "Puedo cocinar y planificar." },
  basica: { label: "Nevera y microondas", detail: "Sin cocina completa, con opciones listas." },
  "sin-cocina": { label: "Sin cocina", detail: "Solo montar platos o calentar." }
};

const BUDGETS = { ajustado: "Ajustado", normal: "Normal", amplio: "Amplio" };

const AVOID_TAGS = [
  { id: "pescado", label: "Pescado" },
  { id: "carne-roja", label: "Carne roja" },
  { id: "lacteos", label: "Lácteos" },
  { id: "huevo", label: "Huevo" },
  { id: "legumbres", label: "Legumbres" },
  { id: "frutos-secos", label: "Frutos secos" },
  { id: "soja", label: "Soja" }
];

const LIKE_TAGS = [
  { id: "pollo", label: "Pollo" },
  { id: "pavo", label: "Pavo" },
  { id: "pescado", label: "Pescado" },
  { id: "huevo", label: "Huevo" },
  { id: "lacteos", label: "Lácteos" },
  { id: "legumbres", label: "Legumbres" },
  { id: "tofu", label: "Tofu" },
  { id: "pasta", label: "Pasta" },
  { id: "arroz", label: "Arroz" },
  { id: "patata", label: "Patata" },
  { id: "avena", label: "Avena" },
  { id: "quinoa", label: "Quinoa" },
  { id: "pan", label: "Pan" },
  { id: "fruta", label: "Fruta" },
  { id: "verdura", label: "Verdura" }
];

const EVIDENCE = {
  uefa: { label: "Consenso UEFA sobre alimentación en fútbol", url: "https://doi.org/10.1136/bjsports-2019-101961" },
  aisProtein: { label: "AIS: proteína aislada (en inglés)", url: "https://www.ausport.gov.au/ais/nutrition/supplements/group_a/sports-foods2/isolated-protein-supplement2"},
  acsm: { label: "ACSM: alimentación y rendimiento deportivo (2016, en inglés)", url: "https://pubmed.ncbi.nlm.nih.gov/26920240/" },
  protein: { label: "ISSN: proteína y ejercicio (2017, en inglés)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0177-8" },
  creatine: { label: "ISSN: creatina (2017, en inglés)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0173-z" },
  caffeine: { label: "ISSN: cafeína (2019, en inglés)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-019-0328-1" },
  ais: { label: "AIS: suplementos deportivos (en inglés)", url: "https://www.ais.gov.au/nutrition/supplements" },
  off: { label: "Open Food Facts: datos de productos", url: "https://openfoodfacts.github.io/openfoodfacts-server/api/" },
  aesan: { label: "AESAN: alérgenos alimentarios", url: "https://www.aesan.gob.es/AECOSAN/web/seguridad_alimentaria/subdetalle/alergenos.htm" },
  efsa: { label: "EFSA: alérgenos alimentarios (en inglés)", url: "https://www.efsa.europa.eu/en/safe2eat/food-allergens" },
  who: { label: "OMS: alimentación saludable", url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet" }
};

const SUPPLEMENTS = [
  { id: "creatina", name: "Creatina monohidrato", short: "Evidencia sólida para fuerza y potencia.", dose: "3–5 g/día", caution: "Es de los suplementos mejor estudiados. No es obligatorio. Consulta si tienes una enfermedad renal.", evidence: "creatine" },
  { id: "cafeina", name: "Cafeína", short: "Puede ayudar en esfuerzos intensos y partidos.", dose: "Anota tu pauta si la utilizas", caution: "Evita dosis altas por la tarde. No en menores, embarazo ni con problemas cardíacos sin supervisión.", evidence: "caffeine" },
  { id: "clear-whey", name: "Proteína de suero transparente", short: "Proteína de suero (tipo «clear whey») para mezclar con agua.", dose: "Según la etiqueta de tu producto", caution: "Contiene proteína de leche. Registra tu producto en Alimentos para contabilizar los macros de la ración real.", evidence: "aisProtein" },
  { id: "proteina", name: "Proteína en polvo", short: "Cómoda si no llegas a la proteína diaria.", dose: "Según etiqueta y alimentación del día", caution: "Revisa alérgenos: suero contiene lácteos; soja y guisante son alternativas vegetales.", evidence: "protein" },
  { id: "electrolitos", name: "Electrolitos", short: "Útiles con sudoración alta o calor.", dose: "Según producto y sudoración", caution: "No son imprescindibles en sesiones cortas. Cuidado con el sodio si tienes hipertensión.", evidence: "acsm" },
  { id: "vitamina-d", name: "Vitamina D", short: "Solo si hay déficit o indicación clínica.", dose: "Según analítica", caution: "No tomes dosis altas sin analítica ni supervisión. Puede interactuar con medicación.", evidence: "who" },
  { id: "omega-3", name: "Omega 3", short: "Alternativa si no comes pescado 2 veces por semana.", dose: "Según producto", caution: "Puede aumentar el sangrado con anticoagulantes. Consulta antes.", evidence: "acsm" },
  { id: "hierro", name: "Hierro", short: "Solo con déficit diagnosticado.", dose: "Según prescripción", caution: "El exceso es peligroso. No lo tomes por tu cuenta; requiere analítica y control.", evidence: "acsm" },
  { id: "magnesio", name: "Magnesio", short: "No imprescindible si la dieta es variada.", dose: "Según producto", caution: "Dosis altas pueden causar molestias digestivas. Evita megadosis.", evidence: "ais" },
  { id: "beta-alanina", name: "Beta-alanina", short: "Evidencia en esfuerzos de 1–4 minutos.", dose: "Según protocolo", caution: "Produce hormigueo. No es necesaria para todos; valora coste y beneficio.", evidence: "ais" }
];
const SUPPLEMENT_BY_ID = {};
SUPPLEMENTS.forEach(function (s) { SUPPLEMENT_BY_ID[s.id] = s; });

// Valores por 100 g. Cada alimento animal indica en el nombre si el valor es de
// producto crudo, cocido, en conserva o curado; las raciones (household) se
// expresan en ese mismo estado para que gramos y medidas casen.
function makeFood(id, name, group, role, kind, macros, options) {
  options = options || {};
  const base = num(options.base, 100);
  const slots = options.slots || (role === "produce" ? ALL_SLOTS : ["comida", "cena"]);
  const maxFactor = role === "carb" ? 3.5 : 2.5;
  return {
    id: id, name: name, group: group, role: role, kind: kind,
    kcal: num(macros[0]), protein: num(macros[1]), carbs: num(macros[2]), fat: num(macros[3]),
    allergens: options.allergens || [],
    traces: (options.traces || []).filter(function (id) { return (options.allergens || []).indexOf(id) < 0; }),
    slots: slots,
    base: base,
    min: num(options.min, Math.max(5, Math.round(base * 0.35))),
    max: num(options.max, Math.max(base + 5, Math.round(base * maxFactor))),
    household: options.household || null,
    tags: options.tags || [],
    prepMin: options.prepMin == null ? 10 : num(options.prepMin),
    noCook: !!options.noCook,
    ingredients: options.ingredients || name,
    state: options.state || "",
    vegan: options.vegan !== false,
    custom: false
  };
}

const FOODS = [
  makeFood("pollo", "Pechuga de pollo (cocida)", "carne", "protein", "meat", [165, 31, 0, 3.6], { base: 150, slots: ["comida", "cena"], prepMin: 15, state: "cocido", tags: ["pollo", "economico", "rapido"], household: { per: 120, label: "filete", plural: "filetes" } }),
  makeFood("pavo", "Pechuga de pavo (cocida)", "carne", "protein", "meat", [135, 29, 0, 1.6], { base: 150, slots: ["comida", "cena"], prepMin: 15, state: "cocido", tags: ["pavo", "economico"], household: { per: 120, label: "filete", plural: "filetes" } }),
  makeFood("ternera", "Ternera magra (cocida)", "carne", "protein", "meat", [187, 26, 0, 8], { base: 140, slots: ["comida", "cena"], prepMin: 15, state: "cocido", tags: ["carne-roja", "premium"], household: { per: 120, label: "filete", plural: "filetes" } }),
  makeFood("cerdo", "Lomo de cerdo (crudo)", "carne", "protein", "meat", [143, 21, 0, 6], { base: 150, slots: ["comida", "cena"], prepMin: 15, state: "crudo", tags: ["cerdo", "carne-roja", "economico"], household: { per: 150, label: "filete", plural: "filetes" } }),
  makeFood("jamon", "Jamón serrano (curado)", "carne", "protein", "meat", [241, 31, 0.3, 12.5], { base: 60, slots: ["desayuno", "comida", "cena"], prepMin: 0, noCook: true, state: "curado", tags: ["cerdo", "carne-roja", "curado"], household: { per: 15, label: "loncha", plural: "lonchas" } }),

  makeFood("huevo", "Huevo entero (crudo)", "huevos-lacteos", "protein", "egg", [143, 13, 0.7, 9.5], { base: 120, slots: ["desayuno", "comida", "cena"], allergens: ["huevo"], prepMin: 8, state: "crudo", tags: ["huevo", "economico"], household: { per: 50, label: "huevo", plural: "huevos" } }),
  makeFood("clara", "Clara de huevo (cruda)", "huevos-lacteos", "protein", "egg", [52, 11, 0.7, 0.2], { base: 200, slots: ["desayuno", "comida", "cena"], allergens: ["huevo"], prepMin: 5, state: "crudo", tags: ["huevo"], household: { per: 33, label: "clara", plural: "claras" } }),
  makeFood("yogur-griego", "Yogur griego natural", "huevos-lacteos", "protein", "dairy", [97, 9, 3.6, 5], { base: 200, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos", "rapido"], household: { per: 125, label: "yogur", plural: "yogures" } }),
  makeFood("yogur-natural", "Yogur natural", "huevos-lacteos", "protein", "dairy", [61, 3.5, 4.7, 3.3], { base: 200, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos", "economico"], household: { per: 125, label: "yogur", plural: "yogures" } }),
  makeFood("leche", "Leche semidesnatada", "huevos-lacteos", "protein", "dairy", [46, 3.2, 4.8, 1.6], { base: 250, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"], household: { per: 250, label: "vaso", plural: "vasos" } }),
  makeFood("queso-batido", "Queso fresco batido", "huevos-lacteos", "protein", "dairy", [60, 8, 4, 1], { base: 150, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("requeson", "Requesón", "huevos-lacteos", "protein", "dairy", [98, 11, 3.4, 4.3], { base: 100, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("yogur-soja", "Yogur de soja natural", "huevos-lacteos", "protein", "plant", [60, 3.5, 5, 3], { base: 200, slots: ["desayuno", "merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["soja", "vegano"], household: { per: 125, label: "yogur", plural: "yogures" } }),
  makeFood("bebida-soja", "Bebida de soja sin azúcar", "huevos-lacteos", "protein", "plant", [33, 3.3, 0.5, 1.8], { base: 250, slots: ["desayuno", "merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["soja", "vegano"], household: { per: 250, label: "vaso", plural: "vasos" } }),
  makeFood("tofu", "Tofu firme", "legumbres", "protein", "plant", [144, 17, 3, 9], { base: 180, slots: ["desayuno", "comida", "cena"], allergens: ["soja"], prepMin: 10, tags: ["tofu", "soja", "vegano"] }),
  makeFood("tempeh", "Tempeh", "legumbres", "protein", "plant", [192, 20, 8, 11], { base: 150, slots: ["comida", "cena"], allergens: ["soja"], prepMin: 12, tags: ["soja", "vegano"] }),
  makeFood("seitan", "Seitán", "legumbres", "protein", "plant", [141, 25, 5, 2], { base: 150, slots: ["comida", "cena"], allergens: ["gluten"], prepMin: 10, tags: ["vegano"] }),
  makeFood("hummus", "Hummus", "legumbres", "protein", "plant", [166, 8, 14, 10], { base: 80, slots: ["comida", "merienda"], allergens: ["sesamo"], prepMin: 0, noCook: true, tags: ["legumbres", "vegano", "rapido"], household: { per: 20, label: "cucharada", plural: "cucharadas" } }),

  makeFood("salmon", "Salmón (crudo)", "pescado", "protein", "fish", [208, 20, 0, 13], { base: 150, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 15, state: "crudo", tags: ["pescado", "premium"], household: { per: 150, label: "lomo", plural: "lomos" } }),
  makeFood("atun", "Atún al natural (en conserva)", "pescado", "protein", "fish", [116, 26, 0, 1], { base: 120, slots: ["comida", "cena", "merienda"], allergens: ["pescado"], prepMin: 0, noCook: true, state: "conserva", tags: ["pescado", "rapido", "economico"], household: { per: 60, label: "lata escurrida", plural: "latas escurridas" } }),
  makeFood("merluza", "Merluza (cruda)", "pescado", "protein", "fish", [86, 17, 0, 1], { base: 180, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 15, state: "crudo", tags: ["pescado", "economico"], household: { per: 180, label: "filete", plural: "filetes" } }),
  makeFood("gambas", "Gambas (cocidas)", "pescado", "protein", "fish", [99, 24, 0.2, 0.3], { base: 150, slots: ["comida", "cena"], allergens: ["marisco"], prepMin: 10, state: "cocido", tags: ["pescado", "premium"], household: { per: 12, label: "gamba", plural: "gambas" } }),
  makeFood("sardinas", "Sardinas en conserva (escurridas)", "pescado", "protein", "fish", [208, 25, 0, 11], { base: 120, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 0, noCook: true, state: "conserva", tags: ["pescado", "economico"], household: { per: 90, label: "lata escurrida", plural: "latas escurridas" } }),

  makeFood("lentejas", "Lentejas cocidas", "legumbres", "protein", "plant", [116, 9, 20, 0.4], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "rapido", "vegano"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("garbanzos", "Garbanzos cocidos", "legumbres", "protein", "plant", [164, 9, 27, 2.6], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "vegano"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("alubias", "Alubias cocidas", "legumbres", "protein", "plant", [127, 8.7, 22.8, 0.5], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "vegano"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("edamame", "Edamame (cocido)", "legumbres", "protein", "plant", [121, 12, 9, 5], { base: 150, slots: ["comida", "merienda"], allergens: ["soja"], prepMin: 5, state: "cocido", tags: ["soja", "legumbres", "vegano"] }),
  makeFood("guisantes", "Guisantes", "legumbres", "protein", "plant", [81, 5, 14, 0.4], { base: 150, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "vegano", "economico"] }),

  makeFood("arroz", "Arroz blanco cocido", "cereales", "carb", "plant", [130, 2.7, 28, 0.3], { base: 200, slots: ["comida", "cena"], prepMin: 20, tags: ["arroz", "economico"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("arroz-integral", "Arroz integral cocido", "cereales", "carb", "plant", [111, 2.6, 23, 0.9], { base: 200, slots: ["comida", "cena"], prepMin: 25, tags: ["arroz"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("pasta", "Pasta cocida", "cereales", "carb", "plant", [158, 5.8, 31, 0.9], { base: 200, slots: ["comida", "cena"], allergens: ["gluten"], prepMin: 12, tags: ["pasta", "economico"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("pasta-sg", "Pasta sin gluten cocida", "cereales", "carb", "plant", [150, 4, 31, 0.8], { base: 200, slots: ["comida", "cena"], prepMin: 12, tags: ["pasta", "sin-gluten"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("patata", "Patata cocida", "cereales", "carb", "plant", [87, 2, 20, 0.1], { base: 250, slots: ["comida", "cena"], prepMin: 20, tags: ["patata", "economico"], household: { per: 150, label: "patata", plural: "patatas" } }),
  makeFood("boniato", "Boniato cocido", "cereales", "carb", "plant", [90, 2, 21, 0.2], { base: 220, slots: ["comida", "cena"], prepMin: 25, tags: ["boniato", "economico"] }),
  makeFood("pan", "Pan integral", "cereales", "carb", "plant", [252, 12, 43, 3.5], { base: 80, slots: ["desayuno", "merienda", "comida", "cena"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["pan"], household: { per: 40, label: "rebanada", plural: "rebanadas" } }),
  makeFood("pan-sg", "Pan sin gluten", "cereales", "carb", "plant", [250, 5, 50, 3], { base: 80, slots: ["desayuno", "merienda", "comida", "cena"], prepMin: 0, noCook: true, tags: ["pan", "sin-gluten"], household: { per: 40, label: "rebanada", plural: "rebanadas" } }),
  makeFood("avena", "Copos de avena", "cereales", "carb", "plant", [375, 13, 59, 7], { base: 60, slots: ["desayuno", "merienda"], allergens: ["gluten"], prepMin: 5, noCook: true, tags: ["avena"], household: { per: 10, label: "cucharada sopera", plural: "cucharadas soperas" } }),
  makeFood("avena-sg", "Avena sin gluten certificada", "cereales", "carb", "plant", [375, 13, 59, 7], { base: 60, slots: ["desayuno", "merienda"], prepMin: 5, noCook: true, tags: ["avena", "sin-gluten"], household: { per: 10, label: "cucharada sopera", plural: "cucharadas soperas" } }),
  makeFood("quinoa", "Quinoa cocida", "cereales", "carb", "plant", [120, 4.4, 21, 1.9], { base: 200, slots: ["comida", "cena"], prepMin: 20, tags: ["quinoa"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("couscous", "Cuscús cocido", "cereales", "carb", "plant", [112, 3.8, 23, 0.2], { base: 200, slots: ["comida", "cena"], allergens: ["gluten"], prepMin: 8, tags: ["economico"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("tortitas", "Tortitas de maíz", "cereales", "carb", "plant", [387, 8, 78, 3], { base: 30, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["rapido", "sin-gluten"], household: { per: 10, label: "tortita", plural: "tortitas" } }),
  makeFood("platano", "Plátano", "frutas-verduras", "carb", "plant", [89, 1.1, 23, 0.3], { base: 120, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["fruta", "economico"], household: { per: 120, label: "plátano", plural: "plátanos" } }),
  makeFood("datiles", "Dátiles", "frutas-verduras", "carb", "plant", [282, 2.5, 75, 0.4], { base: 30, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta"], household: { per: 8, label: "dátil", plural: "dátiles" } }),
  makeFood("arroz-micro", "Arroz precocido para microondas", "cereales", "carb", "plant", [130, 2.7, 28, 0.3], { base: 250, slots: ["comida", "cena"], prepMin: 2, noCook: true, tags: ["arroz", "rapido"], household: { per: 250, label: "vaso", plural: "vasos" } }),

  makeFood("tomate", "Tomate", "frutas-verduras", "produce", "plant", [18, 0.9, 3.9, 0.2], { base: 150, prepMin: 0, noCook: true, tags: ["verdura", "economico"] }),
  makeFood("lechuga", "Lechuga", "frutas-verduras", "produce", "plant", [15, 1.4, 2.9, 0.2], { base: 100, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["verdura", "economico"] }),
  makeFood("espinaca", "Espinaca", "frutas-verduras", "produce", "plant", [23, 2.9, 3.6, 0.4], { base: 150, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["verdura"] }),
  makeFood("brocoli", "Brócoli", "frutas-verduras", "produce", "plant", [34, 2.8, 6.6, 0.4], { base: 180, slots: ["comida", "cena"], prepMin: 10, tags: ["verdura"] }),
  makeFood("pimiento", "Pimiento", "frutas-verduras", "produce", "plant", [31, 1, 6, 0.3], { base: 150, prepMin: 0, noCook: true, tags: ["verdura"] }),
  makeFood("zanahoria", "Zanahoria", "frutas-verduras", "produce", "plant", [41, 0.9, 9.6, 0.2], { base: 120, prepMin: 0, noCook: true, tags: ["verdura", "economico"] }),
  makeFood("calabacin", "Calabacín", "frutas-verduras", "produce", "plant", [17, 1.2, 3.1, 0.3], { base: 180, slots: ["comida", "cena"], prepMin: 8, tags: ["verdura"] }),
  makeFood("cebolla", "Cebolla", "frutas-verduras", "produce", "plant", [40, 1.1, 9.3, 0.1], { base: 80, slots: ["comida", "cena"], prepMin: 5, tags: ["verdura", "economico"] }),
  makeFood("manzana", "Manzana", "frutas-verduras", "produce", "plant", [52, 0.3, 14, 0.2], { base: 150, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta", "economico"], household: { per: 150, label: "manzana", plural: "manzanas" } }),
  makeFood("naranja", "Naranja", "frutas-verduras", "produce", "plant", [47, 0.9, 12, 0.1], { base: 180, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta", "economico"], household: { per: 180, label: "naranja", plural: "naranjas" } }),
  makeFood("kiwi", "Kiwi", "frutas-verduras", "produce", "plant", [61, 1.1, 15, 0.5], { base: 150, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta"], household: { per: 75, label: "kiwi", plural: "kiwis" } }),
  makeFood("fresas", "Fresas", "frutas-verduras", "produce", "plant", [32, 0.7, 7.7, 0.3], { base: 150, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta"], household: { per: 18, label: "fresa", plural: "fresas" } }),
  makeFood("arandanos", "Arándanos", "frutas-verduras", "produce", "plant", [57, 0.7, 14, 0.3], { base: 100, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta", "premium"] }),
  makeFood("pepino", "Pepino", "frutas-verduras", "produce", "plant", [15, 0.7, 3.6, 0.1], { base: 150, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["verdura", "economico"] }),
  makeFood("champinones", "Champiñones", "frutas-verduras", "produce", "plant", [22, 3.1, 3.3, 0.3], { base: 150, slots: ["comida", "cena"], prepMin: 8, tags: ["verdura"] }),
  makeFood("aguacate", "Aguacate", "frutas-verduras", "fat", "plant", [160, 2, 9, 15], { base: 80, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["grasa"], household: { per: 150, label: "aguacate", plural: "aguacates" } }),

  makeFood("aceite", "Aceite de oliva virgen extra", "grasas", "fat", "plant", [884, 0, 0, 100], { base: 10, min: 3, max: 40, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["aceite"], household: { per: 5, label: "cucharadita", plural: "cucharaditas" } }),
  makeFood("almendras", "Almendras", "frutos-secos", "fat", "plant", [579, 21, 22, 50], { base: 25, slots: ALL_SLOTS, allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("nueces", "Nueces", "frutos-secos", "fat", "plant", [654, 15, 14, 65], { base: 25, slots: ALL_SLOTS, allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"], household: { per: 4, label: "nuez", plural: "nueces" } }),
  makeFood("cacahuetes", "Cacahuetes", "frutos-secos", "fat", "plant", [567, 26, 16, 49], { base: 25, slots: ALL_SLOTS, allergens: ["cacahuete"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("chia", "Semillas de chía", "grasas", "fat", "plant", [486, 17, 42, 31], { base: 15, max: 40, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("crema-cacahuete", "Crema de cacahuete", "grasas", "fat", "plant", [588, 25, 20, 50], { base: 20, max: 50, slots: ALL_SLOTS, allergens: ["cacahuete"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("aceitunas", "Aceitunas", "frutas-verduras", "fat", "plant", [115, 0.8, 6, 11], { base: 40, max: 100, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["grasa", "economico"] }),
  makeFood("pipas", "Semillas de girasol", "grasas", "fat", "plant", [584, 21, 20, 51], { base: 20, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("tahini", "Tahini", "grasas", "fat", "plant", [595, 17, 21, 54], { base: 15, slots: ALL_SLOTS, allergens: ["sesamo"], prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("muslo-pollo", "Muslo de pollo (crudo)", "carne", "protein", "meat", [119,19.7,0,4.2], { base: 150, slots: ["comida","cena"], prepMin: 15, tags: ["pollo","economico"], household: {per: 150, label: "muslo", plural: "muslos"}, state: "crudo" }),
  makeFood("pavo-lonchas", "Pavo en lonchas (cocido)", "carne", "protein", "meat", [105,17,2,3], { traces: ["lactosa", "soja", "gluten"], ingredients: "Pechuga de pavo cocida, almidón, sal. Los fiambres suelen llevar proteína de leche, soja o gluten: revisa la etiqueta.", base: 50, slots: ["desayuno","comida","merienda","cena"], prepMin: 0, noCook: true, tags: ["pavo","rapido"], household: {per: 20, label: "loncha", plural: "lonchas"}, state: "cocido" }),
  makeFood("conejo", "Conejo (crudo)", "carne", "protein", "meat", [133,20,0,5.5], { base: 150, slots: ["comida","cena"], prepMin: 20, tags: ["economico"], state: "crudo" }),
  makeFood("carne-picada-pavo", "Carne picada de pavo (cruda)", "carne", "protein", "meat", [149,20,0,7.5], { base: 130, slots: ["comida","cena"], prepMin: 12, tags: ["pavo","economico","rapido"], state: "crudo" }),
  makeFood("cordero-magro", "Cordero magro (crudo)", "carne", "protein", "meat", [162,20,0,9], { base: 140, slots: ["comida","cena"], prepMin: 20, tags: ["carne-roja","premium"], state: "crudo" }),
  makeFood("bacalao", "Bacalao fresco (crudo)", "pescado", "protein", "fish", [82,18,0,0.7], { base: 180, slots: ["comida","cena"], allergens: ["pescado"], prepMin: 15, tags: ["pescado","economico"], state: "crudo" }),
  makeFood("dorada", "Dorada (cruda)", "pescado", "protein", "fish", [96,19.8,0,2], { base: 180, slots: ["comida","cena"], allergens: ["pescado"], prepMin: 18, tags: ["pescado"], state: "crudo" }),
  makeFood("caballa", "Caballa (cruda)", "pescado", "protein", "fish", [205,19,0,14], { base: 130, slots: ["comida","cena"], allergens: ["pescado"], prepMin: 15, tags: ["pescado","economico"], state: "crudo" }),
  makeFood("boquerones", "Boquerones (crudos)", "pescado", "protein", "fish", [131,20,0,5.5], { base: 130, slots: ["comida","cena"], allergens: ["pescado"], prepMin: 12, tags: ["pescado","economico"], state: "crudo" }),
  makeFood("mejillones", "Mejillones (cocidos)", "pescado", "protein", "fish", [172,24,7.4,4.5], { base: 120, slots: ["comida","cena"], allergens: ["moluscos"], prepMin: 5, noCook: true, tags: ["pescado","economico","rapido"], state: "cocido" }),
  makeFood("calamar", "Calamar (crudo)", "pescado", "protein", "fish", [92,15.6,3.1,1.4], { base: 150, slots: ["comida","cena"], allergens: ["moluscos"], prepMin: 12, tags: ["pescado","economico"], state: "crudo" }),
  makeFood("atun-aceite", "Atún en aceite de oliva (escurrido)", "pescado", "protein", "fish", [186,25,0,9], { base: 120, slots: ["comida","cena","merienda"], allergens: ["pescado"], prepMin: 0, noCook: true, tags: ["pescado","rapido"], household: {per: 60, label: "lata escurrida", plural: "latas escurridas"}, state: "conserva" }),
  makeFood("trucha", "Trucha (cruda)", "pescado", "protein", "fish", [141,20,0,6], { base: 150, slots: ["comida","cena"], allergens: ["pescado"], prepMin: 15, tags: ["pescado","premium"], state: "crudo" }),
  makeFood("pulpo", "Pulpo (cocido)", "pescado", "protein", "fish", [164,29.8,2.2,2.2], { base: 130, slots: ["comida","cena"], allergens: ["moluscos"], prepMin: 5, noCook: true, tags: ["pescado","premium","rapido"], state: "cocido" }),
  makeFood("queso-fresco", "Queso fresco", "huevos-lacteos", "protein", "dairy", [174,13,2,13], { base: 100, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("mozzarella", "Mozzarella", "huevos-lacteos", "protein", "dairy", [280,18,3,22], { base: 80, slots: ["comida","cena"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("queso-curado", "Queso curado", "huevos-lacteos", "protein", "dairy", [402,29,1.5,31], { base: 30, slots: ["desayuno","comida","cena"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos","curado","complemento"], household: {per: 20, label: "loncha", plural: "lonchas"} }),
  makeFood("kefir", "Kéfir natural", "huevos-lacteos", "protein", "dairy", [61,3.5,4.5,3.3], { base: 200, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"], household: {per: 200, label: "vaso", plural: "vasos"} }),
  makeFood("skyr", "Skyr natural", "huevos-lacteos", "protein", "dairy", [63,11,3.5,0.2], { base: 150, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos","rapido"], household: {per: 150, label: "vaso", plural: "vasos"} }),
  makeFood("cuajada", "Cuajada", "huevos-lacteos", "protein", "dairy", [98,6,5,6], { base: 125, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"], household: {per: 125, label: "vaso", plural: "vasos"} }),
  makeFood("leche-entera", "Leche entera", "huevos-lacteos", "protein", "dairy", [63,3.2,4.7,3.6], { base: 250, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"], household: {per: 250, label: "vaso", plural: "vasos"} }),
  makeFood("queso-cabra", "Queso de cabra curado", "huevos-lacteos", "protein", "dairy", [364,21,0.5,30], { base: 30, slots: ["comida","merienda","cena"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos","curado","premium","complemento"], household: {per: 20, label: "loncha", plural: "lonchas"} }),
  makeFood("soja-texturizada", "Soja texturizada (seca)", "legumbres", "protein", "plant", [336,50,30,1], { base: 40, slots: ["comida","cena"], allergens: ["soja"], prepMin: 15, tags: ["soja","vegano","economico"] }),
  makeFood("lentejas-rojas", "Lentejas rojas (secas)", "legumbres", "protein", "plant", [327,24,55,1.5], { base: 60, slots: ["comida","cena"], prepMin: 25, tags: ["legumbres","vegano","economico"] }),
  makeFood("altramuces", "Altramuces (en salmuera, escurridos)", "legumbres", "protein", "plant", [119,15.6,9.5,2.9], { base: 100, slots: ["comida","merienda","cena"], prepMin: 0, noCook: true, tags: ["legumbres","vegano","rapido"], allergens: ["altramuces"] }),
  makeFood("cuscus-integral", "Cuscús integral (cocido)", "cereales", "carb", "plant", [124,4.5,24,0.7], { base: 200, slots: ["comida","cena"], allergens: ["gluten"], prepMin: 8, tags: ["economico"], household: {per: 200, label: "plato", plural: "platos"} }),
  makeFood("pan-centeno", "Pan de centeno", "cereales", "carb", "plant", [259,8.5,48,3.3], { base: 80, slots: ["desayuno","merienda","comida","cena"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["pan"], household: {per: 40, label: "rebanada", plural: "rebanadas"} }),
  makeFood("tortilla-trigo", "Tortilla de trigo", "cereales", "carb", "plant", [310,8,51,8], { base: 60, slots: ["comida","cena"], allergens: ["gluten"], prepMin: 2, tags: ["pan","rapido"], household: {per: 40, label: "tortilla", plural: "tortillas"} }),
  makeFood("copos-maiz", "Copos de maíz", "cereales", "carb", "plant", [357,7.5,84,0.4], { ingredients: "Maíz, azúcar, extracto de malta de cebada (contiene gluten), sal", base: 40, slots: ["desayuno","merienda"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["rapido"] }),
  makeFood("galletas-arroz", "Galletas de arroz", "cereales", "carb", "plant", [383,7.5,82,2.8], { base: 20, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["rapido","sin-gluten"], household: {per: 9, label: "galleta", plural: "galletas"} }),
  makeFood("pasta-integral", "Pasta integral (cocida)", "cereales", "carb", "plant", [124,5,26,0.8], { base: 200, slots: ["comida","cena"], allergens: ["gluten"], prepMin: 12, tags: ["pasta","economico"], household: {per: 200, label: "plato", plural: "platos"} }),
  makeFood("noodles-arroz", "Fideos de arroz (cocidos)", "cereales", "carb", "plant", [109,1.8,25,0.2], { base: 200, slots: ["comida","cena"], prepMin: 5, tags: ["pasta","sin-gluten","rapido"] }),
  makeFood("pan-pita", "Pan de pita", "cereales", "carb", "plant", [275,9,55,2], { base: 80, slots: ["comida","cena"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["pan"], household: {per: 60, label: "pita", plural: "pitas"} }),
  makeFood("uva", "Uva", "frutas-verduras", "produce", "plant", [69,0.7,18,0.2], { base: 150, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta"] }),
  makeFood("melon", "Melón", "frutas-verduras", "produce", "plant", [34,0.8,8,0.2], { base: 200, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta","economico"], household: {per: 200, label: "tajada", plural: "tajadas"} }),
  makeFood("sandia", "Sandía", "frutas-verduras", "produce", "plant", [31,0.6,7.6,0.2], { base: 250, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta","economico"], household: {per: 250, label: "tajada", plural: "tajadas"} }),
  makeFood("pera", "Pera", "frutas-verduras", "produce", "plant", [57,0.4,15,0.1], { base: 150, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta","economico"], household: {per: 150, label: "pera", plural: "peras"} }),
  makeFood("melocoton", "Melocotón", "frutas-verduras", "produce", "plant", [39,0.9,9.5,0.3], { base: 150, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta"], household: {per: 150, label: "melocotón", plural: "melocotones"} }),
  makeFood("mango", "Mango", "frutas-verduras", "produce", "plant", [60,0.8,15,0.4], { base: 150, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta","premium"], household: {per: 200, label: "mango", plural: "mangos"} }),
  makeFood("pina", "Piña", "frutas-verduras", "produce", "plant", [50,0.5,13,0.1], { base: 150, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta"], household: {per: 150, label: "rodaja", plural: "rodajas"} }),
  makeFood("frambuesa", "Frambuesa", "frutas-verduras", "produce", "plant", [52,1.2,12,0.7], { base: 100, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["fruta","premium"] }),
  makeFood("berenjena", "Berenjena (cocida)", "frutas-verduras", "produce", "plant", [28,1.2,6,0.2], { base: 180, slots: ["comida","cena"], prepMin: 12, tags: ["verdura","economico"] }),
  makeFood("coliflor", "Coliflor (cocida)", "frutas-verduras", "produce", "plant", [25,1.9,4,0.3], { base: 180, slots: ["comida","cena"], prepMin: 10, tags: ["verdura","economico"] }),
  makeFood("judias-verdes", "Judías verdes (cocidas)", "frutas-verduras", "produce", "plant", [31,2.4,4.5,0.3], { base: 180, slots: ["comida","cena"], prepMin: 10, tags: ["verdura","economico"] }),
  makeFood("esparrago", "Espárrago verde (cocido)", "frutas-verduras", "produce", "plant", [23,2.2,3.5,0.2], { base: 150, slots: ["comida","cena"], prepMin: 8, tags: ["verdura"] }),
  makeFood("remolacha", "Remolacha (cocida)", "frutas-verduras", "produce", "plant", [44,1.7,10,0.2], { base: 100, slots: ["comida","cena"], prepMin: 5, noCook: true, tags: ["verdura"] }),
  makeFood("maiz-dulce", "Maíz dulce (cocido)", "frutas-verduras", "produce", "plant", [96,3.4,21,1.2], { base: 100, slots: ["comida","cena"], prepMin: 5, noCook: true, tags: ["verdura","economico"] }),
  makeFood("calabaza", "Calabaza (cocida)", "frutas-verduras", "produce", "plant", [30,1,6,0.2], { base: 200, slots: ["comida","cena"], prepMin: 15, tags: ["verdura","economico"] }),
  makeFood("pistachos", "Pistachos", "frutos-secos", "fat", "plant", [560,20,28,45], { base: 25, slots: ["desayuno","comida","merienda","cena"], allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("anacardos", "Anacardos", "frutos-secos", "fat", "plant", [553,18,30,44], { base: 25, slots: ["desayuno","comida","merienda","cena"], allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("avellanas", "Avellanas", "frutos-secos", "fat", "plant", [628,15,17,61], { base: 25, slots: ["desayuno","comida","merienda","cena"], allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("semillas-calabaza", "Semillas de calabaza", "grasas", "fat", "plant", [559,30,11,49], { base: 20, slots: ["desayuno","comida","merienda","cena"], prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("lino", "Semillas de lino", "grasas", "fat", "plant", [534,18,29,42], { base: 15, slots: ["desayuno","comida","merienda","cena"], prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("sesamo", "Semillas de sésamo", "grasas", "fat", "plant", [573,17.7,23,49.7], { base: 15, slots: ["desayuno","comida","merienda","cena"], allergens: ["sesamo"], prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("chocolate-85", "Chocolate negro 85 %", "otros", "fat", "plant", [592,9,22,50], { traces: ["lactosa", "frutos-secos"], ingredients: "Cacao, manteca de cacao, azúcar, lecitina de soja. Puede contener trazas de leche y frutos de cáscara.", base: 20, slots: ["desayuno","merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["grasa","premium","complemento"], household: {per: 20, label: "onza", plural: "onzas"} }),
  makeFood("miel", "Miel", "otros", "carb", "plant", [304,0.3,82,0], { base: 15, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["rapido","complemento"], household: {per: 10, label: "cucharadita", plural: "cucharaditas"}, vegan: false }),
  makeFood("mermelada", "Mermelada", "otros", "carb", "plant", [250,0.4,60,0.1], { base: 20, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["rapido","complemento"], household: {per: 15, label: "cucharada", plural: "cucharadas"} }),
  makeFood("aceite-coco", "Aceite de coco", "grasas", "fat", "plant", [892,0,0,100], { base: 10, min: 3, max: 30, slots: ["desayuno","comida","cena"], prepMin: 0, noCook: true, tags: ["aceite"] }),
  makeFood("palomitas", "Palomitas de maíz", "otros", "carb", "plant", [387,12,78,4], { base: 30, slots: ["merienda"], prepMin: 5, tags: ["rapido","sin-gluten"], household: {per: 30, label: "bol", plural: "boles"} }),
  makeFood("bebida-avena", "Bebida de avena", "huevos-lacteos", "carb", "plant", [46,0.6,7.5,1.5], { base: 250, slots: ["desayuno","merienda"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["avena","vegano","rapido","complemento"], household: {per: 250, label: "vaso", plural: "vasos"}, max: 400 }),
  makeFood("bebida-almendra", "Bebida de almendra sin azúcar", "huevos-lacteos", "fat", "plant", [24,0.5,1.5,1.6], { base: 250, slots: ["desayuno","comida"], allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["vegano","rapido","complemento","frutos-secos"], household: {per: 250, label: "vaso", plural: "vasos"}, max: 400 }),
  makeFood("yogur-coco", "Yogur vegetal de coco", "huevos-lacteos", "fat", "plant", [105,1,12,6], { base: 125, slots: ["desayuno","comida"], prepMin: 0, noCook: true, tags: ["vegano","complemento"], household: {per: 125, label: "vaso", plural: "vasos"}, max: 250 }),
  makeFood("proteina-guisante", "Proteína de guisante en polvo (suplemento)", "otros", "protein", "plant", [375,75,8,3], { base: 30, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["suplemento","vegano","rapido"], household: {per: 30, label: "cazo", plural: "cazos"} }),
  makeFood("proteina-whey", "Proteína de suero de leche en polvo (suplemento)", "otros", "protein", "dairy", [400,78,7,5], { base: 30, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["suplemento","lacteos","rapido"], household: {per: 30, label: "cazo", plural: "cazos"} }),
  makeFood("bebida-arroz", "Bebida de arroz", "huevos-lacteos", "carb", "plant", [47,0.3,9.2,1], { base: 250, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["vegano","rapido","complemento"], household: {per: 250, label: "vaso", plural: "vasos"}, max: 400 }),
];

// ---------------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------------

function num(value, fallback) {
  if (typeof value === "number" && isFinite(value)) return value;
  if (value === null || value === undefined || value === "") return fallback === undefined ? 0 : fallback;
  const parsed = parseFloat(String(value).replace(",", "."));
  return isFinite(parsed) ? parsed : (fallback === undefined ? 0 : fallback);
}

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function roundTo(value, step) { const s = step || 1; return Math.round(value / s) * s; }
function round1(value) { return Math.round(value * 10) / 10; }
function asArray(value) { return Array.isArray(value) ? value : []; }
function uniqueStrings(value) { return Array.from(new Set(asArray(value).filter(function (x) { return typeof x === "string" && x.length > 0; }))); }
function isObj(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function isPlainObject(value) {
  if (!isObj(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
const BAD_KEYS = ["__proto__", "constructor", "prototype"];
function badKey(key) { return BAD_KEYS.indexOf(key) >= 0; }
function lowerFirst(text) { const s = String(text || ""); return s.charAt(0).toLowerCase() + s.slice(1); }
function newId(prefix) { return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7); }

function escapeHTML(value) {
  const apos = String.fromCharCode(39);
  return String(value == null ? "" : value)
    .split("&").join("&amp;")
    .split("<").join("&lt;")
    .split(">").join("&gt;")
    .split(String.fromCharCode(34)).join("&quot;")
    .split(apos).join("&#39;");
}

function norm(value) { return String(value == null ? "" : value).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
function fmt(value, digits) {
  const n = num(value);
  try { return n.toLocaleString("es-ES", { maximumFractionDigits: digits == null ? 0 : digits }); }
  catch (error) { return String(Math.round(n * 100) / 100); }
}
function fmt1(value) { return fmt(value, 1); }

function isDigits(value) {
  const text = String(value == null ? "" : value);
  if (!text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charAt(i) < "0" || text.charAt(i) > "9") return false;
  }
  return true;
}

function validDate(value) {
  if (typeof value !== "string" || value.length !== 10 || value.charAt(4) !== "-" || value.charAt(7) !== "-") return false;
  if (!isDigits(value.slice(0, 4)) || !isDigits(value.slice(5, 7)) || !isDigits(value.slice(8, 10))) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function isoOf(d) {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + month + "-" + day;
}
function todayISO() { return isoOf(new Date()); }
function shiftDate(value, by) {
  if (!validDate(value)) return value;
  const d = new Date(value + "T12:00:00");
  d.setDate(d.getDate() + by);
  return isoOf(d);
}

function displayDate(value) {
  if (!validDate(value)) return value || "";
  const date = new Date(value + "T12:00:00");
  try {
    const text = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" }).format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch (error) { return value; }
}

function shortDate(value) {
  if (!validDate(value)) return value || "";
  const date = new Date(value + "T12:00:00");
  try {
    const text = new Intl.DateTimeFormat("es-ES", { weekday: "short", day: "numeric" }).format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch (error) { return value; }
}

function weekdayMondayIndex(value) {
  if (!validDate(value)) return 0;
  const date = new Date(value + "T12:00:00");
  return (date.getDay() + 6) % 7;
}

function normalizeDay(value) { return DAYS[value] ? value : "rest"; }

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

function createNutritionState() {
  return {
    version: 1,
    onboarded: false,
    prefs: {
      diet: "omnivoro",
      availability: Object.keys(GROUPS),
      kitchen: "completa",
      budget: "normal",
      cookingTime: 30,
      mealsPerDay: 4,
      goal: "mantener",
      allergens: [],
      customAllergies: "",
      avoidTags: [],
      likeTags: [],
      avoidFoodIds: [],
      supplements: [],
      targetMode: "auto",
      manualTargets: { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    },
    customFoods: [],
    log: {},
    water: {},
    waterSteps: {},
    favorites: [],
    variants: {},
    shopping: createShoppingState(),
    ui: { view: "today", onboardStep: 0, logDate: "" }
  };
}

function inferredCustomAllergens(kind, values) {
  const allergens = uniqueStrings(values).filter(function (id) { return ALLERGEN_IDS.indexOf(id) >= 0; });
  const add = function (id) { if (allergens.indexOf(id) < 0) allergens.push(id); };
  if (kind === "dairy") add("lactosa");
  if (kind === "egg") add("huevo");
  if (kind === "fish") add("pescado");
  return allergens;
}

function normalizeCustomFood(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim().slice(0, 120);
  if (!name) return null;
  const group = GROUPS[raw.group] ? raw.group : "otros";
  const roles = ["protein", "carb", "fat", "produce"];
  const role = roles.indexOf(raw.role) >= 0 ? raw.role : "protein";
  const kinds = ["plant", "dairy", "egg", "meat", "fish", "unknown"];
  const kind = kinds.indexOf(raw.kind) >= 0 ? raw.kind : "unknown";
  const base = clamp(num(raw.base, 100), 10, 500);
  const slots = uniqueStrings(raw.slots).filter(function (slot) { return SLOTS[slot]; });
  const allergens = uniqueStrings(raw.allergens).filter(function (id) { return ALLERGEN_IDS.indexOf(id) >= 0; });
  const traces = uniqueStrings(raw.traces).filter(function (id) { return ALLERGEN_IDS.indexOf(id) >= 0 && allergens.indexOf(id) < 0; });
  const tags = uniqueStrings(raw.tags).slice(0, 12);
  const min = clamp(num(raw.min, Math.round(base * 0.35)), 1, 2000);
  const max = clamp(num(raw.max, Math.round(base * (role === "carb" ? 3.5 : 2.5))), min + 1, 2000);
  return {
    id: String(raw.id || "custom-" + index),
    name: name,
    brand: String(raw.brand || "").slice(0, 80),
    group: group,
    role: role,
    kind: kind,
    kcal: clamp(num(raw.kcal), 0, 900),
    protein: clamp(num(raw.protein), 0, 100),
    carbs: clamp(num(raw.carbs), 0, 100),
    fat: clamp(num(raw.fat), 0, 100),
    allergens: allergens,
    traces: traces,
    slots: slots.length ? slots : ALL_SLOTS.slice(),
    base: base,
    min: min,
    max: max,
    household: null,
    tags: tags,
    prepMin: clamp(num(raw.prepMin, 10), 0, 240),
    noCook: !!raw.noCook,
    ingredients: String(raw.ingredients || raw.notes || name).slice(0, 400),
    notes: String(raw.notes || "").slice(0, 400),
    barcode: raw.barcode ? String(raw.barcode).slice(0, 32) : "",
    source: raw.source === "openfoodfacts" ? "openfoodfacts" : "manual",
    dietOk: !!raw.dietOk,
    vegan: true,
    custom: true
  };
}

// Copia segura de un objeto de ajustes: ignora claves peligrosas.
function safeCopy(target, source) {
  if (!isObj(source)) return target;
  Object.keys(source).forEach(function (key) { if (!badKey(key)) target[key] = source[key]; });
  return target;
}

// Mapa fecha -> valor, descartando fechas inválidas o valores que `clean` rechaza (null).
function cleanDateMap(source, clean) {
  const out = {};
  if (!isObj(source)) return out;
  Object.keys(source).forEach(function (key) {
    if (badKey(key) || !validDate(key)) return;
    const value = clean(source[key]);
    if (value !== null && value !== undefined) out[key] = value;
  });
  return out;
}

// Asegura que cada entrada del registro tiene un id único (los datos antiguos no lo tenían):
// así editar o borrar no depende de la posición en la lista. Descarta entradas que no son objetos.
function ensureLogIds(log) {
  if (!isObj(log)) return {};
  const seen = Object.create(null);
  Object.keys(log).forEach(function (date) {
    if (badKey(date)) { delete log[date]; return; }
    if (!validDate(date) || !Array.isArray(log[date])) return;
    log[date] = log[date].filter(isObj);
    log[date].forEach(function (entry) {
      let id = entry.id === undefined || entry.id === null ? "" : String(entry.id);
      if (!id || seen[id]) { id = newId("log"); while (seen[id]) id = newId("log"); }
      entry.id = id;
      seen[id] = true;
    });
  });
  return log;
}

function getNs(ctx) {
  if (!ctx) return createNutritionState();
  if (!ctx.state || typeof ctx.state !== "object") ctx.state = {};
  if (!isObj(ctx.state[NUTRI_KEY])) ctx.state[NUTRI_KEY] = createNutritionState();
  const ns = ctx.state[NUTRI_KEY];
  const defaults = createNutritionState();
  ns.prefs = safeCopy(safeCopy({}, defaults.prefs), ns.prefs);
  const prefs = ns.prefs;
  if (!DIETS[prefs.diet]) prefs.diet = "omnivoro";
  if (!Array.isArray(prefs.availability)) prefs.availability = defaults.prefs.availability.slice();
  prefs.availability = uniqueStrings(prefs.availability).filter(function (id) { return GROUPS[id]; });
  if (!KITCHENS[prefs.kitchen]) prefs.kitchen = "completa";
  if (!BUDGETS[prefs.budget]) prefs.budget = "normal";
  if (!GOALS[prefs.goal]) prefs.goal = "mantener";
  prefs.cookingTime = clamp(num(prefs.cookingTime, 30), 5, 120);
  prefs.mealsPerDay = [3, 4, 5].indexOf(num(prefs.mealsPerDay, 4)) >= 0 ? num(prefs.mealsPerDay, 4) : 4;
  prefs.allergens = uniqueStrings(prefs.allergens).filter(function (id) { return ALLERGEN_IDS.indexOf(id) >= 0; });
  prefs.customAllergies = String(prefs.customAllergies || "").slice(0, 300);
  prefs.avoidTags = uniqueStrings(prefs.avoidTags);
  prefs.likeTags = uniqueStrings(prefs.likeTags);
  prefs.avoidFoodIds = uniqueStrings(prefs.avoidFoodIds);
  prefs.targetMode = prefs.targetMode === "manual" ? "manual" : "auto";
  prefs.manualTargets = safeCopy({ kcal: 0, protein: 0, carbs: 0, fat: 0 }, prefs.manualTargets);
  prefs.supplements = asArray(prefs.supplements).map(function (entry) {
    if (typeof entry === "string") return { id: entry, name: SUPPLEMENT_BY_ID[entry] ? SUPPLEMENT_BY_ID[entry].name : "", enabled: true, dose: "", notes: "" };
    if (!entry || !entry.id) return null;
    const id = String(entry.id);
    const meta = SUPPLEMENT_BY_ID[id];
    // Los del catálogo no se pueden renombrar: así los nombres antiguos (en inglés) se actualizan solos.
    return { id: id, name: meta ? meta.name : String(entry.name || ""), enabled: entry.enabled !== false, dose: String(entry.dose || ""), notes: String(entry.notes || "") };
  }).filter(Boolean);
  ns.customFoods = asArray(ns.customFoods).map(normalizeCustomFood).filter(Boolean);
  ns.log = ensureLogIds(ns.log);
  ns.water = cleanDateMap(ns.water, function (value) {
    const ml = Math.round(num(value, 0));
    return ml > 0 ? clamp(ml, 1, 20000) : null;
  });
  ns.waterSteps = cleanDateMap(ns.waterSteps, function (value) {
    const steps = asArray(value).map(function (v) { return Math.round(num(v, 0)); }).filter(function (v) { return v > 0 && v <= 5000; }).slice(-30);
    return steps.length ? steps : null;
  });
  ns.favorites = uniqueStrings(ns.favorites).slice(0, 500);
  ns.variants = cleanDateMap(ns.variants, function (value) {
    if (!isObj(value)) return null;
    const out = {};
    Object.keys(value).forEach(function (key) {
      if (badKey(key)) return;
      const n = Math.round(num(value[key], 0));
      if (n > 0 && n < 100000) out[key] = n;
    });
    return Object.keys(out).length ? out : null;
  });
  ns.shopping = normalizeShopping(ns.shopping);
  ns.ui = safeCopy(safeCopy({}, defaults.ui), ns.ui);
  if (VIEWS.indexOf(ns.ui.view) < 0) ns.ui.view = "today";
  if (typeof ns.onboarded !== "boolean") ns.onboarded = false;
  return ns;
}

// Validación de la forma interna de state.nutrition (para importaciones y carga).
const MAX_LIST = 5000;
const MAX_GRAMS = 5000; // gramos máximos por entrada del registro
const MAX_STRING = 20000;
const MAX_DEPTH = 8;
const MAX_NODES = 2000000;

function scanValue(value, depth, counter) {
  counter.nodes += 1;
  if (counter.nodes > MAX_NODES || depth > MAX_DEPTH) return false;
  if (value === null || value === undefined || typeof value === "boolean") return true;
  if (typeof value === "number") return isFinite(value);
  if (typeof value === "string") return value.length <= MAX_STRING;
  if (Array.isArray(value)) {
    if (value.length > MAX_LIST) return false;
    for (let i = 0; i < value.length; i += 1) if (!scanValue(value[i], depth + 1, counter)) return false;
    return true;
  }
  if (isPlainObject(value)) {
    const keys = Object.getOwnPropertyNames(value);
    if (keys.length > MAX_LIST) return false;
    for (let i = 0; i < keys.length; i += 1) {
      if (badKey(keys[i])) return false;
      if (!scanValue(value[keys[i]], depth + 1, counter)) return false;
    }
    return true;
  }
  return false;
}

function numberIn(value, min, max) { return typeof value === "number" && isFinite(value) && value >= min && value <= max; }
function optionalNumberIn(obj, key, min, max) { return obj[key] === undefined || numberIn(obj[key], min, max); }
function optionalString(obj, key) { return obj[key] === undefined || typeof obj[key] === "string"; }
function stringList(value) { return Array.isArray(value) && value.length <= MAX_LIST && value.every(function (x) { return typeof x === "string"; }); }

function validLogEntry(entry) {
  if (!isPlainObject(entry)) return false;
  if (!optionalNumberIn(entry, "grams", 0, 10000)) return false;
  if (!optionalNumberIn(entry, "kcal", 0, 20000) || !optionalNumberIn(entry, "protein", 0, 5000) || !optionalNumberIn(entry, "carbs", 0, 5000) || !optionalNumberIn(entry, "fat", 0, 5000)) return false;
  if (!optionalString(entry, "name") || !optionalString(entry, "meal") || !optionalString(entry, "foodId") || !optionalString(entry, "id")) return false;
  if (entry.per100 !== undefined) {
    const p = entry.per100;
    if (!isPlainObject(p)) return false;
    if (!optionalNumberIn(p, "kcal", 0, 1000) || !optionalNumberIn(p, "protein", 0, 150) || !optionalNumberIn(p, "carbs", 0, 150) || !optionalNumberIn(p, "fat", 0, 150)) return false;
  }
  return true;
}

function validDateMap(map, check) {
  if (!isPlainObject(map)) return false;
  const keys = Object.keys(map);
  if (keys.length > MAX_LIST) return false;
  return keys.every(function (key) { return validDate(key) && check(map[key]); });
}

function validCustomFood(food) {
  if (!isPlainObject(food)) return false;
  if (food.name !== undefined && typeof food.name !== "string") return false;
  return optionalNumberIn(food, "kcal", 0, 1000) && optionalNumberIn(food, "protein", 0, 1000) && optionalNumberIn(food, "carbs", 0, 1000) && optionalNumberIn(food, "fat", 0, 1000) &&
    optionalNumberIn(food, "base", 0, 5000) && optionalNumberIn(food, "min", 0, 5000) && optionalNumberIn(food, "max", 0, 5000);
}

export function isValidNutritionState(value) {
  if (value === undefined || value === null) return true;
  if (!isPlainObject(value)) return false;
  if (!scanValue(value, 0, { nodes: 0 })) return false;
  if (value.log !== undefined && !validDateMap(value.log, function (entries) { return Array.isArray(entries) && entries.length <= MAX_LIST && entries.every(validLogEntry); })) return false;
  if (value.water !== undefined && !validDateMap(value.water, function (ml) { return numberIn(ml, 0, 20000); })) return false;
  if (value.waterSteps !== undefined && !validDateMap(value.waterSteps, function (steps) { return Array.isArray(steps) && steps.length <= MAX_LIST && steps.every(function (s) { return numberIn(s, 0, 20000); }); })) return false;
  if (value.variants !== undefined && !validDateMap(value.variants, function (v) { return isPlainObject(v) && Object.keys(v).every(function (k) { return numberIn(v[k], 0, 1000000); }); })) return false;
  if (value.customFoods !== undefined && !(Array.isArray(value.customFoods) && value.customFoods.length <= MAX_LIST && value.customFoods.every(validCustomFood))) return false;
  if (value.favorites !== undefined && !stringList(value.favorites)) return false;
  if (!isValidShopping(value.shopping)) return false;
  if (value.ui !== undefined && !isPlainObject(value.ui)) return false;
  if (value.onboarded !== undefined && typeof value.onboarded !== "boolean") return false;
  if (value.prefs !== undefined) {
    const p = value.prefs;
    if (!isPlainObject(p)) return false;
    if (["allergens", "availability", "avoidTags", "likeTags", "avoidFoodIds"].some(function (key) { return p[key] !== undefined && !stringList(p[key]); })) return false;
    if (p.supplements !== undefined && !(Array.isArray(p.supplements) && p.supplements.every(function (s) { return typeof s === "string" || isPlainObject(s); }))) return false;
    if (p.manualTargets !== undefined) {
      const m = p.manualTargets;
      if (!isPlainObject(m) || ["kcal", "protein", "carbs", "fat"].some(function (key) { return !optionalNumberIn(m, key, 0, 100000); })) return false;
    }
    if (!optionalNumberIn(p, "cookingTime", 0, 1000) || !optionalNumberIn(p, "mealsPerDay", 0, 50)) return false;
    if (!optionalString(p, "customAllergies") || !optionalString(p, "diet") || !optionalString(p, "goal")) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Objetivos e hidratación
// ---------------------------------------------------------------------------

function profileWeight(ctx) {
  const profile = ctx && ctx.state && ctx.state.profile;
  const weight = num(profile && profile.weight, 0);
  return weight >= 30 && weight <= 250 ? weight : 70;
}

function hasProfileWeight(ctx) {
  const profile = ctx && ctx.state && ctx.state.profile;
  const weight = num(profile && profile.weight, 0);
  return weight >= 30 && weight <= 250;
}

const TARGET_RULES = {
  strength: { protein: 1.8, fat: 0.9, carbs: 5.0 },
  core: { protein: 1.7, fat: 0.9, carbs: 4.5 },
  football: { protein: 1.7, fat: 0.9, carbs: 6.0 },
  match: { protein: 1.8, fat: 0.8, carbs: 7.0 },
  activation: { protein: 1.6, fat: 0.9, carbs: 4.0 },
  recovery: { protein: 1.8, fat: 0.9, carbs: 5.0 },
  rest: { protein: 1.5, fat: 1.0, carbs: 3.0 }
};

function targetsFor(profile, prefs, day) {
  const rules = TARGET_RULES[normalizeDay(day)] || TARGET_RULES.rest;
  const weight = clamp(num(profile && profile.weight, 70), 30, 250);
  let protein = rules.protein * weight;
  let fat = rules.fat * weight;
  let carbs = rules.carbs * weight;
  if (prefs && prefs.goal === "cut") { carbs *= 0.85; fat *= 0.9; }
  if (prefs && prefs.goal === "gain") { carbs *= 1.1; fat *= 1.05; }
  protein = Math.round(protein);
  carbs = Math.round(carbs);
  fat = Math.round(fat);
  let kcal = Math.round((protein * 4 + carbs * 4 + fat * 9) / 10) * 10;
  if (prefs && prefs.targetMode === "manual") {
    const manual = prefs.manualTargets || {};
    const mp = num(manual.protein, 0);
    const mc = num(manual.carbs, 0);
    const mf = num(manual.fat, 0);
    const mk = num(manual.kcal, 0);
    if (mp > 0 && mc > 0 && mf > 0) {
      protein = Math.round(clamp(mp, 0, 400));
      carbs = Math.round(clamp(mc, 0, 1000));
      fat = Math.round(clamp(mf, 0, 300));
      kcal = mk > 0 ? Math.round(clamp(mk, 0, 8000)) : Math.round((protein * 4 + carbs * 4 + fat * 9) / 10) * 10;
    }
  }
  return { kcal: kcal, protein: protein, carbs: carbs, fat: fat };
}

// Hidratación orientativa: ~35 ml/kg y +500 ml en días de fútbol, partido o fuerza.
const WATER_ML_PER_KG = 35;
const WATER_BOOST_DAYS = ["football", "match", "strength"];

function waterTarget(profile, day) {
  const weight = clamp(num(profile && profile.weight, 70), 30, 250);
  let ml = Math.round(weight * WATER_ML_PER_KG / 50) * 50;
  if (WATER_BOOST_DAYS.indexOf(normalizeDay(day)) >= 0) ml += 500;
  return clamp(ml, 1500, 6000);
}

function waterMl(ns, date) {
  const value = ns && isObj(ns.water) ? num(ns.water[date], 0) : 0;
  return value > 0 ? clamp(Math.round(value), 0, 20000) : 0;
}

function addWater(ns, date, ml) {
  const amount = Math.round(num(ml, 0));
  if (!validDate(date) || amount < 1 || amount > 5000) return null;
  if (!isObj(ns.water)) ns.water = {};
  if (!isObj(ns.waterSteps)) ns.waterSteps = {};
  const current = waterMl(ns, date);
  const next = Math.min(20000, current + amount);
  const added = next - current;
  if (added <= 0) return null;
  ns.water[date] = next;
  ns.waterSteps[date] = asArray(ns.waterSteps[date]).concat([added]).slice(-30);
  return { ml: next, added: added };
}

function undoWater(ns, date) {
  if (!validDate(date) || !isObj(ns.waterSteps)) return null;
  const steps = asArray(ns.waterSteps[date]).slice();
  if (!steps.length) return null;
  const removed = steps.pop();
  if (steps.length) ns.waterSteps[date] = steps; else delete ns.waterSteps[date];
  const next = Math.max(0, waterMl(ns, date) - removed);
  if (next > 0) ns.water[date] = next; else delete ns.water[date];
  return { ml: next, removed: removed };
}

// ---------------------------------------------------------------------------
// Catálogo, dietas y alérgenos
// ---------------------------------------------------------------------------

function allFoods(ns) { return FOODS.concat(ns.customFoods); }
function findFood(ns, id) {
  const foods = allFoods(ns);
  for (let i = 0; i < foods.length; i += 1) if (foods[i].id === id) return foods[i];
  return null;
}

// Tipos de alimento (kind) que admite cada dieta. `unknown` (productos de Open Food Facts
// o personalizados sin origen) solo entra en dietas restrictivas si el usuario lo ha marcado
// como apto (`dietOk`).
const DIET_KINDS = {
  omnivoro: ["plant", "dairy", "egg", "meat", "fish", "unknown"],
  pescetariano: ["plant", "dairy", "egg", "fish"],
  vegetariano: ["plant", "dairy", "egg"],
  vegano: ["plant"]
};
// Red de seguridad: aunque el origen diga «vegetal», un alérgeno animal lo descarta.
const DIET_BLOCKED_ALLERGENS = {
  omnivoro: [],
  pescetariano: [],
  vegetariano: ["pescado", "marisco", "moluscos"],
  vegano: ["lactosa", "huevo", "pescado", "marisco", "moluscos"]
};
const DIET_ALIASES = { vegan: "vegano", vegetarian: "vegetariano", pescatarian: "pescetariano", pescetarian: "pescetariano", omnivore: "omnivoro" };

function dietAllows(food, diet) {
  if (!food) return false;
  const key = DIET_KINDS[diet] ? diet : (DIET_ALIASES[diet] || "omnivoro");
  if (key === "omnivoro") return true;
  if (food.kind === "unknown") {
    if (!food.dietOk) return false;
  } else if (DIET_KINDS[key].indexOf(food.kind) < 0) {
    return false;
  }
  if (key === "vegano" && food.vegan === false) return false;
  const blocked = DIET_BLOCKED_ALLERGENS[key];
  return !asArray(food.allergens).some(function (id) { return blocked.indexOf(id) >= 0; });
}

// --- Alergias en texto libre -----------------------------------------------

function wordsOf(text) { return norm(text).split(/[^a-z0-9]+/).filter(Boolean); }
function contentWords(text) {
  return wordsOf(text).filter(function (w) { return w.length >= 3 && ALLERGY_STOPWORDS.indexOf(w) < 0; });
}

// Formas singular/plural sencillas de una palabra ya normalizada.
function wordForms(word) {
  const forms = [word];
  if (word.length > 4 && word.slice(-3) === "ces") forms.push(word.slice(0, -3) + "z");
  if (word.length > 4 && word.slice(-2) === "es") forms.push(word.slice(0, -2));
  if (word.length > 3 && word.slice(-1) === "s") forms.push(word.slice(0, -1));
  return forms;
}

function sameWord(a, b) {
  if (a === b) return true;
  const fa = wordForms(a);
  const fb = wordForms(b);
  if (fa.some(function (x) { return fb.indexOf(x) >= 0; })) return true;
  // Compuestos y derivados con la misma raíz (cacahuete/cacahuetes, almendra/almendrado).
  return a.length >= 6 && b.length >= 6 && (a.indexOf(b) === 0 || b.indexOf(a) === 0);
}

function sequenceAt(haystack, needle, start) {
  for (let j = 0; j < needle.length; j += 1) if (!sameWord(haystack[start + j], needle[j])) return false;
  return true;
}
function sequenceIndex(haystack, needle) {
  for (let i = 0; i + needle.length <= haystack.length; i += 1) if (sequenceAt(haystack, needle, i)) return i;
  return -1;
}

const TERM_ENTRIES = Object.keys(CUSTOM_TERM_MAP).map(function (key) {
  return { words: contentWords(key), ids: CUSTOM_TERM_MAP[key] };
}).filter(function (entry) { return entry.words.length > 0; });

// Divide el texto libre en alergias: por comas, punto y coma, saltos de línea, « y », « e » y «/».
function customAllergyTokens(prefs) {
  const text = norm(prefs && prefs.customAllergies);
  if (!text) return [];
  const tokens = text.split(/[,;\n]|\s+y\s+|\s+e\s+|\//).map(function (t) { return t.trim(); }).filter(function (t) { return t.length >= 3; });
  return Array.from(new Set(tokens));
}

// Convierte las alergias escritas en términos de búsqueda y en alérgenos del catálogo.
function allergyProfile(prefs) {
  const ids = [];
  const terms = [];
  const addIds = function (list) { list.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); };
  const addTerm = function (words) {
    if (!words.length) return;
    const key = words.join(" ");
    if (!terms.some(function (t) { return t.join(" ") === key; })) terms.push(words);
  };
  customAllergyTokens(prefs).forEach(function (phrase) {
    let words = contentWords(phrase);
    // Frases conocidas de varias palabras («frutos secos»): se tratan como una sola unidad.
    TERM_ENTRIES.forEach(function (entry) {
      if (entry.words.length < 2) return;
      const at = sequenceIndex(words, entry.words);
      if (at < 0) return;
      addIds(entry.ids);
      addTerm(entry.words);
      words = words.slice(0, at).concat(words.slice(at + entry.words.length));
    });
    words.forEach(function (word) {
      addTerm([word]);
      TERM_ENTRIES.forEach(function (entry) {
        if (entry.words.length === 1 && sameWord(word, entry.words[0])) addIds(entry.ids);
      });
      Object.keys(CUSTOM_TERM_EXPANSIONS).forEach(function (key) {
        if (sameWord(word, key)) CUSTOM_TERM_EXPANSIONS[key].forEach(function (extra) { addTerm([extra]); });
      });
    });
  });
  return { ids: ids, terms: terms };
}

function customAllergenIds(prefs) { return allergyProfile(prefs).ids; }

// Texto del alimento donde se buscan las alergias libres. Se descartan las negaciones
// («sin gluten», «sin-lactosa») para que «gluten» no excluya la pasta sin gluten.
function foodAllergyText(food) {
  const raw = norm([food.name, food.ingredients, food.notes, asArray(food.tags).join(" "), asArray(food.allergens).join(" "), asArray(food.traces).join(" ")].join(" "));
  return raw.replace(/\b(sin|libre de|libre)[\s-]+(de\s+)?[a-z0-9]+/g, " ");
}

function customAllergyMatch(food, prefs, profile) {
  const allergy = profile || allergyProfile(prefs);
  if (!allergy.terms.length) return false;
  const words = wordsOf(foodAllergyText(food));
  return allergy.terms.some(function (term) { return sequenceIndex(words, term) >= 0; });
}

function userAllergenIds(prefs, profile) {
  const allergy = profile || allergyProfile(prefs);
  return asArray(prefs.allergens).concat(allergy.ids);
}

function foodAllergenConflicts(food, prefs, profile) {
  const known = userAllergenIds(prefs, profile);
  return asArray(food.allergens).filter(function (id) { return known.indexOf(id) >= 0; });
}

function foodTraceConflicts(food, prefs, profile) {
  const known = userAllergenIds(prefs, profile);
  return asArray(food.traces).filter(function (id) { return known.indexOf(id) >= 0; });
}

function filterFoods(foods, prefs) {
  const allergy = allergyProfile(prefs);
  return foods.filter(function (food) {
    if (!food || !GROUPS[food.group]) return false;
    if (prefs.availability.indexOf(food.group) < 0) return false;
    if (prefs.avoidFoodIds.indexOf(food.id) >= 0) return false;
    if (asArray(food.tags).some(function (tag) { return prefs.avoidTags.indexOf(tag) >= 0; })) return false;
    if (!dietAllows(food, prefs.diet)) return false;
    if (foodAllergenConflicts(food, prefs, allergy).length) return false;
    if (foodTraceConflicts(food, prefs, allergy).length) return false;
    if (customAllergyMatch(food, prefs, allergy)) return false;
    if (prefs.kitchen === "sin-cocina" && !food.noCook) return false;
    if (prefs.kitchen === "basica" && !food.noCook && food.prepMin > 10) return false;
    if (food.prepMin > prefs.cookingTime) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Propuestas de comidas
// ---------------------------------------------------------------------------

function hashString(value) {
  let hash = 2166136261;
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const SLOT_ROLES = {
  desayuno: ["carb", "protein", "produce", "fat"],
  "media-manana": ["protein", "produce"],
  comida: ["carb", "protein", "produce", "fat"],
  merienda: ["protein", "produce"],
  cena: ["carb", "protein", "produce", "fat"]
};

const MEAL_SETS = {
  3: [["desayuno", 0.28], ["comida", 0.40], ["cena", 0.32]],
  4: [["desayuno", 0.24], ["comida", 0.36], ["merienda", 0.12], ["cena", 0.28]],
  5: [["desayuno", 0.22], ["media-manana", 0.10], ["comida", 0.34], ["merienda", 0.10], ["cena", 0.24]]
};

function rolesForSlot(slot, day) {
  const base = (SLOT_ROLES[slot] || []).slice();
  if ((day === "football" || day === "match" || day === "recovery" || day === "strength") && (slot === "media-manana" || slot === "merienda")) {
    if (base.indexOf("carb") < 0) base.unshift("carb");
  }
  return base;
}

const ROLE_MACRO = { protein: "protein", carb: "carbs", fat: "fat" };
// Capacidad mínima (g de macro que puede aportar la ración máxima) para liderar una comida.
const LEAD_MIN_CAPACITY = { protein: 12, carb: 30, fat: 12 };
// Complementos y suplementos no lideran una comida: no pueden cubrir un reparto de macros.
const NON_LEAD_TAGS = ["complemento", "suplemento"];

function canLead(food, role) {
  if (role === "produce") return true;
  if (asArray(food.tags).some(function (tag) { return NON_LEAD_TAGS.indexOf(tag) >= 0; })) return false;
  const macro = ROLE_MACRO[role];
  if (!macro) return true;
  return food.max * food[macro] / 100 >= LEAD_MIN_CAPACITY[role];
}

function scoreFood(food, role, slot, prefs, date, variant) {
  let score = 0;
  const tags = food.tags || [];
  prefs.likeTags.forEach(function (tag) { if (tags.indexOf(tag) >= 0) score += 3; });
  if (prefs.budget === "ajustado" && tags.indexOf("economico") >= 0) score += 2;
  if (prefs.budget === "ajustado" && tags.indexOf("premium") >= 0) score -= 2;
  if (prefs.cookingTime <= 20 && food.prepMin <= 10) score += 1;
  if ((slot === "desayuno" || slot === "merienda") && tags.indexOf("fruta") >= 0) score += 1;
  if ((slot === "comida" || slot === "cena") && tags.indexOf("verdura") >= 0) score += 1;
  if (role === "protein" && prefs.likeTags.indexOf("legumbres") >= 0 && food.group === "legumbres") score += 1;
  score += (hashString(food.id + "|" + role + "|" + slot + "|" + date + "|" + variant) % 100) / 100;
  return score;
}

// `need` (g del macro del rol que le toca a esta comida) permite descartar los alimentos
// que, ni a ración máxima, podrían aportar una parte razonable (p. ej. una bebida de soja
// como «proteína» de una comida que necesita 30 g). Si ninguno llega, se usan todos.
const NEED_COVER = 0.8;

function chooseFood(pool, role, slot, prefs, date, variant, usedIds, dayUsed, need) {
  const eligible = pool.filter(function (food) { return food.role === role && !usedIds.has(food.id) && canLead(food, role); });
  let candidates = eligible.filter(function (food) { return food.slots.indexOf(slot) >= 0 && (!dayUsed || !dayUsed.has(food.id)); });
  if (!candidates.length) candidates = eligible;
  if (!candidates.length) return null;
  const macro = ROLE_MACRO[role];
  if (macro && need > 0) {
    const capable = candidates.filter(function (food) { return food.max * food[macro] / 100 >= need * NEED_COVER; });
    if (capable.length) candidates = capable;
  }
  const scored = candidates.map(function (food) {
    return { food: food, score: scoreFood(food, role, slot, prefs, date, variant) };
  }).sort(function (a, b) { return b.score - a.score; });
  const top = scored.slice(0, Math.min(4, scored.length));
  const index = hashString(role + "|" + slot + "|" + date + "|" + variant + "|" + top.length) % Math.min(2, top.length);
  return top[index].food;
}

function roundPortion(food, grams) {
  const step = grams < 25 ? 1 : 5;
  return clamp(roundTo(grams, step), Math.max(1, food.min), Math.max(food.min + 1, food.max));
}

function itemMacros(food, grams) {
  const factor = num(grams) / 100;
  return {
    kcal: food.kcal * factor,
    protein: food.protein * factor,
    carbs: food.carbs * factor,
    fat: food.fat * factor
  };
}

function zeroTotals() { return { kcal: 0, protein: 0, carbs: 0, fat: 0 }; }
function addTotals(target, macros) {
  target.kcal += num(macros.kcal);
  target.protein += num(macros.protein);
  target.carbs += num(macros.carbs);
  target.fat += num(macros.fat);
  return target;
}

// Ajusta los gramos de una comida para acercarse a los macros que le tocan. Es un
// problema de mínimos cuadrados con límites (min/max de cada alimento) que se resuelve por
// descenso de coordenadas: cada alimento se mueve hasta el óptimo con los demás fijos.
// El error se pondera en kcal (proteína x3, porque es lo que más importa acertar) y la
// verdura se mantiene cerca de su ración base: no se usa para afinar macros.
const CAL_WEIGHT = { protein: 3 * 16, carbs: 16, fat: 81 };
function calibrate(items, want, softness, weights) {
  const macros = ["protein", "carbs", "fat"];
  const weight = weights || CAL_WEIGHT;
  const pull = softness === undefined ? 0.02 : softness;
  items.forEach(function (item) { item.base0 = item.grams; });
  for (let iteration = 0; iteration < 80; iteration += 1) {
    let moved = 0;
    items.forEach(function (item) {
      const lambda = item.food.role === "produce" ? 1 : pull;
      let numerator = lambda * item.base0;
      let denominator = lambda;
      macros.forEach(function (macro) {
        const a = item.food[macro] / 100;
        const rest = items.reduce(function (sum, other) { return other === item ? sum : sum + other.food[macro] * other.grams / 100; }, 0);
        numerator += weight[macro] * a * (want[macro] - rest);
        denominator += weight[macro] * a * a;
      });
      const grams = clamp(numerator / denominator, item.food.min, item.food.max);
      moved += Math.abs(grams - item.grams);
      item.grams = grams;
    });
    if (moved < 0.01) break;
  }
  items.forEach(function (item) { delete item.base0; item.grams = roundPortion(item.food, item.grams); });
}

function alternativesFor(food, grams, role, pool, selectedIds, slot, prefs, date, variant) {
  const macro = role === "protein" ? "protein" : role === "carb" ? "carbs" : role === "fat" ? "fat" : "kcal";
  const usable = function (candidate) {
    return candidate.role === role && candidate.id !== food.id && !selectedIds.has(candidate.id) && canLead(candidate, role) && candidate[macro] > 0;
  };
  let candidates = pool.filter(function (candidate) { return usable(candidate) && candidate.slots.indexOf(slot) >= 0; });
  if (candidates.length < 2) {
    candidates = candidates.concat(pool.filter(function (candidate) { return usable(candidate) && candidate.slots.indexOf(slot) < 0; }));
  }
  const scored = candidates.map(function (candidate) {
    return { food: candidate, score: scoreFood(candidate, role, slot, prefs, date, variant) };
  }).sort(function (a, b) { return b.score - a.score; });
  const result = [];
  for (let i = 0; i < scored.length && result.length < 3; i += 1) {
    const candidate = scored[i].food;
    if (food[macro] <= 0) break;
    const equivalent = roundPortion(candidate, grams * food[macro] / candidate[macro]);
    result.push({ food: candidate, grams: equivalent });
  }
  return result;
}

// Ajuste del día completo: con las comidas ya calibradas, mueve las raciones (dentro de sus
// límites y sin alejarse mucho de lo que cada comida había decidido) hasta acercar el total
// a los objetivos del día. Evita que la última comida cargue con todo el error acumulado.
const DAY_SOFTNESS = 0.12;
// En el ajuste del día la proteína pesa más: es lo que más importa acertar.
const DAY_WEIGHT = { protein: 6 * 16, carbs: 16, fat: 81 };
function refineDay(meals, targets) {
  const items = [];
  meals.forEach(function (meal) { meal.items.forEach(function (item) { items.push(item); }); });
  if (items.length < 2) return;
  const before = items.map(function (item) { return item.grams; });
  calibrate(items, { protein: targets.protein, carbs: targets.carbs, fat: targets.fat }, DAY_SOFTNESS, DAY_WEIGHT);
  // Si algún alimento quedara fuera de su rango por el redondeo, se devuelve a su valor anterior.
  items.forEach(function (item, index) {
    if (!isFinite(item.grams) || item.grams < item.food.min || item.grams > item.food.max) item.grams = before[index];
  });
}

function buildPlan(ns, profile, date, day, variants) {
  const prefs = ns.prefs;
  const targets = targetsFor(profile, prefs, day);
  const weight = clamp(num(profile && profile.weight, 70), 30, 250);
  const pool = filterFoods(allFoods(ns), prefs);
  const mealSet = MEAL_SETS[prefs.mealsPerDay] || MEAL_SETS[4];
  const factor = clamp(weight / 75, 0.85, 1.2);
  const meals = [];
  const dayUsed = new Set();
  // Lo que falta por repartir: cada comida absorbe lo que las anteriores no pudieron cubrir.
  const remaining = { protein: targets.protein, carbs: targets.carbs, fat: targets.fat };
  let remainingShare = mealSet.reduce(function (sum, entry) { return sum + entry[1]; }, 0);
  mealSet.forEach(function (entry) {
    const slot = entry[0];
    const share = entry[1];
    const fraction = share / remainingShare;
    remainingShare -= share;
    const variant = Number(variants?.overall || 0) + Number(variants?.[slot] || 0);
    const usedIds = new Set();
    const items = [];
    const mealNeed = {
      protein: Math.max(0, remaining.protein) * fraction,
      carb: Math.max(0, remaining.carbs) * fraction,
      fat: Math.max(0, remaining.fat) * fraction
    };
    rolesForSlot(slot, day).forEach(function (role) {
      const food = chooseFood(pool, role, slot, prefs, date, variant, usedIds, dayUsed, mealNeed[role]);
      if (!food) return;
      usedIds.add(food.id);
      dayUsed.add(food.id);
      let grams = food.base * factor;
      if (role === "produce") grams = Math.max(120, grams);
      grams = clamp(grams, food.min, food.max);
      items.push({ food: food, grams: grams });
    });
    if (!items.length) {
      meals.push({ slot: slot, share: share, items: [], totals: zeroTotals(), missing: true });
      return;
    }
    calibrate(items, {
      protein: Math.max(0, remaining.protein) * fraction,
      carbs: Math.max(0, remaining.carbs) * fraction,
      fat: Math.max(0, remaining.fat) * fraction
    });
    const totals = items.reduce(function (sum, item) { return addTotals(sum, itemMacros(item.food, item.grams)); }, zeroTotals());
    remaining.protein -= totals.protein;
    remaining.carbs -= totals.carbs;
    remaining.fat -= totals.fat;
    meals.push({ slot: slot, share: share, items: items, totals: totals, missing: false, variant: variant, usedIds: usedIds });
  });
  // Segunda pasada sobre el día completo: corrige lo que las comidas no pudieron cubrir.
  refineDay(meals, targets);
  const allTotals = zeroTotals();
  meals.forEach(function (meal) {
    if (meal.missing) return;
    meal.items.forEach(function (item) {
      item.macros = itemMacros(item.food, item.grams);
      item.alternatives = alternativesFor(item.food, item.grams, item.food.role, pool, meal.usedIds, meal.slot, prefs, date, meal.variant);
    });
    meal.totals = meal.items.reduce(function (sum, item) { return addTotals(sum, item.macros); }, zeroTotals());
    addTotals(allTotals, meal.totals);
    delete meal.usedIds;
    delete meal.variant;
  });
  const dayTotals = allTotals;
  return {
    meals: meals,
    totals: dayTotals,
    targets: targets,
    empty: pool.length === 0,
    date: date,
    day: day
  };
}

// ---------------------------------------------------------------------------
// Registro, resúmenes e historial
// ---------------------------------------------------------------------------

function entryMacros(entry) {
  if (!entry || typeof entry !== "object") return zeroTotals();
  const grams = num(entry.grams);
  if (entry.per100 && typeof entry.per100 === "object") {
    return {
      kcal: num(entry.per100.kcal) * grams / 100,
      protein: num(entry.per100.protein) * grams / 100,
      carbs: num(entry.per100.carbs) * grams / 100,
      fat: num(entry.per100.fat) * grams / 100
    };
  }
  return { kcal: num(entry.kcal), protein: num(entry.protein), carbs: num(entry.carbs), fat: num(entry.fat) };
}

function sumLog(entries) {
  return asArray(entries).reduce(function (totals, entry) { return addTotals(totals, entryMacros(entry)); }, zeroTotals());
}

function summaryForDate(ns, profile, date, day) {
  const totals = sumLog(ns.log[date] || []);
  const targets = targetsFor(profile, ns.prefs, day);
  return {
    kcal: Math.round(totals.kcal),
    protein: round1(totals.protein),
    carbs: round1(totals.carbs),
    fat: round1(totals.fat),
    targets: targets,
    water: { ml: waterMl(ns, date), target: waterTarget(profile, day) }
  };
}

function dayForDate(ctx, ns, date) {
  if (ctx && typeof ctx.dayForDate === "function") return normalizeDay(ctx.dayForDate(date));
  if (ctx && date === ctx.date) return normalizeDay(ctx.day);
  const profile = (ctx && ctx.state && ctx.state.profile) || {};
  const index = weekdayMondayIndex(date);
  if (num(profile.matchDay, -1) === index) return "match";
  if (asArray(profile.footballDays).map(Number).indexOf(index) >= 0) return "football";
  if (asArray(profile.gymDays).map(Number).indexOf(index) >= 0) return "strength";
  return "rest";
}

// Lista de la compra de la semana (lunes a domingo) que contiene `date`: la propuesta de cada
// día con su tipo de día y las variantes que se hayan elegido («Otra propuesta», «Otro plato»).
function weekShoppingList(ctx, ns, date) {
  const profile = (ctx && ctx.state && ctx.state.profile) || {};
  const variants = isObj(ns.variants) ? ns.variants : {};
  const plans = weekDatesOf(date).map(function (day) {
    return buildPlan(ns, profile, day, dayForDate(ctx, ns, day), isObj(variants[day]) ? variants[day] : undefined);
  });
  return buildShoppingList(plans);
}

// Comida escrita → filas de la vista previa (con una clave estable para el DOM).
// Comida escrita → { items: filas de la vista previa, skipped: bebidas sin calorías apreciables }.
function foodTextItems(ns, text) {
  const parsed = parseFoodText(text, allFoods(ns));
  const skipped = parsed.filter(function (item) { return item.negligible; }).map(function (item) { return item.text; });
  const items = parsed.filter(function (item) { return !item.negligible; }).map(function (item, index) {
    const food = item.foodId ? findFood(ns, item.foodId) : null;
    return {
      key: "t" + index,
      text: item.text,
      foodId: food ? food.id : "",
      grams: food ? clamp(Math.round(num(item.grams, food.base)), 1, MAX_GRAMS) : 0,
      level: food ? item.level : "",
      confidence: food ? item.confidence : 0,
      estimated: !!item.estimated,
      suggestions: asArray(item.suggestions).filter(function (id) { return !!findFood(ns, id); }),
      edited: false
    };
  });
  return { items: items, skipped: skipped };
}

export function nutritionSummary(ctx) {
  const ns = getNs(ctx);
  const date = ctx && validDate(ctx.date) ? ctx.date : todayISO();
  const day = normalizeDay(ctx && ctx.day);
  const profile = (ctx && ctx.state && ctx.state.profile) || {};
  return summaryForDate(ns, profile, date, day);
}

// Historial de `count` días que terminan en `endDate` (el más antiguo primero).
export function nutritionHistory(ctx, endDate, count) {
  const ns = getNs(ctx);
  const end = validDate(endDate) ? endDate : (ctx && validDate(ctx.date) ? ctx.date : todayISO());
  const total = clamp(Math.floor(num(count, 7)), 1, 366);
  const profile = (ctx && ctx.state && ctx.state.profile) || {};
  const out = [];
  for (let back = total - 1; back >= 0; back -= 1) {
    const date = shiftDate(end, -back);
    const summary = summaryForDate(ns, profile, date, dayForDate(ctx, ns, date));
    out.push({
      date: date,
      kcal: summary.kcal,
      protein: summary.protein,
      carbs: summary.carbs,
      fat: summary.fat,
      waterMl: summary.water.ml,
      logged: asArray(ns.log[date]).some(isObj),
      targets: summary.targets
    });
  }
  return out;
}

// Medias de los días con registro frente a su objetivo (resumen semanal).
function weeklySummary(history) {
  const days = asArray(history);
  const logged = days.filter(function (d) { return d.logged; });
  const mean = function (list, pick) {
    return list.length ? list.reduce(function (sum, item) { return sum + num(pick(item)); }, 0) / list.length : 0;
  };
  const withWater = days.filter(function (d) { return d.waterMl > 0; });
  return {
    days: days.length,
    loggedDays: logged.length,
    avg: {
      kcal: Math.round(mean(logged, function (d) { return d.kcal; })),
      protein: round1(mean(logged, function (d) { return d.protein; })),
      carbs: round1(mean(logged, function (d) { return d.carbs; })),
      fat: round1(mean(logged, function (d) { return d.fat; }))
    },
    avgTargets: {
      kcal: Math.round(mean(logged, function (d) { return d.targets.kcal; })),
      protein: Math.round(mean(logged, function (d) { return d.targets.protein; })),
      carbs: Math.round(mean(logged, function (d) { return d.targets.carbs; })),
      fat: Math.round(mean(logged, function (d) { return d.targets.fat; }))
    },
    waterDays: withWater.length,
    waterAvg: Math.round(mean(withWater, function (d) { return d.waterMl; }))
  };
}

function logEntryFor(food, grams, meal, source) {
  return {
    id: newId("log"),
    foodId: food.id,
    name: food.name,
    grams: roundTo(grams, 1),
    meal: meal,
    per100: { kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat },
    source: source,
    createdAt: new Date().toISOString()
  };
}

function normalizeMeal(value) { return SLOTS[value] ? value : "comida"; }

// Últimos alimentos distintos registrados (más reciente primero) con los gramos de la última vez.
function recentFoods(ns, limit) {
  const max = limit || 12;
  const out = [];
  const seen = new Set();
  const dates = Object.keys(ns.log || {}).filter(validDate).sort().reverse();
  for (let d = 0; d < dates.length && out.length < max; d += 1) {
    const entries = asArray(ns.log[dates[d]]);
    for (let i = entries.length - 1; i >= 0 && out.length < max; i -= 1) {
      const entry = entries[i];
      if (!isObj(entry)) continue;
      const free = !isObj(entry.per100);
      const key = !free && entry.foodId ? "f:" + entry.foodId : "n:" + norm(entry.name) + "|" + Math.round(entryMacros(entry).kcal);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key: key, free: free, foodId: entry.foodId ? String(entry.foodId) : "", name: String(entry.name || "Alimento"), grams: num(entry.grams, 0), meal: normalizeMeal(entry.meal), entry: entry, date: dates[d] });
    }
  }
  return out;
}

// Copia el registro de un día a otro. mode: "append" (añadir) o "replace" (sustituir).
function copyLogDay(ns, from, to, mode) {
  if (!validDate(from) || !validDate(to) || from === to) return { ok: false, reason: "fecha", count: 0 };
  const source = asArray(ns.log[from]).filter(isObj);
  if (!source.length) return { ok: false, reason: "vacio", count: 0 };
  const copies = source.map(function (entry) {
    const copy = JSON.parse(JSON.stringify(entry));
    copy.id = newId("log");
    copy.createdAt = new Date().toISOString();
    copy.copiedFrom = from;
    return copy;
  });
  const existing = mode === "replace" ? [] : asArray(ns.log[to]);
  if (existing.length + copies.length > MAX_LIST) return { ok: false, reason: "limite", count: 0 };
  ns.log[to] = existing.concat(copies);
  return { ok: true, count: copies.length };
}

// Comida libre: kcal y macros introducidos a mano, sin alimento del catálogo.
function parseFreeMeal(raw) {
  const text = function (value) { return String(value === undefined || value === null ? "" : value).trim().replace(",", "."); };
  const read = function (field, max, label) {
    const value = text(raw[field]);
    if (value === "") return { blank: true, value: 0 };
    const n = Number(value);
    if (!isFinite(n) || n < 0) return { error: label + " debe ser un número igual o mayor que 0.", field: field };
    if (n > max) return { error: label + " no puede superar " + fmt(max) + ".", field: field };
    return { value: n };
  };
  const kcal = read("kcal", 10000, "Las kcal");
  const protein = read("protein", 1000, "La proteína");
  const carbs = read("carbs", 1000, "Los hidratos");
  const fat = read("fat", 1000, "La grasa");
  const bad = [kcal, protein, carbs, fat].filter(function (r) { return r.error; })[0];
  if (bad) return { ok: false, field: bad.field, message: bad.error };
  const macroKcal = protein.value * 4 + carbs.value * 4 + fat.value * 9;
  if (kcal.blank && macroKcal <= 0) return { ok: false, field: "kcal", message: "Indica las kcal o al menos un macro." };
  const finalKcal = kcal.blank ? Math.round(macroKcal) : kcal.value;
  if (finalKcal <= 0 && macroKcal <= 0) return { ok: false, field: "kcal", message: "Indica las kcal o al menos un macro." };
  const meal = SLOTS[raw.meal] ? raw.meal : "comida";
  const name = String(raw.name === undefined || raw.name === null ? "" : raw.name).trim().slice(0, 80) || "Comida libre";
  let warning = "";
  if (!kcal.blank && macroKcal > 0 && Math.abs(finalKcal - macroKcal) > Math.max(60, macroKcal * 0.35)) {
    warning = "Las kcal no cuadran con los macros (≈ " + fmt(macroKcal) + " kcal). Revisa los datos si no era intencionado.";
  }
  return {
    ok: true,
    warning: warning,
    entry: {
      id: newId("log"),
      foodId: "",
      name: name,
      meal: meal,
      kcal: Math.round(finalKcal),
      protein: round1(protein.value),
      carbs: round1(carbs.value),
      fat: round1(fat.value),
      source: "free",
      createdAt: new Date().toISOString()
    }
  };
}

// Sugerencias concretas para lo que falta del día, con alimentos disponibles para el usuario.
const SUGGEST_MIN = { protein: 12, carbs: 30, fat: 12 };
const SUGGEST_LABEL = { protein: "proteína", carbs: "hidratos", fat: "grasa" };
const SUGGEST_THRESHOLD = { protein: 8, carbs: 15, fat: 10 };

function approxGrams(value) { return value >= 20 ? Math.round(value / 5) * 5 : Math.round(value); }

function suggestFor(pool, prefs, macro, need, date) {
  const role = macro === "carbs" ? "carb" : macro;
  const kcalShare = macro === "fat" ? 9 : 4;
  const candidates = pool.filter(function (food) {
    return food.role === role && food[macro] >= SUGGEST_THRESHOLD[macro] && food.kcal > 0 &&
      !asArray(food.tags).some(function (tag) { return tag === "complemento"; });
  }).map(function (food) {
    const isSupplement = asArray(food.tags).indexOf("suplemento") >= 0;
    const lean = Math.min(1, food[macro] * kcalShare / food.kcal);
    let score = lean * 4 + (hashString(food.id + "|" + macro + "|" + date) % 100) / 100 - (isSupplement ? 10 : 0);
    asArray(prefs.likeTags).forEach(function (tag) { if (asArray(food.tags).indexOf(tag) >= 0) score += 3; });
    if (prefs.budget === "ajustado" && asArray(food.tags).indexOf("economico") >= 0) score += 2;
    return { food: food, score: score };
  }).sort(function (a, b) { return b.score - a.score; });
  const options = [];
  const groups = new Set();
  candidates.forEach(function (candidate) {
    if (options.length >= 2 || groups.has(candidate.food.group)) return;
    groups.add(candidate.food.group);
    const grams = approxGrams(clamp(need / candidate.food[macro] * 100, candidate.food.min, candidate.food.max));
    options.push({ food: candidate.food, grams: grams });
  });
  return options;
}

function remainingSuggestions(ns, profile, date, day) {
  const entries = asArray(ns.log[date]).filter(isObj);
  const targets = targetsFor(profile, ns.prefs, day);
  const totals = sumLog(entries);
  const missing = {
    kcal: targets.kcal - totals.kcal,
    protein: targets.protein - totals.protein,
    carbs: targets.carbs - totals.carbs,
    fat: targets.fat - totals.fat
  };
  if (!entries.length) return { status: "empty", text: "", missing: missing, items: [] };
  if (missing.kcal < -targets.kcal * 0.1) {
    return { status: "over", text: "Has superado el objetivo de energía en unas " + fmt(-missing.kcal) + " kcal. No hace falta compensar: ajusta la próxima comida si te apetece.", missing: missing, items: [] };
  }
  const pool = filterFoods(allFoods(ns), ns.prefs);
  const items = [];
  ["protein", "carbs", "fat"].forEach(function (macro) {
    if (missing[macro] < SUGGEST_MIN[macro]) return;
    const need = approxGrams(missing[macro]);
    const options = suggestFor(pool, ns.prefs, macro, missing[macro], date);
    if (options.length) items.push({ macro: macro, label: SUGGEST_LABEL[macro], need: need, options: options });
  });
  const sentence = function (item) {
    return "Te faltan ~" + fmt(item.need) + " g de " + item.label + ": " + item.options.map(function (option) { return fmt(option.grams) + " g de " + lowerFirst(option.food.name); }).join(" o ") + ".";
  };
  const shown = items.slice(0, 2);
  if (!shown.length) return { status: "done", text: "Vas muy bien: has cubierto lo principal de hoy.", missing: missing, items: [] };
  return { status: "missing", text: shown.map(sentence).join(" "), missing: missing, items: shown };
}

// ---------------------------------------------------------------------------
// Open Food Facts
// ---------------------------------------------------------------------------

const OFF_ALLERGEN_MAP = {
  "en:gluten": "gluten",
  "en:milk": "lactosa",
  "en:eggs": "huevo",
  "en:nuts": "frutos-secos",
  "en:peanuts": "cacahuete",
  "en:soybeans": "soja",
  "en:fish": "pescado",
  "en:crustaceans": "marisco",
  "en:molluscs": "moluscos",
  "en:sesame-seeds": "sesamo",
  "en:mustard": "mostaza",
  "en:celery": "apio",
  "en:sulphur-dioxide-and-sulphites": "sulfitos",
  "en:lupin": "altramuces"
};

function offTagList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") return value.split(/[,;]+/);
  return [];
}

// Interpreta etiquetas de OFF («en:milk»): devuelve los ids del catálogo y el resto en texto legible.
function mapOffTags(value) {
  const ids = [];
  const other = [];
  offTagList(value).forEach(function (tag) {
    const clean = String(tag).trim().toLowerCase();
    if (!clean) return;
    const key = "en:" + (clean.indexOf(":") >= 0 ? clean.slice(clean.indexOf(":") + 1) : clean);
    const id = OFF_ALLERGEN_MAP[key];
    if (id) { if (ids.indexOf(id) < 0) ids.push(id); return; }
    const readable = key.slice(3).replace(/-/g, " ").slice(0, 40);
    if (readable && other.indexOf(readable) < 0 && other.length < 8) other.push(readable);
  });
  return { ids: ids, other: other };
}

function defaultSlotsForRole(role) {
  if (role === "produce" || role === "fat") return ALL_SLOTS.slice();
  if (role === "carb") return ["desayuno", "comida", "cena"];
  return ["comida", "cena"];
}

function inferFoodMeta(kcal, protein, carbs, fat) {
  if (fat >= 40) return { role: "fat", group: "grasas" };
  if (carbs >= 40 && protein < 15) return { role: "carb", group: "cereales" };
  if (protein >= 12) return { role: "protein", group: "otros" };
  if (kcal < 80) return { role: "produce", group: "frutas-verduras" };
  return { role: "carb", group: "otros" };
}

// Convierte la ficha de OFF en un producto del módulo (sin red: se puede probar).
function productFromOff(barcode, raw) {
  const n = isObj(raw.nutriments) ? raw.nutriments : {};
  const has = function (key) { return n[key] !== undefined && n[key] !== null && n[key] !== ""; };
  const kcal = has("energy-kcal_100g") ? num(n["energy-kcal_100g"]) : (has("energy_100g") ? num(n.energy_100g) / 4.184 : 0);
  const protein = has("proteins_100g") ? num(n.proteins_100g) : 0;
  const carbs = has("carbohydrates_100g") ? num(n.carbohydrates_100g) : 0;
  const fat = has("fat_100g") ? num(n.fat_100g) : 0;
  const complete = has("proteins_100g") && has("carbohydrates_100g") && has("fat_100g") && (has("energy-kcal_100g") || has("energy_100g"));
  const declared = mapOffTags(offTagList(raw.allergens_tags).concat(offTagList(raw.allergens_from_ingredients)));
  const traced = mapOffTags(raw.traces_tags);
  const meta = inferFoodMeta(kcal, protein, carbs, fat);
  const vegan = offTagList(raw.ingredients_analysis_tags).map(function (t) { return String(t).toLowerCase(); }).indexOf("en:vegan") >= 0;
  return {
    barcode: String(barcode),
    name: String(raw.product_name_es || raw.product_name || "Producto sin nombre").slice(0, 120),
    brand: String(raw.brands || "").slice(0, 80),
    kcal: Math.max(0, kcal),
    protein: Math.max(0, protein),
    carbs: Math.max(0, carbs),
    fat: Math.max(0, fat),
    complete: complete,
    allergens: declared.ids,
    traces: traced.ids.filter(function (id) { return declared.ids.indexOf(id) < 0; }),
    otherAllergens: declared.other,
    otherTraces: traced.other,
    ingredients: String(raw.ingredients_text_es || raw.ingredients_text || "").slice(0, 400),
    group: meta.group,
    role: meta.role,
    kind: vegan ? "plant" : "unknown",
    veganHint: vegan
  };
}

async function lookupBarcode(barcode, externalSignal) {
  const fields = "code,product_name,product_name_es,brands,quantity,serving_size,nutriments,allergens_tags,allergens_from_ingredients,traces_tags,ingredients_analysis_tags,ingredients_text_es,ingredients_text";
  const url = "https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(barcode) + ".json?fields=" + fields;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const abort = function () { if (controller) controller.abort(); };
  const timer = setTimeout(abort, 12000);
  if (externalSignal && typeof externalSignal.addEventListener === "function") {
    if (externalSignal.aborted) abort();
    else externalSignal.addEventListener("abort", abort, { once: true });
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { "Accept": "application/json" },
      signal: controller ? controller.signal : undefined
    });
    if (response.status === 404) return { status: "notfound", barcode: barcode, product: null };
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!data || data.status === 0 || !data.product) return { status: "notfound", barcode: barcode, product: null };
    return { status: "found", barcode: barcode, product: productFromOff(barcode, data.product) };
  } catch (error) {
    if (error && error.name === "AbortError") {
      return { status: "error", barcode: barcode, message: "La consulta tardó demasiado. Puedes añadir el producto a mano." };
    }
    return { status: "error", barcode: barcode, message: "No se pudo consultar Open Food Facts. Revisa tu conexión o añade el producto a mano." };
  } finally {
    clearTimeout(timer);
  }
}

// Compara un producto de Open Food Facts con las alergias del usuario (antes de guardarlo).
function productAllergyCheck(product, prefs) {
  const allergy = allergyProfile(prefs);
  const probe = { name: product.name, ingredients: product.ingredients, tags: [], allergens: product.allergens, traces: product.traces };
  return {
    contains: foodAllergenConflicts(probe, prefs, allergy),
    traces: foodTraceConflicts(probe, prefs, allergy),
    text: customAllergyMatch({ name: product.name, ingredients: product.ingredients, tags: [], allergens: [], traces: [] }, prefs, allergy)
  };
}

// Utilidades internas expuestas solo para las pruebas.
export const __test = {
  FOODS, ALLERGENS, ALLERGEN_IDS, DIETS, GOALS, DAYS, GROUPS, SLOTS, OFF_ALLERGEN_MAP, CUSTOM_TERM_MAP,
  createNutritionState, getNs, normalizeCustomFood, targetsFor, waterTarget, filterFoods, allFoods, dietAllows,
  customAllergyTokens, customAllergenIds, customAllergyMatch, foodAllergenConflicts, foodTraceConflicts,
  buildPlan, calibrate, canLead, entryMacros, summaryForDate, addWater, undoWater, waterMl, recentFoods,
  copyLogDay, parseFreeMeal, remainingSuggestions, weeklySummary, productFromOff, mapOffTags, lookupBarcode, productAllergyCheck,
  validDate, shiftDate, todayISO, norm, escapeHTML, inferredCustomAllergens, logEntryFor, macroKcalGap,
  weekShoppingList, foodTextItems, dayForDate
};

// ---------------------------------------------------------------------------
// Vista (mount)
// ---------------------------------------------------------------------------

// M12: las kcal de un objetivo manual deberían cuadrar con sus macros (4/4/9 kcal por gramo).
// Se avisa (sin bloquear) cuando la diferencia supera el 5 %.
function macroKcalGap(values) {
  const v = isObj(values) ? values : {};
  const kcal = Math.max(0, num(v.kcal, 0));
  const protein = Math.max(0, num(v.protein, 0));
  const carbs = Math.max(0, num(v.carbs, 0));
  const fat = Math.max(0, num(v.fat, 0));
  const macroKcal = Math.round(protein * 4 + carbs * 4 + fat * 9);
  if (!(kcal > 0) || !(protein > 0 && carbs > 0 && fat > 0)) return { kcal: kcal, macroKcal: macroKcal, diff: 0, pct: 0, mismatch: false };
  const diff = macroKcal - kcal;
  const ratio = Math.abs(diff) / kcal;
  return { kcal: kcal, macroKcal: macroKcal, diff: diff, pct: Math.round(ratio * 1000) / 10, mismatch: ratio > 0.05 };
}

const FOCUS_ATTRS = ["data-action", "data-view", "data-food-id", "data-entry-id", "data-sup-id", "data-key", "data-ml", "data-meal", "data-meal-index", "data-item-index", "data-by", "data-date", "data-focus"];

function mealForNow(date) {
  const hour = date.getHours();
  if (hour < 11) return "desayuno";
  if (hour < 16) return "comida";
  if (hour < 19) return "merienda";
  return "cena";
}

export function mount(root, ctx) {
  if (!root || root.nodeType !== 1) throw new Error("mount(root, ctx) necesita un elemento raíz.");
  ctx = ctx || {};
  // El módulo escapa siempre con su propio escapador (comillas incluidas): no depende de ctx.esc.
  const esc = escapeHTML;
  if (!ctx.state || typeof ctx.state !== "object") ctx.state = {};
  if (typeof root.__nutriCleanup === "function") root.__nutriCleanup();
  const ns = getNs(ctx);
  const session = {};
  root.__nutriSession = session;
  let mounted = true;
  let barcodeRequest = 0;
  let announceTimer = 0;
  let navObserver = null;
  let planCache = null;
  let shopCache = null;
  const els = { section: null, head: null, nav: null, live: null, notice: null, main: null, navActive: null, headMode: "" };

  const ui = {
    view: ns.onboarded ? (VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today") : "onboarding",
    onboardStep: clamp(num(ns.ui.onboardStep, 0), 0, 2),
    onboardEditing: ns.onboarded,
    onboardError: "",
    onboardField: "",
    returnView: VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today",
    draft: null,
    logDate: validDate(ctx.date) ? ctx.date : todayISO(),
    logMeal: mealForNow(new Date()),
    weekEnd: validDate(ctx.date) ? ctx.date : todayISO(),
    shopWeek: weekStartOf(validDate(ctx.date) ? ctx.date : todayISO()),
    shopStatus: "",
    foodText: { text: "", meal: "", items: null, skipped: [], fresh: false },
    freeDraft: null,
    copyFrom: "",
    notice: null,
    undo: null,
    confirm: null,
    saveError: false,
    open: {},
    barcode: { status: "idle", barcode: "", product: null, message: "" },
    foodQuery: "",
    foodGroup: "",
    foodFavs: false,
    seen: {},
    prevPct: {},
    prevCount: {},
    fresh: []
  };

  function profile() { return (ctx.state && ctx.state.profile) || {}; }
  function currentDate() { return validDate(ctx.date) ? ctx.date : todayISO(); }
  function currentDay() { return normalizeDay(ctx.day); }
  function logDate() { return validDate(ui.logDate) ? ui.logDate : currentDate(); }
  function currentSummary() { return summaryForDate(ns, profile(), currentDate(), currentDay()); }
  function currentPlan() {
    const variants = isObj(ns.variants) ? ns.variants[currentDate()] : undefined;
    return buildPlan(ns, profile(), currentDate(), currentDay(), variants);
  }
  function entriesOf(date) { return asArray(ns.log[date]).filter(isObj); }
  function dayLabel(day) { return (DAYS[day] || DAYS.rest).label; }

  // Guarda el estado. Si falla se avisa de forma persistente (los datos siguen solo en memoria)
  // y devuelve false: quien llama NO debe presentar la acción como guardada.
  function persist() {
    let ok = true;
    try {
      if (typeof ctx.save === "function") {
        const result = ctx.save();
        if (result === false) ok = false;
        else if (result && typeof result.catch === "function") result.catch(function () { ui.saveError = true; refreshNotice(); });
      }
    } catch (error) {
      ok = false;
    }
    ui.saveError = !ok;
    if (!ok) haptic("warning");
    return ok;
  }

  // Aviso visible + anuncio en la región viva persistente (no se re-renderiza).
  function announce(text) {
    if (!els.live || !mounted) return;
    clearTimeout(announceTimer);
    els.live.textContent = "";
    announceTimer = setTimeout(function () { if (mounted && els.live) els.live.textContent = text || ""; }, 40);
  }
  function setNotice(type, text, undo) {
    ui.notice = text ? { type: type, text: text } : null;
    ui.undo = text && undo ? { fn: undo } : null;
    if (text) announce(text);
  }

  // Guarda y, solo si se ha guardado de verdad, confirma con el aviso (con «Deshacer» si se da).
  // Si el guardado falla, no hay mensaje de éxito: lo que se ve es el aviso de error de guardado.
  function commit(type, text, undo) {
    const ok = persist();
    if (ok) setNotice(type, text, undo);
    else setNotice("", "");
    return ok;
  }

  // --- Movimiento y repintado selectivo ---------------------------------------------

  const hasDom = typeof document !== "undefined";
  function motionOn() { return hasDom && !reducedMotion(); }
  function round3(value) { const n = Number(value); return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0; }

  // Cambia el contenido solo si es distinto (no se repinta lo que no ha cambiado).
  function setHTML(element, html) {
    if (!element || element.__nutriHTML === html) return false;
    element.__nutriHTML = html;
    element.innerHTML = html;
    return true;
  }

  function refreshNotice() { if (els.notice) setHTML(els.notice, noticeHTML()); }

  // Anillos, barras y contadores parten del valor anterior y animan hasta el nuevo.
  function animateAll() {
    if (!els.section) return;
    const meters = root.querySelectorAll("[data-pct-key]");
    if (meters.length) void els.section.offsetHeight; // fuerza el estilo inicial: la transición parte de él
    for (let i = 0; i < meters.length; i += 1) {
      const pct = Number(meters[i].getAttribute("data-pct"));
      ring(meters[i], pct);
      ui.prevPct[meters[i].getAttribute("data-pct-key")] = Number.isFinite(pct) ? pct : 0;
    }
    const counters = root.querySelectorAll("[data-count-key]");
    for (let i = 0; i < counters.length; i += 1) {
      const key = counters[i].getAttribute("data-count-key");
      const value = Number(counters[i].getAttribute("data-value"));
      const from = ui.prevCount[key] || 0;
      ui.prevCount[key] = Number.isFinite(value) ? value : 0;
      if (Number.isFinite(value) && from !== value) countUp(counters[i], value, { from: from, dur: 700 });
    }
  }

  // Al cambiar de vista, sus anillos y barras vuelven a llenarse desde cero.
  function resetViewMotion() {
    [ui.prevPct, ui.prevCount].forEach(function (map) {
      Object.keys(map).forEach(function (key) { if (key.indexOf("v:") === 0) delete map[key]; });
    });
  }

  // Aparición escalonada: solo la primera vez que se pinta cada vista.
  function markReveal() {
    if (!els.main || ui.seen[ui.view]) return;
    ui.seen[ui.view] = true;
    const blocks = els.main.querySelectorAll(":scope > .nutri-view > *");
    const limit = ((typeof window !== "undefined" && window.innerHeight) || 800) * 0.8;
    let shown = 0;
    // Solo lo que cae en la primera pantalla entra escalonado; lo demás ya está en su sitio al desplazarse
    // (así nada queda a medio animar, con tamaño o opacidad provisionales, bajo el pliegue).
    for (let i = 0; i < blocks.length; i += 1) {
      const top = typeof blocks[i].getBoundingClientRect === "function" ? blocks[i].getBoundingClientRect().top : 0;
      if (top > limit) break;
      blocks[i].setAttribute("data-reveal", "");
      blocks[i].style.setProperty("--i", String(Math.min(shown, 4)));
      shown += 1;
    }
    if (shown) reveal(els.main);
  }

  function pulse(element) {
    if (!element || !motionOn()) return;
    element.classList.remove("fx-pulse");
    void element.offsetWidth;
    element.classList.add("fx-pulse");
    setTimeout(function () { element.classList.remove("fx-pulse"); }, 950);
  }

  // Fundido cruzado al cambiar el contenido de una zona («Otra propuesta», «Cambiar plato»).
  function crossFade(element, mutate) {
    if (!element || !motionOn() || typeof element.animate !== "function" || element.__nutriFading) { mutate(); return; }
    element.__nutriFading = true;
    const out = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-in", fill: "forwards" });
    const finish = function () {
      if (!element.__nutriFading) return;
      element.__nutriFading = false;
      out.cancel();
      if (!mounted) return;
      mutate();
      element.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    };
    out.onfinish = finish;
    out.oncancel = finish;
  }

  // Salida suave antes de quitar un elemento (p. ej. una fila del registro).
  function exitThen(element, done) {
    if (!element || !motionOn() || typeof element.animate !== "function") { done(); return; }
    const anim = element.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(18px) scale(0.98)" }], { duration: 180, easing: "ease-in", fill: "forwards" });
    let called = false;
    const finish = function () { if (called) return; called = true; if (mounted) done(); };
    anim.onfinish = finish;
    anim.oncancel = finish;
  }

  // Entrada lateral del paso de configuración (dir: 1 avanza, -1 retrocede).
  function slideIn(selector, dir) {
    if (!motionOn()) return;
    const element = root.querySelector(selector);
    if (!element || typeof element.animate !== "function") return;
    element.animate([{ opacity: 0, transform: "translateX(" + (dir * 28) + "px)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }

  // --- Preferencias (borrador de configuración) -------------------------

  function draftFromPrefs() {
    const prefs = ns.prefs;
    return {
      diet: prefs.diet,
      availability: prefs.availability.slice(),
      kitchen: prefs.kitchen,
      budget: prefs.budget,
      cookingTime: prefs.cookingTime,
      mealsPerDay: prefs.mealsPerDay,
      goal: prefs.goal,
      allergens: prefs.allergens.slice(),
      customAllergies: prefs.customAllergies,
      avoidTags: prefs.avoidTags.slice(),
      likeTags: prefs.likeTags.slice(),
      supplements: prefs.supplements.map(function (entry) { return entry.id; }),
      weight: hasProfileWeight(ctx) ? profileWeight(ctx) : "",
      ack: ns.onboarded
    };
  }

  function draftToPrefs(draft) {
    const existing = {};
    ns.prefs.supplements.forEach(function (entry) { existing[entry.id] = entry; });
    return Object.assign({}, ns.prefs, {
      diet: DIETS[draft.diet] ? draft.diet : "omnivoro",
      availability: uniqueStrings(draft.availability).filter(function (id) { return GROUPS[id]; }),
      kitchen: KITCHENS[draft.kitchen] ? draft.kitchen : "completa",
      budget: BUDGETS[draft.budget] ? draft.budget : "normal",
      cookingTime: clamp(num(draft.cookingTime, 30), 5, 120),
      mealsPerDay: [3, 4, 5].indexOf(num(draft.mealsPerDay, 4)) >= 0 ? num(draft.mealsPerDay, 4) : 4,
      goal: GOALS[draft.goal] ? draft.goal : "mantener",
      allergens: uniqueStrings(draft.allergens).filter(function (id) { return ALLERGEN_IDS.indexOf(id) >= 0; }),
      customAllergies: String(draft.customAllergies || "").slice(0, 300),
      avoidTags: uniqueStrings(draft.avoidTags),
      likeTags: uniqueStrings(draft.likeTags),
      supplements: uniqueStrings(draft.supplements).map(function (id) {
        const meta = SUPPLEMENT_BY_ID[id];
        const previous = existing[id] || {};
        return {
          id: id,
          name: previous.name || (meta ? meta.name : ""),
          enabled: previous.enabled !== false,
          dose: previous.dose || "",
          notes: previous.notes || ""
        };
      })
    });
  }

  // --- Piezas de HTML reutilizables --------------------------------------

  function evidenceLinks(keys) {
    return keys.map(function (key) {
      const item = EVIDENCE[key];
      if (!item) return "";
      return "<a class=\"nutri-src\" href=\"" + esc(item.url) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + esc(item.label) + "<span class=\"nutri-sr\"> (se abre en una pestaña nueva)</span></a>";
    }).filter(Boolean).join("");
  }

  // Lista de fuentes: cada enlace ocupa su propia línea con altura táctil suficiente.
  function sourceList(keys) {
    const links = evidenceLinks(keys);
    return links ? "<span class=\"nutri-srcs\">" + links + "</span>" : "";
  }

  function checked(value) { return value ? " checked" : ""; }
  function selected(value, expected) { return value === expected ? " selected" : ""; }
  function optionMap(map, value) {
    return Object.keys(map).map(function (key) {
      return "<option value=\"" + esc(key) + "\"" + selected(value, key) + ">" + esc(map[key].label) + "</option>";
    }).join("");
  }
  function simpleOptions(map, value) {
    return Object.keys(map).map(function (key) {
      return "<option value=\"" + esc(key) + "\"" + selected(value, key) + ">" + esc(map[key]) + "</option>";
    }).join("");
  }
  function valueOf(value) { return value === null || value === undefined ? "" : String(value); }

  function radioCards(name, map, value) {
    return Object.keys(map).map(function (key) {
      const item = map[key];
      const id = name + "-" + key;
      return "<label class=\"nutri-choice\" for=\"" + esc(id) + "\"><input id=\"" + esc(id) + "\" type=\"radio\" name=\"" + esc(name) + "\" value=\"" + esc(key) + "\"" + checked(value === key) + "><span><strong>" + esc(item.label) + "</strong>" + (item.detail ? "<small>" + esc(item.detail) + "</small>" : "") + "</span></label>";
    }).join("");
  }

  function checkCards(name, items, selectedValues, options) {
    const selectedList = asArray(selectedValues);
    const prefix = (options && options.idPrefix) || name;
    return items.map(function (item) {
      const id = prefix + "-" + item.id;
      return "<label class=\"nutri-choice nutri-choice-check\" for=\"" + esc(id) + "\"><input id=\"" + esc(id) + "\" type=\"checkbox\" name=\"" + esc(name) + "\" value=\"" + esc(item.id) + "\"" + checked(selectedList.indexOf(item.id) >= 0) + "><span><strong>" + esc(item.label) + "</strong>" + (item.detail ? "<small>" + esc(item.detail) + "</small>" : "") + "</span></label>";
    }).join("");
  }

  function slotChecks(name, selectedSlots, idPrefix) {
    return ALL_SLOTS.map(function (slot) {
      const id = (idPrefix || name) + "-slots-" + slot;
      return "<label class=\"nutri-inline-check\" for=\"" + esc(id) + "\"><input id=\"" + esc(id) + "\" type=\"checkbox\" name=\"" + esc(name) + "\" value=\"" + esc(slot) + "\"" + checked(asArray(selectedSlots).indexOf(slot) >= 0) + "> " + esc(SLOTS[slot].label) + "</label>";
    }).join("");
  }

  function allergenChecks(name, selectedAllergens, idPrefix) {
    return ALLERGENS.map(function (item) {
      const id = (idPrefix || name) + "-" + name + "-" + item.id;
      return "<label class=\"nutri-inline-check\" for=\"" + esc(id) + "\"><input id=\"" + esc(id) + "\" type=\"checkbox\" name=\"" + esc(name) + "\" value=\"" + esc(item.id) + "\"" + checked(asArray(selectedAllergens).indexOf(item.id) >= 0) + "> " + esc(item.label) + "</label>";
    }).join("");
  }

  function slotOptionsHTML(value) {
    return ALL_SLOTS.map(function (slot) { return "<option value=\"" + esc(slot) + "\"" + selected(value, slot) + ">" + esc(SLOTS[slot].label) + "</option>"; }).join("");
  }

  function groupLabel(group) { return GROUPS[group] ? GROUPS[group].label : group; }

  // «Proteína 37 g · Hidratos 50 g · Grasas 12 g»: palabras completas, más claras que P/H/G.
  function macroLine(m, digits) {
    const f = digits ? fmt1 : fmt;
    // Espacios duros: cada dato («Hidratos 82,8 g») se queda en una sola línea; solo se parte en los «·».
    const nb = " ";
    return "Proteína" + nb + f(m.protein) + nb + "g · Hidratos" + nb + f(m.carbs) + nb + "g · Grasas" + nb + f(m.fat) + nb + "g";
  }

  function allergenNames(ids) {
    return asArray(ids).map(function (id) {
      const item = ALLERGENS.filter(function (a) { return a.id === id; })[0];
      return item ? item.label : id;
    });
  }

  function roleLabel(role) {
    return role === "protein" ? "Proteína" : role === "carb" ? "Hidratos" : role === "fat" ? "Grasas" : "Verdura o fruta";
  }

  function dietLabel(food) {
    if (food.kind === "plant" && food.vegan === false) return "Vegetariano";
    if (food.kind === "plant") return "Vegano";
    if (food.kind === "dairy" || food.kind === "egg") return "Vegetariano";
    if (food.kind === "fish") return "Pescetariano";
    if (food.kind === "meat") return "Omnívoro";
    return food.dietOk ? "Apto para mi dieta" : "Revisar origen";
  }

  function householdLabel(food, grams) {
    const h = food.household;
    if (!h || !h.per || h.per <= 0) return "";
    const count = num(grams) / h.per;
    if (count < 0.35) return "";
    const rounded = count >= 2 ? Math.round(count * 2) / 2 : Math.round(count * 10) / 10;
    const label = rounded <= 1 ? (h.label || "ración") : (h.plural || h.label || "raciones");
    return "≈ " + fmt1(rounded) + " " + label;
  }

  // Barra de progreso accesible: valuemax es el objetivo y valuetext lo dice con palabras.
  // Con `key` la barra se anima desde su valor anterior (animateAll); sin `key` queda fija.
  function progressBar(label, value, target, unit, extraClass, key) {
    const v = Math.max(0, num(value));
    const t = Math.max(0, num(target));
    const max = t > 0 ? t : 100;
    const now = clamp(v, 0, max);
    const frac = t > 0 ? clamp(v / t, 0, 1) : 0;
    const text = fmt(v) + " de " + fmt(t) + " " + unit + (t > 0 ? " (" + Math.round(v / t * 100) + " %)" : "");
    const start = key ? round3(ui.prevPct[key] || 0) : round3(frac);
    return "<div class=\"fx-bar nutri-bar" + (extraClass ? " " + extraClass : "") + "\" role=\"progressbar\" aria-label=\"" + esc(label) + "\" aria-valuemin=\"0\" aria-valuemax=\"" + round1(max) + "\" aria-valuenow=\"" + round1(now) + "\" aria-valuetext=\"" + esc(text) + "\" style=\"--pct:" + start + "\"" +
      (key ? " data-pct-key=\"" + esc(key) + "\" data-pct=\"" + round3(frac) + "\"" : "") + "><i></i></div>";
  }

  function slug(text) { return norm(text).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  // Estado de un macro frente a su objetivo, con palabras (no solo con color).
  function gapState(value, target, unit) {
    if (!(target > 0)) return { cls: "", text: "Sin objetivo" };
    if (value >= target * 0.95 && value <= target * 1.05) return { cls: "is-ok", text: "En objetivo" };
    const diff = Math.round(value - target);
    if (diff < 0) return { cls: "is-low", text: "Faltan " + fmt(Math.abs(diff)) + " " + unit };
    return { cls: "is-high", text: fmt(diff) + " " + unit + " por encima" };
  }

  function statCard(label, value, target, unit) {
    const state = gapState(value, target, unit);
    return "<div class=\"fx-flat nutri-card nutri-stat\"><p class=\"eyebrow\">" + esc(label) + "</p><p class=\"nutri-stat-value\">" + fmt(value) + "<span> / " + fmt(target) + " " + esc(unit) + "</span></p>" + progressBar(label, value, target, unit, "", "v:stat-" + slug(label)) + "<p class=\"muted\">" + esc(state.text) + "</p></div>";
  }

  // Bloque desplegable con explicación (la altura se anima de 0fr a 1fr; cerrado no se enfoca ni se lee).
  function discHTML(key, label, bodyHTML) {
    const open = !!ui.open[key];
    const id = "nutri-disc-" + slug(key);
    return "<div class=\"nutri-disc" + (open ? " is-open" : "") + "\"><button class=\"nutri-disc-btn\" type=\"button\" data-action=\"disc\" data-key=\"" + esc(key) + "\" aria-expanded=\"" + (open ? "true" : "false") + "\" aria-controls=\"" + id + "\"><span>" + esc(label) + "</span><span class=\"nutri-disc-chev\" aria-hidden=\"true\"></span></button>" +
      "<div class=\"nutri-disc-body\" id=\"" + id + "\"" + (open ? "" : " inert") + "><div class=\"nutri-disc-inner\">" + bodyHTML + "</div></div></div>";
  }

  // Por qué el objetivo de un macro vale lo que vale (con los factores reales del cálculo).
  function macroWhy(key, day, target) {
    const prefs = ns.prefs;
    const manual = prefs.manualTargets || {};
    if (prefs.targetMode === "manual" && num(manual.protein, 0) > 0 && num(manual.carbs, 0) > 0 && num(manual.fat, 0) > 0) {
      return "Es el valor que fijaste a mano en «Objetivos». Si quieres que se calcule solo con tu peso y el tipo de día, vuelve al modo automático.";
    }
    const dayKey = normalizeDay(day);
    const rules = TARGET_RULES[dayKey] || TARGET_RULES.rest;
    const weight = profileWeight(ctx);
    const label = lowerFirst((DAYS[dayKey] || DAYS.rest).label);
    const goal = prefs.goal === "cut" ? " Se reduce un poco porque tu objetivo es reducir grasa." : prefs.goal === "gain" ? " Se aumenta un poco porque tu objetivo es ganar masa." : "";
    if (key === "kcal") return "Es la suma de la proteína (4 kcal por gramo), los hidratos (4 kcal por gramo) y las grasas (9 kcal por gramo) de hoy, redondeada a 10 kcal. Hoy: " + fmt(target) + " kcal.";
    if (key === "protein") return "Se calcula con " + fmt(rules.protein, 1) + " g por kg en un día de " + label + ": " + fmt(rules.protein, 1) + " × " + fmt(weight, 1) + " kg ≈ " + fmt(target) + " g. Ayuda a mantener y reparar el músculo, y conviene repartirla entre todas las comidas.";
    if (key === "carbs") return "Se calcula con " + fmt(rules.carbs, 1) + " g por kg en un día de " + label + " (≈ " + fmt(target) + " g con " + fmt(weight, 1) + " kg)." + goal + " Son el combustible del entrenamiento y del partido: suben en los días de fútbol y partido y bajan en los de descanso.";
    return "Se calcula con " + fmt(rules.fat, 1) + " g por kg en un día de " + label + " (≈ " + fmt(target) + " g con " + fmt(weight, 1) + " kg)." + goal + " Cubren hormonas, vitaminas liposolubles y energía; no conviene bajar de unos 0,8 g por kg.";
  }

  // Lo que falta de cada macro, con la explicación de su objetivo a un toque.
  function summaryHTML(summary, day) {
    const rows = [["kcal", "Calorías", summary.kcal, summary.targets.kcal, "kcal"], ["protein", "Proteína", summary.protein, summary.targets.protein, "g"], ["carbs", "Hidratos", summary.carbs, summary.targets.carbs, "g"], ["fat", "Grasas", summary.fat, summary.targets.fat, "g"]];
    return "<ul class=\"nutri-gaps\" aria-label=\"Cuánto falta de cada macro\">" + rows.map(function (row) {
      const state = gapState(row[2], row[3], row[4]);
      return "<li class=\"nutri-gap\"><div class=\"nutri-gap-line\"><span class=\"nutri-gap-name\">" + esc(row[1]) + "</span><span class=\"nutri-gap-state " + state.cls + "\">" + esc(state.text) + "</span></div>" +
        discHTML("why-" + row[0], "¿Por qué este objetivo?", "<p>" + esc(macroWhy(row[0], day, row[3])) + "</p>") + "</li>";
    }).join("") + "</ul>";
  }

  // Anillos de resumen (calorías, proteína, hidratos y grasas): se llenan al entrar y al cambiar el registro.
  function ringHTML(key, label, value, target, unit) {
    const pct = target > 0 ? value / target : 0;
    const shown = Math.round(value);
    const pk = "h:" + key;
    const aria = label + ": " + fmt(value) + " de " + fmt(target) + " " + unit + (target > 0 ? " (" + Math.round(pct * 100) + " %)" : "");
    return "<div class=\"nutri-ring nutri-ring-" + key + (pct > 1.1 ? " is-over" : "") + "\" role=\"img\" aria-label=\"" + esc(aria) + "\">" +
      "<svg class=\"fx-ring\" viewBox=\"0 0 44 44\" aria-hidden=\"true\" focusable=\"false\" style=\"--pct:" + round3(ui.prevPct[pk] || 0) + "\" data-pct-key=\"" + pk + "\" data-pct=\"" + round3(pct) + "\"><circle class=\"fx-ring-track\" cx=\"22\" cy=\"22\" r=\"19\"></circle><circle class=\"fx-ring-arc\" cx=\"22\" cy=\"22\" r=\"19\" pathLength=\"1\"></circle></svg>" +
      "<div class=\"nutri-ring-body\" aria-hidden=\"true\"><strong data-count-key=\"" + pk + "\" data-value=\"" + shown + "\">" + fmt(shown) + "</strong><small>/ " + fmt(target) + " " + esc(unit) + "</small></div>" +
      "<span class=\"nutri-ring-name\" aria-hidden=\"true\">" + esc(label) + "</span></div>";
  }

  function topStats(summary) {
    return "<div class=\"nutri-ring-group\" role=\"group\" aria-label=\"Resumen de hoy\">" +
      ringHTML("kcal", "Calorías", summary.kcal, summary.targets.kcal, "kcal") +
      ringHTML("protein", "Proteína", summary.protein, summary.targets.protein, "g") +
      ringHTML("carbs", "Hidratos", summary.carbs, summary.targets.carbs, "g") +
      ringHTML("fat", "Grasas", summary.fat, summary.targets.fat, "g") +
      "</div>";
  }

  // --- Formulario de alimento (manual o de código de barras) -------------

  function renderFoodForm(options) {
    const v = options.values || {};
    const prefix = options.prefix || "food";
    const mode = options.mode || "manual";
    const barcode = options.barcode || "";
    const role = v.role || "protein";
    const group = v.group || "otros";
    const kind = v.kind || "unknown";
    const slots = asArray(v.slots).length ? v.slots : defaultSlotsForRole(role);
    const allergens = asArray(v.allergens);
    const traces = asArray(v.traces);
    const heading = options.heading || "Añadir alimento";
    const submit = options.submit || "Guardar alimento";
    const formName = mode === "barcode" ? "save-barcode" : "manual-food";
    const showAllergens = (options.openAllergens || allergens.length || traces.length) ? " open" : "";
    return "<form class=\"nutri-form\" data-form=\"" + formName + "\" aria-labelledby=\"" + esc(prefix) + "-title\" novalidate>" +
      "<h4 id=\"" + esc(prefix) + "-title\">" + esc(heading) + "</h4>" +
      (barcode ? "<input type=\"hidden\" name=\"barcode\" value=\"" + esc(barcode) + "\">" : "") +
      (options.source ? "<input type=\"hidden\" name=\"source\" value=\"" + esc(options.source) + "\">" : "") +
      "<div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-name\">Nombre<input id=\"" + esc(prefix) + "-name\" name=\"name\" type=\"text\" maxlength=\"120\" required aria-required=\"true\" value=\"" + esc(valueOf(v.name)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-brand\">Marca (opcional)<input id=\"" + esc(prefix) + "-brand\" name=\"brand\" type=\"text\" maxlength=\"80\" value=\"" + esc(valueOf(v.brand)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-group\">Grupo<select id=\"" + esc(prefix) + "-group\" name=\"group\">" + optionMap(GROUPS, group) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-role\">Papel en el plan<select id=\"" + esc(prefix) + "-role\" name=\"role\">" + optionMap({ protein: { label: "Proteína" }, carb: { label: "Hidratos" }, fat: { label: "Grasas" }, produce: { label: "Verdura o fruta" } }, role) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-kind\">Origen<select id=\"" + esc(prefix) + "-kind\" name=\"kind\">" + optionMap({ plant: { label: "Vegetal" }, dairy: { label: "Lácteo" }, egg: { label: "Huevo" }, meat: { label: "Carne" }, fish: { label: "Pescado" }, unknown: { label: "No estoy seguro" } }, kind) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-base\">Ración habitual (g)<input id=\"" + esc(prefix) + "-base\" name=\"base\" type=\"number\" inputmode=\"decimal\" min=\"10\" max=\"500\" step=\"5\" value=\"" + esc(valueOf(v.base || 100)) + "\"></label>" +
      "</div>" +
      "<label class=\"nutri-inline-check\" for=\"" + esc(prefix) + "-dietok\"><input id=\"" + esc(prefix) + "-dietok\" name=\"dietOk\" type=\"checkbox\"" + checked(!!v.dietOk) + "> He comprobado en la etiqueta que es apto para mi dieta (solo importa si el origen es «No estoy seguro»)</label>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Macros por 100 g</legend><p class=\"muted\">No por ración. Si el envase da valores por ración, conviértelos antes.</p><div class=\"nutri-grid4\">" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-kcal\">Energía (kcal)<input id=\"" + esc(prefix) + "-kcal\" name=\"kcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"900\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.kcal || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-protein\">Proteína (g)<input id=\"" + esc(prefix) + "-protein\" name=\"protein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.protein || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-carbs\">Hidratos (g)<input id=\"" + esc(prefix) + "-carbs\" name=\"carbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.carbs || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-fat\">Grasas (g)<input id=\"" + esc(prefix) + "-fat\" name=\"fat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.fat || 0)) + "\"></label>" +
      "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Preparación</legend><div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-prep\">Tiempo (min)<input id=\"" + esc(prefix) + "-prep\" name=\"prepMin\" type=\"number\" min=\"0\" max=\"240\" step=\"1\" value=\"" + esc(valueOf(v.prepMin == null ? 10 : v.prepMin)) + "\"></label>" +
      "<label class=\"nutri-inline-check\" for=\"" + esc(prefix) + "-nocook\"><input id=\"" + esc(prefix) + "-nocook\" name=\"noCook\" type=\"checkbox\"" + checked(!!v.noCook) + "> Se puede comer sin cocinar</label>" +
      "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Comidas en las que encaja</legend><div class=\"nutri-check-row\">" + slotChecks("slots", slots, prefix) + "</div></fieldset>" +
      "<details class=\"nutri-folds nutri-folds-inner\"" + showAllergens + "><summary>Alérgenos, trazas e ingredientes</summary><p class=\"nutri-source-note\">Si eliges lácteo, huevo o pescado como origen, se añade su alérgeno habitual. Revisa siempre la etiqueta.</p>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Contiene</legend><div class=\"nutri-check-row\">" + allergenChecks("allergens", allergens, prefix) + "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Puede contener trazas de</legend><div class=\"nutri-check-row\">" + allergenChecks("traces", traces, prefix) + "</div></fieldset>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-notes\">Ingredientes o notas<textarea id=\"" + esc(prefix) + "-notes\" name=\"notes\" rows=\"2\" maxlength=\"400\">" + esc(valueOf(v.notes)) + "</textarea></label></details>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p>" +
      "<button class=\"fx-btn fx-btn-gold\" type=\"submit\">" + esc(submit) + "</button>" +
      "</form>";
  }

  // --- Cabeceras de sección ------------------------------------------------

  function sectionHead(eyebrow, id, title, hint, extra) {
    return "<div class=\"nutri-section-head\"><div>" + (eyebrow ? "<p class=\"eyebrow\">" + esc(eyebrow) + "</p>" : "") + "<h3 id=\"" + esc(id) + "\" tabindex=\"-1\">" + esc(title) + "</h3>" + (hint ? "<p class=\"muted\">" + esc(hint) + "</p>" : "") + "</div>" + (extra || "") + "</div>";
  }

  // --- Hoy -----------------------------------------------------------------

  function hydrationInner() {
    const date = currentDate();
    const day = currentDay();
    const ml = waterMl(ns, date);
    const target = waterTarget(profile(), day);
    const steps = asArray(ns.waterSteps[date]);
    const boost = WATER_BOOST_DAYS.indexOf(day) >= 0;
    const status = ml >= target ? "Objetivo cubierto. Bebe según sed." : "Faltan " + fmt(target - ml) + " ml.";
    return "<div class=\"nutri-water-head\"><div><p class=\"eyebrow\">Hidratación</p><h4 id=\"nutri-water-title\">Agua de hoy</h4></div>" +
      "<p class=\"nutri-water-value\"><strong data-count-key=\"v:water\" data-value=\"" + ml + "\">" + fmt(ml) + "</strong><span> / " + fmt(target) + " ml</span></p></div>" +
      progressBar("Agua de hoy", ml, target, "ml", "fx-bar-cool nutri-bar-water", "v:water-bar") +
      "<p class=\"muted\">" + esc(status) + " Objetivo orientativo: unos 35 ml por kg" + (boost ? " y 500 ml más por ser día de " + esc(lowerFirst(dayLabel(day))) : "") + ". Ajusta según sed, calor y sudoración.</p>" +
      "<div class=\"nutri-water-actions\">" +
      "<button class=\"fx-btn nutri-water-btn\" type=\"button\" data-action=\"water-add\" data-ml=\"250\">+250 ml<span class=\"nutri-sr\"> de agua</span></button>" +
      "<button class=\"fx-btn nutri-water-btn\" type=\"button\" data-action=\"water-add\" data-ml=\"500\">+500 ml<span class=\"nutri-sr\"> de agua</span></button>" +
      "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"water-undo\"" + (steps.length ? "" : " disabled") + ">Deshacer último</button>" +
      "</div>";
  }

  function suggestionInner(date) {
    const day = dayForDate(ctx, ns, date);
    const result = remainingSuggestions(ns, profile(), date, day);
    if (result.status === "empty") return "";
    let body = "";
    if (result.status === "missing") {
      body = "<ul class=\"nutri-suggest-list\">" + result.items.map(function (item) {
        return "<li><p>Te faltan ~" + fmt(item.need) + " g de " + esc(item.label) + ":</p><div class=\"nutri-chip-row\">" + item.options.map(function (option) {
          return "<button class=\"nutri-chip\" type=\"button\" data-action=\"add-suggestion\" data-food-id=\"" + esc(option.food.id) + "\" data-grams=\"" + esc(option.grams) + "\" data-date=\"" + esc(date) + "\" aria-label=\"Añadir " + esc(fmt(option.grams)) + " g de " + esc(option.food.name) + " al registro\"><span class=\"nutri-chip-name\">" + esc(option.food.name) + "</span><span class=\"nutri-chip-meta\">" + esc(fmt(option.grams)) + " g</span></button>";
        }).join("") + "</div></li>";
      }).join("") + "</ul>";
    } else {
      body = "<p>" + esc(result.text) + "</p>";
    }
    return "<div class=\"fx-flat nutri-card nutri-suggest\"><p class=\"eyebrow\">Siguiente paso</p><h4>Para completar el día</h4>" + body + "<p class=\"nutri-source-note\">Sugerencias del catálogo según tu dieta, alergias y disponibilidad. Son orientativas.</p></div>";
  }

  // Explicación de la propuesta (se repinta con ella: lleva sus totales).
  function planWhyHTML(plan) {
    const diet = (DIETS[ns.prefs.diet] || DIETS.omnivoro).label;
    const target = plan.targets || zeroTotals();
    const totals = plan.totals || zeroTotals();
    const pct = target.kcal > 0 ? Math.round(totals.kcal / target.kcal * 100) : 0;
    return discHTML("why-plan", "Por qué esta propuesta",
      "<p>Reparte tu objetivo de hoy (" + fmt(target.kcal) + " kcal y " + fmt(target.protein) + " g de proteína) entre " + plan.meals.length + " comidas. En cada una se eligen alimentos que encajan con tu patrón alimentario (" + esc(lowerFirst(diet)) + "), tus alergias y lo que tienes disponible, y se ajustan los gramos hasta acercarse al objetivo de calorías y de proteína.</p>" +
      "<p>Esta propuesta suma " + fmt(totals.kcal) + " kcal (" + pct + " % del objetivo). «Otra propuesta» cambia los platos sin salirse de tus filtros; «Cambiar plato» lo hace solo en una comida.</p>");
  }

  function renderToday() {
    const plan = currentPlan();
    const summary = currentSummary();
    const day = DAYS[currentDay()] || DAYS.rest;
    const hasMeals = plan.meals.some(function (meal) { return meal.items.length; });
    const planBlock = hasMeals
      ? sectionHead("Propuesta orientativa", "nutri-meals-title", "Comidas de hoy", "", "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"plan-variant\">Otra propuesta</button>") +
        "<div data-region=\"planwhy\">" + planWhyHTML(plan) + "</div>" +
        "<div class=\"nutri-meals\" data-region=\"plan\">" + plan.meals.map(function (meal, index) { return renderMealCard(meal, index); }).join("") + "</div>" +
        "<div data-region=\"plantotal\">" + renderPlanTotal(plan) + "</div>"
      : "<div class=\"fx-flat nutri-card nutri-empty\"><p class=\"eyebrow\">Propuesta</p><h4>No hay suficientes alimentos disponibles</h4><p>Revisa tu disponibilidad, dieta, alérgenos o alimentos evitados. Necesitas al menos una fuente de proteína y otra de hidratos para generar propuestas.</p><button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"edit-prefs\">Revisar preferencias</button></div>";
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-today-title\">" +
      "<div class=\"nutri-day-guide\"><p class=\"eyebrow\">Día de " + esc(lowerFirst(day.label)) + "</p><p>" + esc(day.guide) + "</p><p class=\"muted\">Hidrátate según sed, calor y sudoración. Las cantidades son orientativas y no sustituyen una pauta individual.</p></div>" +
      sectionHead("Resumen real", "nutri-today-title", "Hoy", "", "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"log\">Registrar lo que comas</button>") +
      "<div data-region=\"summary\">" + summaryHTML(summary, currentDay()) + "</div>" +
      "<div class=\"fx-flat nutri-card nutri-water\" role=\"group\" aria-labelledby=\"nutri-water-title\" data-region=\"hydration\">" + hydrationInner() + "</div>" +
      "<div data-region=\"suggest\">" + suggestionInner(currentDate()) + "</div>" +
      planBlock +
      "<div class=\"fx-flat nutri-card nutri-note\"><h4>Antes de empezar</h4><ul><li>Las cantidades son aproximadas: ajusta a hambre, horario y entrenamiento.</li><li>El peso de carnes, pescados y huevos se indica en crudo o cocinado según el nombre del alimento. No mezcles ambos al pesar.</li><li>No estrenes alimentos ni suplementos el día de partido.</li><li>Si tienes una alergia grave, revisa cada etiqueta y sigue tu plan médico.</li></ul></div>" +
      "</section>";
  }

  // Contenido de una comida de la propuesta (se repinta con fundido al cambiar de plato).
  function mealInner(meal, index) {
    const slot = SLOTS[meal.slot] || { label: meal.slot };
    const total = meal.totals || zeroTotals();
    return "<div class=\"nutri-meal-head\"><div><h4 id=\"meal-title-" + index + "\">" + esc(slot.label) + "</h4><p class=\"muted\">≈ " + Math.round(meal.share * 100) + " % de tus objetivos</p></div><p class=\"nutri-meal-kcal\">" + fmt(total.kcal) + " kcal</p></div>" +
      (meal.items.length ? "<ul class=\"nutri-plan-items\">" + meal.items.map(function (item, itemIndex) {
        const macros = item.macros || itemMacros(item.food, item.grams);
        const household = householdLabel(item.food, item.grams);
        return "<li class=\"nutri-plan-item\"><div class=\"nutri-plan-food\"><strong>" + esc(item.food.name) + "</strong><span>" + fmt(item.grams) + " g" + (household ? " · " + esc(household) : "") + "</span></div>" +
          "<p class=\"nutri-plan-macros\">" + fmt(macros.kcal) + " kcal · " + esc(macroLine(macros, true)) + "</p>" +
          (item.alternatives && item.alternatives.length ? "<p class=\"nutri-plan-alts\"><span class=\"muted\">Cambios equivalentes:</span> " + item.alternatives.map(function (alt) { return esc(fmt(alt.grams)) + " g de " + esc(alt.food.name); }).join(" · ") + "</p>" : "") +
          "<button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"add-plan-item\" data-meal-index=\"" + index + "\" data-item-index=\"" + itemIndex + "\" aria-label=\"Añadir " + esc(item.food.name) + " al registro\">Añadir</button></li>";
      }).join("") + "</ul>" : "<p class=\"nutri-empty-inline\">No hay una combinación disponible para esta comida con tus filtros actuales.</p>") +
      "<div class=\"nutri-meal-foot\"><p class=\"muted\">" + esc(macroLine(total, true)) + "</p><div class=\"nutri-meal-actions\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"meal-variant\" data-meal=\"" + esc(meal.slot) + "\">Cambiar plato</button>" + (meal.items.length ? "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"add-meal\" data-meal-index=\"" + index + "\">Añadir este menú</button>" : "") + "</div></div>";
  }

  function renderMealCard(meal, index) {
    return "<article class=\"fx-glass nutri-meal\" aria-labelledby=\"meal-title-" + index + "\" data-region=\"meal:" + esc(meal.slot) + "\">" + mealInner(meal, index) + "</article>";
  }

  function renderPlanTotal(plan) {
    const totals = plan.totals || zeroTotals();
    const target = plan.targets || zeroTotals();
    const pct = target.kcal > 0 ? Math.round(totals.kcal / target.kcal * 100) : 0;
    const difference = Math.round(totals.kcal - target.kcal);
    return "<div class=\"fx-flat nutri-card nutri-plan-total\"><div><p class=\"eyebrow\">Propuesta completa</p><p class=\"nutri-plan-total-value\">" + fmt(totals.kcal) + " kcal <span class=\"muted\">de " + fmt(target.kcal) + " kcal (" + pct + " %)</span></p></div>" +
      "<p class=\"muted\">" + esc(macroLine(totals, true)) + "</p>" +
      "<p class=\"muted\">" + (Math.abs(difference) > Math.max(150, target.kcal * 0.12) ? "La propuesta se queda " + (difference < 0 ? "por debajo" : "por encima") + " del objetivo. Ajusta las raciones o usa los cambios sugeridos." : "La propuesta se acerca a tus objetivos. Ajusta según hambre y entrenamiento.") + "</p></div>";
  }

  // --- Registro --------------------------------------------------------------

  function lastGramsFor(foodId) {
    const dates = Object.keys(ns.log).filter(validDate).sort().reverse();
    for (let d = 0; d < dates.length; d += 1) {
      const entries = entriesOf(dates[d]);
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        if (entries[i].foodId === foodId && num(entries[i].grams) > 0) return num(entries[i].grams);
      }
    }
    return 0;
  }

  // Alimentos de un toque: favoritos (con los gramos de la última vez) y los 12 recientes.
  function quickLists() {
    const allergy = allergyProfile(ns.prefs);
    const safe = function (food) {
      return !food || (!foodAllergenConflicts(food, ns.prefs, allergy).length && !foodTraceConflicts(food, ns.prefs, allergy).length);
    };
    const favorites = ns.favorites.map(function (id) { return findFood(ns, id); }).filter(function (food) { return food && safe(food); }).map(function (food) {
      return { key: "fav:" + food.id, name: food.name, foodId: food.id, grams: lastGramsFor(food.id) || food.base, free: false, entry: null };
    });
    const recents = recentFoods(ns, 12).filter(function (item) {
      return item.free || safe(findFood(ns, item.foodId));
    }).map(function (item) {
      return { key: item.key, name: item.name, foodId: item.foodId, grams: item.grams, free: item.free, entry: item.entry };
    });
    return { favorites: favorites, recents: recents };
  }

  function chipHTML(item) {
    const meta = item.free ? fmt(entryMacros(item.entry).kcal) + " kcal" : fmt(item.grams) + " g";
    return "<button class=\"nutri-chip\" type=\"button\" data-action=\"quick-add\" data-key=\"" + esc(item.key) + "\" aria-label=\"Añadir " + esc(item.name) + ", " + esc(meta) + ", al registro\"><span class=\"nutri-chip-name\">" + esc(item.name) + "</span><span class=\"nutri-chip-meta\">" + esc(meta) + "</span></button>";
  }

  function quickInner() {
    const lists = quickLists();
    return (lists.favorites.length ? "<div class=\"nutri-quick-group\"><h4>Favoritos</h4><div class=\"nutri-chip-row\">" + lists.favorites.map(chipHTML).join("") + "</div></div>" : "") +
      (lists.recents.length ? "<div class=\"nutri-quick-group\"><h4>Recientes</h4><div class=\"nutri-chip-row\">" + lists.recents.map(chipHTML).join("") + "</div></div>" : "") +
      (!lists.favorites.length && !lists.recents.length ? "<p class=\"muted\">Aquí aparecerán tus alimentos recientes y tus favoritos para añadirlos con un toque.</p>" : "");
  }

  function foodOptionsHTML(selectedId) {
    const foods = allFoods(ns).slice().sort(function (a, b) { return a.name.localeCompare(b.name, "es"); });
    const favs = foods.filter(function (food) { return ns.favorites.indexOf(food.id) >= 0; });
    const option = function (food) {
      return "<option value=\"" + esc(food.id) + "\"" + selected(selectedId, food.id) + ">" + esc(food.name) + " — " + fmt(food.kcal) + " kcal/100 g</option>";
    };
    return (favs.length ? "<optgroup label=\"Favoritos\">" + favs.map(option).join("") + "</optgroup>" : "") +
      Object.keys(GROUPS).map(function (group) {
        const list = foods.filter(function (food) { return food.group === group; });
        if (!list.length) return "";
        return "<optgroup label=\"" + esc(GROUPS[group].label) + "\">" + list.map(option).join("") + "</optgroup>";
      }).join("");
  }

  function rowMacrosText(entry) {
    const macros = entryMacros(entry);
    return fmt(macros.kcal) + " kcal · " + macroLine(macros, true);
  }

  function renderLogRow(entry, date) {
    const id = String(entry.id);
    const free = !isObj(entry.per100);
    const meal = normalizeMeal(entry.meal);
    const food = entry.foodId ? findFood(ns, String(entry.foodId)) : null;
    const name = entry.name || "Alimento";
    return "<li class=\"fx-flat nutri-log-row\" data-entry-row=\"" + esc(id) + "\"" + (ui.fresh.indexOf(id) >= 0 ? " data-fresh" : "") + "><div class=\"nutri-log-name\"><strong>" + esc(name) + (free ? " <span class=\"nutri-badge nutri-badge-soft\">Comida libre</span>" : "") + "</strong><span class=\"muted\" data-region=\"row:" + esc(id) + "\">" + esc(rowMacrosText(entry)) + "</span></div>" +
      (free ? "<span class=\"nutri-log-nogram\" aria-hidden=\"true\"></span>" : "<label class=\"nutri-field nutri-log-grams\" for=\"log-grams-" + esc(id) + "\">Gramos<input id=\"log-grams-" + esc(id) + "\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"5000\" step=\"1\" value=\"" + esc(valueOf(entry.grams)) + "\" data-action=\"log-grams\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Gramos de " + esc(name) + "\"></label>") +
      "<label class=\"nutri-field nutri-log-meal\" for=\"log-meal-" + esc(id) + "\">Comida<select id=\"log-meal-" + esc(id) + "\" data-action=\"log-meal\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Comida de " + esc(name) + "\">" + slotOptionsHTML(meal) + "</select></label>" +
      "<div class=\"nutri-log-actions\">" + (food ? favButton(food, true, id) : "") +
      "<button class=\"fx-btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"log-delete\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Eliminar " + esc(name) + " del registro\">Eliminar</button></div>" +
      "<p class=\"nutri-row-error\" id=\"log-err-" + esc(id) + "\" role=\"alert\" hidden></p></li>";
  }

  function favButton(food, compact, entryId) {
    const on = ns.favorites.indexOf(food.id) >= 0;
    return "<button class=\"nutri-star" + (on ? " is-on" : "") + (compact ? " nutri-star-compact" : "") + "\" type=\"button\" data-action=\"toggle-fav\" data-food-id=\"" + esc(food.id) + "\"" + (entryId ? " data-entry-id=\"" + esc(entryId) + "\"" : "") + " aria-pressed=\"" + (on ? "true" : "false") + "\" aria-label=\"Favorito: " + esc(food.name) + "\"><span aria-hidden=\"true\">" + (on ? "★" : "☆") + "</span>" + (compact ? "" : "<span class=\"nutri-star-text\">Favorito</span>") + "</button>";
  }

  function entriesInner(date) {
    const entries = entriesOf(date);
    if (!entries.length) {
      return "<div class=\"fx-flat nutri-card nutri-empty\"><h4>El registro está vacío</h4><p>Añade alimentos arriba, copia otro día o vuelve a la propuesta del día para registrar una comida completa.</p><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"today\">Ver propuesta</button></div>";
    }
    return ALL_SLOTS.map(function (slot) {
      const rows = entries.filter(function (entry) { return normalizeMeal(entry.meal) === slot; });
      if (!rows.length) return "";
      const total = sumLog(rows);
      return "<div class=\"nutri-log-group\" data-flip=\"grp:" + slot + "\"><h4>" + esc(SLOTS[slot].label) + " <span class=\"muted nutri-group-kcal\">" + fmt(total.kcal) + " kcal</span></h4><ul class=\"nutri-log-list\">" + rows.map(function (entry) { return renderLogRow(entry, date); }).join("") + "</ul></div>";
    }).join("");
  }

  // Día de origen que se ofrece al copiar: el elegido o, si no hay, el anterior al que se está viendo.
  function copyFromDate(date) {
    return validDate(ui.copyFrom) && ui.copyFrom !== date ? ui.copyFrom : shiftDate(date, -1);
  }

  function copyInfoInner(from) {
    if (!validDate(from)) return "Elige una fecha válida.";
    const entries = entriesOf(from);
    if (!entries.length) return "No hay registro el " + displayDate(from) + ".";
    const total = sumLog(entries);
    return displayDate(from) + ": " + entries.length + (entries.length === 1 ? " entrada" : " entradas") + " · " + fmt(total.kcal) + " kcal.";
  }

  function renderLog() {
    const date = logDate();
    const day = dayForDate(ctx, ns, date);
    const summary = summaryForDate(ns, profile(), date, day);
    const copyFrom = copyFromDate(date);
    const dateControls = "<div class=\"nutri-date-nav\"><button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"log-shift\" data-by=\"-1\" aria-label=\"Día anterior\">‹</button>" +
      "<label class=\"nutri-field nutri-date-field\" for=\"nutri-log-date\">Fecha<input id=\"nutri-log-date\" type=\"date\" value=\"" + esc(date) + "\" data-action=\"log-date\"></label>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"log-shift\" data-by=\"1\" aria-label=\"Día siguiente\">›</button></div>";
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-log-title\">" +
      sectionHead("Registro real", "nutri-log-title", "Lo que has comido", "Se suma todo lo que añadas. Puedes editar gramos, cambiar la comida o eliminar cada entrada.", dateControls) +
      (date !== currentDate() ? "<p class=\"nutri-callout nutri-callout-soft\">Estás viendo otra fecha (" + esc(dayLabel(day)) + "). Los objetivos se estiman con tu calendario de entrenamiento.</p>" : "") +
      "<div data-region=\"summary\">" + summaryHTML(summary, day) + "</div>" +
      "<div data-region=\"suggest\">" + suggestionInner(date) + "</div>" +
      "<div class=\"fx-flat nutri-card nutri-quick\"><h3 id=\"nutri-add-title\">Añadir al registro</h3>" +
      "<label class=\"nutri-field nutri-quick-meal\" for=\"nutri-log-meal\">Añadir a<select id=\"nutri-log-meal\" name=\"meal\" data-action=\"log-meal-pref\">" + slotOptionsHTML(ui.logMeal) + "</select></label>" +
      "<div data-region=\"quick\">" + quickInner() + "</div>" +
      "<form class=\"nutri-form nutri-log-form\" data-form=\"log-add\" aria-labelledby=\"nutri-add-title\" novalidate><h4>Buscar en el catálogo</h4><div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"nutri-log-food\">Alimento<select id=\"nutri-log-food\" name=\"foodId\" data-region=\"foodopts\">" + foodOptionsHTML("") + "</select></label>" +
      "<label class=\"nutri-field\" for=\"nutri-log-grams\">Cantidad (g)<input id=\"nutri-log-grams\" name=\"grams\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"5000\" step=\"1\" value=\"100\"></label>" +
      "</div><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"fx-btn fx-btn-gold\" type=\"submit\">Añadir al registro</button></form></div>" +
      foodTextCardHTML() +
      "<details class=\"fx-flat nutri-card nutri-folds\" data-key=\"free\"" + (ui.open.free ? " open" : "") + "><summary>Comida libre (kcal y macros a mano)</summary>" +
      "<form class=\"nutri-form\" data-form=\"free-meal\" aria-label=\"Comida libre\" novalidate><p class=\"muted\">Para algo que no esté en el catálogo, escribe el total de lo que comiste (no por 100 g). Suma a tus totales del día.</p>" +
      "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"free-name\">Nombre (opcional)<input id=\"free-name\" name=\"name\" type=\"text\" maxlength=\"80\" placeholder=\"Comida libre\"" + (ui.freeDraft ? " value=\"" + esc(ui.freeDraft.name) + "\"" : "") + "></label>" +
      "<label class=\"nutri-field\" for=\"free-meal\">Comida<select id=\"free-meal\" name=\"meal\">" + slotOptionsHTML(ui.freeDraft ? ui.freeDraft.meal : ui.logMeal) + "</select></label></div>" +
      "<div class=\"nutri-grid4\"><label class=\"nutri-field\" for=\"free-kcal\">Energía (kcal)<input id=\"free-kcal\" name=\"kcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"10000\" step=\"1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-protein\">Proteína (g)<input id=\"free-protein\" name=\"protein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-carbs\">Hidratos (g)<input id=\"free-carbs\" name=\"carbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-fat\">Grasas (g)<input id=\"free-fat\" name=\"fat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label></div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"fx-btn fx-btn-gold\" type=\"submit\">Añadir comida libre</button></form></details>" +
      "<details class=\"fx-flat nutri-card nutri-folds\" data-key=\"copy\"" + (ui.open.copy ? " open" : "") + "><summary>Copiar de otro día</summary>" +
      "<form class=\"nutri-form\" data-form=\"copy-day\" aria-label=\"Copiar registro de otro día\" novalidate><p class=\"muted\">Copia todo el registro de un día al " + esc(lowerFirst(displayDate(date))) + ".</p>" +
      "<label class=\"nutri-field nutri-copy-from\" for=\"nutri-copy-from\">Copiar desde<input id=\"nutri-copy-from\" name=\"from\" type=\"date\" value=\"" + esc(copyFrom) + "\" data-action=\"copy-from\"></label>" +
      "<p class=\"muted\" data-region=\"copyinfo\">" + esc(copyInfoInner(copyFrom)) + "</p>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p>" +
      "<div class=\"nutri-actions\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"copy-yesterday\">Copiar de ayer</button><button class=\"fx-btn fx-btn-gold\" type=\"submit\">Copiar el día elegido</button></div></form></details>" +
      sectionHead("", "nutri-entries-title", "Registrado el " + lowerFirst(displayDate(date)), "") +
      "<div class=\"nutri-log-groups\" data-region=\"entries\" data-keyed>" + entriesInner(date) + "</div>" +
      "</section>";
  }

  // --- Semana ------------------------------------------------------------------

  function renderWeek() {
    const end = validDate(ui.weekEnd) ? ui.weekEnd : currentDate();
    const history = nutritionHistory(ctx, end, 7);
    const summary = weeklySummary(history);
    const start = history[0].date;
    const todayReal = todayISO();
    const targetsWater = history.map(function (item) { return waterTarget(profile(), dayForDate(ctx, ns, item.date)); });
    const avgWaterTarget = targetsWater.length ? Math.round(targetsWater.reduce(function (a, b) { return a + b; }, 0) / targetsWater.length) : 0;
    const nav = "<div class=\"nutri-date-nav\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"week-shift\" data-by=\"-7\">Semana anterior</button>" +
      "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"week-shift\" data-by=\"7\"" + (end >= todayReal ? " disabled" : "") + ">Semana siguiente</button></div>";
    let stats = "";
    if (summary.loggedDays) {
      stats = "<div class=\"nutri-stats\">" +
        statCard("Calorías (media)", summary.avg.kcal, summary.avgTargets.kcal, "kcal") +
        statCard("Proteína (media)", summary.avg.protein, summary.avgTargets.protein, "g") +
        statCard("Hidratos (media)", summary.avg.carbs, summary.avgTargets.carbs, "g") +
        statCard("Grasas (media)", summary.avg.fat, summary.avgTargets.fat, "g") +
        "</div>";
    }
    const water = summary.waterDays
      ? "<div class=\"fx-flat nutri-card nutri-stat nutri-week-water\"><p class=\"eyebrow\">Agua (media)</p><p class=\"nutri-stat-value\">" + fmt(summary.waterAvg) + "<span> / " + fmt(avgWaterTarget) + " ml</span></p>" + progressBar("Agua media", summary.waterAvg, avgWaterTarget, "ml", "fx-bar-cool nutri-bar-water", "v:week-water") + "<p class=\"muted\">Media de los " + summary.waterDays + (summary.waterDays === 1 ? " día" : " días") + " con agua anotada.</p></div>"
      : "<div class=\"fx-flat nutri-card nutri-stat nutri-week-water\"><p class=\"eyebrow\">Agua (media)</p><p class=\"muted\">Sin agua anotada esta semana. Usa los botones de «Hoy».</p></div>";
    const rows = history.map(function (item) {
      const day = dayForDate(ctx, ns, item.date);
      const pct = item.targets.kcal > 0 ? clamp(item.kcal / item.targets.kcal * 100, 0, 100) : 0;
      const label = displayDate(item.date);
      const open = "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"week-open\" data-date=\"" + esc(item.date) + "\" aria-label=\"Ver el registro de " + esc(label) + "\">Ver</button>";
      const numbers = item.logged
        ? "<td>" + fmt(item.kcal) + " <span class=\"muted\">/ " + fmt(item.targets.kcal) + "</span><span class=\"nutri-minibar\" aria-hidden=\"true\"><span style=\"width:" + Math.round(pct) + "%\"></span></span></td><td>" + fmt(item.protein) + " g</td><td>" + fmt(item.carbs) + " g</td><td>" + fmt(item.fat) + " g</td>"
        : "<td colspan=\"4\" class=\"nutri-nolog\">Sin registro</td>";
      return "<tr" + (item.date === currentDate() ? " class=\"is-current-day\"" : "") + "><th scope=\"row\">" + esc(shortDate(item.date)) + "</th><td>" + esc(dayLabel(day)) + "</td>" + numbers + "<td>" + (item.waterMl ? fmt(item.waterMl) + " ml" : "—") + "</td><td>" + open + "</td></tr>";
    }).join("");
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-week-title\">" +
      sectionHead("Semana", "nutri-week-title", "Resumen de 7 días", "Del " + displayDate(start).toLowerCase() + " al " + displayDate(end).toLowerCase() + ". Las medias solo cuentan los días con registro.", nav) +
      "<div class=\"fx-flat nutri-card nutri-week-days\"><p class=\"nutri-week-count\"><strong>" + summary.loggedDays + " de " + summary.days + "</strong> días con registro</p>" + progressBar("Días con registro", summary.loggedDays, summary.days, "días", "", "v:week-days") + "</div>" +
      (summary.loggedDays ? stats : "<p class=\"nutri-callout nutri-callout-soft\">No hay comidas registradas en estos 7 días. Registra lo que comas en «Registro» para ver tus medias.</p>") +
      water +
      "<div class=\"fx-flat nutri-card\"><h4>Día a día</h4><div class=\"nutri-table-wrap\" role=\"region\" aria-label=\"Tabla de los últimos 7 días\" tabindex=\"0\"><table class=\"nutri-table nutri-week-table\"><caption class=\"nutri-sr\">Calorías, macros y agua de cada día, con su objetivo de calorías</caption><thead><tr><th scope=\"col\">Día</th><th scope=\"col\">Tipo</th><th scope=\"col\">kcal / objetivo</th><th scope=\"col\">Proteína</th><th scope=\"col\">Hidratos</th><th scope=\"col\">Grasas</th><th scope=\"col\">Agua</th><th scope=\"col\"><span class=\"nutri-sr\">Acción</span></th></tr></thead><tbody>" + rows + "</tbody></table></div></div>" +
      "</section>";
  }

  // --- Compra -------------------------------------------------------------------------------------

  const SHOP_RANGE = 8; // semanas que se puede ir hacia atrás o hacia delante

  function shopWeekKey() { return weekStartOf(ui.shopWeek) || weekStartOf(currentDate()); }

  // Siete propuestas por semana: se calculan una vez por pintado y las reutilizan las casillas.
  function shopList() {
    const key = shopWeekKey();
    if (!shopCache || shopCache.key !== key) shopCache = { key: key, list: weekShoppingList(ctx, ns, key) };
    return shopCache.list;
  }

  // «2 al 8 de marzo» o «30 de marzo al 5 de abril».
  function weekRangeText(start) {
    const dates = weekDatesOf(start);
    if (!dates.length) return "";
    const a = new Date(dates[0] + "T12:00:00");
    const b = new Date(dates[6] + "T12:00:00");
    try {
      const dayOnly = new Intl.DateTimeFormat("es-ES", { day: "numeric" });
      const full = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long" });
      return (a.getMonth() === b.getMonth() ? dayOnly.format(a) : full.format(a)) + " al " + full.format(b);
    } catch (error) { return dates[0] + " al " + dates[6]; }
  }

  function shopCountText(progress) {
    if (progress.complete) return "Todo comprado: " + progress.total + " de " + progress.total;
    return progress.done + " de " + progress.total + (progress.total === 1 ? " producto comprado" : " productos comprados");
  }
  function shopMeterLabel(progress) {
    return "Comprados " + progress.done + " de " + progress.total + " (" + Math.round(progress.pct * 100) + " %)";
  }
  function shopBadgeText(done, total) { return done >= total ? "Completo" : done + " de " + total; }

  function shopRingHTML(progress) {
    const key = "v:shop";
    return "<svg class=\"fx-ring\" viewBox=\"0 0 44 44\" aria-hidden=\"true\" focusable=\"false\" style=\"--pct:" + round3(ui.prevPct[key] || 0) + "\" data-pct-key=\"" + key + "\" data-pct=\"" + round3(progress.pct) + "\"><circle class=\"fx-ring-track\" cx=\"22\" cy=\"22\" r=\"19\"></circle><circle class=\"fx-ring-arc\" cx=\"22\" cy=\"22\" r=\"19\" pathLength=\"1\"></circle></svg>";
  }

  // Casilla real (enfocable, se lee como «casilla») con un check SVG que se dibuja al marcarla.
  function shopItemHTML(item, set, n) {
    const on = set.has(item.id);
    const id = "nutri-shop-" + n;
    const p = item.purchase;
    const note = [p.note, item.days === 1 ? "para 1 día" : "para " + item.days + " días"].filter(Boolean).join(" · ");
    return "<li class=\"nutri-shop-item" + (on ? " is-done" : "") + "\" data-shop-item=\"" + esc(item.id) + "\">" +
      "<input class=\"nutri-shop-input\" id=\"" + id + "\" type=\"checkbox\" data-action=\"shop-toggle\" data-food-id=\"" + esc(item.id) + "\"" + checked(on) + ">" +
      "<label class=\"nutri-shop-label\" for=\"" + id + "\"><span class=\"nutri-shop-box\" aria-hidden=\"true\"><svg class=\"nutri-shop-tick\" viewBox=\"0 0 24 24\" focusable=\"false\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"></path></svg></span>" +
      "<span class=\"nutri-shop-text\"><span class=\"nutri-shop-name\">" + esc(item.name) + "</span><span class=\"nutri-shop-qty\">" + esc(p.text) + "</span>" +
      (note ? "<span class=\"nutri-shop-note\">" + esc(note) + "</span>" : "") + "</span></label></li>";
  }

  function shopGroupHTML(section, set, start) {
    const done = section.items.filter(function (item) { return set.has(item.id); }).length;
    const hid = "nutri-shop-h-" + slug(section.id);
    return "<div class=\"fx-flat nutri-card nutri-shop-group" + (done >= section.items.length ? " is-complete" : "") + "\" role=\"group\" aria-labelledby=\"" + hid + "\" data-shop-section=\"" + esc(section.id) + "\">" +
      "<div class=\"nutri-shop-group-head\"><h4 id=\"" + hid + "\">" + esc(section.label) + "</h4><span class=\"nutri-badge\" data-shop-badge>" + esc(shopBadgeText(done, section.items.length)) + "</span></div>" +
      "<ul class=\"nutri-shop-list\">" + section.items.map(function (item, i) { return shopItemHTML(item, set, start + i); }).join("") + "</ul></div>";
  }

  function renderShopping() {
    const key = shopWeekKey();
    const offset = weeksBetween(weekStartOf(currentDate()), key);
    const list = shopList();
    const checkedIds = checkedFor(ns.shopping, key);
    const set = new Set(checkedIds);
    const progress = shoppingProgress(list, checkedIds);
    const nav = "<div class=\"nutri-date-nav nutri-shop-nav\" role=\"group\" aria-label=\"Cambiar de semana\">" +
      "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"shop-week\" data-by=\"-1\" aria-label=\"Semana anterior\"" + (offset <= -SHOP_RANGE ? " disabled" : "") + ">‹</button>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"shop-week\" data-by=\"0\"" + (offset === 0 ? " disabled" : "") + ">Esta semana</button>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"shop-week\" data-by=\"1\" aria-label=\"Semana siguiente\"" + (offset >= SHOP_RANGE ? " disabled" : "") + ">›</button></div>";
    const head = sectionHead("Compra", "nutri-shop-title", "Lista de la compra", "Semana del " + weekRangeText(key) + (offset === 0 ? " (esta semana)" : "") + ". Sale de tus propuestas de lunes a domingo, con los platos que hayas cambiado.", nav);
    if (!list.count) {
      return "<section class=\"nutri-view\" aria-labelledby=\"nutri-shop-title\">" + head +
        "<div class=\"fx-flat nutri-card nutri-empty\"><h4>No hay lista para esta semana</h4><p>La lista se hace con las propuestas de cada día y ahora no hay ninguna. Revisa tus preferencias (dieta, alimentos disponibles y alergias) para que FitLife pueda proponerte comidas.</p><button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"edit-prefs\">Revisar preferencias</button></div>" +
        "</section>";
    }
    let n = 0;
    const groups = list.sections.map(function (section) {
      const html = shopGroupHTML(section, set, n);
      n += section.items.length;
      return html;
    }).join("");
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-shop-title\">" + head +
      "<div class=\"fx-flat nutri-card nutri-shop-summary" + (progress.complete ? " is-complete" : "") + "\">" +
        "<div class=\"nutri-shop-meter\" role=\"img\" data-shop-meter aria-label=\"" + esc(shopMeterLabel(progress)) + "\">" + shopRingHTML(progress) +
        "<span class=\"nutri-shop-meter-body\" aria-hidden=\"true\"><strong data-shop-done>" + progress.done + "</strong><small>/ " + progress.total + "</small></span></div>" +
        "<div class=\"nutri-shop-sumtext\"><p class=\"nutri-shop-count\" data-shop-count>" + esc(shopCountText(progress)) + "</p><p class=\"muted\">Cantidades orientativas para 7 días, redondeadas a lo que se vende. Marca lo que ya tengas en casa o en el carro.</p></div>" +
        "<div class=\"nutri-actions nutri-shop-share\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"shop-copy\">Copiar</button><button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"shop-share\">Compartir lista</button></div>" +
        "<p class=\"nutri-shop-status\" data-shop-status" + (ui.shopStatus ? "" : " hidden") + ">" + esc(ui.shopStatus) + "</p>" +
        "<div class=\"nutri-shop-fallback\" data-shop-fallback hidden><label class=\"nutri-field\" for=\"nutri-shop-text\">Texto de la lista: selecciónalo y cópialo<textarea id=\"nutri-shop-text\" rows=\"8\" readonly></textarea></label></div>" +
      "</div>" +
      "<div class=\"nutri-shop-groups\">" + groups + "</div>" +
      "<p class=\"nutri-source-note\">Arroz, pasta y otros cereales se indican en seco y la carne en crudo, aunque el plan los pese ya cocinados. Revisa lo que tienes en casa antes de salir.</p>" +
      "</section>";
  }

  // --- Comida escrita («2 huevos y una tostada con aceite») --------------------------------------

  function textFood(item) { return item && item.foodId ? findFood(ns, item.foodId) : null; }
  function textItems() { return Array.isArray(ui.foodText.items) ? ui.foodText.items : []; }
  function textKnown() { return textItems().filter(function (item) { return !!textFood(item); }); }
  function textItemByKey(key) { return textItems().filter(function (item) { return item.key === key; })[0] || null; }
  // «café», «té» y «agua» → texto entre comillas españolas con «y» al final.
  function quoteList(texts) {
    const q = texts.map(function (t) { return "«" + t + "»"; });
    return q.length > 1 ? q.slice(0, -1).join(", ") + " y " + q[q.length - 1] : (q[0] || "");
  }
  function addTextLabel(count) { return count === 1 ? "Añadir 1 alimento" : "Añadir " + count + " alimentos"; }

  function textRowText(item) {
    const food = textFood(item);
    if (!food) return "No está en el catálogo. Elige un alimento parecido o pásalo a comida libre.";
    const m = itemMacros(food, item.grams);
    return fmt(m.kcal) + " kcal · " + macroLine(m, true);
  }

  function textTotalText() {
    const known = textKnown();
    const unknown = textItems().length - known.length;
    const totals = known.reduce(function (sum, item) { return addTotals(sum, itemMacros(textFood(item), item.grams)); }, zeroTotals());
    return (known.length ? (known.length === 1 ? "1 alimento reconocido" : known.length + " alimentos reconocidos") + " · " + fmt(totals.kcal) + " kcal" : "Ningún alimento reconocido") +
      (unknown ? " · " + (unknown === 1 ? "1 sin reconocer" : unknown + " sin reconocer") : "") + ".";
  }

  function textItemHTML(item, index) {
    const food = textFood(item);
    const id = "nutri-text-" + item.key;
    const quoted = "«" + item.text + "»";
    const similar = item.suggestions.filter(function (foodId) { return !food || foodId !== food.id; }).map(function (foodId) { return findFood(ns, foodId); }).filter(Boolean);
    const options = (food ? "" : "<option value=\"\">Elige un alimento…</option>") +
      (similar.length ? "<optgroup label=\"Parecidos\">" + similar.map(function (s) { return "<option value=\"" + esc(s.id) + "\">" + esc(s.name) + "</option>"; }).join("") + "</optgroup>" : "") +
      foodOptionsHTML(food ? food.id : "");
    const badges = !food
      ? "<span class=\"nutri-badge nutri-text-flag\">No reconocido</span>"
      : (item.level && item.level !== "alta" && !item.picked ? "<span class=\"nutri-badge nutri-badge-soft\">Revisa el alimento</span>" : "") +
        (item.estimated && !item.edited ? "<span class=\"nutri-badge nutri-badge-soft\">Cantidad estimada</span>" : "");
    return "<li class=\"fx-flat nutri-text-item" + (food ? "" : " is-unknown") + "\" data-text-key=\"" + esc(item.key) + "\"" + (ui.foodText.fresh ? " data-enter style=\"--i:" + Math.min(index, 8) + "\"" : "") + ">" +
      "<div class=\"nutri-text-top\"><p class=\"nutri-text-quote\"><span class=\"nutri-sr\">Has escrito: </span><span class=\"nutri-text-said\">" + esc(quoted) + "</span></p>" +
      "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"text-remove\" data-key=\"" + esc(item.key) + "\" aria-label=\"Quitar " + esc(quoted) + "\">Quitar</button></div>" +
      (badges ? "<p class=\"nutri-text-badges\">" + badges + "</p>" : "") +
      "<label class=\"nutri-field\" for=\"" + id + "-food\">Alimento<select id=\"" + id + "-food\" data-action=\"text-food\" data-key=\"" + esc(item.key) + "\">" + options + "</select></label>" +
      "<div class=\"nutri-text-fields\">" +
      (food ? "<label class=\"nutri-field nutri-text-grams\" for=\"" + id + "-grams\">Gramos<input id=\"" + id + "-grams\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"5000\" step=\"1\" value=\"" + esc(valueOf(item.grams)) + "\" data-action=\"text-grams\" data-key=\"" + esc(item.key) + "\"></label>" : "") +
      "<p class=\"muted nutri-text-macros\" data-region=\"textrow:" + esc(item.key) + "\">" + esc(textRowText(item)) + "</p>" +
      (food ? "" : "<button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"text-free\" data-key=\"" + esc(item.key) + "\">Pasar a comida libre</button>") + "</div>" +
      "<p class=\"nutri-row-error\" id=\"" + id + "-err\" role=\"alert\" hidden></p></li>";
  }

  function textPreviewInner() {
    const items = textItems();
    if (!items.length) return "";
    const known = textKnown();
    const skipped = asArray(ui.foodText.skipped);
    return "<div class=\"nutri-text-head\"><h4 id=\"nutri-text-preview-title\" tabindex=\"-1\">Revisa antes de añadir</h4>" +
      "<p class=\"muted\" data-region=\"texttotal\">" + esc(textTotalText()) + "</p></div>" +
      "<ul class=\"nutri-text-list\">" + items.map(textItemHTML).join("") + "</ul>" +
      (skipped.length ? "<p class=\"muted nutri-text-skip\">No se suma " + esc(quoteList(skipped)) + ": sin calorías apreciables.</p>" : "") +
      "<div class=\"nutri-actions\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"text-discard\">Descartar</button>" +
      "<button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"text-add\"" + (known.length ? "" : " disabled") + ">" + esc(addTextLabel(known.length)) + "</button></div>";
  }

  function foodTextCardHTML() {
    const t = ui.foodText;
    return "<div class=\"fx-flat nutri-card nutri-text-card\"><h3 id=\"nutri-text-title\">Escribe lo que has comido</h3>" +
      "<form class=\"nutri-form\" data-form=\"food-text\" aria-labelledby=\"nutri-text-title\" novalidate>" +
      "<label class=\"nutri-field\" for=\"nutri-text\">Qué has comido<textarea id=\"nutri-text\" name=\"text\" rows=\"3\" maxlength=\"" + FOOD_TEXT_LIMITS.maxText + "\" placeholder=\"2 huevos y una tostada con aceite\" autocomplete=\"off\" aria-describedby=\"nutri-text-help\">" + esc(t.text) + "</textarea></label>" +
      "<p class=\"muted nutri-text-help\" id=\"nutri-text-help\">Separa con comas, «y» o «con». Admite cantidades como «150 g de arroz», «medio plátano» o «un vaso de leche»; sin cantidad se usa una ración habitual.</p>" +
      "<div class=\"nutri-text-row\"><label class=\"nutri-field\" for=\"nutri-text-meal\">Comida<select id=\"nutri-text-meal\" name=\"meal\">" + slotOptionsHTML(validMeal(t.meal) || ui.logMeal) + "</select></label>" +
      "<button class=\"fx-btn fx-btn-gold\" type=\"submit\">Revisar alimentos</button></div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p></form>" +
      "<div class=\"nutri-text-preview\" data-region=\"textpreview\">" + textPreviewInner() + "</div></div>";
  }

  // --- Alimentos -------------------------------------------------------------------

  function renderFoodCard(food, isCustom) {
    const allergy = allergyProfile(ns.prefs);
    const conflicts = foodAllergenConflicts(food, ns.prefs, allergy);
    const traceConflicts = foodTraceConflicts(food, ns.prefs, allergy);
    const textConflict = customAllergyMatch(food, ns.prefs, allergy);
    const unsafe = conflicts.length || traceConflicts.length || textConflict;
    const avoided = ns.prefs.avoidFoodIds.indexOf(food.id) >= 0;
    const fav = ns.favorites.indexOf(food.id) >= 0;
    const search = norm([food.name, food.brand, asArray(food.tags).join(" "), groupLabel(food.group), allergenNames(food.allergens).join(" ")].join(" "));
    const allergenText = allergenNames(food.allergens);
    const traceText = allergenNames(food.traces);
    return "<article class=\"fx-flat nutri-card nutri-food" + (unsafe ? " nutri-food-unsafe" : "") + (avoided ? " is-avoided" : "") + "\" data-food-item data-group=\"" + esc(food.group) + "\" data-custom=\"" + (isCustom ? "true" : "false") + "\" data-fav=\"" + (fav ? "true" : "false") + "\" data-search=\"" + esc(search) + "\">" +
      "<div class=\"nutri-food-head\"><div><h4>" + esc(food.name) + "</h4>" + (food.brand ? "<p class=\"muted\">" + esc(food.brand) + "</p>" : "") + "</div>" + favButton(food, false) + "</div>" +
      "<p class=\"nutri-food-macros\"><strong>" + fmt(food.kcal) + " kcal</strong> por 100 g<span>" + esc(macroLine(food, true)) + "</span></p>" +
      "<div class=\"nutri-badges\"><span class=\"nutri-badge\">" + esc(groupLabel(food.group)) + "</span><span class=\"nutri-badge nutri-badge-soft\">" + esc(roleLabel(food.role)) + "</span><span class=\"nutri-badge nutri-badge-soft\">" + esc(dietLabel(food)) + "</span>" + (food.source === "openfoodfacts" ? "<span class=\"nutri-badge nutri-badge-soft\">Open Food Facts</span>" : "") + (isCustom ? "<span class=\"nutri-badge nutri-badge-soft\">Mío</span>" : "") + "</div>" +
      (allergenText.length ? "<p class=\"nutri-food-allergens\">Contiene: " + esc(allergenText.join(", ")) + "</p>" : "") +
      (traceText.length ? "<p class=\"nutri-food-allergens\">Puede contener trazas de: " + esc(traceText.join(", ")) + "</p>" : "") +
      (unsafe ? "<p class=\"nutri-alert-inline\">No apto para tus alergias: " + esc(allergenNames(conflicts.concat(traceConflicts)).join(", ") || "coincide con lo que has escrito") + ". No se usará en las sugerencias.</p>" : "") +
      (avoided ? "<p class=\"nutri-muted-inline\">Lo has marcado para evitar. No aparecerá en las propuestas.</p>" : "") +
      "<div class=\"nutri-food-actions\"><button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"toggle-avoid\" data-food-id=\"" + esc(food.id) + "\">" + (avoided ? "Volver a permitir" : "Evitar en propuestas") + "</button>" +
      (isCustom && food.kind === "unknown" ? "<button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"toggle-dietok\" data-food-id=\"" + esc(food.id) + "\" aria-pressed=\"" + (food.dietOk ? "true" : "false") + "\">Apto para mi dieta</button>" : "") +
      (isCustom ? "<button class=\"fx-btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"delete-custom\" data-food-id=\"" + esc(food.id) + "\" aria-label=\"Eliminar " + esc(food.name) + "\">Eliminar</button>" : "") + "</div>" +
      "</article>";
  }

  function productSafety(product) { return productAllergyCheck(product, ns.prefs); }

  function renderBarcodeStatus() {
    const b = ui.barcode;
    if (b.status === "loading") return "<div class=\"nutri-loading\" role=\"status\"><p>Consultando Open Food Facts…</p><div class=\"fx-skeleton nutri-sk nutri-sk-title\" aria-hidden=\"true\"></div><div class=\"fx-skeleton nutri-sk\" aria-hidden=\"true\"></div><div class=\"fx-skeleton nutri-sk nutri-sk-short\" aria-hidden=\"true\"></div></div>";
    if (b.status === "found" && b.product) {
      const p = b.product;
      const safety = productSafety(p);
      const risky = safety.contains.length || safety.traces.length || safety.text;
      const alert = risky
        ? "<div class=\"nutri-callout nutri-callout-danger\" role=\"alert\"><strong>Atención: este producto no es apto para tus alergias.</strong><ul>" +
          (safety.contains.length ? "<li>Contiene: " + esc(allergenNames(safety.contains).join(", ")) + ".</li>" : "") +
          (safety.traces.length ? "<li>Puede contener trazas de: " + esc(allergenNames(safety.traces).join(", ")) + ".</li>" : "") +
          (safety.text ? "<li>El nombre o los ingredientes coinciden con una alergia que escribiste.</li>" : "") +
          "</ul><p>Si lo guardas, quedará fuera de las propuestas y sugerencias. Revisa el envase antes de comerlo.</p></div>"
        : "";
      const traceNames = allergenNames(p.traces);
      return "<div class=\"nutri-product\"><h4>" + esc(p.name) + "</h4><p class=\"muted\">" + esc(p.brand || "Sin marca") + " · " + esc(p.barcode) + "</p>" + alert +
        "<p class=\"nutri-food-macros\"><strong>" + fmt(p.kcal) + " kcal</strong> por 100 g<span>" + esc(macroLine(p, true)) + "</span></p>" +
        (p.allergens.length ? "<p class=\"nutri-food-allergens\">Contiene: " + esc(allergenNames(p.allergens).join(", ")) + "</p>" : "<p class=\"nutri-food-allergens\">La ficha no declara alérgenos. Compruébalo en el envase.</p>") +
        (traceNames.length ? "<p class=\"nutri-food-allergens\">Puede contener trazas de: " + esc(traceNames.join(", ")) + "</p>" : "") +
        (p.otherAllergens.length || p.otherTraces.length ? "<p class=\"nutri-food-allergens\">Otros avisos de la ficha (sin traducir): " + esc(p.otherAllergens.concat(p.otherTraces).join(", ")) + "</p>" : "") +
        (p.complete ? "" : "<p class=\"nutri-alert-inline\">Faltan datos en la ficha de Open Food Facts. Completa las casillas con el envase antes de guardar.</p>") +
        "<p class=\"nutri-warning\">Datos colaborativos: pueden estar incompletos o desactualizados. Verifica el envase y los alérgenos.</p>" +
        renderFoodForm({ mode: "barcode", prefix: "bc", barcode: p.barcode, heading: "Guardar producto en mis alimentos", submit: "Guardar producto", source: "openfoodfacts", openAllergens: true, values: { name: p.name, brand: p.brand, group: p.group, role: p.role, kind: p.kind, dietOk: p.veganHint, base: 100, kcal: round1(p.kcal), protein: round1(p.protein), carbs: round1(p.carbs), fat: round1(p.fat), allergens: p.allergens, traces: p.traces, slots: defaultSlotsForRole(p.role), prepMin: 0, noCook: true, notes: p.ingredients + (p.otherAllergens.length || p.otherTraces.length ? (p.ingredients ? " · " : "") + "Otros avisos: " + p.otherAllergens.concat(p.otherTraces).join(", ") : "") } }) + "</div>";
    }
    const blank = { group: "otros", role: "protein", kind: "unknown", base: 100, prepMin: 10, notes: "" };
    if (b.status === "notfound") {
      return "<div class=\"nutri-callout\"><strong>Producto no encontrado</strong><p>No está en Open Food Facts con ese código. Puedes añadirlo a mano copiando los valores del envase.</p></div>" + renderFoodForm({ mode: "barcode", prefix: "bc", barcode: b.barcode, heading: "Completar producto a mano", submit: "Guardar producto", source: "manual", values: blank });
    }
    if (b.status === "error") {
      return "<div class=\"nutri-callout nutri-callout-warning\"><strong>No se pudo consultar</strong><p>" + esc(b.message) + "</p></div>" + renderFoodForm({ mode: "barcode", prefix: "bc", barcode: b.barcode, heading: "Añadir producto a mano", submit: "Guardar producto", source: "manual", values: blank });
    }
    return "";
  }

  function renderFoods() {
    const custom = ns.customFoods;
    const groupKeys = Object.keys(GROUPS);
    const catalog = FOODS.slice().sort(function (a, b) { const ga = groupKeys.indexOf(a.group); const gb = groupKeys.indexOf(b.group); return ga === gb ? a.name.localeCompare(b.name, "es") : ga - gb; });
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-foods-title\">" +
      sectionHead("Despensa", "nutri-foods-title", "Alimentos y etiquetas", "El catálogo es orientativo. Revisa siempre el envase y las etiquetas del producto que compres.") +
      "<div class=\"fx-flat nutri-card\"><h4>Código de barras</h4><p class=\"muted\">Escanéalo con la cámara o escribe los números. Se consulta Open Food Facts (solo se envía el código); si el producto no aparece o faltan datos, puedes completarlo a mano con la etiqueta.</p><form class=\"nutri-form\" data-form=\"barcode-search\" aria-label=\"Buscar por código de barras\" novalidate><label class=\"nutri-field\" for=\"nutri-barcode\">Código de barras (8–14 dígitos)<input id=\"nutri-barcode\" name=\"barcode\" type=\"text\" inputmode=\"numeric\" autocomplete=\"off\" value=\"" + esc(ui.barcode.barcode || "") + "\" maxlength=\"14\"></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><div class=\"nutri-actions nutri-barcode-actions\"><button class=\"fx-btn nutri-scan-open\" type=\"button\" data-action=\"scan-open\" aria-haspopup=\"dialog\"><svg class=\"nutri-scan-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 9v6M10 9v6M13 9v6M17 9v6\"></path></svg>Escanear con la cámara</button><button class=\"fx-btn fx-btn-gold\" type=\"submit\">Buscar producto</button></div></form><div data-region=\"barcode\">" + renderBarcodeStatus() + "</div></div>" +
      "<details class=\"fx-flat nutri-card nutri-folds\" data-key=\"manual\"" + (ui.open.manual ? " open" : "") + "><summary>Añadir un alimento a mano</summary>" + renderFoodForm({ mode: "manual", prefix: "man", heading: "Nuevo alimento", submit: "Guardar en mis alimentos", source: "manual" }) + "</details>" +
      sectionHead("Mis alimentos", "nutri-custom-title", "Personalizados", "", "<span class=\"nutri-badge\">" + custom.length + "</span>") +
      (custom.length ? "<div class=\"nutri-food-grid\">" + custom.map(function (food) { return renderFoodCard(food, true); }).join("") + "</div>" : "<p class=\"muted\">Todavía no has añadido alimentos. Los productos de código de barras y los manuales aparecerán aquí.</p>") +
      sectionHead("Catálogo base", "nutri-catalog-title", "Alimentos de referencia", "", "<span class=\"nutri-badge\" data-food-count role=\"status\">" + catalog.length + " alimentos</span>") +
      "<div class=\"nutri-food-tools\"><label class=\"nutri-field\" for=\"nutri-food-search\">Buscar<input id=\"nutri-food-search\" type=\"search\" placeholder=\"pollo, avena, tofu…\" value=\"" + esc(ui.foodQuery) + "\" data-action=\"food-search\"></label><label class=\"nutri-field\" for=\"nutri-food-group\">Grupo<select id=\"nutri-food-group\" data-action=\"food-group\"><option value=\"\">Todos</option>" + groupKeys.map(function (group) { return "<option value=\"" + esc(group) + "\"" + selected(ui.foodGroup, group) + ">" + esc(GROUPS[group].label) + "</option>"; }).join("") + "</select></label>" +
      "<label class=\"nutri-inline-check nutri-food-favs\" for=\"nutri-food-favs\"><input id=\"nutri-food-favs\" type=\"checkbox\" data-action=\"food-favs\"" + checked(ui.foodFavs) + "> Solo favoritos</label></div>" +
      "<div class=\"nutri-food-grid\">" + catalog.map(function (food) { return renderFoodCard(food, false); }).join("") + "</div>" +
      "<p class=\"muted nutri-food-empty\" data-food-empty hidden>Ningún alimento coincide con la búsqueda. Prueba con otra palabra, elige «Todos» en Grupo o desmarca «Solo favoritos».</p>" +
      "<p class=\"nutri-source-note\">Fuentes de alérgenos: " + sourceList(["aesan", "efsa"]) + "Datos de productos: " + sourceList(["off"]) + "Revisa siempre el etiquetado físico.</p>" +
      "</section>";
  }

  // --- Objetivos y suplementos ---------------------------------------------------

  function renderTargets() {
    const prefs = ns.prefs;
    const current = targetsFor(profile(), prefs, currentDay());
    const manual = prefs.manualTargets || {};
    const weightValue = hasProfileWeight(ctx) ? profileWeight(ctx) : "";
    const low = current.kcal > 0 && current.kcal < 1400;
    const high = current.kcal > 4500;
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-targets-title\">" +
      sectionHead("Objetivos", "nutri-targets-title", "Macros según tu carga", "Los valores se calculan con tu peso y el tipo de día. Son orientativos, no una prescripción.") +
      (!hasProfileWeight(ctx) ? "<p class=\"nutri-callout nutri-callout-warning\">Añade tu peso para ajustar los objetivos. Mientras tanto se usa una referencia de 70 kg.</p>" : "") +
      "<form class=\"fx-flat nutri-card nutri-form\" data-form=\"targets\" aria-label=\"Objetivos de macros\" novalidate><div class=\"nutri-grid3\">" +
      "<label class=\"nutri-field\" for=\"nutri-weight\">Peso (kg)<input id=\"nutri-weight\" name=\"weight\" type=\"number\" inputmode=\"decimal\" min=\"30\" max=\"250\" step=\"0.1\" value=\"" + esc(valueOf(weightValue)) + "\" required aria-required=\"true\"></label>" +
      "<label class=\"nutri-field\" for=\"nutri-goal\">Objetivo<select id=\"nutri-goal\" name=\"goal\">" + optionMap(GOALS, prefs.goal) + "</select></label>" +
      "<fieldset class=\"nutri-fieldset nutri-fieldset-inline\"><legend>Modo</legend><label class=\"nutri-inline-check\" for=\"nutri-mode-auto\"><input id=\"nutri-mode-auto\" type=\"radio\" name=\"targetMode\" value=\"auto\"" + checked(prefs.targetMode !== "manual") + " data-action=\"target-mode\"> Automático</label><label class=\"nutri-inline-check\" for=\"nutri-mode-manual\"><input id=\"nutri-mode-manual\" type=\"radio\" name=\"targetMode\" value=\"manual\"" + checked(prefs.targetMode === "manual") + " data-action=\"target-mode\"> Manual</label></fieldset>" +
      "</div><div class=\"nutri-grid4 nutri-manual-targets" + (prefs.targetMode === "manual" ? "" : " is-hidden") + "\"><label class=\"nutri-field\" for=\"nutri-target-kcal\">kcal<input id=\"nutri-target-kcal\" name=\"targetKcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"8000\" step=\"10\" value=\"" + esc(valueOf(manual.kcal || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-protein\">Proteína (g)<input id=\"nutri-target-protein\" name=\"targetProtein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"400\" step=\"1\" value=\"" + esc(valueOf(manual.protein || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-carbs\">Hidratos (g)<input id=\"nutri-target-carbs\" name=\"targetCarbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"1\" value=\"" + esc(valueOf(manual.carbs || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-fat\">Grasas (g)<input id=\"nutri-target-fat\" name=\"targetFat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"300\" step=\"1\" value=\"" + esc(valueOf(manual.fat || "")) + "\"></label></div>" +
      "<div class=\"nutri-targetwarn\" data-region=\"targetwarn\" role=\"status\" aria-live=\"polite\">" + targetWarnHTML(prefs.targetMode === "manual" ? manual : null) + "</div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"fx-btn fx-btn-gold\" id=\"nutri-targets-save\" type=\"submit\">Guardar objetivos</button></form>" +
      (low || high ? "<p class=\"nutri-callout nutri-callout-warning\">El objetivo calculado queda " + (low ? "por debajo de 1.400 kcal" : "por encima de 4.500 kcal") + ". Revisa el peso, el objetivo y consulta con un profesional de la alimentación.</p>" : "") +
      "<div class=\"fx-flat nutri-card\"><h4>Objetivos por tipo de día</h4><p class=\"muted\">La carga y el tipo de sesión cambian los hidratos. La proteína se mantiene relativamente estable.</p><div class=\"nutri-table-wrap\" role=\"region\" aria-label=\"Tabla de objetivos por tipo de día\" tabindex=\"0\"><table class=\"nutri-table\"><caption class=\"nutri-sr\">Objetivos de macros y agua por tipo de día</caption><thead><tr><th scope=\"col\">Día</th><th scope=\"col\">kcal</th><th scope=\"col\">Proteína</th><th scope=\"col\">Hidratos</th><th scope=\"col\">Grasas</th><th scope=\"col\">Agua</th></tr></thead><tbody>" + Object.keys(DAYS).map(function (day) { const t = targetsFor(profile(), prefs, day); return "<tr" + (day === currentDay() ? " class=\"is-current-day\"" : "") + "><th scope=\"row\">" + esc(DAYS[day].label) + "</th><td>" + fmt(t.kcal) + "</td><td>" + fmt(t.protein) + " g</td><td>" + fmt(t.carbs) + " g</td><td>" + fmt(t.fat) + " g</td><td>" + fmt(waterTarget(profile(), day)) + " ml</td></tr>"; }).join("") + "</tbody></table></div></div>" +
      "<details class=\"fx-flat nutri-card nutri-folds\" data-key=\"how\"" + (ui.open.how ? " open" : "") + "><summary>Cómo se calculan</summary><p>Proteína aproximada de 1,5–1,8 g/kg, grasa de 0,8–1,0 g/kg e hidratos de 3–7 g/kg según la carga del día. El objetivo de composición ajusta hidratos y grasa de forma moderada. Las kcal se calculan a partir de los macros. El agua se estima en unos 35 ml por kg, con 500 ml más los días de fútbol, partido o fuerza.</p><p>Referencias: " + sourceList(["acsm", "protein", "who"]) + "</p></details>" +
      "<p class=\"nutri-source-note\">Si tienes una condición médica, trastorno alimentario, embarazo o tomas medicación, busca asesoramiento individual.</p>" +
      "</section>";
  }

  function renderSupplements() {
    const list = ns.prefs.supplements;
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-supp-title\">" +
      sectionHead("Suplementos", "nutri-supp-title", "Lo que decides tomar", "No son obligatorios ni sustituyen la dieta. Esta sección sirve para ordenar y revisar, no para prescribir.") +
      "<p class=\"nutri-callout nutri-callout-warning\"><strong>Seguridad:</strong> consulta si tomas medicación, tienes una condición médica, estás embarazada o eres menor. Evita dosis altas sin control. Los productos pueden contener sustancias no declaradas o estar contaminados; busca sellos de análisis independiente.</p>" +
      sectionHead("", "nutri-supp-mine", "Mis suplementos", "", "<span class=\"nutri-badge\">" + list.length + "</span>") +
      (list.length ? "<div class=\"nutri-supp-list\">" + list.map(function (entry) {
        const meta = SUPPLEMENT_BY_ID[entry.id] || { name: entry.name || "Suplemento personalizado", short: "", dose: "", caution: "", evidence: "" };
        const safeId = esc(entry.id);
        return "<article class=\"fx-flat nutri-card nutri-supp\"><div class=\"nutri-supp-head\"><div><h4>" + esc(entry.name || meta.name) + "</h4><p class=\"muted\">" + esc(meta.short || "Registro personal") + "</p></div><button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"supplement-toggle\" data-sup-id=\"" + safeId + "\" aria-pressed=\"" + (entry.enabled ? "true" : "false") + "\" aria-label=\"" + (entry.enabled ? "Pausar" : "Activar") + " " + esc(entry.name || meta.name) + "\">" + (entry.enabled ? "Pausar" : "Activar") + "</button></div>" +
          (meta.caution ? "<p class=\"nutri-warning\">" + esc(meta.caution) + "</p>" : "") +
          "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"supp-dose-" + safeId + "\">Dosis o pauta<input id=\"supp-dose-" + safeId + "\" type=\"text\" maxlength=\"120\" value=\"" + esc(entry.dose) + "\" placeholder=\"" + esc(meta.dose || "Según etiqueta") + "\" data-action=\"supplement-dose\" data-sup-id=\"" + safeId + "\"></label><label class=\"nutri-field\" for=\"supp-notes-" + safeId + "\">Notas<input id=\"supp-notes-" + safeId + "\" type=\"text\" maxlength=\"240\" value=\"" + esc(entry.notes) + "\" placeholder=\"Cuándo, por qué, cómo lo toleras\" data-action=\"supplement-notes\" data-sup-id=\"" + safeId + "\"></label></div>" +
          "<div class=\"nutri-supp-foot\">" + (meta.evidence ? "<span class=\"muted\">" + sourceList([meta.evidence]) + "</span>" : "<span class=\"muted\">Sin ficha de evidencia asociada.</span>") + "<button class=\"fx-btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"supplement-remove\" data-sup-id=\"" + safeId + "\" aria-label=\"Quitar " + esc(entry.name || meta.name) + "\">Quitar</button></div></article>";
      }).join("") + "</div>" : "<p class=\"muted\">No has añadido suplementos. Puedes dejarlo vacío: la comida cubre lo principal.</p>") +
      sectionHead("", "nutri-supp-catalog-title", "Añadir del catálogo", "") + "<div class=\"nutri-supp-catalog\">" + SUPPLEMENTS.filter(function (meta) { return !list.some(function (entry) { return entry.id === meta.id; }); }).map(function (meta) {
        return "<article class=\"fx-flat nutri-card nutri-supp-mini\"><h4>" + esc(meta.name) + "</h4><p class=\"muted\">" + esc(meta.short) + "</p><p class=\"nutri-supp-dose\">" + esc(meta.dose) + "</p><button class=\"fx-btn nutri-btn-small\" type=\"button\" data-action=\"supplement-add\" data-sup-id=\"" + esc(meta.id) + "\" aria-label=\"Añadir " + esc(meta.name) + "\">Añadir</button></article>";
      }).join("") + "</div>" +
      "<details class=\"fx-flat nutri-card nutri-folds\" data-key=\"supp-custom\"" + (ui.open["supp-custom"] ? " open" : "") + "><summary>Añadir otro suplemento</summary><form class=\"nutri-form\" data-form=\"supplement-custom\" aria-label=\"Añadir otro suplemento\" novalidate><div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"nutri-custom-supp\">Nombre<input id=\"nutri-custom-supp\" name=\"name\" type=\"text\" maxlength=\"100\" required aria-required=\"true\"></label><label class=\"nutri-field\" for=\"nutri-custom-supp-dose\">Dosis o pauta<input id=\"nutri-custom-supp-dose\" name=\"dose\" type=\"text\" maxlength=\"120\"></label></div><label class=\"nutri-field\" for=\"nutri-custom-supp-notes\">Notas<textarea id=\"nutri-custom-supp-notes\" name=\"notes\" rows=\"2\" maxlength=\"240\"></textarea></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"fx-btn fx-btn-gold\" type=\"submit\">Añadir suplemento</button></form></details>" +
      "<p class=\"nutri-source-note\">Evidencia: " + sourceList(["ais", "creatine", "caffeine"]) + "La evidencia no convierte un suplemento en necesario.</p>" +
      "</section>";
  }

  // --- Configuración inicial ---------------------------------------------------------

  function renderOnboarding() {
    const step = clamp(ui.onboardStep, 0, 2);
    const draft = ui.draft;
    const titles = ["Disponibilidad", "Alergias y gustos", "Objetivos y suplementos"];
    return "<section class=\"nutri-view nutri-onboard\" aria-labelledby=\"nutri-onboard-title\">" +
      "<div class=\"nutri-onboard-head\"><p class=\"eyebrow\">" + (ui.onboardEditing ? "Preferencias" : "Primeros pasos") + "</p><h3 id=\"nutri-onboard-title\" tabindex=\"-1\">" + (ui.onboardEditing ? "Ajusta tu alimentación" : "Configura tu alimentación") + "</h3><p class=\"muted\">Tres pasos cortos. Podrás cambiarlo después. Nada de esto es una pauta médica.</p></div>" +
      progressBar("Progreso de la configuración", step + 1, 3, "pasos", "nutri-onb-bar", "v:onb") +
      "<ol class=\"nutri-steps\" aria-label=\"Pasos de la configuración\">" + titles.map(function (title, index) {
        return "<li" + (index === step ? " aria-current=\"step\" class=\"is-active\"" : index < step ? " class=\"is-done\"" : "") + "><span aria-hidden=\"true\">" + (index + 1) + "</span>" + esc(title) + (index === step ? "<span class=\"nutri-sr\"> (paso actual, " + (index + 1) + " de 3)</span>" : "") + "</li>";
      }).join("") + "</ol>" +
      (ui.onboardError ? "<p class=\"nutri-callout nutri-callout-warning\" id=\"nutri-onb-error\" role=\"alert\" tabindex=\"-1\">" + esc(ui.onboardError) + "</p>" : "") +
      (step === 0 ? renderOnboardStep0(draft) : step === 1 ? renderOnboardStep1(draft) : renderOnboardStep2(draft)) +
      "<div class=\"nutri-onboard-actions\">" + (step > 0 ? "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"onb-back\">Atrás</button>" : "<span></span>") + "<div class=\"nutri-actions-right\">" + (ui.onboardEditing ? "<button class=\"fx-btn fx-btn-ghost\" type=\"button\" data-action=\"onb-cancel\">Cancelar</button>" : "") + (step < 2 ? "<button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"onb-next\">Continuar</button>" : "<button class=\"fx-btn fx-btn-gold\" type=\"button\" data-action=\"onb-finish\">" + (ui.onboardEditing ? "Guardar preferencias" : "Crear mi plan") + "</button>") + "</div></div>" +
      "<p class=\"nutri-source-note\">Alergias: " + sourceList(["aesan", "efsa"]) + "Si tienes una alergia grave, sigue tu plan médico y lleva la medicación indicada.</p>" +
      "</section>";
  }

  function cookingOptions(current) {
    const list = [10, 15, 20, 30, 45, 60];
    const value = Math.round(num(current, 30));
    if (list.indexOf(value) < 0) list.push(value);
    return list.sort(function (a, b) { return a - b; });
  }

  function renderOnboardStep0(draft) {
    const groupItems = Object.keys(GROUPS).map(function (id) { return { id: id, label: GROUPS[id].label }; });
    const mealMap = {
      3: { label: "3 comidas", detail: "Desayuno, comida y cena." },
      4: { label: "4 comidas", detail: "Añade una merienda." },
      5: { label: "5 comidas", detail: "Añade media mañana y merienda." }
    };
    return "<div class=\"nutri-onboard-body\">" +
      "<fieldset class=\"nutri-fieldset\"><legend>Patrón alimentario</legend><div class=\"nutri-choice-grid\">" + radioCards("onb-diet", DIETS, draft.diet) + "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Qué sueles tener disponible</legend><p class=\"muted\">El plan solo usará estos grupos. Si algo falta, no aparecerá en las sugerencias.</p><div class=\"nutri-choice-grid\">" + checkCards("onb-availability", groupItems, draft.availability, { idPrefix: "onb-avail" }) + "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Tu cocina</legend><div class=\"nutri-choice-grid\">" + radioCards("onb-kitchen", KITCHENS, draft.kitchen) + "</div></fieldset>" +
      "<div class=\"nutri-grid3\"><label class=\"nutri-field\" for=\"onb-budget\">Presupuesto<select id=\"onb-budget\" name=\"onb-budget\">" + simpleOptions(BUDGETS, draft.budget) + "</select></label><label class=\"nutri-field\" for=\"onb-cooking\">Tiempo para cocinar<select id=\"onb-cooking\" name=\"onb-cooking\">" + cookingOptions(draft.cookingTime).map(function (minutes) { return "<option value=\"" + minutes + "\"" + selected(String(draft.cookingTime), String(minutes)) + ">Hasta " + minutes + " min</option>"; }).join("") + "</select></label><fieldset class=\"nutri-fieldset nutri-fieldset-inline\"><legend>Comidas al día</legend>" + radioCards("onb-meals", mealMap, String(draft.mealsPerDay)) + "</fieldset></div>" +
      "<p class=\"nutri-source-note\">La disponibilidad no es una restricción médica: es una ayuda para que las propuestas sean realistas.</p>" +
      "</div>";
  }

  function renderOnboardStep1(draft) {
    const avoidItems = AVOID_TAGS.map(function (item) { return { id: item.id, label: item.label }; });
    const likeItems = LIKE_TAGS.map(function (item) { return { id: item.id, label: item.label }; });
    return "<div class=\"nutri-onboard-body\">" +
      "<fieldset class=\"nutri-fieldset\"><legend>Alergias e intolerancias</legend><p class=\"muted\">Selecciona lo que deba evitarse por seguridad. El plan excluye esos alérgenos de las comidas y de los cambios sugeridos.</p><div class=\"nutri-choice-grid nutri-choice-grid-wide\">" + checkCards("onb-allergens", ALLERGENS, draft.allergens, { idPrefix: "onb-allergen" }) + "</div>" +
      "<label class=\"nutri-field\" for=\"onb-custom-allergies\">Otras alergias o intolerancias (texto libre)<textarea id=\"onb-custom-allergies\" name=\"onb-custom-allergies\" rows=\"2\" maxlength=\"300\" placeholder=\"Ejemplo: kiwi, mostaza, frutos rojos y látex\">" + esc(draft.customAllergies) + "</textarea></label>" +
      "<p class=\"muted\">Sepáralas con comas, punto y coma, «y» o «/». Cada una se compara palabra a palabra con el nombre, los ingredientes y los alérgenos de cada alimento.</p>" +
      "<p class=\"nutri-callout nutri-callout-warning\"><strong>Importante:</strong> el filtro automático es una ayuda, no una garantía. Revisa siempre la etiqueta, evita la contaminación cruzada y consulta a un profesional si tu alergia es grave. Fuentes: " + sourceList(["aesan", "efsa"]) + "</p></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Lo que prefieres evitar</legend><p class=\"muted\">Por gusto o costumbre, no por alergia. Esto solo reduce las sugerencias.</p><div class=\"nutri-check-row\">" + checkCards("onb-avoid", avoidItems, draft.avoidTags, { idPrefix: "onb-avoid" }) + "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Lo que te gusta</legend><p class=\"muted\">Se usa para dar prioridad, no para excluir.</p><div class=\"nutri-check-row\">" + checkCards("onb-like", likeItems, draft.likeTags, { idPrefix: "onb-like" }) + "</div></fieldset>" +
      "<p class=\"nutri-source-note\">Si un alimento te sienta mal, márcalo también como evitado en Alimentos.</p>" +
      "</div>";
  }

  function renderOnboardStep2(draft) {
    const supplementItems = SUPPLEMENTS.map(function (item) { return { id: item.id, label: item.name, detail: item.short }; });
    return "<div class=\"nutri-onboard-body\">" +
      "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"onb-weight\">Peso (kg)<input id=\"onb-weight\" name=\"onb-weight\" type=\"number\" inputmode=\"decimal\" min=\"30\" max=\"250\" step=\"0.1\" value=\"" + esc(valueOf(draft.weight)) + "\" required aria-required=\"true\"></label><fieldset class=\"nutri-fieldset\"><legend>Objetivo</legend><div class=\"nutri-choice-grid\">" + radioCards("onb-goal", GOALS, draft.goal) + "</div></fieldset></div>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Suplementos que usas o quieres revisar</legend><p class=\"muted\">Opcional. No se añaden macros al plan. Puedes cambiar dosis y notas después.</p><div class=\"nutri-choice-grid nutri-choice-grid-wide\">" + checkCards("onb-supplements", supplementItems, draft.supplements, { idPrefix: "onb-supp" }) + "</div></fieldset>" +
      "<label class=\"nutri-choice nutri-choice-check\" for=\"onb-ack\"><input id=\"onb-ack\" type=\"checkbox\" name=\"onb-ack\"" + checked(draft.ack) + "><span><strong>Entiendo que este plan es orientativo</strong><small>No sustituye una consulta médica o dietética. Si tengo una alergia, condición médica o trastorno alimentario, buscaré asesoramiento individual.</small></span></label>" +
      "<p class=\"nutri-callout\"><strong>Suplementos:</strong> no son obligatorios. La creatina y la cafeína tienen buena evidencia en rendimiento, pero no son necesarias para todo el mundo. Evita combinar dosis altas sin supervisión. Fuentes: " + sourceList(["ais", "creatine", "caffeine"]) + "</p>" +
      "</div>";
  }

  // --- Estructura general ------------------------------------------------------------------

  const NAV_ITEMS = [["today", "Hoy"], ["log", "Registro"], ["week", "Semana"], ["shopping", "Compra"], ["foods", "Alimentos"], ["targets", "Objetivos"], ["supplements", "Suplementos"], ["prefs", "Preferencias"]];

  // Las pestañas se crean una sola vez: syncNav() solo cambia la activa y desliza el indicador.
  function navHTML() {
    return "<span class=\"nutri-nav-ind\" aria-hidden=\"true\"></span>" + NAV_ITEMS.map(function (item) {
      const action = item[0] === "prefs" ? "edit-prefs" : "nav";
      const active = action === "nav" && ui.view === item[0];
      return "<button class=\"nutri-nav-btn" + (active ? " is-active" : "") + "\" type=\"button\" data-action=\"" + action + "\"" + (action === "nav" ? " data-view=\"" + item[0] + "\"" : "") + (active ? " aria-current=\"page\"" : "") + ">" + esc(item[1]) + "</button>";
    }).join("");
  }

  // El indicador mide y coloca la pestaña activa (las pestañas pueden saltar de línea).
  function placeIndicator(active) {
    const ind = els.nav ? els.nav.querySelector(".nutri-nav-ind") : null;
    if (!ind) return;
    if (!active || els.nav.hidden || !active.offsetWidth) { ind.classList.remove("is-ready"); return; }
    ind.style.width = active.offsetWidth + "px";
    ind.style.height = active.offsetHeight + "px";
    ind.style.transform = "translate(" + active.offsetLeft + "px, " + active.offsetTop + "px)";
    if (!ind.classList.contains("is-ready")) {
      const ready = function () { if (mounted && ind.isConnected !== false) ind.classList.add("is-ready"); };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(ready); else ready();
    }
  }

  let navShown = null; // última pestaña activa que se trajo a la vista

  function syncNav() {
    if (!els.nav) return;
    let active = null;
    const buttons = els.nav.querySelectorAll(".nutri-nav-btn");
    for (let i = 0; i < buttons.length; i += 1) {
      const on = buttons[i].getAttribute("data-view") === ui.view;
      buttons[i].classList.toggle("is-active", on);
      if (on) { buttons[i].setAttribute("aria-current", "page"); active = buttons[i]; }
      else buttons[i].removeAttribute("aria-current");
    }
    els.navActive = active;
    placeIndicator(active);
    if (active && active !== navShown) {
      navShown = active;
      revealNav(active);
    }
  }

  /** Deja la pestaña activa a la vista cuando la barra se desplaza en horizontal. */
  function revealNav(active) {
    const nav = els.nav;
    if (!nav || nav.scrollWidth <= nav.clientWidth + 4) return;
    const target = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    const left = Math.max(0, Math.min(nav.scrollWidth - nav.clientWidth, target));
    if (Math.abs(nav.scrollLeft - left) < 4) return;
    if (reducedMotion()) {
      nav.scrollLeft = left;
      return;
    }
    try {
      nav.scrollTo({ left, behavior: "smooth" });
    } catch (error) {
      nav.scrollLeft = left;
    }
  }

  function observeNav() {
    if (navObserver) { navObserver.disconnect(); navObserver = null; }
    if (typeof ResizeObserver !== "function" || !els.nav) return;
    navObserver = new ResizeObserver(function () { if (mounted) placeIndicator(els.navActive); });
    navObserver.observe(els.nav);
    const buttons = els.nav.querySelectorAll(".nutri-nav-btn");
    for (let i = 0; i < buttons.length; i += 1) navObserver.observe(buttons[i]);
  }

  // M1: la fecha y el tipo de día ya los muestra el encabezado de la app; aquí solo el título y los anillos.
  function headHTML() {
    const onboarding = ui.view === "onboarding";
    return "<div class=\"nutri-head-title\"><p class=\"eyebrow\">" + (onboarding ? "Configuración" : "Plan orientativo") + "</p><h2 id=\"nutri-title\" tabindex=\"-1\">" + (onboarding ? "Empieza por aquí" : "Comer para rendir") + "</h2></div>" +
      (onboarding ? "" : "<div class=\"nutri-head-rings\" data-region=\"topstats\">" + topStats(currentSummary()) + "</div>");
  }

  // Avisos: error de guardado, confirmación pendiente y último aviso (con «Deshacer»).
  function noticeHTML() {
    let html = "";
    if (ui.saveError) {
      html += "<div class=\"nutri-notice nutri-notice-warning\" role=\"alert\"><span><strong>No se ha guardado.</strong> El dispositivo no deja guardar los datos (¿poco espacio o modo privado?). Los cambios siguen en pantalla, pero se perderán al cerrar la aplicación. Exporta una copia desde Mi perfil.</span></div>";
    }
    if (ui.confirm) {
      html += "<div class=\"fx-flat nutri-card nutri-confirm\" role=\"alertdialog\" aria-labelledby=\"nutri-confirm-title\" aria-describedby=\"nutri-confirm-text\"><p class=\"nutri-confirm-title\" id=\"nutri-confirm-title\">" + esc(ui.confirm.title) + "</p><p id=\"nutri-confirm-text\">" + esc(ui.confirm.text) + "</p><div class=\"nutri-actions\"><button class=\"fx-btn fx-btn-ghost\" type=\"button\" id=\"nutri-confirm-cancel\" data-action=\"confirm-cancel\">Cancelar</button>" +
        ui.confirm.choices.map(function (choice) { return "<button class=\"fx-btn" + (choice.danger ? " nutri-btn-danger" : " fx-btn-gold") + "\" type=\"button\" data-action=\"confirm-choice\" data-key=\"" + esc(choice.id) + "\">" + esc(choice.label) + "</button>"; }).join("") + "</div></div>";
    }
    if (ui.notice) {
      html += "<div class=\"nutri-notice nutri-notice-" + esc(ui.notice.type) + "\"><span>" + esc(ui.notice.text) + "</span>" + (ui.undo ? "<button class=\"fx-btn fx-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"undo\">Deshacer</button>" : "") + "</div>";
    }
    return html;
  }

  function shellHTML(head, nav, notice, main) {
    return "<section class=\"nutrition\" aria-labelledby=\"nutri-title\" data-view=\"" + esc(ui.view) + "\">" +
      "<div class=\"fx-glass nutri-head\" data-part=\"head\">" + head + "</div>" +
      "<nav class=\"nutri-nav\" data-part=\"nav\" aria-label=\"Secciones de alimentación\"" + (ui.view === "onboarding" ? " hidden" : "") + ">" + nav + "</nav>" +
      "<div class=\"nutri-live\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></div>" +
      "<div class=\"nutri-notices\" data-part=\"notice\">" + notice + "</div>" +
      "<div class=\"nutri-main\" data-part=\"main\">" + main + "</div>" +
      "<div class=\"nutri-footer\" role=\"note\"><p><strong>Seguridad:</strong> plan orientativo. No sustituye asesoramiento médico o dietético. Revisa etiquetas y alérgenos; si tienes una alergia grave, sigue tu plan médico.</p><p class=\"muted\">Fuentes: " + sourceList(["uefa", "acsm", "protein", "off"]) + "Los datos pueden estar incompletos o cambiar.</p></div>" +
      "</section>";
  }

  // Crea la estructura una sola vez: la región viva (aria-live) y las pestañas no se vuelven a crear.
  // Devuelve false si no hay un DOM real (pruebas): entonces se pinta todo de una pasada.
  function ensureShell() {
    if (els.section && typeof root.contains === "function" && root.contains(els.section)) return true;
    root.innerHTML = shellHTML("", navHTML(), "", "");
    const first = root.firstElementChild;
    if (!first || typeof first.getAttribute !== "function") { els.section = null; return false; }
    els.section = first;
    const part = function (name) { return Array.prototype.slice.call(first.children).filter(function (child) { return child.getAttribute("data-part") === name; })[0] || null; };
    els.head = part("head");
    els.nav = part("nav");
    els.notice = part("notice");
    els.main = part("main");
    els.live = first.querySelector(".nutri-live");
    els.headMode = "";
    els.navActive = null;
    const ok = !!(els.head && els.nav && els.notice && els.main && els.live);
    if (ok) observeNav();
    return ok;
  }

  function viewHTML() {
    switch (ui.view) {
      case "onboarding": return renderOnboarding();
      case "log": return renderLog();
      case "week": return renderWeek();
      case "shopping": return renderShopping();
      case "foods": return renderFoods();
      case "targets": return renderTargets();
      case "supplements": return renderSupplements();
      default: return renderToday();
    }
  }

  // --- Foco y regiones --------------------------------------------------------------------------

  function cssAttr(value) { return String(value).replace(/["\\]/g, "\\$&"); }

  function focusKeyOf(element) {
    if (!element || typeof element.getAttribute !== "function") return "";
    if (element.id) return "id:" + element.id;
    const parts = [];
    FOCUS_ATTRS.forEach(function (attr) {
      const value = element.getAttribute(attr);
      if (value !== null && value !== "") parts.push(attr + "=" + value);
    });
    return parts.length ? parts.join("|") : "";
  }

  function captureFocus() {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (!active || active === document.body || !root.contains(active)) return null;
    const key = focusKeyOf(active);
    if (!key) return null;
    let start = null;
    let end = null;
    try { start = active.selectionStart; end = active.selectionEnd; } catch (error) { start = null; end = null; }
    return { key: key, start: start, end: end };
  }

  function focusElement(element) {
    if (!element) return false;
    try { element.focus({ preventScroll: true }); } catch (error) { element.focus(); }
    return true;
  }

  // Devuelve el primer selector de la lista que exista y se pueda enfocar.
  function firstFocusable(selectors) {
    const list = (Array.isArray(selectors) ? selectors : [selectors]).filter(Boolean);
    for (let i = 0; i < list.length; i += 1) {
      let found = null;
      try { found = root.querySelector(list[i]); } catch (error) { found = null; }
      if (found && !found.disabled && !found.hidden) return found;
    }
    return null;
  }

  // A2: si el elemento enfocado ya no existe, el foco pasa al siguiente candidato y, como último
  // recurso, al título de la sección (nunca se pierde en el <body>).
  function restoreFocus(saved, fallback) {
    let target = null;
    if (saved) {
      const candidates = root.querySelectorAll("button, input, select, textarea, summary, a, [tabindex]");
      for (let i = 0; i < candidates.length; i += 1) {
        if (focusKeyOf(candidates[i]) === saved.key && !candidates[i].disabled && !candidates[i].hidden) { target = candidates[i]; break; }
      }
    }
    if (!target && fallback) target = firstFocusable(fallback);
    if (!target && saved) {
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (!active || active === document.body || !root.contains(active)) target = firstFocusable(".nutri-main [tabindex=\"-1\"]");
    }
    if (!target) return;
    focusElement(target);
    if (saved && saved.start !== null && saved.start !== undefined && target.setSelectionRange && typeof document !== "undefined" && target === document.activeElement) {
      try { target.setSelectionRange(saved.start, saved.end); } catch (error) { /* los inputs numéricos no lo permiten */ }
    }
  }

  // En onboarding, el campo con error se marca como no válido y se asocia al mensaje.
  function markOnboardInvalid() {
    if (ui.view !== "onboarding" || !ui.onboardError || !ui.onboardField) return;
    const field = root.querySelector("[name=\"" + cssAttr(ui.onboardField) + "\"]");
    if (!field) return;
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", "nutri-onb-error");
  }

  // Renderiza todo. `focus` (selector o lista) fuerza el foco; si no, se conserva el elemento activo.
  function render(options) {
    if (!mounted) return;
    options = options || {};
    if (!ensureShell()) {
      root.innerHTML = shellHTML(headHTML(), ui.view === "onboarding" ? "" : navHTML(), noticeHTML(), viewHTML());
      return;
    }
    const saved = options.focus ? null : captureFocus();
    const onboarding = ui.view === "onboarding";
    planCache = null;
    shopCache = null;
    els.section.setAttribute("data-view", ui.view);
    // La cabecera solo se rehace al entrar o salir de la configuración; los anillos se actualizan aparte.
    const mode = onboarding ? "o" : "n";
    if (els.headMode !== mode) { els.headMode = mode; els.head.innerHTML = headHTML(); }
    else if (!onboarding) { const rings = regionElement("topstats"); if (rings) setHTML(rings, topStats(currentSummary())); }
    els.nav.hidden = onboarding;
    syncNav();
    refreshNotice();
    els.main.innerHTML = viewHTML();
    if (ui.view === "foods") applyFoodFilter();
    markOnboardInvalid();
    markReveal();
    animateAll();
    if (options.focus) restoreFocus(null, options.focus);
    else restoreFocus(saved, options.fallback);
  }

  function regionElement(name) {
    const nodes = root.querySelectorAll("[data-region]");
    for (let i = 0; i < nodes.length; i += 1) if (nodes[i].getAttribute("data-region") === name) return nodes[i];
    return null;
  }

  function planNow() { return planCache || (planCache = currentPlan()); }

  function regionHTML(name) {
    if (name === "topstats") return topStats(currentSummary());
    if (name === "summary") {
      const date = ui.view === "log" ? logDate() : currentDate();
      const day = ui.view === "log" ? dayForDate(ctx, ns, date) : currentDay();
      return summaryHTML(summaryForDate(ns, profile(), date, day), day);
    }
    if (name === "suggest") return suggestionInner(ui.view === "log" ? logDate() : currentDate());
    if (name === "hydration") return hydrationInner();
    if (name === "entries") return entriesInner(logDate());
    if (name === "quick") return quickInner();
    if (name === "foodopts") { const select = regionElement("foodopts"); return foodOptionsHTML(select ? select.value : ""); }
    if (name === "copyinfo") return esc(copyInfoInner(copyFromDate(logDate())));
    if (name === "barcode") return renderBarcodeStatus();
    if (name === "textpreview") return textPreviewInner();
    if (name === "texttotal") return esc(textTotalText());
    if (name.indexOf("textrow:") === 0) {
      const item = textItemByKey(name.slice(8));
      return item ? esc(textRowText(item)) : null;
    }
    if (name === "targetwarn") return targetWarnHTML(readManualTargets());
    if (name === "planwhy") return planWhyHTML(planNow());
    if (name === "plan") return planNow().meals.map(function (meal, index) { return renderMealCard(meal, index); }).join("");
    if (name === "plantotal") return renderPlanTotal(planNow());
    if (name.indexOf("meal:") === 0) {
      const plan = planNow();
      const index = plan.meals.findIndex(function (meal) { return meal.slot === name.slice(5); });
      return index >= 0 ? mealInner(plan.meals[index], index) : null;
    }
    if (name.indexOf("row:") === 0) {
      const id = name.slice(4);
      const entry = entriesOf(logDate()).filter(function (item) { return String(item.id) === id; })[0];
      return entry ? esc(rowMacrosText(entry)) : null;
    }
    return null;
  }

  // Zona con elementos con clave (grupos del registro): se conservan los que no cambian y se animan
  // con FLIP los que se mueven, aparecen o desaparecen.
  function patchKeyed(container, html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const incoming = Array.prototype.slice.call(template.content.children);
    flip(container, function () {
      const existing = {};
      Array.prototype.slice.call(container.children).forEach(function (child) {
        const key = child.getAttribute("data-flip");
        if (key) existing[key] = child; else container.removeChild(child);
      });
      let previous = null;
      incoming.forEach(function (node) {
        const key = node.getAttribute("data-flip");
        let current = key ? existing[key] : null;
        if (current) {
          if (current.innerHTML !== node.innerHTML) current.innerHTML = node.innerHTML;
          delete existing[key];
        } else current = node;
        const reference = previous ? previous.nextSibling : container.firstChild;
        if (current !== reference) container.insertBefore(current, reference);
        previous = current;
      });
      Object.keys(existing).forEach(function (key) { container.removeChild(existing[key]); });
    });
  }

  // Actualiza solo las zonas indicadas (sin tocar el resto de la vista ni el foco).
  function updateRegions(names, fallback) {
    if (!mounted) return;
    if (!els.section) { render(); return; }
    const saved = captureFocus();
    planCache = null;
    let changed = false;
    names.forEach(function (name) {
      const element = regionElement(name);
      const html = element ? regionHTML(name) : null;
      if (!element || html === null) return;
      if (element.hasAttribute("data-keyed") && hasDom && typeof flip === "function") { patchKeyed(element, html); changed = true; }
      else if (setHTML(element, html)) changed = true;
    });
    planCache = null;
    refreshNotice();
    if (changed) animateAll();
    restoreFocus(saved, fallback);
  }

  // Solo avisos (confirmaciones, errores de guardado): no se repinta la vista.
  function showNotices(focus) {
    if (!els.section) { render(focus ? { focus: focus } : undefined); return; }
    refreshNotice();
    if (focus) restoreFocus(null, focus);
  }

  // --- Formularios: errores accesibles -------------------------------------------------

  let errorCounter = 0;

  function clearFormErrors(form) {
    const flagged = form.querySelectorAll("[aria-invalid]");
    for (let i = 0; i < flagged.length; i += 1) {
      flagged[i].removeAttribute("aria-invalid");
      flagged[i].removeAttribute("aria-describedby");
    }
    const error = form.querySelector("[data-form-error]");
    if (error) { error.textContent = ""; error.classList.remove("is-visible"); }
  }

  // Muestra el error junto al formulario, marca el campo y le da el foco (A2).
  function formError(form, message, fieldName) {
    clearFormErrors(form);
    const error = form.querySelector("[data-form-error]");
    if (error) {
      if (!error.id) { errorCounter += 1; error.id = "nutri-error-" + errorCounter; }
      error.textContent = message;
      error.classList.add("is-visible");
    }
    const input = fieldName ? form.querySelector("[name=\"" + fieldName + "\"]") : null;
    if (input) {
      input.setAttribute("aria-invalid", "true");
      if (error) input.setAttribute("aria-describedby", error.id);
      input.focus();
    } else {
      const first = form.querySelector("input, select, textarea");
      if (first) first.focus();
    }
    haptic("warning");
  }

  // Error de una fila del registro (gramos fuera de rango): visible y asociado al campo.
  function rowErrorEl(control) {
    const row = typeof control.closest === "function" ? control.closest("li") : null;
    return row ? row.querySelector(".nutri-row-error") : null;
  }

  function showRowError(control, message) {
    const error = rowErrorEl(control);
    if (error) {
      error.textContent = message;
      error.hidden = false;
      if (error.id) control.setAttribute("aria-describedby", error.id);
    }
    control.setAttribute("aria-invalid", "true");
    haptic("warning");
  }

  function clearRowError(control) {
    const error = rowErrorEl(control);
    if (error) { error.textContent = ""; error.hidden = true; }
    control.removeAttribute("aria-invalid");
    control.removeAttribute("aria-describedby");
  }

  function formByKind(kind) {
    const forms = root.querySelectorAll("form[data-form]");
    for (let i = 0; i < forms.length; i += 1) if (forms[i].getAttribute("data-form") === kind) return forms[i];
    return null;
  }

  function checkedValues(name) {
    return Array.prototype.slice.call(root.querySelectorAll("input[name=\"" + name + "\"]:checked")).map(function (input) { return input.value; });
  }

  function fieldValue(name) {
    const field = root.querySelector("[name=\"" + name + "\"]");
    return field ? field.value : "";
  }

  // --- Configuración inicial -----------------------------------------------------------------

  function collectOnboarding() {
    const draft = ui.draft;
    if (ui.onboardStep === 0) {
      draft.diet = checkedValues("onb-diet")[0] || draft.diet;
      draft.availability = checkedValues("onb-availability");
      draft.kitchen = checkedValues("onb-kitchen")[0] || draft.kitchen;
      draft.budget = fieldValue("onb-budget") || draft.budget;
      draft.cookingTime = Number(fieldValue("onb-cooking")) || draft.cookingTime;
      draft.mealsPerDay = Number(checkedValues("onb-meals")[0]) || draft.mealsPerDay;
    } else if (ui.onboardStep === 1) {
      draft.allergens = checkedValues("onb-allergens");
      draft.customAllergies = fieldValue("onb-custom-allergies").trim();
      draft.avoidTags = checkedValues("onb-avoid");
      draft.likeTags = checkedValues("onb-like");
    } else {
      draft.goal = checkedValues("onb-goal")[0] || draft.goal;
      draft.supplements = checkedValues("onb-supplements");
      draft.weight = fieldValue("onb-weight");
      const ack = root.querySelector("[name=\"onb-ack\"]");
      draft.ack = !!(ack && ack.checked);
    }
    return draft;
  }

  // Devuelve { message, field }: message vacío si el paso es válido; field es el campo que se enfoca.
  function validateOnboardingStep(step) {
    const bad = function (message, field) { return { message: message, field: field }; };
    if (step === 0) {
      if (!ui.draft.availability.length) return bad("Elige al menos un grupo de alimentos disponible.", "onb-availability");
      const prefs = draftToPrefs(ui.draft);
      const pool = filterFoods(allFoods(ns), prefs);
      if (!pool.some(function (food) { return food.role === "protein"; })) return bad("Con esta combinación no hay una fuente de proteína compatible. Activa legumbres, huevos o lácteos, carne o pescado, o revisa los alérgenos.", "onb-availability");
      if (!pool.some(function (food) { return food.role === "carb"; })) return bad("Con esta combinación no hay una fuente de hidratos compatible. Activa cereales, tubérculos o fruta.", "onb-availability");
    }
    if (step === 1) {
      const pool = filterFoods(allFoods(ns), draftToPrefs(ui.draft));
      if (!pool.some(function (food) { return food.role === "protein"; })) return bad("Tus alergias dejan sin fuentes de proteína al plan. Revisa las alergias o activa más grupos de alimentos.", "onb-allergens");
      if (!pool.some(function (food) { return food.role === "carb"; })) return bad("Tus alergias dejan sin fuentes de hidratos al plan. Revisa las alergias o activa más grupos de alimentos.", "onb-allergens");
    }
    if (step === 2) {
      const weight = num(ui.draft.weight, 0);
      if (weight < 30 || weight > 250) return bad("Introduce un peso entre 30 y 250 kg.", "onb-weight");
      if (!ui.draft.ack) return bad("Marca la casilla para confirmar que entiendes el carácter orientativo del plan.", "onb-ack");
    }
    return bad("", "");
  }

  function onboardingStepFocus() { return "#nutri-onboard-title"; }

  // Muestra el error del paso y enfoca el campo que lo causa.
  function onboardingFail(error) {
    ui.onboardError = error.message;
    ui.onboardField = error.field;
    render({ focus: [error.field ? "[name=\"" + cssAttr(error.field) + "\"]" : "", "#nutri-onb-error"] });
    haptic("warning");
  }

  function onboardingNext() {
    collectOnboarding();
    const error = validateOnboardingStep(ui.onboardStep);
    if (error.message) { onboardingFail(error); return; }
    ui.onboardError = "";
    ui.onboardField = "";
    ui.onboardStep = Math.min(2, ui.onboardStep + 1);
    render({ focus: onboardingStepFocus() });
    slideIn(".nutri-onboard-body", 1);
    haptic("light");
    announce("Paso " + (ui.onboardStep + 1) + " de 3.");
  }

  function onboardingBack() {
    collectOnboarding();
    ui.onboardError = "";
    ui.onboardField = "";
    ui.onboardStep = Math.max(0, ui.onboardStep - 1);
    render({ focus: onboardingStepFocus() });
    slideIn(".nutri-onboard-body", -1);
    announce("Paso " + (ui.onboardStep + 1) + " de 3.");
  }

  function finishOnboarding() {
    collectOnboarding();
    const errors = [validateOnboardingStep(0), validateOnboardingStep(1), validateOnboardingStep(2)];
    const firstBad = errors.findIndex(function (error) { return !!error.message; });
    if (firstBad >= 0) {
      ui.onboardStep = firstBad;
      onboardingFail(errors[firstBad]);
      return;
    }
    ns.prefs = draftToPrefs(ui.draft);
    ctx.state.profile = Object.assign({}, profile(), { weight: round1(num(ui.draft.weight, 70)) });
    ns.onboarded = true;
    const returnView = VIEWS.indexOf(ui.returnView) >= 0 ? ui.returnView : "today";
    ui.view = returnView;
    ns.ui.view = returnView;
    ns.ui.onboardStep = 0;
    ui.onboardStep = 0;
    ui.onboardEditing = false;
    ui.onboardError = "";
    ui.onboardField = "";
    const ok = commit("ok", returnView === "today" ? "Plan preparado con tus preferencias." : "Preferencias guardadas.");
    resetViewMotion();
    const show = function () { render({ focus: "#nutri-title" }); };
    if (hasDom) viewTransition(show, "forward"); else show();
    if (ok) haptic("success");
  }

  function editPreferences() {
    ui.onboardEditing = true;
    ui.returnView = VIEWS.indexOf(ui.view) >= 0 ? ui.view : "today";
    ui.view = "onboarding";
    ui.onboardStep = 0;
    ui.onboardError = "";
    ui.onboardField = "";
    ui.notice = null;
    ui.undo = null;
    ui.confirm = null;
    ui.draft = draftFromPrefs();
    const show = function () { render({ focus: onboardingStepFocus() }); };
    if (hasDom && els.section) viewTransition(show, "forward"); else show();
  }

  function cancelOnboarding() {
    if (!ns.onboarded) return;
    ui.view = VIEWS.indexOf(ui.returnView) >= 0 ? ui.returnView : "today";
    ui.onboardEditing = false;
    ui.onboardError = "";
    ui.onboardField = "";
    resetViewMotion();
    const show = function () { render({ focus: "#nutri-title" }); };
    if (hasDom && els.section) viewTransition(show, "back"); else show();
  }

  // --- Registro: altas, ediciones y deshacer --------------------------------------------------------

  function appendEntries(date, entries) {
    if (!Array.isArray(ns.log[date])) ns.log[date] = [];
    entries.forEach(function (entry) { ns.log[date].push(entry); });
  }

  function removeEntriesById(date, ids) {
    const rest = asArray(ns.log[date]).filter(function (entry) { return !(isObj(entry) && ids.indexOf(String(entry.id)) >= 0); });
    if (rest.length) ns.log[date] = rest; else delete ns.log[date];
  }

  // Tras cambiar el registro se repinta solo lo que depende de él: resumen, sugerencias, anillos y listas.
  function changeLog(date, fallback) {
    const names = ["summary", "suggest", "quick", "entries", "copyinfo"];
    if (date === currentDate()) names.push("topstats");
    updateRegions(names, fallback);
    ui.fresh = [];
  }

  // Aviso con «Deshacer» que quita lo que se acaba de añadir. Si el guardado falla no hay aviso de éxito.
  function afterAdd(date, entries, message, fallback, form) {
    ui.logDate = date;
    const ids = entries.map(function (entry) { return String(entry.id); });
    const suggestion = remainingSuggestions(ns, profile(), date, dayForDate(ctx, ns, date));
    ui.fresh = ids;
    const ok = commit("ok", message + (suggestion.text ? " " + suggestion.text : ""), function () {
      removeEntriesById(date, ids);
      commit("ok", "Se ha deshecho: " + message);
      changeLog(date);
    });
    if (form && typeof form.reset === "function") form.reset();
    changeLog(date, fallback);
    if (ok) {
      const added = ids.length ? firstFocusable("[data-entry-row=\"" + cssAttr(ids[0]) + "\"]") : null;
      pop(added || regionElement("summary"));
      haptic("success");
    }
  }

  function cloneEntry(entry, meal) {
    const copy = JSON.parse(JSON.stringify(entry));
    copy.id = newId("log");
    copy.meal = meal;
    copy.source = "quick";
    copy.createdAt = new Date().toISOString();
    delete copy.copiedFrom;
    return copy;
  }

  function validMeal(value) { return SLOTS[value] ? value : ""; }

  function selectedMeal() {
    const select = root.querySelector("#nutri-log-meal");
    const value = select ? validMeal(select.value) : "";
    if (value) ui.logMeal = value;
    return validMeal(ui.logMeal) || "comida";
  }

  function handleAddPlan(mealIndex, itemIndex) {
    const plan = currentPlan();
    const meal = plan.meals[mealIndex];
    if (!meal || !meal.items.length) { setNotice("warning", "Esa comida no tiene ingredientes disponibles."); showNotices(); return; }
    const date = currentDate();
    let items;
    let message;
    if (itemIndex === null) {
      items = meal.items;
      message = "Añadido al registro: " + (SLOTS[meal.slot] ? SLOTS[meal.slot].label : "Comida") + ".";
    } else {
      const item = meal.items[itemIndex];
      if (!item) return;
      items = [item];
      message = "Añadido al registro: " + item.food.name + ".";
    }
    const entries = items.map(function (item) { return logEntryFor(item.food, item.grams, meal.slot, "plan"); });
    appendEntries(date, entries);
    afterAdd(date, entries, message);
  }

  function handleLogAdd(form) {
    const data = new FormData(form);
    const foodId = String(data.get("foodId") || "");
    const grams = num(data.get("grams"), 0);
    const meal = selectedMeal();
    if (!(grams >= 1 && grams <= MAX_GRAMS)) { formError(form, "Introduce una cantidad entre 1 y 5000 g.", "grams"); return; }
    const food = findFood(ns, foodId);
    if (!food) { formError(form, "Elige un alimento de la lista.", "foodId"); return; }
    const date = logDate();
    const entry = logEntryFor(food, grams, meal, "manual");
    appendEntries(date, [entry]);
    afterAdd(date, [entry], "Añadido al registro: " + food.name + ", " + fmt(entry.grams) + " g.", null, form);
  }

  function handleQuickAdd(key) {
    const lists = quickLists();
    const item = lists.favorites.concat(lists.recents).filter(function (candidate) { return candidate.key === key; })[0];
    if (!item) return;
    const meal = selectedMeal();
    const food = item.foodId ? findFood(ns, item.foodId) : null;
    let entry = null;
    if (food) entry = logEntryFor(food, item.grams > 0 ? item.grams : food.base, meal, "quick");
    else if (item.entry) entry = cloneEntry(item.entry, meal);
    if (!entry) return;
    const date = logDate();
    appendEntries(date, [entry]);
    afterAdd(date, [entry], "Añadido al registro: " + entry.name + (isObj(entry.per100) ? ", " + fmt(entry.grams) + " g." : "."), "[data-action=\"quick-add\"]");
  }

  function handleAddSuggestion(element) {
    const food = findFood(ns, element.getAttribute("data-food-id") || "");
    const grams = num(element.getAttribute("data-grams"), 0);
    const date = validDate(element.getAttribute("data-date")) ? element.getAttribute("data-date") : logDate();
    if (!food || grams < 1 || grams > MAX_GRAMS) return;
    const entry = logEntryFor(food, grams, selectedMeal(), "suggestion");
    appendEntries(date, [entry]);
    afterAdd(date, [entry], "Añadido al registro: " + food.name + ", " + fmt(entry.grams) + " g.", "[data-action=\"add-suggestion\"]");
  }

  function handleFreeMeal(form) {
    const data = new FormData(form);
    const result = parseFreeMeal({ name: data.get("name"), meal: data.get("meal"), kcal: data.get("kcal"), protein: data.get("protein"), carbs: data.get("carbs"), fat: data.get("fat") });
    if (!result.ok) { formError(form, result.message, result.field); return; }
    const date = logDate();
    // El nombre que trajo «Pasar a comida libre» no debe quedarse como valor por defecto tras añadir.
    if (ui.freeDraft) {
      ui.freeDraft = null;
      const nameField = form.querySelector("[name=\"name\"]");
      if (nameField && "defaultValue" in nameField) nameField.defaultValue = "";
    }
    appendEntries(date, [result.entry]);
    afterAdd(date, [result.entry], "Añadido al registro: " + result.entry.name + ", " + fmt(result.entry.kcal) + " kcal." + (result.warning ? " " + result.warning : ""), null, form);
  }

  function findEntry(date, id) {
    const entries = asArray(ns.log[date]);
    for (let i = 0; i < entries.length; i += 1) if (isObj(entries[i]) && String(entries[i].id) === id) return { entry: entries[i], index: i };
    return null;
  }

  // Orden en que se ven las entradas del día (por comida): sirve para saber qué fila queda al borrar.
  function displayOrderIds(date) {
    const entries = entriesOf(date);
    const ids = [];
    ALL_SLOTS.forEach(function (slot) {
      entries.forEach(function (entry) { if (normalizeMeal(entry.meal) === slot) ids.push(String(entry.id)); });
    });
    return ids;
  }

  function handleLogEdit(control) {
    const date = validDate(control.getAttribute("data-date")) ? control.getAttribute("data-date") : logDate();
    const id = control.getAttribute("data-entry-id") || "";
    const found = findEntry(date, id);
    if (!found) return;
    const entry = found.entry;
    if (control.getAttribute("data-action") === "log-grams") {
      const grams = num(control.value, 0);
      // B6: validación propia con mensaje visible; el valor guardado no cambia hasta que sea válido.
      if (!(grams >= 1 && grams <= MAX_GRAMS)) {
        showRowError(control, "Cantidad no válida: escribe entre 1 y " + fmt(MAX_GRAMS) + " g. Se mantiene " + fmt(entry.grams) + " g.");
        return;
      }
      clearRowError(control);
      entry.grams = roundTo(grams, 1);
      control.value = String(entry.grams);
      const ok = persist();
      // Sin re-render completo: así no se pierde el clic ni el foco que provocó el cambio.
      const regions = ["summary", "suggest", "row:" + id];
      if (date === currentDate()) regions.push("topstats");
      updateRegions(regions);
      if (ok) announce("Cantidad actualizada: " + fmt(entry.grams) + " g. " + rowMacrosText(entry) + ".");
      return;
    }
    if (!validMeal(control.value)) return;
    entry.meal = control.value;
    const ok = persist();
    updateRegions(["entries"]);
    if (ok) announce("Movido a " + SLOTS[entry.meal].label + ".");
  }

  function handleLogDelete(button) {
    const date = validDate(button.getAttribute("data-date")) ? button.getAttribute("data-date") : logDate();
    const id = button.getAttribute("data-entry-id") || "";
    const found = findEntry(date, id);
    if (!found) return;
    // A2: al borrar, el foco pasa a la fila siguiente (o a la anterior si era la última).
    const order = displayOrderIds(date);
    const at = order.indexOf(id);
    const nextId = at >= 0 ? (order[at + 1] || order[at - 1] || "") : "";
    const row = typeof button.closest === "function" ? button.closest("li") : null;
    const remove = function () {
      const again = findEntry(date, id);
      if (!again) return;
      const removed = again.entry;
      const index = again.index;
      ns.log[date].splice(index, 1);
      if (!ns.log[date].length) delete ns.log[date];
      ui.logDate = date;
      commit("ok", "Entrada eliminada: " + (removed.name || "alimento") + ".", function () {
        if (!Array.isArray(ns.log[date])) ns.log[date] = [];
        ns.log[date].splice(Math.min(index, ns.log[date].length), 0, removed);
        commit("ok", "Entrada recuperada: " + (removed.name || "alimento") + ".");
        changeLog(date, "[data-action=\"log-delete\"][data-entry-id=\"" + cssAttr(id) + "\"]");
      });
      changeLog(date, [nextId ? "[data-action=\"log-delete\"][data-entry-id=\"" + cssAttr(nextId) + "\"]" : "", "#nutri-log-food", ".nutri-main [tabindex=\"-1\"]"]);
      haptic("light");
    };
    exitThen(row, remove);
  }

  // --- Copiar un día ---------------------------------------------------------------------------------

  function performCopy(from, to, mode) {
    const before = asArray(ns.log[to]).slice();
    const result = copyLogDay(ns, from, to, mode);
    if (!result.ok) {
      const form = formByKind("copy-day");
      const message = result.reason === "vacio" ? "No hay registro el " + displayDate(from) + "." : result.reason === "limite" ? "El registro de ese día tiene demasiadas entradas." : "Elige un día distinto al actual.";
      if (form) formError(form, message, "from"); else { setNotice("warning", message); showNotices(); }
      return;
    }
    ui.logDate = to;
    const message = "Copiadas " + result.count + (result.count === 1 ? " entrada" : " entradas") + " desde el " + lowerFirst(displayDate(from)) + (mode === "replace" ? " (sustituyendo lo anterior)." : ".");
    ui.fresh = asArray(ns.log[to]).slice(before.length).map(function (entry) { return isObj(entry) ? String(entry.id) : ""; });
    const ok = commit("ok", message, function () {
      if (before.length) ns.log[to] = before; else delete ns.log[to];
      commit("ok", "Se ha deshecho la copia.");
      changeLog(to);
    });
    changeLog(to);
    if (ok) haptic("success");
  }

  function openConfirm(config) {
    config.returnFocus = captureFocus();
    ui.confirm = config;
    ui.notice = null; // un solo aviso a la vez: la pregunta no se mezcla con un mensaje anterior
    ui.undo = null;
    showNotices("#nutri-confirm-cancel");
  }

  function closeConfirm(restore) {
    const saved = ui.confirm ? ui.confirm.returnFocus : null;
    ui.confirm = null;
    showNotices();
    if (restore) restoreFocus(saved, ".nutri-main [tabindex=\"-1\"]");
  }

  function startCopy(from, form) {
    const to = logDate();
    const fail = function (message) { if (form) formError(form, message, "from"); else { setNotice("warning", message); showNotices(); } };
    if (!validDate(from)) { fail("Elige una fecha válida."); return; }
    if (from === to) { fail("Elige un día distinto al que estás viendo."); return; }
    if (!entriesOf(from).length) { fail("No hay registro el " + displayDate(from) + "."); return; }
    ui.copyFrom = from;
    const existing = entriesOf(to).length;
    if (!existing) { performCopy(from, to, "append"); return; }
    openConfirm({
      title: "Ya hay registro en este día",
      text: "El " + lowerFirst(displayDate(to)) + " ya tiene " + existing + (existing === 1 ? " entrada" : " entradas") + ". ¿Quieres añadir lo copiado al final o sustituirlo todo?",
      choices: [{ id: "append", label: "Añadir al final" }, { id: "replace", label: "Sustituir", danger: true }],
      run: function (choice) { performCopy(from, to, choice); }
    });
  }

  // --- Agua ----------------------------------------------------------------------------------------------

  function handleWaterAdd(ml) {
    const target = waterTarget(profile(), currentDay());
    const before = waterMl(ns, currentDate());
    const result = addWater(ns, currentDate(), ml);
    ui.notice = null;
    ui.undo = null;
    if (!result) { showNotices(); announce("No se puede añadir más agua hoy."); return; }
    const ok = persist();
    updateRegions(["hydration"]);
    pulse(regionElement("hydration"));
    if (ok) {
      if (before < target && result.ml >= target) celebrate(firstFocusable(".nutri-water .fx-bar")); else haptic("light");
      announce("Añadidos " + fmt(result.added) + " ml. Llevas " + fmt(result.ml) + " de " + fmt(target) + " ml.");
    }
  }

  function handleWaterUndo() {
    const result = undoWater(ns, currentDate());
    if (!result) { announce("No hay nada que deshacer."); return; }
    const ok = persist();
    updateRegions(["hydration"], "[data-action=\"water-add\"][data-ml=\"250\"]");
    if (ok) announce("Quitados " + fmt(result.removed) + " ml. Llevas " + fmt(result.ml) + " ml.");
  }

  // --- Alimentos, favoritos y preferencias ------------------------------------------------------------------

  // La estrella se actualiza en su sitio (sin repintar el catálogo) y rebota al marcarse.
  function syncStars(foodId, on) {
    const stars = root.querySelectorAll("[data-action=\"toggle-fav\"]");
    for (let i = 0; i < stars.length; i += 1) {
      const star = stars[i];
      if (star.getAttribute("data-food-id") !== foodId) continue;
      star.classList.toggle("is-on", on);
      star.setAttribute("aria-pressed", on ? "true" : "false");
      const glyph = star.querySelector("span");
      if (glyph) glyph.textContent = on ? "★" : "☆";
      const card = typeof star.closest === "function" ? star.closest("[data-food-item]") : null;
      if (card) card.setAttribute("data-fav", on ? "true" : "false");
      if (on) pop(star);
    }
  }

  function handleFavorite(foodId) {
    const food = findFood(ns, foodId);
    const index = ns.favorites.indexOf(foodId);
    if (index >= 0) ns.favorites.splice(index, 1);
    else if (food) ns.favorites.push(foodId);
    else return;
    const on = index < 0;
    ui.notice = null;
    ui.undo = null;
    const ok = persist();
    if (els.section) {
      syncStars(foodId, on);
      updateRegions(["quick", "foodopts"]);
      if (ui.view === "foods") applyFoodFilter();
    } else render();
    haptic(on ? "success" : "light");
    const name = food ? food.name : "alimento";
    if (ok) announce(on ? "Añadido a favoritos: " + name + "." : "Quitado de favoritos: " + name + ".");
  }

  function handleAvoid(foodId) {
    const index = ns.prefs.avoidFoodIds.indexOf(foodId);
    let message;
    if (index >= 0) { ns.prefs.avoidFoodIds.splice(index, 1); message = "El alimento vuelve a estar permitido en las propuestas."; }
    else { ns.prefs.avoidFoodIds.push(foodId); message = "El alimento se ha excluido de las propuestas."; }
    commit("ok", message);
    render();
  }

  function handleDietOk(foodId) {
    const food = ns.customFoods.filter(function (item) { return item.id === foodId; })[0];
    if (!food) return;
    food.dietOk = !food.dietOk;
    commit("ok", food.dietOk ? "Marcado como apto para tu dieta." : "Ya no se considera apto para dietas restrictivas.");
    render();
  }

  function askDeleteCustom(foodId) {
    const food = ns.customFoods.filter(function (item) { return item.id === foodId; })[0];
    if (!food) return;
    openConfirm({
      title: "¿Eliminar «" + food.name + "»?",
      text: "Se quita de tu lista de alimentos. El registro histórico se conserva.",
      choices: [{ id: "delete", label: "Eliminar", danger: true }],
      run: function () {
        const index = ns.customFoods.indexOf(food);
        const wasFav = ns.favorites.indexOf(foodId) >= 0;
        const wasAvoided = ns.prefs.avoidFoodIds.indexOf(foodId) >= 0;
        ns.customFoods = ns.customFoods.filter(function (item) { return item.id !== foodId; });
        ns.prefs.avoidFoodIds = ns.prefs.avoidFoodIds.filter(function (id) { return id !== foodId; });
        ns.favorites = ns.favorites.filter(function (id) { return id !== foodId; });
        commit("ok", "Alimento eliminado de tu lista.", function () {
          ns.customFoods.splice(Math.min(index, ns.customFoods.length), 0, food);
          if (wasFav) ns.favorites.push(foodId);
          if (wasAvoided) ns.prefs.avoidFoodIds.push(foodId);
          commit("ok", "Alimento recuperado: " + food.name + ".");
          render({ focus: ["[data-action=\"delete-custom\"][data-food-id=\"" + cssAttr(foodId) + "\"]", ".nutri-main [tabindex=\"-1\"]"] });
        });
        const next = ns.customFoods[Math.min(index, ns.customFoods.length - 1)];
        render({ focus: [next ? "[data-action=\"delete-custom\"][data-food-id=\"" + cssAttr(next.id) + "\"]" : "", "#nutri-barcode", ".nutri-main [tabindex=\"-1\"]"] });
      }
    });
  }

  // Valores manuales tal como están escritos en el formulario de objetivos.
  function readManualTargets() {
    const read = function (name) { const field = root.querySelector("[name=\"" + name + "\"]"); return field ? num(field.value, 0) : 0; };
    const manual = root.querySelector("input[name=\"targetMode\"][value=\"manual\"]");
    if (manual && !manual.checked) return null;
    return { kcal: read("targetKcal"), protein: read("targetProtein"), carbs: read("targetCarbs"), fat: read("targetFat") };
  }

  function gapMessage(gap) {
    return "Los macros suman " + fmt(gap.macroKcal) + " kcal (4 kcal por gramo de proteína y de hidratos, 9 por gramo de grasa), pero has escrito " + fmt(gap.kcal) + " kcal: hay una diferencia del " + fmt1(gap.pct) + " %. Se usarán tus " + fmt(gap.kcal) + " kcal como objetivo de calorías y los gramos tal cual. Para que cuadren, ajusta las kcal a unas " + fmt(Math.round(gap.macroKcal / 10) * 10) + " o cambia los gramos.";
  }

  // M12: aviso en vivo (no bloquea) si las kcal y los macros manuales no cuadran.
  function targetWarnHTML(values) {
    const gap = macroKcalGap(values);
    if (!gap.mismatch) return "";
    return "<p class=\"nutri-callout nutri-callout-warning\"><strong>Las calorías y los macros no cuadran.</strong> " + esc(gapMessage(gap)) + "</p>";
  }

  function handleTargets(form) {
    const data = new FormData(form);
    const weight = num(data.get("weight"), 0);
    if (weight < 30 || weight > 250) { formError(form, "Introduce un peso entre 30 y 250 kg.", "weight"); return; }
    const goal = String(data.get("goal") || "mantener");
    if (!GOALS[goal]) { formError(form, "Elige un objetivo válido.", "goal"); return; }
    const mode = String(data.get("targetMode") || "auto");
    const manual = {
      kcal: num(data.get("targetKcal"), 0),
      protein: num(data.get("targetProtein"), 0),
      carbs: num(data.get("targetCarbs"), 0),
      fat: num(data.get("targetFat"), 0)
    };
    if (mode === "manual") {
      const missing = ["targetKcal", "targetProtein", "targetCarbs", "targetFat"].filter(function (name, i) { return !(manual[["kcal", "protein", "carbs", "fat"][i]] > 0); })[0];
      if (missing) {
        formError(form, "En modo manual completa kcal, proteína, hidratos y grasas.", missing);
        return;
      }
    }
    ctx.state.profile = Object.assign({}, profile(), { weight: round1(weight) });
    ns.prefs.goal = goal;
    ns.prefs.targetMode = mode === "manual" ? "manual" : "auto";
    ns.prefs.manualTargets = manual;
    const gap = mode === "manual" ? macroKcalGap(manual) : null;
    const warn = gap && gap.mismatch;
    commit(warn ? "warning" : "ok", "Objetivos guardados." + (warn ? " Aviso: " + gapMessage(gap) : ""));
    render({ focus: "#nutri-targets-save" });
  }

  function handleCustomFood(form) {
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    if (!name) { formError(form, "Pon un nombre al alimento.", "name"); return; }
    const read = function (field) { const text = String(data.get(field) === null ? "" : data.get(field)).trim().replace(",", "."); return text === "" ? 0 : Number(text); };
    const kcal = read("kcal");
    const protein = read("protein");
    const carbs = read("carbs");
    const fat = read("fat");
    if (![kcal, protein, carbs, fat].every(isFinite)) { formError(form, "Los macros deben ser números.", "kcal"); return; }
    if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) { formError(form, "Los macros no pueden ser negativos.", "kcal"); return; }
    if (kcal > 900) { formError(form, "La energía no puede superar 900 kcal por 100 g.", "kcal"); return; }
    if (protein + carbs + fat > 105) { formError(form, "La suma de proteína, hidratos y grasas no puede superar 105 g por 100 g.", "protein"); return; }
    if (kcal === 0 && protein + carbs + fat === 0) { formError(form, "Introduce al menos energía o macros por 100 g.", "kcal"); return; }
    const slots = data.getAll("slots").filter(function (slot) { return SLOTS[slot]; });
    if (!slots.length) { formError(form, "Marca al menos una comida en la que encaje.", "slots"); return; }
    const base = num(data.get("base"), 100);
    if (base < 10 || base > 500) { formError(form, "La ración habitual debe estar entre 10 y 500 g.", "base"); return; }
    const barcode = String(data.get("barcode") || "").trim();
    const existing = barcode ? ns.customFoods.filter(function (food) { return food.barcode === barcode; })[0] : null;
    const derivedKcal = kcal > 0 ? kcal : Math.round((protein * 4 + carbs * 4 + fat * 9) * 10) / 10;
    const kind = String(data.get("kind") || "unknown");
    const notes = String(data.get("notes") || "").trim();
    const raw = {
      id: existing ? existing.id : newId("custom"),
      name: name,
      brand: String(data.get("brand") || "").trim(),
      group: String(data.get("group") || "otros"),
      role: String(data.get("role") || "protein"),
      kind: kind,
      base: base,
      kcal: derivedKcal,
      protein: protein,
      carbs: carbs,
      fat: fat,
      allergens: inferredCustomAllergens(kind, data.getAll("allergens")),
      traces: data.getAll("traces"),
      slots: slots,
      prepMin: num(data.get("prepMin"), 10),
      noCook: !!data.get("noCook"),
      dietOk: !!data.get("dietOk"),
      notes: notes,
      ingredients: notes,
      barcode: barcode,
      source: String(data.get("source") || "manual") === "openfoodfacts" ? "openfoodfacts" : "manual"
    };
    const normalized = normalizeCustomFood(raw, ns.customFoods.length);
    if (!normalized) { formError(form, "No se pudo guardar el alimento. Revisa los datos.", "name"); return; }
    if (existing) Object.assign(existing, normalized, { id: existing.id });
    else ns.customFoods.push(normalized);
    ui.barcode = { status: "idle", barcode: "", product: null, message: "" };
    const conflicts = foodAllergenConflicts(normalized, ns.prefs).concat(foodTraceConflicts(normalized, ns.prefs));
    const ok = commit(conflicts.length ? "warning" : "ok", (existing ? "Producto actualizado en tus alimentos." : "Alimento guardado en tus alimentos.") + (conflicts.length ? " Coincide con tus alergias (" + allergenNames(conflicts).join(", ") + "): no se usará en las propuestas." : ""));
    render({ focus: ".nutri-main [tabindex=\"-1\"]" });
    if (ok) haptic("success");
  }

  async function handleBarcodeSearch(form) {
    const input = form.querySelector("[name=\"barcode\"]");
    const barcode = String(input ? input.value : "").trim();
    if (!isDigits(barcode) || barcode.length < 8 || barcode.length > 14) {
      formError(form, "El código debe tener entre 8 y 14 dígitos.", "barcode");
      return;
    }
    clearFormErrors(form);
    const requestId = ++barcodeRequest;
    ui.barcode = { status: "loading", barcode: barcode, product: null, message: "" };
    updateRegions(["barcode"]);
    let result;
    try {
      result = await lookupBarcode(barcode, fetchController ? fetchController.signal : undefined);
    } catch (error) {
      result = { status: "error", barcode: barcode, message: "No se pudo consultar Open Food Facts. Puedes añadir el producto a mano." };
    }
    if (!mounted || root.__nutriSession !== session || requestId !== barcodeRequest) return;
    ui.barcode = result;
    let risky = false;
    if (result.status === "found") {
      const existing = ns.customFoods.filter(function (food) { return food.barcode === barcode; })[0];
      if (existing) setNotice("info", "Ese código ya está en tus alimentos. Al guardar se actualizará.");
      const safety = productSafety(result.product);
      risky = !!(safety.contains.length || safety.traces.length || safety.text);
      if (risky) announce("Atención: el producto " + result.product.name + " no es apto para tus alergias.");
      else announce("Producto encontrado: " + result.product.name + ".");
    } else if (result.status === "notfound") announce("Producto no encontrado. Puedes añadirlo a mano.");
    else announce("No se pudo consultar. Puedes añadirlo a mano.");
    updateRegions(["barcode"], "#nutri-barcode");
    const box = regionElement("barcode");
    if (box && box.firstElementChild) enter(box.firstElementChild);
    haptic(risky || result.status !== "found" ? "warning" : "success");
  }

  function handleSupplementAdd(id) {
    const meta = SUPPLEMENT_BY_ID[id];
    if (!meta || ns.prefs.supplements.some(function (entry) { return entry.id === id; })) return;
    ns.prefs.supplements.push({ id: id, name: meta.name, enabled: true, dose: "", notes: "" });
    commit("ok", "Suplemento añadido a tu lista: " + meta.name + ".");
    render({ focus: ["[data-action=\"supplement-toggle\"][data-sup-id=\"" + cssAttr(id) + "\"]", ".nutri-main [tabindex=\"-1\"]"] });
  }

  function handleSupplementRemove(id) {
    const index = ns.prefs.supplements.findIndex(function (entry) { return entry.id === id; });
    if (index < 0) return;
    const removed = ns.prefs.supplements[index];
    ns.prefs.supplements = ns.prefs.supplements.filter(function (entry) { return entry.id !== id; });
    commit("ok", "Suplemento eliminado de tu lista: " + removed.name + ".", function () {
      ns.prefs.supplements.splice(Math.min(index, ns.prefs.supplements.length), 0, removed);
      commit("ok", "Suplemento recuperado: " + removed.name + ".");
      render({ focus: ["[data-action=\"supplement-remove\"][data-sup-id=\"" + cssAttr(id) + "\"]", ".nutri-main [tabindex=\"-1\"]"] });
    });
    const next = ns.prefs.supplements[Math.min(index, ns.prefs.supplements.length - 1)];
    render({ focus: [next ? "[data-action=\"supplement-remove\"][data-sup-id=\"" + cssAttr(next.id) + "\"]" : "", ".nutri-main [tabindex=\"-1\"]"] });
  }

  function handleSupplementToggle(id) {
    const entry = ns.prefs.supplements.filter(function (item) { return item.id === id; })[0];
    if (!entry) return;
    entry.enabled = !entry.enabled;
    const ok = persist();
    render();
    haptic("light");
    if (ok) announce(entry.name + (entry.enabled ? ": activado." : ": en pausa."));
  }

  function handleSupplementField(control) {
    const id = control.getAttribute("data-sup-id");
    const action = control.getAttribute("data-action");
    const entry = ns.prefs.supplements.filter(function (item) { return item.id === id; })[0];
    if (!entry) return;
    if (action === "supplement-dose") entry.dose = String(control.value || "").slice(0, 120);
    if (action === "supplement-notes") entry.notes = String(control.value || "").slice(0, 240);
    const ok = persist();
    showNotices();
    if (ok) announce("Cambios guardados.");
  }

  function handleSupplementCustom(form) {
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    if (!name) { formError(form, "Pon un nombre al suplemento.", "name"); return; }
    ns.prefs.supplements.push({
      id: newId("custom-supp"),
      name: name.slice(0, 100),
      enabled: true,
      dose: String(data.get("dose") || "").slice(0, 120),
      notes: String(data.get("notes") || "").slice(0, 240)
    });
    commit("ok", "Suplemento personalizado añadido.");
    render({ focus: ".nutri-main [tabindex=\"-1\"]" });
  }

  // --- Comida escrita: revisar y añadir ------------------------------------------------------------------

  function textMeal() {
    const select = root.querySelector("#nutri-text-meal");
    return (select && validMeal(select.value)) || validMeal(ui.foodText.meal) || selectedMeal();
  }

  function handleFoodText(form) {
    const data = new FormData(form);
    const text = String(data.get("text") || "").replace(/\s+/g, " ").trim();
    const meal = validMeal(String(data.get("meal") || "")) || selectedMeal();
    if (!text) { formError(form, "Escribe qué has comido; por ejemplo, «2 huevos y una tostada con aceite».", "text"); return; }
    if (text.length > FOOD_TEXT_LIMITS.maxText) { formError(form, "El texto es demasiado largo: como máximo " + FOOD_TEXT_LIMITS.maxText + " caracteres.", "text"); return; }
    const parsed = foodTextItems(ns, text);
    const items = parsed.items;
    const skipped = parsed.skipped;
    if (!items.length && skipped.length) { formError(form, quoteList(skipped) + (skipped.length === 1 ? " no tiene" : " no tienen") + " calorías apreciables: no hace falta añadir nada.", "text"); return; }
    if (!items.length) { formError(form, "No he encontrado alimentos en el texto. Sepáralos con comas o «y».", "text"); return; }
    ui.foodText = { text: text, meal: meal, items: items, skipped: skipped, fresh: true };
    updateRegions(["textpreview"]);
    ui.foodText.fresh = false;
    const known = textKnown().length;
    const unknown = items.length - known;
    focusElement(firstFocusable("#nutri-text-preview-title"));
    announce((known === 1 ? "1 alimento reconocido" : known + " alimentos reconocidos") + (unknown ? " y " + (unknown === 1 ? "1 sin reconocer" : unknown + " sin reconocer") : "") + "." + (skipped.length ? " " + quoteList(skipped) + " no se suma: sin calorías apreciables." : "") + " Revisa las cantidades y pulsa «" + addTextLabel(known) + "».");
    haptic(unknown ? "warning" : "light");
  }

  // Cambiar el alimento de una fila: si no se han tocado los gramos, se recalculan con el texto original.
  function handleTextFood(select) {
    const item = textItemByKey(select.getAttribute("data-key") || "");
    const food = findFood(ns, String(select.value || ""));
    if (!item || !food) return;
    item.foodId = food.id;
    item.picked = true;
    if (!item.edited || !(item.grams >= 1)) {
      const grams = estimateGrams(item.text, food, allFoods(ns));
      item.grams = clamp(Math.round(num(grams, food.base)), 1, MAX_GRAMS);
    }
    updateRegions(["textpreview"]);
    announce(item.text + ": " + food.name + ", " + fmt(item.grams) + " g.");
  }

  function handleTextGrams(input) {
    const item = textItemByKey(input.getAttribute("data-key") || "");
    if (!item) return;
    const grams = num(input.value, 0);
    if (!(grams >= 1 && grams <= MAX_GRAMS)) { showRowError(input, "Introduce una cantidad entre 1 y 5000 g."); return; }
    clearRowError(input);
    item.grams = Math.round(grams);
    item.edited = true;
    updateRegions(["textrow:" + item.key, "texttotal"]);
  }

  function removeTextItem(key) {
    const items = textItems();
    const index = items.findIndex(function (item) { return item.key === key; });
    if (index < 0) return null;
    const removed = items.splice(index, 1)[0];
    if (!items.length) ui.foodText.items = null;
    return { item: removed, next: items[Math.min(index, items.length - 1)] || null };
  }

  function handleTextRemove(key) {
    const result = removeTextItem(key);
    if (!result) return;
    const focus = result.next ? "[data-action=\"text-remove\"][data-key=\"" + cssAttr(result.next.key) + "\"]" : "#nutri-text";
    updateRegions(["textpreview"], focus);
    focusElement(firstFocusable([focus, "#nutri-text"]));
    announce("Quitado: «" + result.item.text + "».");
  }

  function handleTextDiscard() {
    ui.foodText = { text: ui.foodText.text, meal: ui.foodText.meal, items: null, skipped: [], fresh: false };
    updateRegions(["textpreview"], "#nutri-text");
    focusElement(firstFocusable("#nutri-text"));
    announce("Vista previa descartada. No se ha añadido nada.");
  }

  // Lo que no está en el catálogo pasa a «Comida libre» con su nombre y la comida elegida.
  function handleTextToFree(key) {
    const item = textItemByKey(key);
    if (!item) return;
    const meal = textMeal();
    const name = (item.text.charAt(0).toUpperCase() + item.text.slice(1)).slice(0, 80);
    removeTextItem(key);
    ui.open.free = true;
    ui.freeDraft = { name: name, meal: meal };
    const details = root.querySelector("details[data-key=\"free\"]");
    if (!details || !els.section) { render({ focus: "#free-kcal" }); announce("Escribe las kcal de «" + item.text + "» en «Comida libre»."); return; }
    updateRegions(["textpreview"]);
    details.open = true;
    const nameField = details.querySelector("#free-name");
    const mealField = details.querySelector("#free-meal");
    if (nameField) nameField.value = name;
    if (mealField) mealField.value = meal;
    const kcal = details.querySelector("#free-kcal");
    if (kcal) {
      focusElement(kcal);
      if (typeof kcal.scrollIntoView === "function") kcal.scrollIntoView({ block: "center", behavior: motionOn() ? "smooth" : "auto" });
    }
    pop(details);
    announce("«" + item.text + "» pasa a «Comida libre». Escribe sus kcal y pulsa «Añadir comida libre».");
  }

  function handleTextAdd() {
    const items = textKnown();
    if (!items.length) { announce("No hay alimentos reconocidos que añadir."); return; }
    const bad = items.filter(function (item) { return !(num(item.grams, 0) >= 1 && num(item.grams, 0) <= MAX_GRAMS); })[0];
    if (bad) {
      const input = root.querySelector("#nutri-text-" + bad.key + "-grams");
      if (input) { showRowError(input, "Introduce una cantidad entre 1 y 5000 g."); focusElement(input); }
      return;
    }
    const meal = textMeal();
    const date = logDate();
    const entries = items.map(function (item) { return logEntryFor(textFood(item), item.grams, meal, "text"); });
    const leftover = textItems().filter(function (item) { return !textFood(item); });
    appendEntries(date, entries);
    ui.foodText = { text: leftover.length ? ui.foodText.text : "", meal: meal, items: leftover.length ? leftover : null, skipped: [], fresh: false };
    const textarea = root.querySelector("#nutri-text");
    if (textarea && !leftover.length) textarea.value = "";
    const fallback = leftover.length ? "#nutri-text-preview-title" : "#nutri-text";
    updateRegions(["textpreview"], fallback);
    const names = entries.map(function (entry) { return entry.name; });
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " y " + names[names.length - 1] : names[0];
    afterAdd(date, entries, (entries.length === 1 ? "Añadido al registro: " : "Añadidos al registro: ") + list + "." + (leftover.length ? " Quedan " + leftover.length + " sin reconocer en la vista previa." : ""), fallback);
  }

  // --- Escáner -----------------------------------------------------------------------------------------

  function handleScanOpen(button) {
    if (!hasDom) return;
    openScanner({
      returnFocus: button,
      onDetect: function (code) {
        if (!mounted || ui.view !== "foods") return;
        const form = formByKind("barcode-search");
        const input = form ? form.querySelector("[name=\"barcode\"]") : null;
        if (!form || !input) return;
        input.value = code;
        ui.barcode.barcode = code;
        focusElement(input);
        announce("Código leído: " + code + ". Buscando el producto.");
        handleBarcodeSearch(form).catch(function () { /* handleBarcodeSearch ya informa del error */ });
      },
      onManual: function () {
        if (!mounted) return;
        const input = root.querySelector("#nutri-barcode");
        if (input) focusElement(input);
        announce("Escribe el código de barras (los números de debajo de las barras) y pulsa «Buscar producto».");
      }
    });
  }

  // --- Compra: casillas, semana, compartir y copiar --------------------------------------------------------

  function shopNameOf(list, id) {
    for (let i = 0; i < list.sections.length; i += 1) {
      const found = list.sections[i].items.filter(function (item) { return item.id === id; })[0];
      if (found) return { item: found, section: list.sections[i] };
    }
    return null;
  }

  function handleShopToggle(input) {
    const id = input.getAttribute("data-food-id") || "";
    const key = shopWeekKey();
    const list = shopList();
    const where = shopNameOf(list, id);
    if (!where) return;
    const before = shoppingProgress(list, checkedFor(ns.shopping, key));
    const on = toggleShoppingItem(ns.shopping, key, id, !!input.checked);
    const ok = persist();
    const after = shoppingProgress(list, checkedFor(ns.shopping, key));
    if (!!input.checked !== on) input.checked = on;
    if (!els.section) { render(); return; }
    const row = typeof input.closest === "function" ? input.closest(".nutri-shop-item") : null;
    if (row) row.classList.toggle("is-done", on);
    const meter = root.querySelector("[data-shop-meter]");
    if (meter) meter.setAttribute("aria-label", shopMeterLabel(after));
    const done = root.querySelector("[data-shop-done]");
    if (done) done.textContent = String(after.done);
    const count = root.querySelector("[data-shop-count]");
    if (count) count.textContent = shopCountText(after);
    const ringEl = root.querySelector("[data-pct-key=\"v:shop\"]");
    if (ringEl) { ringEl.setAttribute("data-pct", String(round3(after.pct))); ring(ringEl, after.pct); ui.prevPct["v:shop"] = after.pct; }
    const summary = root.querySelector(".nutri-shop-summary");
    if (summary) summary.classList.toggle("is-complete", after.complete);
    const group = row && typeof row.closest === "function" ? row.closest("[data-shop-section]") : null;
    const sBefore = before.sections.filter(function (s) { return s.id === where.section.id; })[0];
    const sAfter = after.sections.filter(function (s) { return s.id === where.section.id; })[0];
    if (group && sAfter) {
      group.classList.toggle("is-complete", sAfter.complete);
      const badge = group.querySelector("[data-shop-badge]");
      if (badge) badge.textContent = shopBadgeText(sAfter.done, sAfter.total);
    }
    if (!ok) { showNotices(); return; }
    if (after.complete && !before.complete) {
      celebrate(summary || group, { count: 18 });
      if (summary) pop(summary);
      announce("¡Lista completa! Tienes todo lo de la semana.");
      return;
    }
    haptic("light");
    if (on && sAfter && sAfter.complete && !(sBefore && sBefore.complete)) {
      pop(group);
      announce(where.item.name + ": comprado. Sección «" + where.section.label + "» completa.");
      return;
    }
    announce(where.item.name + (on ? ": comprado. " : ": pendiente. ") + shopCountText(after) + ".");
  }

  function shopTextNow() {
    const key = shopWeekKey();
    return shoppingText(shopList(), checkedFor(ns.shopping, key), "Lista de la compra · semana del " + weekRangeText(key));
  }

  function setShopStatus(text) {
    ui.shopStatus = text;
    const status = root.querySelector("[data-shop-status]");
    if (status) { status.textContent = text; status.hidden = !text; }
    announce(text);
  }

  // Si no se puede copiar solo, se muestra el texto seleccionado para copiarlo a mano.
  function showShopFallback(text) {
    const box = root.querySelector("[data-shop-fallback]");
    const area = box ? box.querySelector("textarea") : null;
    if (!box || !area) return false;
    area.value = text;
    box.hidden = false;
    focusElement(area);
    try { area.select(); } catch (error) { /* sin selección */ }
    return true;
  }

  async function copyText(text) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) { /* se prueba el método antiguo */ }
    if (!hasDom || !els.section || typeof document.execCommand !== "function") return false;
    const active = document.activeElement;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "nutri-sr";
    els.section.appendChild(area);
    let ok = false;
    try { area.select(); ok = document.execCommand("copy"); } catch (error) { ok = false; }
    area.remove();
    if (active && typeof active.focus === "function") focusElement(active);
    return !!ok;
  }

  async function handleShopShare(mode) {
    if (!shopList().count) return;
    const text = shopTextNow();
    const sessionNow = session;
    if (mode === "share" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Lista de la compra", text: text });
        if (mounted && root.__nutriSession === sessionNow) { setShopStatus("Lista compartida."); haptic("success"); }
        return;
      } catch (error) {
        if (error && error.name === "AbortError") { if (mounted) setShopStatus("No se ha compartido la lista."); return; }
        // Si compartir falla por otro motivo, se copia.
      }
    }
    const copied = await copyText(text);
    if (!mounted || root.__nutriSession !== sessionNow) return;
    if (copied) {
      setShopStatus(mode === "share" ? "Este dispositivo no permite compartir desde aquí: la lista se ha copiado. Pégala en Notas o en un mensaje." : "Lista copiada. Pégala en Notas o en un mensaje.");
      haptic("success");
      return;
    }
    showShopFallback(text);
    setShopStatus("No se ha podido copiar automáticamente. Selecciona el texto de la lista y cópialo.");
    haptic("warning");
  }

  function handleShopWeek(by) {
    const base = weekStartOf(currentDate());
    const next = by === 0 ? base : shiftWeek(shopWeekKey(), by);
    if (!next || Math.abs(weeksBetween(base, next)) > SHOP_RANGE) return;
    ui.shopWeek = next;
    ui.shopStatus = "";
    render({ fallback: "#nutri-shop-title" });
    const list = shopList();
    announce("Semana del " + weekRangeText(next) + ": " + (list.count ? list.count + (list.count === 1 ? " producto." : " productos.") : "sin lista."));
  }

  // --- Navegación ----------------------------------------------------------------------------------------------

  const VIEW_TITLES = { today: "Hoy", log: "Registro", week: "Semana", shopping: "Compra", foods: "Alimentos", targets: "Objetivos", supplements: "Suplementos" };

  // Cambia de vista con transición lateral (adelante/atrás según el orden de las pestañas).
  function goTo(view, focus, before) {
    const from = VIEWS.indexOf(ui.view);
    const to = VIEWS.indexOf(view);
    const run = function () {
      closeScanner("navigation");
      ui.view = view;
      ns.ui.view = view;
      ui.notice = null;
      ui.undo = null;
      ui.confirm = null;
      if (view === "log") ui.logDate = currentDate();
      if (view === "week") ui.weekEnd = currentDate();
      if (view === "shopping") { ui.shopWeek = weekStartOf(currentDate()); ui.shopStatus = ""; }
      if (before) before();
      resetViewMotion();
      render(focus ? { focus: focus } : undefined);
    };
    if (hasDom && els.section && from !== to) viewTransition(run, from < 0 || to > from ? "forward" : "back"); else run();
  }

  function handleNav(view, fromNav) {
    if (VIEWS.indexOf(view) < 0) return;
    goTo(view, fromNav ? "" : ".nutri-main [tabindex=\"-1\"]");
    announce("Sección " + VIEW_TITLES[view] + ".");
  }

  // Abre o cierra una explicación desplegable (la altura se anima con CSS: grid 0fr a 1fr).
  function toggleDisclosure(button) {
    const key = button.getAttribute("data-key") || "";
    const box = typeof button.closest === "function" ? button.closest(".nutri-disc") : null;
    if (!/^[a-z0-9-]+$/.test(key) || !box) return;
    const open = !box.classList.contains("is-open");
    ui.open[key] = open;
    box.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", open ? "true" : "false");
    const body = box.querySelector(".nutri-disc-body");
    if (body) { if (open) body.removeAttribute("inert"); else body.setAttribute("inert", ""); }
    haptic("light");
  }

  function applyFoodFilter() {
    if (ui.view !== "foods") return;
    const input = root.querySelector("[data-action=\"food-search\"]");
    const groupSelect = root.querySelector("[data-action=\"food-group\"]");
    const query = norm(input ? input.value : ui.foodQuery);
    const group = groupSelect ? groupSelect.value : ui.foodGroup;
    ui.foodQuery = input ? input.value : ui.foodQuery;
    ui.foodGroup = group;
    let visible = 0;
    Array.prototype.slice.call(root.querySelectorAll("[data-food-item]")).forEach(function (element) {
      const search = norm(element.getAttribute("data-search") || "");
      const matchesQuery = !query || search.indexOf(query) >= 0;
      const matchesGroup = !group || element.getAttribute("data-group") === group;
      const matchesFav = !ui.foodFavs || element.getAttribute("data-fav") === "true";
      const show = matchesQuery && matchesGroup && matchesFav;
      element.hidden = !show;
      if (show && element.getAttribute("data-custom") !== "true") visible += 1;
    });
    const count = root.querySelector("[data-food-count]");
    if (count) count.textContent = visible + (visible === 1 ? " alimento" : " alimentos");
    const empty = root.querySelector("[data-food-empty]");
    if (empty) empty.hidden = visible > 0;
  }

  // --- Eventos (delegados en la raíz) -------------------------------------------------------------------------------

  function guard(fn) {
    return function (event) {
      if (!mounted) return;
      try { fn(event); }
      catch (error) {
        setNotice("warning", "No se pudo completar la acción. Inténtalo de nuevo.");
        try { render(); } catch (renderError) { /* la vista sigue como estaba */ }
      }
    };
  }

  function undoLast() {
    const undo = ui.undo;
    ui.undo = null;
    ui.notice = null;
    if (undo && typeof undo.fn === "function") undo.fn();
    else render();
    haptic("light");
  }

  const actions = {
    "nav": function (el) { handleNav(el.getAttribute("data-view"), !!el.closest(".nutri-nav")); },
    "edit-prefs": function () { editPreferences(); },
    "onb-next": function () { onboardingNext(); },
    "onb-back": function () { onboardingBack(); },
    "onb-finish": function () { finishOnboarding(); },
    "onb-cancel": function () { cancelOnboarding(); },
    "plan-variant": function () { bumpVariant("overall"); },
    "meal-variant": function (el) { bumpVariant(validMeal(el.getAttribute("data-meal"))); },
    "add-plan-item": function (el) { handleAddPlan(num(el.getAttribute("data-meal-index"), -1), num(el.getAttribute("data-item-index"), -1)); },
    "add-meal": function (el) { handleAddPlan(num(el.getAttribute("data-meal-index"), -1), null); },
    "quick-add": function (el) { handleQuickAdd(el.getAttribute("data-key") || ""); },
    "add-suggestion": function (el) { handleAddSuggestion(el); },
    "log-delete": function (el) { handleLogDelete(el); },
    "log-shift": function (el) { ui.logDate = shiftDate(logDate(), num(el.getAttribute("data-by"), 0)); render(); },
    "copy-yesterday": function () { startCopy(shiftDate(logDate(), -1), formByKind("copy-day")); },
    "week-shift": function (el) {
      const end = shiftDate(validDate(ui.weekEnd) ? ui.weekEnd : currentDate(), num(el.getAttribute("data-by"), 0));
      const limit = todayISO();
      ui.weekEnd = end > limit ? limit : end;
      render({ fallback: ".nutri-main [tabindex=\"-1\"]" });
    },
    "week-open": function (el) {
      const date = el.getAttribute("data-date");
      if (!validDate(date)) return;
      goTo("log", ".nutri-main [tabindex=\"-1\"]", function () { ui.logDate = date; });
    },
    "water-add": function (el) { handleWaterAdd(num(el.getAttribute("data-ml"), 0)); },
    "water-undo": function () { handleWaterUndo(); },
    "toggle-fav": function (el) { handleFavorite(el.getAttribute("data-food-id") || ""); },
    "toggle-avoid": function (el) { handleAvoid(el.getAttribute("data-food-id")); },
    "toggle-dietok": function (el) { handleDietOk(el.getAttribute("data-food-id")); },
    "delete-custom": function (el) { askDeleteCustom(el.getAttribute("data-food-id")); },
    "supplement-add": function (el) { handleSupplementAdd(el.getAttribute("data-sup-id")); },
    "supplement-remove": function (el) { handleSupplementRemove(el.getAttribute("data-sup-id")); },
    "supplement-toggle": function (el) { handleSupplementToggle(el.getAttribute("data-sup-id")); },
    "disc": function (el) { toggleDisclosure(el); },
    "scan-open": function (el) { handleScanOpen(el); },
    "text-remove": function (el) { handleTextRemove(el.getAttribute("data-key") || ""); },
    "text-free": function (el) { handleTextToFree(el.getAttribute("data-key") || ""); },
    "text-discard": function () { handleTextDiscard(); },
    "text-add": function () { handleTextAdd(); },
    "shop-week": function (el) { handleShopWeek(clamp(Math.round(num(el.getAttribute("data-by"), 0)), -1, 1)); },
    "shop-share": function () { handleShopShare("share").catch(function () { /* ya se informa en la vista */ }); },
    "shop-copy": function () { handleShopShare("copy").catch(function () { /* ya se informa en la vista */ }); },
    "undo": function () { undoLast(); },
    "confirm-cancel": function () { closeConfirm(true); },
    "confirm-choice": function (el) {
      const confirm = ui.confirm;
      if (!confirm) return;
      const choice = el.getAttribute("data-key") || "";
      ui.confirm = null;
      showNotices();
      confirm.run(choice);
    }
  };

  function bumpVariant(slot) {
    if (!slot) return;
    const date = currentDate();
    if (!isObj(ns.variants)) ns.variants = {};
    if (!isObj(ns.variants[date])) ns.variants[date] = {};
    ns.variants[date][slot] = (Number(ns.variants[date][slot]) || 0) + 1;
    const ok = persist();
    const regions = slot === "overall" ? ["planwhy", "plan", "plantotal"] : ["meal:" + slot, "planwhy", "plantotal"];
    const apply = function () { updateRegions(regions); };
    const area = els.section ? regionElement(slot === "overall" ? "plan" : "meal:" + slot) : null;
    // Fundido cruzado: el contenido antiguo sale y el nuevo entra desde abajo.
    if (area) crossFade(area, apply); else if (els.section) apply(); else render();
    haptic("light");
    if (ok) announce(slot === "overall" ? "Nueva propuesta para hoy." : "Nuevo plato para " + SLOTS[slot].label + ".");
  }

  const onClick = guard(function (event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const element = target.closest("[data-action]");
    if (!element || !root.contains(element) || element.disabled) return;
    const tag = element.tagName;
    // Los campos con data-action se gestionan en change/input, no al hacer clic.
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const handler = actions[element.getAttribute("data-action")];
    if (handler) handler(element);
  });

  const onChange = guard(function (event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const control = target.closest("[data-action]");
    if (!control || !root.contains(control)) return;
    const action = control.getAttribute("data-action");
    if (action === "log-grams" || action === "log-meal") { handleLogEdit(control); return; }
    if (action === "shop-toggle") { handleShopToggle(control); return; }
    if (action === "text-food") { handleTextFood(control); return; }
    if (action === "text-grams") { handleTextGrams(control); return; }
    if (action === "log-date") {
      if (!validDate(control.value)) return;
      ui.logDate = control.value;
      render();
      return;
    }
    if (action === "log-meal-pref") {
      if (!validMeal(control.value)) return;
      ui.logMeal = control.value;
      const free = root.querySelector("#free-meal");
      if (free) free.value = ui.logMeal;
      const written = root.querySelector("#nutri-text-meal");
      if (written) written.value = ui.logMeal;
      return;
    }
    if (action === "copy-from") {
      ui.copyFrom = control.value;
      updateRegions(["copyinfo"]);
      return;
    }
    if (action === "target-mode") {
      const manual = root.querySelector(".nutri-manual-targets");
      if (manual) manual.classList.toggle("is-hidden", control.value !== "manual" || !control.checked);
      updateRegions(["targetwarn"]);
      return;
    }
    if (action === "supplement-dose" || action === "supplement-notes") { handleSupplementField(control); return; }
    if (action === "food-group") { ui.foodGroup = control.value; applyFoodFilter(); return; }
    if (action === "food-favs") { ui.foodFavs = !!control.checked; applyFoodFilter(); return; }
  });

  const onInput = guard(function (event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const form = target.closest("form");
    if (form && target.getAttribute("aria-invalid")) clearFormErrors(form);
    if ((target.getAttribute("data-action") === "log-grams" || target.getAttribute("data-action") === "text-grams") && target.getAttribute("aria-invalid")) {
      const grams = num(target.value, 0);
      if (grams >= 1 && grams <= MAX_GRAMS) clearRowError(target);
    }
    if (form && form.getAttribute("data-form") === "targets" && /^target/.test(target.getAttribute("name") || "")) updateRegions(["targetwarn"]);
    const control = target.closest("[data-action=\"food-search\"]");
    if (!control) return;
    ui.foodQuery = control.value;
    applyFoodFilter();
  });

  const onSubmit = guard(function (event) {
    const form = event.target;
    if (!form || form.tagName !== "FORM") return;
    const kind = form.getAttribute("data-form");
    if (!kind) return;
    event.preventDefault();
    clearFormErrors(form);
    try {
      if (kind === "log-add") { handleLogAdd(form); return; }
      if (kind === "free-meal") { handleFreeMeal(form); return; }
      if (kind === "food-text") { handleFoodText(form); return; }
      if (kind === "copy-day") { startCopy(fieldValueIn(form, "from"), form); return; }
      if (kind === "manual-food" || kind === "save-barcode") { handleCustomFood(form); return; }
      if (kind === "targets") { handleTargets(form); return; }
      if (kind === "supplement-custom") { handleSupplementCustom(form); return; }
      if (kind === "barcode-search") { handleBarcodeSearch(form).catch(function () { /* handleBarcodeSearch ya informa del error */ }); return; }
    } catch (error) {
      formError(form, "No se pudo guardar. Revisa los datos e inténtalo de nuevo.");
    }
  });

  function fieldValueIn(form, name) {
    const field = form.querySelector("[name=\"" + name + "\"]");
    return field ? field.value : "";
  }

  const onKeydown = guard(function (event) {
    if (event.key === "Escape" && ui.confirm) {
      event.preventDefault();
      closeConfirm(true);
    }
  });

  // <details> no propaga «toggle»: se escucha en captura para recordar qué está abierto.
  const onToggle = function (event) {
    const target = event.target;
    if (!target || !target.getAttribute || target.tagName !== "DETAILS") return;
    const key = target.getAttribute("data-key");
    if (key) ui.open[key] = !!target.open;
  };

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const fetchController = typeof AbortController !== "undefined" ? new AbortController() : null;
  const listenerOptions = controller ? { signal: controller.signal } : undefined;
  const captureOptions = controller ? { signal: controller.signal, capture: true } : true;

  function cleanup() {
    if (!mounted) return;
    mounted = false;
    clearTimeout(announceTimer);
    closeScanner("navigation");
    if (navObserver) { navObserver.disconnect(); navObserver = null; }
    if (fetchController) fetchController.abort();
    if (controller) controller.abort();
    else {
      root.removeEventListener("click", onClick);
      root.removeEventListener("change", onChange);
      root.removeEventListener("input", onInput);
      root.removeEventListener("submit", onSubmit);
      root.removeEventListener("keydown", onKeydown);
      root.removeEventListener("toggle", onToggle, true);
    }
    root.innerHTML = "";
    if (root.__nutriSession === session) delete root.__nutriSession;
    if (root.__nutriRender === render) delete root.__nutriRender;
    if (root.__nutriCleanup === cleanup) delete root.__nutriCleanup;
  }

  root.addEventListener("click", onClick, listenerOptions);
  root.addEventListener("change", onChange, listenerOptions);
  root.addEventListener("input", onInput, listenerOptions);
  root.addEventListener("submit", onSubmit, listenerOptions);
  root.addEventListener("keydown", onKeydown, listenerOptions);
  root.addEventListener("toggle", onToggle, captureOptions);
  root.__nutriCleanup = cleanup;
  root.__nutriRender = render;
  ui.draft = draftFromPrefs();
  render();
  return { destroy: cleanup };
}
