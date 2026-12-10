import { describe, expect, it } from 'vitest';
import { openDb } from '../src/lib/db';
import { crewIds, crewView, moveCrew, splitRange, splitShift, takeCrew } from '../src/lib/crew';
import { generateDay } from '../src/lib/planner';
import { staffingWeek } from '../src/lib/staffing';
import { addPerson, getBoard, setAttendance } from '../src/lib/repo';
import { importMonth } from '../src/lib/month-import';
import { groupsOn } from '../src/lib/shift';

/** 1공장: 기계 05·07. A조 여 4명·남 2명(라는 반장). 2공장: 기계 S-1, A조 여 1명. 임시 2명(2공장 소속). */
function db() {
  const d = openDb(':memory:');
  d.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
  d.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (5,1,'05','05호기','machine',5,'PET',0,0),(7,1,'07','07호기','machine',7,'PET',0,0),(30,2,'S-1','S-1호','machine',1,'성형',0,0)").run();
  d.prepare(`INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id, role) VALUES
    (1,'가','A','교대','교대반','F',1,'미정'),(2,'나','A','교대','교대반','F',1,'미정'),(3,'다','A','교대','교대반','F',1,'미정'),(4,'라','A','교대','교대반','M',1,'반장'),
    (5,'마','A','교대','교대반','F',1,'미정'),(6,'바','A','교대','교대반','M',1,'미정'),(7,'사','B','교대','교대반','F',1,'미정'),
    (20,'차','A','교대','협력사 A조','F',2,'미정'),(30,'임일','미정','임시','임시','F',2,'미정'),(31,'임이','미정','임시','임시','F',2,'미정')`).run();
  return d;
}
function aDay(): string {
  for (let n = 1; n <= 28; n++) { const date = `2026-12-${String(n).padStart(2, '0')}`; if (groupsOn(date).day === 'A' && groupsOn(date, '2공장').day === 'A') return date; }
  throw new Error('no day');
}

describe('공장별 인원 나누기 (팀장)', () => {
  it('출근하는 사람을 소속 공장으로 보내고, 모자라는 공장에는 남는 공장의 사람을 옮긴다. 직책은 옮기지 않는다', () => {
    const d = db(); const date = aDay();
    importMonth([
      { date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 },
      { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 3 },
    ], {}, d);
    expect(crewIds(date, '주간', 1, d)).toBeNull(); // 나누기 전
    const r = splitShift(date, '주간', 'fill', d);
    expect(r.assigned).toBe(7); // 1공장 A조 6 + 2공장 1
    const v = crewView(date, '주간', d);
    const f1 = v.factories.find((f) => f.id === 1)!, f2 = v.factories.find((f) => f.id === 2)!;
    // 1공장은 여자 4명 중 3명이 필요해 1명만 남는다 → 1명 옮기고, 나머지 1명은 임시 인원
    expect(r.moved).toBe(1); expect(r.temps).toBe(1);
    expect(f2.people.length).toBe(3);
    expect(f1.people.length).toBe(5);
    expect(f1.people.filter((p) => p.gender === 'F').length).toBe(3); // 1공장 품질검사 자리는 그대로 채워진다
    expect(f1.people.some((p) => p.id === 4)).toBe(true); // 반장은 그대로
    expect(f2.people.every((p) => p.gender !== 'M')).toBe(true); // 품질검사라 여자를 옮김
  });

  it('남는 공장이 없으면 임시 인원을 넣고, 결근한 사람은 나누지 않는다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 3 }, { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 3 }], {}, d);
    setAttendance(getBoard(date, '주간', 1, d).id, null, 1, '결근', null, d);
    const r = splitRange(date, date, 'fill', d);
    expect(r.slots).toBe(1);
    const v = crewView(date, '주간', d);
    expect(v.out.map((p) => p.id)).toEqual([1]);
    const f2 = v.factories.find((f) => f.id === 2)!;
    expect(f2.people.length).toBe(3);
    expect(f2.people.filter((p) => p.kind === '임시').length + r.moved).toBe(2);
  });

  it('반장의 자동 배치는 팀장이 그 공장으로 보낸 사람만 쓰고, 팀장이 옮긴 사람(수동)은 다시 나눠도 그대로다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 5 }, { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 1 }], {}, d);
    splitShift(date, '주간', 'fill', d);
    expect(moveCrew(date, '주간', 5, 2, d).ok).toBe(true); // 마 → 2공장
    splitShift(date, '주간', 'redo', d);
    expect(crewIds(date, '주간', 2, d)!.has(5)).toBe(true);
    const b1 = getBoard(date, '주간', 1, d);
    generateDay(b1.id, 'fill', d);
    const placed = getBoard(date, '주간', 1, d).assignments.map((a) => a.person_id);
    expect(placed).not.toContain(5);
    expect(placed.every((id) => crewIds(date, '주간', 1, d)!.has(id))).toBe(true);
    // 반장 화면에는 받은 인원이 보인다
    expect(getBoard(date, '주간', 1, d).crew.decided).toBe(true);
    // 인원 과부족도 나눈 대로 센다
    const c2 = staffingWeek(date, d, '2026-12-01').cells.find((c) => c.date === date && c.shift === '주간' && c.factoryId === 2)!;
    // 2공장은 1명이면 되므로, 다시 나눌 때 자동으로 간 차는 여자가 모자라는 1공장으로 돌아갔다. 직접 옮긴 마만 남는다.
    expect(c2.split).toBe(true); expect(c2.have.total).toBe(1);
    expect(crewIds(date, '주간', 1, d)!.has(20)).toBe(true);
  });

  it('데려오기: 남는 공장에서 정한 수만큼 옮긴다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 1 }, { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 1 }], {}, d);
    const r = takeCrew(date, '주간', 1, 2, 2, d);
    expect(r.moved).toBe(2);
    expect(crewIds(date, '주간', 2, d)!.size).toBe(3);
  });
  it('이미 다른 공장 라인에 선 사람은 나눌 때 그 공장에 둔다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }, { date, shift: '주간', factory: 2, line: 'S-1', product: '신광', name: '', need: 1 }], {}, d);
    addPerson(getBoard(date, '주간', 2, d).id, 30, 2, '수동', d); // 1공장 소속 '나'가 2공장 S-1에 서 있다
    splitShift(date, '주간', 'fill', d);
    expect(crewIds(date, '주간', 2, d)!.has(2)).toBe(true);
    expect(crewIds(date, '주간', 1, d)!.has(2)).toBe(false);
    splitShift(date, '주간', 'redo', d);
    expect(crewIds(date, '주간', 2, d)!.has(2)).toBe(true);
  });
});
