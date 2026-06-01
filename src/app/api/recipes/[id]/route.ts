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
    name: body.name, servings: body.servings ?? 1,
    instructions: body.instructions ?? '', notes: body.notes ?? null,
  }).where(eq(recipes.id, params.id)).run();
  db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, params.id)).run();
  for (const ing of body.ingredients ?? []) {
    db.insert(recipeIngredients).values({
      id: randomUUID(), recipeId: params.id,
      baseListItemId: ing.baseListItemId, qty: ing.qty, unit: ing.unit, createdAt: now,
    }).run();
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, params.id)).run();
  db.delete(recipes).where(eq(recipes.id, params.id)).run();
  return NextResponse.json({ ok: true });
}
