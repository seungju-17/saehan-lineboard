import { NextRequest, NextResponse } from 'next/server';
import { COOKIE, parseSession } from '@/lib/auth';
import { CAN } from '@/lib/rules';
import { staffingWeek } from '@/lib/staffing';
import { crewView, staffingAction, type StaffingBody } from '@/lib/staffing-actions';
import { todaySeoul, type Shift } from '@/lib/shift';

/** 인원 과부족(주 단위), 공장별 인원 나누기, 아웃소싱 요청. 바꾸는 것은 팀장·담당자(관리자)만.
 *  GET ?date= → 주 격자, GET ?crew=날짜&shift= → 그 교대에 누가 어느 공장으로 가는지 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const sp = new URL(req.url).searchParams;
  const crew = sp.get('crew');
  if (crew) {
    const shift = sp.get('shift') as Shift;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(crew) || (shift !== '주간' && shift !== '야간')) return NextResponse.json({ error: 'crew=YYYY-MM-DD, shift' }, { status: 400 });
    return NextResponse.json(crewView(crew, shift));
  }
  const date = sp.get('date') ?? todaySeoul();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'date' }, { status: 400 });
  return NextResponse.json(staffingWeek(date));
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const s = parseSession(req.cookies.get(COOKIE)?.value);
  if (!CAN.manage(s?.role)) return NextResponse.json({ error: '팀장·담당자만 할 수 있습니다' }, { status: 403 });
  const r = staffingAction(await req.json() as StaffingBody, s?.name);
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
