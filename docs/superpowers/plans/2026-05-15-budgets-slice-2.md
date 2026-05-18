# Budgets Slice 2 — `/orcamento` Config Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the `/orcamento` page and its 4 backing API routes so the user can CRUD budget categories and set/copy monthly limits. No `/fluxo` integration yet (that is Slice 3).

**Architecture:** Four thin Next.js route handlers wrap drizzle CRUD against `budget_categories` and `budget_limits` (already shipped in Slice 1). SSR `page.tsx` loads categories + current-month limits and hands them to a client `BudgetShell` that owns tab/state and dispatches optimistic mutations via `fetch`. Validation lives at the route boundary (regex, enum, FK-conflict 409). Existing `:memory:` SQLite harness from `cashflow-api.test.ts` is reused for route tests.

**Tech Stack:** Next.js 14 App Router, TypeScript, drizzle-orm 0.31, better-sqlite3 12, Vitest 1.6, React 18.

**Branch:** `feat/budgets` (continue from Slice 1).

**Spec ref:** `docs/superpowers/specs/2026-05-14-budgets-design.md` §5 Slice 2, §8 (API contracts), §10 (edge cases).

---

## File Map

| Path | Action | Responsibility |
|---|---|---|
| `src/app/api/budgets/categories/route.ts` | CREATE | GET (list, ordered by `sortOrder, name`) + POST (validate, insert). |
| `src/app/api/budgets/categories/[id]/route.ts` | CREATE | PATCH (partial update) + DELETE (409 when `cashFlowEntries.categoryId` references it). |
| `src/app/api/budgets/limits/route.ts` | CREATE | GET by `monthKey` query + POST upsert by `(categoryId, monthKey)`. |
| `src/app/api/budgets/limits/copy/route.ts` | CREATE | POST `{fromMonthKey, toMonthKey}` bulk-copy with skip-existing semantics. |
| `src/__tests__/budgets-api.test.ts` | CREATE | Vitest suite mirroring `cashflow-api.test.ts` for all four routes. |
| `src/app/orcamento/page.tsx` | CREATE | SSR: load categories + current-month limits + month list, render `BudgetShell`. |
| `src/components/pages/orcamento/budget-shell.tsx` | CREATE | Client shell — owns tabs (Despesas / Receitas / Arquivadas), month selector, dialogs. |
| `src/components/pages/orcamento/category-list.tsx` | CREATE | Table rows with inline limit edit, carryover toggle, archive button. |
| `src/components/pages/orcamento/category-form-dialog.tsx` | CREATE | Modal for new category and edit-category. |
| `src/components/pages/orcamento/copy-limits-dialog.tsx` | CREATE | Modal that calls `/api/budgets/limits/copy`. |
| `src/components/atoms/icon.tsx` | (use existing) | Existing icon component. |
| `src/components/atoms/tag.tsx` | (use existing) | Existing tag component. |

`src/lib/budgets.ts` (compute helpers) is **out of scope** here — that lands in Slice 3.

---

## Helper conventions (re-used from existing routes)

- ID generation: `randomUUID()` from `node:crypto`.
- Timestamp: `Math.floor(Date.now() / 1000)` for `createdAt`-style integer seconds (matches `bills/route.ts`).
- Error envelopes: `NextResponse.json({ error: 'message' }, { status })`.
- Validation regex constants live at the top of each route file (no shared validator yet — keep boundary explicit).

---

## Task 1: GET /api/budgets/categories — list

**Files:**
- Create: `src/app/api/budgets/categories/route.ts`
- Create: `src/__tests__/budgets-api.test.ts` (suite skeleton + first describe block)

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/budgets-api.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- budgets-api`
Expected: Vitest reports a module-not-found error for `@/app/api/budgets/categories/route` (route file does not exist yet).

- [ ] **Step 3: Implement the route**

Create `src/app/api/budgets/categories/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetCategories } from '@/db/schema';
import { asc } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const KIND_VALUES = ['expense', 'income'] as const;
type Kind = (typeof KIND_VALUES)[number];

export async function GET(): Promise<Response> {
  const rows = db
    .select()
    .from(budgetCategories)
    .orderBy(asc(budgetCategories.sortOrder), asc(budgetCategories.name))
    .all();
  return NextResponse.json(rows);
}

