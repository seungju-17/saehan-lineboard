import crypto from 'node:crypto';
import { getDb, type DB } from './db';
import { addDays, todaySeoul, type Shift } from './shift';

/** 아웃소싱(일용직) 업체와 인원 요청.
 *  관리자(차장)가 날짜·교대·공장·성별·인원을 정해 업체에 요청하고, 업체 담당자는 받은 링크(/v/토큰)에서 보낼 인원을 확정한다.
 *  근무 일주일 전까지 확정되도록 마감일(근무일 - 7일)을 함께 보여 준다. */
export const VENDOR_DEADLINE_DAYS = 7;
export const VENDOR_GENDERS = ['여', '남', '무관'] as const;
export type VendorGender = typeof VENDOR_GENDERS[number];
export type Vendor = { id: number; name: string; contact: string | null; token: string; active: number };
export type VendorRequest = {
  id: number; vendor_id: number; vendor: string; date: string; shift: Shift; factory_id: number; factory: string; gender: VendorGender; count: number;
  confirmed: number | null; status: '요청' | '확정' | '취소'; note: string | null; reply: string | null; created_at: string; answered_at: string | null;
  deadline: string; due: '여유' | '임박' | '지남' | null;
};

const DEFAULT_VENDORS = ['아웃소싱 1', '아웃소싱 2', '아웃소싱 3'];

/** 업체 목록. 처음이면 이름만 정한 업체 3곳을 만들어 둔다(설정하지 않은 회사 이름은 관리자가 바꾼다). */
export function listVendors(db: DB = getDb()): Vendor[] {
  const n = (db.prepare('SELECT COUNT(*) c FROM vendors').get() as { c: number }).c;
  if (n === 0) {
    const ins = db.prepare('INSERT INTO vendors (name, token, sort) VALUES (?,?,?)');
    DEFAULT_VENDORS.forEach((name, i) => ins.run(name, crypto.randomBytes(12).toString('hex'), i + 1));
  }
  return db.prepare('SELECT id, name, contact, token, active FROM vendors ORDER BY sort, id').all() as Vendor[];
}

export function updateVendor(id: number, v: { name?: string; contact?: string | null; active?: number }, db: DB = getDb()): { ok: boolean; message: string } {
  const cur = db.prepare('SELECT id FROM vendors WHERE id=?').get(id);
  if (!cur) return { ok: false, message: '업체를 찾을 수 없습니다' };
  if (v.name !== undefined) { const name = v.name.trim(); if (!name) return { ok: false, message: '업체 이름을 적어 주세요' }; db.prepare('UPDATE vendors SET name=? WHERE id=?').run(name.slice(0, 40), id); }
  if (v.contact !== undefined) db.prepare('UPDATE vendors SET contact=? WHERE id=?').run(v.contact && v.contact.trim() ? v.contact.trim().slice(0, 60) : null, id);
  if (v.active !== undefined) db.prepare('UPDATE vendors SET active=? WHERE id=?').run(v.active ? 1 : 0, id);
  return { ok: true, message: '저장했습니다' };
}

/** 마감 상태: 확정 안 된 요청만. 마감일(근무일-7) 지났으면 지남, 2일 안이면 임박. */
export function dueOf(date: string, status: string, today: string = todaySeoul()): VendorRequest['due'] {
  if (status !== '요청') return null;
  const deadline = addDays(date, -VENDOR_DEADLINE_DAYS);
  if (today > deadline) return '지남';
  if (today >= addDays(deadline, -2)) return '임박';
  return '여유';
}

const SELECT = `SELECT r.id, r.vendor_id, v.name AS vendor, r.date, r.shift, r.factory_id, f.name AS factory, r.gender, r.count, r.confirmed, r.status, r.note, r.reply, r.created_at, r.answered_at
  FROM vendor_requests r JOIN vendors v ON v.id=r.vendor_id JOIN factories f ON f.id=r.factory_id`;
const withDue = (rows: Omit<VendorRequest, 'deadline' | 'due'>[], today: string): VendorRequest[] => rows.map((r) => ({ ...r, deadline: addDays(r.date, -VENDOR_DEADLINE_DAYS), due: dueOf(r.date, r.status, today) }));

export function vendorRequests(from: string, to: string, db: DB = getDb(), today: string = todaySeoul()): VendorRequest[] {
  return withDue(db.prepare(`${SELECT} WHERE r.date BETWEEN ? AND ? ORDER BY r.date, r.shift, r.factory_id, r.id`).all(from, to) as Omit<VendorRequest, 'deadline' | 'due'>[], today);
}

