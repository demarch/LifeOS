# Budgets Slice 3 — `/fluxo` Budget Lane + Categoria column Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the read-only budget sidebar on `/fluxo`, the `+ categoria` chip on the entries table, and the pure compute pipeline (`computeBudgetMonth`, `effectiveCategoryId`) that feeds the bars. Reconciliation (bill/sub fuzzy match) and alerts (color tiers, threshold toast, dashboard banner) are deferred to Slice 4.

**Architecture:** A new pure module `src/lib/budgets.ts` exposes `computeBudgetMonth(monthKey, inputs)` — a function with no DB reads — and re-exports `resolveCategoryId` from `src/lib/budget-seed.ts` (single source of truth). SSR in `src/app/fluxo/page.tsx` loads `budget_categories`, `budget_limits` (current month), and the prev-month inputs for carryover, then hands a `BudgetMonth` to `CashFlowShell`. The shell renders a split-pane layout — entries table on the left, `BudgetLane` ~140px on the right (split into Despesas + Receitas). `entries-table.tsx` gains a `Categoria` column with a chip + native `<select>` dropdown that PATCHes `categoryId` on the entry; the shell updates local `entries` state and recomputes the lane on every render. Server PATCH route accepts `categoryId` (null clears, string must exist in `budget_categories`).

**Tech Stack:** Next.js 14 App Router, TypeScript, drizzle-orm 0.31, better-sqlite3 12, Vitest 1.6, React 18.

**Branch:** `feat/budgets` (continue from Slice 2).

**Spec ref:** `docs/superpowers/specs/2026-05-14-budgets-design.md` §5 Slice 3, §4.3 (compute), §6 (type contracts), §7 (`effectiveCategoryId`), §10 (edge cases).

---

## Slice 3 vs Slice 4 — what stays out

Slice 3 ships the **simple compute**: no bill/sub fuzzy matching, no manual time-switchover, no carryover surplus. This keeps the function dependency-light and ships the visual loop end-to-end. The compute signature already accepts `prevMonth` and `today`, so Slice 4 only extends behavior — no breaking change.

| Behavior | Slice 3 | Slice 4 |
|---|---|---|
| `realSpent` = Σ \|neg tx\| by `effectiveCategoryId` | ✅ | ✅ |
| `effectiveCategoryId` inherits from matched entry | ❌ matched-entry pass returns `undefined` (no matcher) | ✅ |
| `plannedFuture` filter `entry.date >= today` | ✅ | ✅ |
| `plannedFuture` "NOT matched to a real tx" | ❌ (no match in Slice 3) | ✅ |
| `carryIn` | `0` always | computed from `prevMonth.surplus` |
| Bar color tiers (green/yellow/red) | static neutral fill | tiered |
| Threshold toast / dashboard banner | n/a | added |

---

## File Map

| Path | Action | Responsibility |
|---|---|---|
| `src/lib/budgets.ts` | CREATE | `computeBudgetMonth`, `effectiveCategoryId`, re-export `resolveCategoryId`. Pure (no DB). |
| `src/__tests__/budgets-compute.test.ts` | CREATE | Vitest suite for compute + `effectiveCategoryId`. |
| `src/app/api/cashflow/entries/[id]/route.ts` | MODIFY | Accept `categoryId: string \| null` on PATCH; validate FK. |
| `src/__tests__/cashflow-api.test.ts` | MODIFY | Append PATCH-categoryId cases. |
| `src/app/fluxo/page.tsx` | MODIFY | Load categories, limits (this + prev month), compute prev `BudgetMonth`, pass `BudgetMonth` to shell. |
| `src/components/pages/fluxo/cash-flow-shell.tsx` | MODIFY | Accept budget inputs, recompute on entries/tx change, render split-pane with `BudgetLane`. |
| `src/components/pages/fluxo/budget-lane.tsx` | CREATE | Two sections (Despesas, Receitas), maps rows to `BudgetBar`. Empty-state link to `/orcamento`. |
| `src/components/pages/fluxo/budget-bar.tsx` | CREATE | Single split-fill bar (real solid + planned hatched), name + `total/limit` label. |
| `src/components/pages/fluxo/entries-table.tsx` | MODIFY | New `Categoria` column with chip + `<select>` dropdown; calls `onPatch(entryId, 'categoryId', value)`. |
| `src/app/globals.css` | MODIFY | Append CSS for `.fluxo-split`, `.budget-lane`, `.budget-bar` (hatch pattern, layout). |

The compute helpers `matchBillSubEntries`, `classifyManualEntry`, `computeCarryIn` are **out of scope** — Slice 4.

---

## Helper conventions

