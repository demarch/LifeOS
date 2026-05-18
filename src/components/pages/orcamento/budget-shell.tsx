'use client';
import { useMemo, useState } from 'react';
import type { BudgetCategory, BudgetLimit } from '@/db/schema';
import { CategoryList } from './category-list';
import { CategoryFormDialog } from './category-form-dialog';
import { CopyLimitsDialog } from './copy-limits-dialog';

type Tab = 'expense' | 'income' | 'archived';

interface BudgetShellProps {
  initialCategories: BudgetCategory[];
  initialLimits:     BudgetLimit[];
  initialMonthKey:   string;
  knownMonthKeys:    string[];
}

export function BudgetShell({
  initialCategories,
  initialLimits,
  initialMonthKey,
  knownMonthKeys,
}: BudgetShellProps) {
  const [categories, setCategories] = useState<BudgetCategory[]>(initialCategories);
  const [limits,     setLimits]     = useState<BudgetLimit[]>(initialLimits);
  const [monthKey,   setMonthKey]   = useState(initialMonthKey);
  const [tab,        setTab]        = useState<Tab>('expense');
  const [newOpen,    setNewOpen]    = useState(false);
  const [copyOpen,   setCopyOpen]   = useState(false);

  const limitByCat = useMemo(() => {
    const m: Record<string, BudgetLimit> = {};
    for (const l of limits) m[l.categoryId] = l;
    return m;
  }, [limits]);

  const visible = useMemo(() => {
    if (tab === 'archived') return categories.filter(c => c.isArchived === 1);
    return categories.filter(c => c.isArchived === 0 && c.kind === tab);
  }, [categories, tab]);

  const months = useMemo(() => {
    const set = new Set([initialMonthKey, ...knownMonthKeys]);
    return Array.from(set).sort().reverse();
  }, [initialMonthKey, knownMonthKeys]);

  return (
    <>
      <div className="tabs">
        {([['expense', 'Despesas'], ['income', 'Receitas'], ['archived', 'Arquivadas']] as const).map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >{label}</button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <select value={monthKey} onChange={e => setMonthKey(e.target.value)}>
            {months.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <button className="btn ghost" onClick={() => setCopyOpen(true)}>Copiar limites</button>
          <button className="btn" onClick={() => setNewOpen(true)}>+ Nova categoria</button>
        </div>
      </div>

      <CategoryList
        categories={visible}
        limitByCat={limitByCat}
        monthKey={monthKey}
        onCategoriesChange={setCategories}
        onLimitsChange={setLimits}
      />

      <CategoryFormDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={cat => setCategories(prev => [...prev, cat])}
      />

      <CopyLimitsDialog
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        toMonthKey={monthKey}
        onCopied={setLimits}
      />
    </>
  );
}
