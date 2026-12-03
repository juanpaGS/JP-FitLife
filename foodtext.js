// Comida escrita: convierte «2 huevos y una tostada con aceite» en alimentos con
// gramos. Módulo puro, sin DOM ni estado: recibe el texto y la lista de alimentos
// (catálogo + propios) y devuelve un elemento por fragmento, reconocido o no.

const MAX_TEXT = 600;
const MAX_ITEMS = 30;
const MAX_GRAMS = 3000;
const MATCH_MIN = 0.55;

// Pasa a minúsculas y quita tildes conservando la longitud (un carácter por
// carácter) para poder recortar el texto original en las mismas posiciones.
function foldChar(ch) {
  const out = ch.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return out.length === 1 ? out : (out.charAt(0) || " ");
}
export function normalizeText(value) {
  return Array.from(String(value == null ? "" : value).normalize("NFC"), foldChar).join("");
}

// Singular aproximado del español: yogures→yogur, nueces→nuez, filetes→filete.
export function singular(word) {
  const w = String(word || "");
  if (w.length <= 3) return w;
  if (/ces$/.test(w)) return w.slice(0, -3) + "z";
  if (/[rlndjy]es$/.test(w) && w.length > 4) return w.slice(0, -2);
  if (/[aeiou]s$/.test(w)) return w.slice(0, -1);
  return w;
}

const NUMBER_WORDS = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20,
  medio: 0.5, media: 0.5
};
const FRACTION_CHARS = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
const APPROX_WORDS = new Set(["unos", "unas", "aprox", "aproximadamente", "sobre", "casi", "algunos", "algunas", "varios", "varias"]);

// Medidas genéricas (gramos por unidad). Las raciones propias de cada alimento
// (household) tienen prioridad.
const UNITS = {
  g: { grams: 1, kind: "mass" }, gr: { grams: 1, kind: "mass" }, grs: { grams: 1, kind: "mass" }, gramo: { grams: 1, kind: "mass" },
  kg: { grams: 1000, kind: "mass" }, kilo: { grams: 1000, kind: "mass" }, kilogramo: { grams: 1000, kind: "mass" },
  ml: { grams: 1, kind: "volume" }, mililitro: { grams: 1, kind: "volume" },
  cl: { grams: 10, kind: "volume" }, centilitro: { grams: 10, kind: "volume" },
  l: { grams: 1000, kind: "volume" }, litro: { grams: 1000, kind: "volume" },
  vaso: { grams: 250, kind: "measure" }, taza: { grams: 200, liquid: 250, kind: "measure" },
  cucharada: { grams: 15, kind: "measure" }, cucharadita: { grams: 5, kind: "measure" },
  punado: { grams: 30, kind: "measure" }, plato: { grams: 200, kind: "measure" },
  bol: { grams: 250, kind: "measure" }, trozo: { grams: 50, kind: "measure" },
  unidad: { kind: "piece" }, pieza: { kind: "piece" }, racion: { kind: "portion" }
};
const PORTION_UNIT = { key: "racion", tokens: ["racion"], kind: "unit", word: "ración" };
const UNIT_ALIASES = { cucharadas: "cucharada", cuchara: "cucharada", sopera: null };

// Peso orientativo de una pieza para alimentos sin ración casera en el catálogo.
const PIECES = {
  tomate: 120, zanahoria: 80, cebolla: 120, pepino: 200, pimiento: 150, calabacin: 250, berenjena: 250,
  almendras: 1.2, avellanas: 1.5, cacahuetes: 1, pistachos: 0.7, anacardos: 1.5, aceitunas: 4,
  uva: 6, frambuesa: 4, champinones: 20, esparrago: 15, mejillones: 8, boquerones: 20,
  lechuga: 300, brocoli: 300, coliflor: 600, boniato: 250, "queso-fresco": 250, mozzarella: 125,
  tofu: 200
};
// Medidas que difieren del valor genérico para ciertos alimentos.
const FOOD_MEASURES = {
  aceite: { cucharada: 10, cucharadita: 4 },
  "aceite-coco": { cucharada: 10, cucharadita: 4 },
  miel: { cucharada: 20 },
  "crema-cacahuete": { cucharada: 16, cucharadita: 5 },
  tahini: { cucharada: 15, cucharadita: 5 },
  chia: { cucharada: 10, cucharadita: 4 },
  lino: { cucharada: 10, cucharadita: 4 },
  sesamo: { cucharada: 9, cucharadita: 3 },
  "proteina-whey": { cucharada: 10 },
  avena: { punado: 30, taza: 90 },
  "avena-sg": { punado: 30, taza: 90 },
  "copos-maiz": { taza: 30, bol: 40 }
};
const SIZE_WORDS = {
  grande: 1.25, grandes: 1.25, gordo: 1.25, gordos: 1.25, pequeno: 0.75, pequena: 0.75, pequenos: 0.75,
  pequenas: 0.75, mediano: 1, mediana: 1, medianos: 1, medianas: 1
};

