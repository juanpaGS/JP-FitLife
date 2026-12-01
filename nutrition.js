/**
 * nutrition.js
 * Módulo autónomo de nutrición para el panel JP FitLife.
 *
 * Integración en el navegador (sin dependencias):
 *   <link rel="stylesheet" href="./nutrition.css">
 *   import { mount, nutritionSummary } from "./nutrition.js";
 *
 * mount(root, ctx):
 *   ctx.date    fecha YYYY-MM-DD
 *   ctx.day     strength | core | football | match | activation | recovery | rest
 *   ctx.state   objeto persistido (se usa state.profile y state.nutrition)
 *   ctx.save()  persiste el estado
 *   ctx.refresh() vuelve a montar/rendizar la vista actual
 *   ctx.esc()   escapa HTML
 *
 * nutritionSummary(ctx) devuelve:
 *   { kcal, protein, carbs, fat, targets: { kcal, protein, carbs, fat } }
 *
 * Los objetivos son orientativos. No son diagnóstico ni pauta médica.
 */

const NUTRI_KEY = "nutrition";
const VIEWS = ["today", "log", "foods", "targets", "supplements"];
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

const ALLERGENS = [
  { id: "gluten", label: "Gluten", detail: "trigo, cebada, centeno y avena no certificada" },
  { id: "lactosa", label: "Lactosa / lácteos", detail: "leche, yogur, queso y proteína de suero" },
  { id: "huevo", label: "Huevo" },
  { id: "frutos-secos", label: "Frutos secos" },
  { id: "cacahuete", label: "Cacahuete" },
  { id: "soja", label: "Soja" },
  { id: "pescado", label: "Pescado" },
  { id: "marisco", label: "Marisco" },
  { id: "moluscos", label: "Moluscos" },
  { id: "sesamo", label: "Sésamo" },
  { id: "mostaza", label: "Mostaza" },
  { id: "apio", label: "Apio" },
  { id: "sulfitos", label: "Sulfitos" }
];
const ALLERGEN_IDS = ALLERGENS.map(function (a) { return a.id; });

const CUSTOM_TERM_MAP = {
  leche: ["lactosa"], lactosa: ["lactosa"], lacteo: ["lactosa"], lacteos: ["lactosa"], queso: ["lactosa"], yogur: ["lactosa"],
  gluten: ["gluten"], trigo: ["gluten"], cebada: ["gluten"], centeno: ["gluten"],
  huevo: ["huevo"], huevos: ["huevo"],
  "frutos secos": ["frutos-secos"], nuez: ["frutos-secos"], nueces: ["frutos-secos"], almendra: ["frutos-secos"], avellana: ["frutos-secos"],
  cacahuete: ["cacahuete"], cacahuetes: ["cacahuete"], mani: ["cacahuete"],
  soja: ["soja"], soya: ["soja"], tofu: ["soja"],
  pescado: ["pescado"], marisco: ["marisco"], crustaceo: ["marisco"], gamba: ["marisco"],
  molusco: ["moluscos"], mejillon: ["moluscos"], calamar: ["moluscos"],
  sesamo: ["sesamo"], tahini: ["sesamo"], mostaza: ["mostaza"], apio: ["apio"], sulfito: ["sulfitos"], sulfitos: ["sulfitos"]
};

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
  uefa: { label: "Consenso UEFA sobre nutrición en fútbol", url: "https://doi.org/10.1136/bjsports-2019-101961" },
  aisProtein: {label: "AIS · Proteína aislada", url: "https://www.ausport.gov.au/ais/nutrition/supplements/group_a/sports-foods2/isolated-protein-supplement2"},
  acsm: { label: "ACSM: Nutrition and Athletic Performance (2016)", url: "https://pubmed.ncbi.nlm.nih.gov/26920240/" },
  protein: { label: "ISSN: protein and exercise (2017)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0177-8" },
  creatine: { label: "ISSN: creatine (2017)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0173-z" },
  caffeine: { label: "ISSN: caffeine (2019)", url: "https://jissn.biomedcentral.com/articles/10.1186/s12970-019-0328-1" },
  ais: { label: "AIS: suplementos deportivos", url: "https://www.ais.gov.au/nutrition/supplements" },
  off: { label: "Open Food Facts: API y datos", url: "https://openfoodfacts.github.io/openfoodfacts-server/api/" },
  aesan: { label: "AESAN: alérgenos alimentarios", url: "https://www.aesan.gob.es/AECOSAN/web/seguridad_alimentaria/subdetalle/alergenos.htm" },
  efsa: { label: "EFSA: alérgenos alimentarios", url: "https://www.efsa.europa.eu/en/safe2eat/food-allergens" },
  who: { label: "OMS: alimentación saludable", url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet" }
};

