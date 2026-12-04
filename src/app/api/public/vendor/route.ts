import { NextRequest, NextResponse } from 'next/server';
import { vendorAnswer, vendorView } from '@/lib/outsource';

/** 아웃소싱 업체 담당자 화면. 링크의 토큰으로만 들어온다. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const v = vendorView(new URL(req.url).searchParams.get('token') ?? '');
  if (!v) return NextResponse.json({ error: '링크가 올바르지 않습니다' }, { status: 404 });
  return NextResponse.json(v);
}
export async function POST(req: NextRequest): Promise<NextResponse> {
  const b = await req.json() as { token?: string; id?: number; confirmed?: number; reply?: string | null };
  const r = vendorAnswer(String(b.token ?? ''), Number(b.id), Number(b.confirmed), b.reply ?? null);
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
