import { NextResponse } from 'next/server';
import { addRecipeToList } from '@/lib/recipes';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  let targetServings: number | undefined;
  try {
    const body = await req.json();
    targetServings = body?.targetServings;
  } catch { /* corpo vazio: usa porção base */ }

  try {
    const result = addRecipeToList(params.id, targetServings);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}
