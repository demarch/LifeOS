import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetLimits, budgetCategories } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const MONTH_KEY = /^\d{4}-\d{2}$/;

export async function GET(request: Request): Promise<Response> {
  const monthKey = new URL(request.url).searchParams.get('monthKey') ?? '';
  if (!MONTH_KEY.test(monthKey)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }
  const rows = db
    .select()
    .from(budgetLimits)
    .where(eq(budgetLimits.monthKey, monthKey))
    .all();
  return NextResponse.json(rows);
}

export async function POST(request: Request): Promise<Response> {
  let body: { categoryId?: unknown; monthKey?: unknown; amount?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const categoryId = typeof body.categoryId === 'string' ? body.categoryId : '';
  const monthKey   = typeof body.monthKey   === 'string' ? body.monthKey   : '';
  const amount     = typeof body.amount === 'number' && Number.isFinite(body.amount) ? body.amount : NaN;

  if (!categoryId) return NextResponse.json({ error: 'categoryId required' }, { status: 400 });
  if (!MONTH_KEY.test(monthKey)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ error: 'amount must be ≥ 0' }, { status: 400 });
  }

  const cat = db.select().from(budgetCategories).where(eq(budgetCategories.id, categoryId)).get();
  if (!cat) return NextResponse.json({ error: 'categoryId unknown' }, { status: 400 });

  const existing = db
    .select()
    .from(budgetLimits)
    .where(and(eq(budgetLimits.categoryId, categoryId), eq(budgetLimits.monthKey, monthKey)))
    .get();

  if (existing) {
    db.update(budgetLimits).set({ amount }).where(eq(budgetLimits.id, existing.id)).run();
    return NextResponse.json({ ...existing, amount });
  }

  const id  = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  db.insert(budgetLimits).values({ id, categoryId, monthKey, amount, createdAt: now }).run();
  return NextResponse.json({ id, categoryId, monthKey, amount, createdAt: now }, { status: 201 });
}
