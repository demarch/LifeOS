# Budgets Slice 4 — Reconciliation + Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the budget loop by (a) reconciling bill/sub planned entries against real transactions so a paid bill doesn't double-count, (b) flooring surplus carryover from the prior month into current limits, (c) coloring bars by status tier, (d) firing a one-shot toast when a category crosses the warning/over threshold during `/fluxo` editing, and (e) surfacing over-budget categories on the dashboard.

**Architecture:** Extend `src/lib/budgets.ts` with three pure helpers — `matchBillSubEntries`, `classifyManualEntry`, `computeCarryIn` — and rewire `computeBudgetMonth` to use them. The SSR layer in `src/app/fluxo/page.tsx` now computes a **depth-1** `prevMonth` (with `prevMonth: undefined` so it doesn't recurse) and passes it down. `BudgetBar` reads `row.status` and applies a tier class — `.budget-bar--ok | --warning | --over`. The shell tracks the last-known status per category in a ref and calls `showToast` once on each upgrade-to-warning or upgrade-to-over crossing during the session, resetting on month change. `BudgetBanner` is a server component on the dashboard that lists current-month over-budget rows with a link to `/orcamento`. No new API endpoints.

**Tech Stack:** Next.js 14 App Router, TypeScript, drizzle-orm 0.31, better-sqlite3 12, Vitest 1.6, React 18.

**Branch:** `feat/budgets` (continue from Slice 3).

**Spec ref:** `docs/superpowers/specs/2026-05-14-budgets-design.md` §5 Slice 4, §4.3 (compute), §7 (reconciliation rules), §9 (error handling), §10 (edge cases).

---

## Slice 4 behavior changes (vs Slice 3)

| Behavior | Slice 3 | Slice 4 |
|---|---|---|
| `effectiveCategoryId` inherits from matched entry | ❌ matchedEntry never set | ✅ via `matchBillSubEntries` |
| `plannedFuture` excludes matched bill/sub entries | ❌ kept regardless of match | ✅ matched → real, unmatched → plannedFuture |
| Manual entry time-switchover | by `date >= today` only | by `date >= today` AND `source === 'manual'`; bill/sub entries use match path |
| `carryIn` from prev-month surplus | always 0 | `Math.max(0, prev.surplus)` per category with `carryover === 1` |
| Bar color | static neutral fill | green/yellow/red by `row.status` |
| Threshold toast | n/a | one-shot per cat per session per crossing |
| Dashboard alert strip | n/a | `BudgetBanner` lists over-budget cats |

Compute remains pure. No new DB tables. No new API routes.

---

## File Map

| Path | Action | Responsibility |
|---|---|---|
| `src/lib/budgets.ts` | MODIFY | Add `matchBillSubEntries`, `classifyManualEntry`, `computeCarryIn`. Rewire `computeBudgetMonth` to use them. |
| `src/__tests__/budgets-reconcile.test.ts` | CREATE | Vitest suite — match heuristic ±5d ±10%, manual switchover, depth-1 carryover, surplus/deficit math. |
| `src/__tests__/budgets-compute.test.ts` | MODIFY | Update the Slice-3 "carryIn always 0" test (now opts in via `carryover === 1` + `prevMonth`). |
| `src/app/fluxo/page.tsx` | MODIFY | SSR computes prev-month `BudgetMonth` with `prevMonth: undefined` and passes it through. |
| `src/components/pages/fluxo/cash-flow-shell.tsx` | MODIFY | Accept `initialPrevBudget` prop; live recompute passes `prevMonth`; one-shot threshold toast via ref. |
| `src/components/pages/fluxo/budget-bar.tsx` | MODIFY | Apply `.budget-bar--{status}` class; bar-fill colors derived from status, not category. |
| `src/app/globals.css` | MODIFY | Status tier colors (`--good`, `--warn`, `--danger`) for `.budget-bar-real` / `.budget-bar-planned`. |
| `src/components/pages/home/budget-banner.tsx` | CREATE | Server component — renders over-budget chips with link to `/orcamento`. |
| `src/app/page.tsx` | MODIFY | Load categories + current-month limits + entries + tx, compute `BudgetMonth`, render `BudgetBanner` above `KpiGrid`. |

---

## Helper conventions

- All three new helpers in `src/lib/budgets.ts` are **pure** — no DB reads.
- `matchBillSubEntries` returns `Map<entryId, txId>`. First-tx-wins; subsequent matches against the same tx are skipped (an entry → one tx, not many).
- `classifyManualEntry(entry, today): 'past' | 'future'`. Past manual entries dropped; future kept. Bills/subs use match path regardless of date.
- `computeCarryIn(prevRow): number` — `Math.max(0, (prevRow.limit + prevRow.carryIn) - prevRow.total)`. Returns 0 when prevRow undefined.
- Status thresholds unchanged from Slice 3.
- Toast dedup: `Map<catId, BudgetRow['status']>` ref in shell. On every render, diff current `budgets.expense` / `budgets.income` status against ref; fire `showToast` on any `ok → warning`, `ok → over`, `warning → over`. Update ref. Reset ref on `currentMonth.id` change.

---

## Task 1: `matchBillSubEntries` + reconcile test suite

**Files:**
- Modify: `src/lib/budgets.ts`
- Create: `src/__tests__/budgets-reconcile.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/__tests__/budgets-reconcile.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { CashFlowEntry, Transaction } from '@/db/schema';
import { matchBillSubEntries } from '@/lib/budgets';

const entry = (over: Partial<CashFlowEntry> = {}): CashFlowEntry => ({
  id: 'e1', monthId: 'm1', day: 10, date: '2026-05-10',
  description: '', note: null, entrada: 0, saida: 0,
  source: 'bill', sourceRefId: 'b1', categoryId: 'cat_moradia',
  createdAt: 0, ...over,
});

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1', pluggyId: null, accountId: 'a1', description: '',
  amount: 0, type: 'debit', category: '', date: '2026-05-10', createdAt: 0,
  ...over,
});

describe('matchBillSubEntries', () => {
  it('matches a bill entry to a tx within ±5d and ±10% amount', () => {
    const map = matchBillSubEntries(
      [entry({ id: 'e1', saida: 1000, date: '2026-05-10' })],
      [tx({ id: 't1', amount: -990, date: '2026-05-12' })],
    );
    expect(map.get('e1')).toBe('t1');
  });

  it('does not match when date diff > 5 days', () => {
    const map = matchBillSubEntries(
      [entry({ id: 'e1', saida: 1000, date: '2026-05-10' })],
      [tx({ id: 't1', amount: -1000, date: '2026-05-17' })],
    );
    expect(map.get('e1')).toBeUndefined();
  });

  it('does not match when amount diff > 10%', () => {
    const map = matchBillSubEntries(
      [entry({ id: 'e1', saida: 1000, date: '2026-05-10' })],
      [tx({ id: 't1', amount: -1200, date: '2026-05-10' })],
    );
    expect(map.get('e1')).toBeUndefined();
  });

  it('skips manual-source entries (only bill + subscription qualify)', () => {
    const map = matchBillSubEntries(
      [entry({ id: 'e1', source: 'manual', saida: 1000 })],
      [tx({ id: 't1', amount: -1000 })],
    );
    expect(map.size).toBe(0);
  });

  it('skips positive tx and transfers', () => {
    const map = matchBillSubEntries(
      [entry({ id: 'e1', saida: 1000 })],
      [
        tx({ id: 't1', amount: 1000 }),
        tx({ id: 't2', amount: -1000, type: 'transfer' }),
      ],
    );
    expect(map.size).toBe(0);
  });

  it('first-tx-wins: same tx cannot match two entries', () => {
    const map = matchBillSubEntries(
      [
        entry({ id: 'eA', saida: 1000, date: '2026-05-10' }),
        entry({ id: 'eB', saida: 1000, date: '2026-05-11' }),
      ],
      [tx({ id: 't1', amount: -1000, date: '2026-05-10' })],
    );
    expect(map.get('eA')).toBe('t1');
    expect(map.get('eB')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:run -- budgets-reconcile`
Expected: import error for `matchBillSubEntries`.

- [ ] **Step 3: Implement the helper**

Append to `src/lib/budgets.ts`:

```ts
function daysBetween(aIso: string, bIso: string): number {
  const a = new Date(aIso + 'T12:00:00');
  const b = new Date(bIso + 'T12:00:00');
  return Math.abs((a.getTime() - b.getTime()) / 86_400_000);
}

export function matchBillSubEntries(
  entries: CashFlowEntry[],
  transactions: Transaction[],
): Map<string, string> {
  const consumed = new Set<string>();
  const out = new Map<string, string>();
  for (const e of entries) {
    if (e.source !== 'bill' && e.source !== 'subscription') continue;
    if (e.saida <= 0) continue;
    for (const t of transactions) {
      if (consumed.has(t.id)) continue;
      if (t.amount >= 0 || t.type === 'transfer') continue;
      if (daysBetween(t.date, e.date) > 5) continue;
      const diff = Math.abs(Math.abs(t.amount) - e.saida) / e.saida;
      if (diff > 0.10) continue;
      out.set(e.id, t.id);
      consumed.add(t.id);
      break;
    }
  }
  return out;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-reconcile`
Expected: 6 passes.

- [ ] **Step 5: Commit**

```bash
git add src/lib/budgets.ts src/__tests__/budgets-reconcile.test.ts
git commit -m "feat(budgets): matchBillSubEntries ±5d ±10% reconciler"
```

---

## Task 2: `classifyManualEntry` + `computeCarryIn`

**Files:**
- Modify: `src/lib/budgets.ts`
- Modify: `src/__tests__/budgets-reconcile.test.ts`

- [ ] **Step 1: Append tests**

```ts
import { classifyManualEntry, computeCarryIn } from '@/lib/budgets';
import type { BudgetRow } from '@/lib/budgets';

describe('classifyManualEntry', () => {
  it('returns past when entry.date < today (manual source)', () => {
    expect(classifyManualEntry(
      entry({ source: 'manual', date: '2026-05-05' }),
      new Date('2026-05-10'),
    )).toBe('past');
  });

  it('returns future when entry.date >= today', () => {
    expect(classifyManualEntry(
      entry({ source: 'manual', date: '2026-05-15' }),
      new Date('2026-05-10'),
    )).toBe('future');
  });

  it('bills/subs always return future (reconciliation handles them)', () => {
    expect(classifyManualEntry(
      entry({ source: 'bill', date: '2026-05-01' }),
      new Date('2026-05-10'),
    )).toBe('future');
    expect(classifyManualEntry(
      entry({ source: 'subscription', date: '2026-05-01' }),
      new Date('2026-05-10'),
    )).toBe('future');
  });
});

const row = (over: Partial<BudgetRow> = {}): BudgetRow => ({
  catId: 'cat_x', name: 'X', color: '', icon: '',
  kind: 'expense', limit: 1000, carryIn: 0,
  realSpent: 0, plannedFuture: 0, total: 0, pct: 0, status: 'ok',
  ...over,
});

describe('computeCarryIn', () => {
  it('returns clamped surplus when prev row underspent', () => {
    expect(computeCarryIn(row({ limit: 1000, total: 300 }))).toBe(700);
  });

  it('clamps deficit to 0 (never propagates negative)', () => {
    expect(computeCarryIn(row({ limit: 1000, total: 1500 }))).toBe(0);
  });

  it('returns 0 when prev row undefined', () => {
    expect(computeCarryIn(undefined)).toBe(0);
  });

  it('includes prev carryIn in the surplus base (chains within depth-1)', () => {
    expect(computeCarryIn(row({ limit: 1000, carryIn: 200, total: 800 }))).toBe(400);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:run -- budgets-reconcile`
Expected: import error.

- [ ] **Step 3: Implement the helpers**

Append to `src/lib/budgets.ts`:

```ts
export function classifyManualEntry(entry: CashFlowEntry, today: Date): 'past' | 'future' {
  if (entry.source !== 'manual') return 'future';
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return entry.date < todayKey ? 'past' : 'future';
}

export function computeCarryIn(prevRow: BudgetRow | undefined): number {
  if (!prevRow) return 0;
  return Math.max(0, (prevRow.limit + prevRow.carryIn) - prevRow.total);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:run -- budgets-reconcile`
Expected: 7 new passes (6 prior + 3 classify + 4 carryIn = 13 total in this file).

- [ ] **Step 5: Commit**

```bash
git add src/lib/budgets.ts src/__tests__/budgets-reconcile.test.ts
git commit -m "feat(budgets): classifyManualEntry + computeCarryIn helpers"
```

---

## Task 3: Rewire `computeBudgetMonth` to use reconciliation + carryover

**Files:**
- Modify: `src/lib/budgets.ts`
- Modify: `src/__tests__/budgets-compute.test.ts`

The Slice 3 compute filtered planned futures by `e.date >= todayKey`. Slice 4 splits the logic:
- Build `matchedEntries = matchBillSubEntries(monthEntries, monthTx)`.
- Build `matchedTxIds = new Set(matchedEntries.values())`.
- Build `matchedEntryById = new Map(monthEntries.map(e => [e.id, e]))` for `effectiveCategoryId`.
- Real loop: when tx is in `matchedTxIds`, pass the matched entry into `effectiveCategoryId`.
- Planned loop: an entry counts as `plannedFuture` if it is **not** matched AND `classifyManualEntry(e, today) === 'future'`.
- Carryover loop: when `cat.carryover === 1` and `prevMonth` provided, `carryIn = computeCarryIn(prevRow)` where `prevRow` is the matching catId row in `prevMonth.expense`.

- [ ] **Step 1: Update the Slice-3 carry-in test**

Replace the `'Slice 3 — carryIn always 0'` test in `budgets-compute.test.ts` with two cases:

```ts
it('opts in to carryIn when carryover=1 and prevMonth provided', () => {
  const prevMonth = {
    monthKey: '2026-04',
    expense: [{
      catId: 'cat_mercado', name: 'Mercado', color: '', icon: '',
      kind: 'expense' as const, limit: 1000, carryIn: 0,
      realSpent: 200, plannedFuture: 0, total: 200, pct: 0.2, status: 'ok' as const,
    }],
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
  expect(out.expense[0].carryIn).toBe(800);
});

it('skips carryIn when category.carryover=0 even with prevMonth', () => {
  const prevMonth = {
    monthKey: '2026-04',
    expense: [{
      catId: 'cat_mercado', name: 'Mercado', color: '', icon: '',
      kind: 'expense' as const, limit: 1000, carryIn: 0,
      realSpent: 200, plannedFuture: 0, total: 200, pct: 0.2, status: 'ok' as const,
    }],
    income: [],
  };
  const out = computeBudgetMonth('2026-05', {
    categories: [cat({ carryover: 0 })],
    limits: [lim()],
    entries: [],
    transactions: [],
    prevMonth,
    today: new Date('2026-05-31'),
  });
  expect(out.expense[0].carryIn).toBe(0);
});
```

- [ ] **Step 2: Add a match-aware test to `budgets-compute.test.ts`**

```ts
it('matched bill entry counts as real (not double-counted with tx)', () => {
  const out = computeBudgetMonth('2026-05', {
    categories: [cat({ id: 'cat_moradia', name: 'Moradia' })],
    limits: [lim({ categoryId: 'cat_moradia', amount: 2000 })],
    entries: [entry({ id: 'e1', source: 'bill', sourceRefId: 'b1',
                       saida: 1000, date: '2026-05-10', categoryId: 'cat_moradia' })],
    transactions: [tx({ id: 't1', amount: -990, date: '2026-05-12' })],
    today: new Date('2026-05-31'),
  });
  expect(out.expense[0].realSpent).toBe(990);
  expect(out.expense[0].plannedFuture).toBe(0);
  expect(out.expense[0].total).toBe(990);
});

it('unmatched bill entry stays in plannedFuture (no double count)', () => {
  const out = computeBudgetMonth('2026-05', {
    categories: [cat({ id: 'cat_moradia', name: 'Moradia' })],
    limits: [lim({ categoryId: 'cat_moradia', amount: 2000 })],
    entries: [entry({ id: 'e1', source: 'bill', sourceRefId: 'b1',
                       saida: 1000, date: '2026-05-20', categoryId: 'cat_moradia' })],
    transactions: [],
    today: new Date('2026-05-15'),
  });
  expect(out.expense[0].plannedFuture).toBe(1000);
  expect(out.expense[0].realSpent).toBe(0);
});
```

- [ ] **Step 3: Update `computeBudgetMonth`**

In `src/lib/budgets.ts`, inside `computeBudgetMonth`:

```ts
const matched = matchBillSubEntries(monthEntries, monthTx);
const matchedTxIds = new Set(matched.values());
const matchedEntryByTxId = new Map<string, CashFlowEntry>();
for (const [entryId, txId] of matched) {
  const e = monthEntries.find(x => x.id === entryId);
  if (e) matchedEntryByTxId.set(txId, e);
}
```

Replace the per-cat compute body:

```ts
if (kind === 'expense') {
  for (const t of monthTx) {
    if (t.amount >= 0) continue;
    const me = matchedEntryByTxId.get(t.id);
    const effId = effectiveCategoryId(t, { categories: input.categories, matchedEntry: me });
    if (effId === cat.id) realSpent += Math.abs(t.amount);
  }
  for (const e of monthEntries) {
    if (e.categoryId !== cat.id) continue;
    if (matched.has(e.id)) continue;
    if (classifyManualEntry(e, today) === 'past') continue;
    plannedFuture += e.saida;
  }
} else {
  for (const t of monthTx) {
    if (t.amount <= 0) continue;
    const me = matchedEntryByTxId.get(t.id);
    const effId = effectiveCategoryId(t, { categories: input.categories, matchedEntry: me });
    if (effId === cat.id) realSpent += t.amount;
  }
  for (const e of monthEntries) {
    if (e.categoryId !== cat.id) continue;
    if (matched.has(e.id)) continue;
    if (classifyManualEntry(e, today) === 'past') continue;
    plannedFuture += e.entrada;
  }
}

const prevRow = cat.carryover === 1
  ? input.prevMonth?.[kind].find(r => r.catId === cat.id)
  : undefined;
const carryIn = computeCarryIn(prevRow);
```

Update the `BudgetRow` returned to use this new `carryIn`. Remove the old `const carryIn = 0;` line.

- [ ] **Step 4: Run all compute + reconcile tests**

Run: `npm run test:run -- "budgets-(compute|reconcile)"`
Expected: green. Slice 3 tests adapted; new tests added.

- [ ] **Step 5: Commit**

```bash
git add src/lib/budgets.ts src/__tests__/budgets-compute.test.ts src/__tests__/budgets-reconcile.test.ts
git commit -m "feat(budgets): computeBudgetMonth uses match + manual-switchover + carryIn"
```

---

## Task 4: SSR prev-month + shell live recompute with prev

**Files:**
- Modify: `src/app/fluxo/page.tsx`
- Modify: `src/components/pages/fluxo/cash-flow-shell.tsx`

- [ ] **Step 1: SSR computes a depth-1 prev `BudgetMonth`**

In `fluxo/page.tsx`, after the existing `initialBudgets`:

```ts
const prevKey = (() => {
  const [y, m] = focusKey.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

const initialPrevBudget = categories.length
  ? computeBudgetMonth(prevKey, {
      categories,
      limits,
      entries,
      transactions: realTx,
      prevMonth: undefined, // depth-1 cap: do not recurse
    })
  : null;
```

Pass it down: `<CashFlowShell ... initialPrevBudget={initialPrevBudget} />`.

- [ ] **Step 2: Shell threads prev through live recompute**

In `cash-flow-shell.tsx`:

```ts
interface CashFlowShellProps {
  // …existing props…
  initialPrevBudget: BudgetMonth | null;
}
```

Live compute:

```ts
const budgets = useMemo<BudgetMonth | null>(() => {
  if (!currentMonth || budgetCategories.length === 0) return initialBudgets;
  return computeBudgetMonth(currentMonth.key, {
    categories: budgetCategories,
    limits: budgetLimits,
    entries: currentEntries,
    transactions: currentRealTx,
    prevMonth: initialPrevBudget ?? undefined,
  });
}, [currentMonth, currentEntries, currentRealTx, budgetCategories, budgetLimits, initialBudgets, initialPrevBudget]);
```

The `initialPrevBudget` is computed once SSR-side per month-key the user lands on; switching months in-session won't refresh it. That's the documented depth-1 trade-off in spec §7; users get fresh carryover on reload.

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/app/fluxo/page.tsx src/components/pages/fluxo/cash-flow-shell.tsx
git commit -m "feat(budgets): SSR computes prev-month BudgetMonth for carryover"
```

---

## Task 5: Color tiers on `BudgetBar`

**Files:**
- Modify: `src/components/pages/fluxo/budget-bar.tsx`
- Modify: `src/app/globals.css`

- [ ] **Step 1: Apply status class**

In `budget-bar.tsx`:

```tsx
<div className={`budget-bar budget-bar--${row.status}`} ...>
```

Drop the inline `background: fillColor` on `.budget-bar-real` and `.budget-bar-planned`. Let CSS pick the color from the status class. Keep `.budget-bar-icon` background as `row.color` (the chip stays cat-colored).

```tsx
<div className="budget-bar-real" style={{ width: `${realPct}%` }} />
<div
  className="budget-bar-planned"
  style={{ width: `${plannedPct}%`, ['--planned-color' as string]: 'currentColor' }}
/>
```

- [ ] **Step 2: Add CSS tier rules**

Append to `globals.css`:

```css
.budget-bar--ok      .budget-bar-real { background: var(--good); }
.budget-bar--warning .budget-bar-real { background: var(--warn); }
.budget-bar--over    .budget-bar-real { background: var(--danger); }

.budget-bar--ok      .budget-bar-planned { background: repeating-linear-gradient(45deg, var(--good)   0 4px, transparent 4px 8px); }
.budget-bar--warning .budget-bar-planned { background: repeating-linear-gradient(45deg, var(--warn)   0 4px, transparent 4px 8px); }
.budget-bar--over    .budget-bar-planned { background: repeating-linear-gradient(45deg, var(--danger) 0 4px, transparent 4px 8px); }
```

Confirm `--good`, `--warn`, `--danger` exist as CSS vars in `globals.css`. If `--warn` is missing, fall back to `var(--accent)` or add a new `--warn: #fbbf24;`.

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`

- [ ] **Step 4: Commit**

```bash
git add src/components/pages/fluxo/budget-bar.tsx src/app/globals.css
git commit -m "feat(budgets): BudgetBar status-tier color (green/yellow/red)"
```

---

## Task 6: One-shot threshold toast in shell

**Files:**
- Modify: `src/components/pages/fluxo/cash-flow-shell.tsx`

- [ ] **Step 1: Add a `useRef<Map<string, BudgetRow['status']>>` and an effect**

Near the other refs at the top of `CashFlowShell`:

```ts
import { useEffect, useRef } from 'react';
// …
const lastStatusRef = useRef<Map<string, 'ok' | 'warning' | 'over'>>(new Map());
const sessionMonthRef = useRef<string | null>(null);
```

After the `budgets` `useMemo`:

```ts
useEffect(() => {
  if (!budgets || !currentMonth) return;

  if (sessionMonthRef.current !== currentMonth.id) {
    sessionMonthRef.current = currentMonth.id;
    lastStatusRef.current = new Map();
    for (const r of [...budgets.expense, ...budgets.income]) {
      lastStatusRef.current.set(r.catId, r.status);
    }
    return; // first paint: seed, no toast
  }

  const RANK = { ok: 0, warning: 1, over: 2 } as const;
  for (const r of [...budgets.expense, ...budgets.income]) {
    const prev = lastStatusRef.current.get(r.catId) ?? 'ok';
    if (RANK[r.status] > RANK[prev]) {
      // status semantics differ by kind:
      //   expense: 'over' = overspent (bad), 'warning' = 80% spent
      //   income:  'over' = under target (bad), 'warning' = approaching target shortfall
      const msg =
        r.kind === 'expense'
          ? r.status === 'over'   ? `${r.name} estourou o orçamento` : `${r.name} atingiu 80%`
          : r.status === 'over'   ? `${r.name} abaixo da meta` : `${r.name} próximo do mínimo`;
      showToast(msg, r.status === 'over' ? 'error' : 'info');
    }
    lastStatusRef.current.set(r.catId, r.status);
  }
}, [budgets, currentMonth]);
```

`showToast` is already imported from `@/lib/toast`.

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Smoke-test**

Run: `npm run dev`
- Set a `Mercado` limit of 100; edit a `saida: 95` entry in `/fluxo` → toast "Mercado atingiu 80%".
- Bump it to `saida: 110` → toast "Mercado estourou o orçamento".
- Re-edit to the same saida value → no toast (still in same status).

- [ ] **Step 4: Commit**

```bash
git add src/components/pages/fluxo/cash-flow-shell.tsx
git commit -m "feat(budgets): one-shot threshold toast on /fluxo edit"
```

---

## Task 7: `BudgetBanner` on the dashboard

**Files:**
- Create: `src/components/pages/home/budget-banner.tsx`
- Modify: `src/app/page.tsx`

- [ ] **Step 1: Create the banner**

```tsx
import Link from 'next/link';
import type { BudgetMonth } from '@/lib/budgets';

interface BudgetBannerProps {
  budgets: BudgetMonth | null;
}

export function BudgetBanner({ budgets }: BudgetBannerProps) {
  if (!budgets) return null;
  // status='over' means "bad" for both kinds, but with inverted semantics:
  // expense over = overspent; income over = under target.
  const overspent     = budgets.expense.filter(r => r.status === 'over');
  const underTarget   = budgets.income.filter(r => r.status === 'over');
  if (overspent.length === 0 && underTarget.length === 0) return null;

  const Chip = ({ r }: { r: { catId: string; color: string; icon: string; name: string } }) => (
    <span style={{ background: r.color, padding: '2px 8px', borderRadius: 12, fontSize: 12 }}>
      {r.icon} {r.name}
    </span>
  );

  return (
    <div className="card budget-banner" style={{ borderLeft: '3px solid var(--danger)', display: 'flex', gap: 12, alignItems: 'center', padding: 12, flexWrap: 'wrap' }}>
      {overspent.length > 0 && (
        <>
          <span style={{ color: 'var(--danger)', fontSize: 13 }}>⚠ {overspent.length} acima do limite:</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {overspent.map(r => <Chip key={r.catId} r={r} />)}
          </div>
        </>
      )}
      {underTarget.length > 0 && (
        <>
          <span style={{ color: 'var(--danger)', fontSize: 13 }}>↓ {underTarget.length} abaixo da meta:</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {underTarget.map(r => <Chip key={r.catId} r={r} />)}
          </div>
        </>
      )}
      <Link href="/orcamento" style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--accent)' }}>
        Ajustar →
      </Link>
    </div>
  );
}
```

- [ ] **Step 2: Wire into `src/app/page.tsx`**

Add imports:

```ts
import { budgetCategories, budgetLimits } from '@/db/schema';
import { computeBudgetMonth } from '@/lib/budgets';
import { BudgetBanner } from '@/components/pages/home/budget-banner';
```

After `forecastEntries` is built (it filters to the 30-day forward window — not enough for budget compute, which needs the full current month so past unmatched bill/sub entries still surface). Load a separate full-month slice:

```ts
const monthKey   = todayIso.slice(0, 7);
const catRows    = db.select().from(budgetCategories).all();
const limRows    = db.select().from(budgetLimits).all();
const monthRow   = db.select().from(cashFlowMonths).where(eq(cashFlowMonths.key, monthKey)).get();
const monthEntries = monthRow
  ? db.select().from(cashFlowEntries).where(eq(cashFlowEntries.monthId, monthRow.id)).all()
  : [];
