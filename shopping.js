// Lista de la compra: suma los gramos de los planes de una semana (lunes a
// domingo), los redondea a unidades de compra y los agrupa por sección del
// supermercado. Módulo puro: sin DOM ni estado.

const DAY_MS = 86400000;

function validISO(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00");
  return !isNaN(d) && isoOf(d) === value;
}
function isoOf(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function addDays(iso, by) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + by);
  return isoOf(d);
}

// Lunes de la semana de `date` (ISO). La clave de cada semana en el estado.
export function weekStartOf(date) {
  if (!validISO(date)) return "";
  const d = new Date(date + "T12:00:00");
  return addDays(date, -((d.getDay() + 6) % 7));
}
export function weekDatesOf(date) {
  const start = weekStartOf(date);
  if (!start) return [];
  return [0, 1, 2, 3, 4, 5, 6].map(function (i) { return addDays(start, i); });
}
export function shiftWeek(date, weeks) {
  const start = weekStartOf(date);
  return start ? addDays(start, 7 * (Number(weeks) || 0)) : "";
}
export function weeksBetween(a, b) {
  const sa = weekStartOf(a);
  const sb = weekStartOf(b);
  if (!sa || !sb) return 0;
  return Math.round((new Date(sb + "T12:00:00") - new Date(sa + "T12:00:00")) / (7 * DAY_MS));
}

function fmtNum(value, digits) {
  const n = Number(value) || 0;
  try { return n.toLocaleString("es-ES", { maximumFractionDigits: digits == null ? 0 : digits }); }
  catch (error) { return String(Math.round(n * 10) / 10).replace(".", ","); }
}

// Secciones del supermercado, en el orden habitual de un recorrido.
export const SHOP_SECTIONS = [
  { id: "fruteria", label: "Frutas y verduras" },
  { id: "carniceria", label: "Carne y charcutería" },
  { id: "pescaderia", label: "Pescado y conservas" },
  { id: "lacteos", label: "Huevos, lácteos y bebidas vegetales" },
  { id: "panaderia", label: "Pan, cereales y pasta" },
  { id: "legumbres", label: "Legumbres y proteína vegetal" },
  { id: "frutos-secos", label: "Frutos secos, semillas y aceites" },
  { id: "despensa", label: "Despensa y otros" }
];
const SECTION_BY_GROUP = {
  "frutas-verduras": "fruteria",
  carne: "carniceria",
  pescado: "pescaderia",
  "huevos-lacteos": "lacteos",
  cereales: "panaderia",
  legumbres: "legumbres",
  "frutos-secos": "frutos-secos",
  grasas: "frutos-secos",
  otros: "despensa"
};
export function sectionFor(food) {
  return (food && SECTION_BY_GROUP[food.group]) || "despensa";
}