- Compute is pure: never call `db.*` inside `src/lib/budgets.ts`. SSR layer loads inputs.
- `today` defaults to `new Date()`; tests inject a fixed date.
- `monthKey` regex `/^\d{4}-\d{2}$/` reused as `MONTH_KEY` constant inside the file.
- `prevMonthKey(monthKey)` helper duplicated locally (already implemented in `copy-limits-dialog.tsx`); keep both — extract later when a third copy appears.
- Status thresholds:
  - **expense**: `pct < 0.8 → 'ok'`, `< 1.0 → 'warning'`, `>= 1.0 → 'over'`.
  - **income**: same numbers, label inversion (`>= 1.0 → 'ok'` good, `< 0.8 → 'over'` bad).

---

## Task 1: `src/lib/budgets.ts` — pure compute module

**Files:**
- Create: `src/lib/budgets.ts`
- Create: `src/__tests__/budgets-compute.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/__tests__/budgets-compute.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { BudgetCategory, BudgetLimit, CashFlowEntry, Transaction } from '@/db/schema';
import { computeBudgetMonth, effectiveCategoryId } from '@/lib/budgets';

const cat = (over: Partial<BudgetCategory> = {}): BudgetCategory => ({
  id: 'cat_mercado',
  name: 'Mercado',
  kind: 'expense',
  color: '#34d399',
  icon: '🛒',
  carryover: 0,
  sortOrder: 20,
  isArchived: 0,
  createdAt: 0,
  ...over,
});

const lim = (over: Partial<BudgetLimit> = {}): BudgetLimit => ({
  id: 'l1',
  categoryId: 'cat_mercado',
  monthKey: '2026-05',
  amount: 1000,
  createdAt: 0,
  ...over,
});

const entry = (over: Partial<CashFlowEntry> = {}): CashFlowEntry => ({
  id: 'e1',
  monthId: 'm1',
  day: 15,
  date: '2026-05-15',
  description: '',
  note: null,
  entrada: 0,
  saida: 0,
  source: 'manual',
  sourceRefId: null,
  categoryId: null,
  createdAt: 0,
  ...over,
});

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  pluggyId: null,
  accountId: 'a1',
  description: '',
  amount: 0,
  type: 'debit',
  category: '',
  date: '2026-05-10',
  createdAt: 0,
  ...over,
});

describe('computeBudgetMonth — expense', () => {
  it('sums real tx (negative) by resolved category', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim()],
      entries: [],
      transactions: [tx({ amount: -120, category: 'Mercado' })],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].realSpent).toBe(120);
    expect(out.expense[0].plannedFuture).toBe(0);
    expect(out.expense[0].total).toBe(120);
    expect(out.expense[0].status).toBe('ok');
  });

  it('ignores transfers and positive amounts on expense side', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim()],
      entries: [],
      transactions: [
        tx({ amount: -50, type: 'transfer', category: 'Mercado' }),
        tx({ id: 't2', amount: 80, category: 'Mercado' }),
      ],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].realSpent).toBe(0);
  });

  it('counts future entries as plannedFuture and skips past entries', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim()],
      entries: [
        entry({ id: 'past',   date: '2026-05-05', saida: 100, categoryId: 'cat_mercado' }),
        entry({ id: 'future', date: '2026-05-25', saida: 200, categoryId: 'cat_mercado' }),
      ],
      transactions: [],
      today: new Date('2026-05-15'),
    });
    expect(out.expense[0].plannedFuture).toBe(200);
  });

  it('flags status = over when total >= limit', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim({ amount: 100 })],
      entries: [],
      transactions: [tx({ amount: -150, category: 'Mercado' })],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].status).toBe('over');
  });

  it('flags status = warning between 80 and 100 percent', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim({ amount: 100 })],
      entries: [],
      transactions: [tx({ amount: -85, category: 'Mercado' })],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].status).toBe('warning');
  });

  it('uses prev-month limit when current monthKey has no limit row', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [lim({ id: 'lPrev', monthKey: '2026-04', amount: 500 })],
      entries: [],
      transactions: [],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].limit).toBe(500);
  });

  it('falls back to 0 when no limit row in current or prev month', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat()],
      limits: [],
      entries: [],
      transactions: [],
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].limit).toBe(0);
    expect(out.expense[0].status).toBe('ok');
  });

  it('Slice 3 — carryIn always 0 (carryover deferred to Slice 4)', () => {
    const prevMonth = {
      monthKey: '2026-04',
      expense: [{ catId: 'cat_mercado', name: 'Mercado', color: '', icon: '',
                  kind: 'expense' as const, limit: 1000, carryIn: 0,
                  realSpent: 200, plannedFuture: 0, total: 200, pct: 0.2, status: 'ok' as const }],
      income: [],
    };
    const out = computeBudgetMonth('2026-05', {
      categories: [cat({ carryover: 1 })],
      limits: [lim()],
      entries: [],
      transactions: [],
      prevMonth,
      today: new Date('2026-05-31'),
    });
    expect(out.expense[0].carryIn).toBe(0);
  });
});

describe('computeBudgetMonth — income', () => {
  it('sums positive tx as realReceived, inverted status thresholds', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat({ id: 'cat_salario', name: 'Salário', kind: 'income' })],
      limits: [lim({ categoryId: 'cat_salario', amount: 5000 })],
      entries: [],
      transactions: [tx({ amount: 5500, category: 'Salário' })],
      today: new Date('2026-05-31'),
    });
    expect(out.income[0].realSpent).toBe(5500);
    expect(out.income[0].status).toBe('ok');
  });

  it('income under-target marks status = over (bad)', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat({ id: 'cat_salario', name: 'Salário', kind: 'income' })],
      limits: [lim({ categoryId: 'cat_salario', amount: 5000 })],
      entries: [],
      transactions: [tx({ amount: 1000, category: 'Salário' })],
      today: new Date('2026-05-31'),
    });
    expect(out.income[0].status).toBe('over');
  });

  it('income plannedFuture pulls from entry.entrada, not entry.saida', () => {
    const out = computeBudgetMonth('2026-05', {
      categories: [cat({ id: 'cat_salario', name: 'Salário', kind: 'income' })],
      limits: [lim({ categoryId: 'cat_salario', amount: 5000 })],
      entries: [entry({ date: '2026-05-25', entrada: 5000, categoryId: 'cat_salario' })],
      transactions: [],
      today: new Date('2026-05-15'),
    });
    expect(out.income[0].plannedFuture).toBe(5000);
  });
});

describe('effectiveCategoryId', () => {
  const cats: BudgetCategory[] = [
    cat({ id: 'cat_mercado',  name: 'Mercado' }),
    cat({ id: 'cat_assinaturas', name: 'Assinaturas' }),
    cat({ id: 'cat_outros', name: 'Outros' }),
  ];

  it('returns matched entry categoryId first when provided', () => {
    const id = effectiveCategoryId(tx({ category: 'Outros' }), { matchedEntry: entry({ categoryId: 'cat_mercado' }), categories: cats });
    expect(id).toBe('cat_mercado');
  });

  it('falls through to tx.category when matched entry has no categoryId', () => {
    const id = effectiveCategoryId(tx({ category: 'Mercado' }), { categories: cats });
    expect(id).toBe('cat_mercado');
  });

  it('falls through to tx.description KEYWORDS bridge', () => {
    const id = effectiveCategoryId(tx({ category: '', description: 'NETFLIX.COM 12/12' }), { categories: cats });
    expect(id).toBe('cat_assinaturas');
  });

  it('lands on Outros when nothing resolves', () => {
    const id = effectiveCategoryId(tx({ category: '', description: 'something random' }), { categories: cats });
    expect(id).toBe('cat_outros');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- budgets-compute`