// Palabras sin valor para reconocer el alimento.
const STOPWORDS = new Set([
  "de", "del", "la", "el", "lo", "los", "las", "al", "a", "en", "con", "sin", "mi", "su", "y", "e", "o",
  "un", "una", "uno", "unos", "unas", "he", "hoy", "comido", "comi", "tomado", "tome", "desayunado", "desayune",
  "cenado", "cene", "almorzado", "almorce", "merendado", "merende", "bebido", "bebi", "luego", "despues",
  "tambien", "postre", "para", "algo", "poco", "mucho", "plancha", "asado", "asada", "horno", "frito", "frita",
  "hervido", "hervida", "cocido", "cocida", "crudo", "cruda", "vapor", "salteado", "salteada", "guisado",
  "guisada", "casero", "casera", "troceado", "troceada", "aprox", "aproximadamente",
  "x"
]);
const dropWord = function (w) { return STOPWORDS.has(w) || SIZE_WORDS[w] != null; };

// Sinónimos habituales → id del catálogo. El peso (0–1) rebaja la confianza de
// los términos genéricos («pescado», «queso»…).
const ALIASES = {
  pollo: ["pollo", "pechuga", "pechuga de pollo", "filete de pollo", "pollo a la plancha"],
  pavo: ["pechuga de pavo", "filete de pavo"],
  ternera: ["ternera", "filete de ternera", "carne de ternera", ["bistec", 0.9]],
  cerdo: [["lomo", 0.8], "lomo de cerdo", "cinta de lomo", ["chuleta", 0.8]],
  jamon: ["jamon", "jamon serrano", "jamon iberico"],
  huevo: ["huevo", "huevo frito", "huevo duro", "huevo revuelto", "revuelto", ["tortilla francesa", 0.8]],
  clara: ["clara", "clara de huevo"],
  "yogur-natural": ["yogur", "yogurt", "yogourt"],
  "yogur-griego": ["griego", "yogur griego"],
  // Un número como tercer elemento: el alias es una bebida con esa cantidad de leche (g por taza).
  leche: ["leche", "leche semidesnatada", "leche desnatada", "leche semi", ["cafe con leche", 0.95, 100], ["cortado", 0.85, 40], ["te con leche", 0.9, 60]],
  "leche-entera": ["leche entera"],
  "bebida-soja": ["leche de soja", "bebida de soja"],
  "bebida-avena": ["leche de avena", "bebida de avena"],
  "bebida-almendra": ["leche de almendra", "bebida de almendra"],
  "bebida-arroz": ["leche de arroz", "bebida de arroz"],
  "queso-batido": ["queso batido"],
  "queso-curado": [["queso", 0.8], "queso curado", "queso semicurado", "queso manchego"],
  "queso-fresco": ["queso fresco", "queso de burgos"],
  salmon: ["salmon", "lomo de salmon"],
  atun: ["atun", "lata de atun", "atun al natural"],
  merluza: ["merluza", ["pescado blanco", 0.8], ["pescado", 0.7]],
  gambas: ["gamba", "langostino"],
  lentejas: ["lenteja"],
  garbanzos: ["garbanzo"],
  alubias: ["alubia", "judia blanca", "frijol", "habichuela"],
  arroz: ["arroz", "arroz blanco"],
  pasta: ["pasta", "macarron", "espagueti", "spaghetti", "tallarin", "fideo", "espiral", "plato de pasta"],
  patata: ["patata", "papa"],
  boniato: ["batata"],
  pan: ["pan", "tostada", "pan tostado", "pan de molde", "rebanada de pan", "barra de pan", "panecillo", ["bocadillo", 0.7, "portion"]],
  avena: ["avena", "copos de avena", "porridge", ["gachas", 0.85], "gachas de avena"],
  platano: ["platano", "banana"],
  quinoa: ["quinua"],
  couscous: ["cuscus", "couscous"],
  tortitas: ["tortita de maiz"],
  "galletas-arroz": ["tortita de arroz", "galleta de arroz"],
  lechuga: [["ensalada", 0.75, "portion"], ["ensalada verde", 0.97, "portion"]],
  brocoli: ["brecol"],
  aguacate: ["palta"],
  aceite: ["aceite", "aceite de oliva", "aove", "chorrito de aceite"],
  "crema-cacahuete": ["mantequilla de cacahuete"],
  "copos-maiz": [["cereales", 0.8], ["cereal", 0.8]],
  "chocolate-85": [["chocolate", 0.85], "chocolate negro"],
  "proteina-whey": [["proteina", 0.85], "batido de proteina", "whey", "proteina en polvo"],
  "tortilla-trigo": ["wrap", "fajita"],
  "pan-pita": ["pita"],
  "carne-picada-pavo": [["carne picada", 0.85]],
  melocoton: ["durazno"],
  fresas: ["freson"],
  "judias-verdes": ["judia verde"],
  "maiz-dulce": ["maiz"],
  mozzarella: ["mozarela"],
  "pavo-lonchas": ["fiambre de pavo", "pavo en lonchas", "loncha de pavo", "jamon de pavo"],
  "muslo-pollo": ["muslo", "contramuslo"]
};

