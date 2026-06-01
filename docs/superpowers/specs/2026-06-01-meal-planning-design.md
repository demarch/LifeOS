# Planejamento Alimentar — MVP: Receitas + Gerar Lista

**Data:** 2026-06-01
**Status:** Design aprovado, aguardando plano de implementação
**Escopo:** Primeira fatia vertical. Os outros 4 subsistemas (planejador semanal,
triagem de gosto, acervo grande/import, how-tos de técnicas) ficam **fora** deste
spec — cada um terá seu próprio ciclo spec → plano → implementação.

## Objetivo

Permitir criar/editar receitas com ingredientes estruturados e, com um clique,
injetar os ingredientes na lista de compras ativa já existente — escalando pela
quantidade de porções desejada.

## Contexto do codebase

A lista de compras **já existe** (`src/app/api/shopping/*`, rota `/lista`):

- `baseListItems` — catálogo de itens (`name`, `category`, `defaultQty`).
- `shoppingItems` — lista ativa (`name`, `category`, `qty`, `isRecurring`,
  `isChecked`, `baseListItemId` → catálogo).
- `shoppingSessions` / `shoppingSessionItems` — histórico de compras.

Padrões estabelecidos a seguir:

- Drizzle + better-sqlite3 **síncrono** (`db.select().from(x).all()`, `.run()`).
- Route handlers Next 14 (`export async function GET/POST`).
- IDs via `randomUUID()`; timestamps em **segundos unix** (`Math.floor(Date.now()/1000)`).
- Dedupe atual do `from-base` usa chave `name|category`; **aqui usaremos o FK
  `baseListItemId`**, que é mais robusto agora que existe.
- Migração via script dedicado em `scripts/` (modelo: `scripts/migrate-budgets.ts`,
  comando em `package.json`).
- Toast de feedback (`src/lib/toast.ts`), igual ao fluxo de budgets.

## Decisões tomadas

| Tema | Decisão |
|------|---------|
| Ingrediente ↔ lista | **Vinculado ao catálogo** (`baseListItemId`), desduplica por item. |
| Onde mora a unidade | **Coluna `unit` nas tabelas existentes** (migração). |
| Seed | **Sim, ~10 receitas BR** no MVP. |
| Escala por porção | **Incluída** (input "cozinhar para N pessoas"). |
| Conversão de unidade | **Fora (YAGNI).** Agrupa por item; unidades diferentes = linhas separadas. |

## Modelo de dados

### Migração em tabelas existentes (`scripts/migrate-recipes.ts`)

- `baseListItems` + `unit TEXT` (nullable; default conceitual `"un"`).
- `shoppingItems` + `unit TEXT` (nullable).

A migração deve ser idempotente (checar se a coluna já existe antes do `ALTER`).
Código existente do shopping continua funcionando com `unit` nulo.

### Tabelas novas (`src/db/schema.ts`)

```ts
export const recipes = sqliteTable('recipes', {
  id:           text('id').primaryKey(),
  name:         text('name').notNull(),
  servings:     integer('servings').notNull().default(1),
  instructions: text('instructions').notNull(),   // passos (texto/markdown)
  notes:        text('notes'),                     // opcional
  createdAt:    integer('created_at').notNull(),
});

export const recipeIngredients = sqliteTable('recipe_ingredients', {
  id:             text('id').primaryKey(),
  recipeId:       text('recipe_id').notNull().references(() => recipes.id),
  baseListItemId: text('base_list_item_id').notNull().references(() => baseListItems.id),
  qty:            real('qty').notNull(),           // real: 200g, 0.5 xícara
  unit:           text('unit').notNull(),
  createdAt:      integer('created_at').notNull(),
});
```

Ingrediente **sempre** referencia um `baseListItem`. Se o usuário digitar um item
que não existe no catálogo, cria-se o `baseListItem` antes de vincular (mesmo
princípio do fluxo de lista atual).

## API (route handlers)

```
/api/recipes              GET  → lista receitas
                          POST → cria receita (+ ingredientes)
/api/recipes/[id]         GET  → receita + ingredientes
                          PUT  → atualiza receita + ingredientes
                          DELETE
/api/recipes/[id]/to-list POST → injeta ingredientes na lista ativa
                                 body: { targetServings?: number }
```

## Fluxo `to-list` (coração da feature)

1. Carrega receita + ingredientes.
2. Fator de escala = `targetServings / recipe.servings` (default `targetServings =
   recipe.servings`, fator `1`).
3. Carrega `shoppingItems` ativos.
4. Para cada ingrediente (com `qty * fator`):
   - Procura `shoppingItem` ativo com **mesmo `baseListItemId`**.
     - Existe **e** mesma `unit` → **soma** `qty`.
     - Existe **e** `unit` diferente → cria **nova linha**.
     - Não existe → cria novo `shoppingItem` (com `name`, `category` herdados do
       `baseListItem`, `qty`, `unit`, `baseListItemId`, `isRecurring=0`, `isChecked=0`).
5. Retorna resumo (`added`, `merged`) para o toast.

**Não** há conversão de unidade. 200g + 1un permanecem duas linhas sob o mesmo item.

## UI

- **`/receitas`** — grid de cards (nome, porções, nº de ingredientes), busca por nome.
- **`/receitas/[id]`** — visualizar receita; editar ingredientes (item do catálogo +
  qty + unit) e passos; input "porções" + botão **"Adicionar à lista"** que chama
  `to-list` e dispara toast (ex.: "3 itens adicionados, 2 somados").
- **Nav** — novo item junto de `lista` / `fluxo`.

Seguir os componentes/atoms existentes em `src/components`.

## Seed (`scripts/seed-recipes.ts`)

- ~10 receitas brasileiras comuns (ex.: Arroz, Feijão, Strogonoff de frango,
  Panqueca, Omelete, Macarrão alho e óleo, Frango grelhado, Salada, Vitamina,
  Ovo mexido).
- **Dependência crítica:** cada receita referencia `baseListItems`. O seed deve
  **garantir** que os itens de catálogo referenciados existam (inserir os que
  faltam, com `unit`) **antes** de criar os `recipeIngredients`.
- Idempotente: rodar duas vezes não duplica.
- Comando em `package.json` (modelo `migrate:budgets`): `seed:recipes`.

## Testes (vitest)

- `to-list`: soma quando mesma `unit`; cria linha separada quando `unit` difere;
  escala `qty` pelo fator de porção; dedupe por `baseListItemId` (não por nome).
- `to-list`: cria `baseListItem` quando ingrediente novo não existe no catálogo.
- Seed: idempotente; garante catálogo antes de linkar ingredientes.
- Migração: idempotente (não falha se `unit` já existe).

## Fora de escopo (specs futuros)

1. Planejador semanal (calendário de refeições → lista consolidada da semana).
2. Triagem de gosto/preferências → motor de sugestões.
3. Acervo grande / import de receitas (fonte externa/JSON).
4. How-tos de técnicas culinárias.
5. Fotos de receitas.
6. Conversão de unidades.
