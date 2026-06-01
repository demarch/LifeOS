import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Database as DBType } from 'better-sqlite3';

vi.mock('@/db/client', async () => {
  const Database = (await import('better-sqlite3')).default;
  const fs       = await import('fs');
  const path     = await import('path');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const schema   = await import('@/db/schema');
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'src/__tests__/fixtures/schema.sql'), 'utf8');
  sqlite.exec(sql);
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite = sqlite;
  return { sqlite, db: drizzle(sqlite, { schema }) };
});

import { addRecipeToList } from '@/lib/recipes';

const getSqlite = (): DBType =>
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite;

const clearAll = () => {
  const sq = getSqlite();
  sq.exec('DELETE FROM recipe_ingredients;');
  sq.exec('DELETE FROM recipes;');
  sq.exec('DELETE FROM shopping_items;');
  sq.exec('DELETE FROM base_list_items;');
};

const seedBase = (id: string, name: string, unit: string) =>
  getSqlite().prepare(
    `INSERT INTO base_list_items (id,name,category,default_qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`).run(id, name, 'Mercado', 1, unit, 0);

const seedRecipe = (id: string, servings: number) =>
  getSqlite().prepare(
    `INSERT INTO recipes (id,name,servings,instructions,created_at)
     VALUES (?,?,?,?,?)`).run(id, 'R', servings, 'passos', 0);

const seedIng = (id: string, recipeId: string, baseId: string, qty: number, unit: string) =>
  getSqlite().prepare(
    `INSERT INTO recipe_ingredients (id,recipe_id,base_list_item_id,qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`).run(id, recipeId, baseId, qty, unit, 0);

const activeItems = () =>
  getSqlite().prepare(`SELECT * FROM shopping_items`).all() as Array<{
    base_list_item_id: string; qty: number; unit: string; name: string;
  }>;

beforeEach(clearAll);

describe('addRecipeToList', () => {
  it('cria novos shopping_items para ingredientes sem correspondência', () => {
    seedBase('bli_alho', 'Alho', 'dentes');
    seedRecipe('rec_x', 2);
    seedIng('ing1', 'rec_x', 'bli_alho', 2, 'dentes');
    const res = addRecipeToList('rec_x');
    expect(res).toEqual({ added: 1, merged: 0 });
    const items = activeItems();
    expect(items).toHaveLength(1);
    expect(items[0].base_list_item_id).toBe('bli_alho');
    expect(items[0].qty).toBe(2);
    expect(items[0].unit).toBe('dentes');
    expect(items[0].name).toBe('Alho');
  });

  it('soma qty quando já existe item com mesmo baseListItemId e mesma unit', () => {
    seedBase('bli_alho', 'Alho', 'dentes');
    seedRecipe('rec_x', 1);
    seedIng('ing1', 'rec_x', 'bli_alho', 2, 'dentes');
    getSqlite().prepare(
      `INSERT INTO shopping_items (id,name,category,is_recurring,is_checked,created_at,qty,base_list_item_id,unit)
       VALUES (?,?,?,?,?,?,?,?,?)`).run('si1','Alho','Mercado',0,0,0,3,'bli_alho','dentes');
    const res = addRecipeToList('rec_x');
    expect(res).toEqual({ added: 0, merged: 1 });
    const items = activeItems();
    expect(items).toHaveLength(1);
    expect(items[0].qty).toBe(5);
  });

  it('cria linha separada quando a unit difere', () => {
    seedBase('bli_alho', 'Alho', 'g');
    seedRecipe('rec_x', 1);
    seedIng('ing1', 'rec_x', 'bli_alho', 200, 'g');
    getSqlite().prepare(
      `INSERT INTO shopping_items (id,name,category,is_recurring,is_checked,created_at,qty,base_list_item_id,unit)
       VALUES (?,?,?,?,?,?,?,?,?)`).run('si1','Alho','Mercado',0,0,0,2,'bli_alho','dentes');
    const res = addRecipeToList('rec_x');
    expect(res).toEqual({ added: 1, merged: 0 });
    expect(activeItems()).toHaveLength(2);
  });

  it('lança erro quando a receita não existe', () => {
    expect(() => addRecipeToList('nope')).toThrow(/recipe not found/);
  });

  it('escala qty pelo fator de porção', () => {
    seedBase('bli_frango', 'Frango', 'g');
    seedRecipe('rec_x', 4);
    seedIng('ing1', 'rec_x', 'bli_frango', 200, 'g');
    const res = addRecipeToList('rec_x', 6);
    expect(res).toEqual({ added: 1, merged: 0 });
    expect(activeItems()[0].qty).toBe(300);
  });
});