function words(text) {
  return normalizeText(text)
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/[^a-z0-9.,/½¼¾⅓⅔%\s]/g, " ")
    .replace(/%/g, " ")
    .split(/\s+/)
    .map(function (w) { return w.replace(/^[.,]+|[.,]+$/g, ""); })
    .filter(Boolean);
}
const tokensOf = function (text) {
  return words(text).filter(function (w) { return !dropWord(w); }).map(singular).filter(function (w) { return !dropWord(w); });
};

// --- Índice de alimentos (se cachea por lista) ------------------------------

const INDEX = new WeakMap();
function indexFoods(foods) {
  if (Array.isArray(foods) && INDEX.has(foods)) return INDEX.get(foods);
  const list = Array.isArray(foods) ? foods.filter(function (f) { return f && typeof f.id === "string" && f.name; }) : [];
  const byId = new Map();
  const entries = list.map(function (food, order) {
    byId.set(food.id, food);
    const plain = String(food.name).replace(/\([^)]*\)/g, " ");
    const sets = [{ tokens: tokensOf(plain), weight: 1, name: true }];
    const extra = ALIASES[food.id] || [];
    extra.forEach(function (alias) {
      const text = Array.isArray(alias) ? alias[0] : alias;
      const weight = Array.isArray(alias) ? alias[1] : 0.97;
      const tokens = tokensOf(text);
      // «portion»: el alias es un plato («una ensalada»): se cuenta en raciones, no en piezas.
      // Un número: ración fija en gramos («un café con leche» lleva unos 100 g de leche).
      const kind = Array.isArray(alias) ? alias[2] : null;
      // Las bebidas («café con leche») exigen todas sus palabras: «un café» solo no es leche.
      if (tokens.length) sets.push({ tokens: tokens, weight: weight, portion: typeof kind === "number" && kind > 0 ? kind : kind === "portion", strict: typeof kind === "number" });
    });
    const hh = food.household && typeof food.household === "object" ? food.household : null;
    return {
      food: food,
      order: order,
      sets: sets.filter(function (s) { return s.tokens.length; }),
      household: hh && Number(hh.per) > 0 ? { per: Number(hh.per), tokens: [tokensOf(hh.label || ""), tokensOf(hh.plural || "")] } : null
    };
  });
  // Etiquetas caseras de todo el catálogo: sirven como unidad («2 lonchas de…»)
  // y, si el alimento elegido no la tiene, se usa la mediana de quienes sí.
  const labels = new Map();
  entries.forEach(function (e) {
    if (!e.household) return;
    e.household.tokens.forEach(function (tokens) {
      if (!tokens.length) return;
      const key = tokens.join(" ");
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push(e.household.per);
    });
  });
  // «lata» vale por «lata escurrida»: la primera palabra también es unidad.
  Array.from(labels.keys()).forEach(function (key) {
    const head = key.split(" ")[0];
    if (head !== key && !labels.has(head) && !UNITS[head]) labels.set(head, labels.get(key).slice());
  });
  const medians = new Map();
  labels.forEach(function (values, key) {
    const sorted = values.slice().sort(function (a, b) { return a - b; });
    medians.set(key, sorted[Math.floor(sorted.length / 2)]);
  });
  const result = { entries: entries, byId: byId, medians: medians };
  if (Array.isArray(foods)) INDEX.set(foods, result);
  return result;
}

function editDistanceOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokenScore(p, t) {
  if (p === t) return 1;
  const short = Math.min(p.length, t.length);
  if (short >= 5 && short / Math.max(p.length, t.length) >= 0.6 && (t.startsWith(p) || p.startsWith(t))) return 0.8;
  if (p.length >= 6 && t.length >= 6 && editDistanceOne(p, t)) return 0.7;
  return 0;
}

function setScore(phrase, set) {
  if (!phrase.length || !set.tokens.length) return 0;
  let got = 0;
  const used = new Set();
  phrase.forEach(function (p) {
    let best = 0;
    let bestIndex = -1;
    set.tokens.forEach(function (t, index) {
      const s = tokenScore(p, t);
      if (s > best) { best = s; bestIndex = index; }
    });
    got += best;
    if (bestIndex >= 0) used.add(bestIndex);
  });
  if (set.strict && used.size < set.tokens.length) return 0;
  const phraseCov = got / phrase.length;
  const foodCov = used.size / set.tokens.length;
  let score = 0.6 * phraseCov + 0.4 * foodCov;
  if (set.name && phrase.indexOf(set.tokens[0]) >= 0) score += 0.05;
  return Math.min(1, score) * set.weight;
}

function householdMatches(entry, unitTokens) {
  if (!entry.household || !unitTokens || !unitTokens.length) return false;
  return entry.household.tokens.some(function (tokens) {
    return tokens.length && unitTokens.every(function (u, i) { return tokens[i] === u; });
  });
}

function rankFoods(index, phrase, unit) {
  if (!phrase.length) return [];
  return index.entries
    .map(function (entry) {
      let score = 0;
      let portion = false;
      entry.sets.forEach(function (set) {
        const s = setScore(phrase, set);
        if (s > score) { score = s; portion = set.portion || false; }
      });
      if (score > 0 && unit && unit.kind === "household" && householdMatches(entry, unit.tokens)) score += 0.08;
      if (score > 0 && entry.food.custom) score += 0.01;
      return { entry: entry, score: Math.min(1, score), portion: portion };
    })
    .filter(function (r) { return r.score > 0; })
    .sort(function (a, b) { return b.score - a.score || a.entry.order - b.entry.order; });
}

// Bebidas sin calorías apreciables: se reconocen para no marcarlas como «no
// reconocidas», pero no se suman al registro.
const NEGLIGIBLE = new Set([
  "cafe", "cafe solo", "cafe americano", "americano", "expreso", "espresso", "cafe expreso", "cafe descafeinado",
  "descafeinado", "cafe azucar", "te", "tes", "te verde", "te negro", "te rojo", "infusion", "manzanilla", "poleo",
  "poleo menta", "tila", "rooibos", "agua", "agua gas", "agua mineral"
]);

// --- Troceo ------------------------------------------------------------------

const SEPARATOR_WORDS = /\s(y|e|con|mas)\s/g;
const HALF_AFTER = /^\s*(y|e)\s+(medio|media)(?=\s*$|\s*[,;.+\n]|\s+(de|del|y|e|con|mas)\s)/;