Expected: module-not-found for `@/lib/budgets`.

- [ ] **Step 3: Implement the module**

Create `src/lib/budgets.ts`:

```ts
import type { BudgetCategory, BudgetLimit, CashFlowEntry, Transaction } from '@/db/schema';
import { resolveCategoryId as resolveCategoryIdSeed } from '@/lib/budget-seed';

export interface BudgetRow {
  catId: string;
  name: string;
  color: string;
  icon: string;
  kind: 'expense' | 'income';
  limit: number;
  carryIn: number;
  realSpent: number;
  plannedFuture: number;
  total: number;
  pct: number;
  status: 'ok' | 'warning' | 'over';
}

export interface BudgetMonth {
  monthKey: string;
  expense: BudgetRow[];
  income: BudgetRow[];
}

export interface ComputeBudgetInput {
  categories: BudgetCategory[];
  limits: BudgetLimit[];
  entries: CashFlowEntry[];
  transactions: Transaction[];
  prevMonth?: BudgetMonth;
  today?: Date;
}

const MONTH_KEY = /^\d{4}-\d{2}$/;

function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function resolveLimit(categoryId: string, monthKey: string, limits: BudgetLimit[]): number {
  const cur = limits.find(l => l.categoryId === categoryId && l.monthKey === monthKey);
  if (cur) return cur.amount;
  const prev = limits.find(l => l.categoryId === categoryId && l.monthKey === prevMonthKey(monthKey));
  return prev?.amount ?? 0;
}

export interface EffectiveCategoryDeps {
  matchedEntry?: CashFlowEntry;
  categories: BudgetCategory[];
}

export function effectiveCategoryId(tx: Transaction, deps: EffectiveCategoryDeps): string | null {
  if (deps.matchedEntry?.categoryId) return deps.matchedEntry.categoryId;
  if (tx.category) {
    const byCat = resolveCategoryIdSeed(tx.category, deps.categories);
    if (byCat) return byCat;
  }
  if (tx.description) {
    const byDesc = resolveCategoryIdSeed(tx.description, deps.categories);
    if (byDesc) return byDesc;
  }
  return deps.categories.find(c => c.name.toLowerCase() === 'outros')?.id ?? null;
}

function statusFor(kind: 'expense' | 'income', pct: number): 'ok' | 'warning' | 'over' {
  if (kind === 'expense') {
    if (pct >= 1) return 'over';
    if (pct >= 0.8) return 'warning';
    return 'ok';
  }
  if (pct >= 1) return 'ok';
  if (pct >= 0.8) return 'warning';
  return 'over';
}

export function computeBudgetMonth(monthKey: string, input: ComputeBudgetInput): BudgetMonth {
  if (!MONTH_KEY.test(monthKey)) {
    return { monthKey, expense: [], income: [] };
  }
  const today = input.today ?? new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const monthTx = input.transactions.filter(t => t.date.startsWith(monthKey) && t.type !== 'transfer');
  const monthEntries = input.entries.filter(e => e.date.startsWith(monthKey));

  const rows = input.categories
    .filter(c => c.isArchived === 0)
    .map<BudgetRow>(cat => {
      const limit = resolveLimit(cat.id, monthKey, input.limits);
      const carryIn = 0;

      let realSpent = 0;
      let plannedFuture = 0;

      if (cat.kind === 'expense') {
        for (const t of monthTx) {
          if (t.amount >= 0) continue;
          const effId = effectiveCategoryId(t, { categories: input.categories });
          if (effId === cat.id) realSpent += Math.abs(t.amount);
        }
        for (const e of monthEntries) {
          if (e.categoryId !== cat.id) continue;
          if (e.date >= todayKey) plannedFuture += e.saida;
        }
      } else {
        for (const t of monthTx) {
          if (t.amount <= 0) continue;
          const effId = effectiveCategoryId(t, { categories: input.categories });
          if (effId === cat.id) realSpent += t.amount;
        }
        for (const e of monthEntries) {
          if (e.categoryId !== cat.id) continue;
          if (e.date >= todayKey) plannedFuture += e.entrada;
        }
      }

      const total = realSpent + plannedFuture;
      const denom = Math.max(1, limit + carryIn);
      const pct = total / denom;

      return {
        catId: cat.id,
        name: cat.name,
        color: cat.color,
        icon: cat.icon,
        kind: cat.kind,
        limit,
        carryIn,
        realSpent,
        plannedFuture,
        total,
        pct,
        status: statusFor(cat.kind, pct),
      };
    });

  return {
    monthKey,
    expense: rows.filter(r => r.kind === 'expense'),
    income:  rows.filter(r => r.kind === 'income'),
  };
}

export { resolveCategoryIdSeed as resolveCategoryId };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-compute`
Expected: 14 passes (8 expense + 3 income + 4 effectiveCategoryId — adjust if counts differ).

