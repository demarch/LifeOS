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
