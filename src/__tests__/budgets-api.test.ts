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

describe('POST /api/budgets/categories', () => {
  it('creates a category with valid payload', async () => {
    const { POST } = await import('@/app/api/budgets/categories/route');
    const res = await POST(req('POST', {
      name: 'Pets', kind: 'expense', color: '#abcdef', icon: '🐶', carryover: 0, sortOrder: 110,
    }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({
      name: 'Pets', kind: 'expense', color: '#abcdef', icon: '🐶', carryover: 0, isArchived: 0,
    });
    expect(json.id).toBeTruthy();
  });

  it('rejects empty name with 400', async () => {
    const { POST } = await import('@/app/api/budgets/categories/route');
    const res = await POST(req('POST', { name: '   ', kind: 'expense', color: '#000000', icon: '🐶' }));
    expect(res.status).toBe(400);
  });

  it('rejects invalid kind with 400', async () => {
    const { POST } = await import('@/app/api/budgets/categories/route');
    const res = await POST(req('POST', { name: 'X', kind: 'savings', color: '#000000', icon: '🐶' }));
    expect(res.status).toBe(400);
  });

  it('rejects bad color with 400', async () => {
    const { POST } = await import('@/app/api/budgets/categories/route');
    const res = await POST(req('POST', { name: 'X', kind: 'expense', color: 'red', icon: '🐶' }));
    expect(res.status).toBe(400);
  });

  it('rejects duplicate case-variant name with 400 "Nome já existe"', async () => {
    seedCat({ id: 'p', name: 'Pets' });
    const { POST } = await import('@/app/api/budgets/categories/route');
    const res = await POST(req('POST', { name: 'pets', kind: 'expense', color: '#000000', icon: '🐶' }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe('Nome já existe');
  });
});

describe('PATCH /api/budgets/categories/[id]', () => {
  it('updates name and color', async () => {
    seedCat();
    const { PATCH } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await PATCH(req('PATCH', { name: 'Casa', color: '#000000' }), {
      params: { id: 'c_default' },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ id: 'c_default', name: 'Casa', color: '#000000' });
  });

  it('flips isArchived', async () => {
    seedCat();
    const { PATCH } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await PATCH(req('PATCH', { isArchived: 1 }), { params: { id: 'c_default' } });
    const json = await res.json();
    expect(json.isArchived).toBe(1);
  });

  it('returns 404 when id unknown', async () => {
    const { PATCH } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await PATCH(req('PATCH', { name: 'X' }), { params: { id: 'ghost' } });
    expect(res.status).toBe(404);
  });

  it('rejects bad color even on PATCH', async () => {
    seedCat();
    const { PATCH } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await PATCH(req('PATCH', { color: 'red' }), { params: { id: 'c_default' } });
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/budgets/categories/[id]', () => {
  it('deletes a category with no refs', async () => {
    seedCat();
    const { DELETE } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await DELETE(req('DELETE'), { params: { id: 'c_default' } });
    expect(res.status).toBe(200);
    const count = (getSqlite().prepare('SELECT COUNT(*) c FROM budget_categories').get() as { c: number }).c;
    expect(count).toBe(0);
  });

  it('returns 409 with refs payload when entries reference the category', async () => {
    seedCat();
    seedEntry({ category_id: 'c_default' });
    const { DELETE } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await DELETE(req('DELETE'), { params: { id: 'c_default' } });
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toMatch(/uso|use|refs/i);
    expect(json.refs).toBe(1);
  });

  it('returns 404 when id unknown', async () => {
    const { DELETE } = await import('@/app/api/budgets/categories/[id]/route');
    const res = await DELETE(req('DELETE'), { params: { id: 'ghost' } });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/budgets/limits', () => {
  it('returns limits filtered by monthKey', async () => {
    seedCat();
    seedLimit({ id: 'lA', month_key: '2026-05', amount: 100 });
    seedLimit({ id: 'lB', month_key: '2026-04', amount: 999 });
    const { GET } = await import('@/app/api/budgets/limits/route');
    const url = new URL('http://test/api/budgets/limits?monthKey=2026-05');
    const res = await GET(new Request(url));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveLength(1);
    expect(json[0]).toMatchObject({ id: 'lA', amount: 100, monthKey: '2026-05' });
  });

  it('returns 400 when monthKey missing or malformed', async () => {
    const { GET } = await import('@/app/api/budgets/limits/route');
    expect((await GET(new Request('http://test/api/budgets/limits'))).status).toBe(400);
    expect((await GET(new Request('http://test/api/budgets/limits?monthKey=2026-5'))).status).toBe(400);
  });
});

describe('POST /api/budgets/limits', () => {
  it('inserts a new limit', async () => {
    seedCat();
    const { POST } = await import('@/app/api/budgets/limits/route');
    const res = await POST(req('POST', { categoryId: 'c_default', monthKey: '2026-05', amount: 250 }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({ categoryId: 'c_default', monthKey: '2026-05', amount: 250 });
    expect(json.id).toBeTruthy();
  });

  it('upserts existing (categoryId, monthKey) — same row, new amount', async () => {
    seedCat();
    seedLimit({ id: 'lExisting', month_key: '2026-05', amount: 100 });
    const { POST } = await import('@/app/api/budgets/limits/route');
    const res = await POST(req('POST', { categoryId: 'c_default', monthKey: '2026-05', amount: 777 }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.amount).toBe(777);
    const count = (getSqlite()
      .prepare('SELECT COUNT(*) c FROM budget_limits WHERE category_id = ? AND month_key = ?')
      .get('c_default', '2026-05') as { c: number }).c;
    expect(count).toBe(1);
  });

  it('rejects negative amount with 400', async () => {
    seedCat();
    const { POST } = await import('@/app/api/budgets/limits/route');
    const res = await POST(req('POST', { categoryId: 'c_default', monthKey: '2026-05', amount: -1 }));
    expect(res.status).toBe(400);
  });

  it('rejects malformed monthKey with 400', async () => {
    seedCat();
    const { POST } = await import('@/app/api/budgets/limits/route');
    const res = await POST(req('POST', { categoryId: 'c_default', monthKey: '2026/05', amount: 10 }));
    expect(res.status).toBe(400);
  });

  it('rejects unknown categoryId with 400', async () => {
    const { POST } = await import('@/app/api/budgets/limits/route');
    const res = await POST(req('POST', { categoryId: 'ghost', monthKey: '2026-05', amount: 10 }));
    expect(res.status).toBe(400);
  });
});

describe('POST /api/budgets/limits/copy', () => {
  it('copies all limits from fromMonthKey to toMonthKey', async () => {
    seedCat({ id: 'a' });
    seedCat({ id: 'b', name: 'Mercado', sort_order: 20 });
    seedLimit({ id: 'l1', category_id: 'a', month_key: '2026-04', amount: 100 });
    seedLimit({ id: 'l2', category_id: 'b', month_key: '2026-04', amount: 500 });
    const { POST } = await import('@/app/api/budgets/limits/copy/route');
    const res = await POST(req('POST', { fromMonthKey: '2026-04', toMonthKey: '2026-05' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ copied: 2, skipped: 0 });
    const rows = getSqlite()
      .prepare('SELECT category_id, amount FROM budget_limits WHERE month_key = ? ORDER BY category_id')
      .all('2026-05');
    expect(rows).toEqual([
      { category_id: 'a', amount: 100 },
      { category_id: 'b', amount: 500 },
    ]);
  });

  it('skips categories that already have a limit in toMonthKey', async () => {
    seedCat({ id: 'a' });
    seedCat({ id: 'b', name: 'Mercado', sort_order: 20 });
    seedLimit({ id: 'l1', category_id: 'a', month_key: '2026-04', amount: 100 });
    seedLimit({ id: 'l2', category_id: 'b', month_key: '2026-04', amount: 500 });
    seedLimit({ id: 'l3', category_id: 'a', month_key: '2026-05', amount: 999 });
    const { POST } = await import('@/app/api/budgets/limits/copy/route');
    const res = await POST(req('POST', { fromMonthKey: '2026-04', toMonthKey: '2026-05' }));
    const json = await res.json();
    expect(json).toMatchObject({ copied: 1, skipped: 1 });
    const aAmount = (getSqlite()
      .prepare('SELECT amount FROM budget_limits WHERE category_id = ? AND month_key = ?')
      .get('a', '2026-05') as { amount: number }).amount;
    expect(aAmount).toBe(999);
  });

  it('returns 400 on malformed month keys', async () => {
    const { POST } = await import('@/app/api/budgets/limits/copy/route');
    const res = await POST(req('POST', { fromMonthKey: '04-2026', toMonthKey: '2026-05' }));
    expect(res.status).toBe(400);
  });

  it('returns copied=0 when fromMonth has no limits', async () => {
    const { POST } = await import('@/app/api/budgets/limits/copy/route');
    const res = await POST(req('POST', { fromMonthKey: '2026-04', toMonthKey: '2026-05' }));
    const json = await res.json();
    expect(json).toMatchObject({ copied: 0, skipped: 0 });
  });
});