const homeBudgets = catRows.length
  ? computeBudgetMonth(monthKey, {
      categories: catRows,
      limits: limRows,
      entries: monthEntries,
      transactions: allTransactions,
      prevMonth: undefined, // banner is summary-only; carryover handled by /fluxo SSR
    })
  : null;
```

Add `eq` to the existing `drizzle-orm` import in this file.

Render the banner above `KpiGrid`:

```tsx
<BudgetBanner budgets={homeBudgets} />
<KpiGrid ... />
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Smoke-test**

Run: `npm run dev`
- With at least one over-budget cat, `/` shows the banner.
- Click "Ajustar →" → routes to `/orcamento`.
- With no over-budget cats, banner doesn't render.

- [ ] **Step 5: Commit**

```bash
git add src/components/pages/home/budget-banner.tsx src/app/page.tsx
git commit -m "feat(budgets): BudgetBanner on dashboard for over-budget cats"
```

---

## Task 8: Final verification

- [ ] **Step 1: Full test suite green**

Run: `npm run test:run`
Expected: 155 prior + ~13 new reconcile tests + 4 modified/added compute tests, all green.

- [ ] **Step 2: TypeScript clean**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Manual smoke (spec §11 Slice 4 row)**

Run: `npm run dev`
- `/fluxo` bars colored by tier; push a category over → bar turns red.
- Toast fires once on threshold cross; further edits in the same status don't re-toast.
- Reload `/` with an over-budget cat → banner shows.
- Bill entry matched to a real tx → not double-counted (real only).
- Carryover on for a cat with prev-month surplus → current limit shows the inherited buffer (verify against `BudgetBar` total).

