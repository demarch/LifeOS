# Planejamento Alimentar MVP (Receitas + Gerar Lista) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar/editar receitas com ingredientes vinculados ao catálogo e injetar esses ingredientes na lista de compras ativa, escalando por porções.

**Architecture:** Camada nova de receitas que alimenta o módulo `shopping` existente. Tabelas novas `recipes` + `recipe_ingredients`; coluna `unit` adicionada às tabelas existentes `base_list_items` e `shopping_items`. Lógica de geração de lista isolada em `src/lib/recipes.ts` (testável com sqlite in-memory, igual `budget-seed`). Route handlers finos delegam à lib. Sem conversão de unidade (YAGNI).

**Tech Stack:** Next.js 14 (app router, route handlers), Drizzle ORM + better-sqlite3 (síncrono), Vitest (node env, mock de `@/db/client` via `fixtures/schema.sql`), TSX para scripts.

**Spec:** `docs/superpowers/specs/2026-06-01-meal-planning-design.md`

---

## Convenções do codebase (ler antes de começar)

- IDs em runtime: `randomUUID()` (de `crypto`). IDs de seed: slug estável (`rec_arroz`, `bli_arroz`) → idempotência por PK.
- Timestamps: segundos unix → `Math.floor(Date.now() / 1000)`.
- DB síncrono: `db.select().from(x).all()`, `db.insert(x).values(...).run()`, `db.update(x).set(...).where(...).run()`.
- `sqlite` (cru) e `db` (drizzle) exportados de `@/db/client`.
- Testes mockam `@/db/client` com `new Database(':memory:')` carregando `src/__tests__/fixtures/schema.sql`. **Qualquer tabela/coluna nova precisa entrar nesse fixture** ou os testes não enxergam.
- `qty` em `shopping_items` é coluna `integer`, mas SQLite (affinity INTEGER) armazena reais (0.5) sem perda — não precisamos migrar o tipo de `qty`.
- Toast: `import { showToast } from '@/lib/toast'` → `showToast(msg, 'success'|'error'|'info')`.

---

## File Structure

**Criar:**
- `src/lib/recipes.ts` — lógica de geração de lista (`addRecipeToList`) + seed data/`seedRecipes`.
- `src/app/api/recipes/route.ts` — `GET` lista, `POST` cria.
- `src/app/api/recipes/[id]/route.ts` — `GET`, `PUT`, `DELETE`.
- `src/app/api/recipes/[id]/to-list/route.ts` — `POST` injeta na lista.
- `src/app/receitas/page.tsx` — grid de receitas.
- `src/app/receitas/[id]/page.tsx` — ver/editar receita + adicionar à lista.
- `src/components/pages/receitas/*` — componentes da UI (seguir `src/components/pages/fluxo`).
- `scripts/migrate-recipes.ts` — migração idempotente (ALTER + CREATE).
- `scripts/seed-recipes.ts` — roda `seedRecipes()` da lib.
- `src/__tests__/recipes.test.ts` — testes da lógica `addRecipeToList`.
- `src/__tests__/recipes-api.test.ts` — testes dos route handlers.
- `src/__tests__/recipes-seed.test.ts` — idempotência do seed.

**Modificar:**
- `src/db/schema.ts` — `unit` em `baseListItems`/`shoppingItems`; tabelas `recipes`/`recipeIngredients`; tipos.
- `src/__tests__/fixtures/schema.sql` — espelhar schema novo.
- `package.json` — scripts `migrate:recipes` e `seed:recipes`.
- Componente de navegação (achar na Task 9) — link `/receitas`.

---

## Task 1: Schema + fixture (tabelas e colunas novas)

**Files:**
- Modify: `src/db/schema.ts`
- Modify: `src/__tests__/fixtures/schema.sql`

- [ ] **Step 1: Adicionar `unit` às tabelas existentes em `schema.ts`**

Em `src/db/schema.ts`, no `baseListItems` (após `defaultQty`):

```ts
  unit:       text('unit'),
```

No `shoppingItems` (após `baseListItemId`):

```ts
  unit:           text('unit'),
```

- [ ] **Step 2: Adicionar tabelas novas em `schema.ts`**

Após o bloco de `shoppingSessionItems` (antes de `syncLog`):

```ts
export const recipes = sqliteTable('recipes', {
  id:           text('id').primaryKey(),
  name:         text('name').notNull(),
  servings:     integer('servings').notNull().default(1),
  instructions: text('instructions').notNull(),
  notes:        text('notes'),
  createdAt:    integer('created_at').notNull(),
});

export const recipeIngredients = sqliteTable('recipe_ingredients', {
  id:             text('id').primaryKey(),
  recipeId:       text('recipe_id').notNull().references(() => recipes.id),
  baseListItemId: text('base_list_item_id').notNull().references(() => baseListItems.id),
  qty:            real('qty').notNull(),
  unit:           text('unit').notNull(),
  createdAt:      integer('created_at').notNull(),
});
```

- [ ] **Step 3: Exportar tipos em `schema.ts`**

Junto aos outros `export type` (perto da linha 186):

