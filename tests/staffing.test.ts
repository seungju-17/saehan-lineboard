import { describe, expect, it } from 'vitest';
import { openDb } from '../src/lib/db';
import { allocate, staffingWeek } from '../src/lib/staffing';
import { cancelVendorRequest, createVendorRequest, dueOf, listVendors, vendorAnswer, vendorView } from '../src/lib/outsource';
import { getBoard, setAttendance } from '../src/lib/repo';
import { importMonth } from '../src/lib/month-import';
import { groupsOn } from '../src/lib/shift';

/** 1공장: 기계 05·07, 지원 「운반」. A조 여 3명·남 2명, B·C조 각 1명, 2공장: A조 여 2명. */
function db() {
  const d = openDb(':memory:');
  d.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
  d.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (5,1,'05','05호기','machine',5,'PET',0,0),(7,1,'07','07호기','machine',7,'PET',0,0),(8,1,'운반','운반','support',8,'PET',0,0),(30,2,'S-1','S-1호','machine',1,'성형',0,0)").run();
  d.prepare(`INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES
    (1,'가','A','교대','교대반','F',1),(2,'나','A','교대','교대반','F',1),(3,'다','A','교대','교대반','F',1),(4,'라','A','교대','교대반','M',1),(5,'마','A','교대','교대반','M',1),
    (6,'바','B','교대','교대반','F',1),(7,'사','C','교대','교대반','F',1),(20,'차','A','교대','협력사 A조','F',2),(21,'카','A','교대','협력사 A조','F',2)`).run();
  return d;
}
/** 2026-11에서 1공장(PET)·2공장 모두 A조가 주간인 날 */
function aDay(): string {
  for (let n = 1; n <= 28; n++) { const date = `2026-11-${String(n).padStart(2, '0')}`; if (groupsOn(date).day === 'A' && groupsOn(date, '2공장').day === 'A') return date; }
  throw new Error('no day');
}

describe('남녀 배분', () => {
  it('품질검사(여) 자리는 여자 → 성별 모름 순, 나머지는 남자부터', () => {
    expect(allocate({ women: 4, any: 2 }, { women: 3, men: 3, unknown: 0 })).toEqual({ short: { women: 1, any: 0 }, spare: { women: 0, men: 1, unknown: 0 } });
    expect(allocate({ women: 2, any: 3 }, { women: 4, men: 1, unknown: 1 })).toEqual({ short: { women: 0, any: 0 }, spare: { women: 0, men: 0, unknown: 1 } });
    expect(allocate({ women: 2, any: 0 }, { women: 0, men: 5, unknown: 0 }).short.women).toBe(2); // 남자가 남아도 품질검사는 못 채운다
  });
});

describe('인원 과부족', () => {
  it('생산 계획의 필요 인원과 그날 출근 조를 남녀로 비교하고, 휴가는 빼고, 남는 다른 공장을 지원 후보로 낸다', () => {
    const d = db(); const date = aDay();
    importMonth([
      { date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 3 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 2 },
      { date, shift: '주간', factory: 1, line: '운반', product: '', name: '', need: 1 },
      { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 1 },
    ], {}, d);
    const b = getBoard(date, '주간', 1, d);
    setAttendance(b.id, null, 3, '연차', null, d); // 다(여) 연차
    const w = staffingWeek(date, d, '2026-11-01');
    const c1 = w.cells.find((c) => c.date === date && c.shift === '주간' && c.factoryId === 1)!;
    expect(c1.planned).toBe(true);
    expect(c1.need).toEqual({ women: 5, any: 1, total: 6 });
    expect(c1.out).toBe(1);
    expect(c1.have).toMatchObject({ women: 2, men: 2, total: 4 });
    expect(c1.short).toEqual({ women: 3, any: 0 });
    expect(c1.spare.men).toBe(1);
    expect(c1.offCrew).toBeGreaterThanOrEqual(1);
    const c2 = w.cells.find((c) => c.date === date && c.shift === '주간' && c.factoryId === 2)!;
    expect(c2.spare.women).toBe(1);
    expect(c1.supportFrom).toEqual({ factoryId: 2, count: 1 });
    // 계획이 없는 칸
    const n = w.cells.find((c) => c.date === date && c.shift === '야간' && c.factoryId === 1)!;
    expect(n.planned).toBe(false); expect(n.short).toEqual({ women: 0, any: 0 });
  });

  it('업체에 요청하면 「아직 요청 안 한 인원」이 줄고, 업체가 확정하면 가용 인원에 더해진다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 5 }], {}, d);
    getBoard(date, '주간', 1, d);
    const v = listVendors(d);
    expect(v.map((x) => x.name)).toEqual(['아웃소싱 1', '아웃소싱 2', '아웃소싱 3']);
    let c = staffingWeek(date, d, '2026-11-01').cells.find((x) => x.date === date && x.shift === '주간' && x.factoryId === 1)!;
    expect(c.short.women).toBe(2); expect(c.toRequest.women).toBe(2);
    const r = createVendorRequest({ vendorId: v[0].id, date, shift: '주간', factoryId: 1, gender: '여', count: 2 }, d, '2026-11-01');
    expect(r.ok).toBe(true);
    c = staffingWeek(date, d, '2026-11-01').cells.find((x) => x.date === date && x.shift === '주간' && x.factoryId === 1)!;
    expect(c.toRequest.women).toBe(0); expect(c.vendor.requested.women).toBe(2);
    expect(vendorAnswer(v[0].token, r.id!, 2, null, d, '2026-11-01').ok).toBe(true);
    c = staffingWeek(date, d, '2026-11-01').cells.find((x) => x.date === date && x.shift === '주간' && x.factoryId === 1)!;
    expect(c.vendor.confirmed).toBe(2); expect(c.have.extra).toBe(2); expect(c.short.women).toBe(0);
  });
});

