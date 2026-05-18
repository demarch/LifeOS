'use client';
import { useEffect, useState } from 'react';
import type { BudgetCategory } from '@/db/schema';

interface CategoryFormDialogProps {
  open:    boolean;
  onClose: () => void;
  onCreated: (cat: BudgetCategory) => void;
}

const DEFAULT_COLOR = '#a78bfa';

export function CategoryFormDialog({ open, onClose, onCreated }: CategoryFormDialogProps) {
  const [name,      setName]      = useState('');
  const [kind,      setKind]      = useState<'expense' | 'income'>('expense');
  const [color,     setColor]     = useState(DEFAULT_COLOR);
  const [icon,      setIcon]      = useState('🏷️');
  const [carryover, setCarryover] = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [busy,      setBusy]      = useState(false);

  useEffect(() => {
    if (!open) {
      setName(''); setKind('expense'); setColor(DEFAULT_COLOR);
      setIcon('🏷️'); setCarryover(false); setError(null); setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/budgets/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        kind,
        color,
        icon,
        carryover: carryover ? 1 : 0,
        sortOrder: 1000,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? 'Erro ao salvar');
      setBusy(false);
      return;
    }
    onCreated(await res.json() as BudgetCategory);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Nova categoria</h3>
        <label>Nome
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>Tipo
          <select value={kind} onChange={e => setKind(e.target.value as 'expense' | 'income')}>
            <option value="expense">Despesa</option>
            <option value="income">Receita</option>
          </select>
        </label>
        <label>Cor
          <input type="color" value={color} onChange={e => setColor(e.target.value)} />
        </label>
        <label>Ícone
          <input value={icon} onChange={e => setIcon(e.target.value)} maxLength={2} style={{ width: 60 }} />
        </label>
        <label>
          <input type="checkbox" checked={carryover} onChange={e => setCarryover(e.target.checked)} />
          Carryover
        </label>
        {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" onClick={submit} disabled={busy || !name.trim()}>Criar</button>
        </div>
      </div>
    </div>
  );
}
