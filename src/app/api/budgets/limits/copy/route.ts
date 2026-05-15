import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetLimits } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const MONTH_KEY = /^\d{4}-\d{2}$/;

export async function POST(request: Request): Promise<Response> {
  let body: { fromMonthKey?: unknown; toMonthKey?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }
  const from = typeof body.fromMonthKey === 'string' ? body.fromMonthKey : '';
  const to   = typeof body.toMonthKey   === 'string' ? body.toMonthKey   : '';
  if (!MONTH_KEY.test(from) || !MONTH_KEY.test(to)) {
    return NextResponse.json({ error: 'monthKey must be YYYY-MM' }, { status: 400 });
  }

  const source = db.select().from(budgetLimits).where(eq(budgetLimits.monthKey, from)).all();
  const existingTo = db.select().from(budgetLimits).where(eq(budgetLimits.monthKey, to)).all();
  const occupied = new Set(existingTo.map(r => r.categoryId));

  let copied  = 0;
  let skipped = 0;
  const now = Math.floor(Date.now() / 1000);
  for (const row of source) {
    if (occupied.has(row.categoryId)) { skipped++; continue; }
    db.insert(budgetLimits).values({
      id: randomUUID(),
      categoryId: row.categoryId,
      monthKey: to,
      amount: row.amount,
      createdAt: now,
    }).run();
    copied++;
  }

  return NextResponse.json({ copied, skipped });
}
