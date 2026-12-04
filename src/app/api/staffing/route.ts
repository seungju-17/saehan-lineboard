import { NextRequest, NextResponse } from 'next/server';
import { COOKIE, parseSession } from '@/lib/auth';
import { CAN } from '@/lib/rules';
import { staffingWeek } from '@/lib/staffing';
import { cancelVendorRequest, createVendorRequest, updateVendor, type VendorGender } from '@/lib/outsource';
import { todaySeoul, type Shift } from '@/lib/shift';

/** 인원 과부족(주 단위)과 아웃소싱 요청. 팀장·담당자(관리자)만 바꿀 수 있다. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const date = new URL(req.url).searchParams.get('date') ?? todaySeoul();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'date' }, { status: 400 });
  return NextResponse.json(staffingWeek(date));
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const s = parseSession(req.cookies.get(COOKIE)?.value);
  if (!CAN.manage(s?.role)) return NextResponse.json({ error: '팀장·담당자만 할 수 있습니다' }, { status: 403 });
  const b = await req.json() as { action: 'request' | 'cancel' | 'vendor'; id?: number; vendorId?: number; date?: string; shift?: Shift; factoryId?: number; gender?: VendorGender; count?: number; note?: string | null; name?: string; contact?: string | null };
  let r: { ok: boolean; message: string };
  if (b.action === 'request') r = createVendorRequest({ vendorId: Number(b.vendorId), date: String(b.date), shift: b.shift as Shift, factoryId: Number(b.factoryId), gender: b.gender as VendorGender, count: Number(b.count), note: b.note ?? null, by: s?.name });
  else if (b.action === 'cancel') r = cancelVendorRequest(Number(b.id));
  else if (b.action === 'vendor') r = updateVendor(Number(b.id), { name: b.name, contact: b.contact });
  else return NextResponse.json({ error: 'action' }, { status: 400 });
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