```ts
export type Recipe            = typeof recipes.$inferSelect;
export type RecipeIngredient  = typeof recipeIngredients.$inferSelect;
```

- [ ] **Step 4: Atualizar fixture de teste**

Em `src/__tests__/fixtures/schema.sql`:

Na tabela `base_list_items`, adicionar antes do fechamento `);`:
```sql
	`unit` text,
```
(coluna pode ser a última antes de `);` — vírgula na linha anterior.)

Na tabela `shopping_items`, após `base_list_item_id text`:
```sql
	,`unit` text
```

Adicionar ao fim do arquivo:
```sql
CREATE TABLE `recipes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`servings` integer DEFAULT 1 NOT NULL,
	`instructions` text NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL
);
CREATE TABLE `recipe_ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_id` text NOT NULL,
	`base_list_item_id` text NOT NULL,
	`qty` real NOT NULL,
	`unit` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`base_list_item_id`) REFERENCES `base_list_items`(`id`) ON UPDATE no action ON DELETE no action
);
```

- [ ] **Step 5: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 6: Commit**

```bash
git add src/db/schema.ts src/__tests__/fixtures/schema.sql
git commit -m "feat(recipes): schema for recipes, ingredients, unit columns"
```

---

## Task 2: Lógica `addRecipeToList` (TDD — coração da feature)

**Files:**
- Create: `src/lib/recipes.ts`
- Test: `src/__tests__/recipes.test.ts`

Assinatura alvo:

```ts
// resultado da injeção
export interface AddToListResult { added: number; merged: number; }
// db é a instância drizzle; recipeId e targetServings opcionais
export function addRecipeToList(recipeId: string, targetServings?: number): AddToListResult
```

Regras: fator = `targetServings / recipe.servings` (default fator 1). Para cada ingrediente (`qty * fator`): procura `shoppingItem` ativo com **mesmo `baseListItemId` E mesma `unit`** → soma `qty` (`merged++`); senão cria novo `shoppingItem` herdando `name`/`category` do `baseListItem` (`added++`).

- [ ] **Step 1: Escrever o teste que falha**

Criar `src/__tests__/recipes.test.ts`. Copiar o bloco de mock de `@/db/client` de `src/__tests__/budgets-api.test.ts` (linhas 1-20, o `vi.mock` que carrega `fixtures/schema.sql` em `:memory:` e expõe `globalThis.__testSqlite`).

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Database as DBType } from 'better-sqlite3';

vi.mock('@/db/client', async () => {
  const Database = (await import('better-sqlite3')).default;
  const fs       = await import('fs');
  const path     = await import('path');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const schema   = await import('@/db/schema');
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'src/__tests__/fixtures/schema.sql'), 'utf8');
  sqlite.exec(sql);
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite = sqlite;
  return { sqlite, db: drizzle(sqlite, { schema }) };
});

import { addRecipeToList } from '@/lib/recipes';

const getSqlite = (): DBType =>
  (globalThis as unknown as { __testSqlite: DBType }).__testSqlite;

const clearAll = () => {
  const sq = getSqlite();
  sq.exec('DELETE FROM recipe_ingredients;');
  sq.exec('DELETE FROM recipes;');
  sq.exec('DELETE FROM shopping_items;');
  sq.exec('DELETE FROM base_list_items;');
};

const seedBase = (id: string, name: string, unit: string) =>
  getSqlite().prepare(
    `INSERT INTO base_list_items (id,name,category,default_qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`).run(id, name, 'Mercado', 1, unit, 0);

const seedRecipe = (id: string, servings: number) =>
  getSqlite().prepare(
    `INSERT INTO recipes (id,name,servings,instructions,created_at)
     VALUES (?,?,?,?,?)`).run(id, 'R', servings, 'passos', 0);

const seedIng = (id: string, recipeId: string, baseId: string, qty: number, unit: string) =>
  getSqlite().prepare(
    `INSERT INTO recipe_ingredients (id,recipe_id,base_list_item_id,qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`).run(id, recipeId, baseId, qty, unit, 0);

const activeItems = () =>
  getSqlite().prepare(`SELECT * FROM shopping_items`).all() as Array<{
    base_list_item_id: string; qty: number; unit: string; name: string;
  }>;

beforeEach(clearAll);

describe('addRecipeToList', () => {
  it('cria novos shopping_items para ingredientes sem correspondência', () => {
    seedBase('bli_alho', 'Alho', 'dentes');
    seedRecipe('rec_x', 2);
    seedIng('ing1', 'rec_x', 'bli_alho', 2, 'dentes');

    const res = addRecipeToList('rec_x');

    expect(res).toEqual({ added: 1, merged: 0 });
    const items = activeItems();
    expect(items).toHaveLength(1);
    expect(items[0].base_list_item_id).toBe('bli_alho');
    expect(items[0].qty).toBe(2);
    expect(items[0].unit).toBe('dentes');
    expect(items[0].name).toBe('Alho');
  });

  it('soma qty quando já existe item com mesmo baseListItemId e mesma unit', () => {
    seedBase('bli_alho', 'Alho', 'dentes');
    seedRecipe('rec_x', 1);
    seedIng('ing1', 'rec_x', 'bli_alho', 2, 'dentes');
    getSqlite().prepare(
      `INSERT INTO shopping_items (id,name,category,is_recurring,is_checked,created_at,qty,base_list_item_id,unit)
       VALUES (?,?,?,?,?,?,?,?,?)`).run('si1','Alho','Mercado',0,0,0,3,'bli_alho','dentes');

    const res = addRecipeToList('rec_x');

    expect(res).toEqual({ added: 0, merged: 1 });
    const items = activeItems();
    expect(items).toHaveLength(1);
    expect(items[0].qty).toBe(5);
  });

  it('cria linha separada quando a unit difere', () => {
    seedBase('bli_alho', 'Alho', 'g');
    seedRecipe('rec_x', 1);
    seedIng('ing1', 'rec_x', 'bli_alho', 200, 'g');
    getSqlite().prepare(
      `INSERT INTO shopping_items (id,name,category,is_recurring,is_checked,created_at,qty,base_list_item_id,unit)
       VALUES (?,?,?,?,?,?,?,?,?)`).run('si1','Alho','Mercado',0,0,0,2,'bli_alho','dentes');

    const res = addRecipeToList('rec_x');

    expect(res).toEqual({ added: 1, merged: 0 });
    expect(activeItems()).toHaveLength(2);
  });

  it('escala qty pelo fator de porção', () => {
    seedBase('bli_frango', 'Frango', 'g');
    seedRecipe('rec_x', 4);
    seedIng('ing1', 'rec_x', 'bli_frango', 200, 'g');

    const res = addRecipeToList('rec_x', 6);

    expect(res).toEqual({ added: 1, merged: 0 });
    expect(activeItems()[0].qty).toBe(300);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm run test:run -- recipes.test.ts`
Expected: FAIL — `addRecipeToList` não existe / módulo não encontrado.

- [ ] **Step 3: Implementar `addRecipeToList`**

Criar `src/lib/recipes.ts`:

```ts
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  recipes, recipeIngredients, baseListItems, shoppingItems,
} from '@/db/schema';

export interface AddToListResult { added: number; merged: number; }

export function addRecipeToList(recipeId: string, targetServings?: number): AddToListResult {
  const recipe = db.select().from(recipes).where(eq(recipes.id, recipeId)).get();
  if (!recipe) throw new Error(`recipe not found: ${recipeId}`);

  const factor = targetServings && recipe.servings > 0
    ? targetServings / recipe.servings
    : 1;

  const ings = db.select().from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, recipeId)).all();
  const active = db.select().from(shoppingItems).all();
  const now = Math.floor(Date.now() / 1000);

  let added = 0, merged = 0;

  for (const ing of ings) {
    const scaledQty = ing.qty * factor;
    const match = active.find(
      s => s.baseListItemId === ing.baseListItemId && s.unit === ing.unit,
    );

    if (match) {
      db.update(shoppingItems)
        .set({ qty: match.qty + scaledQty })
        .where(eq(shoppingItems.id, match.id)).run();
      match.qty += scaledQty;
      merged++;
    } else {
      const base = db.select().from(baseListItems)
        .where(eq(baseListItems.id, ing.baseListItemId)).get();
      if (!base) throw new Error(`base item not found: ${ing.baseListItemId}`);
      const id = randomUUID();
      db.insert(shoppingItems).values({
        id,
        name: base.name,
        category: base.category,
        qty: scaledQty,
        isRecurring: 0,
        isChecked: 0,
        baseListItemId: base.id,
        unit: ing.unit,
        createdAt: now,
      }).run();
      active.push({ ...base, id, qty: scaledQty, unit: ing.unit,
        isRecurring: 0, isChecked: 0, baseListItemId: base.id, createdAt: now } as typeof shoppingItems.$inferSelect);
      added++;
    }
  }

  return { added, merged };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run test:run -- recipes.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add src/lib/recipes.ts src/__tests__/recipes.test.ts
git commit -m "feat(recipes): addRecipeToList list-generation logic"
```

---

## Task 3: API CRUD de receitas (TDD)

**Files:**
- Create: `src/app/api/recipes/route.ts`
- Create: `src/app/api/recipes/[id]/route.ts`
- Test: `src/__tests__/recipes-api.test.ts`

Contrato POST body:
```ts
{ name: string; servings: number; instructions: string; notes?: string;
  ingredients: { baseListItemId: string; qty: number; unit: string }[] }
```
GET `/api/recipes` → `Recipe[]`. GET `/api/recipes/[id]` → `{ ...recipe, ingredients: RecipeIngredient[] }`.

- [ ] **Step 1: Escrever o teste que falha**

Criar `src/__tests__/recipes-api.test.ts` com o mesmo bloco `vi.mock` da Task 2 (Step 1) e helpers `getSqlite`, `clearAll`, `seedBase`.

```ts
import { POST as createRecipe, GET as listRecipes } from '@/app/api/recipes/route';
import { GET as getRecipe, PUT as putRecipe, DELETE as delRecipe }
  from '@/app/api/recipes/[id]/route';

const reqJson = (body: unknown) =>
  new Request('http://t/api/recipes', { method: 'POST', body: JSON.stringify(body) });

describe('recipes API', () => {
  beforeEach(() => { clearAll(); seedBase('bli_alho', 'Alho', 'dentes'); });

  it('POST cria receita com ingredientes e GET retorna', async () => {
    const res = await createRecipe(reqJson({
      name: 'Teste', servings: 2, instructions: 'passos',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 2, unit: 'dentes' }],
    }));
    expect(res.status).toBe(201);
    const { id } = await res.json();

    const det = await getRecipe(new Request('http://t'), { params: { id } });
    const body = await det.json();
    expect(body.name).toBe('Teste');
    expect(body.ingredients).toHaveLength(1);
    expect(body.ingredients[0].baseListItemId).toBe('bli_alho');

    const all = await (await listRecipes()).json();
    expect(all).toHaveLength(1);
  });

  it('DELETE remove a receita e seus ingredientes', async () => {
    const res = await createRecipe(reqJson({
      name: 'X', servings: 1, instructions: 'p',
      ingredients: [{ baseListItemId: 'bli_alho', qty: 1, unit: 'dentes' }],
    }));
    const { id } = await res.json();

    const del = await delRecipe(new Request('http://t', { method: 'DELETE' }), { params: { id } });
    expect(del.status).toBe(200);
    const all = await (await listRecipes()).json();
    expect(all).toHaveLength(0);
    const ings = getSqlite().prepare('SELECT * FROM recipe_ingredients').all();
    expect(ings).toHaveLength(0);
  });
});
```
(Incluir também um teste de `putRecipe` que troca o nome e substitui ingredientes; usar `putRecipe(reqJson({...}), { params: { id } })` e assertar o GET subsequente.)

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm run test:run -- recipes-api.test.ts`
Expected: FAIL — módulos de rota não existem.

- [ ] **Step 3: Implementar `src/app/api/recipes/route.ts`**

```ts
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { db } from '@/db/client';
import { recipes, recipeIngredients } from '@/db/schema';

export async function GET() {
  const all = db.select().from(recipes).all();
  return NextResponse.json(all);
}

export async function POST(req: Request) {
  const body = await req.json();
  const now = Math.floor(Date.now() / 1000);
  const id = randomUUID();

  db.insert(recipes).values({
    id,
    name: body.name,
    servings: body.servings ?? 1,
    instructions: body.instructions ?? '',
    notes: body.notes ?? null,
    createdAt: now,
  }).run();

  for (const ing of body.ingredients ?? []) {
    db.insert(recipeIngredients).values({
      id: randomUUID(),
      recipeId: id,
      baseListItemId: ing.baseListItemId,
      qty: ing.qty,
      unit: ing.unit,
      createdAt: now,
    }).run();
  }

  return NextResponse.json({ id }, { status: 201 });
}
```

- [ ] **Step 4: Implementar `src/app/api/recipes/[id]/route.ts`**

```ts
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { recipes, recipeIngredients } from '@/db/schema';

type Ctx = { params: { id: string } };

export async function GET(_req: Request, { params }: Ctx) {
  const recipe = db.select().from(recipes).where(eq(recipes.id, params.id)).get();
  if (!recipe) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const ingredients = db.select().from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, params.id)).all();
  return NextResponse.json({ ...recipe, ingredients });
}

