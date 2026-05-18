import Link from 'next/link';
import type { BudgetMonth, BudgetRow } from '@/lib/budgets';

interface BudgetBannerProps {
  budgets: BudgetMonth | null;
}

function Chip({ r }: { r: BudgetRow }) {
  return (
    <span style={{ background: r.color, padding: '2px 8px', borderRadius: 12, fontSize: 12 }}>
      {r.icon} {r.name}
    </span>
  );
}

export function BudgetBanner({ budgets }: BudgetBannerProps) {
  if (!budgets) return null;
  const overspent   = budgets.expense.filter(r => r.status === 'over');
  const underTarget = budgets.income.filter(r => r.status === 'over');
  if (overspent.length === 0 && underTarget.length === 0) return null;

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
