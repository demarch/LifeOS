import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { db } from '@/db/client';
import { recipes, recipeIngredients } from '@/db/schema';

export async function GET() {
  return NextResponse.json(db.select().from(recipes).all());
}

export async function POST(req: Request) {
  const body = await req.json();
  const now = Math.floor(Date.now() / 1000);
  const id = randomUUID();
  db.insert(recipes).values({
    id, name: body.name, servings: body.servings ?? 1,
    instructions: body.instructions ?? '', notes: body.notes ?? null, createdAt: now,
  }).run();
  for (const ing of body.ingredients ?? []) {
    db.insert(recipeIngredients).values({
      id: randomUUID(), recipeId: id,
      baseListItemId: ing.baseListItemId, qty: ing.qty, unit: ing.unit, createdAt: now,
    }).run();
  }
  return NextResponse.json({ id }, { status: 201 });
}