export async function POST(request: Request): Promise<Response> {
  let body: {
    name?:      unknown;
    kind?:      unknown;
    color?:     unknown;
    icon?:      unknown;
    carryover?: unknown;
    sortOrder?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  const kind = body.kind as Kind;
  if (!KIND_VALUES.includes(kind)) {
    return NextResponse.json({ error: 'kind must be expense|income' }, { status: 400 });
  }

  const color = typeof body.color === 'string' ? body.color : '';
  if (!HEX_COLOR.test(color)) {
    return NextResponse.json({ error: 'color must be #rrggbb' }, { status: 400 });
  }

  const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
  if (!icon) return NextResponse.json({ error: 'icon required' }, { status: 400 });

  const carryover = body.carryover === 1 || body.carryover === true ? 1 : 0;
  const sortOrder = typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
    ? Math.trunc(body.sortOrder)
    : 0;

  const id  = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  try {
    db.insert(budgetCategories).values({
      id,
      name,
      kind,
      color,
      icon,
      carryover,
      sortOrder,
      isArchived: 0,
      createdAt: now,
    }).run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/UNIQUE/i.test(msg)) {
      return NextResponse.json({ error: 'Nome já existe' }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({
    id, name, kind, color, icon, carryover, sortOrder, isArchived: 0, createdAt: now,
  }, { status: 201 });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-api`
Expected: 2 passes from the GET describe block.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/budgets/categories/route.ts src/__tests__/budgets-api.test.ts
git commit -m "feat(budgets): GET/POST /api/budgets/categories with validation"
```

---

## Task 2: POST /api/budgets/categories — create + validate

**Files:**
- Modify: `src/__tests__/budgets-api.test.ts` (append describe)

(POST is already implemented in Task 1's route. This task just covers it under test.)

- [ ] **Step 1: Append POST tests after the GET describe block**

```ts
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
```

- [ ] **Step 2: Run tests**

Run: `npm run test:run -- budgets-api`
Expected: 7 passes (2 GET + 5 POST).

- [ ] **Step 3: Commit**

```bash
git add src/__tests__/budgets-api.test.ts
git commit -m "test(budgets): POST /api/budgets/categories validation cases"
```

---

## Task 3: PATCH + DELETE /api/budgets/categories/[id]

**Files:**
- Create: `src/app/api/budgets/categories/[id]/route.ts`
- Modify: `src/__tests__/budgets-api.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/__tests__/budgets-api.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- budgets-api`
Expected: 4 PATCH + 3 DELETE failures with module-not-found for `@/app/api/budgets/categories/[id]/route`.

- [ ] **Step 3: Implement the route**

Create `src/app/api/budgets/categories/[id]/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetCategories, cashFlowEntries } from '@/db/schema';
import { eq, sql } from 'drizzle-orm';

interface Ctx { params: { id: string } }

const HEX_COLOR  = /^#[0-9a-f]{6}$/i;
const KIND_VALUES = ['expense', 'income'] as const;

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  const existing = db
    .select()
    .from(budgetCategories)
    .where(eq(budgetCategories.id, params.id))
    .get();
  if (!existing) return NextResponse.json({ error: 'not found' }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const patch: Partial<typeof budgetCategories.$inferInsert> = {};

  if ('name' in body) {
    const v = typeof body.name === 'string' ? body.name.trim() : '';
    if (!v) return NextResponse.json({ error: 'name required' }, { status: 400 });
    patch.name = v;
  }
  if ('kind' in body) {
    if (!KIND_VALUES.includes(body.kind as 'expense' | 'income')) {
      return NextResponse.json({ error: 'kind must be expense|income' }, { status: 400 });
    }
    patch.kind = body.kind as 'expense' | 'income';
  }
  if ('color' in body) {
    if (typeof body.color !== 'string' || !HEX_COLOR.test(body.color)) {
      return NextResponse.json({ error: 'color must be #rrggbb' }, { status: 400 });
    }
    patch.color = body.color;
  }
  if ('icon' in body) {
    const v = typeof body.icon === 'string' ? body.icon.trim() : '';
    if (!v) return NextResponse.json({ error: 'icon required' }, { status: 400 });
    patch.icon = v;
  }
  if ('carryover' in body) patch.carryover  = body.carryover  === 1 || body.carryover  === true ? 1 : 0;
  if ('isArchived' in body) patch.isArchived = body.isArchived === 1 || body.isArchived === true ? 1 : 0;
  if ('sortOrder' in body && typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
    patch.sortOrder = Math.trunc(body.sortOrder);
  }

  try {
    db.update(budgetCategories).set(patch).where(eq(budgetCategories.id, params.id)).run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/UNIQUE/i.test(msg)) return NextResponse.json({ error: 'Nome já existe' }, { status: 400 });
    throw err;
  }

  const updated = db.select().from(budgetCategories).where(eq(budgetCategories.id, params.id)).get();
  return NextResponse.json(updated);
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  const existing = db
    .select()
    .from(budgetCategories)
    .where(eq(budgetCategories.id, params.id))
    .get();
  if (!existing) return NextResponse.json({ error: 'not found' }, { status: 404 });

  const refRow = db
    .select({ c: sql<number>`count(*)` })
    .from(cashFlowEntries)
    .where(eq(cashFlowEntries.categoryId, params.id))
    .get();
  const refs = refRow?.c ?? 0;
  if (refs > 0) {
    return NextResponse.json(
      { error: `${refs} lançamento(s) em uso`, refs },
      { status: 409 },
    );
  }

  db.delete(budgetCategories).where(eq(budgetCategories.id, params.id)).run();
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-api`
Expected: 14 passes (2 GET + 5 POST + 4 PATCH + 3 DELETE).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/budgets/categories/[id]/route.ts src/__tests__/budgets-api.test.ts
git commit -m "feat(budgets): PATCH/DELETE category route with 409-on-refs guard"
```

---

## Task 4: GET + POST /api/budgets/limits

**Files:**
- Create: `src/app/api/budgets/limits/route.ts`
- Modify: `src/__tests__/budgets-api.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/__tests__/budgets-api.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- budgets-api`
Expected: 7 new failures (route missing).

- [ ] **Step 3: Implement the route**

Create `src/app/api/budgets/limits/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetLimits, budgetCategories } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const MONTH_KEY = /^\d{4}-\d{2}$/;

export async function GET(request: Request): Promise<Response> {
  const monthKey = new URL(request.url).searchParams.get('monthKey') ?? '';
  if (!MONTH_KEY.test(monthKey)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }
  const rows = db
    .select()
    .from(budgetLimits)
    .where(eq(budgetLimits.monthKey, monthKey))
    .all();
  return NextResponse.json(rows);
}

export async function POST(request: Request): Promise<Response> {
  let body: { categoryId?: unknown; monthKey?: unknown; amount?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const categoryId = typeof body.categoryId === 'string' ? body.categoryId : '';
  const monthKey   = typeof body.monthKey   === 'string' ? body.monthKey   : '';
  const amount     = typeof body.amount === 'number' && Number.isFinite(body.amount) ? body.amount : NaN;

  if (!categoryId) return NextResponse.json({ error: 'categoryId required' }, { status: 400 });
  if (!MONTH_KEY.test(monthKey)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ error: 'amount must be ≥ 0' }, { status: 400 });
  }

  const cat = db.select().from(budgetCategories).where(eq(budgetCategories.id, categoryId)).get();
  if (!cat) return NextResponse.json({ error: 'categoryId unknown' }, { status: 400 });

  const existing = db
    .select()
    .from(budgetLimits)
    .where(and(eq(budgetLimits.categoryId, categoryId), eq(budgetLimits.monthKey, monthKey)))
    .get();

  if (existing) {
    db.update(budgetLimits).set({ amount }).where(eq(budgetLimits.id, existing.id)).run();
    return NextResponse.json({ ...existing, amount });
  }

  const id  = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  db.insert(budgetLimits).values({ id, categoryId, monthKey, amount, createdAt: now }).run();
  return NextResponse.json({ id, categoryId, monthKey, amount, createdAt: now }, { status: 201 });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-api`
Expected: 21 passes.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/budgets/limits/route.ts src/__tests__/budgets-api.test.ts
git commit -m "feat(budgets): GET/POST /api/budgets/limits with upsert semantics"
```

---

## Task 5: POST /api/budgets/limits/copy

**Files:**
- Create: `src/app/api/budgets/limits/copy/route.ts`
- Modify: `src/__tests__/budgets-api.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/__tests__/budgets-api.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- budgets-api`
Expected: 4 new failures (route missing).

- [ ] **Step 3: Implement the route**

Create `src/app/api/budgets/limits/copy/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetLimits } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const MONTH_KEY = /^\d{4}-\d{2}$/;

export async function POST(request: Request): Promise<Response> {
  let body: { fromMonthKey?: unknown; toMonthKey?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }
  const from = typeof body.fromMonthKey === 'string' ? body.fromMonthKey : '';
  const to   = typeof body.toMonthKey   === 'string' ? body.toMonthKey   : '';
  if (!MONTH_KEY.test(from) || !MONTH_KEY.test(to)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }

  const source = db.select().from(budgetLimits).where(eq(budgetLimits.monthKey, from)).all();
  const existingTo = db.select().from(budgetLimits).where(eq(budgetLimits.monthKey, to)).all();
  const occupied = new Set(existingTo.map(r => r.categoryId));

  let copied  = 0;
  let skipped = 0;
  const now = Math.floor(Date.now() / 1000);
  for (const row of source) {
    if (occupied.has(row.categoryId)) { skipped++; continue; }
    db.insert(budgetLimits).values({
      id: randomUUID(),
      categoryId: row.categoryId,
      monthKey: to,
      amount: row.amount,
      createdAt: now,
    }).run();
    copied++;
  }

  return NextResponse.json({ copied, skipped });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-api`
Expected: 25 passes total.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/budgets/limits/copy/route.ts src/__tests__/budgets-api.test.ts
git commit -m "feat(budgets): POST /api/budgets/limits/copy bulk-copy with skip-existing"
```

---

## Task 6: SSR page + client shell skeleton

**Files:**
- Create: `src/app/orcamento/page.tsx`
- Create: `src/components/pages/orcamento/budget-shell.tsx`

This task lands the page that renders categories grouped by kind/archived. Empty dialogs come in Tasks 7-9.

- [ ] **Step 1: Create the SSR page**

Create `src/app/orcamento/page.tsx`:

```tsx
import { db } from '@/db/client';
import { budgetCategories, budgetLimits, cashFlowMonths } from '@/db/schema';
import { asc, desc, eq } from 'drizzle-orm';
import { BudgetShell } from '@/components/pages/orcamento/budget-shell';

export const dynamic = 'force-dynamic';

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

interface OrcamentoPageProps {
  searchParams?: { month?: string };
}

export default function OrcamentoPage({ searchParams }: OrcamentoPageProps) {
  const monthKey = searchParams?.month && /^\d{4}-\d{2}$/.test(searchParams.month)
    ? searchParams.month
    : currentMonthKey();

  const categories = db
    .select()
    .from(budgetCategories)
    .orderBy(asc(budgetCategories.sortOrder), asc(budgetCategories.name))
    .all();

  const limits = db
    .select()
    .from(budgetLimits)
    .where(eq(budgetLimits.monthKey, monthKey))
    .all();

  const months = db
    .select()
    .from(cashFlowMonths)
    .orderBy(desc(cashFlowMonths.key))
    .all();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Orçamento</h1>
          <div className="sub">Categorias e limites mensais</div>
        </div>
      </div>
      <BudgetShell
        initialCategories={categories}
        initialLimits={limits}
        initialMonthKey={monthKey}
        knownMonthKeys={months.map(m => m.key)}
      />
    </>
  );
}
```

- [ ] **Step 2: Create the client shell**

Create `src/components/pages/orcamento/budget-shell.tsx`:

```tsx
'use client';
import { useMemo, useState } from 'react';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { CategoryList } from './category-list';

type Tab = 'expense' | 'income' | 'archived';

interface BudgetShellProps {
  initialCategories: BudgetCategory[];
  initialLimits:     BudgetLimit[];
  initialMonthKey:   string;
  knownMonthKeys:    string[];
}

export function BudgetShell({
  initialCategories,
  initialLimits,
  initialMonthKey,
  knownMonthKeys,
}: BudgetShellProps) {
  const [categories, setCategories] = useState<BudgetCategory[]>(initialCategories);
  const [limits,     setLimits]     = useState<BudgetLimit[]>(initialLimits);
  const [monthKey,   setMonthKey]   = useState(initialMonthKey);
  const [tab,        setTab]        = useState<Tab>('expense');

  const limitByCat = useMemo(() => {
    const m: Record<string, BudgetLimit> = {};
    for (const l of limits) m[l.categoryId] = l;
    return m;
  }, [limits]);

  const visible = useMemo(() => {
    if (tab === 'archived') return categories.filter(c => c.isArchived === 1);
    return categories.filter(c => c.isArchived === 0 && c.kind === tab);
  }, [categories, tab]);

  const months = useMemo(() => {
    const set = new Set([initialMonthKey, ...knownMonthKeys]);
    return [...set].sort().reverse();
  }, [initialMonthKey, knownMonthKeys]);

  return (
    <>
      <div className="tabs">
        {([['expense', 'Despesas'], ['income', 'Receitas'], ['archived', 'Arquivadas']] as const).map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >{label}</button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <select value={monthKey} onChange={e => setMonthKey(e.target.value)}>
            {months.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
      </div>

      <CategoryList
        categories={visible}
        limitByCat={limitByCat}
        monthKey={monthKey}
        onCategoriesChange={setCategories}
        onLimitsChange={setLimits}
      />
    </>
  );
}
```

- [ ] **Step 3: Create a placeholder `category-list.tsx` so the import resolves**

Create `src/components/pages/orcamento/category-list.tsx`:

```tsx
'use client';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';

interface CategoryListProps {
  categories: BudgetCategory[];
  limitByCat: Record<string, BudgetLimit>;
  monthKey:   string;
  onCategoriesChange: (next: BudgetCategory[]) => void;
  onLimitsChange:     (next: BudgetLimit[]) => void;
}

export function CategoryList({ categories }: CategoryListProps) {
  if (categories.length === 0) {
    return <p style={{ color: 'var(--text-1)' }}>Nenhuma categoria.</p>;
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Categoria</th>
          <th>Limite</th>
        </tr>
      </thead>
      <tbody>
        {categories.map(c => (
          <tr key={c.id}>
            <td>{c.icon} {c.name}</td>
            <td>—</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 5: Smoke-test in browser**

Run (background): `npm run dev`
Navigate to `http://localhost:3000/orcamento`.
Expected: page renders with the 3 tabs and the 12 curated categories in the Despesas tab (10 expense) / Receitas tab (2 income). Stop the dev server after verifying.

- [ ] **Step 6: Commit**

```bash
git add src/app/orcamento/page.tsx src/components/pages/orcamento/budget-shell.tsx src/components/pages/orcamento/category-list.tsx
git commit -m "feat(budgets): /orcamento SSR page + tabbed shell + read-only category list"
```

---

## Task 7: Inline limit edit + carryover toggle + archive

**Files:**
- Modify: `src/components/pages/orcamento/category-list.tsx`

- [ ] **Step 1: Replace `category-list.tsx` with the editable version**

```tsx
'use client';
import { useState } from 'react';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { fmt } from '@/lib/fmt';

interface CategoryListProps {
  categories: BudgetCategory[];
  limitByCat: Record<string, BudgetLimit>;
  monthKey:   string;
  onCategoriesChange: (next: BudgetCategory[] | ((prev: BudgetCategory[]) => BudgetCategory[])) => void;
  onLimitsChange:     (next: BudgetLimit[]     | ((prev: BudgetLimit[]) => BudgetLimit[])) => void;
}

export function CategoryList({
  categories,
  limitByCat,
  monthKey,
  onCategoriesChange,
  onLimitsChange,
}: CategoryListProps) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  if (categories.length === 0) {
    return <p style={{ color: 'var(--text-1)' }}>Nenhuma categoria.</p>;
  }

  const commitLimit = async (cat: BudgetCategory) => {
    const raw = draft[cat.id];
    if (raw == null) return;
    const amount = parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) {
      setDraft(d => ({ ...d, [cat.id]: '' }));
      return;
    }
    const res = await fetch('/api/budgets/limits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId: cat.id, monthKey, amount }),
    });
    if (!res.ok) return;
    const row = (await res.json()) as BudgetLimit;
    onLimitsChange(prev => {
      const others = prev.filter(l => !(l.categoryId === cat.id && l.monthKey === monthKey));
      return [...others, row];
    });
    setDraft(d => ({ ...d, [cat.id]: '' }));
  };

  const toggleCarryover = async (cat: BudgetCategory) => {
    const next: 0 | 1 = cat.carryover ? 0 : 1;
    const res = await fetch(`/api/budgets/categories/${cat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ carryover: next }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as BudgetCategory;
    onCategoriesChange(prev => prev.map(c => c.id === cat.id ? updated : c));
  };

  const toggleArchive = async (cat: BudgetCategory) => {
    const next: 0 | 1 = cat.isArchived ? 0 : 1;
    const res = await fetch(`/api/budgets/categories/${cat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: next }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as BudgetCategory;
    onCategoriesChange(prev => prev.map(c => c.id === cat.id ? updated : c));
  };

  const removeCategory = async (cat: BudgetCategory) => {
    const res = await fetch(`/api/budgets/categories/${cat.id}`, { method: 'DELETE' });
    if (res.status === 409) {
      const json = await res.json();
      alert(`${json.error}. Arquive a categoria ou reatribua os lançamentos.`);
      return;
    }
    if (!res.ok) return;
    onCategoriesChange(prev => prev.filter(c => c.id !== cat.id));
  };

  return (
    <table className="table">
      <thead>
        <tr>
          <th>Categoria</th>
          <th>Limite ({monthKey})</th>
          <th>Carryover</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {categories.map(c => {
          const limit = limitByCat[c.id]?.amount ?? 0;
          const draftValue = draft[c.id] ?? '';
          return (
            <tr key={c.id}>
              <td>
                <span style={{ background: c.color, padding: '2px 6px', borderRadius: 4, marginRight: 6 }}>
                  {c.icon}
                </span>
                {c.name}
              </td>
              <td>
                <input
                  type="text"
                  placeholder={fmt(limit)}
                  value={draftValue}
                  onChange={e => setDraft(d => ({ ...d, [c.id]: e.target.value }))}
                  onBlur={() => commitLimit(c)}
                  onKeyDown={e => { if (e.key === 'Enter') commitLimit(c); }}
                  style={{ width: 110 }}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={c.carryover === 1}
                  onChange={() => toggleCarryover(c)}
                />
              </td>
              <td>
                <button className="btn ghost" onClick={() => toggleArchive(c)}>
                  {c.isArchived ? 'Reativar' : 'Arquivar'}
                </button>
                {c.isArchived === 1 && (
                  <button className="btn ghost" onClick={() => removeCategory(c)}>
                    Excluir
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Smoke-test**

Run: `npm run dev`
- Type `500` into the Moradia limit input → blur → reload → value persists.
- Toggle carryover → reload → checkbox stays.
- Archive a category → it moves to the Arquivadas tab → reactivate.
- Stop the dev server.

- [ ] **Step 4: Commit**

```bash
git add src/components/pages/orcamento/category-list.tsx
git commit -m "feat(budgets): inline limit edit + carryover + archive in category-list"
```

---

## Task 8: New-category dialog

**Files:**
- Create: `src/components/pages/orcamento/category-form-dialog.tsx`
- Modify: `src/components/pages/orcamento/budget-shell.tsx`

- [ ] **Step 1: Create the dialog**

Create `src/components/pages/orcamento/category-form-dialog.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import type { BudgetCategory } from '@/db/schema';

interface CategoryFormDialogProps {
  open:    boolean;
  onClose: () => void;
  onCreated: (cat: BudgetCategory) => void;
}

const DEFAULT_COLOR = '#a78bfa';

export function CategoryFormDialog({ open, onClose, onCreated }: CategoryFormDialogProps) {
  const [name,      setName]      = useState('');
  const [kind,      setKind]      = useState<'expense' | 'income'>('expense');
  const [color,     setColor]     = useState(DEFAULT_COLOR);
  const [icon,      setIcon]      = useState('🏷️');
  const [carryover, setCarryover] = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [busy,      setBusy]      = useState(false);

  useEffect(() => {
    if (!open) {
      setName(''); setKind('expense'); setColor(DEFAULT_COLOR);
      setIcon('🏷️'); setCarryover(false); setError(null); setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/budgets/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        kind,
        color,
        icon,
        carryover: carryover ? 1 : 0,
        sortOrder: 1000,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? 'Erro ao salvar');
      setBusy(false);
      return;
    }
    onCreated(await res.json() as BudgetCategory);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Nova categoria</h3>
        <label>Nome
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>Tipo
          <select value={kind} onChange={e => setKind(e.target.value as 'expense' | 'income')}>
            <option value="expense">Despesa</option>
            <option value="income">Receita</option>
          </select>
        </label>
        <label>Cor
          <input type="color" value={color} onChange={e => setColor(e.target.value)} />
        </label>
        <label>Ícone
          <input value={icon} onChange={e => setIcon(e.target.value)} maxLength={2} style={{ width: 60 }} />
        </label>
        <label>
          <input type="checkbox" checked={carryover} onChange={e => setCarryover(e.target.checked)} />
          Carryover
        </label>
        {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" onClick={submit} disabled={busy || !name.trim()}>Criar</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Wire the dialog into the shell**

Edit `src/components/pages/orcamento/budget-shell.tsx`. Replace the file with:

```tsx
'use client';
import { useMemo, useState } from 'react';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { CategoryList } from './category-list';
import { CategoryFormDialog } from './category-form-dialog';

type Tab = 'expense' | 'income' | 'archived';

interface BudgetShellProps {
  initialCategories: BudgetCategory[];
  initialLimits:     BudgetLimit[];
  initialMonthKey:   string;
  knownMonthKeys:    string[];
}

export function BudgetShell({
  initialCategories,
  initialLimits,
  initialMonthKey,
  knownMonthKeys,
}: BudgetShellProps) {
  const [categories, setCategories] = useState<BudgetCategory[]>(initialCategories);
  const [limits,     setLimits]     = useState<BudgetLimit[]>(initialLimits);
  const [monthKey,   setMonthKey]   = useState(initialMonthKey);
  const [tab,        setTab]        = useState<Tab>('expense');
  const [newOpen,    setNewOpen]    = useState(false);

  const limitByCat = useMemo(() => {
    const m: Record<string, BudgetLimit> = {};
    for (const l of limits) m[l.categoryId] = l;
    return m;
  }, [limits]);

  const visible = useMemo(() => {
    if (tab === 'archived') return categories.filter(c => c.isArchived === 1);
    return categories.filter(c => c.isArchived === 0 && c.kind === tab);
  }, [categories, tab]);

  const months = useMemo(() => {
    const set = new Set([initialMonthKey, ...knownMonthKeys]);
    return [...set].sort().reverse();
  }, [initialMonthKey, knownMonthKeys]);

  return (
    <>
      <div className="tabs">
        {([['expense', 'Despesas'], ['income', 'Receitas'], ['archived', 'Arquivadas']] as const).map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >{label}</button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <select value={monthKey} onChange={e => setMonthKey(e.target.value)}>
            {months.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <button className="btn" onClick={() => setNewOpen(true)}>+ Nova categoria</button>
        </div>
      </div>

      <CategoryList
        categories={visible}
        limitByCat={limitByCat}
        monthKey={monthKey}
        onCategoriesChange={setCategories}
        onLimitsChange={setLimits}
      />

      <CategoryFormDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={cat => setCategories(prev => [...prev, cat])}
      />
    </>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Smoke-test**

Run: `npm run dev`
- Click "+ Nova categoria" → fill name "Pets", expense, ícone 🐶 → Criar → row appears in Despesas tab.
- Reopen dialog with name "PETS" → submit → 400 error "Nome já existe" surfaced inline.
- Stop dev server.

- [ ] **Step 5: Commit**

```bash
git add src/components/pages/orcamento/category-form-dialog.tsx src/components/pages/orcamento/budget-shell.tsx
git commit -m "feat(budgets): category-form-dialog + shell wiring for create flow"
```

---

## Task 9: Copy-limits dialog

**Files:**
- Create: `src/components/pages/orcamento/copy-limits-dialog.tsx`
- Modify: `src/components/pages/orcamento/budget-shell.tsx`

- [ ] **Step 1: Create the dialog**

Create `src/components/pages/orcamento/copy-limits-dialog.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import type { BudgetLimit } from '@/db/schema';

interface CopyLimitsDialogProps {
  open:        boolean;
  onClose:     () => void;
  toMonthKey:  string;
  onCopied:    (newLimits: BudgetLimit[]) => void;
}

function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function CopyLimitsDialog({ open, onClose, toMonthKey, onCopied }: CopyLimitsDialogProps) {
  const [fromMonthKey, setFromMonthKey] = useState(prevMonthKey(toMonthKey));
  const [busy,         setBusy]         = useState(false);
  const [error,        setError]        = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFromMonthKey(prevMonthKey(toMonthKey));
      setError(null);
      setBusy(false);
    }
  }, [open, toMonthKey]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/budgets/limits/copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromMonthKey, toMonthKey }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? 'Erro ao copiar');
      setBusy(false);
      return;
    }
    const reload = await fetch(`/api/budgets/limits?monthKey=${toMonthKey}`);
    if (reload.ok) onCopied(await reload.json() as BudgetLimit[]);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Copiar limites</h3>
        <label>De
          <input value={fromMonthKey} onChange={e => setFromMonthKey(e.target.value)} placeholder="YYYY-MM" />
        </label>
        <label>Para
          <input value={toMonthKey} disabled />
        </label>
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
          Categorias que já têm limite em {toMonthKey} são preservadas.
        </div>
        {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" onClick={submit} disabled={busy || !/^\d{4}-\d{2}$/.test(fromMonthKey)}>
            Copiar
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Add the action button to the shell**

Edit `src/components/pages/orcamento/budget-shell.tsx`. Add the import:

```ts
import { CopyLimitsDialog } from './copy-limits-dialog';
```

Add the state hook (next to the existing `newOpen` state):

```ts
const [copyOpen, setCopyOpen] = useState(false);
```

In the toolbar `<div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>`, insert a button before `+ Nova categoria`:

```tsx
<button className="btn ghost" onClick={() => setCopyOpen(true)}>
  Copiar limites
</button>
```

Below the `<CategoryFormDialog .../>` element, add:

```tsx
<CopyLimitsDialog
  open={copyOpen}
  onClose={() => setCopyOpen(false)}
  toMonthKey={monthKey}
  onCopied={setLimits}
/>
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Smoke-test**

Run: `npm run dev`
- Set a couple of limits for `2026-04` (use the month dropdown to switch).
- Switch back to current month (`2026-05`).
- Click "Copiar limites" → confirm "from = 2026-04" → submit → limits appear.
- Stop dev server.

- [ ] **Step 5: Commit**

```bash
git add src/components/pages/orcamento/copy-limits-dialog.tsx src/components/pages/orcamento/budget-shell.tsx
git commit -m "feat(budgets): copy-limits-dialog wired to /api/budgets/limits/copy"
```

---

## Task 10: Final verification

- [ ] **Step 1: Full test suite green**

Run: `npm run test:run`
Expected: all tests pass, including the new 25 in `budgets-api.test.ts`.

- [ ] **Step 2: TypeScript clean**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Manual smoke (matches spec §11 Slice 2 checklist)**

Run: `npm run dev`
- `/orcamento` loads with 12 curated categories split across Despesas (10) and Receitas (2).
- Add a new category in the dialog; reload; row persists.
- Edit a limit inline; reload; value persists.
- Copy limits from prev month; categories without an existing limit pick up the copied amount.
- Archive a category; it moves to Arquivadas; reactivate works.
- Try to delete a non-archived category that has a `cashFlowEntries.categoryId` reference (insert one via the Slice 1 migration if needed) → alert with the 409 message appears.

- [ ] **Step 4: Confirm commit chain**

Run: `git log --oneline -12`
Expected: 9 new commits in order (Tasks 1-9), plus the prior Slice 1 chain.

- [ ] **Step 5: Push**

Run: `git push`
Expected: branch updated on origin.

---

## Spec coverage check (self-review)

| Spec §5 Slice 2 / §8 requirement | Task |
|---|---|
| `src/app/orcamento/page.tsx` | Task 6 |
| `src/components/pages/orcamento/budget-shell.tsx` | Tasks 6, 8, 9 |
| `src/components/pages/orcamento/category-list.tsx` | Tasks 6, 7 |
| `src/components/pages/orcamento/category-form-dialog.tsx` | Task 8 |
| `src/components/pages/orcamento/copy-limits-dialog.tsx` | Task 9 |
| `/api/budgets/categories` GET, POST | Tasks 1, 2 |
| `/api/budgets/categories/[id]` PATCH, DELETE | Task 3 |
| `/api/budgets/limits` GET, POST upsert | Task 4 |
| `/api/budgets/limits/copy` POST | Task 5 |
| Single table view inline-edit limit | Task 7 |
| "+ Nova categoria" dialog | Task 8 |
| "Copiar limites do mês anterior" | Task 9 |
| Tabs Despesas / Receitas / Arquivadas | Task 6 |
| 409 on category delete with refs | Task 3 |
| Unique COLLATE NOCASE error → "Nome já existe" | Task 2 |
| `color` regex / `kind` enum / `amount ≥ 0` validation | Tasks 2-4 |
| `monthKey` regex `YYYY-MM` | Tasks 4, 5 |
| Manual smoke `add cat → set limit → reload → persists` | Task 10 |

All §5 Slice 2 + §8 requirements accounted for. §6 type contracts (`BudgetRow`, `computeBudgetMonth`) belong to Slice 3 and stay out of scope here.

---

## Out of scope (lands in later slices)

- `src/lib/budgets.ts` (`computeBudgetMonth`, `effectiveCategoryId`) — Slice 3
- `/fluxo` sidebar lane + entries-table category column — Slice 3
- Reconciliation, threshold toasts, dashboard banner — Slice 4
- `POST /api/budgets/seed` and `POST /api/budgets/bind-legacy` HTTP wrappers — out of scope for v1 (the CLI script from Slice 1 covers the same flow; add HTTP wrappers only if the UI grows a button for them)
- `GET /api/budgets/month` aggregator — Slice 3 (compute lives there)