export async function PUT(req: Request, { params }: Ctx) {
  const body = await req.json();
  const now = Math.floor(Date.now() / 1000);
  const exists = db.select().from(recipes).where(eq(recipes.id, params.id)).get();
  if (!exists) return NextResponse.json({ error: 'not found' }, { status: 404 });

  db.update(recipes).set({
    name: body.name,
    servings: body.servings ?? 1,
    instructions: body.instructions ?? '',
    notes: body.notes ?? null,
  }).where(eq(recipes.id, params.id)).run();

  // substitui ingredientes (replace-all: simples e correto p/ MVP)
  db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, params.id)).run();
  for (const ing of body.ingredients ?? []) {
    db.insert(recipeIngredients).values({
      id: randomUUID(),
      recipeId: params.id,
      baseListItemId: ing.baseListItemId,
      qty: ing.qty,
      unit: ing.unit,
      createdAt: now,
    }).run();
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, params.id)).run();
  db.delete(recipes).where(eq(recipes.id, params.id)).run();
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npm run test:run -- recipes-api.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/recipes src/__tests__/recipes-api.test.ts
git commit -m "feat(recipes): CRUD API for recipes"
```

---

## Task 4: API `to-list` (TDD)

**Files:**
- Create: `src/app/api/recipes/[id]/to-list/route.ts`
- Test: adicionar caso em `src/__tests__/recipes-api.test.ts`

- [ ] **Step 1: Escrever o teste que falha**

Adicionar em `recipes-api.test.ts`:

```ts
import { POST as toList } from '@/app/api/recipes/[id]/to-list/route';

