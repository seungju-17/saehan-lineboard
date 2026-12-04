import { NextRequest, NextResponse } from 'next/server';
import { importRoster, type RosterRow } from '@/lib/roster-import';

/** 직원 명단 가져오기. 브라우저에서 「직원 신상 관리」 시트를 읽어 보낸다. apply가 false면 미리 보기만. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const body = await req.json() as { rows?: RosterRow[]; apply?: boolean };
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) return NextResponse.json({ error: '가져올 사람이 없습니다' }, { status: 400 });
  if (rows.length > 2000) return NextResponse.json({ error: '한 번에 2천 명까지 가져올 수 있습니다' }, { status: 400 });
  return NextResponse.json(importRoster(rows, body.apply === true));
}
