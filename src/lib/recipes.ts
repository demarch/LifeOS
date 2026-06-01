import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db, sqlite } from '@/db/client';
import { recipes, recipeIngredients, baseListItems, shoppingItems } from '@/db/schema';
import type { ShoppingItem } from '@/db/schema';

export interface AddToListResult { added: number; merged: number; }

export function addRecipeToList(recipeId: string, targetServings?: number): AddToListResult {
  const recipe = db.select().from(recipes).where(eq(recipes.id, recipeId)).get();
  if (!recipe) throw new Error(`recipe not found: ${recipeId}`);

  // Scale ingredient quantities to the requested number of servings.
  // Non-positive or missing targetServings (or a recipe with no base servings)
  // falls back to the recipe's base portion (factor 1).
  const factor = targetServings != null && targetServings > 0 && recipe.servings > 0
    ? targetServings / recipe.servings
    : 1;

  const ings = db.select().from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, recipeId)).all();
  const active: ShoppingItem[] = db.select().from(shoppingItems).all();
  const now = Math.floor(Date.now() / 1000);

  let added = 0, merged = 0;

  for (const ing of ings) {
    const scaledQty = ing.qty * factor;
    const matchIdx = active.findIndex(
      s => s.baseListItemId === ing.baseListItemId && s.unit === ing.unit,
    );
    if (matchIdx !== -1) {
      const match = active[matchIdx];
      db.update(shoppingItems)
        .set({ qty: match.qty + scaledQty })
        .where(eq(shoppingItems.id, match.id)).run();
      active[matchIdx] = { ...match, qty: match.qty + scaledQty };
      merged++;
    } else {
      const base = db.select().from(baseListItems)
        .where(eq(baseListItems.id, ing.baseListItemId)).get();
      if (!base) throw new Error(`base item not found: ${ing.baseListItemId}`);
      const id = randomUUID();
      const newItem: ShoppingItem = {
        id,
        name: base.name,
        category: base.category,
        qty: scaledQty,
        isRecurring: 0,
        isChecked: 0,
        baseListItemId: base.id,
        unit: ing.unit,
        createdAt: now,
      };
      db.insert(shoppingItems).values(newItem).run();
      active.push(newItem);
      added++;
    }
  }
  return { added, merged };
}

interface SeedBase { id: string; name: string; category: string; unit: string; }
interface SeedIng  { baseId: string; qty: number; unit: string; }
interface SeedRecipe {
  id: string; name: string; servings: number; instructions: string; ings: SeedIng[];
}

// Catálogo de itens referenciados pelas receitas (slugs estáveis -> idempotente por PK)
export const RECIPE_SEED_BASE: SeedBase[] = [
  { id: 'bli_arroz',    name: 'Arroz',          category: 'Mercado',    unit: 'g' },
  { id: 'bli_feijao',   name: 'Feijão',         category: 'Mercado',    unit: 'g' },
  { id: 'bli_frango',   name: 'Frango',         category: 'Açougue',    unit: 'g' },
  { id: 'bli_alho',     name: 'Alho',           category: 'Hortifruti', unit: 'dentes' },
  { id: 'bli_cebola',   name: 'Cebola',         category: 'Hortifruti', unit: 'un' },
  { id: 'bli_ovo',      name: 'Ovos',           category: 'Mercado',    unit: 'un' },
  { id: 'bli_macarrao', name: 'Macarrão',       category: 'Mercado',    unit: 'g' },
  { id: 'bli_oleo',     name: 'Óleo',           category: 'Mercado',    unit: 'ml' },
  { id: 'bli_leite',    name: 'Leite',          category: 'Mercado',    unit: 'ml' },
  { id: 'bli_farinha',  name: 'Farinha',        category: 'Mercado',    unit: 'g' },
  { id: 'bli_sal',      name: 'Sal',            category: 'Mercado',    unit: 'g' },
  { id: 'bli_creme',    name: 'Creme de leite', category: 'Mercado',    unit: 'g' },
  { id: 'bli_tomate',   name: 'Molho de tomate',category: 'Mercado',    unit: 'g' },
  { id: 'bli_banana',   name: 'Banana',         category: 'Hortifruti', unit: 'un' },
  { id: 'bli_alface',   name: 'Alface',         category: 'Hortifruti', unit: 'un' },
];