// Cómo se compra cada alimento del catálogo. Lo que no aparece se compra a peso.
//   count: piezas de `per` gramos (redondeo hacia arriba, `step` = múltiplo)
//   pack:  envases de `size` gramos
//   liquid: litros (envases de `step` ml)
//   dry:   se compra en seco; `yield` = gramos cocidos por gramo seco
//   raw:   se compra en crudo; `yield` = gramos cocinados por gramo crudo
const C = function (per, one, many, step) { return { kind: "count", per: per, one: one, many: many, step: step || 1 }; };
const P = function (size, one, many) { return { kind: "pack", size: size, one: one, many: many }; };
const RULES = {
  huevo: C(50, "huevo", "huevos", 6),
  clara: P(500, "brik de claras de 500 g", "briks de claras de 500 g"),
  "yogur-griego": C(125, "yogur", "yogures"), "yogur-natural": C(125, "yogur", "yogures"),
  "yogur-soja": C(125, "yogur", "yogures"), "yogur-coco": C(125, "yogur", "yogures"),
  skyr: C(150, "tarrina", "tarrinas"), cuajada: C(125, "cuajada", "cuajadas"),
  "queso-batido": P(500, "tarrina de 500 g", "tarrinas de 500 g"), requeson: P(250, "tarrina de 250 g", "tarrinas de 250 g"),
  mozzarella: C(125, "bola", "bolas"),
  leche: { kind: "liquid", step: 1000 }, "leche-entera": { kind: "liquid", step: 1000 },
  "bebida-soja": { kind: "liquid", step: 1000 }, "bebida-avena": { kind: "liquid", step: 1000 },
  "bebida-almendra": { kind: "liquid", step: 1000 }, "bebida-arroz": { kind: "liquid", step: 1000 },
  kefir: { kind: "liquid", step: 500 },
  aceite: { kind: "liquid", step: 250, density: 0.92 }, "aceite-coco": P(200, "bote de 200 g", "botes de 200 g"),
  pan: C(40, "rebanada", "rebanadas"), "pan-sg": C(40, "rebanada", "rebanadas"), "pan-centeno": C(40, "rebanada", "rebanadas"),
  "tortilla-trigo": C(40, "tortilla", "tortillas"), "pan-pita": C(60, "pan de pita", "panes de pita"),
  tortitas: P(130, "paquete de tortitas", "paquetes de tortitas"), "galletas-arroz": P(130, "paquete", "paquetes"),
  atun: C(60, "lata", "latas"), "atun-aceite": C(60, "lata", "latas"), sardinas: C(90, "lata", "latas"),
  lentejas: C(250, "bote de 400 g", "botes de 400 g"), garbanzos: C(250, "bote de 400 g", "botes de 400 g"),
  alubias: C(250, "bote de 400 g", "botes de 400 g"),
  hummus: P(240, "tarrina de 240 g", "tarrinas de 240 g"),
  jamon: P(100, "sobre de 100 g", "sobres de 100 g"), "pavo-lonchas": P(100, "sobre de 100 g", "sobres de 100 g"),
  "queso-curado": P(150, "cuña de 150 g", "cuñas de 150 g"), "queso-cabra": P(150, "cuña de 150 g", "cuñas de 150 g"),
  "chocolate-85": P(100, "tableta", "tabletas"),
  arandanos: P(125, "tarrina de 125 g", "tarrinas de 125 g"), frambuesa: P(125, "tarrina de 125 g", "tarrinas de 125 g"),
  platano: C(120, "plátano", "plátanos"), manzana: C(150, "manzana", "manzanas"), naranja: C(180, "naranja", "naranjas"),
  kiwi: C(75, "kiwi", "kiwis"), aguacate: C(150, "aguacate", "aguacates"), pera: C(150, "pera", "peras"),
  melocoton: C(150, "melocotón", "melocotones"), mango: C(200, "mango", "mangos"),
  tomate: C(120, "tomate", "tomates"), zanahoria: C(80, "zanahoria", "zanahorias"), cebolla: C(120, "cebolla", "cebollas"),
  pepino: C(200, "pepino", "pepinos"), pimiento: C(150, "pimiento", "pimientos"), calabacin: C(250, "calabacín", "calabacines"),
  berenjena: C(250, "berenjena", "berenjenas"), lechuga: C(300, "lechuga", "lechugas"), brocoli: C(400, "brócoli", "brócolis"),
  coliflor: C(600, "coliflor", "coliflores"), melon: C(1500, "melón", "melones"), sandia: C(3000, "sandía", "sandías"),
  pina: C(1000, "piña", "piñas"),
  arroz: { kind: "dry", yield: 2.8 }, "arroz-integral": { kind: "dry", yield: 2.6 },
  pasta: { kind: "dry", yield: 2.3 }, "pasta-sg": { kind: "dry", yield: 2.3 }, "pasta-integral": { kind: "dry", yield: 2.3 },
  quinoa: { kind: "dry", yield: 2.7 }, couscous: { kind: "dry", yield: 2.5 }, "cuscus-integral": { kind: "dry", yield: 2.5 },
  "noodles-arroz": { kind: "dry", yield: 2.5 },
  pollo: { kind: "raw", yield: 0.75 }, pavo: { kind: "raw", yield: 0.75 }, ternera: { kind: "raw", yield: 0.7 }
};

// Redondeo a peso: escalones de 50 g hasta 500 g y de 100 g a partir de ahí.
export function roundWeight(grams) {
  const g = Math.max(0, Number(grams) || 0);
  if (g <= 0) return 0;
  return g < 500 ? Math.ceil(g / 50) * 50 : Math.ceil(g / 100) * 100;
}
export function weightText(grams) {
  return grams >= 1000 ? fmtNum(grams / 1000, 1) + " kg" : fmtNum(grams) + " g";
}
function volumeText(ml) {
  return ml >= 1000 ? fmtNum(ml / 1000, 1) + " l" : fmtNum(ml) + " ml";
}
function plural(n, one, many) { return n === 1 ? one : many; }

