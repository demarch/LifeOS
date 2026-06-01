'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { showToast } from '@/lib/toast';
import type { BaseListItem } from '@/db/schema';

interface IngredientRow {
  baseListItemId: string;
  qty: number;
  unit: string;
}

interface RecipeFormProps {
  id?: string;
  onSaved?: (id: string) => void;
}

export function RecipeForm({ id, onSaved }: RecipeFormProps) {
  const router = useRouter();
  const isEditing = !!id;

  const [name, setName] = useState('');
  const [servings, setServings] = useState(2);
  const [instructions, setInstructions] = useState('');
  const [notes, setNotes] = useState('');
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [catalog, setCatalog] = useState<BaseListItem[]>([]);
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);

  // Fetch base catalog
  useEffect(() => {
    fetch('/api/shopping/base')
      .then(r => r.json())
      .then((data: BaseListItem[]) => setCatalog(data))
      .catch(() => showToast('Erro ao carregar catálogo', 'error'));
  }, []);

  // Prefill form when editing
  useEffect(() => {
    if (!isEditing) return;
    fetch(`/api/recipes/${id}`)
      .then(async r => {
        if (!r.ok) return;
        const data = await r.json();
        setName(data.name ?? '');
        setServings(Number(data.servings) || 1);
        setInstructions(data.instructions ?? '');
        setNotes(data.notes ?? '');
        setIngredients(
          (data.ingredients ?? []).map((ing: { baseListItemId: string; qty: number; unit: string }) => ({
            baseListItemId: ing.baseListItemId,
            qty: Number(ing.qty) || 1,
            unit: ing.unit ?? '',
          }))
        );
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id, isEditing]);

  const addIngredient = () => {
    const first = catalog[0];
    setIngredients(prev => [
      ...prev,
      {
        baseListItemId: first?.id ?? '',
        qty: 1,
        unit: first?.unit ?? '',
      },
    ]);
  };

  const removeIngredient = (idx: number) => {
    setIngredients(prev => prev.filter((_, i) => i !== idx));
  };

  const updateIngredient = (idx: number, field: keyof IngredientRow, value: string | number) => {
    setIngredients(prev =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleSelectIngredient = (idx: number, baseListItemId: string) => {
    const item = catalog.find(c => c.id === baseListItemId);
    setIngredients(prev =>
      prev.map((row, i) =>
        i === idx
          ? { ...row, baseListItemId, unit: item?.unit ?? '' }
          : row
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    const payload = {
      name,
      servings: Math.max(1, Number(servings) || 1),
      instructions,
      notes: notes || undefined,
      ingredients: ingredients
        .filter(ing => ing.baseListItemId)
        .map(ing => ({
          baseListItemId: ing.baseListItemId,
          qty: Math.max(0.01, Number(ing.qty) || 1),
          unit: ing.unit,
        })),
    };

    try {
      let savedId = id!;
      if (isEditing) {
        const res = await fetch(`/api/recipes/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('Falha ao salvar');
      } else {
        const res = await fetch('/api/recipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('Falha ao criar');
        const data = await res.json();
        savedId = data.id;
      }

      showToast('Receita salva', 'success');
      if (onSaved) {
        onSaved(savedId);
      } else {
        router.push(`/receitas/${savedId}`);
      }
    } catch {
      showToast('Erro ao salvar receita', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="muted" style={{ padding: '20px 0' }}>Carregando…</div>;
  }

  const inputStyle: React.CSSProperties = {
    background: 'var(--bg-3)',
    border: '1px solid var(--line)',
    borderRadius: 6,
    color: 'var(--text-0)',
    padding: '7px 10px',
    fontSize: 13,
    fontFamily: 'inherit',
    width: '100%',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: 12,
    color: 'var(--text-2)',
    marginBottom: 4,
    fontWeight: 500,
  };

  const fieldStyle: React.CSSProperties = {
    marginBottom: 16,
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className="page-head">
        <div>
          <h1>{isEditing ? 'Editar receita' : 'Nova receita'}</h1>
        </div>
        <div className="right">
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar receita'}
          </button>
        </div>
      </div>

      <div className="card" style={{ maxWidth: 680, marginBottom: 16 }}>
        <div style={fieldStyle}>
          <label style={labelStyle}>Nome</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Ex: Macarrão à carbonara"
            required
            style={inputStyle}
          />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>Porções</label>
          <input
            type="number"
            min={1}
            value={servings}
            onChange={e => setServings(Number(e.target.value))}
            required
            style={{ ...inputStyle, width: 100 }}
          />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>Instruções</label>
          <textarea
            value={instructions}
            onChange={e => setInstructions(e.target.value)}
            placeholder="Modo de preparo…"
            required
            rows={5}
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle}>Notas (opcional)</label>
          <input
            type="text"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Dicas, variações…"
            style={inputStyle}
          />
        </div>
      </div>

      {/* Ingredients */}
      <div className="card" style={{ maxWidth: 680 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 13, fontWeight: 500, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Ingredientes
          </h3>
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{ingredients.length} item{ingredients.length !== 1 ? 's' : ''}</span>
        </div>

        {ingredients.length === 0 && (
          <div style={{ color: 'var(--text-3)', fontSize: 13, padding: '8px 0' }}>
            Nenhum ingrediente adicionado.
          </div>
        )}

        {ingredients.map((ing, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              marginBottom: 8,
              padding: '8px 0',
              borderBottom: '1px solid var(--line)',
            }}
          >
            {/* Base item select */}
            <select
              value={ing.baseListItemId}
              onChange={e => handleSelectIngredient(idx, e.target.value)}
              style={{
                background: 'var(--bg-3)',
                border: '1px solid var(--line)',
                borderRadius: 6,
                color: 'var(--text-0)',
                padding: '6px 8px',
                fontSize: 12,
                fontFamily: 'inherit',
                flex: 1,
              }}
            >
              {catalog.length === 0 && (
                <option value="">Carregando catálogo…</option>
              )}
              {catalog.length > 0 && !ing.baseListItemId && (
                <option value="">Selecione um ingrediente</option>
              )}
              {catalog.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>

            {/* Qty */}
            <input
              type="number"
              min={0.01}
              step={0.01}
              value={ing.qty}
              onChange={e => updateIngredient(idx, 'qty', Number(e.target.value))}
              style={{
                background: 'var(--bg-3)',
                border: '1px solid var(--line)',
                borderRadius: 6,
                color: 'var(--text-0)',
                padding: '6px 8px',
                fontSize: 12,
                fontFamily: 'inherit',
                width: 70,
              }}
            />

            {/* Unit */}
            <input
              type="text"
              value={ing.unit}
              onChange={e => updateIngredient(idx, 'unit', e.target.value)}
              placeholder="un"
              style={{
                background: 'var(--bg-3)',
                border: '1px solid var(--line)',
                borderRadius: 6,
                color: 'var(--text-0)',
                padding: '6px 8px',
                fontSize: 12,
                fontFamily: 'inherit',
                width: 60,
              }}
            />

            <button
              type="button"
              className="btn ghost"
              style={{ padding: '5px 8px', fontSize: 12, color: 'var(--danger)' }}
              onClick={() => removeIngredient(idx)}
            >
              ×
            </button>
          </div>
        ))}

        <button
          type="button"
          className="btn ghost"
          style={{ marginTop: 8, fontSize: 12 }}
          onClick={addIngredient}
          disabled={catalog.length === 0}
        >
          + ingrediente
        </button>
      </div>
    </form>
  );
}

export default RecipeForm;