// Nombres de alimentos que contienen un separador («Arroz con pollo de mamá»):
// no se trocean.
// Bebidas de un solo nombre que llevan «con»: «café con leche», «té con leche».
const FIXED_PHRASES = ["cafe con leche", "cafes con leche", "te con leche", "tes con leche"];
function protectedNames(foods) {
  if (!Array.isArray(foods)) return FIXED_PHRASES;
  return FIXED_PHRASES.concat(foods
    .map(function (f) { return f && f.name ? normalizeText(String(f.name).replace(/\([^)]*\)/g, " ")).replace(/\s+/g, " ").trim() : ""; })
    .filter(function (name) { return name && /\s(y|e|con|mas)\s|[,+;]/.test(name); }));
}

// Devuelve los fragmentos del texto original (con mayúsculas y tildes). Con
// `foods`, respeta los nombres de alimentos que contienen «con», «y»…
export function splitFoodText(text, foods) {
  const original = Array.from(String(text == null ? "" : text).normalize("NFC")).slice(0, MAX_TEXT).join("");
  const folded = normalizeText(original);
  const cut = new Array(folded.length).fill(false);
  const isDigit = function (ch) { return ch >= "0" && ch <= "9"; };
  for (let i = 0; i < folded.length; i += 1) {
    const ch = folded.charAt(i);
    if (ch === "\n" || ch === "\r" || ch === ";" || ch === "+") cut[i] = true;
    else if ((ch === "," || ch === ".") && !(isDigit(folded.charAt(i - 1)) && isDigit(folded.charAt(i + 1)))) cut[i] = true;
  }
  SEPARATOR_WORDS.lastIndex = 0;
  let match;
  while ((match = SEPARATOR_WORDS.exec(folded))) {
    const start = match.index;
    // «un plátano y medio», «un kilo y medio de patatas»: no se trocea.
    if ((match[1] === "y" || match[1] === "e") && HALF_AFTER.test(folded.slice(start))) {
      SEPARATOR_WORDS.lastIndex = start + 1;
      continue;
    }
    for (let k = start; k < start + match[0].length; k += 1) cut[k] = true;
    SEPARATOR_WORDS.lastIndex = start + match[0].length - 1;
  }
  const letter = function (ch) { return /[a-z0-9]/.test(ch || ""); };
  protectedNames(foods).forEach(function (name) {
    let at = folded.indexOf(name);
    while (at >= 0) {
      if (!letter(folded.charAt(at - 1)) && !letter(folded.charAt(at + name.length))) {
        for (let k = at; k < at + name.length; k += 1) cut[k] = false;
      }
      at = folded.indexOf(name, at + 1);
    }
  });
  const parts = [];
  let from = 0;
  for (let i = 0; i <= folded.length; i += 1) {
    if (i === folded.length || cut[i]) {
      const piece = original.slice(from, i).trim();
      if (piece) parts.push(piece);
      from = i + 1;
    }
  }
  return parts.slice(0, MAX_ITEMS);
}

// --- Cantidad y unidad ---------------------------------------------------------

function numberValue(token) {
  if (FRACTION_CHARS[token] != null) return FRACTION_CHARS[token];
  if (/^\d+([.,]\d+)?$/.test(token)) return Number(token.replace(",", "."));
  const frac = /^(\d+)\/(\d+)$/.exec(token);
  if (frac && Number(frac[2]) > 0) return Number(frac[1]) / Number(frac[2]);
  return null;
}

