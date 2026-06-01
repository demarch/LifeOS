'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

interface Recipe {
  id: string;
  name: string;
  servings: number;
  instructions: string;
  notes: string | null;
  createdAt: number;
}

export function RecipeList() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    fetch('/api/recipes')
      .then(r => r.json())
      .then((data: Recipe[]) => {
        setRecipes(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const filtered = recipes.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Receitas</h1>
          <div className="sub">{recipes.length} receita{recipes.length !== 1 ? 's' : ''} cadastrada{recipes.length !== 1 ? 's' : ''}</div>
        </div>
        <div className="right">
          <Link href="/receitas/new" className="btn primary">+ Nova receita</Link>
        </div>
      </div>

      <div className="new-input" style={{ marginBottom: 20 }}>
        <input
          type="text"
          placeholder="Buscar receita..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {loading && (
        <div className="muted" style={{ padding: '20px 0' }}>Carregando receitas…</div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="hint">
          <span className="ic">🍽</span>
          <span>
            {search
              ? 'Nenhuma receita encontrada para essa busca.'
              : 'Nenhuma receita cadastrada ainda.'}
          </span>
          {!search && (
            <div className="actions">
              <Link href="/receitas/new" className="btn primary">+ Nova receita</Link>
            </div>
          )}
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="subs-grid">
          {filtered.map(recipe => (
            <Link
              key={recipe.id}
              href={`/receitas/${recipe.id}`}
              style={{ textDecoration: 'none' }}
            >
              <div className="sub-card" style={{ cursor: 'pointer', transition: 'border-color 0.12s' }}>
                <div className="head">
                  <div
                    className="logo"
                    style={{ background: 'var(--accent)', fontSize: 18 }}
                  >
                    🍽
                  </div>
                  <div>
                    <div className="name">{recipe.name}</div>
                    <div className="cat">{recipe.servings} porção{recipe.servings !== 1 ? 'ões' : ''}</div>
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export default RecipeList;
