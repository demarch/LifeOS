'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { showToast } from '@/lib/toast';
import { RecipeForm } from './RecipeForm';
import type { BaseListItem } from '@/db/schema';

interface RecipeIngredient {
  id: string;
  recipeId: string;
  baseListItemId: string;
  qty: number;
  unit: string;
  createdAt: number;
}

interface Recipe {
  id: string;
  name: string;
  servings: number;
  instructions: string;
  notes: string | null;
  createdAt: number;
  ingredients: RecipeIngredient[];
}

interface RecipeDetailProps {
  id: string;
}

export function RecipeDetail({ id }: RecipeDetailProps) {
  const router = useRouter();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [catalog, setCatalog] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [targetServings, setTargetServings] = useState(2);
  const [addingToList, setAddingToList] = useState(false);

  const fetchRecipe = () => {
    setLoading(true);
    Promise.all([
      fetch(`/api/recipes/${id}`),
      fetch('/api/shopping/base'),
    ])
      .then(async ([recipeRes, catalogRes]) => {
        if (recipeRes.status === 404 || !recipeRes.ok) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        const [recipeData, catalogData]: [Recipe, BaseListItem[]] = await Promise.all([
          recipeRes.json(),
          catalogRes.json(),
        ]);
        setRecipe(recipeData);
        setTargetServings(recipeData.servings);
        const map = new Map<string, string>();
        for (const item of catalogData) {
          map.set(item.id, item.name);
        }
        setCatalog(map);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchRecipe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleAddToList = async () => {
    if (!recipe) return;
    setAddingToList(true);
    try {
      const res = await fetch(`/api/recipes/${id}/to-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetServings }),
      });
      if (!res.ok) throw new Error('Falha ao adicionar');
      const s = await res.json();
      showToast(`${s.added} adicionados, ${s.merged} somados na lista`, 'success');
    } catch {
      showToast('Erro ao adicionar à lista', 'error');
    } finally {
      setAddingToList(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Excluir "${recipe?.name}"?`)) return;
    try {
      const res = await fetch(`/api/recipes/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Falha');
      showToast('Receita excluída', 'success');
      router.push('/receitas');
    } catch {
      showToast('Erro ao excluir receita', 'error');
    }
  };

  const handleSaved = (_savedId: string) => {
    setEditing(false);
    fetchRecipe();
  };

  if (loading) {
    return <div className="muted" style={{ padding: '20px 0' }}>Carregando receita…</div>;
  }

  if (notFound) {
    return (
      <div className="hint">
        <span className="ic">🍽</span>
        <span>Receita não encontrada.</span>
        <div className="actions">
          <button className="btn ghost" onClick={() => router.push('/receitas')}>
            ← Voltar
          </button>
        </div>
      </div>
    );
  }

  if (editing && recipe) {
    return (
      <>
        <div style={{ marginBottom: 12 }}>
          <button className="btn ghost" onClick={() => setEditing(false)}>
            ← Cancelar edição
          </button>
        </div>
        <RecipeForm id={id} onSaved={handleSaved} />
      </>
    );
  }

  if (!recipe) return null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{recipe.name}</h1>
          <div className="sub">{recipe.servings} porção{recipe.servings !== 1 ? 'ões' : ''}</div>
        </div>
        <div className="right">
          <button className="btn ghost" onClick={() => router.push('/receitas')}>
            ← Receitas
          </button>
          <button className="btn ghost" onClick={() => setEditing(true)}>
            Editar
          </button>
          <button
            className="btn ghost"
            style={{ color: 'var(--danger)' }}
            onClick={handleDelete}
          >
            Excluir
          </button>
        </div>
      </div>

      {/* Main details */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, maxWidth: 780 }}>
        <div className="card">
          <h3>Instruções</h3>
          <p style={{ fontSize: 13.5, color: 'var(--text-1)', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
            {recipe.instructions}
          </p>
          {recipe.notes && (
            <>
              <div style={{ borderTop: '1px solid var(--line)', margin: '12px 0' }} />
              <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>Notas</div>
              <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0 }}>{recipe.notes}</p>
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Ingredients */}
          <div className="card">
            <h3>Ingredientes ({recipe.ingredients.length})</h3>
            {recipe.ingredients.length === 0 && (
              <div style={{ color: 'var(--text-3)', fontSize: 13 }}>Sem ingredientes cadastrados.</div>
            )}
            {recipe.ingredients.map(ing => {
              const name = catalog.get(ing.baseListItemId) ?? ing.baseListItemId;
              return (
                <div
                  key={ing.id}
                  className="base-item"
                >
                  <span className="base-name">{name}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-2)' }}>
                    {ing.qty} {ing.unit}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Add to shopping list */}
          <div className="card">
            <h3>Adicionar à lista de compras</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                Porções:
              </label>
              <input
                type="number"
                min={1}
                value={targetServings}
                onChange={e => setTargetServings(Number(e.target.value))}
                style={{
                  background: 'var(--bg-3)',
                  border: '1px solid var(--line)',
                  borderRadius: 6,
                  color: 'var(--text-0)',
                  padding: '6px 8px',
                  fontSize: 13,
                  fontFamily: 'inherit',
                  width: 70,
                }}
              />
              <button
                className="btn primary"
                onClick={handleAddToList}
                disabled={addingToList}
              >
                {addingToList ? 'Adicionando…' : 'Adicionar à lista'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default RecipeDetail;