// Lee una cantidad desde tokens[i]. Devuelve { value, next, approx } o null.
function readQuantity(tokens, i) {
  let approx = false;
  let k = i;
  while (k < tokens.length && APPROX_WORDS.has(tokens[k])) { approx = true; k += 1; }
  const t = tokens[k];
  if (t == null) return null;
  let value = numberValue(t);
  let next = k + 1;
  if (value != null) {
    const second = numberValue(tokens[next] || "");
    if (second != null && second < 1 && /\/|[½¼¾⅓⅔]/.test(tokens[next])) { value += second; next += 1; }
  } else if ((t === "un" || t === "una") && tokens[k + 1] === "par") {
    value = 2; next = k + 2;
  } else if (t === "par") {
    value = 2; next = k + 1;
  } else if ((t === "un" || t === "una") && /^cuarto$/.test(tokens[k + 1] || "")) {
    value = 0.25; next = k + 2;
  } else if (NUMBER_WORDS[t] != null) {
    value = NUMBER_WORDS[t];
  } else if (approx) {
    return { value: null, next: k, approx: true };
  } else {
    return null;
  }
  const after = tokens[next];
  if (after === "cuarto" || after === "cuartos") { value = value / 4; next += 1; }
  else if (after === "tercio" || after === "tercios") { value = value / 3; next += 1; }
  else if (after === "docena" || after === "docenas") { value = value * 12; next += 1; }
  return { value: value, next: next, approx: approx };
}

// Unidad en tokens[i] (dos palabras primero: «cucharada sopera», «lata escurrida»).
function readUnit(tokens, i, index) {
  for (let size = 2; size >= 1; size -= 1) {
    const slice = tokens.slice(i, i + size);
    if (slice.length < size) continue;
    const sing = slice.map(singular);
    const key = sing.join(" ");
    if (size === 1) {
      const aliased = Object.prototype.hasOwnProperty.call(UNIT_ALIASES, key) ? UNIT_ALIASES[key] : key;
      if (aliased && UNITS[aliased]) {
        return { key: aliased, tokens: [aliased], kind: UNITS[aliased].kind, next: i + 1, word: tokens[i] };
      }
    }
    if (index.medians.has(key)) {
      return { key: key, tokens: sing, kind: "household", next: i + size, word: slice.join(" ") };
    }
  }
  return null;
}

function skipLinkers(tokens, i) {
  let k = i;
  while (k < tokens.length && (tokens[k] === "de" || tokens[k] === "del")) k += 1;
  return k;
}

// Gramos para una cantidad y unidad de un alimento concreto.
function gramsFor(food, entry, quantity, unit, index) {
  const qty = quantity == null ? null : quantity;
  const base = Number(food.base) > 0 ? Number(food.base) : 100;
  const hh = entry.household;
  const measures = FOOD_MEASURES[food.id] || {};
  const density = /^aceite/.test(food.id) ? 0.92 : 1;
  if (unit) {
    const n = qty == null ? 1 : qty;
    const def = UNITS[unit.key];
    if (def && def.kind === "mass") return { grams: n * def.grams, certainty: 1, estimated: false };
    if (def && def.kind === "volume") return { grams: n * def.grams * density, certainty: 1, estimated: false };
    if (householdMatches(entry, unit.tokens)) return { grams: n * hh.per, certainty: 1, estimated: false };
    if (measures[unit.key]) return { grams: n * measures[unit.key], certainty: 0.95, estimated: false };
    if (def && def.kind === "measure") {
      const liquid = hh && hh.tokens.some(function (t) { return t[0] === "vaso"; });
      const per = liquid && def.liquid ? def.liquid : def.grams;
      return { grams: n * per, certainty: 0.9, estimated: false };
    }
    if (def && def.kind === "piece") {
      if (hh) return { grams: n * hh.per, certainty: 0.95, estimated: false };
      if (PIECES[food.id]) return { grams: n * PIECES[food.id], certainty: 0.9, estimated: false };
      return { grams: n * base, certainty: 0.7, estimated: true };
    }
    if (def && def.kind === "portion") return { grams: n * (unit.grams > 0 ? unit.grams : base), certainty: 0.85, estimated: true };
    if (unit.kind === "household" && index.medians.has(unit.key)) {
      return { grams: n * index.medians.get(unit.key), certainty: 0.8, estimated: true };
    }
  }
  if (qty != null) {
    // «20 almendras» son piezas; «200 pollo» son gramos (nadie come 200 pechugas).
    const bigCount = function (per) { return qty >= 20 && per >= 20; };
    if (hh && !bigCount(hh.per)) return { grams: qty * hh.per, certainty: 0.95, estimated: false };
    if (PIECES[food.id] && !bigCount(PIECES[food.id])) return { grams: qty * PIECES[food.id], certainty: 0.9, estimated: false };
    if (qty >= 20) return { grams: qty, certainty: 0.8, estimated: true };
    return { grams: qty * base, certainty: 0.7, estimated: true };
  }
  return { grams: base, certainty: 0.85, estimated: true };
}