- [ ] **Step 5: Commit**

```bash
git add src/lib/budgets.ts src/__tests__/budgets-compute.test.ts
git commit -m "feat(budgets): computeBudgetMonth + effectiveCategoryId pure compute"
```

---

## Task 2: PATCH `/api/cashflow/entries/[id]` accepts `categoryId`

**Files:**
- Modify: `src/app/api/cashflow/entries/[id]/route.ts`
- Modify: `src/__tests__/cashflow-api.test.ts`

- [ ] **Step 1: Append failing tests to `cashflow-api.test.ts`**

```ts
describe('PATCH /api/cashflow/entries/[id] — categoryId', () => {
  it('sets categoryId to a known id', async () => {
    seedMonth({ id: 'm1', key: '2026-05' });
    seedEntry({ id: 'e1', month_id: 'm1', date: '2026-05-10' });
    getSqlite().prepare(
      `INSERT INTO budget_categories
       (id,name,kind,color,icon,carryover,sort_order,is_archived,created_at)
       VALUES ('cat_x','Mercado','expense','#34d399','🛒',0,0,0,0)`,
    ).run();
    const { PATCH } = await import('@/app/api/cashflow/entries/[id]/route');
    const res = await PATCH(req('PATCH', { categoryId: 'cat_x' }), { params: { id: 'e1' } });
    expect(res.status).toBe(200);
    expect((await res.json()).categoryId).toBe('cat_x');
  });

  it('clears categoryId when null', async () => {
    seedMonth({ id: 'm1', key: '2026-05' });
    getSqlite().prepare(
      `INSERT INTO budget_categories (id,name,kind,color,icon,carryover,sort_order,is_archived,created_at)
       VALUES ('cat_x','Mercado','expense','#34d399','🛒',0,0,0,0)`,
    ).run();
    seedEntry({ id: 'e1', month_id: 'm1', date: '2026-05-10', category_id: 'cat_x' });
    const { PATCH } = await import('@/app/api/cashflow/entries/[id]/route');
    const res = await PATCH(req('PATCH', { categoryId: null }), { params: { id: 'e1' } });
    expect(res.status).toBe(200);
    expect((await res.json()).categoryId).toBeNull();
  });

  it('rejects unknown categoryId with 400', async () => {
    seedMonth({ id: 'm1', key: '2026-05' });
    seedEntry({ id: 'e1', month_id: 'm1', date: '2026-05-10' });
    const { PATCH } = await import('@/app/api/cashflow/entries/[id]/route');
    const res = await PATCH(req('PATCH', { categoryId: 'ghost' }), { params: { id: 'e1' } });
    expect(res.status).toBe(400);
  });
});
```

