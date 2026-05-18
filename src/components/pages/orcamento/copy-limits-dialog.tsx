'use client';
import { useEffect, useState } from 'react';
import type { BudgetLimit } from '@/db/schema';

interface CopyLimitsDialogProps {
  open:        boolean;
  onClose:     () => void;
  toMonthKey:  string;
  onCopied:    (newLimits: BudgetLimit[]) => void;
}

function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function CopyLimitsDialog({ open, onClose, toMonthKey, onCopied }: CopyLimitsDialogProps) {
  const [fromMonthKey, setFromMonthKey] = useState(prevMonthKey(toMonthKey));
  const [busy,         setBusy]         = useState(false);
  const [error,        setError]        = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFromMonthKey(prevMonthKey(toMonthKey));
      setError(null);
      setBusy(false);
    }
  }, [open, toMonthKey]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/budgets/limits/copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromMonthKey, toMonthKey }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? 'Erro ao copiar');
      setBusy(false);
      return;
    }
    const reload = await fetch(`/api/budgets/limits?monthKey=${toMonthKey}`);
    if (reload.ok) onCopied(await reload.json() as BudgetLimit[]);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Copiar limites</h3>
        <label>De
          <input value={fromMonthKey} onChange={e => setFromMonthKey(e.target.value)} placeholder="YYYY-MM" />
        </label>
        <label>Para
          <input value={toMonthKey} disabled />
        </label>
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
          Categorias que já têm limite em {toMonthKey} são preservadas.
        </div>
        {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" onClick={submit} disabled={busy || !/^\d{4}-\d{2}$/.test(fromMonthKey)}>
            Copiar
          </button>
        </div>
      </div>
    </div>
  );
}