export function confidenceLevel(value) {
  const v = Number(value) || 0;
  if (v >= 0.8) return "alta";
  if (v >= 0.6) return "media";
  return "baja";
}

function round2(value) { return Math.round(value * 100) / 100; }

function parseFragment(fragment, index) {
  let tokens = words(fragment);
  // «y medio» al final o antes de «de»: suma media unidad.
  let half = false;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if ((tokens[i] === "y" || tokens[i] === "e") && (tokens[i + 1] === "medio" || tokens[i + 1] === "media")) {
      tokens.splice(i, 2);
      half = true;
      break;
    }
  }
  // Saltar muletillas iniciales («he comido», «de postre»…).
  let i = 0;
  while (i < tokens.length && STOPWORDS.has(tokens[i]) && NUMBER_WORDS[tokens[i]] == null && !APPROX_WORDS.has(tokens[i]) && tokens[i] !== "par") i += 1;
  let quantity = null;
  let approx = false;
  let factor = 1;
  let unit = null;
  const lead = readQuantity(tokens, i);
  if (lead) {
    quantity = lead.value;
    approx = lead.approx;
    i = lead.next;
  }
  // «un poco de»
  if (tokens[i] === "poco") { factor = 0.5; approx = true; i += 1; if (quantity === 1) quantity = null; }
  i = skipLinkers(tokens, i);
  const leadUnit = readUnit(tokens, i, index);
  if (leadUnit) { unit = leadUnit; i = skipLinkers(tokens, leadUnit.next); }
  let rest = tokens.slice(i);
  // Cantidad al final: «arroz 150 g», «huevos x2».
  if (quantity == null && rest.length >= 2) {
    const n = rest.length;
    const trailingUnit = unit ? null : readUnit(rest, n - 1, index);
    const value = numberValue(rest[n - 2]);
    if (value != null && trailingUnit && UNITS[trailingUnit.key] && /^(mass|volume)$/.test(UNITS[trailingUnit.key].kind)) {
      quantity = value; unit = trailingUnit; rest = rest.slice(0, n - 2);
    } else if (rest[n - 2] === "x" && numberValue(rest[n - 1]) != null) {
      quantity = numberValue(rest[n - 1]); rest = rest.slice(0, n - 2);
    }
  }
  if (half) quantity = (quantity == null ? 1 : quantity) + 0.5;
  // «fresas», «huevos» sin cantidad: es el alimento, no una unidad → ración base.
  // En singular («yogur», «plátano») cuenta como una pieza.
  if (unit && unit.kind === "household" && quantity == null && !rest.length) {
    const plural = unit.word.split(" ").some(function (w) { return singular(w) !== w; });
    if (plural || approx) { rest = unit.word.split(" "); unit = null; }
  }
  rest.forEach(function (w) { if (SIZE_WORDS[w]) factor *= SIZE_WORDS[w]; });
  const phrase = rest.filter(function (w) { return !dropWord(w); }).map(singular).filter(function (w) { return !dropWord(w); });
  return { quantity: quantity, approx: approx, factor: factor, unit: unit, phrase: phrase };
}