export const RECIPE_SEED: SeedRecipe[] = [
  { id: 'rec_arroz', name: 'Arroz branco', servings: 4,
    instructions: '1. Refogue alho no óleo. 2. Adicione arroz e água. 3. Cozinhe 15min.',
    ings: [
      { baseId: 'bli_arroz', qty: 300, unit: 'g' },
      { baseId: 'bli_alho',  qty: 2,   unit: 'dentes' },
      { baseId: 'bli_oleo',  qty: 30,  unit: 'ml' },
      { baseId: 'bli_sal',   qty: 5,   unit: 'g' },
    ] },
  { id: 'rec_feijao', name: 'Feijão', servings: 4,
    instructions: '1. Cozinhe o feijão na pressão. 2. Refogue alho e cebola. 3. Junte e tempere.',
    ings: [
      { baseId: 'bli_feijao', qty: 400, unit: 'g' },
      { baseId: 'bli_alho',   qty: 3,   unit: 'dentes' },
      { baseId: 'bli_cebola', qty: 1,   unit: 'un' },
      { baseId: 'bli_oleo',   qty: 20,  unit: 'ml' },
    ] },
  { id: 'rec_strogonoff', name: 'Strogonoff de frango', servings: 4,
    instructions: '1. Doure o frango. 2. Refogue cebola. 3. Junte molho e creme. 4. Cozinhe 10min.',
    ings: [
      { baseId: 'bli_frango', qty: 600, unit: 'g' },
      { baseId: 'bli_cebola', qty: 1,   unit: 'un' },
      { baseId: 'bli_creme',  qty: 300, unit: 'g' },
      { baseId: 'bli_tomate', qty: 200, unit: 'g' },
    ] },
  { id: 'rec_omelete', name: 'Omelete', servings: 1,
    instructions: '1. Bata os ovos com sal. 2. Frite em fogo médio. 3. Dobre ao meio.',
    ings: [
      { baseId: 'bli_ovo',  qty: 3,  unit: 'un' },
      { baseId: 'bli_oleo', qty: 10, unit: 'ml' },
      { baseId: 'bli_sal',  qty: 2,  unit: 'g' },
    ] },
  { id: 'rec_ovo_mexido', name: 'Ovos mexidos', servings: 1,
    instructions: '1. Bata os ovos. 2. Mexa em fogo baixo até firmar.',
    ings: [
      { baseId: 'bli_ovo',  qty: 2,  unit: 'un' },
      { baseId: 'bli_oleo', qty: 10, unit: 'ml' },
    ] },
  { id: 'rec_macarrao', name: 'Macarrão alho e óleo', servings: 2,
    instructions: '1. Cozinhe o macarrão. 2. Doure alho no óleo. 3. Misture.',
    ings: [
      { baseId: 'bli_macarrao', qty: 200, unit: 'g' },
      { baseId: 'bli_alho',     qty: 4,   unit: 'dentes' },
      { baseId: 'bli_oleo',     qty: 40,  unit: 'ml' },
    ] },
  { id: 'rec_frango_grelhado', name: 'Frango grelhado', servings: 2,
    instructions: '1. Tempere o frango com sal e alho. 2. Grelhe 6min cada lado.',
    ings: [
      { baseId: 'bli_frango', qty: 400, unit: 'g' },
      { baseId: 'bli_alho',   qty: 2,   unit: 'dentes' },
      { baseId: 'bli_sal',    qty: 5,   unit: 'g' },
    ] },
  { id: 'rec_panqueca', name: 'Panqueca', servings: 2,
    instructions: '1. Misture farinha, leite e ovo. 2. Frite finas dos dois lados.',
    ings: [
      { baseId: 'bli_farinha', qty: 200, unit: 'g' },
      { baseId: 'bli_leite',   qty: 300, unit: 'ml' },
      { baseId: 'bli_ovo',     qty: 2,   unit: 'un' },
    ] },
  { id: 'rec_vitamina', name: 'Vitamina de banana', servings: 1,
    instructions: '1. Bata banana com leite no liquidificador.',
    ings: [
      { baseId: 'bli_banana', qty: 2,   unit: 'un' },
      { baseId: 'bli_leite',  qty: 200, unit: 'ml' },
    ] },
  { id: 'rec_salada', name: 'Salada simples', servings: 2,
    instructions: '1. Lave e corte alface, tomate e cebola. 2. Tempere.',
    ings: [
      { baseId: 'bli_alface', qty: 1,   unit: 'un' },
      { baseId: 'bli_tomate', qty: 100, unit: 'g' },
      { baseId: 'bli_cebola', qty: 1,   unit: 'un' },
    ] },
];

export function seedRecipes(): { recipes: number; baseItems: number } {
  const now = Math.floor(Date.now() / 1000);
  let baseCount = 0, recipeCount = 0;

  const insBase = sqlite.prepare(
    `INSERT OR IGNORE INTO base_list_items (id,name,category,default_qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`);
  for (const b of RECIPE_SEED_BASE) {
    baseCount += insBase.run(b.id, b.name, b.category, 1, b.unit, now).changes;
  }

  const insRecipe = sqlite.prepare(
    `INSERT OR IGNORE INTO recipes (id,name,servings,instructions,notes,created_at)
     VALUES (?,?,?,?,NULL,?)`);
  const insIng = sqlite.prepare(
    `INSERT OR IGNORE INTO recipe_ingredients (id,recipe_id,base_list_item_id,qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`);
  for (const rec of RECIPE_SEED) {
    recipeCount += insRecipe.run(rec.id, rec.name, rec.servings, rec.instructions, now).changes;
    rec.ings.forEach((ing, i) => {
      insIng.run(`${rec.id}_ing${i}`, rec.id, ing.baseId, ing.qty, ing.unit, now);
    });
  }

  return { recipes: recipeCount, baseItems: baseCount };
}
