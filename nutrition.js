/**
 * nutrition.js
 * Módulo autónomo de nutrición para el panel JP FitLife.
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
 *   water { fecha: ml }, waterSteps { fecha: [ml añadidos] }, favorites [foodId]
 *
 * Los objetivos son orientativos. No son diagnóstico ni pauta médica.
 */

const NUTRI_KEY = "nutrition";
const VIEWS = ["today", "log", "week", "foods", "targets", "supplements"];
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
  makeFood("tofu", "Tofu firme", "legumbres", "protein", "plant", [144, 17, 3, 9], { base: 180, slots: ["comida", "cena"], allergens: ["soja"], prepMin: 10, tags: ["tofu", "soja", "vegano"] }),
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
  makeFood("pavo-lonchas", "Pavo en lonchas (cocido)", "carne", "protein", "meat", [105,17,2,3], { base: 50, slots: ["desayuno","comida","merienda","cena"], prepMin: 0, noCook: true, tags: ["pavo","rapido"], household: {per: 20, label: "loncha", plural: "lonchas"}, state: "cocido" }),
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
  makeFood("copos-maiz", "Copos de maíz", "cereales", "carb", "plant", [357,7.5,84,0.4], { base: 40, slots: ["desayuno","merienda"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["rapido"] }),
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
  makeFood("chocolate-85", "Chocolate negro 85 %", "otros", "fat", "plant", [592,9,22,50], { base: 20, slots: ["desayuno","merienda"], allergens: ["soja"], prepMin: 0, noCook: true, tags: ["grasa","premium","complemento"], household: {per: 20, label: "onza", plural: "onzas"} }),
  makeFood("miel", "Miel", "otros", "carb", "plant", [304,0.3,82,0], { base: 15, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["rapido","complemento"], household: {per: 10, label: "cucharadita", plural: "cucharaditas"}, vegan: false }),
  makeFood("mermelada", "Mermelada", "otros", "carb", "plant", [250,0.4,60,0.1], { base: 20, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["rapido","complemento"], household: {per: 15, label: "cucharada", plural: "cucharadas"} }),
  makeFood("aceite-coco", "Aceite de coco", "grasas", "fat", "plant", [892,0,0,100], { base: 10, min: 3, max: 30, slots: ["desayuno","comida","cena"], prepMin: 0, noCook: true, tags: ["aceite"] }),
  makeFood("palomitas", "Palomitas de maíz", "otros", "carb", "plant", [387,12,78,4], { base: 30, slots: ["merienda"], prepMin: 5, tags: ["rapido","sin-gluten"], household: {per: 30, label: "bol", plural: "boles"} }),
  makeFood("bebida-avena", "Bebida de avena", "huevos-lacteos", "carb", "plant", [46,0.6,7.5,1.5], { base: 250, slots: ["desayuno","merienda"], allergens: ["gluten"], prepMin: 0, noCook: true, tags: ["avena","vegano","rapido","complemento"], household: {per: 250, label: "vaso", plural: "vasos"}, max: 400 }),
  makeFood("bebida-almendra", "Bebida de almendra sin azúcar", "huevos-lacteos", "fat", "plant", [24,0.5,1.5,1.6], { base: 250, slots: ["desayuno","comida"], allergens: ["frutos-secos"], prepMin: 0, noCook: true, tags: ["vegano","rapido","complemento","frutos-secos"], household: {per: 250, label: "vaso", plural: "vasos"}, max: 400 }),
  makeFood("yogur-coco", "Yogur vegetal de coco", "huevos-lacteos", "fat", "plant", [105,1,12,6], { base: 125, slots: ["desayuno","comida"], prepMin: 0, noCook: true, tags: ["vegano","complemento"], household: {per: 125, label: "vaso", plural: "vasos"}, max: 250 }),
  makeFood("proteina-guisante", "Proteína de guisante en polvo (suplemento)", "otros", "protein", "plant", [375,75,8,3], { base: 30, slots: ["desayuno","merienda"], prepMin: 0, noCook: true, tags: ["suplemento","vegano","rapido"], household: {per: 30, label: "cazo", plural: "cazos"} }),
  makeFood("proteina-whey", "Proteína whey en polvo (suplemento)", "otros", "protein", "dairy", [400,78,7,5], { base: 30, slots: ["desayuno","merienda"], allergens: ["lactosa"], prepMin: 0, noCook: true, tags: ["suplemento","lacteos","rapido"], household: {per: 30, label: "cazo", plural: "cazos"} }),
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
    return { id: id, name: String(entry.name || (meta ? meta.name : "")), enabled: entry.enabled !== false, dose: String(entry.dose || ""), notes: String(entry.notes || "") };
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
  ns.ui = safeCopy(safeCopy({}, defaults.ui), ns.ui);
  if (VIEWS.indexOf(ns.ui.view) < 0) ns.ui.view = "today";
  if (typeof ns.onboarded !== "boolean") ns.onboarded = false;
  return ns;
}

// Validación de la forma interna de state.nutrition (para importaciones y carga).
const MAX_LIST = 5000;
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