// Qué comprar para cubrir `grams` (gramos del plan, en el estado que indica el
// nombre del alimento). Devuelve { qty, unit, text, buyGrams, note }.
export function purchaseFor(food, grams) {
  const g = Math.max(0, Number(grams) || 0);
  const rule = food && RULES[food.id] && !food.custom ? RULES[food.id] : null;
  if (!rule) {
    const w = roundWeight(g);
    return { qty: w, unit: "g", text: weightText(w), buyGrams: w, note: "" };
  }
  if (rule.kind === "count") {
    const step = rule.step || 1;
    const n = Math.max(step, Math.ceil(g / rule.per / step - 1e-9) * step);
    return { qty: n, unit: rule.many, text: n + " " + plural(n, rule.one, rule.many), buyGrams: n * rule.per, note: "" };
  }
  if (rule.kind === "pack") {
    const n = Math.max(1, Math.ceil(g / rule.size - 1e-9));
    return { qty: n, unit: rule.many, text: n + " " + plural(n, rule.one, rule.many), buyGrams: n * rule.size, note: "" };
  }
  if (rule.kind === "liquid") {
    const ml = g / (rule.density || 1);
    const total = Math.max(rule.step, Math.ceil(ml / rule.step - 1e-9) * rule.step);
    return { qty: total, unit: "ml", text: volumeText(total), buyGrams: total * (rule.density || 1), note: "" };
  }
  if (rule.kind === "dry") {
    const w = roundWeight(g / rule.yield);
    return { qty: w, unit: "g", text: weightText(w) + " en seco", buyGrams: w, note: "≈ " + weightText(Math.round(g / 10) * 10) + " ya cocinado" };
  }
  if (rule.kind === "raw") {
    const w = roundWeight(g / rule.yield);
    return { qty: w, unit: "g", text: weightText(w) + " en crudo", buyGrams: w, note: "≈ " + weightText(Math.round(g / 10) * 10) + " ya cocinado" };
  }
  const w = roundWeight(g);
  return { qty: w, unit: "g", text: weightText(w), buyGrams: w, note: "" };
}

// Suma por alimento los gramos de varios planes (resultado de buildPlan).
export function aggregatePlans(plans) {
  const byId = new Map();
  (Array.isArray(plans) ? plans : []).forEach(function (plan, dayIndex) {
    if (!plan || !Array.isArray(plan.meals)) return;
    plan.meals.forEach(function (meal) {
      if (!meal || !Array.isArray(meal.items)) return;
      meal.items.forEach(function (item) {
        const food = item && item.food;
        const grams = Number(item && item.grams);
        if (!food || typeof food.id !== "string" || !(grams > 0)) return;
        let row = byId.get(food.id);
        if (!row) { row = { food: food, grams: 0, days: new Set() }; byId.set(food.id, row); }
        row.grams += grams;
        row.days.add(plan.date || dayIndex);
      });
    });
  });
  return Array.from(byId.values()).map(function (row) {
    return { food: row.food, grams: Math.round(row.grams), days: row.days.size };
  });
}

// Lista completa: { sections: [{ id, label, items }], count, ids }.
export function buildShoppingList(plans) {
  const rows = aggregatePlans(plans);
  const sections = SHOP_SECTIONS.map(function (s) { return { id: s.id, label: s.label, items: [] }; });
  const index = {};
  sections.forEach(function (s) { index[s.id] = s; });
  rows.forEach(function (row) {
    if (row.grams < 1) return;
    const purchase = purchaseFor(row.food, row.grams);
    index[sectionFor(row.food)].items.push({
      id: row.food.id,
      name: row.food.name,
      grams: row.grams,
      days: row.days,
      purchase: purchase
    });
  });
  sections.forEach(function (s) {
    s.items.sort(function (a, b) { return a.name.localeCompare(b.name, "es"); });
  });
  const filled = sections.filter(function (s) { return s.items.length; });
  const ids = [];
  filled.forEach(function (s) { s.items.forEach(function (item) { ids.push(item.id); }); });
  return { sections: filled, count: ids.length, ids: ids };
}

// Progreso de una lista con los ids marcados (solo cuentan los de la lista).
export function shoppingProgress(list, checked) {
  const set = new Set(Array.isArray(checked) ? checked : []);
  const total = list && Array.isArray(list.ids) ? list.ids.length : 0;
  const done = total ? list.ids.filter(function (id) { return set.has(id); }).length : 0;
  const sections = list && Array.isArray(list.sections) ? list.sections.map(function (s) {
    const got = s.items.filter(function (item) { return set.has(item.id); }).length;
    return { id: s.id, done: got, total: s.items.length, complete: s.items.length > 0 && got === s.items.length };
  }) : [];
  return { done: done, total: total, pct: total ? done / total : 0, complete: total > 0 && done === total, sections: sections };
}

