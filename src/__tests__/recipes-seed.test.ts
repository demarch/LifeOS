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

import { seedRecipes } from '@/lib/recipes';

const getSqlite = (): DBType =>
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite;

const clearAll = () => {
  const sq = getSqlite();
  sq.exec('DELETE FROM recipe_ingredients;');
  sq.exec('DELETE FROM recipes;');
  sq.exec('DELETE FROM shopping_items;');
  sq.exec('DELETE FROM base_list_items;');
};

describe('seedRecipes', () => {
  beforeEach(clearAll);

  it('insere receitas e garante itens de catálogo', () => {
    seedRecipes();
    const recipes = getSqlite().prepare('SELECT * FROM recipes').all();
    const bases   = getSqlite().prepare('SELECT * FROM base_list_items').all();
    const ings    = getSqlite().prepare('SELECT * FROM recipe_ingredients').all();
    expect(recipes.length).toBeGreaterThanOrEqual(10);
    expect(bases.length).toBeGreaterThan(0);
    expect(ings.length).toBeGreaterThan(0);
  });

  it('é idempotente (rodar 2x não duplica)', () => {
    seedRecipes();
    const after1 = (getSqlite().prepare('SELECT COUNT(*) c FROM recipes').get() as { c: number }).c;
    seedRecipes();
    const after2 = (getSqlite().prepare('SELECT COUNT(*) c FROM recipes').get() as { c: number }).c;
    expect(after2).toBe(after1);
  });

  it('garante base_list_items antes de linkar ingredientes (sem FK órfã)', () => {
    seedRecipes();
    const orphans = getSqlite().prepare(`
      SELECT ri.id FROM recipe_ingredients ri
      LEFT JOIN base_list_items b ON b.id = ri.base_list_item_id
      WHERE b.id IS NULL`).all();
    expect(orphans).toHaveLength(0);
  });
});
