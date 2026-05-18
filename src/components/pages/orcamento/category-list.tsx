'use client';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';

interface CategoryListProps {
  categories: BudgetCategory[];
  limitByCat: Record<string, BudgetLimit>;
  monthKey:   string;
  onCategoriesChange: (next: BudgetCategory[]) => void;
  onLimitsChange:     (next: BudgetLimit[]) => void;
}

export function CategoryList({ categories }: CategoryListProps) {
  if (categories.length === 0) {
    return <p style={{ color: 'var(--text-1)' }}>Nenhuma categoria.</p>;
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Categoria</th>
          <th>Limite</th>
        </tr>
      </thead>
      <tbody>
        {categories.map(c => (
          <tr key={c.id}>
            <td>{c.icon} {c.name}</td>
            <td>—</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