- [ ] **Step 4: Confirm commit chain**

Run: `git log --oneline -10`
Expected: 7 new commits on top of Slice 3 (Tasks 1-7).

---

## Spec coverage check (self-review)

| Spec §5 Slice 4 / §4.3 / §7 requirement | Task |
|---|---|
| `matchBillSubEntries` ±5d ±10% (§7 bills/subs) | Task 1 |
| `classifyManualEntry` time switchover (§7 manual) | Task 2 |
| `computeCarryIn` clamped surplus (§7 carryover) | Task 2 |
| `computeBudgetMonth` uses match-aware `effectiveCategoryId` (§4.3, §7 inheritance) | Task 3 |
| Depth-1 carryover cap (caller passes `prevMonth`, never recurses) (§7) | Tasks 3, 4 |
| SSR computes prev-month with `prevMonth: undefined` | Task 4 |
| Color tiers green/yellow/red on BudgetBar | Task 5 |
| One-shot threshold toast deduped per session per cat (§9) | Task 6 |
| `home/budget-banner.tsx` (NEW) listing over-budget cats | Task 7 |
| `src/app/page.tsx` ALTER — render banner | Task 7 |

All §5 Slice 4 + §7 + §9 toast-dedup requirements accounted for.

---

## Known Slice 4 edge cases (accepted, not blockers)

