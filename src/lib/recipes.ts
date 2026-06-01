import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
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