`seedMonth` and `seedEntry` already exist in the suite — confirm names match `cashflow-api.test.ts`; if helpers there are inline, copy the pattern used by the existing PATCH tests.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- cashflow-api`
Expected: 3 new failures.

- [ ] **Step 3: Update the route**

Edit `src/app/api/cashflow/entries/[id]/route.ts` — extend the body type and patch block:

```ts
import { budgetCategories } from '@/db/schema';
// ...inside PATCH, after existing field handling:

if ('categoryId' in body) {
  if (body.categoryId === null) {
    patch.categoryId = null;
  } else if (typeof body.categoryId === 'string') {
    const cat = db.select().from(budgetCategories).where(eq(budgetCategories.id, body.categoryId)).get();
    if (!cat) return NextResponse.json({ error: 'categoryId unknown' }, { status: 400 });
    patch.categoryId = body.categoryId;
  } else {
    return NextResponse.json({ error: 'categoryId must be string or null' }, { status: 400 });
  }
}
```

Also extend the `body` interface to include `categoryId?: string | null`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- cashflow-api`
Expected: 3 new passes + all prior cashflow-api tests still green.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/cashflow/entries/[id]/route.ts src/__tests__/cashflow-api.test.ts
git commit -m "feat(budgets): PATCH cashflow entry accepts categoryId with FK guard"
```

---

## Task 3: `BudgetBar` presentational component

**Files:**
- Create: `src/components/pages/fluxo/budget-bar.tsx`
- Modify: `src/app/globals.css` (append `.budget-bar` styles)

- [ ] **Step 1: Create the component**

Create `src/components/pages/fluxo/budget-bar.tsx`:

```tsx
import { fmt } from '@/lib/fmt';
import type { BudgetRow } from '@/lib/budgets';

interface BudgetBarProps {
  row: BudgetRow;
}

