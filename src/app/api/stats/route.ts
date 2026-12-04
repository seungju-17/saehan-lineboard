import { NextRequest, NextResponse } from 'next/server';
import { getStats } from '@/lib/stats';
import { todaySeoul } from '@/lib/shift';
import { SCORE_RULE } from '@/lib/rules';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const p = new URL(req.url).searchParams;
  const factory = Number(p.get('factory') ?? 2);
  const date = p.get('date') ?? todaySeoul();
  const days = Math.min(365, Math.max(30, Number(p.get('days') ?? SCORE_RULE.days)));
  if (!(factory === 1 || factory === 2)) return NextResponse.json({ error: 'factory' }, { status: 400 });
  return NextResponse.json(getStats(date, factory, days));
}
