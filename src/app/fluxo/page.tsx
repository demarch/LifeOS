import { db } from '@/db/client';
import {
  cashFlowMonths, cashFlowEntries, transactions,
  budgetCategories, budgetLimits,
} from '@/db/schema';
import { asc, desc, inArray } from 'drizzle-orm';
import { CashFlowShell } from '@/components/pages/fluxo/cash-flow-shell';
import { computeBudgetMonth } from '@/lib/budgets';

export const dynamic = 'force-dynamic';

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
        prevMonth: undefined,
      })
    : null;

  const initialBudgets = categories.length
    ? computeBudgetMonth(focusKey, {
        categories,
        limits,
        entries,
        transactions: realTx,
        prevMonth: initialPrevBudget ?? undefined,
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
        initialPrevBudget={initialPrevBudget}
        budgetCategories={categories}
        budgetLimits={limits}
      />
    </>
  );
}
