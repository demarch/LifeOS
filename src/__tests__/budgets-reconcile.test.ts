import { describe, it, expect } from 'vitest';
import type { CashFlowEntry, Transaction } from '@/db/schema';
import { matchBillSubEntries, classifyManualEntry, computeCarryIn, type BudgetRow } from '@/lib/budgets';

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