const SUPPLEMENTS = [
  { id: "creatina", name: "Creatina monohidrato", short: "Evidencia sólida para fuerza y potencia.", dose: "3–5 g/día", caution: "Es de los suplementos mejor estudiados. No es obligatorio. Consulta si tienes una enfermedad renal.", evidence: "creatine" },
  { id: "cafeina", name: "Cafeína", short: "Puede ayudar en esfuerzos intensos y partidos.", dose: "Anota tu pauta si la utilizas", caution: "Evita dosis altas por la tarde. No en menores, embarazo ni con problemas cardíacos sin supervisión.", evidence: "caffeine" },
  { id: "clear-whey", name: "Clear whey", short: "Proteína de suero para mezclar con agua.", dose: "Según la etiqueta de tu producto", caution: "Contiene proteína de leche. Registra tu producto en Alimentos para contabilizar los macros de la ración real.", evidence: "aisProtein" },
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

function makeFood(id, name, group, role, kind, macros, options) {
  options = options || {};
  const base = num(options.base, 100);
  const slots = options.slots || (role === "produce" ? ALL_SLOTS : ["comida", "cena"]);
  return {
    id: id, name: name, group: group, role: role, kind: kind,
    kcal: num(macros[0]), protein: num(macros[1]), carbs: num(macros[2]), fat: num(macros[3]),
    allergens: options.allergens || [],
    slots: slots,
    base: base,
    min: num(options.min, Math.max(5, Math.round(base * 0.35))),
    max: num(options.max, Math.max(base + 5, Math.round(base * 2.5))),
    household: options.household || null,
    tags: options.tags || [],
    prepMin: options.prepMin == null ? 10 : num(options.prepMin),
    noCook: !!options.noCook,
    ingredients: options.ingredients || name,
    custom: false
  };
}

const FOODS = [
  makeFood("pollo", "Pechuga de pollo", "carne", "protein", "meat", [165, 31, 0, 3.6], { base: 150, slots: ["comida", "cena"], prepMin: 15, tags: ["pollo", "economico", "rapido"], household: { per: 150, label: "filete", plural: "filetes" } }),
  makeFood("pavo", "Pechuga de pavo", "carne", "protein", "meat", [135, 29, 0, 1.6], { base: 150, slots: ["comida", "cena"], prepMin: 15, tags: ["pavo", "economico"], household: { per: 150, label: "filete", plural: "filetes" } }),
  makeFood("ternera", "Ternera magra", "carne", "protein", "meat", [187, 26, 0, 8], { base: 140, slots: ["comida", "cena"], prepMin: 15, tags: ["carne-roja", "premium"] }),
  makeFood("cerdo", "Lomo de cerdo", "carne", "protein", "meat", [143, 21, 0, 6], { base: 150, slots: ["comida", "cena"], prepMin: 15, tags: ["cerdo", "economico"] }),
  makeFood("jamon", "Jamón serrano", "carne", "protein", "meat", [241, 31, 0.3, 12.5], { base: 60, slots: ["desayuno", "comida", "cena"], prepMin: 0, noCook: true, tags: ["cerdo", "curado"], household: { per: 30, label: "loncha", plural: "lonchas" } }),

  makeFood("huevo", "Huevo entero", "huevos-lacteos", "protein", "egg", [143, 13, 0.7, 9.5], { base: 120, slots: ["desayuno", "comida", "cena"], allergens: ["huevo"], prepMin: 8, tags: ["huevo", "economico"], household: { per: 50, label: "huevo", plural: "huevos" } }),
  makeFood("clara", "Clara de huevo", "huevos-lacteos", "protein", "egg", [52, 11, 0.7, 0.2], { base: 200, slots: ["desayuno", "comida", "cena"], allergens: ["huevo"], prepMin: 5, tags: ["huevo"] }),
  makeFood("yogur-griego", "Yogur griego natural", "huevos-lacteos", "protein", "dairy", [97, 9, 3.6, 5], { base: 200, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos", "rapido"], household: { per: 125, label: "vaso", plural: "vasos" } }),
  makeFood("yogur-natural", "Yogur natural", "huevos-lacteos", "protein", "dairy", [61, 3.5, 4.7, 3.3], { base: 200, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos", "economico"], household: { per: 125, label: "vaso", plural: "vasos" } }),
  makeFood("leche", "Leche semidesnatada", "huevos-lacteos", "protein", "dairy", [46, 3.2, 4.8, 1.6], { base: 250, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"], household: { per: 250, label: "vaso", plural: "vasos" } }),
  makeFood("queso-batido", "Queso fresco batido", "huevos-lacteos", "protein", "dairy", [60, 8, 4, 1], { base: 150, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("requeson", "Requesón", "huevos-lacteos", "protein", "dairy", [98, 11, 3.4, 4.3], { base: 100, slots: ["desayuno", "merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["lacteos"] }),
  makeFood("yogur-soja", "Yogur de soja natural", "huevos-lacteos", "protein", "plant", [60, 3.5, 5, 3], { base: 200, slots: ["desayuno", "merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["soja", "vegano"] }),
  makeFood("bebida-soja", "Bebida de soja sin azúcar", "huevos-lacteos", "protein", "plant", [33, 3.3, 0.5, 1.8], { base: 250, slots: ["desayuno", "merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["soja", "vegano"], household: { per: 250, label: "vaso", plural: "vasos" } }),
  makeFood("tofu", "Tofu firme", "legumbres", "protein", "plant", [144, 17, 3, 9], { base: 180, slots: ["comida", "cena"], allergens: ["soja"], prepMin: 10, tags: ["tofu", "soja", "vegano"] }),
  makeFood("tempeh", "Tempeh", "legumbres", "protein", "plant", [192, 20, 8, 11], { base: 150, slots: ["comida", "cena"], allergens: ["soja"], prepMin: 12, tags: ["soja", "vegano"] }),
  makeFood("seitan", "Seitán", "legumbres", "protein", "plant", [141, 25, 5, 2], { base: 150, slots: ["comida", "cena"], allergens: ["gluten"], prepMin: 10, tags: ["vegano"] }),
  makeFood("hummus", "Hummus", "legumbres", "protein", "plant", [166, 8, 14, 10], { base: 80, slots: ["comida", "merienda"], allergens: ["sesamo"], prepMin: 0, noCook: true, tags: ["legumbres", "vegano", "rapido"], household: { per: 40, label: "cucharada", plural: "cucharadas" } }),

  makeFood("salmon", "Salmón", "pescado", "protein", "fish", [208, 20, 0, 13], { base: 150, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 15, tags: ["pescado", "premium"] }),
  makeFood("atun", "Atún al natural", "pescado", "protein", "fish", [116, 26, 0, 1], { base: 120, slots: ["comida", "cena", "merienda"], allergens: ["pescado"], prepMin: 0, noCook: true, tags: ["pescado", "rapido", "economico"], household: { per: 60, label: "lata", plural: "latas" } }),
  makeFood("merluza", "Merluza", "pescado", "protein", "fish", [86, 17, 0, 1], { base: 180, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 15, tags: ["pescado", "economico"] }),
  makeFood("gambas", "Gambas", "pescado", "protein", "fish", [99, 24, 0.2, 0.3], { base: 150, slots: ["comida", "cena"], allergens: ["marisco"], prepMin: 10, tags: ["pescado", "premium"] }),
  makeFood("sardinas", "Sardinas en aceite escurridas", "pescado", "protein", "fish", [208, 25, 0, 11], { base: 120, slots: ["comida", "cena"], allergens: ["pescado"], prepMin: 0, noCook: true, tags: ["pescado", "economico"] }),

  makeFood("lentejas", "Lentejas cocidas", "legumbres", "protein", "plant", [116, 9, 20, 0.4], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "rapido", "vegano"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("garbanzos", "Garbanzos cocidos", "legumbres", "protein", "plant", [164, 9, 27, 2.6], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "vegano"] }),
  makeFood("alubias", "Alubias cocidas", "legumbres", "protein", "plant", [127, 8.7, 22.8, 0.5], { base: 200, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "economico", "vegano"] }),
  makeFood("edamame", "Edamame", "legumbres", "protein", "plant", [121, 12, 9, 5], { base: 150, slots: ["comida", "merienda"], allergens: ["soja"], prepMin: 5, tags: ["soja", "vegano"] }),
  makeFood("guisantes", "Guisantes", "legumbres", "protein", "plant", [81, 5, 14, 0.4], { base: 150, slots: ["comida", "cena"], prepMin: 5, noCook: true, tags: ["legumbres", "vegano", "economico"] }),

  makeFood("arroz", "Arroz blanco cocido", "cereales", "carb", "plant", [130, 2.7, 28, 0.3], { base: 200, slots: ["comida", "cena"], prepMin: 20, tags: ["arroz", "economico"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("arroz-integral", "Arroz integral cocido", "cereales", "carb", "plant", [111, 2.6, 23, 0.9], { base: 200, slots: ["comida", "cena"], prepMin: 25, tags: ["arroz"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("pasta", "Pasta cocida", "cereales", "carb", "plant", [158, 5.8, 31, 0.9], { base: 200, slots: ["comida", "cena"], allergens: ["gluten"], prepMin: 12, tags: ["pasta", "economico"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("pasta-sg", "Pasta sin gluten cocida", "cereales", "carb", "plant", [150, 4, 31, 0.8], { base: 200, slots: ["comida", "cena"], prepMin: 12, tags: ["pasta", "sin-gluten"], household: { per: 200, label: "plato", plural: "platos" } }),
  makeFood("patata", "Patata cocida", "cereales", "carb", "plant", [87, 2, 20, 0.1], { base: 250, slots: ["comida", "cena"], prepMin: 20, tags: ["patata", "economico"], household: { per: 150, label: "patata", plural: "patatas" } }),
  makeFood("boniato", "Boniato cocido", "cereales", "carb", "plant", [90, 2, 21, 0.2], { base: 220, slots: ["comida", "cena"], prepMin: 25, tags: ["boniato", "economico"] }),
  makeFood("pan", "Pan integral", "cereales", "carb", "plant", [252, 12, 43, 3.5], { base: 80, slots: ["desayuno", "merienda", "comida", "cena"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["pan"], household: { per: 40, label: "rebanada", plural: "rebanadas" } }),
  makeFood("pan-sg", "Pan sin gluten", "cereales", "carb", "plant", [250, 5, 50, 3], { base: 80, slots: ["desayuno", "merienda", "comida", "cena"], prepMin: 0, noCook: true, tags: ["pan", "sin-gluten"], household: { per: 40, label: "rebanada", plural: "rebanadas" } }),
  makeFood("avena", "Copos de avena", "cereales", "carb", "plant", [375, 13, 59, 7], { base: 60, slots: ["desayuno", "merienda"], allergens: ["gluten"], prepMin: 5, noCook: true, tags: ["avena"], household: { per: 30, label: "cucharada", plural: "cucharadas" } }),
  makeFood("avena-sg", "Avena sin gluten certificada", "cereales", "carb", "plant", [375, 13, 59, 7], { base: 60, slots: ["desayuno", "merienda"], prepMin: 5, noCook: true, tags: ["avena", "sin-gluten"], household: { per: 30, label: "cucharada", plural: "cucharadas" } }),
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
  makeFood("kiwi", "Kiwi", "frutas-verduras", "produce", "plant", [61, 1.1, 15, 0.5], { base: 150, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta"] }),
  makeFood("fresas", "Fresas", "frutas-verduras", "produce", "plant", [32, 0.7, 7.7, 0.3], { base: 150, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta"] }),
  makeFood("arandanos", "Arándanos", "frutas-verduras", "produce", "plant", [57, 0.7, 14, 0.3], { base: 100, slots: ["desayuno", "merienda"], prepMin: 0, noCook: true, tags: ["fruta", "premium"] }),
  makeFood("pepino", "Pepino", "frutas-verduras", "produce", "plant", [15, 0.7, 3.6, 0.1], { base: 150, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["verdura", "economico"] }),
  makeFood("champinones", "Champiñones", "frutas-verduras", "produce", "plant", [22, 3.1, 3.3, 0.3], { base: 150, slots: ["comida", "cena"], prepMin: 8, tags: ["verdura"] }),
  makeFood("aguacate", "Aguacate", "frutas-verduras", "fat", "plant", [160, 2, 9, 15], { base: 80, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["grasa"], household: { per: 80, label: "aguacate", plural: "aguacates" } }),

  makeFood("aceite", "Aceite de oliva virgen extra", "grasas", "fat", "plant", [884, 0, 0, 100], { base: 10, min: 3, max: 40, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["aceite"], household: { per: 5, label: "cucharadita", plural: "cucharaditas" } }),
  makeFood("almendras", "Almendras", "frutos-secos", "fat", "plant", [579, 21, 22, 50], { base: 25, slots: ALL_SLOTS, allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("nueces", "Nueces", "frutos-secos", "fat", "plant", [654, 15, 14, 65], { base: 25, slots: ALL_SLOTS, allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("cacahuetes", "Cacahuetes", "frutos-secos", "fat", "plant", [567, 26, 16, 49], { base: 25, slots: ALL_SLOTS, allergens: ["cacahuete"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("chia", "Semillas de chía", "grasas", "fat", "plant", [486, 17, 42, 31], { base: 15, max: 40, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("crema-cacahuete", "Crema de cacahuete", "grasas", "fat", "plant", [588, 25, 20, 50], { base: 20, max: 50, slots: ALL_SLOTS, allergens: ["cacahuete"], prepMin: 0, noCook: true, tags: ["frutos-secos"] }),
  makeFood("aceitunas", "Aceitunas", "frutas-verduras", "fat", "plant", [115, 0.8, 6, 11], { base: 40, max: 100, slots: ["comida", "cena"], prepMin: 0, noCook: true, tags: ["grasa", "economico"] }),
  makeFood("pipas", "Semillas de girasol", "grasas", "fat", "plant", [584, 21, 20, 51], { base: 20, slots: ALL_SLOTS, prepMin: 0, noCook: true, tags: ["semillas"] }),
  makeFood("tahini", "Tahini", "grasas", "fat", "plant", [595, 17, 21, 54], { base: 15, slots: ALL_SLOTS, allergens: ["sesamo"], prepMin: 0, noCook: true, tags: ["semillas"] })
];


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

function escapeHTML(value) {
  const apos = String.fromCharCode(39);
  return String(value == null ? "" : value)
    .split("&").join("&amp;")
    .split("<").join("&lt;")
    .split(">").join("&gt;")
    .split(String.fromCharCode(34)).join("&quot;")
    .split(apos).join("&#39;");
}

function norm(value) { return String(value == null ? "" : value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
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

function todayISO() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + month + "-" + day;
}

function displayDate(value) {
  if (!validDate(value)) return value || "";
  const date = new Date(value + "T12:00:00");
  try {
    const text = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" }).format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch (error) { return value; }
}

function weekdayMondayIndex(value) {
  if (!validDate(value)) return 0;
  const date = new Date(value + "T12:00:00");
  return (date.getDay() + 6) % 7;
}

function normalizeDay(value) { return DAYS[value] ? value : "rest"; }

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
  const tags = uniqueStrings(raw.tags).slice(0, 12);
  const min = clamp(num(raw.min, Math.round(base * 0.35)), 1, 2000);
  const max = clamp(num(raw.max, Math.round(base * 2.5)), min + 1, 2000);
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
    source: raw.source || "manual",
    custom: true
  };
}

function getNs(ctx) {
  if (!ctx) return createNutritionState();
  if (!ctx.state || typeof ctx.state !== "object") ctx.state = {};
  if (!ctx.state[NUTRI_KEY] || typeof ctx.state[NUTRI_KEY] !== "object") ctx.state[NUTRI_KEY] = createNutritionState();
  const ns = ctx.state[NUTRI_KEY];
  const defaults = createNutritionState();
  ns.prefs = Object.assign({}, defaults.prefs, ns.prefs || {});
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
  prefs.manualTargets = Object.assign({ kcal: 0, protein: 0, carbs: 0, fat: 0 }, prefs.manualTargets || {});
  prefs.supplements = asArray(prefs.supplements).map(function (entry) {
    if (typeof entry === "string") return { id: entry, name: SUPPLEMENT_BY_ID[entry] ? SUPPLEMENT_BY_ID[entry].name : "", enabled: true, dose: "", notes: "" };
    if (!entry || !entry.id) return null;
    const id = String(entry.id);
    const meta = SUPPLEMENT_BY_ID[id];
    return { id: id, name: String(entry.name || (meta ? meta.name : "")), enabled: entry.enabled !== false, dose: String(entry.dose || ""), notes: String(entry.notes || "") };
  }).filter(Boolean);
  ns.customFoods = asArray(ns.customFoods).map(normalizeCustomFood).filter(Boolean);
  if (!ns.log || typeof ns.log !== "object" || Array.isArray(ns.log)) ns.log = {};
  ns.ui = Object.assign({}, defaults.ui, ns.ui || {});
  if (VIEWS.indexOf(ns.ui.view) < 0) ns.ui.view = "today";
  if (typeof ns.onboarded !== "boolean") ns.onboarded = false;
  return ns;
}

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

function allFoods(ns) { return FOODS.concat(ns.customFoods); }
function findFood(ns, id) {
  const foods = allFoods(ns);
  for (let i = 0; i < foods.length; i += 1) if (foods[i].id === id) return foods[i];
  return null;
}

function dietAllows(food, diet) {
  if (!food) return false;
  if (diet === "vegan") return food.kind === "plant";
  if (diet === "vegetarian") return food.kind === "plant" || food.kind === "dairy" || food.kind === "egg";
  if (diet === "pescetariano") return food.kind === "plant" || food.kind === "dairy" || food.kind === "egg" || food.kind === "fish";
  return true;
}

function customAllergyTokens(prefs) {
  const text = norm(prefs.customAllergies);
  if (!text) return [];
  const tokens = text.split(",").concat(text.split(";")).map(function (t) { return t.trim(); }).filter(function (t) { return t.length >= 3; });
  return Array.from(new Set(tokens));
}

function customAllergenIds(prefs) {
  const ids = [];
  customAllergyTokens(prefs).forEach(function (token) {
    Object.keys(CUSTOM_TERM_MAP).forEach(function (term) {
      if (token.indexOf(term) >= 0 || term.indexOf(token) >= 0) {
        CUSTOM_TERM_MAP[term].forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
      }
    });
  });
  return ids;
}

function foodAllergenConflicts(food, prefs) {
  const known = prefs.allergens.concat(customAllergenIds(prefs));
  return (food.allergens || []).filter(function (id) { return known.indexOf(id) >= 0; });
}

function customAllergyMatch(food, prefs) {
  const tokens = customAllergyTokens(prefs);
  if (!tokens.length) return false;
  const text = norm([food.name, food.ingredients, (food.tags || []).join(" "), (food.allergens || []).join(" ")].join(" "));
  return tokens.some(function (token) { return text.indexOf(token) >= 0; });
}

function filterFoods(foods, prefs, profile) {
  return foods.filter(function (food) {
    if (!food || !GROUPS[food.group]) return false;
    if (prefs.availability.indexOf(food.group) < 0) return false;
    if (prefs.avoidFoodIds.indexOf(food.id) >= 0) return false;
    if ((food.tags || []).some(function (tag) { return prefs.avoidTags.indexOf(tag) >= 0; })) return false;
    if (!dietAllows(food, prefs.diet)) return false;
    if (foodAllergenConflicts(food, prefs).length) return false;
    if (customAllergyMatch(food, prefs)) return false;
    if (prefs.kitchen === "sin-cocina" && !food.noCook) return false;
    if (prefs.kitchen === "basica" && !food.noCook && food.prepMin > 10) return false;
    if (food.prepMin > prefs.cookingTime) return false;
    return true;
  });
}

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
  if ((day === "football" || day === "match" || day === "recovery") && (slot === "media-manana" || slot === "merienda")) {
    if (base.indexOf("carb") < 0) base.unshift("carb");
  }
  return base;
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

function chooseFood(pool, role, slot, prefs, date, variant, usedIds, dayUsed) {
  let candidates = pool.filter(function (food) { return food.role === role && food.slots.indexOf(slot) >= 0 && !usedIds.has(food.id) && (!dayUsed || !dayUsed.has(food.id)); });
  if (!candidates.length) candidates = pool.filter(function (food) { return food.role === role && !usedIds.has(food.id); });
  if (!candidates.length) return null;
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

function calibrate(items, targets, share, weight) {
  const roleTargets = {
    protein: targets.protein * share,
    carbs: targets.carbs * share,
    fat: targets.fat * share
  };
  const roleMacro = { protein: "protein", carb: "carbs", fat: "fat" };
  for (let iteration = 0; iteration < 4; iteration += 1) {
    ["protein", "carb", "fat"].forEach(function (role) {
      const roleItems = items.filter(function (item) { return item.food.role === role; });
      if (!roleItems.length) return;
      const macro = roleMacro[role];
      const others = items.filter(function (item) { return item.food.role !== role; }).reduce(function (sum, item) {
        return sum + item.food[macro] * item.grams / 100;
      }, 0);
      const want = Math.max(0, roleTargets[macro] - others);
      const current = roleItems.reduce(function (sum, item) { return sum + item.food[macro] * item.grams / 100; }, 0);
      if (current <= 0.01) return;
      const scale = clamp(want / current, 0.35, 3);
      roleItems.forEach(function (item) {
        item.grams = clamp(item.grams * scale, item.food.min, item.food.max);
      });
    });
  }
  items.forEach(function (item) { item.grams = roundPortion(item.food, item.grams); });
}

function alternativesFor(food, grams, role, pool, selectedIds, slot, prefs, date, variant) {
  const macro = role === "protein" ? "protein" : role === "carb" ? "carbs" : role === "fat" ? "fat" : "kcal";
  let candidates = pool.filter(function (candidate) {
    return candidate.role === role && candidate.id !== food.id && !selectedIds.has(candidate.id) && candidate.slots.indexOf(slot) >= 0;
  });
  if (candidates.length < 2) {
    candidates = candidates.concat(pool.filter(function (candidate) {
      return candidate.role === role && candidate.id !== food.id && !selectedIds.has(candidate.id) && candidate.slots.indexOf(slot) < 0;
    }));
  }
  const scored = candidates.map(function (candidate) {
    return { food: candidate, score: scoreFood(candidate, role, slot, prefs, date, variant) };
  }).sort(function (a, b) { return b.score - a.score; });
  const result = [];
  for (let i = 0; i < scored.length && result.length < 3; i += 1) {
    const candidate = scored[i].food;
    if (candidate[macro] <= 0 || food[macro] <= 0) continue;
    const equivalent = roundPortion(candidate, grams * food[macro] / candidate[macro]);
    result.push({ food: candidate, grams: equivalent });
  }
  return result;
}

function buildPlan(ns, profile, date, day, variants) {
  const prefs = ns.prefs;
  const targets = targetsFor(profile, prefs, day);
  const weight = clamp(num(profile && profile.weight, 70), 30, 250);
  const pool = filterFoods(allFoods(ns), prefs, profile);
  const mealSet = MEAL_SETS[prefs.mealsPerDay] || MEAL_SETS[4];
  const factor = clamp(weight / 75, 0.85, 1.2);
  const meals = [];
  const allTotals = zeroTotals();
  const dayUsed = new Set();
  mealSet.forEach(function (entry) {
    const slot = entry[0];
    const share = entry[1];
    const variant = Number(variants?.overall || 0) + Number(variants?.[slot] || 0);
    const usedIds = new Set();
    const items = [];
    rolesForSlot(slot, day).forEach(function (role) {
      const food = chooseFood(pool, role, slot, prefs, date, variant, usedIds, dayUsed);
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
    calibrate(items, targets, share, weight);
    items.forEach(function (item) {
      item.macros = itemMacros(item.food, item.grams);
      item.alternatives = alternativesFor(item.food, item.grams, item.food.role, pool, usedIds, slot, prefs, date, variant);
    });
    const totals = items.reduce(function (sum, item) { return addTotals(sum, item.macros); }, zeroTotals());
    addTotals(allTotals, totals);
    meals.push({ slot: slot, share: share, items: items, totals: totals, missing: false });
  });
  return {
    meals: meals,
    totals: allTotals,
    targets: targets,
    empty: pool.length === 0,
    date: date,
    day: day
  };
}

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
    targets: targets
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

export function nutritionSummary(ctx) {
  const ns = getNs(ctx);
  const date = ctx && validDate(ctx.date) ? ctx.date : todayISO();
  const day = normalizeDay(ctx && ctx.day);
  const profile = (ctx && ctx.state && ctx.state.profile) || {};
  return summaryForDate(ns, profile, date, day);
}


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
  "en:sulphur-dioxide-and-sulphites": "sulfitos"
};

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

async function lookupBarcode(barcode) {
  const fields = "code,product_name,product_name_es,brands,quantity,serving_size,nutriments,allergens_tags,ingredients_text_es,ingredients_text";
  const url = "https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(barcode) + ".json?fields=" + fields;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(function () { if (controller) controller.abort(); }, 12000);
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
    const raw = data.product;
    const n = raw.nutriments || {};
    const has = function (key) { return n[key] !== undefined && n[key] !== null && n[key] !== ""; };
    let kcal = has("energy-kcal_100g") ? num(n["energy-kcal_100g"]) : (has("energy_100g") ? num(n.energy_100g) / 4.184 : 0);
    const protein = has("proteins_100g") ? num(n.proteins_100g) : 0;
    const carbs = has("carbohydrates_100g") ? num(n.carbohydrates_100g) : 0;
    const fat = has("fat_100g") ? num(n.fat_100g) : 0;
    const complete = has("proteins_100g") && has("carbohydrates_100g") && has("fat_100g") && (has("energy-kcal_100g") || has("energy_100g"));
    const allergens = [];
    asArray(raw.allergens_tags).forEach(function (tag) {
      const mapped = OFF_ALLERGEN_MAP[String(tag).toLowerCase()];
      if (mapped && allergens.indexOf(mapped) < 0) allergens.push(mapped);
    });
    const meta = inferFoodMeta(kcal, protein, carbs, fat);
    return {
      status: "found",
      barcode: barcode,
      product: {
        barcode: barcode,
        name: String(raw.product_name_es || raw.product_name || "Producto sin nombre").slice(0, 120),
        brand: String(raw.brands || "").slice(0, 80),
        kcal: Math.max(0, kcal),
        protein: Math.max(0, protein),
        carbs: Math.max(0, carbs),
        fat: Math.max(0, fat),
        complete: complete,
        allergens: allergens,
        ingredients: String(raw.ingredients_text_es || raw.ingredients_text || "").slice(0, 400),
        group: meta.group,
        role: meta.role,
        kind: "unknown"
      }
    };
  } catch (error) {
    if (error && error.name === "AbortError") {
      return { status: "error", barcode: barcode, message: "La consulta tardó demasiado. Puedes añadir el producto a mano." };
    }
    return { status: "error", barcode: barcode, message: "No se pudo consultar Open Food Facts. Revisa tu conexión o añade el producto a mano." };
  } finally {
    clearTimeout(timer);
  }
}

export function mount(root, ctx) {
  if (!root || root.nodeType !== 1) throw new Error("mount(root, ctx) necesita un elemento raíz.");
  ctx = ctx || {};
  const esc = typeof ctx.esc === "function" ? ctx.esc : escapeHTML;
  if (!ctx.state || typeof ctx.state !== "object") ctx.state = {};
  const ns = getNs(ctx);
  const session = {};
  if (root.__nutriCleanup) root.__nutriCleanup();
  root.__nutriSession = session;
  let mounted = true;
  let barcodeRequest = 0;

  const ui = {
    view: ns.onboarded ? (VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today") : "onboarding",
    onboardStep: clamp(num(ns.ui.onboardStep, 0), 0, 2),
    onboardEditing: ns.onboarded,
    onboardError: "",
    returnView: VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today",
    draft: null,
    logDate: validDate(ctx.date) ? ctx.date : todayISO(),
    notice: null,
    barcode: { status: "idle", barcode: "", product: null, message: "" },
    foodQuery: "",
    foodGroup: ""
  };

  function profile() { return ctx.state.profile || {}; }
  function currentDate() { return validDate(ctx.date) ? ctx.date : todayISO(); }
  function currentDay() { return normalizeDay(ctx.day); }
  function currentSummary() { return summaryForDate(ns, profile(), currentDate(), currentDay()); }
  function currentPlan() { return buildPlan(ns, profile(), currentDate(), currentDay(), ns.variants?.[currentDate()]); }

  function persist() {
    try {
      if (typeof ctx.save === "function") {
        const result = ctx.save();
        if (result && typeof result.catch === "function") result.catch(function () {});
      }
    } catch (error) { /* el estado sigue en memoria */ }
  }

  function setNotice(type, text) { ui.notice = text ? { type: type, text: text } : null; }
  function announce(text) {
    const live = root.querySelector(".nutri-live");
    if (live) live.textContent = text || "";
  }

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
      diet: draft.diet,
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
          enabled: true,
          dose: previous.dose || "",
          notes: previous.notes || ""
        };
      })
    });
  }

  function evidenceLinks(keys) {
    return keys.map(function (key) {
      const item = EVIDENCE[key];
      if (!item) return "";
      return "<a href=\"" + item.url + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + esc(item.label) + "</a>";
    }).filter(Boolean).join(" · ");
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
      return "<label class=\"nutri-choice\" for=\"" + id + "\"><input id=\"" + id + "\" type=\"radio\" name=\"" + name + "\" value=\"" + key + "\"" + checked(value === key) + "><span><strong>" + esc(item.label) + "</strong>" + (item.detail ? "<small>" + esc(item.detail) + "</small>" : "") + "</span></label>";
    }).join("");
  }

  function checkCards(name, items, selectedValues, options) {
    const selectedList = asArray(selectedValues);
    const prefix = (options && options.idPrefix) || name;
    return items.map(function (item) {
      const id = prefix + "-" + item.id;
      return "<label class=\"nutri-choice nutri-choice-check\" for=\"" + id + "\"><input id=\"" + id + "\" type=\"checkbox\" name=\"" + name + "\" value=\"" + esc(item.id) + "\"" + checked(selectedList.indexOf(item.id) >= 0) + "><span><strong>" + esc(item.label) + "</strong>" + (item.detail ? "<small>" + esc(item.detail) + "</small>" : "") + "</span></label>";
    }).join("");
  }

  function slotChecks(name, selectedSlots, idPrefix) {
    return ALL_SLOTS.map(function (slot) {
      const id = (idPrefix || name) + "-slots-" + slot;
      return "<label class=\"nutri-inline-check\" for=\"" + id + "\"><input id=\"" + id + "\" type=\"checkbox\" name=\"" + name + "\" value=\"" + slot + "\"" + checked(asArray(selectedSlots).indexOf(slot) >= 0) + "> " + esc(SLOTS[slot].label) + "</label>";
    }).join("");
  }

  function allergenChecks(name, selectedAllergens, idPrefix) {
    return ALLERGENS.map(function (item) {
      const id = (idPrefix || name) + "-allergens-" + item.id;
      return "<label class=\"nutri-inline-check\" for=\"" + id + "\"><input id=\"" + id + "\" type=\"checkbox\" name=\"" + name + "\" value=\"" + item.id + "\"" + checked(asArray(selectedAllergens).indexOf(item.id) >= 0) + "> " + esc(item.label) + "</label>";
    }).join("");
  }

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
    const heading = options.heading || "Añadir alimento";
    const submit = options.submit || "Guardar alimento";
    const formName = mode === "barcode" ? "save-barcode" : "manual-food";
    return "<form class=\"nutri-form\" data-form=\"" + formName + "\" aria-labelledby=\"" + prefix + "-title\">" +
      "<h3 id=\"" + prefix + "-title\">" + esc(heading) + "</h3>" +
      (barcode ? "<input type=\"hidden\" name=\"barcode\" value=\"" + esc(barcode) + "\">" : "") +
      (options.source ? "<input type=\"hidden\" name=\"source\" value=\"" + esc(options.source) + "\">" : "") +
      "<div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-name\">Nombre<input id=\"" + prefix + "-name\" name=\"name\" type=\"text\" maxlength=\"120\" required value=\"" + esc(valueOf(v.name)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-brand\">Marca (opcional)<input id=\"" + prefix + "-brand\" name=\"brand\" type=\"text\" maxlength=\"80\" value=\"" + esc(valueOf(v.brand)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-group\">Grupo<select id=\"" + prefix + "-group\" name=\"group\">" + optionMap(GROUPS, group) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-role\">Papel en el plan<select id=\"" + prefix + "-role\" name=\"role\">" + optionMap({ protein: { label: "Proteína" }, carb: { label: "Hidratos" }, fat: { label: "Grasa" }, produce: { label: "Verdura o fruta" } }, role) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-kind\">Origen<select id=\"" + prefix + "-kind\" name=\"kind\">" + optionMap({ plant: { label: "Vegetal" }, dairy: { label: "Lácteo" }, egg: { label: "Huevo" }, meat: { label: "Carne" }, fish: { label: "Pescado" }, unknown: { label: "No estoy seguro" } }, kind) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-base\">Ración habitual (g)<input id=\"" + prefix + "-base\" name=\"base\" type=\"number\" inputmode=\"decimal\" min=\"10\" max=\"500\" step=\"5\" value=\"" + esc(valueOf(v.base || 100)) + "\"></label>" +
      "</div>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Macros por 100 g</legend><p class=\"muted\">No por ración. Si el envase da valores por ración, conviértelos antes.</p><div class=\"nutri-grid4\">" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-kcal\">Energía (kcal)<input id=\"" + prefix + "-kcal\" name=\"kcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"900\" step=\"0.1\" required value=\"" + esc(valueOf(v.kcal || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-protein\">Proteína (g)<input id=\"" + prefix + "-protein\" name=\"protein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required value=\"" + esc(valueOf(v.protein || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-carbs\">Hidratos (g)<input id=\"" + prefix + "-carbs\" name=\"carbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required value=\"" + esc(valueOf(v.carbs || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-fat\">Grasa (g)<input id=\"" + prefix + "-fat\" name=\"fat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required value=\"" + esc(valueOf(v.fat || 0)) + "\"></label>" +
      "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Preparación</legend><div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-prep\">Tiempo (min)<input id=\"" + prefix + "-prep\" name=\"prepMin\" type=\"number\" min=\"0\" max=\"240\" step=\"1\" value=\"" + esc(valueOf(v.prepMin == null ? 10 : v.prepMin)) + "\"></label>" +
      "<label class=\"nutri-inline-check\" for=\"" + prefix + "-nocook\"><input id=\"" + prefix + "-nocook\" name=\"noCook\" type=\"checkbox\"" + checked(!!v.noCook) + "> Se puede comer sin cocinar</label>" +
      "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Comidas en las que encaja</legend><div class=\"nutri-check-row\">" + slotChecks("slots", slots, prefix) + "</div></fieldset>" +
      "<details class=\"nutri-folds nutri-folds-inner\"><summary>Alérgenos e ingredientes</summary><p class=\"nutri-source-note\">Si eliges lácteo, huevo o pescado como origen, se añade su alérgeno habitual. Revisa siempre la etiqueta.</p><div class=\"nutri-check-row\">" + allergenChecks("allergens", allergens, prefix) + "</div>" +
      "<label class=\"nutri-field\" for=\"" + prefix + "-notes\">Ingredientes o notas<textarea id=\"" + prefix + "-notes\" name=\"notes\" rows=\"2\" maxlength=\"400\">" + esc(valueOf(v.notes)) + "</textarea></label></details>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p>" +
      "<button class=\"btn\" type=\"submit\">" + esc(submit) + "</button>" +
      "</form>";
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

  function dietLabel(food) {
    if (food.kind === "plant") return "Vegano";
    if (food.kind === "dairy" || food.kind === "egg") return "Vegetariano";
    if (food.kind === "fish") return "Pescetariano";
    if (food.kind === "meat") return "Omnívoro";
    return "Revisar origen";
  }

  function roleLabel(role) {
    return role === "protein" ? "Proteína" : role === "carb" ? "Hidratos" : role === "fat" ? "Grasa" : "Verdura o fruta";
  }

  function allergenNames(ids) {
    return asArray(ids).map(function (id) {
      const item = ALLERGENS.filter(function (a) { return a.id === id; })[0];
      return item ? item.label : id;
    });
  }

  function renderFoodCard(food, isCustom) {
    const conflicts = foodAllergenConflicts(food, ns.prefs);
    const avoided = ns.prefs.avoidFoodIds.indexOf(food.id) >= 0;
    const search = norm([food.name, food.brand, (food.tags || []).join(" "), GROUP_LABEL(food.group), allergenNames(food.allergens).join(" ")].join(" "));
    const allergenText = allergenNames(food.allergens);
    return "<article class=\"card nutri-food" + (conflicts.length ? " nutri-food-unsafe" : "") + (avoided ? " is-avoided" : "") + "\" data-food-item data-group=\"" + esc(food.group) + "\" data-custom=\"" + (isCustom ? "true" : "false") + "\" data-search=\"" + esc(search) + "\">" +
      "<div class=\"nutri-food-head\"><div><h3>" + esc(food.name) + "</h3>" + (food.brand ? "<p class=\"muted\">" + esc(food.brand) + "</p>" : "") + "</div><span class=\"nutri-badge\">" + esc(GROUP_LABEL(food.group)) + "</span></div>" +
      "<p class=\"nutri-food-macros\"><strong>" + fmt(food.kcal) + " kcal</strong> por 100 g<span>P " + fmt1(food.protein) + " g · H " + fmt1(food.carbs) + " g · G " + fmt1(food.fat) + " g</span></p>" +
      "<div class=\"nutri-badges\"><span class=\"nutri-badge nutri-badge-soft\">" + esc(roleLabel(food.role)) + "</span><span class=\"nutri-badge nutri-badge-soft\">" + esc(dietLabel(food)) + "</span>" + (food.source === "openfoodfacts" ? "<span class=\"nutri-badge nutri-badge-soft\">Open Food Facts</span>" : "") + (isCustom ? "<span class=\"nutri-badge nutri-badge-soft\">Mío</span>" : "") + "</div>" +
      (allergenText.length ? "<p class=\"nutri-food-allergens\">Contiene: " + esc(allergenText.join(", ")) + "</p>" : "") +
      (conflicts.length ? "<p class=\"nutri-alert-inline\">No apto para tus alérgenos seleccionados: " + esc(allergenNames(conflicts).join(", ")) + ". No se usará en las sugerencias.</p>" : "") +
      (avoided ? "<p class=\"nutri-muted-inline\">Lo has marcado para evitar. No aparecerá en las propuestas.</p>" : "") +
      "<div class=\"nutri-food-actions\"><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"toggle-avoid\" data-food-id=\"" + esc(food.id) + "\">" + (avoided ? "Volver a permitir" : "Evitar en propuestas") + "</button>" + (isCustom ? "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"delete-custom\" data-food-id=\"" + esc(food.id) + "\">Eliminar</button>" : "") + "</div>" +
      "</article>";
  }

  function GROUP_LABEL(group) { return GROUPS[group] ? GROUPS[group].label : group; }

  function renderToday() {
    const plan = currentPlan();
    const summary = currentSummary();
    const day = DAYS[currentDay()] || DAYS.rest;
    if (!plan.meals.some(function (meal) { return meal.items.length; })) {
      return "<section class=\"nutri-view\" aria-labelledby=\"nutri-today-title\"><div class=\"card nutri-empty\"><p class=\"eyebrow\">Hoy</p><h2 id=\"nutri-today-title\">No hay suficientes alimentos disponibles</h2><p>Revisa tu disponibilidad, dieta, alérgenos o alimentos evitados. Necesitas al menos una fuente de proteína y otra de hidratos para generar propuestas.</p><button class=\"btn\" type=\"button\" data-action=\"edit-prefs\">Revisar preferencias</button></div></section>";
    }
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-today-title\">" +
      "<div class=\"nutri-day-guide\"><p class=\"eyebrow\">" + esc(day.label) + "</p><p>" + esc(day.guide) + "</p><p class=\"muted\">Hidrátate según sed, calor y sudoración. Las cantidades son orientativas y no sustituyen una pauta individual.</p></div>" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Resumen real</p><h2 id=\"nutri-today-title\">Hoy</h2></div><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"log\">Registrar lo que comas</button></div>" +
      summaryHTML(summary) +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Propuesta orientativa</p><h2>Comidas de hoy</h2></div><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"plan-variant\">Otra propuesta</button></div>" +
      "<div class=\"nutri-meals\">" + plan.meals.map(function (meal, index) { return renderMealCard(meal, index); }).join("") + "</div>" +
      renderPlanTotal(plan) +
      "<div class=\"card nutri-note\"><h3>Antes de empezar</h3><ul><li>Las cantidades son aproximadas: ajusta a hambre, horario y entrenamiento.</li><li>No estrenes alimentos ni suplementos el día de partido.</li><li>Si tienes una alergia grave, revisa cada etiqueta y sigue tu plan médico.</li></ul></div>" +
      "</section>";
  }

  function renderMealCard(meal, index) {
    const slot = SLOTS[meal.slot] || { label: meal.slot };
    const total = meal.totals || zeroTotals();
    return "<article class=\"card nutri-meal\" aria-labelledby=\"meal-title-" + index + "\">" +
      "<div class=\"nutri-meal-head\"><div><p class=\"eyebrow\">" + esc(slot.label) + "</p><h3 id=\"meal-title-" + index + "\">" + esc(slot.label) + "</h3><p class=\"muted\">≈ " + Math.round(meal.share * 100) + "% de tus objetivos</p></div><p class=\"nutri-meal-kcal\">" + fmt(total.kcal) + " kcal</p></div>" +
      (meal.items.length ? "<ul class=\"nutri-plan-items\">" + meal.items.map(function (item, itemIndex) {
        const macros = item.macros || itemMacros(item.food, item.grams);
        return "<li class=\"nutri-plan-item\"><div class=\"nutri-plan-food\"><strong>" + esc(item.food.name) + "</strong><span>" + fmt(item.grams) + " g" + (householdLabel(item.food, item.grams) ? " · " + esc(householdLabel(item.food, item.grams)) : "") + "</span></div>" +
          "<p class=\"nutri-plan-macros\">" + fmt(macros.kcal) + " kcal · P " + fmt1(macros.protein) + " g · H " + fmt1(macros.carbs) + " g · G " + fmt1(macros.fat) + " g</p>" +
          (item.alternatives && item.alternatives.length ? "<p class=\"nutri-plan-alts\"><span class=\"muted\">Cambios equivalentes:</span> " + item.alternatives.map(function (alt) { return fmt(alt.grams) + " g de " + esc(alt.food.name); }).join(" · ") + "</p>" : "") +
          "<button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"add-plan-item\" data-meal-index=\"" + index + "\" data-item-index=\"" + itemIndex + "\" aria-label=\"Añadir " + esc(item.food.name) + " al registro\">Añadir</button></li>";
      }).join("") + "</ul>" : "<p class=\"nutri-empty-inline\">No hay una combinación disponible para esta comida con tus filtros actuales.</p>") +
      "<div class=\"nutri-meal-foot\"><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"meal-variant\" data-slot=\"" + esc(meal.slot) + "\">Cambiar plato</button><p class=\"muted\">P " + fmt1(total.protein) + " g · H " + fmt1(total.carbs) + " g · G " + fmt1(total.fat) + " g</p>" + (meal.items.length ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"add-meal\" data-meal-index=\"" + index + "\">Añadir este menú</button>" : "") + "</div>" +
      "</article>";
  }

  function renderPlanTotal(plan) {
    const totals = plan.totals || zeroTotals();
    const target = plan.targets || zeroTotals();
    const pct = target.kcal > 0 ? Math.round(totals.kcal / target.kcal * 100) : 0;
    const difference = Math.round(totals.kcal - target.kcal);
    return "<div class=\"card nutri-plan-total\"><div><p class=\"eyebrow\">Propuesta completa</p><p class=\"nutri-plan-total-value\">" + fmt(totals.kcal) + " kcal <span class=\"muted\">de " + fmt(target.kcal) + " kcal (" + pct + "%)</span></p></div>" +
      "<p class=\"muted\">P " + fmt1(totals.protein) + " g · H " + fmt1(totals.carbs) + " g · G " + fmt1(totals.fat) + " g</p>" +
      "<p class=\"muted\">" + (Math.abs(difference) > Math.max(150, target.kcal * 0.12) ? "La propuesta se queda " + (difference < 0 ? "por debajo" : "por encima") + " del objetivo. Ajusta las raciones o usa los cambios sugeridos." : "La propuesta se acerca a tus objetivos. Ajusta según hambre y entrenamiento.") + "</p></div>";
  }

  function summaryHTML(summary) {
    return "<div class=\"grid nutri-summary\">" +
      statCard("Calorías", summary.kcal, summary.targets.kcal, "kcal") +
      statCard("Proteína", summary.protein, summary.targets.protein, "g") +
      statCard("Hidratos", summary.carbs, summary.targets.carbs, "g") +
      statCard("Grasa", summary.fat, summary.targets.fat, "g") +
      "</div>";
  }

  function statCard(label, value, target, unit) {
    const pct = target > 0 ? clamp(value / target * 100, 0, 100) : 0;
    const diff = Math.round(value - target);
    const diffText = target <= 0 ? "Sin objetivo" : diff < 0 ? "Faltan " + fmt(Math.abs(diff)) + " " + unit : diff === 0 ? "En objetivo" : fmt(diff) + " " + unit + " por encima";
    return "<div class=\"card nutri-stat\"><p class=\"eyebrow\">" + esc(label) + "</p><p class=\"nutri-stat-value\">" + fmt(value) + "<span> / " + fmt(target) + " " + unit + "</span></p><div class=\"nutri-bar\" role=\"progressbar\" aria-valuemin=\"0\" aria-valuemax=\"" + Math.max(value, target) + "\" aria-valuenow=\"" + value + "\" aria-label=\"" + esc(label) + ": " + fmt(value) + " de " + fmt(target) + " " + unit + "\"><span style=\"width:" + pct + "%\"></span></div><p class=\"muted\">" + esc(diffText) + "</p></div>";
  }

  function renderLog() {
    const date = validDate(ui.logDate) ? ui.logDate : currentDate();
    const day = dayForDate(ctx, ns, date);
    const summary = summaryForDate(ns, profile(), date, day);
    const entries = asArray(ns.log[date]);
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-log-title\">" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Registro real</p><h2 id=\"nutri-log-title\">Lo que has comido</h2><p class=\"muted\">Se suma todo lo que añadas. Puedes editar gramos, cambiar la comida o eliminar cada entrada.</p></div>" +
      "<label class=\"nutri-field nutri-date-field\" for=\"nutri-log-date\">Fecha<input id=\"nutri-log-date\" type=\"date\" value=\"" + esc(date) + "\" data-action=\"log-date\" data-focus=\"log-date\"></label></div>" +
      (date !== currentDate() ? "<p class=\"nutri-callout nutri-callout-soft\">Estás viendo otra fecha. Los objetivos se estiman con tu calendario de entrenamiento.</p>" : "") +
      summaryHTML(summary) +
      "<form class=\"card nutri-form nutri-log-form\" data-form=\"log-add\"><h3>Añadir al registro: " + esc(displayDate(date)) + "</h3><div class=\"nutri-grid3\">" +
      "<label class=\"nutri-field\" for=\"nutri-log-food\">Alimento<select id=\"nutri-log-food\" name=\"foodId\" data-focus=\"log-food\">" + foodOptionsHTML("") + "</select></label>" +
      "<label class=\"nutri-field\" for=\"nutri-log-grams\">Cantidad (g)<input id=\"nutri-log-grams\" name=\"grams\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"3000\" step=\"1\" value=\"100\" data-focus=\"log-grams-new\"></label>" +
      "<label class=\"nutri-field\" for=\"nutri-log-meal\">Comida<select id=\"nutri-log-meal\" name=\"meal\">" + slotOptionsHTML("comida") + "</select></label>" +
      "</div><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Añadir al registro</button></form>" +
      renderLogEntries(entries, date) +
      "</section>";
  }

  function renderLogEntries(entries, date) {
    if (!entries.length) {
      return "<div class=\"card nutri-empty\"><h3>El registro está vacío</h3><p>Añade alimentos arriba o vuelve a la propuesta del día para registrar una comida completa.</p><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"today\">Ver propuesta</button></div>";
    }
    const groups = ALL_SLOTS.map(function (slot) {
      const rows = entries.map(function (entry, index) { return { entry: entry, index: index }; }).filter(function (row) { return (row.entry.meal || "comida") === slot; });
      if (!rows.length) return "";
      return "<div class=\"card nutri-log-group\"><h3>" + esc(SLOTS[slot].label) + "</h3><ul class=\"nutri-log-list\">" + rows.map(function (row) { return renderLogRow(row.entry, row.index, date, slot); }).join("") + "</ul></div>";
    }).join("");
    return "<div class=\"nutri-log-groups\">" + (groups || "<p class=\"muted\">Hay entradas sin comida asignada.</p>") + "</div>";
  }

  function renderLogRow(entry, index, date, slot) {
    const macros = entryMacros(entry);
    const meal = entry.meal || slot || "comida";
    return "<li class=\"nutri-log-row\"><div class=\"nutri-log-name\"><strong>" + esc(entry.name || "Alimento") + "</strong><span class=\"muted\">" + fmt(macros.kcal) + " kcal · P " + fmt1(macros.protein) + " · H " + fmt1(macros.carbs) + " · G " + fmt1(macros.fat) + "</span></div>" +
      "<label class=\"nutri-field nutri-log-grams\" for=\"log-grams-" + index + "\">Gramos<input id=\"log-grams-" + index + "\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"3000\" step=\"1\" value=\"" + esc(valueOf(entry.grams)) + "\" data-action=\"log-grams\" data-date=\"" + esc(date) + "\" data-index=\"" + index + "\" data-focus=\"log-grams-" + index + "\"></label>" +
      "<label class=\"nutri-field nutri-log-meal\" for=\"log-meal-" + index + "\">Comida<select id=\"log-meal-" + index + "\" data-action=\"log-meal\" data-date=\"" + esc(date) + "\" data-index=\"" + index + "\" data-focus=\"log-meal-" + index + "\">" + slotOptionsHTML(meal) + "</select></label>" +
      "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"log-delete\" data-date=\"" + esc(date) + "\" data-index=\"" + index + "\" aria-label=\"Eliminar " + esc(entry.name || "alimento") + " del registro\">Eliminar</button></li>";
  }

  function slotOptionsHTML(value) {
    return ALL_SLOTS.map(function (slot) { return "<option value=\"" + slot + "\"" + selected(value, slot) + ">" + esc(SLOTS[slot].label) + "</option>"; }).join("");
  }

  function foodOptionsHTML(selectedId) {
    const foods = allFoods(ns).slice().sort(function (a, b) { return a.name.localeCompare(b.name, "es"); });
    return Object.keys(GROUPS).map(function (group) {
      const list = foods.filter(function (food) { return food.group === group; });
      if (!list.length) return "";
      return "<optgroup label=\"" + esc(GROUPS[group].label) + "\">" + list.map(function (food) {
        return "<option value=\"" + esc(food.id) + "\"" + selected(selectedId, food.id) + ">" + esc(food.name) + " — " + fmt(food.kcal) + " kcal/100 g</option>";
      }).join("") + "</optgroup>";
    }).join("");
  }

  function renderFoods() {
    const custom = ns.customFoods;
    const catalog = FOODS.slice().sort(function (a, b) { const ga = Object.keys(GROUPS).indexOf(a.group); const gb = Object.keys(GROUPS).indexOf(b.group); return ga === gb ? a.name.localeCompare(b.name, "es") : ga - gb; });
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-foods-title\">" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Despensa</p><h2 id=\"nutri-foods-title\">Alimentos y etiquetas</h2><p class=\"muted\">El catálogo es orientativo. Revisa siempre el envase y las etiquetas del producto que compres.</p></div></div>" +
      "<div class=\"card\"><h3>Código de barras</h3><p class=\"muted\">Consulta Open Food Facts. Si el producto no aparece o faltan datos, puedes completarlo a mano con la etiqueta.</p><form data-form=\"barcode-search\"><label class=\"nutri-field\" for=\"nutri-barcode\">Código de barras (8–14 dígitos)<input id=\"nutri-barcode\" name=\"barcode\" type=\"text\" inputmode=\"numeric\" autocomplete=\"off\" value=\"" + esc(ui.barcode.barcode || "") + "\" maxlength=\"14\" data-focus=\"barcode\"></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Buscar producto</button></form>" + renderBarcodeStatus() + "</div>" +
      "<details class=\"card nutri-folds\"><summary>Añadir un alimento a mano</summary>" + renderFoodForm({ mode: "manual", prefix: "man", heading: "Nuevo alimento", submit: "Guardar en mis alimentos", source: "manual" }) + "</details>" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Mis alimentos</p><h3>Personalizados</h3></div><span class=\"nutri-badge\">" + custom.length + "</span></div>" +
      (custom.length ? "<div class=\"nutri-food-grid\">" + custom.map(function (food) { return renderFoodCard(food, true); }).join("") + "</div>" : "<p class=\"muted\">Todavía no has añadido alimentos. Los productos de código de barras y los manuales aparecerán aquí.</p>") +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Catálogo base</p><h3>Alimentos de referencia</h3></div><span class=\"nutri-badge\" data-food-count aria-live=\"polite\">" + catalog.length + " alimentos</span></div>" +
      "<div class=\"nutri-food-tools\"><label class=\"nutri-field\" for=\"nutri-food-search\">Buscar<input id=\"nutri-food-search\" type=\"search\" placeholder=\"pollo, avena, tofu…\" value=\"" + esc(ui.foodQuery) + "\" data-action=\"food-search\" data-focus=\"food-search\"></label><label class=\"nutri-field\" for=\"nutri-food-group\">Grupo<select id=\"nutri-food-group\" data-action=\"food-group\" data-focus=\"food-group\"><option value=\"\">Todos</option>" + Object.keys(GROUPS).map(function (group) { return "<option value=\"" + group + "\"" + selected(ui.foodGroup, group) + ">" + esc(GROUPS[group].label) + "</option>"; }).join("") + "</select></label></div>" +
      "<div class=\"nutri-food-grid\">" + catalog.map(function (food) { return renderFoodCard(food, false); }).join("") + "</div>" +
      "<p class=\"nutri-source-note\">Fuentes de alérgenos: " + evidenceLinks(["aesan", "efsa"]) + ". Datos de productos: " + evidenceLinks(["off"]) + ". Revisa siempre el etiquetado físico.</p>" +
      "</section>";
  }

  function renderBarcodeStatus() {
    const b = ui.barcode;
    if (b.status === "loading") return "<p class=\"nutri-loading\" role=\"status\">Consultando Open Food Facts…</p>";
    if (b.status === "found" && b.product) {
      const p = b.product;
      return "<div class=\"nutri-product\"><h3>" + esc(p.name) + "</h3><p class=\"muted\">" + esc(p.brand || "Sin marca") + " · " + esc(p.barcode) + "</p><p class=\"nutri-food-macros\"><strong>" + fmt(p.kcal) + " kcal</strong> por 100 g<span>P " + fmt1(p.protein) + " g · H " + fmt1(p.carbs) + " g · G " + fmt1(p.fat) + " g</span></p>" + (p.complete ? "" : "<p class=\"nutri-alert-inline\">Faltan datos en la ficha de Open Food Facts. Completa las casillas con el envase antes de guardar.</p>") + "<p class=\"nutri-warning\">Datos colaborativos: pueden estar incompletos o desactualizados. Verifica el envase y los alérgenos.</p>" + renderFoodForm({ mode: "barcode", prefix: "bc", barcode: p.barcode, heading: "Guardar producto en mis alimentos", submit: "Guardar producto", source: "openfoodfacts", values: { name: p.name, brand: p.brand, group: p.group, role: p.role, kind: p.kind, base: 100, kcal: Math.round(p.kcal * 10) / 10, protein: Math.round(p.protein * 10) / 10, carbs: Math.round(p.carbs * 10) / 10, fat: Math.round(p.fat * 10) / 10, allergens: p.allergens, slots: defaultSlotsForRole(p.role), prepMin: 0, noCook: true, notes: p.ingredients } }) + "</div>";
    }
    if (b.status === "notfound") {
      return "<div class=\"nutri-callout\"><strong>Producto no encontrado</strong><p>No está en Open Food Facts con ese código. Puedes añadirlo a mano copiando los valores del envase.</p></div>" + renderFoodForm({ mode: "barcode", prefix: "bc", barcode: b.barcode, heading: "Completar producto a mano", submit: "Guardar producto", source: "manual", values: { group: "otros", role: "protein", kind: "unknown", base: 100, prepMin: 10, notes: "" } });
    }
    if (b.status === "error") {
      return "<div class=\"nutri-callout nutri-callout-warning\"><strong>No se pudo consultar</strong><p>" + esc(b.message) + "</p></div>" + renderFoodForm({ mode: "barcode", prefix: "bc", barcode: b.barcode, heading: "Añadir producto a mano", submit: "Guardar producto", source: "manual", values: { group: "otros", role: "protein", kind: "unknown", base: 100, prepMin: 10, notes: "" } });
    }
    return "";
  }

  function renderTargets() {
    const prefs = ns.prefs;
    const current = targetsFor(profile(), prefs, currentDay());
    const manual = prefs.manualTargets || {};
    const weightValue = hasProfileWeight(ctx) ? profileWeight(ctx) : "";
    const low = current.kcal > 0 && current.kcal < 1400;
    const high = current.kcal > 4500;
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-targets-title\">" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Objetivos</p><h2 id=\"nutri-targets-title\">Macros según tu carga</h2><p class=\"muted\">Los valores se calculan con tu peso y el tipo de día. Son orientativos, no una prescripción.</p></div></div>" +
      (!hasProfileWeight(ctx) ? "<p class=\"nutri-callout nutri-callout-warning\">Añade tu peso para ajustar los objetivos. Mientras tanto se usa una referencia de 70 kg.</p>" : "") +
      "<form class=\"card nutri-form\" data-form=\"targets\"><div class=\"nutri-grid3\">" +
      "<label class=\"nutri-field\" for=\"nutri-weight\">Peso (kg)<input id=\"nutri-weight\" name=\"weight\" type=\"number\" inputmode=\"decimal\" min=\"30\" max=\"250\" step=\"0.1\" value=\"" + esc(valueOf(weightValue)) + "\" required></label>" +
      "<label class=\"nutri-field\" for=\"nutri-goal\">Objetivo<select id=\"nutri-goal\" name=\"goal\">" + optionMap(GOALS, prefs.goal) + "</select></label>" +
      "<fieldset class=\"nutri-fieldset nutri-fieldset-inline\"><legend>Modo</legend><label class=\"nutri-inline-check\"><input type=\"radio\" name=\"targetMode\" value=\"auto\"" + checked(prefs.targetMode !== "manual") + " data-action=\"target-mode\"> Automático</label><label class=\"nutri-inline-check\"><input type=\"radio\" name=\"targetMode\" value=\"manual\"" + checked(prefs.targetMode === "manual") + " data-action=\"target-mode\"> Manual</label></fieldset>" +
      "</div><div class=\"nutri-grid4 nutri-manual-targets" + (prefs.targetMode === "manual" ? "" : " is-hidden") + "\"><label class=\"nutri-field\" for=\"nutri-target-kcal\">kcal<input id=\"nutri-target-kcal\" name=\"targetKcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"8000\" step=\"10\" value=\"" + esc(valueOf(manual.kcal || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-protein\">Proteína (g)<input id=\"nutri-target-protein\" name=\"targetProtein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"400\" step=\"1\" value=\"" + esc(valueOf(manual.protein || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-carbs\">Hidratos (g)<input id=\"nutri-target-carbs\" name=\"targetCarbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"1\" value=\"" + esc(valueOf(manual.carbs || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-fat\">Grasa (g)<input id=\"nutri-target-fat\" name=\"targetFat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"300\" step=\"1\" value=\"" + esc(valueOf(manual.fat || "")) + "\"></label></div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Guardar objetivos</button></form>" +
      (low || high ? "<p class=\"nutri-callout nutri-callout-warning\">El objetivo calculado queda " + (low ? "por debajo de 1.400 kcal" : "por encima de 4.500 kcal") + ". Revisa el peso, el objetivo y consulta con un profesional de nutrición.</p>" : "") +
      "<div class=\"card\"><h3>Objetivos por tipo de día</h3><p class=\"muted\">La carga y el tipo de sesión cambian los hidratos. La proteína se mantiene relativamente estable.</p><div class=\"nutri-table-wrap\"><table class=\"nutri-table\"><caption class=\"nutri-sr\">Objetivos de macros por tipo de día</caption><thead><tr><th scope=\"col\">Día</th><th scope=\"col\">kcal</th><th scope=\"col\">Proteína</th><th scope=\"col\">Hidratos</th><th scope=\"col\">Grasa</th></tr></thead><tbody>" + Object.keys(DAYS).map(function (day) { const t = targetsFor(profile(), prefs, day); return "<tr" + (day === currentDay() ? " class=\"is-current-day\"" : "") + "><th scope=\"row\">" + esc(DAYS[day].label) + "</th><td>" + fmt(t.kcal) + "</td><td>" + fmt(t.protein) + " g</td><td>" + fmt(t.carbs) + " g</td><td>" + fmt(t.fat) + " g</td></tr>"; }).join("") + "</tbody></table></div></div>" +
      "<details class=\"card nutri-folds\"><summary>Cómo se calculan</summary><p>Proteína aproximada de 1,5–1,8 g/kg, grasa de 0,8–1,0 g/kg e hidratos de 3–7 g/kg según la carga del día. El objetivo de composición ajusta hidratos y grasa de forma moderada. Las kcal se calculan a partir de los macros.</p><p>Referencias: " + evidenceLinks(["acsm", "protein", "who"]) + ".</p></details>" +
      "<p class=\"nutri-source-note\">Si tienes una condición médica, trastorno alimentario, embarazo o tomas medicación, busca asesoramiento individual.</p>" +
      "</section>";
  }

  function renderSupplements() {
    const selected = ns.prefs.supplements;
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-supp-title\">" +
      "<div class=\"nutri-section-head\"><div><p class=\"eyebrow\">Suplementos</p><h2 id=\"nutri-supp-title\">Lo que decides tomar</h2><p class=\"muted\">No son obligatorios ni sustituyen la dieta. Esta sección sirve para ordenar y revisar, no para prescribir.</p></div></div>" +
      "<p class=\"nutri-callout nutri-callout-warning\"><strong>Seguridad:</strong> consulta si tomas medicación, tienes una condición médica, estás embarazada o eres menor. Evita dosis altas sin control. Los productos pueden contener sustancias no declaradas o estar contaminados; busca sellos de análisis independiente.</p>" +
      "<div class=\"nutri-section-head\"><h3>Mis suplementos</h3><span class=\"nutri-badge\">" + selected.length + "</span></div>" +
      (selected.length ? "<div class=\"nutri-supp-list\">" + selected.map(function (entry) {
        const meta = SUPPLEMENT_BY_ID[entry.id] || { name: entry.name || "Suplemento personalizado", short: "", dose: "", caution: "", evidence: "" };
        return "<article class=\"card nutri-supp\"><div class=\"nutri-supp-head\"><div><h3>" + esc(entry.name || meta.name) + "</h3><p class=\"muted\">" + esc(meta.short || "Registro personal") + "</p></div><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"supplement-toggle\" data-sup-id=\"" + esc(entry.id) + "\">" + (entry.enabled ? "Pausar" : "Activar") + "</button></div>" +
          (meta.caution ? "<p class=\"nutri-warning\">" + esc(meta.caution) + "</p>" : "") +
          "<div class=\"nutri-grid2\"><label class=\"nutri-field\">Dosis o pauta<input type=\"text\" maxlength=\"120\" value=\"" + esc(entry.dose) + "\" placeholder=\"" + esc(meta.dose || "Según etiqueta") + "\" data-action=\"supplement-dose\" data-sup-id=\"" + esc(entry.id) + "\"></label><label class=\"nutri-field\">Notas<input type=\"text\" maxlength=\"240\" value=\"" + esc(entry.notes) + "\" placeholder=\"Cuándo, por qué, cómo lo toleras\" data-action=\"supplement-notes\" data-sup-id=\"" + esc(entry.id) + "\"></label></div>" +
          "<div class=\"nutri-supp-foot\">" + (meta.evidence ? "<span class=\"muted\">" + evidenceLinks([meta.evidence]) + "</span>" : "<span class=\"muted\">Sin ficha de evidencia asociada.</span>") + "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"supplement-remove\" data-sup-id=\"" + esc(entry.id) + "\">Quitar</button></div></article>";
      }).join("") + "</div>" : "<p class=\"muted\">No has añadido suplementos. Puedes dejarlo vacío: la comida cubre lo principal.</p>") +
      "<div class=\"nutri-section-head\"><h3>Añadir del catálogo</h3></div><div class=\"nutri-supp-catalog\">" + SUPPLEMENTS.filter(function (meta) { return !selected.some(function (entry) { return entry.id === meta.id; }); }).map(function (meta) {
        return "<article class=\"card nutri-supp-mini\"><h3>" + esc(meta.name) + "</h3><p class=\"muted\">" + esc(meta.short) + "</p><p class=\"nutri-supp-dose\">" + esc(meta.dose) + "</p><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"supplement-add\" data-sup-id=\"" + meta.id + "\">Añadir</button></article>";
      }).join("") + "</div>" +
      "<details class=\"card nutri-folds\"><summary>Añadir otro suplemento</summary><form class=\"nutri-form\" data-form=\"supplement-custom\"><div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"nutri-custom-supp\">Nombre<input id=\"nutri-custom-supp\" name=\"name\" type=\"text\" maxlength=\"100\" required></label><label class=\"nutri-field\" for=\"nutri-custom-supp-dose\">Dosis o pauta<input id=\"nutri-custom-supp-dose\" name=\"dose\" type=\"text\" maxlength=\"120\"></label></div><label class=\"nutri-field\" for=\"nutri-custom-supp-notes\">Notas<textarea id=\"nutri-custom-supp-notes\" name=\"notes\" rows=\"2\" maxlength=\"240\"></textarea></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Añadir suplemento</button></form></details>" +
      "<p class=\"nutri-source-note\">Evidencia: " + evidenceLinks(["ais", "creatine", "caffeine"]) + ". La evidencia no convierte un suplemento en necesario.</p>" +
      "</section>";
  }


  function renderOnboarding() {
    const step = clamp(ui.onboardStep, 0, 2);
    const draft = ui.draft;
    const titles = ["Disponibilidad", "Alergias y gustos", "Objetivos y suplementos"];
    return "<section class=\"nutri-view nutri-onboard\" aria-labelledby=\"nutri-onboard-title\">" +
      "<div class=\"nutri-onboard-head\"><p class=\"eyebrow\">" + (ui.onboardEditing ? "Preferencias" : "Primeros pasos") + "</p><h2 id=\"nutri-onboard-title\" tabindex=\"-1\">" + (ui.onboardEditing ? "Ajusta tu nutrición" : "Configura tu nutrición") + "</h2><p class=\"muted\">Tres pasos cortos. Podrás cambiarlo después. Nada de esto es una pauta médica.</p></div>" +
      "<ol class=\"nutri-steps\" aria-label=\"Progreso de configuración\">" + titles.map(function (title, index) {
        return "<li" + (index === step ? " aria-current=\"step\" class=\"is-active\"" : index < step ? " class=\"is-done\"" : "") + "><span>" + (index + 1) + "</span>" + esc(title) + "</li>";
      }).join("") + "</ol>" +
      (ui.onboardError ? "<p class=\"nutri-callout nutri-callout-warning\" role=\"alert\">" + esc(ui.onboardError) + "</p>" : "") +
      (step === 0 ? renderOnboardStep0(draft) : step === 1 ? renderOnboardStep1(draft) : renderOnboardStep2(draft)) +
      "<div class=\"nutri-onboard-actions\">" + (step > 0 ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"onb-back\">Atrás</button>" : "<span></span>") + "<div class=\"nutri-actions-right\">" + (ui.onboardEditing ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"onb-cancel\">Cancelar</button>" : "") + (step < 2 ? "<button class=\"btn\" type=\"button\" data-action=\"onb-next\">Continuar</button>" : "<button class=\"btn\" type=\"button\" data-action=\"onb-finish\">" + (ui.onboardEditing ? "Guardar preferencias" : "Crear mi plan") + "</button>") + "</div></div>" +
      "<p class=\"nutri-source-note\">Alergias: " + evidenceLinks(["aesan", "efsa"]) + ". Si tienes una alergia grave, sigue tu plan médico y lleva la medicación indicada.</p>" +
      "</section>";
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
      "<div class=\"nutri-grid3\"><label class=\"nutri-field\" for=\"onb-budget\">Presupuesto<select id=\"onb-budget\" name=\"onb-budget\">" + simpleOptions(BUDGETS, draft.budget) + "</select></label><label class=\"nutri-field\" for=\"onb-cooking\">Tiempo para cocinar<select id=\"onb-cooking\" name=\"onb-cooking\">" + [10, 15, 20, 30, 45, 60].map(function (minutes) { return "<option value=\"" + minutes + "\"" + selected(String(draft.cookingTime), String(minutes)) + ">Hasta " + minutes + " min</option>"; }).join("") + "</select></label><fieldset class=\"nutri-fieldset nutri-fieldset-inline\"><legend>Comidas al día</legend>" + radioCards("onb-meals", mealMap, String(draft.mealsPerDay)) + "</fieldset></div>" +
      "<p class=\"nutri-source-note\">La disponibilidad no es una restricción médica: es una ayuda para que las propuestas sean realistas.</p>" +
      "</div>";
  }

  function renderOnboardStep1(draft) {
    const avoidItems = AVOID_TAGS.map(function (item) { return { id: item.id, label: item.label }; });
    const likeItems = LIKE_TAGS.map(function (item) { return { id: item.id, label: item.label }; });
    return "<div class=\"nutri-onboard-body\">" +
      "<fieldset class=\"nutri-fieldset\"><legend>Alergias e intolerancias</legend><p class=\"muted\">Selecciona lo que deba evitarse por seguridad. El plan excluye esos alérgenos de las comidas y de los cambios sugeridos.</p><div class=\"nutri-choice-grid nutri-choice-grid-wide\">" + checkCards("onb-allergens", ALLERGENS, draft.allergens, { idPrefix: "onb-allergen" }) + "</div>" +
      "<label class=\"nutri-field\" for=\"onb-custom-allergies\">Otras alergias o intolerancias (texto libre)<textarea id=\"onb-custom-allergies\" name=\"onb-custom-allergies\" rows=\"2\" maxlength=\"300\" placeholder=\"Ejemplo: mejillón, mostaza…\">" + esc(draft.customAllergies) + "</textarea></label>" +
      "<p class=\"nutri-callout nutri-callout-warning\"><strong>Importante:</strong> el filtro automático es una ayuda, no una garantía. Revisa siempre la etiqueta, evita la contaminación cruzada y consulta a un profesional si tu alergia es grave. Fuentes: " + evidenceLinks(["aesan", "efsa"]) + ".</p></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Lo que prefieres evitar</legend><p class=\"muted\">Por gusto o costumbre, no por alergia. Esto solo reduce las sugerencias.</p><div class=\"nutri-check-row\">" + checkCards("onb-avoid", avoidItems, draft.avoidTags, { idPrefix: "onb-avoid" }) + "</div></fieldset>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Lo que te gusta</legend><p class=\"muted\">Se usa para dar prioridad, no para excluir.</p><div class=\"nutri-check-row\">" + checkCards("onb-like", likeItems, draft.likeTags, { idPrefix: "onb-like" }) + "</div></fieldset>" +
      "<p class=\"nutri-source-note\">Si un alimento te sienta mal, márcalo también como evitado en Alimentos.</p>" +
      "</div>";
  }

  function renderOnboardStep2(draft) {
    const supplementItems = SUPPLEMENTS.map(function (item) { return { id: item.id, label: item.name, detail: item.short }; });
    return "<div class=\"nutri-onboard-body\">" +
      "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"onb-weight\">Peso (kg)<input id=\"onb-weight\" name=\"onb-weight\" type=\"number\" inputmode=\"decimal\" min=\"30\" max=\"250\" step=\"0.1\" value=\"" + esc(valueOf(draft.weight)) + "\" required></label><fieldset class=\"nutri-fieldset\"><legend>Objetivo</legend><div class=\"nutri-choice-grid\">" + radioCards("onb-goal", GOALS, draft.goal) + "</div></fieldset></div>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Suplementos que usas o quieres revisar</legend><p class=\"muted\">Opcional. No se añaden macros al plan. Puedes cambiar dosis y notas después.</p><div class=\"nutri-choice-grid nutri-choice-grid-wide\">" + checkCards("onb-supplements", supplementItems, draft.supplements, { idPrefix: "onb-supp" }) + "</div></fieldset>" +
      "<label class=\"nutri-choice nutri-choice-check\"><input type=\"checkbox\" name=\"onb-ack\"" + checked(draft.ack) + "><span><strong>Entiendo que este plan es orientativo</strong><small>No sustituye una consulta médica o dietética. Si tengo una alergia, condición médica o trastorno alimentario, buscaré asesoramiento individual.</small></span></label>" +
      "<p class=\"nutri-callout\"><strong>Suplementos:</strong> no son obligatorios. La creatina y la cafeína tienen buena evidencia en rendimiento, pero no son necesarias para todo el mundo. Evita combinar dosis altas sin supervisión. " + evidenceLinks(["ais", "creatine", "caffeine"]) + "</p>" +
      "</div>";
  }

  function render() {
    if (!mounted) return;
    const isOnboarding = ui.view === "onboarding";
    const summary = currentSummary();
    const viewHTML = ui.view === "onboarding" ? renderOnboarding() : ui.view === "log" ? renderLog() : ui.view === "foods" ? renderFoods() : ui.view === "targets" ? renderTargets() : ui.view === "supplements" ? renderSupplements() : renderToday();
    const notice = ui.notice ? "<div class=\"nutri-notice nutri-notice-" + esc(ui.notice.type) + "\">" + esc(ui.notice.text) + "</div>" : "";
    let focusKey = "";
    let selectionStart = null;
    let selectionEnd = null;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (active && root.contains(active)) {
      focusKey = active.getAttribute("data-focus") || "";
      try { selectionStart = active.selectionStart; selectionEnd = active.selectionEnd; } catch (error) { selectionStart = null; selectionEnd = null; }
    }
    root.innerHTML = "<section class=\"nutrition\" data-view=\"" + esc(ui.view) + "\" aria-labelledby=\"nutri-title\">" +
      "<header class=\"nutri-head\"><div><p class=\"eyebrow\">Nutrición</p><h1 id=\"nutri-title\" tabindex=\"-1\">" + (isOnboarding ? "Empieza por aquí" : "Comer para rendir") + "</h1><p class=\"nutri-context\">" + esc(displayDate(currentDate())) + " · " + esc(DAYS[currentDay()].label) + "</p></div>" + (!isOnboarding ? topStats(summary) : "") + "</header>" +
      (!isOnboarding ? navHTML() : "") +
      "<div class=\"nutri-live\" role=\"status\" aria-live=\"polite\">" + notice + "</div>" +
      "<div class=\"nutri-main\">" + viewHTML + "</div>" +
      "<footer class=\"nutri-footer\"><p><strong>Seguridad:</strong> plan orientativo. No sustituye asesoramiento médico o dietético. Revisa etiquetas y alérgenos; si tienes una alergia grave, sigue tu plan médico.</p><p class=\"muted\">Fuentes: " + evidenceLinks(["uefa", "acsm", "protein", "off"]) + ". Los datos pueden estar incompletos o cambiar.</p></footer>" +
      "</section>";
    if (ui.view === "foods") applyFoodFilter();
    if (focusKey) {
      const target = Array.prototype.slice.call(root.querySelectorAll("[data-focus]")).filter(function (element) { return element.getAttribute("data-focus") === focusKey; })[0];
      if (target) {
        try { target.focus({ preventScroll: true }); } catch (error) { target.focus(); }
        if (selectionStart !== null && target.setSelectionRange) {
          try { target.setSelectionRange(selectionStart, selectionEnd); } catch (error) { /* inputs numéricos no lo permiten */ }
        }
      }
    }
  }

  function topStats(summary) {
    return "<div class=\"nutri-topstats\" aria-label=\"Resumen de hoy\">" +
      "<span class=\"nutri-topstat\"><strong>" + fmt(summary.kcal) + "</strong><small>/ " + fmt(summary.targets.kcal) + " kcal</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.protein) + " g</strong><small>proteína</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.carbs) + " g</strong><small>hidratos</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.fat) + " g</strong><small>grasa</small></span>" +
      "</div>";
  }

  function navHTML() {
    const items = [["today", "Hoy"], ["log", "Registro"], ["foods", "Alimentos"], ["targets", "Objetivos"], ["supplements", "Suplementos"], ["prefs", "Preferencias"]];
    return "<nav class=\"nutri-nav\" aria-label=\"Secciones de nutrición\">" + items.map(function (item) {
      const active = ui.view === item[0];
      const action = item[0] === "prefs" ? "edit-prefs" : "nav";
      return "<button class=\"nutri-nav-btn" + (active ? " is-active" : "") + "\" type=\"button\" data-action=\"" + action + "\"" + (action === "nav" ? " data-view=\"" + item[0] + "\"" : "") + (active ? " aria-current=\"page\"" : "") + " data-focus=\"nav-" + item[0] + "\">" + item[1] + "</button>";
    }).join("") + "</nav>";
  }

  function focusTitle(selector) {
    const title = root.querySelector(selector);
    if (!title) return;
    try { title.focus({ preventScroll: true }); } catch (error) { title.focus(); }
  }

  function formError(form, message, fieldName) {
    const error = form.querySelector("[data-form-error]");
    if (error) { error.textContent = message; error.classList.add("is-visible"); }
    if (fieldName) {
      const input = form.querySelector("[name=\"" + fieldName + "\"]");
      if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
    } else {
      const first = form.querySelector("input, select, textarea");
      if (first) first.focus();
    }
  }

  function checkedValues(name) {
    return Array.prototype.slice.call(root.querySelectorAll("input[name=\"" + name + "\"]:checked")).map(function (input) { return input.value; });
  }

  function collectOnboarding() {
    const draft = ui.draft;
    if (ui.onboardStep === 0) {
      draft.diet = checkedValues("onb-diet")[0] || draft.diet;
      draft.availability = checkedValues("onb-availability");
      draft.kitchen = checkedValues("onb-kitchen")[0] || draft.kitchen;
      draft.budget = root.querySelector('[name="onb-budget"]').value;
      draft.cookingTime = Number(root.querySelector('[name="onb-cooking"]').value);
      draft.mealsPerDay = Number(checkedValues("onb-meals")[0]) || draft.mealsPerDay;
    } else if (ui.onboardStep === 1) {
      draft.allergens = checkedValues("onb-allergens");
      draft.customAllergies = root.querySelector('[name="onb-custom-allergies"]').value.trim();
      draft.avoidTags = checkedValues("onb-avoid");
      draft.likeTags = checkedValues("onb-like");
    } else {
      draft.goal = checkedValues("onb-goal")[0] || draft.goal;
      draft.supplements = checkedValues("onb-supplements");
      draft.weight = root.querySelector('[name="onb-weight"]').value;
      const ack = root.querySelector('[name="onb-ack"]');
      draft.ack = !!(ack && ack.checked);
    }
    return draft;
  }

  function validateOnboardingStep(step) {
    if (step === 0) {
      if (!ui.draft.availability.length) return "Elige al menos un grupo de alimentos disponible.";
      const prefs = draftToPrefs(ui.draft);
      const pool = filterFoods(allFoods(ns), prefs, { weight: num(ui.draft.weight, 70) });
      if (!pool.some(function (food) { return food.role === "protein"; })) return "Con esta combinación no hay una fuente de proteína compatible. Activa legumbres, huevos o lácteos, carne o pescado, o revisa los alérgenos.";
      if (!pool.some(function (food) { return food.role === "carb"; })) return "Con esta combinación no hay una fuente de hidratos compatible. Activa cereales, tubérculos o fruta.";
    }
    if (step === 2) {
      const weight = num(ui.draft.weight, 0);
      if (weight < 30 || weight > 250) return "Introduce un peso entre 30 y 250 kg.";
      if (!ui.draft.ack) return "Marca la casilla para confirmar que entiendes el carácter orientativo del plan.";
    }
    return "";
  }

  function onboardingNext() {
    collectOnboarding();
    const error = validateOnboardingStep(ui.onboardStep);
    if (error) { ui.onboardError = error; render(); return; }
    ui.onboardError = "";
    ui.onboardStep = Math.min(2, ui.onboardStep + 1);
    render();
    focusTitle("#nutri-onboard-title");
  }

  function onboardingBack() {
    collectOnboarding();
    ui.onboardError = "";
    ui.onboardStep = Math.max(0, ui.onboardStep - 1);
    render();
    focusTitle("#nutri-onboard-title");
  }

  function finishOnboarding() {
    collectOnboarding();
    const error0 = validateOnboardingStep(0);
    const error2 = validateOnboardingStep(2);
    if (error0 || error2) {
      ui.onboardError = error0 || error2;
      if (error0) ui.onboardStep = 0;
      render();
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
    setNotice("ok", returnView === "today" ? "Plan preparado con tus preferencias." : "Preferencias guardadas.");
    persist();
    render();
    focusTitle("#nutri-title");
  }

  function editPreferences() {
    ui.onboardEditing = true;
    ui.returnView = ui.view;
    ui.view = "onboarding";
    ns.ui.view = "onboarding";
    ui.onboardStep = 0;
    ui.onboardError = "";
    ui.draft = draftFromPrefs();
    render();
    focusTitle("#nutri-onboard-title");
  }

  function cancelOnboarding() {
    if (!ns.onboarded) return;
    ui.view = VIEWS.indexOf(ui.returnView) >= 0 ? ui.returnView : "today";
    ns.ui.view = ui.view;
    ui.onboardEditing = false;
    ui.onboardError = "";
    render();
    focusTitle("#nutri-title");
  }

  function newId(prefix) { return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7); }

  function addPlanEntry(entry, mealSlot) {
    const date = currentDate();
    if (!ns.log[date] || !Array.isArray(ns.log[date])) ns.log[date] = [];
    ns.log[date].push({
      id: newId("log"),
      foodId: entry.food.id,
      name: entry.food.name,
      grams: roundTo(entry.grams, 1),
      meal: mealSlot,
      per100: { kcal: entry.food.kcal, protein: entry.food.protein, carbs: entry.food.carbs, fat: entry.food.fat },
      source: "plan",
      createdAt: new Date().toISOString()
    });
    ui.logDate = date;
  }

  function handleAddPlan(mealIndex, itemIndex) {
    const plan = currentPlan();
    const meal = plan.meals[mealIndex];
    if (!meal || !meal.items.length) { setNotice("warning", "Esa comida no tiene ingredientes disponibles."); render(); return; }
    if (itemIndex === null) {
      meal.items.forEach(function (item) { addPlanEntry(item, meal.slot); });
      setNotice("ok", "Añadido al registro: " + (SLOTS[meal.slot] ? SLOTS[meal.slot].label : "Comida") + ".");
    } else {
      const item = meal.items[itemIndex];
      if (!item) return;
      addPlanEntry(item, meal.slot);
      setNotice("ok", "Añadido al registro: " + item.food.name + ".");
    }
    persist();
    render();
  }

  function handleLogAdd(form) {
    const data = new FormData(form);
    const foodId = String(data.get("foodId") || "");
    const grams = num(data.get("grams"), 0);
    const meal = String(data.get("meal") || "comida");
    if (!SLOTS[meal]) { formError(form, "Elige una comida válida.", "meal"); return; }
    if (grams < 1 || grams > 3000) { formError(form, "Introduce una cantidad entre 1 y 3000 g.", "grams"); return; }
    const food = findFood(ns, foodId);
    if (!food) { formError(form, "Elige un alimento de la lista.", "foodId"); return; }
    const date = validDate(ui.logDate) ? ui.logDate : currentDate();
    if (!ns.log[date] || !Array.isArray(ns.log[date])) ns.log[date] = [];
    ns.log[date].push({
      id: newId("log"),
      foodId: food.id,
      name: food.name,
      grams: roundTo(grams, 1),
      meal: meal,
      per100: { kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat },
      source: "manual",
      createdAt: new Date().toISOString()
    });
    setNotice("ok", "Añadido al registro: " + food.name + ".");
    persist();
    render();
  }

  function handleLogEdit(control) {
    const date = control.getAttribute("data-date") || ui.logDate;
    const index = num(control.getAttribute("data-index"), -1);
    const entries = asArray(ns.log[date]);
    const entry = entries[index];
    if (!entry) return;
    if (control.getAttribute("data-action") === "log-grams") {
      const grams = num(control.value, 0);
      if (grams < 1 || grams > 3000) {
        control.value = valueOf(entry.grams);
        announce("Cantidad no válida: usa entre 1 y 3000 g.");
        return;
      }
      entry.grams = roundTo(grams, 1);
    } else {
      if (!SLOTS[control.value]) return;
      entry.meal = control.value;
    }
    ui.logDate = date;
    persist();
    render();
  }

  function handleLogDelete(button) {
    const date = button.getAttribute("data-date") || ui.logDate;
    const index = num(button.getAttribute("data-index"), -1);
    const entries = asArray(ns.log[date]);
    if (!entries[index]) return;
    if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm("¿Eliminar esta entrada del registro?")) return;
    entries.splice(index, 1);
    if (!entries.length) delete ns.log[date];
    setNotice("ok", "Entrada eliminada.");
    persist();
    render();
  }

  function handleAvoid(foodId) {
    const index = ns.prefs.avoidFoodIds.indexOf(foodId);
    if (index >= 0) { ns.prefs.avoidFoodIds.splice(index, 1); setNotice("ok", "El alimento vuelve a estar permitido en las propuestas."); }
    else { ns.prefs.avoidFoodIds.push(foodId); setNotice("ok", "El alimento se ha excluido de las propuestas."); }
    persist();
    render();
  }

  function handleDeleteCustom(foodId) {
    if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm("¿Eliminar este alimento de tu lista? El registro histórico se conserva.")) return;
    ns.customFoods = ns.customFoods.filter(function (food) { return food.id !== foodId; });
    ns.prefs.avoidFoodIds = ns.prefs.avoidFoodIds.filter(function (id) { return id !== foodId; });
    setNotice("ok", "Alimento eliminado de tu lista.");
    persist();
    render();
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
      if (manual.kcal <= 0 || manual.protein <= 0 || manual.carbs <= 0 || manual.fat <= 0) {
        formError(form, "En modo manual completa kcal, proteína, hidratos y grasa.", "targetKcal");
        return;
      }
    }
    ctx.state.profile = Object.assign({}, profile(), { weight: round1(weight) });
    ns.prefs.goal = goal;
    ns.prefs.targetMode = mode === "manual" ? "manual" : "auto";
    ns.prefs.manualTargets = manual;
    setNotice("ok", "Objetivos guardados.");
    persist();
    render();
  }

  function handleCustomFood(form) {
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    if (!name) { formError(form, "Pon un nombre al alimento.", "name"); return; }
    const kcal = num(data.get("kcal"), 0);
    const protein = num(data.get("protein"), 0);
    const carbs = num(data.get("carbs"), 0);
    const fat = num(data.get("fat"), 0);
    if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) { formError(form, "Los macros no pueden ser negativos.", "kcal"); return; }
    if (protein + carbs + fat > 105) { formError(form, "La suma de proteína, hidratos y grasa no puede superar 105 g por 100 g.", "protein"); return; }
    if (kcal === 0 && protein + carbs + fat === 0) { formError(form, "Introduce al menos energía o macros por 100 g.", "kcal"); return; }
    const slots = data.getAll("slots").filter(function (slot) { return SLOTS[slot]; });
    if (!slots.length) { formError(form, "Marca al menos una comida en la que encaje.", "slots"); return; }
    const base = num(data.get("base"), 100);
    if (base < 10 || base > 500) { formError(form, "La ración habitual debe estar entre 10 y 500 g.", "base"); return; }
    const barcode = String(data.get("barcode") || "").trim();
    const existing = barcode ? ns.customFoods.filter(function (food) { return food.barcode === barcode; })[0] : null;
    const derivedKcal = kcal > 0 ? kcal : Math.round((protein * 4 + carbs * 4 + fat * 9) * 10) / 10;
    const raw = {
      id: existing ? existing.id : newId("custom"),
      name: name,
      brand: String(data.get("brand") || "").trim(),
      group: String(data.get("group") || "otros"),
      role: String(data.get("role") || "protein"),
      kind: String(data.get("kind") || "unknown"),
      base: base,
      kcal: derivedKcal,
      protein: protein,
      carbs: carbs,
      fat: fat,
      allergens: inferredCustomAllergens(String(data.get("kind") || "unknown"), data.getAll("allergens")),
      slots: slots,
      prepMin: num(data.get("prepMin"), 10),
      noCook: !!data.get("noCook"),
      notes: String(data.get("notes") || "").trim(),
      ingredients: String(data.get("notes") || "").trim(),
      barcode: barcode,
      source: String(data.get("source") || "manual") === "openfoodfacts" ? "openfoodfacts" : "manual"
    };
    const normalized = normalizeCustomFood(raw, ns.customFoods.length);
    if (!normalized) { formError(form, "No se pudo guardar el alimento. Revisa los datos.", "name"); return; }
    if (existing) Object.assign(existing, normalized, { id: existing.id });
    else ns.customFoods.push(normalized);
    ui.barcode = { status: "idle", barcode: "", product: null, message: "" };
    setNotice("ok", existing ? "Producto actualizado en tus alimentos." : "Alimento guardado en tus alimentos.");
    persist();
    render();
  }

  async function handleBarcodeSearch(form) {
    const input = form.querySelector("[name=\"barcode\"]");
    const barcode = String(input ? input.value : "").trim();
    if (!isDigits(barcode) || barcode.length < 8 || barcode.length > 14) {
      formError(form, "El código debe tener entre 8 y 14 dígitos.", "barcode");
      return;
    }
    const requestId = ++barcodeRequest;
    ui.barcode = { status: "loading", barcode: barcode, product: null, message: "" };
    render();
    const result = await lookupBarcode(barcode);
    if (!mounted || root.__nutriSession !== session || requestId !== barcodeRequest) return;
    ui.barcode = result;
    if (result.status === "found") {
      const existing = ns.customFoods.filter(function (food) { return food.barcode === barcode; })[0];
      if (existing) setNotice("info", "Ese código ya está en tus alimentos. Al guardar se actualizará.");
    }
    render();
  }

  function handleSupplementAdd(id) {
    const meta = SUPPLEMENT_BY_ID[id];
    if (!meta || ns.prefs.supplements.some(function (entry) { return entry.id === id; })) return;
    ns.prefs.supplements.push({ id: id, name: meta.name, enabled: true, dose: "", notes: "" });
    setNotice("ok", "Suplemento añadido a tu lista.");
    persist();
    render();
  }

  function handleSupplementRemove(id) {
    ns.prefs.supplements = ns.prefs.supplements.filter(function (entry) { return entry.id !== id; });
    setNotice("ok", "Suplemento eliminado de tu lista.");
    persist();
    render();
  }

  function handleSupplementToggle(id) {
    const entry = ns.prefs.supplements.filter(function (item) { return item.id === id; })[0];
    if (!entry) return;
    entry.enabled = !entry.enabled;
    persist();
    render();
  }

  function handleSupplementField(control) {
    const id = control.getAttribute("data-sup-id");
    const action = control.getAttribute("data-action");
    const entry = ns.prefs.supplements.filter(function (item) { return item.id === id; })[0];
    if (!entry) return;
    if (action === "supplement-dose") entry.dose = String(control.value || "").slice(0, 120);
    if (action === "supplement-notes") entry.notes = String(control.value || "").slice(0, 240);
    persist();
    announce("Cambios guardados.");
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
    setNotice("ok", "Suplemento personalizado añadido.");
    persist();
    render();
  }

  function handleNav(view) {
    if (VIEWS.indexOf(view) < 0) return;
    ui.view = view;
    ns.ui.view = view;
    ui.notice = null;
    if (view === "log") ui.logDate = currentDate();
    render();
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
      const show = matchesQuery && matchesGroup;
      element.hidden = !show;
      if (show && element.getAttribute("data-custom") !== "true") visible += 1;
    });
    const count = root.querySelector("[data-food-count]");
    if (count) count.textContent = visible + (visible === 1 ? " alimento" : " alimentos");
  }

  function onClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const element = target.closest("[data-action]");
    if (!element || !root.contains(element)) return;
    if (element.disabled) return;
    const action = element.getAttribute("data-action");
    if (action === "nav") { handleNav(element.getAttribute("data-view")); return; }
    if (action === "edit-prefs") { editPreferences(); return; }
    if (action === "onb-next") { onboardingNext(); return; }
    if (action === "onb-back") { onboardingBack(); return; }
    if (action === "onb-finish") { finishOnboarding(); return; }
    if (action === "onb-cancel") { cancelOnboarding(); return; }
    if (action === "plan-variant" || action === "meal-variant") {
      const byDate = ns.variants ||= {};
      const variants = byDate[currentDate()] ||= {};
      const slot = action === "plan-variant" ? "overall" : element.dataset.slot;
      variants[slot] = (Number(variants[slot]) || 0) + 1;
      persist();
      render();
      return;
    }
    if (action === "add-plan-item") { handleAddPlan(num(element.getAttribute("data-meal-index"), -1), num(element.getAttribute("data-item-index"), -1)); return; }
    if (action === "add-meal") { handleAddPlan(num(element.getAttribute("data-meal-index"), -1), null); return; }
    if (action === "log-delete") { handleLogDelete(element); return; }
    if (action === "toggle-avoid") { handleAvoid(element.getAttribute("data-food-id")); return; }
    if (action === "delete-custom") { handleDeleteCustom(element.getAttribute("data-food-id")); return; }
    if (action === "supplement-add") { handleSupplementAdd(element.getAttribute("data-sup-id")); return; }
    if (action === "supplement-remove") { handleSupplementRemove(element.getAttribute("data-sup-id")); return; }
    if (action === "supplement-toggle") { handleSupplementToggle(element.getAttribute("data-sup-id")); return; }
  }

  function onChange(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const control = target.closest("[data-action]");
    if (!control || !root.contains(control)) return;
    const action = control.getAttribute("data-action");
    if (action === "log-grams" || action === "log-meal") { handleLogEdit(control); return; }
    if (action === "log-date") {
      if (!validDate(control.value)) return;
      ui.logDate = control.value;
      ns.ui.logDate = control.value;
      render();
      return;
    }
    if (action === "target-mode") {
      const manual = root.querySelector(".nutri-manual-targets");
      if (manual) manual.classList.toggle("is-hidden", control.value !== "manual" || !control.checked);
      return;
    }
    if (action === "supplement-dose" || action === "supplement-notes") { handleSupplementField(control); return; }
    if (action === "food-group") { ui.foodGroup = control.value; applyFoodFilter(); return; }
  }

  function onInput(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const control = target.closest("[data-action=\"food-search\"]");
    if (!control) return;
    ui.foodQuery = control.value;
    applyFoodFilter();
  }

  function onSubmit(event) {
    const form = event.target;
    if (!form || form.tagName !== "FORM") return;
    const kind = form.getAttribute("data-form");
    if (!kind) return;
    event.preventDefault();
    try {
      if (kind === "log-add") { handleLogAdd(form); return; }
      if (kind === "manual-food" || kind === "save-barcode") { handleCustomFood(form); return; }
      if (kind === "targets") { handleTargets(form); return; }
      if (kind === "supplement-custom") { handleSupplementCustom(form); return; }
      if (kind === "barcode-search") { handleBarcodeSearch(form); return; }
    } catch (error) {
      formError(form, "No se pudo guardar. Revisa los datos e inténtalo de nuevo.");
    }
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const listenerOptions = controller ? { signal: controller.signal } : undefined;
  function cleanup() {
    if (!mounted) return;
    mounted = false;
    if (controller) controller.abort();
    else {
      root.removeEventListener("click", onClick);
      root.removeEventListener("change", onChange);
      root.removeEventListener("input", onInput);
      root.removeEventListener("submit", onSubmit);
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
  root.__nutriCleanup = cleanup;
  root.__nutriRender = render;
  ui.draft = draftFromPrefs();
  render();
  return { destroy: cleanup };
}