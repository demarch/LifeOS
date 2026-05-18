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
    cat({ id: 'cat_mercado',     name: 'Mercado' }),
    cat({ id: 'cat_assinaturas', name: 'Assinaturas' }),
    cat({ id: 'cat_outros',      name: 'Outros' }),
  ];

  it('returns matched entry categoryId first when provided', () => {
    const id = effectiveCategoryId(
      tx({ category: 'Outros' }),
      { matchedEntry: entry({ categoryId: 'cat_mercado' }), categories: cats },
    );
    expect(id).toBe('cat_mercado');
  });

  it('falls through to tx.category when matched entry has no categoryId', () => {
    const id = effectiveCategoryId(tx({ category: 'Mercado' }), { categories: cats });
    expect(id).toBe('cat_mercado');
  });

  it('falls through to tx.description KEYWORDS bridge', () => {
    const id = effectiveCategoryId(
      tx({ category: '', description: 'NETFLIX.COM 12/12' }),
      { categories: cats },
    );
    expect(id).toBe('cat_assinaturas');
  });

  it('lands on Outros when nothing resolves', () => {
    const id = effectiveCategoryId(
      tx({ category: '', description: 'something random' }),
      { categories: cats },
    );
    expect(id).toBe('cat_outros');
  });
});
