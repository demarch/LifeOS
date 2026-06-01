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
  (globalThis as unknown as { __testSqlite2: DBType }).__testSqlite2 = sqlite;
  return { sqlite, db: drizzle(sqlite, { schema }) };
});

import { POST as createRecipe, GET as listRecipes } from '@/app/api/recipes/route';
import { GET as getRecipe, PUT as putRecipe, DELETE as delRecipe } from '@/app/api/recipes/[id]/route';
import { POST as toList } from '@/app/api/recipes/[id]/to-list/route';

const getSqlite = (): DBType =>
  (globalThis as unknown as { __testSqlite2: DBType }).__testSqlite2;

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

const reqJson = (body: unknown) =>
  new Request('http://t/api/recipes', { method: 'POST', body: JSON.stringify(body) });

describe('recipes API', () => {
  beforeEach(() => { clearAll(); seedBase('bli_alho', 'Alho', 'dentes'); });

  it('POST cria receita com ingredientes e GET retorna', async () => {
    const res = await createRecipe(reqJson({
      name: 'Teste', servings: 2, instructions: 'passos',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 2, unit: 'dentes' }],
    }));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const det = await getRecipe(new Request('http://t'), { params: { id } });
    const body = await det.json();
    expect(body.name).toBe('Teste');
    expect(body.ingredients).toHaveLength(1);
    expect(body.ingredients[0].baseListItemId).toBe('bli_alho');
    const all = await (await listRecipes()).json();
    expect(all).toHaveLength(1);
  });

  it('PUT atualiza nome e substitui ingredientes', async () => {
    const { id } = await (await createRecipe(reqJson({
      name: 'Velho', servings: 1, instructions: 'p',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 1, unit: 'dentes' }],
    }))).json();
    const put = await putRecipe(reqJson({
      name: 'Novo', servings: 3, instructions: 'p2',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 5, unit: 'dentes' }],
    }), { params: { id } });
    expect(put.status).toBe(200);
    const body = await (await getRecipe(new Request('http://t'), { params: { id } })).json();
    expect(body.name).toBe('Novo');
    expect(body.servings).toBe(3);
    expect(body.ingredients).toHaveLength(1);
    expect(body.ingredients[0].qty).toBe(5);
  });

  it('GET de id inexistente retorna 404', async () => {
    const det = await getRecipe(new Request('http://t'), { params: { id: 'nope' } });
    expect(det.status).toBe(404);
  });

  it('POST to-list injeta ingredientes na lista ativa', async () => {
    const { id } = await (await createRecipe(reqJson({
      name: 'X', servings: 2, instructions: 'p',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 2, unit: 'dentes' }],
    }))).json();

    const r = await toList(
      new Request('http://t', { method: 'POST', body: JSON.stringify({ targetServings: 4 }) }),
      { params: { id } });
    expect(r.status).toBe(200);
    const summary = await r.json();
    expect(summary).toEqual({ added: 1, merged: 0 });

    const items = getSqlite().prepare('SELECT qty FROM shopping_items').all() as { qty: number }[];
    expect(items[0].qty).toBe(4); // 2 * (4/2)
  });

  it('DELETE remove a receita e seus ingredientes', async () => {
    const { id } = await (await createRecipe(reqJson({
      name: 'X', servings: 1, instructions: 'p',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 1, unit: 'dentes' }],
    }))).json();
    const del = await delRecipe(new Request('http://t', { method: 'DELETE' }), { params: { id } });
    expect(del.status).toBe(200);
    const all = await (await listRecipes()).json();
    expect(all).toHaveLength(0);
    const ings = getSqlite().prepare('SELECT * FROM recipe_ingredients').all();
    expect(ings).toHaveLength(0);
  });
});