export function createVendorRequest(i: { vendorId: number; date: string; shift: Shift; factoryId: number; gender: VendorGender; count: number; note?: string | null; by?: string }, db: DB = getDb(), today: string = todaySeoul()): { ok: boolean; message: string; id?: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) return { ok: false, message: '날짜가 올바르지 않습니다' };
  if (i.date < today) return { ok: false, message: '지난 날짜에는 요청할 수 없습니다' };
  if (i.shift !== '주간' && i.shift !== '야간') return { ok: false, message: '교대가 올바르지 않습니다' };
  if (!VENDOR_GENDERS.includes(i.gender)) return { ok: false, message: '성별을 골라 주세요' };
  const count = Math.floor(Number(i.count));
  if (!(count >= 1 && count <= 50)) return { ok: false, message: '인원은 1~50명으로 적어 주세요' };
  const v = db.prepare('SELECT id FROM vendors WHERE id=? AND active=1').get(i.vendorId);
  if (!v) return { ok: false, message: '업체를 골라 주세요' };
  if (!db.prepare('SELECT id FROM factories WHERE id=?').get(i.factoryId)) return { ok: false, message: '공장을 찾을 수 없습니다' };
  const r = db.prepare('INSERT INTO vendor_requests (vendor_id, date, shift, factory_id, gender, count, note, created_by) VALUES (?,?,?,?,?,?,?,?)')
    .run(i.vendorId, i.date, i.shift, i.factoryId, i.gender, count, i.note && i.note.trim() ? i.note.trim().slice(0, 100) : null, i.by ?? null);
  return { ok: true, message: '업체에 요청했습니다. 업체 담당자가 링크에서 확정하면 여기 표시됩니다.', id: Number(r.lastInsertRowid) };
}

export function cancelVendorRequest(id: number, db: DB = getDb()): { ok: boolean; message: string } {
  const r = db.prepare("UPDATE vendor_requests SET status='취소', answered_at=COALESCE(answered_at, datetime('now','localtime')) WHERE id=? AND status<>'취소'").run(id);
  return r.changes ? { ok: true, message: '요청을 취소했습니다' } : { ok: false, message: '이미 취소된 요청입니다' };
}

/** 업체 담당자 화면 데이터: 지난 7일부터 앞으로의 요청 */
export function vendorView(token: string, db: DB = getDb(), today: string = todaySeoul()): { vendor: { id: number; name: string }; today: string; requests: VendorRequest[] } | null {
  const v = db.prepare('SELECT id, name FROM vendors WHERE token=? AND active=1').get(token) as { id: number; name: string } | undefined;
  if (!v) return null;
  const rows = db.prepare(`${SELECT} WHERE r.vendor_id=? AND r.date>=? ORDER BY r.date, r.shift, r.id`).all(v.id, addDays(today, -7)) as Omit<VendorRequest, 'deadline' | 'due'>[];
  return { vendor: v, today, requests: withDue(rows, today) };
}

/** 업체가 보낼 인원을 확정한다. 0명이면 못 보낸다는 뜻으로 취소 처리하고 사유를 남긴다. 확정 뒤에도 근무일 전이면 고칠 수 있다. */
export function vendorAnswer(token: string, id: number, confirmed: number, reply: string | null, db: DB = getDb(), today: string = todaySeoul()): { ok: boolean; message: string } {
  const v = db.prepare('SELECT id FROM vendors WHERE token=? AND active=1').get(token) as { id: number } | undefined;
  if (!v) return { ok: false, message: '링크가 올바르지 않습니다' };
  const r = db.prepare('SELECT id, date, count, status FROM vendor_requests WHERE id=? AND vendor_id=?').get(id, v.id) as { id: number; date: string; count: number; status: string } | undefined;
  if (!r) return { ok: false, message: '요청을 찾을 수 없습니다' };
  if (r.date < today) return { ok: false, message: '지난 날짜의 요청입니다' };
  if (r.status === '취소' && !db.prepare("SELECT 1 FROM vendor_requests WHERE id=? AND reply IS NOT NULL AND confirmed=0").get(id)) return { ok: false, message: '관리자가 취소한 요청입니다' };
  const n = Math.floor(Number(confirmed));
  if (!(n >= 0 && n <= r.count)) return { ok: false, message: `0~${r.count}명 사이로 적어 주세요` };
  const note = reply && reply.trim() ? reply.trim().slice(0, 100) : null;
  db.prepare("UPDATE vendor_requests SET status=?, confirmed=?, reply=?, answered_at=datetime('now','localtime') WHERE id=?").run(n > 0 ? '확정' : '취소', n, n > 0 ? note : (note ?? '보낼 인원 없음'), id);
  return { ok: true, message: n > 0 ? `${n}명 확정했습니다. 감사합니다.` : '못 보낸다고 전했습니다.' };
}
