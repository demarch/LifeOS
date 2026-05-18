'use client';
import { useState } from 'react';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { fmt } from '@/lib/fmt';

interface CategoryListProps {
  categories: BudgetCategory[];
  limitByCat: Record<string, BudgetLimit>;
  monthKey:   string;
  onCategoriesChange: (next: BudgetCategory[] | ((prev: BudgetCategory[]) => BudgetCategory[])) => void;
  onLimitsChange:     (next: BudgetLimit[]     | ((prev: BudgetLimit[]) => BudgetLimit[])) => void;
}

export function CategoryList({
  categories,
  limitByCat,
  monthKey,
  onCategoriesChange,
  onLimitsChange,
}: CategoryListProps) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  if (categories.length === 0) {
    return <p style={{ color: 'var(--text-1)' }}>Nenhuma categoria.</p>;
  }

  const commitLimit = async (cat: BudgetCategory) => {
    const raw = draft[cat.id];
    if (raw == null) return;
    const amount = parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) {
      setDraft(d => ({ ...d, [cat.id]: '' }));
      return;
    }
    const res = await fetch('/api/budgets/limits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId: cat.id, monthKey, amount }),
    });
    if (!res.ok) return;
    const row = (await res.json()) as BudgetLimit;
    onLimitsChange(prev => {
      const others = prev.filter(l => !(l.categoryId === cat.id && l.monthKey === monthKey));
      return [...others, row];
    });
    setDraft(d => ({ ...d, [cat.id]: '' }));
  };

  const toggleCarryover = async (cat: BudgetCategory) => {
    const next: 0 | 1 = cat.carryover ? 0 : 1;
    const res = await fetch(`/api/budgets/categories/${cat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ carryover: next }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as BudgetCategory;
    onCategoriesChange(prev => prev.map(c => c.id === cat.id ? updated : c));
  };

  const toggleArchive = async (cat: BudgetCategory) => {
    const next: 0 | 1 = cat.isArchived ? 0 : 1;
    const res = await fetch(`/api/budgets/categories/${cat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: next }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as BudgetCategory;
    onCategoriesChange(prev => prev.map(c => c.id === cat.id ? updated : c));
  };

  const removeCategory = async (cat: BudgetCategory) => {
    const res = await fetch(`/api/budgets/categories/${cat.id}`, { method: 'DELETE' });
    if (res.status === 409) {
      const json = await res.json();
      alert(`${json.error}. Arquive a categoria ou reatribua os lançamentos.`);
      return;
    }
    if (!res.ok) return;
    onCategoriesChange(prev => prev.filter(c => c.id !== cat.id));
  };

  return (
    <table className="table">
      <thead>
        <tr>
          <th>Categoria</th>
          <th>Limite ({monthKey})</th>
          <th>Carryover</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {categories.map(c => {
          const limit = limitByCat[c.id]?.amount ?? 0;
          const draftValue = draft[c.id] ?? '';
          return (
            <tr key={c.id}>
              <td>
                <span style={{ background: c.color, padding: '2px 6px', borderRadius: 4, marginRight: 6 }}>
                  {c.icon}
                </span>
                {c.name}
              </td>
              <td>
                <input
                  type="text"
                  placeholder={fmt(limit)}
                  value={draftValue}
                  onChange={e => setDraft(d => ({ ...d, [c.id]: e.target.value }))}
                  onBlur={() => commitLimit(c)}
                  onKeyDown={e => { if (e.key === 'Enter') commitLimit(c); }}
                  style={{ width: 110 }}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={c.carryover === 1}
                  onChange={() => toggleCarryover(c)}
                />
              </td>
              <td>
                <button className="btn ghost" onClick={() => toggleArchive(c)}>
                  {c.isArchived ? 'Reativar' : 'Arquivar'}
                </button>
                {c.isArchived === 1 && (
                  <button className="btn ghost" onClick={() => removeCategory(c)}>
                    Excluir
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
