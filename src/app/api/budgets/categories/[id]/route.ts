import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetCategories, cashFlowEntries } from '@/db/schema';
import { eq, sql } from 'drizzle-orm';

interface Ctx { params: { id: string } }

const HEX_COLOR  = /^#[0-9a-f]{6}$/i;
const KIND_VALUES = ['expense', 'income'] as const;

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  const existing = db
    .select()
    .from(budgetCategories)
    .where(eq(budgetCategories.id, params.id))
    .get();
  if (!existing) return NextResponse.json({ error: 'not found' }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const patch: Partial<typeof budgetCategories.$inferInsert> = {};

  if ('name' in body) {
    const v = typeof body.name === 'string' ? body.name.trim() : '';
    if (!v) return NextResponse.json({ error: 'name required' }, { status: 400 });
    patch.name = v;
  }
  if ('kind' in body) {
    if (!KIND_VALUES.includes(body.kind as 'expense' | 'income')) {
      return NextResponse.json({ error: 'kind must be expense|income' }, { status: 400 });
    }
    patch.kind = body.kind as 'expense' | 'income';
  }
  if ('color' in body) {
    if (typeof body.color !== 'string' || !HEX_COLOR.test(body.color)) {
      return NextResponse.json({ error: 'color must be #rrggbb' }, { status: 400 });
    }
    patch.color = body.color;
  }
  if ('icon' in body) {
    const v = typeof body.icon === 'string' ? body.icon.trim() : '';
    if (!v) return NextResponse.json({ error: 'icon required' }, { status: 400 });
    patch.icon = v;
  }
  if ('carryover' in body) patch.carryover  = body.carryover  === 1 || body.carryover  === true ? 1 : 0;
  if ('isArchived' in body) patch.isArchived = body.isArchived === 1 || body.isArchived === true ? 1 : 0;
  if ('sortOrder' in body && typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
    patch.sortOrder = Math.trunc(body.sortOrder);
  }

  try {
    db.update(budgetCategories).set(patch).where(eq(budgetCategories.id, params.id)).run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/UNIQUE/i.test(msg)) return NextResponse.json({ error: 'Nome já existe' }, { status: 400 });
    throw err;
  }

  const updated = db.select().from(budgetCategories).where(eq(budgetCategories.id, params.id)).get();
  return NextResponse.json(updated);
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  const existing = db
    .select()
    .from(budgetCategories)
    .where(eq(budgetCategories.id, params.id))
    .get();
  if (!existing) return NextResponse.json({ error: 'not found' }, { status: 404 });

  const refRow = db
    .select({ c: sql<number>`count(*)` })
    .from(cashFlowEntries)
    .where(eq(cashFlowEntries.categoryId, params.id))
    .get();
  const refs = refRow?.c ?? 0;
  if (refs > 0) {
    return NextResponse.json(
      { error: `${refs} lançamento(s) em uso`, refs },
      { status: 409 },
    );
  }

  db.delete(budgetCategories).where(eq(budgetCategories.id, params.id)).run();
  return NextResponse.json({ ok: true });
}
