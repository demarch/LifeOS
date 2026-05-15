import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { budgetCategories } from '@/db/schema';
import { asc } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const KIND_VALUES = ['expense', 'income'] as const;
type Kind = (typeof KIND_VALUES)[number];

export async function GET(): Promise<Response> {
  const rows = db
    .select()
    .from(budgetCategories)
    .orderBy(asc(budgetCategories.sortOrder), asc(budgetCategories.name))
    .all();
  return NextResponse.json(rows);
}

export async function POST(request: Request): Promise<Response> {
  let body: {
    name?:      unknown;
    kind?:      unknown;
    color?:     unknown;
    icon?:      unknown;
    carryover?: unknown;
    sortOrder?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  const kind = body.kind as Kind;
  if (!KIND_VALUES.includes(kind)) {
    return NextResponse.json({ error: 'kind must be expense|income' }, { status: 400 });
  }

  const color = typeof body.color === 'string' ? body.color : '';
  if (!HEX_COLOR.test(color)) {
    return NextResponse.json({ error: 'color must be #rrggbb' }, { status: 400 });
  }

  const icon = typeof body.icon === 'string' ? body.icon.trim() : '';
  if (!icon) return NextResponse.json({ error: 'icon required' }, { status: 400 });

  const carryover = body.carryover === 1 || body.carryover === true ? 1 : 0;
  const sortOrder = typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
    ? Math.trunc(body.sortOrder)
    : 0;

  const id  = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  try {
    db.insert(budgetCategories).values({
      id,
      name,
      kind,
      color,
      icon,
      carryover,
      sortOrder,
      isArchived: 0,
      createdAt: now,
    }).run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/UNIQUE/i.test(msg)) {
      return NextResponse.json({ error: 'Nome já existe' }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({
    id, name, kind, color, icon, carryover, sortOrder, isArchived: 0, createdAt: now,
  }, { status: 201 });
}
