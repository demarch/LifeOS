import { fmt } from '@/lib/fmt';
import type { BudgetRow } from '@/lib/budgets';

interface BudgetBarProps {
  row: BudgetRow;
}

export function BudgetBar({ row }: BudgetBarProps) {
  const denom = Math.max(1, row.limit + row.carryIn);
  const realPct    = Math.min(100, (row.realSpent     / denom) * 100);
  const plannedPct = Math.min(100 - realPct, (row.plannedFuture / denom) * 100);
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
