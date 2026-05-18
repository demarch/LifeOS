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
