import { crewView, moveCrew, splitRange, takeCrew } from './crew';
import { cancelVendorRequest, createVendorRequest, updateVendor, type VendorGender } from './outsource';
import type { Shift } from './shift';

/** 인원 과부족 화면의 동작(서버 라우트와 체험판이 같이 쓴다): 아웃소싱 요청·취소·업체, 공장별 인원 나누기(split)·옮기기(move)·데려오기(take) */
export { crewView };
export type StaffingBody = { action: 'request' | 'cancel' | 'vendor' | 'split' | 'move' | 'take'; id?: number; vendorId?: number; date?: string; shift?: Shift; factoryId?: number | null; gender?: VendorGender; count?: number; note?: string | null; name?: string; contact?: string | null; from?: string; to?: string; mode?: 'fill' | 'redo'; personId?: number; fromFactory?: number };
export function staffingAction(b: StaffingBody, by?: string): { ok: boolean; message: string; [k: string]: unknown } {
  if (b.action === 'request') return createVendorRequest({ vendorId: Number(b.vendorId), date: String(b.date), shift: b.shift as Shift, factoryId: Number(b.factoryId), gender: b.gender as VendorGender, count: Number(b.count), note: b.note ?? null, by });
  if (b.action === 'cancel') return cancelVendorRequest(Number(b.id));
  if (b.action === 'vendor') return updateVendor(Number(b.id), { name: b.name, contact: b.contact });
  if (b.action === 'split') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(b.to ?? '')) return { ok: false, message: 'from, to' };
    const r = splitRange(b.from!, b.to!, b.mode === 'redo' ? 'redo' : 'fill');
    const short = r.short.length ? ` 그래도 모자라는 교대 ${r.short.length}곳은 아웃소싱을 요청해 주세요.` : '';
    return { ok: true, ...r, message: r.slots ? `교대 ${r.slots}개의 인원을 공장별로 나눴습니다. 다른 공장으로 옮긴 사람 ${r.moved}명, 임시 인원 ${r.temps}명.${short}` : '나눌 교대가 없습니다. 생산 계획을 먼저 올려 주세요.' };
  }
  if (b.action === 'move') return moveCrew(String(b.date), b.shift as Shift, Number(b.personId), b.factoryId ? Number(b.factoryId) : null);
  if (b.action === 'take') return takeCrew(String(b.date), b.shift as Shift, Number(b.fromFactory), Number(b.factoryId), Number(b.count));
  return { ok: false, message: 'action' };
}

