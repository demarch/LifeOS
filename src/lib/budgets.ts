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

  const matched = matchBillSubEntries(monthEntries, monthTx);
  const matchedEntryByTxId = new Map<string, CashFlowEntry>();
  for (const [entryId, txId] of matched) {
    const e = monthEntries.find(x => x.id === entryId);
    if (e) matchedEntryByTxId.set(txId, e);
  }

  const rows = input.categories
    .filter(c => c.isArchived === 0)
    .map<BudgetRow>(cat => {
      const kind: 'expense' | 'income' = cat.kind === 'income' ? 'income' : 'expense';
      const limit = resolveLimit(cat.id, monthKey, input.limits);
      const prevRow = cat.carryover === 1
        ? input.prevMonth?.[kind].find(r => r.catId === cat.id)
        : undefined;
      const carryIn = computeCarryIn(prevRow);

      let realSpent = 0;
      let plannedFuture = 0;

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

      const total = realSpent + plannedFuture;
      const denom = Math.max(1, limit + carryIn);
      const pct = total / denom;

      return {
        catId: cat.id,
        name: cat.name,
        color: cat.color,
        icon: cat.icon,
        kind,
        limit,
        carryIn,
        realSpent,
        plannedFuture,
        total,
        pct,
        status: statusFor(kind, pct),
      };
    });

  return {
    monthKey,
    expense: rows.filter(r => r.kind === 'expense'),
    income:  rows.filter(r => r.kind === 'income'),
  };
}

function daysBetween(aIso: string, bIso: string): number {
  const a = new Date(aIso + 'T12:00:00');
  const b = new Date(bIso + 'T12:00:00');
  return Math.abs((a.getTime() - b.getTime()) / 86_400_000);
}

export function classifyManualEntry(entry: CashFlowEntry, today: Date): 'past' | 'future' {
  if (entry.source !== 'manual') return 'future';
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return entry.date < todayKey ? 'past' : 'future';
}

export function computeCarryIn(prevRow: BudgetRow | undefined): number {
  if (!prevRow) return 0;
  return Math.max(0, (prevRow.limit + prevRow.carryIn) - prevRow.total);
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

export { resolveCategoryIdSeed as resolveCategoryId };