function chooseFood(pool, role, slot, prefs, date, variant, usedIds, dayUsed) {
  const eligible = pool.filter(function (food) { return food.role === role && !usedIds.has(food.id) && canLead(food, role); });
  let candidates = eligible.filter(function (food) { return food.slots.indexOf(slot) >= 0 && (!dayUsed || !dayUsed.has(food.id)); });
  if (!candidates.length) candidates = eligible;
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

// Ajusta los gramos de una comida para acercarse a los macros que le tocan. Es un
// problema de mínimos cuadrados con límites (min/max de cada alimento) que se resuelve por
// descenso de coordenadas: cada alimento se mueve hasta el óptimo con los demás fijos.
// El error se pondera en kcal (proteína x3, porque es lo que más importa acertar) y la
// verdura se mantiene cerca de su ración base: no se usa para afinar macros.
const CAL_WEIGHT = { protein: 3 * 16, carbs: 16, fat: 81 };
function calibrate(items, want) {
  const macros = ["protein", "carbs", "fat"];
  items.forEach(function (item) { item.base0 = item.grams; });
  for (let iteration = 0; iteration < 80; iteration += 1) {
    let moved = 0;
    items.forEach(function (item) {
      const lambda = item.food.role === "produce" ? 1 : 0.02;
      let numerator = lambda * item.base0;
      let denominator = lambda;
      macros.forEach(function (macro) {
        const a = item.food[macro] / 100;
        const rest = items.reduce(function (sum, other) { return other === item ? sum : sum + other.food[macro] * other.grams / 100; }, 0);
        numerator += CAL_WEIGHT[macro] * a * (want[macro] - rest);
        denominator += CAL_WEIGHT[macro] * a * a;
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

function buildPlan(ns, profile, date, day, variants) {
  const prefs = ns.prefs;
  const targets = targetsFor(profile, prefs, day);
  const weight = clamp(num(profile && profile.weight, 70), 30, 250);
  const pool = filterFoods(allFoods(ns), prefs);
  const mealSet = MEAL_SETS[prefs.mealsPerDay] || MEAL_SETS[4];
  const factor = clamp(weight / 75, 0.85, 1.2);
  const meals = [];
  const allTotals = zeroTotals();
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
    calibrate(items, {
      protein: Math.max(0, remaining.protein) * fraction,
      carbs: Math.max(0, remaining.carbs) * fraction,
      fat: Math.max(0, remaining.fat) * fraction
    });
    items.forEach(function (item) {
      item.macros = itemMacros(item.food, item.grams);
      item.alternatives = alternativesFor(item.food, item.grams, item.food.role, pool, usedIds, slot, prefs, date, variant);
    });
    const totals = items.reduce(function (sum, item) { return addTotals(sum, item.macros); }, zeroTotals());
    addTotals(allTotals, totals);
    remaining.protein -= totals.protein;
    remaining.carbs -= totals.carbs;
    remaining.fat -= totals.fat;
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
  validDate, shiftDate, todayISO, norm, escapeHTML, inferredCustomAllergens, logEntryFor
};

// ---------------------------------------------------------------------------
// Vista (mount)
// ---------------------------------------------------------------------------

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
  const els = { section: null, head: null, nav: null, live: null, notice: null, main: null };

  const ui = {
    view: ns.onboarded ? (VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today") : "onboarding",
    onboardStep: clamp(num(ns.ui.onboardStep, 0), 0, 2),
    onboardEditing: ns.onboarded,
    onboardError: "",
    returnView: VIEWS.indexOf(ns.ui.view) >= 0 ? ns.ui.view : "today",
    draft: null,
    logDate: validDate(ctx.date) ? ctx.date : todayISO(),
    logMeal: mealForNow(new Date()),
    weekEnd: validDate(ctx.date) ? ctx.date : todayISO(),
    copyFrom: "",
    notice: null,
    undo: null,
    confirm: null,
    saveError: false,
    open: {},
    barcode: { status: "idle", barcode: "", product: null, message: "" },
    foodQuery: "",
    foodGroup: "",
    foodFavs: false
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

  // Guarda el estado. Si falla se avisa de forma persistente: los datos siguen solo en memoria.
  function persist() {
    try {
      if (typeof ctx.save === "function") {
        const result = ctx.save();
        if (result && typeof result.catch === "function") result.catch(function () { ui.saveError = true; });
      }
      ui.saveError = false;
      return true;
    } catch (error) {
      ui.saveError = true;
      return false;
    }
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
      return "<a href=\"" + esc(item.url) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + esc(item.label) + "<span class=\"nutri-sr\"> (se abre en una pestaña nueva)</span></a>";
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

  function allergenNames(ids) {
    return asArray(ids).map(function (id) {
      const item = ALLERGENS.filter(function (a) { return a.id === id; })[0];
      return item ? item.label : id;
    });
  }

  function roleLabel(role) {
    return role === "protein" ? "Proteína" : role === "carb" ? "Hidratos" : role === "fat" ? "Grasa" : "Verdura o fruta";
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
  function progressBar(label, value, target, unit, extraClass) {
    const v = Math.max(0, num(value));
    const t = Math.max(0, num(target));
    const max = t > 0 ? t : 100;
    const now = clamp(v, 0, max);
    const pct = t > 0 ? Math.round(clamp(v / t * 100, 0, 100)) : 0;
    const text = fmt(v) + " de " + fmt(t) + " " + unit + (t > 0 ? " (" + Math.round(v / t * 100) + " %)" : "");
    return "<div class=\"nutri-bar" + (extraClass ? " " + extraClass : "") + "\" role=\"progressbar\" aria-label=\"" + esc(label) + "\" aria-valuemin=\"0\" aria-valuemax=\"" + round1(max) + "\" aria-valuenow=\"" + round1(now) + "\" aria-valuetext=\"" + esc(text) + "\"><span style=\"width:" + pct + "%\"></span></div>";
  }

  function statCard(label, value, target, unit) {
    const diff = Math.round(value - target);
    const diffText = target <= 0 ? "Sin objetivo" : diff < 0 ? "Faltan " + fmt(Math.abs(diff)) + " " + unit : diff === 0 ? "En objetivo" : fmt(diff) + " " + unit + " por encima";
    return "<div class=\"card nutri-stat\"><p class=\"eyebrow\">" + esc(label) + "</p><p class=\"nutri-stat-value\">" + fmt(value) + "<span> / " + fmt(target) + " " + esc(unit) + "</span></p>" + progressBar(label, value, target, unit) + "<p class=\"muted\">" + esc(diffText) + "</p></div>";
  }

  function summaryHTML(summary) {
    return "<div class=\"grid nutri-summary\">" +
      statCard("Calorías", summary.kcal, summary.targets.kcal, "kcal") +
      statCard("Proteína", summary.protein, summary.targets.protein, "g") +
      statCard("Hidratos", summary.carbs, summary.targets.carbs, "g") +
      statCard("Grasa", summary.fat, summary.targets.fat, "g") +
      "</div>";
  }

  function topStats(summary) {
    return "<div class=\"nutri-topstats\" role=\"group\" aria-label=\"Resumen de hoy\">" +
      "<span class=\"nutri-topstat\"><strong>" + fmt(summary.kcal) + "</strong><small>/ " + fmt(summary.targets.kcal) + " kcal</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.protein) + " g</strong><small>proteína</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.carbs) + " g</strong><small>hidratos</small></span>" +
      "<span class=\"nutri-topstat\"><strong>" + fmt1(summary.fat) + " g</strong><small>grasa</small></span>" +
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
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-role\">Papel en el plan<select id=\"" + esc(prefix) + "-role\" name=\"role\">" + optionMap({ protein: { label: "Proteína" }, carb: { label: "Hidratos" }, fat: { label: "Grasa" }, produce: { label: "Verdura o fruta" } }, role) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-kind\">Origen<select id=\"" + esc(prefix) + "-kind\" name=\"kind\">" + optionMap({ plant: { label: "Vegetal" }, dairy: { label: "Lácteo" }, egg: { label: "Huevo" }, meat: { label: "Carne" }, fish: { label: "Pescado" }, unknown: { label: "No estoy seguro" } }, kind) + "</select></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-base\">Ración habitual (g)<input id=\"" + esc(prefix) + "-base\" name=\"base\" type=\"number\" inputmode=\"decimal\" min=\"10\" max=\"500\" step=\"5\" value=\"" + esc(valueOf(v.base || 100)) + "\"></label>" +
      "</div>" +
      "<label class=\"nutri-inline-check\" for=\"" + esc(prefix) + "-dietok\"><input id=\"" + esc(prefix) + "-dietok\" name=\"dietOk\" type=\"checkbox\"" + checked(!!v.dietOk) + "> He comprobado en la etiqueta que es apto para mi dieta (solo importa si el origen es «No estoy seguro»)</label>" +
      "<fieldset class=\"nutri-fieldset\"><legend>Macros por 100 g</legend><p class=\"muted\">No por ración. Si el envase da valores por ración, conviértelos antes.</p><div class=\"nutri-grid4\">" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-kcal\">Energía (kcal)<input id=\"" + esc(prefix) + "-kcal\" name=\"kcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"900\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.kcal || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-protein\">Proteína (g)<input id=\"" + esc(prefix) + "-protein\" name=\"protein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.protein || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-carbs\">Hidratos (g)<input id=\"" + esc(prefix) + "-carbs\" name=\"carbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.carbs || 0)) + "\"></label>" +
      "<label class=\"nutri-field\" for=\"" + esc(prefix) + "-fat\">Grasa (g)<input id=\"" + esc(prefix) + "-fat\" name=\"fat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"100\" step=\"0.1\" required aria-required=\"true\" value=\"" + esc(valueOf(v.fat || 0)) + "\"></label>" +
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
      "<button class=\"btn\" type=\"submit\">" + esc(submit) + "</button>" +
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
      "<p class=\"nutri-water-value\">" + fmt(ml) + "<span> / " + fmt(target) + " ml</span></p></div>" +
      progressBar("Agua de hoy", ml, target, "ml", "nutri-bar-water") +
      "<p class=\"muted\">" + esc(status) + " Objetivo orientativo: unos 35 ml por kg" + (boost ? " y 500 ml más por ser día de " + esc(lowerFirst(dayLabel(day))) : "") + ". Ajusta según sed, calor y sudoración.</p>" +
      "<div class=\"nutri-water-actions\">" +
      "<button class=\"btn\" type=\"button\" data-action=\"water-add\" data-ml=\"250\">+250 ml<span class=\"nutri-sr\"> de agua</span></button>" +
      "<button class=\"btn\" type=\"button\" data-action=\"water-add\" data-ml=\"500\">+500 ml<span class=\"nutri-sr\"> de agua</span></button>" +
      "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"water-undo\"" + (steps.length ? "" : " disabled") + ">Deshacer último</button>" +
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
    return "<div class=\"card nutri-suggest\"><p class=\"eyebrow\">Siguiente paso</p><h4>Para completar el día</h4>" + body + "<p class=\"nutri-source-note\">Sugerencias del catálogo según tu dieta, alergias y disponibilidad. Son orientativas.</p></div>";
  }

  function renderToday() {
    const plan = currentPlan();
    const summary = currentSummary();
    const day = DAYS[currentDay()] || DAYS.rest;
    const hasMeals = plan.meals.some(function (meal) { return meal.items.length; });
    const planBlock = hasMeals
      ? sectionHead("Propuesta orientativa", "nutri-meals-title", "Comidas de hoy", "", "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"plan-variant\">Otra propuesta</button>") +
        "<div class=\"nutri-meals\">" + plan.meals.map(function (meal, index) { return renderMealCard(meal, index); }).join("") + "</div>" +
        renderPlanTotal(plan)
      : "<div class=\"card nutri-empty\"><p class=\"eyebrow\">Propuesta</p><h4>No hay suficientes alimentos disponibles</h4><p>Revisa tu disponibilidad, dieta, alérgenos o alimentos evitados. Necesitas al menos una fuente de proteína y otra de hidratos para generar propuestas.</p><button class=\"btn\" type=\"button\" data-action=\"edit-prefs\">Revisar preferencias</button></div>";
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-today-title\">" +
      "<div class=\"nutri-day-guide\"><p class=\"eyebrow\">" + esc(day.label) + "</p><p>" + esc(day.guide) + "</p><p class=\"muted\">Hidrátate según sed, calor y sudoración. Las cantidades son orientativas y no sustituyen una pauta individual.</p></div>" +
      sectionHead("Resumen real", "nutri-today-title", "Hoy", "", "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"log\">Registrar lo que comas</button>") +
      "<div data-region=\"summary\">" + summaryHTML(summary) + "</div>" +
      "<div class=\"card nutri-water\" role=\"group\" aria-labelledby=\"nutri-water-title\" data-region=\"hydration\">" + hydrationInner() + "</div>" +
      "<div data-region=\"suggest\">" + suggestionInner(currentDate()) + "</div>" +
      planBlock +
      "<div class=\"card nutri-note\"><h4>Antes de empezar</h4><ul><li>Las cantidades son aproximadas: ajusta a hambre, horario y entrenamiento.</li><li>El peso de carnes, pescados y huevos se indica en crudo o cocinado según el nombre del alimento. No mezcles ambos al pesar.</li><li>No estrenes alimentos ni suplementos el día de partido.</li><li>Si tienes una alergia grave, revisa cada etiqueta y sigue tu plan médico.</li></ul></div>" +
      "</section>";
  }

  function renderMealCard(meal, index) {
    const slot = SLOTS[meal.slot] || { label: meal.slot };
    const total = meal.totals || zeroTotals();
    return "<article class=\"card nutri-meal\" aria-labelledby=\"meal-title-" + index + "\">" +
      "<div class=\"nutri-meal-head\"><div><h4 id=\"meal-title-" + index + "\">" + esc(slot.label) + "</h4><p class=\"muted\">≈ " + Math.round(meal.share * 100) + " % de tus objetivos</p></div><p class=\"nutri-meal-kcal\">" + fmt(total.kcal) + " kcal</p></div>" +
      (meal.items.length ? "<ul class=\"nutri-plan-items\">" + meal.items.map(function (item, itemIndex) {
        const macros = item.macros || itemMacros(item.food, item.grams);
        const household = householdLabel(item.food, item.grams);
        return "<li class=\"nutri-plan-item\"><div class=\"nutri-plan-food\"><strong>" + esc(item.food.name) + "</strong><span>" + fmt(item.grams) + " g" + (household ? " · " + esc(household) : "") + "</span></div>" +
          "<p class=\"nutri-plan-macros\">" + fmt(macros.kcal) + " kcal · P " + fmt1(macros.protein) + " g · H " + fmt1(macros.carbs) + " g · G " + fmt1(macros.fat) + " g</p>" +
          (item.alternatives && item.alternatives.length ? "<p class=\"nutri-plan-alts\"><span class=\"muted\">Cambios equivalentes:</span> " + item.alternatives.map(function (alt) { return esc(fmt(alt.grams)) + " g de " + esc(alt.food.name); }).join(" · ") + "</p>" : "") +
          "<button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"add-plan-item\" data-meal-index=\"" + index + "\" data-item-index=\"" + itemIndex + "\" aria-label=\"Añadir " + esc(item.food.name) + " al registro\">Añadir</button></li>";
      }).join("") + "</ul>" : "<p class=\"nutri-empty-inline\">No hay una combinación disponible para esta comida con tus filtros actuales.</p>") +
      "<div class=\"nutri-meal-foot\"><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"meal-variant\" data-meal=\"" + esc(meal.slot) + "\">Cambiar plato</button><p class=\"muted\">P " + fmt1(total.protein) + " g · H " + fmt1(total.carbs) + " g · G " + fmt1(total.fat) + " g</p>" + (meal.items.length ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"add-meal\" data-meal-index=\"" + index + "\">Añadir este menú</button>" : "") + "</div>" +
      "</article>";
  }

  function renderPlanTotal(plan) {
    const totals = plan.totals || zeroTotals();
    const target = plan.targets || zeroTotals();
    const pct = target.kcal > 0 ? Math.round(totals.kcal / target.kcal * 100) : 0;
    const difference = Math.round(totals.kcal - target.kcal);
    return "<div class=\"card nutri-plan-total\"><div><p class=\"eyebrow\">Propuesta completa</p><p class=\"nutri-plan-total-value\">" + fmt(totals.kcal) + " kcal <span class=\"muted\">de " + fmt(target.kcal) + " kcal (" + pct + " %)</span></p></div>" +
      "<p class=\"muted\">P " + fmt1(totals.protein) + " g · H " + fmt1(totals.carbs) + " g · G " + fmt1(totals.fat) + " g</p>" +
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
    return fmt(macros.kcal) + " kcal · P " + fmt1(macros.protein) + " · H " + fmt1(macros.carbs) + " · G " + fmt1(macros.fat);
  }

  function renderLogRow(entry, date) {
    const id = String(entry.id);
    const free = !isObj(entry.per100);
    const meal = normalizeMeal(entry.meal);
    const food = entry.foodId ? findFood(ns, String(entry.foodId)) : null;
    const name = entry.name || "Alimento";
    return "<li class=\"nutri-log-row\"><div class=\"nutri-log-name\"><strong>" + esc(name) + (free ? " <span class=\"nutri-badge nutri-badge-soft\">Comida libre</span>" : "") + "</strong><span class=\"muted\" data-region=\"row:" + esc(id) + "\">" + esc(rowMacrosText(entry)) + "</span></div>" +
      (free ? "<span class=\"nutri-log-nogram\" aria-hidden=\"true\"></span>" : "<label class=\"nutri-field nutri-log-grams\" for=\"log-grams-" + esc(id) + "\">Gramos<input id=\"log-grams-" + esc(id) + "\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"3000\" step=\"1\" value=\"" + esc(valueOf(entry.grams)) + "\" data-action=\"log-grams\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Gramos de " + esc(name) + "\"></label>") +
      "<label class=\"nutri-field nutri-log-meal\" for=\"log-meal-" + esc(id) + "\">Comida<select id=\"log-meal-" + esc(id) + "\" data-action=\"log-meal\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Comida de " + esc(name) + "\">" + slotOptionsHTML(meal) + "</select></label>" +
      "<div class=\"nutri-log-actions\">" + (food ? favButton(food, true, id) : "") +
      "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"log-delete\" data-date=\"" + esc(date) + "\" data-entry-id=\"" + esc(id) + "\" aria-label=\"Eliminar " + esc(name) + " del registro\">Eliminar</button></div></li>";
  }

  function favButton(food, compact, entryId) {
    const on = ns.favorites.indexOf(food.id) >= 0;
    return "<button class=\"nutri-star" + (on ? " is-on" : "") + (compact ? " nutri-star-compact" : "") + "\" type=\"button\" data-action=\"toggle-fav\" data-food-id=\"" + esc(food.id) + "\"" + (entryId ? " data-entry-id=\"" + esc(entryId) + "\"" : "") + " aria-pressed=\"" + (on ? "true" : "false") + "\" aria-label=\"Favorito: " + esc(food.name) + "\"><span aria-hidden=\"true\">" + (on ? "★" : "☆") + "</span>" + (compact ? "" : "<span class=\"nutri-star-text\">Favorito</span>") + "</button>";
  }

  function entriesInner(date) {
    const entries = entriesOf(date);
    if (!entries.length) {
      return "<div class=\"card nutri-empty\"><h4>El registro está vacío</h4><p>Añade alimentos arriba, copia otro día o vuelve a la propuesta del día para registrar una comida completa.</p><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"nav\" data-view=\"today\">Ver propuesta</button></div>";
    }
    return "<div class=\"nutri-log-groups\">" + ALL_SLOTS.map(function (slot) {
      const rows = entries.filter(function (entry) { return normalizeMeal(entry.meal) === slot; });
      if (!rows.length) return "";
      const total = sumLog(rows);
      return "<div class=\"card nutri-log-group\"><h4>" + esc(SLOTS[slot].label) + " <span class=\"muted nutri-group-kcal\">" + fmt(total.kcal) + " kcal</span></h4><ul class=\"nutri-log-list\">" + rows.map(function (entry) { return renderLogRow(entry, date); }).join("") + "</ul></div>";
    }).join("") + "</div>";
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
    const copyFrom = validDate(ui.copyFrom) && ui.copyFrom !== date ? ui.copyFrom : shiftDate(date, -1);
    const dateControls = "<div class=\"nutri-date-nav\"><button class=\"btn nutri-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"log-shift\" data-by=\"-1\" aria-label=\"Día anterior\">‹</button>" +
      "<label class=\"nutri-field nutri-date-field\" for=\"nutri-log-date\">Fecha<input id=\"nutri-log-date\" type=\"date\" value=\"" + esc(date) + "\" data-action=\"log-date\"></label>" +
      "<button class=\"btn nutri-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"log-shift\" data-by=\"1\" aria-label=\"Día siguiente\">›</button></div>";
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-log-title\">" +
      sectionHead("Registro real", "nutri-log-title", "Lo que has comido", "Se suma todo lo que añadas. Puedes editar gramos, cambiar la comida o eliminar cada entrada.", dateControls) +
      (date !== currentDate() ? "<p class=\"nutri-callout nutri-callout-soft\">Estás viendo otra fecha (" + esc(dayLabel(day)) + "). Los objetivos se estiman con tu calendario de entrenamiento.</p>" : "") +
      "<div data-region=\"summary\">" + summaryHTML(summary) + "</div>" +
      "<div data-region=\"suggest\">" + suggestionInner(date) + "</div>" +
      "<div class=\"card nutri-quick\"><h3 id=\"nutri-add-title\">Añadir al registro</h3>" +
      "<label class=\"nutri-field nutri-quick-meal\" for=\"nutri-log-meal\">Añadir a<select id=\"nutri-log-meal\" name=\"meal\" data-action=\"log-meal-pref\">" + slotOptionsHTML(ui.logMeal) + "</select></label>" +
      "<div data-region=\"quick\">" + quickInner() + "</div>" +
      "<form class=\"nutri-form nutri-log-form\" data-form=\"log-add\" aria-labelledby=\"nutri-add-title\" novalidate><h4>Buscar en el catálogo</h4><div class=\"nutri-grid2\">" +
      "<label class=\"nutri-field\" for=\"nutri-log-food\">Alimento<select id=\"nutri-log-food\" name=\"foodId\">" + foodOptionsHTML("") + "</select></label>" +
      "<label class=\"nutri-field\" for=\"nutri-log-grams\">Cantidad (g)<input id=\"nutri-log-grams\" name=\"grams\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"3000\" step=\"1\" value=\"100\"></label>" +
      "</div><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Añadir al registro</button></form></div>" +
      "<details class=\"card nutri-folds\" data-key=\"free\"" + (ui.open.free ? " open" : "") + "><summary>Comida libre (kcal y macros a mano)</summary>" +
      "<form class=\"nutri-form\" data-form=\"free-meal\" aria-label=\"Comida libre\" novalidate><p class=\"muted\">Para algo que no esté en el catálogo, escribe el total de lo que comiste (no por 100 g). Suma a tus totales del día.</p>" +
      "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"free-name\">Nombre (opcional)<input id=\"free-name\" name=\"name\" type=\"text\" maxlength=\"80\" placeholder=\"Comida libre\"></label>" +
      "<label class=\"nutri-field\" for=\"free-meal\">Comida<select id=\"free-meal\" name=\"meal\">" + slotOptionsHTML(ui.logMeal) + "</select></label></div>" +
      "<div class=\"nutri-grid4\"><label class=\"nutri-field\" for=\"free-kcal\">Energía (kcal)<input id=\"free-kcal\" name=\"kcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"10000\" step=\"1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-protein\">Proteína (g)<input id=\"free-protein\" name=\"protein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-carbs\">Hidratos (g)<input id=\"free-carbs\" name=\"carbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label>" +
      "<label class=\"nutri-field\" for=\"free-fat\">Grasa (g)<input id=\"free-fat\" name=\"fat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"0.1\"></label></div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Añadir comida libre</button></form></details>" +
      "<details class=\"card nutri-folds\" data-key=\"copy\"" + (ui.open.copy ? " open" : "") + "><summary>Copiar de otro día</summary>" +
      "<form class=\"nutri-form\" data-form=\"copy-day\" aria-label=\"Copiar registro de otro día\" novalidate><p class=\"muted\">Copia todo el registro de un día al " + esc(lowerFirst(displayDate(date))) + ".</p>" +
      "<label class=\"nutri-field nutri-copy-from\" for=\"nutri-copy-from\">Copiar desde<input id=\"nutri-copy-from\" name=\"from\" type=\"date\" value=\"" + esc(copyFrom) + "\" data-action=\"copy-from\"></label>" +
      "<p class=\"muted\" data-region=\"copyinfo\">" + esc(copyInfoInner(copyFrom)) + "</p>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p>" +
      "<div class=\"nutri-actions\"><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"copy-yesterday\">Copiar de ayer</button><button class=\"btn\" type=\"submit\">Copiar el día elegido</button></div></form></details>" +
      sectionHead("", "nutri-entries-title", "Registrado el " + lowerFirst(displayDate(date)), "") +
      "<div data-region=\"entries\">" + entriesInner(date) + "</div>" +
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
    const nav = "<div class=\"nutri-date-nav\"><button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"week-shift\" data-by=\"-7\">Semana anterior</button>" +
      "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"week-shift\" data-by=\"7\"" + (end >= todayReal ? " disabled" : "") + ">Semana siguiente</button></div>";
    let stats = "";
    if (summary.loggedDays) {
      stats = "<div class=\"grid nutri-summary\">" +
        statCard("Calorías (media)", summary.avg.kcal, summary.avgTargets.kcal, "kcal") +
        statCard("Proteína (media)", summary.avg.protein, summary.avgTargets.protein, "g") +
        statCard("Hidratos (media)", summary.avg.carbs, summary.avgTargets.carbs, "g") +
        statCard("Grasa (media)", summary.avg.fat, summary.avgTargets.fat, "g") +
        "</div>";
    }
    const water = summary.waterDays
      ? "<div class=\"card nutri-stat nutri-week-water\"><p class=\"eyebrow\">Agua (media)</p><p class=\"nutri-stat-value\">" + fmt(summary.waterAvg) + "<span> / " + fmt(avgWaterTarget) + " ml</span></p>" + progressBar("Agua media", summary.waterAvg, avgWaterTarget, "ml", "nutri-bar-water") + "<p class=\"muted\">Media de los " + summary.waterDays + (summary.waterDays === 1 ? " día" : " días") + " con agua anotada.</p></div>"
      : "<div class=\"card nutri-stat nutri-week-water\"><p class=\"eyebrow\">Agua (media)</p><p class=\"muted\">Sin agua anotada esta semana. Usa los botones de «Hoy».</p></div>";
    const rows = history.map(function (item) {
      const day = dayForDate(ctx, ns, item.date);
      const pct = item.targets.kcal > 0 ? clamp(item.kcal / item.targets.kcal * 100, 0, 100) : 0;
      const label = displayDate(item.date);
      const open = "<button class=\"btn nutri-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"week-open\" data-date=\"" + esc(item.date) + "\" aria-label=\"Ver el registro de " + esc(label) + "\">Ver</button>";
      const numbers = item.logged
        ? "<td>" + fmt(item.kcal) + " <span class=\"muted\">/ " + fmt(item.targets.kcal) + "</span><span class=\"nutri-minibar\" aria-hidden=\"true\"><span style=\"width:" + Math.round(pct) + "%\"></span></span></td><td>" + fmt(item.protein) + " g</td><td>" + fmt(item.carbs) + " g</td><td>" + fmt(item.fat) + " g</td>"
        : "<td colspan=\"4\" class=\"nutri-nolog\">Sin registro</td>";
      return "<tr" + (item.date === currentDate() ? " class=\"is-current-day\"" : "") + "><th scope=\"row\">" + esc(shortDate(item.date)) + "</th><td>" + esc(dayLabel(day)) + "</td>" + numbers + "<td>" + (item.waterMl ? fmt(item.waterMl) + " ml" : "—") + "</td><td>" + open + "</td></tr>";
    }).join("");
    return "<section class=\"nutri-view\" aria-labelledby=\"nutri-week-title\">" +
      sectionHead("Semana", "nutri-week-title", "Resumen de 7 días", "Del " + displayDate(start).toLowerCase() + " al " + displayDate(end).toLowerCase() + ". Las medias solo cuentan los días con registro.", nav) +
      "<div class=\"nutri-week-days card\"><p class=\"nutri-week-count\"><strong>" + summary.loggedDays + " de " + summary.days + "</strong> días con registro</p>" + progressBar("Días con registro", summary.loggedDays, summary.days, "días") + "</div>" +
      (summary.loggedDays ? stats : "<p class=\"nutri-callout nutri-callout-soft\">No hay comidas registradas en estos 7 días. Registra lo que comas en «Registro» para ver tus medias.</p>") +
      water +
      "<div class=\"card\"><h4>Día a día</h4><div class=\"nutri-table-wrap\" role=\"region\" aria-label=\"Tabla de los últimos 7 días\" tabindex=\"0\"><table class=\"nutri-table nutri-week-table\"><caption class=\"nutri-sr\">Calorías, macros y agua de cada día, con su objetivo de calorías</caption><thead><tr><th scope=\"col\">Día</th><th scope=\"col\">Tipo</th><th scope=\"col\">kcal / objetivo</th><th scope=\"col\">Proteína</th><th scope=\"col\">Hidratos</th><th scope=\"col\">Grasa</th><th scope=\"col\">Agua</th><th scope=\"col\"><span class=\"nutri-sr\">Acción</span></th></tr></thead><tbody>" + rows + "</tbody></table></div></div>" +
      "</section>";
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
    return "<article class=\"card nutri-food" + (unsafe ? " nutri-food-unsafe" : "") + (avoided ? " is-avoided" : "") + "\" data-food-item data-group=\"" + esc(food.group) + "\" data-custom=\"" + (isCustom ? "true" : "false") + "\" data-fav=\"" + (fav ? "true" : "false") + "\" data-search=\"" + esc(search) + "\">" +
      "<div class=\"nutri-food-head\"><div><h4>" + esc(food.name) + "</h4>" + (food.brand ? "<p class=\"muted\">" + esc(food.brand) + "</p>" : "") + "</div>" + favButton(food, false) + "</div>" +
      "<p class=\"nutri-food-macros\"><strong>" + fmt(food.kcal) + " kcal</strong> por 100 g<span>P " + fmt1(food.protein) + " g · H " + fmt1(food.carbs) + " g · G " + fmt1(food.fat) + " g</span></p>" +
      "<div class=\"nutri-badges\"><span class=\"nutri-badge\">" + esc(groupLabel(food.group)) + "</span><span class=\"nutri-badge nutri-badge-soft\">" + esc(roleLabel(food.role)) + "</span><span class=\"nutri-badge nutri-badge-soft\">" + esc(dietLabel(food)) + "</span>" + (food.source === "openfoodfacts" ? "<span class=\"nutri-badge nutri-badge-soft\">Open Food Facts</span>" : "") + (isCustom ? "<span class=\"nutri-badge nutri-badge-soft\">Mío</span>" : "") + "</div>" +
      (allergenText.length ? "<p class=\"nutri-food-allergens\">Contiene: " + esc(allergenText.join(", ")) + "</p>" : "") +
      (traceText.length ? "<p class=\"nutri-food-allergens\">Puede contener trazas de: " + esc(traceText.join(", ")) + "</p>" : "") +
      (unsafe ? "<p class=\"nutri-alert-inline\">No apto para tus alergias: " + esc(allergenNames(conflicts.concat(traceConflicts)).join(", ") || "coincide con lo que has escrito") + ". No se usará en las sugerencias.</p>" : "") +
      (avoided ? "<p class=\"nutri-muted-inline\">Lo has marcado para evitar. No aparecerá en las propuestas.</p>" : "") +
      "<div class=\"nutri-food-actions\"><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"toggle-avoid\" data-food-id=\"" + esc(food.id) + "\">" + (avoided ? "Volver a permitir" : "Evitar en propuestas") + "</button>" +
      (isCustom && food.kind === "unknown" ? "<button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"toggle-dietok\" data-food-id=\"" + esc(food.id) + "\" aria-pressed=\"" + (food.dietOk ? "true" : "false") + "\">Apto para mi dieta</button>" : "") +
      (isCustom ? "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"delete-custom\" data-food-id=\"" + esc(food.id) + "\" aria-label=\"Eliminar " + esc(food.name) + "\">Eliminar</button>" : "") + "</div>" +
      "</article>";
  }

  function productSafety(product) { return productAllergyCheck(product, ns.prefs); }

  function renderBarcodeStatus() {
    const b = ui.barcode;
    if (b.status === "loading") return "<p class=\"nutri-loading\" role=\"status\">Consultando Open Food Facts…</p>";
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
        "<p class=\"nutri-food-macros\"><strong>" + fmt(p.kcal) + " kcal</strong> por 100 g<span>P " + fmt1(p.protein) + " g · H " + fmt1(p.carbs) + " g · G " + fmt1(p.fat) + " g</span></p>" +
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
      "<div class=\"card\"><h4>Código de barras</h4><p class=\"muted\">Consulta Open Food Facts. Si el producto no aparece o faltan datos, puedes completarlo a mano con la etiqueta.</p><form data-form=\"barcode-search\" novalidate><label class=\"nutri-field\" for=\"nutri-barcode\">Código de barras (8–14 dígitos)<input id=\"nutri-barcode\" name=\"barcode\" type=\"text\" inputmode=\"numeric\" autocomplete=\"off\" value=\"" + esc(ui.barcode.barcode || "") + "\" maxlength=\"14\"></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Buscar producto</button></form><div data-region=\"barcode\">" + renderBarcodeStatus() + "</div></div>" +
      "<details class=\"card nutri-folds\" data-key=\"manual\"" + (ui.open.manual ? " open" : "") + "><summary>Añadir un alimento a mano</summary>" + renderFoodForm({ mode: "manual", prefix: "man", heading: "Nuevo alimento", submit: "Guardar en mis alimentos", source: "manual" }) + "</details>" +
      sectionHead("Mis alimentos", "nutri-custom-title", "Personalizados", "", "<span class=\"nutri-badge\">" + custom.length + "</span>") +
      (custom.length ? "<div class=\"nutri-food-grid\">" + custom.map(function (food) { return renderFoodCard(food, true); }).join("") + "</div>" : "<p class=\"muted\">Todavía no has añadido alimentos. Los productos de código de barras y los manuales aparecerán aquí.</p>") +
      sectionHead("Catálogo base", "nutri-catalog-title", "Alimentos de referencia", "", "<span class=\"nutri-badge\" data-food-count role=\"status\">" + catalog.length + " alimentos</span>") +
      "<div class=\"nutri-food-tools\"><label class=\"nutri-field\" for=\"nutri-food-search\">Buscar<input id=\"nutri-food-search\" type=\"search\" placeholder=\"pollo, avena, tofu…\" value=\"" + esc(ui.foodQuery) + "\" data-action=\"food-search\"></label><label class=\"nutri-field\" for=\"nutri-food-group\">Grupo<select id=\"nutri-food-group\" data-action=\"food-group\"><option value=\"\">Todos</option>" + groupKeys.map(function (group) { return "<option value=\"" + esc(group) + "\"" + selected(ui.foodGroup, group) + ">" + esc(GROUPS[group].label) + "</option>"; }).join("") + "</select></label>" +
      "<label class=\"nutri-inline-check nutri-food-favs\" for=\"nutri-food-favs\"><input id=\"nutri-food-favs\" type=\"checkbox\" data-action=\"food-favs\"" + checked(ui.foodFavs) + "> Solo favoritos</label></div>" +
      "<div class=\"nutri-food-grid\">" + catalog.map(function (food) { return renderFoodCard(food, false); }).join("") + "</div>" +
      "<p class=\"nutri-source-note\">Fuentes de alérgenos: " + evidenceLinks(["aesan", "efsa"]) + ". Datos de productos: " + evidenceLinks(["off"]) + ". Revisa siempre el etiquetado físico.</p>" +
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
      "<form class=\"card nutri-form\" data-form=\"targets\" aria-label=\"Objetivos de macros\" novalidate><div class=\"nutri-grid3\">" +
      "<label class=\"nutri-field\" for=\"nutri-weight\">Peso (kg)<input id=\"nutri-weight\" name=\"weight\" type=\"number\" inputmode=\"decimal\" min=\"30\" max=\"250\" step=\"0.1\" value=\"" + esc(valueOf(weightValue)) + "\" required aria-required=\"true\"></label>" +
      "<label class=\"nutri-field\" for=\"nutri-goal\">Objetivo<select id=\"nutri-goal\" name=\"goal\">" + optionMap(GOALS, prefs.goal) + "</select></label>" +
      "<fieldset class=\"nutri-fieldset nutri-fieldset-inline\"><legend>Modo</legend><label class=\"nutri-inline-check\" for=\"nutri-mode-auto\"><input id=\"nutri-mode-auto\" type=\"radio\" name=\"targetMode\" value=\"auto\"" + checked(prefs.targetMode !== "manual") + " data-action=\"target-mode\"> Automático</label><label class=\"nutri-inline-check\" for=\"nutri-mode-manual\"><input id=\"nutri-mode-manual\" type=\"radio\" name=\"targetMode\" value=\"manual\"" + checked(prefs.targetMode === "manual") + " data-action=\"target-mode\"> Manual</label></fieldset>" +
      "</div><div class=\"nutri-grid4 nutri-manual-targets" + (prefs.targetMode === "manual" ? "" : " is-hidden") + "\"><label class=\"nutri-field\" for=\"nutri-target-kcal\">kcal<input id=\"nutri-target-kcal\" name=\"targetKcal\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"8000\" step=\"10\" value=\"" + esc(valueOf(manual.kcal || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-protein\">Proteína (g)<input id=\"nutri-target-protein\" name=\"targetProtein\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"400\" step=\"1\" value=\"" + esc(valueOf(manual.protein || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-carbs\">Hidratos (g)<input id=\"nutri-target-carbs\" name=\"targetCarbs\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"1000\" step=\"1\" value=\"" + esc(valueOf(manual.carbs || "")) + "\"></label><label class=\"nutri-field\" for=\"nutri-target-fat\">Grasa (g)<input id=\"nutri-target-fat\" name=\"targetFat\" type=\"number\" inputmode=\"decimal\" min=\"0\" max=\"300\" step=\"1\" value=\"" + esc(valueOf(manual.fat || "")) + "\"></label></div>" +
      "<p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Guardar objetivos</button></form>" +
      (low || high ? "<p class=\"nutri-callout nutri-callout-warning\">El objetivo calculado queda " + (low ? "por debajo de 1.400 kcal" : "por encima de 4.500 kcal") + ". Revisa el peso, el objetivo y consulta con un profesional de nutrición.</p>" : "") +
      "<div class=\"card\"><h4>Objetivos por tipo de día</h4><p class=\"muted\">La carga y el tipo de sesión cambian los hidratos. La proteína se mantiene relativamente estable.</p><div class=\"nutri-table-wrap\" role=\"region\" aria-label=\"Tabla de objetivos por tipo de día\" tabindex=\"0\"><table class=\"nutri-table\"><caption class=\"nutri-sr\">Objetivos de macros y agua por tipo de día</caption><thead><tr><th scope=\"col\">Día</th><th scope=\"col\">kcal</th><th scope=\"col\">Proteína</th><th scope=\"col\">Hidratos</th><th scope=\"col\">Grasa</th><th scope=\"col\">Agua</th></tr></thead><tbody>" + Object.keys(DAYS).map(function (day) { const t = targetsFor(profile(), prefs, day); return "<tr" + (day === currentDay() ? " class=\"is-current-day\"" : "") + "><th scope=\"row\">" + esc(DAYS[day].label) + "</th><td>" + fmt(t.kcal) + "</td><td>" + fmt(t.protein) + " g</td><td>" + fmt(t.carbs) + " g</td><td>" + fmt(t.fat) + " g</td><td>" + fmt(waterTarget(profile(), day)) + " ml</td></tr>"; }).join("") + "</tbody></table></div></div>" +
      "<details class=\"card nutri-folds\" data-key=\"how\"" + (ui.open.how ? " open" : "") + "><summary>Cómo se calculan</summary><p>Proteína aproximada de 1,5–1,8 g/kg, grasa de 0,8–1,0 g/kg e hidratos de 3–7 g/kg según la carga del día. El objetivo de composición ajusta hidratos y grasa de forma moderada. Las kcal se calculan a partir de los macros. El agua se estima en unos 35 ml por kg, con 500 ml más los días de fútbol, partido o fuerza.</p><p>Referencias: " + evidenceLinks(["acsm", "protein", "who"]) + ".</p></details>" +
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
        return "<article class=\"card nutri-supp\"><div class=\"nutri-supp-head\"><div><h4>" + esc(entry.name || meta.name) + "</h4><p class=\"muted\">" + esc(meta.short || "Registro personal") + "</p></div><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"supplement-toggle\" data-sup-id=\"" + safeId + "\" aria-pressed=\"" + (entry.enabled ? "true" : "false") + "\" aria-label=\"" + (entry.enabled ? "Pausar" : "Activar") + " " + esc(entry.name || meta.name) + "\">" + (entry.enabled ? "Pausar" : "Activar") + "</button></div>" +
          (meta.caution ? "<p class=\"nutri-warning\">" + esc(meta.caution) + "</p>" : "") +
          "<div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"supp-dose-" + safeId + "\">Dosis o pauta<input id=\"supp-dose-" + safeId + "\" type=\"text\" maxlength=\"120\" value=\"" + esc(entry.dose) + "\" placeholder=\"" + esc(meta.dose || "Según etiqueta") + "\" data-action=\"supplement-dose\" data-sup-id=\"" + safeId + "\"></label><label class=\"nutri-field\" for=\"supp-notes-" + safeId + "\">Notas<input id=\"supp-notes-" + safeId + "\" type=\"text\" maxlength=\"240\" value=\"" + esc(entry.notes) + "\" placeholder=\"Cuándo, por qué, cómo lo toleras\" data-action=\"supplement-notes\" data-sup-id=\"" + safeId + "\"></label></div>" +
          "<div class=\"nutri-supp-foot\">" + (meta.evidence ? "<span class=\"muted\">" + evidenceLinks([meta.evidence]) + "</span>" : "<span class=\"muted\">Sin ficha de evidencia asociada.</span>") + "<button class=\"btn nutri-btn-small nutri-btn-danger\" type=\"button\" data-action=\"supplement-remove\" data-sup-id=\"" + safeId + "\" aria-label=\"Quitar " + esc(entry.name || meta.name) + "\">Quitar</button></div></article>";
      }).join("") + "</div>" : "<p class=\"muted\">No has añadido suplementos. Puedes dejarlo vacío: la comida cubre lo principal.</p>") +
      sectionHead("", "nutri-supp-catalog-title", "Añadir del catálogo", "") + "<div class=\"nutri-supp-catalog\">" + SUPPLEMENTS.filter(function (meta) { return !list.some(function (entry) { return entry.id === meta.id; }); }).map(function (meta) {
        return "<article class=\"card nutri-supp-mini\"><h4>" + esc(meta.name) + "</h4><p class=\"muted\">" + esc(meta.short) + "</p><p class=\"nutri-supp-dose\">" + esc(meta.dose) + "</p><button class=\"btn nutri-btn-small\" type=\"button\" data-action=\"supplement-add\" data-sup-id=\"" + esc(meta.id) + "\" aria-label=\"Añadir " + esc(meta.name) + "\">Añadir</button></article>";
      }).join("") + "</div>" +
      "<details class=\"card nutri-folds\" data-key=\"supp-custom\"" + (ui.open["supp-custom"] ? " open" : "") + "><summary>Añadir otro suplemento</summary><form class=\"nutri-form\" data-form=\"supplement-custom\" aria-label=\"Añadir otro suplemento\" novalidate><div class=\"nutri-grid2\"><label class=\"nutri-field\" for=\"nutri-custom-supp\">Nombre<input id=\"nutri-custom-supp\" name=\"name\" type=\"text\" maxlength=\"100\" required aria-required=\"true\"></label><label class=\"nutri-field\" for=\"nutri-custom-supp-dose\">Dosis o pauta<input id=\"nutri-custom-supp-dose\" name=\"dose\" type=\"text\" maxlength=\"120\"></label></div><label class=\"nutri-field\" for=\"nutri-custom-supp-notes\">Notas<textarea id=\"nutri-custom-supp-notes\" name=\"notes\" rows=\"2\" maxlength=\"240\"></textarea></label><p class=\"nutri-form-error\" data-form-error role=\"alert\"></p><button class=\"btn\" type=\"submit\">Añadir suplemento</button></form></details>" +
      "<p class=\"nutri-source-note\">Evidencia: " + evidenceLinks(["ais", "creatine", "caffeine"]) + ". La evidencia no convierte un suplemento en necesario.</p>" +
      "</section>";
  }

  // --- Configuración inicial ---------------------------------------------------------

  function renderOnboarding() {
    const step = clamp(ui.onboardStep, 0, 2);
    const draft = ui.draft;
    const titles = ["Disponibilidad", "Alergias y gustos", "Objetivos y suplementos"];
    return "<section class=\"nutri-view nutri-onboard\" aria-labelledby=\"nutri-onboard-title\">" +
      "<div class=\"nutri-onboard-head\"><p class=\"eyebrow\">" + (ui.onboardEditing ? "Preferencias" : "Primeros pasos") + "</p><h3 id=\"nutri-onboard-title\" tabindex=\"-1\">" + (ui.onboardEditing ? "Ajusta tu nutrición" : "Configura tu nutrición") + "</h3><p class=\"muted\">Tres pasos cortos. Podrás cambiarlo después. Nada de esto es una pauta médica.</p></div>" +
      "<ol class=\"nutri-steps\" aria-label=\"Progreso de configuración\">" + titles.map(function (title, index) {
        return "<li" + (index === step ? " aria-current=\"step\" class=\"is-active\"" : index < step ? " class=\"is-done\"" : "") + "><span aria-hidden=\"true\">" + (index + 1) + "</span>" + esc(title) + (index === step ? "<span class=\"nutri-sr\"> (paso actual, " + (index + 1) + " de 3)</span>" : "") + "</li>";
      }).join("") + "</ol>" +
      (ui.onboardError ? "<p class=\"nutri-callout nutri-callout-warning\" role=\"alert\">" + esc(ui.onboardError) + "</p>" : "") +
      (step === 0 ? renderOnboardStep0(draft) : step === 1 ? renderOnboardStep1(draft) : renderOnboardStep2(draft)) +
      "<div class=\"nutri-onboard-actions\">" + (step > 0 ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"onb-back\">Atrás</button>" : "<span></span>") + "<div class=\"nutri-actions-right\">" + (ui.onboardEditing ? "<button class=\"btn nutri-btn-ghost\" type=\"button\" data-action=\"onb-cancel\">Cancelar</button>" : "") + (step < 2 ? "<button class=\"btn\" type=\"button\" data-action=\"onb-next\">Continuar</button>" : "<button class=\"btn\" type=\"button\" data-action=\"onb-finish\">" + (ui.onboardEditing ? "Guardar preferencias" : "Crear mi plan") + "</button>") + "</div></div>" +
      "<p class=\"nutri-source-note\">Alergias: " + evidenceLinks(["aesan", "efsa"]) + ". Si tienes una alergia grave, sigue tu plan médico y lleva la medicación indicada.</p>" +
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
      "<p class=\"nutri-callout nutri-callout-warning\"><strong>Importante:</strong> el filtro automático es una ayuda, no una garantía. Revisa siempre la etiqueta, evita la contaminación cruzada y consulta a un profesional si tu alergia es grave. Fuentes: " + evidenceLinks(["aesan", "efsa"]) + ".</p></fieldset>" +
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
      "<p class=\"nutri-callout\"><strong>Suplementos:</strong> no son obligatorios. La creatina y la cafeína tienen buena evidencia en rendimiento, pero no son necesarias para todo el mundo. Evita combinar dosis altas sin supervisión. " + evidenceLinks(["ais", "creatine", "caffeine"]) + "</p>" +
      "</div>";
  }

  // --- Estructura general ------------------------------------------------------------------

  const NAV_ITEMS = [["today", "Hoy"], ["log", "Registro"], ["week", "Semana"], ["foods", "Alimentos"], ["targets", "Objetivos"], ["supplements", "Suplementos"], ["prefs", "Preferencias"]];

  function navHTML() {
    return NAV_ITEMS.map(function (item) {
      const active = ui.view === item[0];
      const action = item[0] === "prefs" ? "edit-prefs" : "nav";
      return "<button class=\"nutri-nav-btn" + (active ? " is-active" : "") + "\" type=\"button\" data-action=\"" + action + "\"" + (action === "nav" ? " data-view=\"" + item[0] + "\"" : "") + (active ? " aria-current=\"page\"" : "") + ">" + esc(item[1]) + "</button>";
    }).join("");
  }

  function headHTML() {
    const onboarding = ui.view === "onboarding";
    return "<div><p class=\"eyebrow\">Nutrición</p><h2 id=\"nutri-title\" tabindex=\"-1\">" + (onboarding ? "Empieza por aquí" : "Comer para rendir") + "</h2><p class=\"nutri-context\">" + esc(displayDate(currentDate())) + " · " + esc(dayLabel(currentDay())) + "</p></div>" +
      (onboarding ? "" : "<div data-region=\"topstats\">" + topStats(currentSummary()) + "</div>");
  }

  // Avisos: error de guardado, confirmación pendiente y último aviso (con «Deshacer»).
  function noticeHTML() {
    let html = "";
    if (ui.saveError) {
      html += "<div class=\"nutri-notice nutri-notice-warning\" role=\"alert\">No se pudo guardar en este dispositivo. Los cambios siguen en pantalla; exporta una copia desde Mi perfil.</div>";
    }
    if (ui.confirm) {
      html += "<div class=\"card nutri-confirm\" role=\"alertdialog\" aria-labelledby=\"nutri-confirm-title\" aria-describedby=\"nutri-confirm-text\"><p class=\"nutri-confirm-title\" id=\"nutri-confirm-title\">" + esc(ui.confirm.title) + "</p><p id=\"nutri-confirm-text\">" + esc(ui.confirm.text) + "</p><div class=\"nutri-actions\"><button class=\"btn nutri-btn-ghost\" type=\"button\" id=\"nutri-confirm-cancel\" data-action=\"confirm-cancel\">Cancelar</button>" +
        ui.confirm.choices.map(function (choice) { return "<button class=\"btn" + (choice.danger ? " nutri-btn-danger" : "") + "\" type=\"button\" data-action=\"confirm-choice\" data-key=\"" + esc(choice.id) + "\">" + esc(choice.label) + "</button>"; }).join("") + "</div></div>";
    }
    if (ui.notice) {
      html += "<div class=\"nutri-notice nutri-notice-" + esc(ui.notice.type) + "\"><span>" + esc(ui.notice.text) + "</span>" + (ui.undo ? "<button class=\"btn nutri-btn-ghost nutri-btn-small\" type=\"button\" data-action=\"undo\">Deshacer</button>" : "") + "</div>";
    }
    return html;
  }

  function shellHTML(head, nav, notice, main) {
    return "<section class=\"nutrition\" aria-labelledby=\"nutri-title\" data-view=\"" + esc(ui.view) + "\">" +
      "<div class=\"nutri-head\" data-part=\"head\">" + head + "</div>" +
      "<nav class=\"nutri-nav\" data-part=\"nav\" aria-label=\"Secciones de nutrición\"" + (ui.view === "onboarding" ? " hidden" : "") + ">" + nav + "</nav>" +
      "<div class=\"nutri-live\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></div>" +
      "<div class=\"nutri-notices\" data-part=\"notice\">" + notice + "</div>" +
      "<div class=\"nutri-main\" data-part=\"main\">" + main + "</div>" +
      "<div class=\"nutri-footer\" role=\"note\"><p><strong>Seguridad:</strong> plan orientativo. No sustituye asesoramiento médico o dietético. Revisa etiquetas y alérgenos; si tienes una alergia grave, sigue tu plan médico.</p><p class=\"muted\">Fuentes: " + evidenceLinks(["uefa", "acsm", "protein", "off"]) + ". Los datos pueden estar incompletos o cambiar.</p></div>" +
      "</section>";
  }

  // Crea la estructura una sola vez: la región viva (aria-live) no se vuelve a crear, así que
  // los lectores de pantalla anuncian los avisos. Devuelve false si no hay un DOM real.
  function ensureShell() {
    if (els.section && typeof root.contains === "function" && root.contains(els.section)) return true;
    root.innerHTML = shellHTML("", "", "", "");
    const first = root.firstElementChild;
    if (!first || typeof first.getAttribute !== "function") { els.section = null; return false; }
    els.section = first;
    const part = function (name) { return Array.prototype.slice.call(first.children).filter(function (child) { return child.getAttribute("data-part") === name; })[0] || null; };
    els.head = part("head");
    els.nav = part("nav");
    els.notice = part("notice");
    els.main = part("main");
    els.live = first.querySelector(".nutri-live");
    return !!(els.head && els.nav && els.notice && els.main && els.live);
  }

  function viewHTML() {
    switch (ui.view) {
      case "onboarding": return renderOnboarding();
      case "log": return renderLog();
      case "week": return renderWeek();
      case "foods": return renderFoods();
      case "targets": return renderTargets();
      case "supplements": return renderSupplements();
      default: return renderToday();
    }
  }

  // --- Foco y regiones --------------------------------------------------------------------------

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

  function restoreFocus(saved, fallbackSelector) {
    let target = null;
    if (saved) {
      const candidates = root.querySelectorAll("button, input, select, textarea, summary, a, [tabindex]");
      for (let i = 0; i < candidates.length; i += 1) {
        if (focusKeyOf(candidates[i]) === saved.key && !candidates[i].disabled && !candidates[i].hidden) { target = candidates[i]; break; }
      }
    }
    if (!target && fallbackSelector) target = root.querySelector(fallbackSelector);
    if (!target) return;
    focusElement(target);
    if (saved && saved.start !== null && saved.start !== undefined && target.setSelectionRange && typeof document !== "undefined" && target === document.activeElement) {
      try { target.setSelectionRange(saved.start, saved.end); } catch (error) { /* los inputs numéricos no lo permiten */ }
    }
  }

  // Renderiza todo. `focus` (selector) fuerza el foco; si no, se conserva el elemento activo.
  function render(options) {
    if (!mounted) return;
    options = options || {};
    if (!ensureShell()) {
      root.innerHTML = shellHTML(headHTML(), ui.view === "onboarding" ? "" : navHTML(), noticeHTML(), viewHTML());
      return;
    }
    const saved = options.focus ? null : captureFocus();
    els.section.setAttribute("data-view", ui.view);
    els.head.innerHTML = headHTML();
    els.nav.hidden = ui.view === "onboarding";
    els.nav.innerHTML = ui.view === "onboarding" ? "" : navHTML();
    els.notice.innerHTML = noticeHTML();
    els.main.innerHTML = viewHTML();
    if (ui.view === "foods") applyFoodFilter();
    if (options.focus) restoreFocus(null, options.focus);
    else restoreFocus(saved, options.fallback);
  }

  function regionElement(name) {
    const nodes = root.querySelectorAll("[data-region]");
    for (let i = 0; i < nodes.length; i += 1) if (nodes[i].getAttribute("data-region") === name) return nodes[i];
    return null;
  }

  function regionHTML(name) {
    if (name === "topstats") return topStats(currentSummary());
    if (name === "summary") {
      const date = ui.view === "log" ? logDate() : currentDate();
      const day = ui.view === "log" ? dayForDate(ctx, ns, date) : currentDay();
      return summaryHTML(summaryForDate(ns, profile(), date, day));
    }
    if (name === "suggest") return suggestionInner(ui.view === "log" ? logDate() : currentDate());
    if (name === "hydration") return hydrationInner();
    if (name === "entries") return entriesInner(logDate());
    if (name === "quick") return quickInner();
    if (name === "copyinfo") return esc(copyInfoInner(ui.copyFrom));
    if (name === "barcode") return renderBarcodeStatus();
    if (name.indexOf("row:") === 0) {
      const id = name.slice(4);
      const entry = entriesOf(logDate()).filter(function (item) { return String(item.id) === id; })[0];
      return entry ? esc(rowMacrosText(entry)) : null;
    }
    return null;
  }

  // Actualiza solo las zonas indicadas (sin tocar el resto de la vista ni el foco).
  function updateRegions(names, fallback) {
    const saved = captureFocus();
    names.forEach(function (name) {
      const element = regionElement(name);
      const html = element ? regionHTML(name) : null;
      if (element && html !== null) element.innerHTML = html;
    });
    restoreFocus(saved, fallback);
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

  function validateOnboardingStep(step) {
    if (step === 0) {
      if (!ui.draft.availability.length) return "Elige al menos un grupo de alimentos disponible.";
      const prefs = draftToPrefs(ui.draft);
      const pool = filterFoods(allFoods(ns), prefs);
      if (!pool.some(function (food) { return food.role === "protein"; })) return "Con esta combinación no hay una fuente de proteína compatible. Activa legumbres, huevos o lácteos, carne o pescado, o revisa los alérgenos.";
      if (!pool.some(function (food) { return food.role === "carb"; })) return "Con esta combinación no hay una fuente de hidratos compatible. Activa cereales, tubérculos o fruta.";
    }
    if (step === 1) {
      const pool = filterFoods(allFoods(ns), draftToPrefs(ui.draft));
      if (!pool.some(function (food) { return food.role === "protein"; })) return "Tus alergias dejan sin fuentes de proteína al plan. Revisa las alergias o activa más grupos de alimentos.";
      if (!pool.some(function (food) { return food.role === "carb"; })) return "Tus alergias dejan sin fuentes de hidratos al plan. Revisa las alergias o activa más grupos de alimentos.";
    }
    if (step === 2) {
      const weight = num(ui.draft.weight, 0);
      if (weight < 30 || weight > 250) return "Introduce un peso entre 30 y 250 kg.";
      if (!ui.draft.ack) return "Marca la casilla para confirmar que entiendes el carácter orientativo del plan.";
    }
    return "";
  }

  function onboardingStepFocus() { return "#nutri-onboard-title"; }

  function onboardingNext() {
    collectOnboarding();
    const error = validateOnboardingStep(ui.onboardStep);
    if (error) { ui.onboardError = error; render({ focus: ".nutri-onboard [role=\"alert\"]" }); return; }
    ui.onboardError = "";
    ui.onboardStep = Math.min(2, ui.onboardStep + 1);
    render({ focus: onboardingStepFocus() });
    announce("Paso " + (ui.onboardStep + 1) + " de 3.");
  }

  function onboardingBack() {
    collectOnboarding();
    ui.onboardError = "";
    ui.onboardStep = Math.max(0, ui.onboardStep - 1);
    render({ focus: onboardingStepFocus() });
    announce("Paso " + (ui.onboardStep + 1) + " de 3.");
  }

  function finishOnboarding() {
    collectOnboarding();
    const errors = [validateOnboardingStep(0), validateOnboardingStep(1), validateOnboardingStep(2)];
    const firstBad = errors.findIndex(Boolean);
    if (firstBad >= 0) {
      ui.onboardError = errors[firstBad];
      ui.onboardStep = firstBad;
      render({ focus: ".nutri-onboard [role=\"alert\"]" });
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
    render({ focus: "#nutri-title" });
  }

  function editPreferences() {
    ui.onboardEditing = true;
    ui.returnView = VIEWS.indexOf(ui.view) >= 0 ? ui.view : "today";
    ui.view = "onboarding";
    ui.onboardStep = 0;
    ui.onboardError = "";
    ui.notice = null;
    ui.undo = null;
    ui.confirm = null;
    ui.draft = draftFromPrefs();
    render({ focus: onboardingStepFocus() });
  }

  function cancelOnboarding() {
    if (!ns.onboarded) return;
    ui.view = VIEWS.indexOf(ui.returnView) >= 0 ? ui.returnView : "today";
    ui.onboardEditing = false;
    ui.onboardError = "";
    render({ focus: "#nutri-title" });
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

  // Aviso con «Deshacer» que quita lo que se acaba de añadir.
  function afterAdd(date, entries, message) {
    ui.logDate = date;
    const ids = entries.map(function (entry) { return String(entry.id); });
    const suggestion = remainingSuggestions(ns, profile(), date, dayForDate(ctx, ns, date));
    setNotice("ok", message + (suggestion.text ? " " + suggestion.text : ""), function () {
      removeEntriesById(date, ids);
      setNotice("ok", "Se ha deshecho: " + message);
      persist();
      render({ fallback: "[data-action=\"nav\"][data-view=\"" + ui.view + "\"]" });
    });
    persist();
    render();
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
    if (!meal || !meal.items.length) { setNotice("warning", "Esa comida no tiene ingredientes disponibles."); render(); return; }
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
    if (grams < 1 || grams > 3000) { formError(form, "Introduce una cantidad entre 1 y 3000 g.", "grams"); return; }
    const food = findFood(ns, foodId);
    if (!food) { formError(form, "Elige un alimento de la lista.", "foodId"); return; }
    const date = logDate();
    const entry = logEntryFor(food, grams, meal, "manual");
    appendEntries(date, [entry]);
    afterAdd(date, [entry], "Añadido al registro: " + food.name + ", " + fmt(entry.grams) + " g.");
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
    afterAdd(date, [entry], "Añadido al registro: " + entry.name + (isObj(entry.per100) ? ", " + fmt(entry.grams) + " g." : "."));
  }

  function handleAddSuggestion(element) {
    const food = findFood(ns, element.getAttribute("data-food-id") || "");
    const grams = num(element.getAttribute("data-grams"), 0);
    const date = validDate(element.getAttribute("data-date")) ? element.getAttribute("data-date") : logDate();
    if (!food || grams < 1 || grams > 3000) return;
    const entry = logEntryFor(food, grams, selectedMeal(), "suggestion");
    appendEntries(date, [entry]);
    afterAdd(date, [entry], "Añadido al registro: " + food.name + ", " + fmt(entry.grams) + " g.");
  }

  function handleFreeMeal(form) {
    const data = new FormData(form);
    const result = parseFreeMeal({ name: data.get("name"), meal: data.get("meal"), kcal: data.get("kcal"), protein: data.get("protein"), carbs: data.get("carbs"), fat: data.get("fat") });
    if (!result.ok) { formError(form, result.message, result.field); return; }
    const date = logDate();
    appendEntries(date, [result.entry]);
    afterAdd(date, [result.entry], "Añadido al registro: " + result.entry.name + ", " + fmt(result.entry.kcal) + " kcal." + (result.warning ? " " + result.warning : ""));
  }

  function findEntry(date, id) {
    const entries = asArray(ns.log[date]);
    for (let i = 0; i < entries.length; i += 1) if (isObj(entries[i]) && String(entries[i].id) === id) return { entry: entries[i], index: i };
    return null;
  }

  function handleLogEdit(control) {
    const date = validDate(control.getAttribute("data-date")) ? control.getAttribute("data-date") : logDate();
    const id = control.getAttribute("data-entry-id") || "";
    const found = findEntry(date, id);
    if (!found) return;
    const entry = found.entry;
    if (control.getAttribute("data-action") === "log-grams") {
      const grams = num(control.value, 0);
      if (grams < 1 || grams > 3000) {
        control.value = valueOf(entry.grams);
        announce("Cantidad no válida: usa entre 1 y 3000 g.");
        return;
      }
      entry.grams = roundTo(grams, 1);
      control.value = String(entry.grams);
      persist();
      // Sin re-render completo: así no se pierde el clic que provocó el cambio.
      const regions = ["summary", "suggest", "row:" + id];
      if (date === currentDate()) regions.push("topstats");
      updateRegions(regions);
      announce("Cantidad actualizada: " + fmt(entry.grams) + " g. " + rowMacrosText(entry) + ".");
      return;
    }
    if (!validMeal(control.value)) return;
    entry.meal = control.value;
    persist();
    updateRegions(["entries"]);
    announce("Movido a " + SLOTS[entry.meal].label + ".");
  }

  function handleLogDelete(button) {
    const date = validDate(button.getAttribute("data-date")) ? button.getAttribute("data-date") : logDate();
    const id = button.getAttribute("data-entry-id") || "";
    const found = findEntry(date, id);
    if (!found) return;
    const removed = found.entry;
    const index = found.index;
    ns.log[date].splice(index, 1);
    if (!ns.log[date].length) delete ns.log[date];
    ui.logDate = date;
    setNotice("ok", "Entrada eliminada: " + (removed.name || "alimento") + ".", function () {
      if (!Array.isArray(ns.log[date])) ns.log[date] = [];
      ns.log[date].splice(Math.min(index, ns.log[date].length), 0, removed);
      setNotice("ok", "Entrada recuperada: " + (removed.name || "alimento") + ".");
      persist();
      render();
    });
    persist();
    render({ focus: "[data-action=\"undo\"]" });
  }

  // --- Copiar un día ---------------------------------------------------------------------------------

  function performCopy(from, to, mode) {
    const before = asArray(ns.log[to]).slice();
    const result = copyLogDay(ns, from, to, mode);
    if (!result.ok) {
      const form = formByKind("copy-day");
      const message = result.reason === "vacio" ? "No hay registro el " + displayDate(from) + "." : result.reason === "limite" ? "El registro de ese día tiene demasiadas entradas." : "Elige un día distinto al actual.";
      if (form) formError(form, message, "from"); else setNotice("warning", message);
      return;
    }
    ui.logDate = to;
    const message = "Copiadas " + result.count + (result.count === 1 ? " entrada" : " entradas") + " desde el " + lowerFirst(displayDate(from)) + (mode === "replace" ? " (sustituyendo lo anterior)." : ".");
    setNotice("ok", message, function () {
      if (before.length) ns.log[to] = before; else delete ns.log[to];
      setNotice("ok", "Se ha deshecho la copia.");
      persist();
      render();
    });
    persist();
    render();
  }

  function openConfirm(config) {
    config.returnFocus = captureFocus();
    ui.confirm = config;
    render({ focus: "#nutri-confirm-cancel" });
  }

  function closeConfirm(restore) {
    const saved = ui.confirm ? ui.confirm.returnFocus : null;
    ui.confirm = null;
    render({ focus: "" });
    if (restore) restoreFocus(saved, ".nutri-main [tabindex=\"-1\"]");
  }

  function startCopy(from, form) {
    const to = logDate();
    const fail = function (message) { if (form) formError(form, message, "from"); else setNotice("warning", message); };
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
    const result = addWater(ns, currentDate(), ml);
    ui.notice = null;
    ui.undo = null;
    if (!result) { announce("No se puede añadir más agua hoy."); return; }
    persist();
    updateRegions(["hydration"]);
    announce("Añadidos " + fmt(result.added) + " ml. Llevas " + fmt(result.ml) + " de " + fmt(waterTarget(profile(), currentDay())) + " ml.");
  }

  function handleWaterUndo() {
    const result = undoWater(ns, currentDate());
    if (!result) { announce("No hay nada que deshacer."); return; }
    persist();
    updateRegions(["hydration"], "[data-action=\"water-add\"][data-ml=\"250\"]");
    announce("Quitados " + fmt(result.removed) + " ml. Llevas " + fmt(result.ml) + " ml.");
  }

  // --- Alimentos, favoritos y preferencias ------------------------------------------------------------------

  function handleFavorite(foodId) {
    const food = findFood(ns, foodId);
    const index = ns.favorites.indexOf(foodId);
    if (index >= 0) ns.favorites.splice(index, 1);
    else if (food) ns.favorites.push(foodId);
    else return;
    ui.notice = null;
    ui.undo = null;
    persist();
    render();
    const name = food ? food.name : "alimento";
    announce(index >= 0 ? "Quitado de favoritos: " + name + "." : "Añadido a favoritos: " + name + ".");
  }

  function handleAvoid(foodId) {
    const index = ns.prefs.avoidFoodIds.indexOf(foodId);
    if (index >= 0) { ns.prefs.avoidFoodIds.splice(index, 1); setNotice("ok", "El alimento vuelve a estar permitido en las propuestas."); }
    else { ns.prefs.avoidFoodIds.push(foodId); setNotice("ok", "El alimento se ha excluido de las propuestas."); }
    persist();
    render();
  }

  function handleDietOk(foodId) {
    const food = ns.customFoods.filter(function (item) { return item.id === foodId; })[0];
    if (!food) return;
    food.dietOk = !food.dietOk;
    setNotice("ok", food.dietOk ? "Marcado como apto para tu dieta." : "Ya no se considera apto para dietas restrictivas.");
    persist();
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
        setNotice("ok", "Alimento eliminado de tu lista.", function () {
          ns.customFoods.splice(Math.min(index, ns.customFoods.length), 0, food);
          if (wasFav) ns.favorites.push(foodId);
          if (wasAvoided) ns.prefs.avoidFoodIds.push(foodId);
          setNotice("ok", "Alimento recuperado: " + food.name + ".");
          persist();
          render();
        });
        persist();
        render({ focus: "[data-action=\"undo\"]" });
      }
    });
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
    const read = function (field) { const text = String(data.get(field) === null ? "" : data.get(field)).trim().replace(",", "."); return text === "" ? 0 : Number(text); };
    const kcal = read("kcal");
    const protein = read("protein");
    const carbs = read("carbs");
    const fat = read("fat");
    if (![kcal, protein, carbs, fat].every(isFinite)) { formError(form, "Los macros deben ser números.", "kcal"); return; }
    if (kcal < 0 || protein < 0 || carbs < 0 || fat < 0) { formError(form, "Los macros no pueden ser negativos.", "kcal"); return; }
    if (kcal > 900) { formError(form, "La energía no puede superar 900 kcal por 100 g.", "kcal"); return; }
    if (protein + carbs + fat > 105) { formError(form, "La suma de proteína, hidratos y grasa no puede superar 105 g por 100 g.", "protein"); return; }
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
    setNotice(conflicts.length ? "warning" : "ok", (existing ? "Producto actualizado en tus alimentos." : "Alimento guardado en tus alimentos.") + (conflicts.length ? " Coincide con tus alergias (" + allergenNames(conflicts).join(", ") + "): no se usará en las propuestas." : ""));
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
    if (result.status === "found") {
      const existing = ns.customFoods.filter(function (food) { return food.barcode === barcode; })[0];
      if (existing) setNotice("info", "Ese código ya está en tus alimentos. Al guardar se actualizará.");
      const safety = productSafety(result.product);
      if (safety.contains.length || safety.traces.length || safety.text) announce("Atención: el producto " + result.product.name + " no es apto para tus alergias.");
      else announce("Producto encontrado: " + result.product.name + ".");
    } else if (result.status === "notfound") announce("Producto no encontrado. Puedes añadirlo a mano.");
    else announce("No se pudo consultar. Puedes añadirlo a mano.");
    render({ fallback: "#nutri-barcode" });
  }

  function handleSupplementAdd(id) {
    const meta = SUPPLEMENT_BY_ID[id];
    if (!meta || ns.prefs.supplements.some(function (entry) { return entry.id === id; })) return;
    ns.prefs.supplements.push({ id: id, name: meta.name, enabled: true, dose: "", notes: "" });
    setNotice("ok", "Suplemento añadido a tu lista: " + meta.name + ".");
    persist();
    render({ fallback: ".nutri-main [tabindex=\"-1\"]" });
  }

  function handleSupplementRemove(id) {
    const index = ns.prefs.supplements.findIndex(function (entry) { return entry.id === id; });
    if (index < 0) return;
    const removed = ns.prefs.supplements[index];
    ns.prefs.supplements = ns.prefs.supplements.filter(function (entry) { return entry.id !== id; });
    setNotice("ok", "Suplemento eliminado de tu lista: " + removed.name + ".", function () {
      ns.prefs.supplements.splice(Math.min(index, ns.prefs.supplements.length), 0, removed);
      setNotice("ok", "Suplemento recuperado: " + removed.name + ".");
      persist();
      render();
    });
    persist();
    render({ focus: "[data-action=\"undo\"]" });
  }

  function handleSupplementToggle(id) {
    const entry = ns.prefs.supplements.filter(function (item) { return item.id === id; })[0];
    if (!entry) return;
    entry.enabled = !entry.enabled;
    persist();
    render();
    announce(entry.name + (entry.enabled ? ": activado." : ": en pausa."));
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

  // --- Navegación ----------------------------------------------------------------------------------------------

  const VIEW_TITLES = { today: "Hoy", log: "Registro", week: "Semana", foods: "Alimentos", targets: "Objetivos", supplements: "Suplementos" };

  function handleNav(view, fromNav) {
    if (VIEWS.indexOf(view) < 0) return;
    ui.view = view;
    ns.ui.view = view;
    ui.notice = null;
    ui.undo = null;
    ui.confirm = null;
    if (view === "log") ui.logDate = currentDate();
    if (view === "week") ui.weekEnd = currentDate();
    render(fromNav ? undefined : { focus: ".nutri-main [tabindex=\"-1\"]" });
    announce("Sección " + VIEW_TITLES[view] + ".");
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
      ui.logDate = date;
      ui.view = "log";
      ui.notice = null;
      ui.undo = null;
      render({ focus: ".nutri-main [tabindex=\"-1\"]" });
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
    "undo": function () { undoLast(); },
    "confirm-cancel": function () { closeConfirm(true); },
    "confirm-choice": function (el) {
      const confirm = ui.confirm;
      if (!confirm) return;
      const choice = el.getAttribute("data-key") || "";
      ui.confirm = null;
      confirm.run(choice);
    }
  };

  function bumpVariant(slot) {
    if (!slot) return;
    const date = currentDate();
    if (!isObj(ns.variants)) ns.variants = {};
    if (!isObj(ns.variants[date])) ns.variants[date] = {};
    ns.variants[date][slot] = (Number(ns.variants[date][slot]) || 0) + 1;
    persist();
    render();
    announce(slot === "overall" ? "Nueva propuesta para hoy." : "Nuevo plato para " + SLOTS[slot].label + ".");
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
