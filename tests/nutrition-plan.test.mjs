// Propuesta de menú: dietas, calibración frente al objetivo y catálogo de alimentos.
import test from "node:test";
import assert from "node:assert/strict";
import { __test as T } from "../nutrition.js";

const DIETS = ["omnivoro", "pescetariano", "vegetariano", "vegano"];
const DAYS = Object.keys(T.DAYS);
const GOALS = ["mantener", "cut", "gain"];
const DATES = ["2026-03-02", "2026-03-07", "2026-11-15"];

function planFor(diet, weight, day, goal, meals, date, variants, mutate) {
  const ns = T.createNutritionState();
  ns.prefs.diet = diet;
  ns.prefs.goal = goal;
  ns.prefs.mealsPerDay = meals;
  if (mutate) mutate(ns);
  return { ns, plan: T.buildPlan(ns, { weight }, date, day, variants) };
}
const foodsOf = (plan) =>
  plan.meals.flatMap((meal) => meal.items.flatMap((item) => [item.food].concat((item.alternatives || []).map((alt) => alt.food))));

test("ninguna propuesta (platos, cambios equivalentes y variantes) incumple la dieta elegida", () => {
  let checked = 0;
  for (const diet of DIETS) {
    for (const weight of [55, 75, 95]) {
      for (const day of DAYS) {
        for (const variants of [undefined, { overall: 1 }, { overall: 3, desayuno: 2, cena: 1 }, { comida: 5 }]) {
          const { plan } = planFor(diet, weight, day, GOALS[checked % 3], 4 + (checked % 2), DATES[checked % 3], variants);
          for (const food of foodsOf(plan)) {
            assert.ok(T.dietAllows(food, diet), `${food.id} no es válido en la dieta ${diet}`);
            if (diet === "vegano") assert.ok(!food.allergens.some((a) => ["lactosa", "huevo", "pescado", "marisco", "moluscos"].includes(a)), food.id);
            if (diet !== "omnivoro") assert.ok(["plant", "dairy", "egg", "fish"].includes(food.kind), food.id);
            if (diet === "vegetariano") assert.ok(!["fish", "meat"].includes(food.kind), food.id);
            if (diet === "pescetariano") assert.notEqual(food.kind, "meat", food.id);
          }
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 300);
});

test("el catálogo de dietas tiene alimentos suficientes para cubrir cada comida", () => {
  for (const diet of DIETS) {
    const pool = T.filterFoods(T.allFoods(T.createNutritionState()), { ...T.createNutritionState().prefs, diet });
    for (const role of ["protein", "carb", "fat", "produce"]) {
      assert.ok(pool.some((food) => food.role === role), `${diet} sin ${role}`);
    }
    const { plan } = planFor(diet, 75, "strength", "mantener", 4, "2026-03-04");
    assert.ok(plan.meals.every((meal) => meal.items.length >= 2), `${diet}: comida con menos de dos alimentos`);
  }
});

test("la propuesta se calibra al objetivo: kcal y proteína dentro del 10 % en el dominio realista", () => {
  const failures = [];
  let total = 0;
  for (const diet of DIETS) {
    for (const weight of [55, 65, 75, 85, 95]) {
      for (const day of DAYS) {
        for (const goal of GOALS) {
          for (const meals of [4, 5]) {
            const date = DATES[(total += 1) % DATES.length];
            const { plan } = planFor(diet, weight, day, goal, meals, date);
            const dk = (plan.totals.kcal - plan.targets.kcal) / plan.targets.kcal;
            const dp = (plan.totals.protein - plan.targets.protein) / plan.targets.protein;
            if (Math.abs(dk) > 0.1 || Math.abs(dp) > 0.1) failures.push(`${diet} ${weight}kg ${day} ${goal} m${meals}: kcal ${(dk * 100).toFixed(1)}% prot ${(dp * 100).toFixed(1)}%`);
          }
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test("las cantidades respetan los límites de cada alimento y la propuesta es determinista", () => {
  const { plan } = planFor("omnivoro", 75, "match", "mantener", 5, "2026-03-07");
  for (const meal of plan.meals) {
    for (const item of meal.items) {
      assert.ok(item.grams > 0 && Number.isFinite(item.grams), item.food.id);
      assert.ok(item.grams >= item.food.min - 1 && item.grams <= item.food.max + 1, `${item.food.id} ${item.grams}`);
    }
    assert.equal("usedIds" in meal, false);
    assert.equal("variant" in meal, false);
  }
  const again = planFor("omnivoro", 75, "match", "mantener", 5, "2026-03-07").plan;
  assert.deepEqual(
    again.meals.map((m) => m.items.map((i) => i.food.id + ":" + i.grams)),
    plan.meals.map((m) => m.items.map((i) => i.food.id + ":" + i.grams)),
  );
  const other = planFor("omnivoro", 75, "match", "mantener", 5, "2026-03-07", { overall: 1 }).plan;
  assert.notDeepEqual(
    other.meals.map((m) => m.items.map((i) => i.food.id)),
    plan.meals.map((m) => m.items.map((i) => i.food.id)),
    "«Otra propuesta» debe cambiar algún plato",
  );
});

test("la propuesta respeta alergias, evitados y trazas", () => {
  for (const allergens of [["gluten"], ["lactosa", "huevo"], ["frutos-secos", "cacahuete", "sesamo"], ["soja", "pescado", "marisco"]]) {
    const { plan, ns } = planFor("omnivoro", 75, "strength", "mantener", 4, "2026-03-04", { overall: 2 }, (n) => {
      n.prefs.allergens = allergens;
    });
    for (const food of foodsOf(plan)) {
      assert.deepEqual(T.foodAllergenConflicts(food, ns.prefs), [], `${food.id} contiene ${allergens}`);
      assert.deepEqual(T.foodTraceConflicts(food, ns.prefs), [], `${food.id} puede contener trazas de ${allergens}`);
    }
  }
  const { plan } = planFor("omnivoro", 75, "strength", "mantener", 4, "2026-03-04", undefined, (n) => {
    n.prefs.avoidFoodIds = ["pollo-pechuga", "arroz-blanco"];
  });
  assert.ok(!foodsOf(plan).some((food) => ["pollo-pechuga", "arroz-blanco"].includes(food.id)));
});

// ---------------------------------------------------------------------------
// Catálogo: coherencia interna. Las decisiones sobre los alimentos dudosos están documentadas aquí.
// ---------------------------------------------------------------------------

test("catálogo: identificadores únicos, rangos coherentes y datos finitos", () => {
  const ids = new Set();
  for (const food of T.FOODS) {
    assert.ok(!ids.has(food.id), `id duplicado ${food.id}`);
    ids.add(food.id);
    for (const key of ["kcal", "protein", "carbs", "fat"]) assert.ok(Number.isFinite(food[key]) && food[key] >= 0, `${food.id}.${key}`);
    assert.ok(food.protein + food.carbs + food.fat <= 100.5, `${food.id}: macros suman más de 100 g por 100 g`);
    assert.ok(food.slots.length > 0, `${food.id} sin comidas`);
    assert.ok(food.min < food.max && food.base >= food.min && food.base <= food.max, `${food.id}: min/base/max`);
    assert.ok(T.GROUPS[food.group], `${food.id}: grupo desconocido`);
    for (const id of food.allergens.concat(food.traces)) assert.ok(T.ALLERGEN_IDS.includes(id), `${food.id}: alérgeno ${id}`);
    assert.ok(!food.traces.some((id) => food.allergens.includes(id)), `${food.id}: traza repetida como alérgeno`);
  }
});

test("catálogo: las kcal declaradas cuadran con los macros (Atwater) salvo hortalizas ricas en fibra", () => {
  // La fibra aporta ~2 kcal/g pero no se descuenta de los hidratos: en verduras y alguna legumbre la
  // diferencia llega al -25 %. Cualquier otro alimento debe quedar dentro del 15 %.
  const FIBRE_RICH = new Set(["judias-verdes", "coliflor", "brocoli", "espinacas", "calabacin", "champinones", "berenjena", "pimiento", "tomate", "lechuga", "zanahoria", "esparragos", "pepino", "cebolla", "col", "alcachofa"]);
  const off = [];
  for (const food of T.FOODS) {
    const estimate = 4 * food.protein + 4 * food.carbs + 9 * food.fat;
    const deviation = Math.abs(food.kcal - estimate) / Math.max(estimate, 1);
    const limit = FIBRE_RICH.has(food.id) || food.role === "produce" ? 0.3 : 0.15;
    if (deviation > limit && !(food.kcal < 15 && Math.abs(food.kcal - estimate) < 8)) off.push(`${food.id} ${food.kcal} kcal vs ${Math.round(estimate)}`);
  }
  assert.deepEqual(off, []);
});

test("catálogo: el tipo de alimento y sus alérgenos son coherentes", () => {
  for (const food of T.FOODS) {
    if (food.kind === "dairy") assert.ok(food.allergens.includes("lactosa"), `${food.id}: lácteo sin lactosa`);
    if (food.kind === "egg") assert.ok(food.allergens.includes("huevo"), `${food.id}: huevo sin alérgeno huevo`);
    if (food.kind === "fish") assert.ok(food.allergens.some((a) => ["pescado", "marisco", "moluscos"].includes(a)), `${food.id}: pescado sin alérgeno`);
    if (food.kind === "plant") assert.ok(!food.allergens.some((a) => ["lactosa", "huevo", "pescado", "marisco", "moluscos"].includes(a)), `${food.id}: vegetal con alérgeno animal`);
    if (food.kind === "meat") assert.deepEqual(food.allergens, [], `${food.id}: carne con alérgenos`);
    if (food.tags.includes("vegano")) assert.equal(food.kind, "plant", food.id);
  }
});

test("catálogo: carne y pescado indican si el peso es crudo, cocido o de conserva (sin mezclar estados)", () => {
  for (const food of T.FOODS.filter((f) => ["meat", "fish"].includes(f.kind))) {
    assert.match(food.name, /crud|cocid|conserva|escurrid|curad|plancha|asad|ahumad|hervid|al natural|en aceite/i, `${food.id}: «${food.name}» no indica el estado`);
  }
  // Un mismo alimento no puede aparecer a la vez crudo y cocido en el nombre.
  for (const food of T.FOODS) assert.ok(!(/crud/i.test(food.name) && /cocid/i.test(food.name)), food.id);
});

test("catálogo: sin textos en inglés ni mezcla de terminología", () => {
  for (const food of T.FOODS) {
    assert.ok(!/\b(the|and|with|whey|protein|plant|clear|isolate|powder)\b/i.test(food.name), `${food.id}: «${food.name}»`);
    assert.ok(!/nutrici[oó]n/i.test(food.name), food.id);
  }
});

test("catálogo: decisiones sobre los alimentos con trazas o ingredientes dudosos", () => {
  const find = (id) => T.FOODS.find((f) => f.id === id);
  // Chocolate negro: la soja (lecitina) es alérgeno declarado y puede haber trazas de leche y frutos secos.
  const chocolate = find("chocolate-85");
  assert.ok(chocolate.allergens.includes("soja"));
  assert.ok(chocolate.traces.includes("lactosa") || chocolate.traces.includes("frutos-secos"));
  assert.ok(!T.dietAllows(chocolate, "vegano") || !chocolate.allergens.includes("lactosa"));
  // Copos de maíz tostados: contienen extracto de malta de cebada, por lo que se consideran con gluten.
  assert.ok(find("copos-maiz").allergens.includes("gluten"));
  // Fiambre de pavo: las trazas excluyen el alimento a quien evita ese alérgeno.
  const pavo = find("pavo-lonchas");
  for (const id of pavo.traces) {
    assert.ok(!T.filterFoods([pavo], { ...T.createNutritionState().prefs, allergens: [id] }).length, `trazas de ${id} no excluyen el fiambre`);
  }
  // El suplemento de proteína de suero es lácteo y no vegano.
  const whey = T.FOODS.find((f) => /suero/i.test(f.name));
  if (whey) assert.ok(!T.dietAllows(whey, "vegano"));
});