- **Mid-session month switch does not refresh `prevMonth`.** Spec §7 trade-off: depth-1 prev is computed SSR-side. User reloads to refresh carryover on a new focus month.
- **Orphan positive transaction.** Slice 3 edge case still applies: a pos tx whose category/description doesn't resolve lands on the expense Outros cat → income loop skips it. Slice 4 reconciliation only matches bill/sub expense entries; income side keeps the resolve-by-category-or-description path. Not regressed.
- **Two real tx within ±5d ±10% of one bill entry.** First-tx-wins in `matchBillSubEntries`. The second tx counts as plain real spend under its own category (no entry inheritance). Acceptable v1.
- **Past unmatched bill/sub entry still counts as `plannedFuture`.** `classifyManualEntry` only switches manual entries on date; bill/sub entries always classify as future and rely on the match path. If a real tx exists but doesn't match (±5d/±10% breach per spec §10), the entry stays in planned AND the tx counts as real → double count. Spec §10 explicitly documents this: "user reconciles manually". Slice 5+ candidate: surface a "possível duplicidade" badge.

---

## Out of scope (deferred, not blockers)

- Annual / weekly budget periods (spec §2 non-goal).
- Multi-currency.
- Push / browser notifications for threshold cross (spec §2 non-goal, separate roadmap item).
- Bulk recategorize tool for past entries (spec §12).
- Drag-drop reordering of categories (spec §12).