// Texto plano para compartir o copiar.
export function shoppingText(list, checked, title) {
  const set = new Set(Array.isArray(checked) ? checked : []);
  const lines = [title || "Lista de la compra"];
  (list && list.sections ? list.sections : []).forEach(function (section) {
    lines.push("", section.label.toUpperCase());
    section.items.forEach(function (item) {
      lines.push((set.has(item.id) ? "✓ " : "• ") + item.name + ": " + item.purchase.text);
    });
  });
  const progress = shoppingProgress(list, checked);
  if (progress.total) lines.push("", progress.done + " de " + progress.total + " comprados.");
  lines.push("Cantidades orientativas calculadas con el plan de FitLife.");
  return lines.join("\n");
}

// --- Estado guardado: state.nutrition.shopping = { weeks: { lunes: { checked: [ids] } } }

export const SHOPPING_LIMITS = { weeks: 12, items: 300, idLength: 120 };

export function createShoppingState() { return { weeks: {} }; }

// Normaliza (aditivo y tolerante): descarta semanas inválidas y conserva las 12 más recientes.
export function normalizeShopping(value) {
  const out = createShoppingState();
  const weeks = value && typeof value === "object" && !Array.isArray(value) && value.weeks && typeof value.weeks === "object" && !Array.isArray(value.weeks) ? value.weeks : {};
  Object.keys(weeks)
    .filter(function (key) { return validISO(key) && weekStartOf(key) === key; })
    .sort()
    .slice(-SHOPPING_LIMITS.weeks)
    .forEach(function (key) {
      const week = weeks[key];
      const checked = week && Array.isArray(week.checked) ? week.checked : [];
      const ids = Array.from(new Set(checked.filter(function (id) {
        return typeof id === "string" && id.length > 0 && id.length <= SHOPPING_LIMITS.idLength && ["__proto__", "constructor", "prototype"].indexOf(id) < 0;
      }))).slice(0, SHOPPING_LIMITS.items);
      out.weeks[key] = { checked: ids };
    });
  return out;
}

// Validación estricta para importaciones (forma, no contenido semántico).
export function isValidShopping(value) {
  if (value === undefined) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.weeks === undefined) return true;
  const weeks = value.weeks;
  if (!weeks || typeof weeks !== "object" || Array.isArray(weeks)) return false;
  const keys = Object.keys(weeks);
  if (keys.length > 520) return false;
  return keys.every(function (key) {
    const week = weeks[key];
    if (!validISO(key) || !week || typeof week !== "object" || Array.isArray(week)) return false;
    if (week.checked === undefined) return true;
    return Array.isArray(week.checked) && week.checked.length <= 5000 && week.checked.every(function (id) { return typeof id === "string" && id.length <= 400; });
  });
}

// Marca o desmarca un alimento de la semana. Devuelve el nuevo estado de la casilla.
export function toggleShoppingItem(shopping, weekKey, id, on) {
  if (!shopping || !validISO(weekKey) || typeof id !== "string" || !id) return false;
  if (!shopping.weeks || typeof shopping.weeks !== "object") shopping.weeks = {};
  const week = shopping.weeks[weekKey] || (shopping.weeks[weekKey] = { checked: [] });
  if (!Array.isArray(week.checked)) week.checked = [];
  const has = week.checked.indexOf(id) >= 0;
  const next = on === undefined ? !has : !!on;
  if (next && !has && week.checked.length < SHOPPING_LIMITS.items) week.checked.push(id);
  if (!next && has) week.checked = week.checked.filter(function (x) { return x !== id; });
  // Solo se guardan las semanas más recientes.
  const keys = Object.keys(shopping.weeks).sort().filter(function (key) { return key !== weekKey; });
  while (keys.length >= SHOPPING_LIMITS.weeks) delete shopping.weeks[keys.shift()];
  return next && week.checked.indexOf(id) >= 0;
}

export function checkedFor(shopping, weekKey) {
  const week = shopping && shopping.weeks && shopping.weeks[weekKey];
  return week && Array.isArray(week.checked) ? week.checked.slice() : [];
}