it('POST to-list injeta ingredientes na lista ativa', async () => {
  const res = await createRecipe(reqJson({
    name: 'X', servings: 2, instructions: 'p',
    ingredients: [{ baseListItemId: 'bli_alho', qty: 2, unit: 'dentes' }],
  }));
  const { id } = await res.json();

  const r = await toList(
    new Request('http://t', { method: 'POST', body: JSON.stringify({ targetServings: 4 }) }),
    { params: { id } });
  expect(r.status).toBe(200);
  const summary = await r.json();
  expect(summary).toEqual({ added: 1, merged: 0 });

  const items = getSqlite().prepare('SELECT qty FROM shopping_items').all() as { qty: number }[];
  expect(items[0].qty).toBe(4); // 2 * (4/2)
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm run test:run -- recipes-api.test.ts`
Expected: FAIL — rota `to-list` não existe.

- [ ] **Step 3: Implementar `src/app/api/recipes/[id]/to-list/route.ts`**

```ts
import { NextResponse } from 'next/server';
import { addRecipeToList } from '@/lib/recipes';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  let targetServings: number | undefined;
  try {
    const body = await req.json();
    targetServings = body?.targetServings;
  } catch { /* body vazio: usa porção base */ }

  try {
    const result = addRecipeToList(params.id, targetServings);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run test:run -- recipes-api.test.ts`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/recipes/[id]/to-list src/__tests__/recipes-api.test.ts
git commit -m "feat(recipes): to-list endpoint injects ingredients into active list"
```

---

## Task 5: Seed data + lib `seedRecipes` (TDD idempotência)

**Files:**
- Modify: `src/lib/recipes.ts` (adicionar `RECIPE_SEED` + `seedRecipes`)
- Test: `src/__tests__/recipes-seed.test.ts`

`seedRecipes()` deve: garantir `baseListItems` referenciados (insere os faltantes, com `unit`), depois inserir receitas + ingredientes. Idempotente por PK slug.

- [ ] **Step 1: Escrever o teste que falha**

Criar `src/__tests__/recipes-seed.test.ts` com o bloco `vi.mock` da Task 2 e helper `getSqlite`/`clearAll`.

```ts
import { seedRecipes } from '@/lib/recipes';

describe('seedRecipes', () => {
  beforeEach(clearAll);

  it('insere receitas e garante itens de catálogo', () => {
    seedRecipes();
    const recipes = getSqlite().prepare('SELECT * FROM recipes').all();
    const bases   = getSqlite().prepare('SELECT * FROM base_list_items').all();
    expect(recipes.length).toBeGreaterThanOrEqual(10);
    expect(bases.length).toBeGreaterThan(0);
    const ings = getSqlite().prepare('SELECT * FROM recipe_ingredients').all();
    expect(ings.length).toBeGreaterThan(0);
  });

  it('é idempotente (rodar 2x não duplica)', () => {
    seedRecipes();
    const after1 = (getSqlite().prepare('SELECT COUNT(*) c FROM recipes').get() as { c: number }).c;
    seedRecipes();
    const after2 = (getSqlite().prepare('SELECT COUNT(*) c FROM recipes').get() as { c: number }).c;
    expect(after2).toBe(after1);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm run test:run -- recipes-seed.test.ts`
Expected: FAIL — `seedRecipes` não existe.

- [ ] **Step 3: Implementar `RECIPE_SEED` + `seedRecipes` em `src/lib/recipes.ts`**

Adicionar imports `sqlite` (de `@/db/client`) no topo se necessário. Acrescentar:

```ts
import { sqlite } from '@/db/client';

interface SeedBase { id: string; name: string; category: string; unit: string; }
interface SeedIng  { baseId: string; qty: number; unit: string; }
interface SeedRecipe {
  id: string; name: string; servings: number; instructions: string; ings: SeedIng[];
}

// Catálogo necessário pelas receitas (slugs estáveis bli_*)
export const RECIPE_SEED_BASE: SeedBase[] = [
  { id: 'bli_arroz',    name: 'Arroz',         category: 'Mercado', unit: 'g' },
  { id: 'bli_feijao',   name: 'Feijão',        category: 'Mercado', unit: 'g' },
  { id: 'bli_frango',   name: 'Frango',        category: 'Açougue', unit: 'g' },
  { id: 'bli_alho',     name: 'Alho',          category: 'Hortifruti', unit: 'dentes' },
  { id: 'bli_cebola',   name: 'Cebola',        category: 'Hortifruti', unit: 'un' },
  { id: 'bli_ovo',      name: 'Ovos',          category: 'Mercado', unit: 'un' },
  { id: 'bli_macarrao', name: 'Macarrão',      category: 'Mercado', unit: 'g' },
  { id: 'bli_oleo',     name: 'Óleo',          category: 'Mercado', unit: 'ml' },
  { id: 'bli_leite',    name: 'Leite',         category: 'Mercado', unit: 'ml' },
  { id: 'bli_farinha',  name: 'Farinha',       category: 'Mercado', unit: 'g' },
  { id: 'bli_sal',      name: 'Sal',           category: 'Mercado', unit: 'g' },
  { id: 'bli_creme',    name: 'Creme de leite', category: 'Mercado', unit: 'g' },
  { id: 'bli_tomate',   name: 'Molho de tomate', category: 'Mercado', unit: 'g' },
  { id: 'bli_banana',   name: 'Banana',        category: 'Hortifruti', unit: 'un' },
  { id: 'bli_alface',   name: 'Alface',        category: 'Hortifruti', unit: 'un' },
];

export const RECIPE_SEED: SeedRecipe[] = [
  { id: 'rec_arroz', name: 'Arroz branco', servings: 4,
    instructions: '1. Refogue alho no óleo. 2. Adicione arroz e água. 3. Cozinhe 15min.',
    ings: [
      { baseId: 'bli_arroz', qty: 300, unit: 'g' },
      { baseId: 'bli_alho',  qty: 2,   unit: 'dentes' },
      { baseId: 'bli_oleo',  qty: 30,  unit: 'ml' },
      { baseId: 'bli_sal',   qty: 5,   unit: 'g' },
    ] },
  { id: 'rec_feijao', name: 'Feijão', servings: 4,
    instructions: '1. Cozinhe o feijão na pressão. 2. Refogue alho e cebola. 3. Junte e tempere.',
    ings: [
      { baseId: 'bli_feijao', qty: 400, unit: 'g' },
      { baseId: 'bli_alho',   qty: 3,   unit: 'dentes' },
      { baseId: 'bli_cebola', qty: 1,   unit: 'un' },
      { baseId: 'bli_oleo',   qty: 20,  unit: 'ml' },
    ] },
  { id: 'rec_strogonoff', name: 'Strogonoff de frango', servings: 4,
    instructions: '1. Doure o frango. 2. Refogue cebola. 3. Junte molho e creme. 4. Cozinhe 10min.',
    ings: [
      { baseId: 'bli_frango', qty: 600, unit: 'g' },
      { baseId: 'bli_cebola', qty: 1,   unit: 'un' },
      { baseId: 'bli_creme',  qty: 300, unit: 'g' },
      { baseId: 'bli_tomate', qty: 200, unit: 'g' },
    ] },
  { id: 'rec_omelete', name: 'Omelete', servings: 1,
    instructions: '1. Bata os ovos com sal. 2. Frite em fogo médio. 3. Dobre ao meio.',
    ings: [
      { baseId: 'bli_ovo',  qty: 3,  unit: 'un' },
      { baseId: 'bli_oleo', qty: 10, unit: 'ml' },
      { baseId: 'bli_sal',  qty: 2,  unit: 'g' },
    ] },
  { id: 'rec_ovo_mexido', name: 'Ovos mexidos', servings: 1,
    instructions: '1. Bata os ovos. 2. Mexa em fogo baixo até firmar.',
    ings: [
      { baseId: 'bli_ovo',  qty: 2,  unit: 'un' },
      { baseId: 'bli_oleo', qty: 10, unit: 'ml' },
    ] },
  { id: 'rec_macarrao', name: 'Macarrão alho e óleo', servings: 2,
    instructions: '1. Cozinhe o macarrão. 2. Doure alho no óleo. 3. Misture.',
    ings: [
      { baseId: 'bli_macarrao', qty: 200, unit: 'g' },
      { baseId: 'bli_alho',     qty: 4,   unit: 'dentes' },
      { baseId: 'bli_oleo',     qty: 40,  unit: 'ml' },
    ] },
  { id: 'rec_frango_grelhado', name: 'Frango grelhado', servings: 2,
    instructions: '1. Tempere o frango com sal e alho. 2. Grelhe 6min cada lado.',
    ings: [
      { baseId: 'bli_frango', qty: 400, unit: 'g' },
      { baseId: 'bli_alho',   qty: 2,   unit: 'dentes' },
      { baseId: 'bli_sal',    qty: 5,   unit: 'g' },
    ] },
  { id: 'rec_panqueca', name: 'Panqueca', servings: 2,
    instructions: '1. Misture farinha, leite e ovo. 2. Frite finas dos dois lados.',
    ings: [
      { baseId: 'bli_farinha', qty: 200, unit: 'g' },
      { baseId: 'bli_leite',   qty: 300, unit: 'ml' },
      { baseId: 'bli_ovo',     qty: 2,   unit: 'un' },
    ] },
  { id: 'rec_vitamina', name: 'Vitamina de banana', servings: 1,
    instructions: '1. Bata banana com leite no liquidificador.',
    ings: [
      { baseId: 'bli_banana', qty: 2,   unit: 'un' },
      { baseId: 'bli_leite',  qty: 200, unit: 'ml' },
    ] },
  { id: 'rec_salada', name: 'Salada simples', servings: 2,
    instructions: '1. Lave e corte alface, tomate e cebola. 2. Tempere.',
    ings: [
      { baseId: 'bli_alface', qty: 1,  unit: 'un' },
      { baseId: 'bli_tomate', qty: 100, unit: 'g' },
      { baseId: 'bli_cebola', qty: 1,  unit: 'un' },
    ] },
];

export function seedRecipes(): { recipes: number; baseItems: number } {
  const now = Math.floor(Date.now() / 1000);
  let baseCount = 0, recipeCount = 0;

  const insBase = sqlite.prepare(
    `INSERT OR IGNORE INTO base_list_items (id,name,category,default_qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`);
  for (const b of RECIPE_SEED_BASE) {
    const r = insBase.run(b.id, b.name, b.category, 1, b.unit, now);
    baseCount += r.changes;
  }

  const insRecipe = sqlite.prepare(
    `INSERT OR IGNORE INTO recipes (id,name,servings,instructions,notes,created_at)
     VALUES (?,?,?,?,NULL,?)`);
  const insIng = sqlite.prepare(
    `INSERT OR IGNORE INTO recipe_ingredients (id,recipe_id,base_list_item_id,qty,unit,created_at)
     VALUES (?,?,?,?,?,?)`);
  for (const rec of RECIPE_SEED) {
    const r = insRecipe.run(rec.id, rec.name, rec.servings, rec.instructions, now);
    recipeCount += r.changes;
    rec.ings.forEach((ing, i) => {
      insIng.run(`${rec.id}_ing${i}`, rec.id, ing.baseId, ing.qty, ing.unit, now);
    });
  }

  return { recipes: recipeCount, baseItems: baseCount };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run test:run -- recipes-seed.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/recipes.ts src/__tests__/recipes-seed.test.ts
git commit -m "feat(recipes): seed data + idempotent seedRecipes"
```

---

## Task 6: Scripts de migração e seed

**Files:**
- Create: `scripts/migrate-recipes.ts`
- Create: `scripts/seed-recipes.ts`
- Modify: `package.json`

- [ ] **Step 1: Criar `scripts/migrate-recipes.ts`**

```ts
/* eslint-disable no-console */
import { sqlite } from '@/db/client';

function hasColumn(table: string, col: string): boolean {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some(r => r.name === col);
}

function main(): void {
  if (!hasColumn('base_list_items', 'unit')) {
    console.log('[migrate-recipes] adding base_list_items.unit');
    sqlite.exec('ALTER TABLE base_list_items ADD COLUMN unit text;');
  }
  if (!hasColumn('shopping_items', 'unit')) {
    console.log('[migrate-recipes] adding shopping_items.unit');
    sqlite.exec('ALTER TABLE shopping_items ADD COLUMN unit text;');
  }

  console.log('[migrate-recipes] creating recipes/recipe_ingredients (if not exist)');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS recipes (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      servings integer NOT NULL DEFAULT 1,
      instructions text NOT NULL,
      notes text,
      created_at integer NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id text PRIMARY KEY NOT NULL,
      recipe_id text NOT NULL REFERENCES recipes(id),
      base_list_item_id text NOT NULL REFERENCES base_list_items(id),
      qty real NOT NULL,
      unit text NOT NULL,
      created_at integer NOT NULL
    );
  `);

  console.log('[migrate-recipes] done.');
}

main();
```

- [ ] **Step 2: Criar `scripts/seed-recipes.ts`**

```ts
/* eslint-disable no-console */
import { seedRecipes } from '@/lib/recipes';

const res = seedRecipes();
console.log(`[seed-recipes] recipes inserted=${res.recipes} baseItems inserted=${res.baseItems}`);
```

- [ ] **Step 3: Adicionar scripts em `package.json`**

Na seção `scripts`, após `"migrate:budgets"`:

```json
    "migrate:recipes": "tsx scripts/migrate-recipes.ts",
    "seed:recipes": "tsx scripts/seed-recipes.ts",
```

- [ ] **Step 4: Rodar migração e seed no banco real**

Run: `npm run migrate:recipes`
Expected: logs de criação, "done.".

Run: `npm run seed:recipes`
Expected: `recipes inserted=10 baseItems inserted=15` (ou contagens >0 na 1ª vez).

Run novamente: `npm run seed:recipes`
Expected: `recipes inserted=0 baseItems inserted=0` (idempotente).

- [ ] **Step 5: Commit**

```bash
git add scripts/migrate-recipes.ts scripts/seed-recipes.ts package.json
git commit -m "chore(recipes): migration + seed scripts"
```

---

## Task 7: UI — página de listagem `/receitas`

**Files:**
- Create: `src/app/receitas/page.tsx`
- Create: `src/components/pages/receitas/RecipeList.tsx`

> UI não tem framework de teste (env node). Verificar manualmente via `npm run dev`. Seguir estilo de `src/components/pages/fluxo` (cards, vars CSS `--bg-1`, `--text-0`, `--line`).

- [ ] **Step 1: Olhar um componente de página existente**

Run: `cat src/app/fluxo/page.tsx` e um componente em `src/components/pages/fluxo` para copiar o padrão (client component, fetch via `/api`, layout de card).

- [ ] **Step 2: Criar `src/components/pages/receitas/RecipeList.tsx`**

Client component: `useEffect` faz `fetch('/api/recipes')`, guarda `Recipe[]` em estado, renderiza grid de cards (nome, `servings` porções) cada um link para `/receitas/${id}`. Botão "Nova receita" → `/receitas/new`. Seguir classes/vars do fluxo.

- [ ] **Step 3: Criar `src/app/receitas/page.tsx`**

```tsx
import RecipeList from '@/components/pages/receitas/RecipeList';

export default function ReceitasPage() {
  return <RecipeList />;
}
```

- [ ] **Step 4: Verificar manualmente**

Run: `npm run dev` e abrir `http://localhost:3000/receitas`.
Expected: grid com as ~10 receitas do seed.

- [ ] **Step 5: Commit**

```bash
git add src/app/receitas/page.tsx src/components/pages/receitas/RecipeList.tsx
git commit -m "feat(recipes): /receitas listing page"
```

---

## Task 8: UI — detalhe/edição + adicionar à lista

**Files:**
- Create: `src/app/receitas/[id]/page.tsx`
- Create: `src/components/pages/receitas/RecipeDetail.tsx`
- Create: `src/components/pages/receitas/RecipeForm.tsx`

- [ ] **Step 1: Criar `RecipeForm.tsx`**

Client component reutilizável (criar/editar): campos nome, porções, passos (textarea), e lista editável de ingredientes. Cada linha de ingrediente: select de `baseListItem` (carregado de `/api/shopping/base`) + qty (number) + unit (text). Botão "+ ingrediente". `onSubmit` → `POST /api/recipes` (novo) ou `PUT /api/recipes/[id]` (editar).

- [ ] **Step 2: Criar `RecipeDetail.tsx`**

Client component: `fetch('/api/recipes/[id]')`, mostra receita + ingredientes + passos. Bloco "Adicionar à lista": input number `targetServings` (default = `recipe.servings`) + botão. Ao clicar:

```tsx
const res = await fetch(`/api/recipes/${id}/to-list`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ targetServings }),
});
const s = await res.json();
showToast(`${s.added} adicionados, ${s.merged} somados na lista`, 'success');
```
(import `showToast` de `@/lib/toast`.) Botões Editar (mostra `RecipeForm`) e Excluir (`DELETE` → volta a `/receitas`).

- [ ] **Step 3: Criar `src/app/receitas/[id]/page.tsx`**

```tsx
import RecipeDetail from '@/components/pages/receitas/RecipeDetail';

export default function ReceitaPage({ params }: { params: { id: string } }) {
  return <RecipeDetail id={params.id} />;
}
```

(Para `/receitas/new`: o `RecipeDetail` detecta `id === 'new'` e renderiza `RecipeForm` em modo criação, ou criar `src/app/receitas/new/page.tsx` dedicado que renderiza `RecipeForm`.)

- [ ] **Step 4: Verificar manualmente o fluxo completo**

Run: `npm run dev`.
- Abrir uma receita do seed → "Adicionar à lista" com porções diferentes → toast aparece.
- Abrir `/lista` → confirmar ingredientes adicionados com qty escalada e unit.
- Criar receita nova, editar, excluir.

- [ ] **Step 5: Commit**

```bash
git add src/app/receitas src/components/pages/receitas
git commit -m "feat(recipes): recipe detail/edit + add-to-list UI"
```

---

## Task 9: Navegação

**Files:**
- Modify: componente de nav (localizar)

- [ ] **Step 1: Localizar a navegação**

Run: `grep -rn "/fluxo\|/lista" src/components src/app --include=*.tsx | grep -i "href\|link"`
Identificar o componente que lista os links de navegação (provável em `src/components` ou `src/app/layout.tsx`).

- [ ] **Step 2: Adicionar link `/receitas`**

Acrescentar entrada "Receitas" (ícone 🍳 ou similar) apontando para `/receitas`, junto de Lista/Fluxo, seguindo o formato exato das entradas existentes.

- [ ] **Step 3: Verificar manualmente**

Run: `npm run dev` → link "Receitas" aparece e navega.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(recipes): add Receitas to navigation"
```

---

## Task 10: Verificação final

- [ ] **Step 1: Rodar toda a suíte**

Run: `npm run test:run`
Expected: todos os testes passam (incluindo `recipes*.test.ts` e os já existentes).

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: build OK, rotas `/receitas` e `/api/recipes*` listadas.

- [ ] **Step 4: Smoke manual end-to-end**

Seguir o checklist da Task 8 Step 4 uma última vez no banco real já migrado/semeado.

---

## Notas de design (do spec)

- **Sem conversão de unidade** (YAGNI): mesma unit soma, unit diferente vira linha separada.
- **Dedupe por `baseListItemId` + `unit`**, não por nome (FK é mais robusto).
- **`qty` real** em `recipe_ingredients`; ao injetar na lista, SQLite armazena reais na coluna `qty` (affinity INTEGER tolera) — não migrar tipo de `qty`.
- **Escopo adiado** (specs próprios): planejador semanal, triagem de gosto/sugestões, acervo grande/import, how-tos de técnicas, fotos.
```
