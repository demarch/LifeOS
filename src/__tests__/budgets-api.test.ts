import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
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
    path.join(process.cwd(), 'src/__tests__/fixtures/schema.sql'),
    'utf8',
  );
  sqlite.exec(sql);
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite = sqlite;
  return { sqlite, db: drizzle(sqlite, { schema }) };
});

const getSqlite = (): DBType =>
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite;

const clearAll = () => {
  const sq = getSqlite();
  sq.exec('DELETE FROM cash_flow_entries;');
  sq.exec('DELETE FROM cash_flow_months;');
  sq.exec('DELETE FROM budget_limits;');
  sq.exec('DELETE FROM budget_categories;');
  sq.exec('DELETE FROM subscriptions;');
  sq.exec('DELETE FROM bills;');
  sq.exec('DELETE FROM transactions;');
  sq.exec('DELETE FROM accounts;');
};

const seedCat = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'c_default',
    name: 'Moradia',
    kind: 'expense',
    color: '#a78bfa',
    icon: '🏠',
    carryover: 0,
    sort_order: 10,
    is_archived: 0,
    created_at: 0,
    ...over,
  };
  getSqlite()
    .prepare(
      `INSERT INTO budget_categories
       (id,name,kind,color,icon,carryover,sort_order,is_archived,created_at)
       VALUES (@id,@name,@kind,@color,@icon,@carryover,@sort_order,@is_archived,@created_at)`,
    )
    .run(row);
  return row;
};

const seedLimit = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'l_default',
    category_id: 'c_default',
    month_key: '2026-05',
    amount: 1000,
    created_at: 0,
    ...over,
  };
  getSqlite()
    .prepare(
      `INSERT INTO budget_limits
       (id,category_id,month_key,amount,created_at)
       VALUES (@id,@category_id,@month_key,@amount,@created_at)`,
    )
    .run(row);
  return row;
};

const seedEntry = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'e1',
    month_id: 'm1',
    day: 1,
    date: '2026-05-01',
    description: '',
    note: null,
    entrada: 0,
    saida: 0,
    source: 'manual',
    source_ref_id: null,
    category_id: null,
    created_at: 0,
    ...over,
  };
  getSqlite()
    .prepare(
      `INSERT INTO cash_flow_months (id,key,name,opening_balance,inherit_opening,created_at,updated_at)
       VALUES ('m1','2026-05','maio',0,0,0,0)`,
    )
    .run();
  getSqlite()
    .prepare(
      `INSERT INTO cash_flow_entries
       (id,month_id,day,date,description,note,entrada,saida,source,source_ref_id,category_id,created_at)
       VALUES (@id,@month_id,@day,@date,@description,@note,@entrada,@saida,@source,@source_ref_id,@category_id,@created_at)`,
    )
    .run(row);
  return row;
};

beforeAll(async () => { await import('@/db/client'); });
beforeEach(() => { clearAll(); });

const req = (method: string, body?: unknown): Request =>
  new Request('http://test', {
    method,
    body: body == null ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });

describe('GET /api/budgets/categories', () => {
  it('returns rows ordered by sortOrder then name', async () => {
    seedCat({ id: 'a', name: 'Zelo',       sort_order: 5  });
    seedCat({ id: 'b', name: 'Aluguel',    sort_order: 10 });
    seedCat({ id: 'c', name: 'Aalimentos', sort_order: 10 });
    const { GET } = await import('@/app/api/budgets/categories/route');
    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.map((c: { id: string }) => c.id)).toEqual(['a', 'c', 'b']);
  });

  it('returns empty array when no rows', async () => {
    const { GET } = await import('@/app/api/budgets/categories/route');
    const json = await (await GET()).json();
    expect(json).toEqual([]);
  });
});