// parseFoodText(texto, alimentos) → [{ text, quantity, unit, grams, foodId,
// confidence (0–1), level, suggestions, estimated, negligible? }]. foodId es null
// cuando el fragmento no se reconoce; suggestions trae los ids más parecidos.
// negligible: true marca bebidas sin calorías apreciables (café solo, té, agua).
export function parseFoodText(text, foods) {
  const index = indexFoods(foods);
  const out = [];
  splitFoodText(text, foods).forEach(function (fragment) {
    const parsed = parseFragment(fragment, index);
    // Fragmento que solo es cantidad («medio»): se suma al anterior.
    if (!parsed.phrase.length && !parsed.unit && parsed.quantity != null && out.length && out[out.length - 1].foodId) {
      const prev = out[out.length - 1];
      const food = index.byId.get(prev.foodId);
      const entry = index.entries.find(function (e) { return e.food === food; });
      const extra = gramsFor(food, entry, parsed.quantity, prev.unitRef, index);
      prev.grams = clampGrams(prev.grams + extra.grams);
      prev.quantity = prev.quantity == null ? null : prev.quantity + parsed.quantity;
      prev.text += " y " + fragment;
      return;
    }
    let ranked = rankFoods(index, parsed.phrase, parsed.unit);
    // «2 huevos», «un yogur», «medio plátano»: la unidad es el propio alimento.
    if (parsed.unit && parsed.unit.kind === "household") {
      const withUnit = rankFoods(index, parsed.unit.tokens.concat(parsed.phrase), parsed.unit);
      if (withUnit.length && (!ranked.length || withUnit[0].score > ranked[0].score + 0.02)) ranked = withUnit;
    }
    const best = ranked[0];
    if (NEGLIGIBLE.has(parsed.phrase.join(" ")) && !(best && best.score >= 0.9)) {
      out.push({ text: fragment, quantity: parsed.quantity, unit: parsed.unit ? parsed.unit.word : null, grams: 0, foodId: null, confidence: 1, level: "alta", suggestions: [], estimated: false, negligible: true, unitRef: parsed.unit });
      return;
    }
    const suggestions = ranked.slice(best && best.score >= MATCH_MIN ? 1 : 0, 4)
      .filter(function (r) { return r.score >= 0.4; })
      .map(function (r) { return r.entry.food.id; });
    if (!best || best.score < MATCH_MIN) {
      out.push({ text: fragment, quantity: parsed.quantity, unit: parsed.unit ? parsed.unit.word : null, grams: null, foodId: null, confidence: 0, level: "baja", suggestions: suggestions, estimated: true, unitRef: parsed.unit });
      return;
    }
    const portionUnit = typeof best.portion === "number" ? Object.assign({}, PORTION_UNIT, { grams: best.portion }) : PORTION_UNIT;
    const resolved = gramsFor(best.entry.food, best.entry, parsed.quantity, best.portion && !parsed.unit ? portionUnit : parsed.unit, index);
    let confidence = best.score * resolved.certainty * (parsed.approx ? 0.9 : 1);
    const second = ranked[1];
    if (second && second.score >= best.score - 0.03) confidence *= 0.92;
    out.push({
      text: fragment,
      quantity: parsed.quantity,
      unit: parsed.unit ? parsed.unit.word : null,
      grams: clampGrams(resolved.grams * parsed.factor),
      foodId: best.entry.food.id,
      confidence: round2(Math.min(1, confidence)),
      level: confidenceLevel(confidence),
      suggestions: suggestions,
      estimated: resolved.estimated || parsed.approx,
      unitRef: parsed.unit
    });
  });
  return out.map(function (item) {
    const clean = Object.assign({}, item);
    delete clean.unitRef;
    return clean;
  });
}

// Gramos de un fragmento («2 tostadas», «medio vaso») para un alimento elegido a
// mano. `foods` (opcional) aporta las raciones caseras del resto del catálogo.
export function estimateGrams(fragment, food, foods) {
  if (!food || typeof food.id !== "string") return null;
  const list = Array.isArray(foods) && foods.indexOf(food) >= 0 ? foods : (Array.isArray(foods) ? foods.concat([food]) : [food]);
  const index = indexFoods(list);
  const entry = index.entries.find(function (e) { return e.food === food; });
  if (!entry) return null;
  const parsed = parseFragment(String(fragment || ""), index);
  const unit = parsed.unit && parsed.unit.kind === "household" && !householdMatches(entry, parsed.unit.tokens) && !parsed.phrase.length && parsed.quantity != null ? null : parsed.unit;
  return clampGrams(gramsFor(food, entry, parsed.quantity, unit, index).grams * parsed.factor);
}

function clampGrams(value) {
  if (!isFinite(value) || value <= 0) return 1;
  return Math.min(MAX_GRAMS, Math.max(1, Math.round(value)));
}

export const FOOD_TEXT_LIMITS = { maxText: MAX_TEXT, maxItems: MAX_ITEMS, maxGrams: MAX_GRAMS, matchMin: MATCH_MIN };