describe('아웃소싱 요청', () => {
  it('마감은 근무 7일 전, 업체 링크로만 답하고, 다른 업체 요청에는 답하지 못한다', () => {
    const d = db(); const v = listVendors(d);
    expect(dueOf('2026-11-20', '요청', '2026-11-10')).toBe('여유');
    expect(dueOf('2026-11-20', '요청', '2026-11-12')).toBe('임박');
    expect(dueOf('2026-11-20', '요청', '2026-11-14')).toBe('지남');
    expect(dueOf('2026-11-20', '확정', '2026-11-14')).toBeNull();
    expect(createVendorRequest({ vendorId: v[1].id, date: '2026-11-20', shift: '야간', factoryId: 1, gender: '여', count: 0 }, d, '2026-11-10').ok).toBe(false);
    const r = createVendorRequest({ vendorId: v[1].id, date: '2026-11-20', shift: '야간', factoryId: 1, gender: '남', count: 3, note: '운반' }, d, '2026-11-10');
    expect(createVendorRequest({ vendorId: v[1].id, date: '2026-11-09', shift: '야간', factoryId: 1, gender: '남', count: 1 }, d, '2026-11-10').message).toContain('지난 날짜');
    expect(vendorView(v[1].token, d, '2026-11-10')!.requests.map((x) => [x.gender, x.count, x.deadline])).toEqual([['남', 3, '2026-11-13']]);
    expect(vendorView(v[0].token, d, '2026-11-10')!.requests).toHaveLength(0);
    expect(vendorAnswer(v[0].token, r.id!, 3, null, d, '2026-11-10').ok).toBe(false); // 다른 업체
    expect(vendorAnswer(v[1].token, r.id!, 4, null, d, '2026-11-10').ok).toBe(false); // 요청보다 많이
    expect(vendorAnswer(v[1].token, r.id!, 0, '인원이 없어요', d, '2026-11-10').ok).toBe(true); // 못 보냄
    let x = vendorView(v[1].token, d, '2026-11-10')!.requests[0];
    expect([x.status, x.confirmed, x.reply]).toEqual(['취소', 0, '인원이 없어요']);
    expect(vendorAnswer(v[1].token, r.id!, 2, null, d, '2026-11-10').ok).toBe(true); // 다시 2명은 된다고 고침
    x = vendorView(v[1].token, d, '2026-11-10')!.requests[0];
    expect([x.status, x.confirmed]).toEqual(['확정', 2]);
    expect(cancelVendorRequest(r.id!, d).ok).toBe(true);
    expect(vendorAnswer(v[1].token, r.id!, 2, null, d, '2026-11-10').ok).toBe(false); // 새한이 취소
    expect(vendorView('없는토큰', d)).toBeNull();
  });
});
