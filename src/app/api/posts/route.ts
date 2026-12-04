import { NextRequest, NextResponse } from 'next/server';
import { COOKIE, parseSession } from '@/lib/auth';
import { CAN } from '@/lib/rules';
import { hardLines, setHard } from '@/lib/repo';

/** 어려운 라인 지정. GET 목록, PATCH { id, hard } (팀장·담당자) */
export async function GET(): Promise<NextResponse> { return NextResponse.json(hardLines()); }
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const s = parseSession(req.cookies.get(COOKIE)?.value);
  if (!CAN.manage(s?.role)) return NextResponse.json({ error: '팀장·담당자만 바꿀 수 있습니다' }, { status: 403 });
  const b = await req.json() as { id?: number; hard?: boolean };
  return setHard(Number(b.id), !!b.hard) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: '라인을 찾을 수 없습니다' }, { status: 404 });
}