export function BudgetBar({ row }: BudgetBarProps) {
  const total = Math.max(1, row.limit + row.carryIn);
  const realPct    = Math.min(100, (row.realSpent     / total) * 100);
  const plannedPct = Math.min(100 - realPct, (row.plannedFuture / total) * 100);
  const fillColor  = row.color;

  return (
    <div className="budget-bar" title={`${row.name}: ${fmt(row.total)} de ${fmt(row.limit + row.carryIn)}`}>
      <div className="budget-bar-head">
        <span className="budget-bar-icon" style={{ background: fillColor }}>{row.icon}</span>
        <span className="budget-bar-name">{row.name}</span>
        <span className="budget-bar-amt">{fmt(row.total)} / {fmt(row.limit + row.carryIn)}</span>
      </div>
      <div className="budget-bar-track">
        <div className="budget-bar-real"    style={{ width: `${realPct}%`,    background: fillColor }} />
        <div className="budget-bar-planned" style={{ width: `${plannedPct}%`, background: `repeating-linear-gradient(45deg, ${fillColor} 0 4px, transparent 4px 8px)` }} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Append CSS to `src/app/globals.css`**

```css
.fluxo-split {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.fluxo-split > .fluxo-main  { flex: 1; min-width: 0; }
.fluxo-split > .budget-lane { width: 220px; flex-shrink: 0; }

.budget-lane h4 {
  font-size: 11px; color: var(--text-3); text-transform: uppercase;
  letter-spacing: 0.05em; margin: 12px 0 6px;
}
.budget-lane-empty {
  font-size: 12px; color: var(--text-3); padding: 8px 0;
}

.budget-bar { padding: 6px 0; }
.budget-bar-head { display: flex; align-items: center; gap: 6px; font-size: 12px; margin-bottom: 4px; }
.budget-bar-icon { width: 18px; height: 18px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; }
.budget-bar-name { flex: 1; }
.budget-bar-amt  { color: var(--text-3); font-variant-numeric: tabular-nums; }
.budget-bar-track {
  display: flex;
  width: 100%;
  height: 6px;
  background: var(--line);
  border-radius: 3px;
  overflow: hidden;
}
.budget-bar-real,
.budget-bar-planned { height: 100%; }
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/components/pages/fluxo/budget-bar.tsx src/app/globals.css
git commit -m "feat(budgets): BudgetBar split-fill component + lane CSS"
```

---

## Task 4: `BudgetLane` sidebar widget

**Files:**
- Create: `src/components/pages/fluxo/budget-lane.tsx`

- [ ] **Step 1: Create the component**

```tsx
import Link from 'next/link';
import { BudgetBar } from './budget-bar';
import type { BudgetMonth } from '@/lib/budgets';

interface BudgetLaneProps {
  budgets: BudgetMonth | null;
}

export function BudgetLane({ budgets }: BudgetLaneProps) {
  if (!budgets || (budgets.expense.length === 0 && budgets.income.length === 0)) {
    return (
      <aside className="budget-lane card">
        <div className="budget-lane-empty">
          Nenhuma categoria. <Link href="/orcamento">Configurar</Link>
        </div>
      </aside>
    );
  }
  return (
    <aside className="budget-lane card">
      {budgets.expense.length > 0 && (
        <>
          <h4>Despesas</h4>
          {budgets.expense.map(r => <BudgetBar key={r.catId} row={r} />)}
        </>
      )}
      {budgets.income.length > 0 && (
        <>
          <h4>Receitas</h4>
          {budgets.income.map(r => <BudgetBar key={r.catId} row={r} />)}
        </>
      )}
    </aside>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/pages/fluxo/budget-lane.tsx
git commit -m "feat(budgets): BudgetLane sidebar with empty-state link"
```

---

## Task 5: SSR compute in `/fluxo/page.tsx`

**Files:**
- Modify: `src/app/fluxo/page.tsx`

- [ ] **Step 1: Extend the SSR loader**

Replace the file with:

```tsx
import { db } from '@/db/client';
import {
  cashFlowMonths, cashFlowEntries, transactions,
  budgetCategories, budgetLimits,
} from '@/db/schema';
import { asc, desc, inArray } from 'drizzle-orm';
import { CashFlowShell } from '@/components/pages/fluxo/cash-flow-shell';
import { computeBudgetMonth } from '@/lib/budgets';

export const dynamic = 'force-dynamic';

function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

interface FluxoPageProps {
  searchParams?: { month?: string };
}

export default function FluxoPage({ searchParams }: FluxoPageProps) {
  const months = db.select().from(cashFlowMonths).orderBy(desc(cashFlowMonths.key)).all();
  const monthIds = months.map(m => m.id);
  const entries = monthIds.length
    ? db.select().from(cashFlowEntries).where(inArray(cashFlowEntries.monthId, monthIds)).orderBy(asc(cashFlowEntries.day)).all()
    : [];
  const monthKeys = months.map(m => m.key);
  const realTx = monthKeys.length
    ? db.select().from(transactions).all().filter(t => monthKeys.some(k => t.date.startsWith(k)))
    : [];

  const requestedKey = searchParams?.month;
  const initialMonthId = requestedKey
    ? months.find(m => m.key === requestedKey)?.id ?? null
    : null;

  const focusKey = requestedKey ?? months[0]?.key ?? currentMonthKey();
  const categories = db.select().from(budgetCategories).all();
  const limits     = db.select().from(budgetLimits).all();

  const initialBudgets = categories.length
    ? computeBudgetMonth(focusKey, {
        categories,
        limits,
        entries,
        transactions: realTx,
        prevMonth: undefined,
      })
    : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Fluxo de Caixa</h1>
          <div className="sub">Planejamento mensal e comparação plano × real</div>
        </div>
      </div>
      <CashFlowShell
        initialMonths={months}
        initialEntries={entries}
        realTransactions={realTx}
        initialMonthId={initialMonthId}
        initialBudgets={initialBudgets}
        budgetCategories={categories}
        budgetLimits={limits}
      />
    </>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: errors only on `CashFlowShell` missing new props — fixed in Task 6.

---

## Task 6: Shell wires lane + recomputes on entries/tx change

**Files:**
- Modify: `src/components/pages/fluxo/cash-flow-shell.tsx`

- [ ] **Step 1: Extend the props interface and import compute**

At the top, add:

```ts
import { computeBudgetMonth, type BudgetMonth } from '@/lib/budgets';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { BudgetLane } from './budget-lane';
```

Replace the props interface:

```ts
interface CashFlowShellProps {
  initialMonths: CashFlowMonth[];
  initialEntries: CashFlowEntry[];
  realTransactions: Transaction[];
  initialMonthId?: string | null;
  initialBudgets:  BudgetMonth | null;
  budgetCategories: BudgetCategory[];
  budgetLimits:     BudgetLimit[];
}
```

Destructure them in the component signature.

- [ ] **Step 2: Compute live `BudgetMonth` for the current month**

After the existing `currentRealTx` `useMemo`, add:

```ts
const budgets = useMemo<BudgetMonth | null>(() => {
  if (!currentMonth || budgetCategories.length === 0) return initialBudgets;
  return computeBudgetMonth(currentMonth.key, {
    categories: budgetCategories,
    limits: budgetLimits,
    entries: currentEntries,
    transactions: currentRealTx,
  });
}, [currentMonth, currentEntries, currentRealTx, budgetCategories, budgetLimits, initialBudgets]);
```

- [ ] **Step 3: Render the split-pane layout**

Wrap the existing entries-table card in a `.fluxo-split` div with the lane as a sibling. Inside the `if (months.length === 0)` early return, leave the layout unchanged. In the main `return`, replace the `<div className="card card-no-pad">…</div>` block with:

```tsx
<div className="fluxo-split">
  <div className="fluxo-main card card-no-pad">
    {/* …existing month tabs + entries table + summary strip… */}
  </div>
  <BudgetLane budgets={budgets} />
</div>
```

The internal content of the card stays exactly as before.

- [ ] **Step 4: Extend `patchEntry` to accept `categoryId`**

Update the field union:

```ts
const patchEntry = async (
  entryId: string,
  field: 'day' | 'description' | 'entrada' | 'saida' | 'categoryId',
  value: string | number | null,
) => { /* …unchanged body except optimistic typing… */ };
```

The optimistic spread already handles arbitrary fields. The fetch sends `{ [field]: value }`. Verify `categoryId: null` round-trips by manual smoke in Task 7.

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/fluxo/page.tsx src/components/pages/fluxo/cash-flow-shell.tsx
git commit -m "feat(budgets): wire BudgetLane to /fluxo SSR + live recompute"
```

---

## Task 7: `Categoria` column in entries-table

**Files:**
- Modify: `src/lib/cashflow.ts` (preserve `categoryId` through `recalcBalances`)
- Modify: `src/components/pages/fluxo/entries-table.tsx`
- Modify: `src/components/pages/fluxo/cash-flow-shell.tsx` (pass `categories` prop)

- [ ] **Step 1: Preserve `categoryId` in `recalcBalances`**

Open `src/lib/cashflow.ts`. The two `ComputedEntry` return objects at lines ~73 and ~89 hardcode `categoryId: null` because `recalcBalances` was written before the column existed. Replace both with:

```ts
categoryId: e.categoryId ?? null,
```

This is the load-bearing fix — without it, the chip dropdown shows `—` for every row even when the DB has a binding, and the lane never reflects post-reload state.

- [ ] **Step 2: Extend props**

```ts
import type { BudgetCategory } from '@/db/schema';

interface EntriesTableProps {
  entries: ComputedEntry[];
  planVsReal: PlanVsRealRow[];
  categories: BudgetCategory[];
  onPatch: (entryId: string, field: 'day' | 'description' | 'entrada' | 'saida' | 'categoryId', value: string | number | null) => void;
  onDelete: (entryId: string) => void;
  onAddRow: () => void;
}
```

`ComputedEntry` already inherits `categoryId` from `CashFlowEntry` — verify it's surfaced by `recalcBalances`; if not, append it to that helper's mapping. (Inspect `src/lib/cashflow.ts:recalcBalances` to confirm.)

- [ ] **Step 3: Add the column header and cell**

In `<thead>` insert before `<th>Diário</th>`:

```tsx
<th>Categoria</th>
```

In the row `<tr>`, insert before the `Diário` cell:

```tsx
<td>
  <select
    className="cat-chip"
    value={e.categoryId ?? ''}
    onChange={ev => onPatch(e.id, 'categoryId', ev.target.value || null)}
    style={{ background: catColor(categories, e.categoryId), border: 'none', fontSize: 12 }}
  >
    <option value="">—</option>
    {categories.filter(c => c.isArchived === 0).map(c => (
      <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
    ))}
  </select>
</td>
```

Add the helper at the top of the file:

```ts
function catColor(categories: BudgetCategory[], id: string | null): string {
  if (!id) return 'transparent';
  return categories.find(c => c.id === id)?.color ?? 'transparent';
}
```

Bump the empty-state `colSpan` from `9` to `10`.

- [ ] **Step 4: Plumb `categories` from the shell**

In `cash-flow-shell.tsx`, pass `categories={budgetCategories}` to `<EntriesTable …>`.

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 6: Smoke-test**

Run: `npm run dev`
- `/fluxo` renders with sidebar showing the 12 seeded categories at 0%.
- Each entry row has a `Categoria` `<select>` — pick `Mercado` for a `saida: 80` entry → bar moves.
- Switch month → sidebar recomputes.
- Reload → state persists from DB (verifies the `recalcBalances` fix from Step 1).

- [ ] **Step 7: Commit**

```bash
git add src/lib/cashflow.ts src/components/pages/fluxo/entries-table.tsx src/components/pages/fluxo/cash-flow-shell.tsx
git commit -m "feat(budgets): Categoria chip column + recalcBalances preserves categoryId"
```

---

## Task 8: Final verification

- [ ] **Step 1: Full test suite green**

Run: `npm run test:run`
Expected: 137 prior + ~14 new compute tests + 3 new cashflow-api tests, all green.

- [ ] **Step 2: TypeScript clean**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Manual smoke (spec §11 Slice 3 row)**

Run: `npm run dev`
- `/fluxo` sidebar visible.
- Edit a row's `Categoria` chip → corresponding bar advances.
- Set an entry date > today with a category → bar shows the hatched planned segment.
- Set the same entry date in the past → bar drops the planned segment (today-switchover).
- With zero categories (archive them all in `/orcamento`) → sidebar shows empty-state link.

- [ ] **Step 4: Confirm commit chain**

Run: `git log --oneline -10`
Expected: 7 new commits (Tasks 1-7) on top of Slice 2's 9.

---

## Spec coverage check (self-review)

| Spec §5 Slice 3 / §4.3 / §6 requirement | Task |
|---|---|
| `src/lib/budgets.ts` — `computeBudgetMonth`, `resolveCategoryId`, `effectiveCategoryId` | Task 1 |
| `src/components/pages/fluxo/budget-lane.tsx` | Task 4 |
| `src/components/pages/fluxo/budget-bar.tsx` | Task 3 |
| `src/app/fluxo/page.tsx` ALTER — compute + pass budgets | Task 5 |
| `cash-flow-shell.tsx` ALTER — split-pane | Task 6 |
| `entries-table.tsx` ALTER — `+ categoria` column | Task 7 |
| `/api/cashflow/entries/[id]` ALTER — accept `categoryId` PATCH | Task 2 |
| `BudgetRow` / `BudgetMonth` type contracts (§6) | Task 1 |
| Status thresholds expense / income (§4.3 inversion) | Task 1 |
| `effectiveCategoryId` 4-tier fallback (§4.3) | Task 1 |
| Empty-state graceful degradation (§5 Slice 3 final bullet) | Task 4 |

All §5 Slice 3 requirements accounted for. Reconciliation (§7) and color tiers / threshold toast / banner (§5 Slice 4) explicitly deferred.

---

## Known Slice 3 edge cases (accepted, not blockers)

- **Orphan positive transaction.** `effectiveCategoryId`'s final fallback returns the **expense** `Outros` cat (name = `'Outros'`). A positive tx whose category/description doesn't resolve therefore lands on an `effId` the income loop never iterates against, so it disappears from both lanes. Income "Outros (rec.)" stays empty unless `tx.category` literally matches that name. Acceptable for v1 — pos tx without a category is rare in Pluggy data; tag manually via `/orcamento` rules later if it shows up.
- **Bill/sub entries with a category but date < today.** Slice 3 strictly applies the manual time-switchover: past entries drop from `plannedFuture` regardless of `source`. Slice 4 reintroduces them under the §7 bill/sub match heuristic.

---

## Out of scope (lands in later slices)

- `matchBillSubEntries`, `classifyManualEntry`, `computeCarryIn` — Slice 4
- Color tiers on `BudgetBar` (green/yellow/red) — Slice 4
- One-shot threshold toast on `/fluxo` edit — Slice 4
- `home/budget-banner.tsx` over-budget banner — Slice 4
- `GET /api/budgets/month` aggregator HTTP wrapper — only if a non-SSR consumer appears
