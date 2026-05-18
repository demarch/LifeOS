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
