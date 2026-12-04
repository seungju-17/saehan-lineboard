import { describe, it, expect } from 'vitest';
import { openDb } from '../src/lib/db';
import { getStats } from '../src/lib/stats';
import { scoreOf, scoreGrade, SCORE_RULE } from '../src/lib/rules';

function memDb() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
  db.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort) VALUES (10,2,'S-1','S-1호','machine',1)").run();
  db.prepare(`INSERT INTO people (id, name, grp, work_type, home_factory_id) VALUES
    (1,'가성실','A','교대',2),(2,'나결근','B','교대',2),(3,'다경조','C','교대',2),(4,'라수락','A','교대',2),(5,'마임시','미정','임시',2),(6,'바다른','A','교대',1)`).run();
  db.prepare("INSERT INTO boards (id, date, shift, factory_id) VALUES (1,'2026-11-05','주간',2),(2,'2026-11-06','야간',2),(3,'2026-07-01','주간',2)").run();
  return db;
}
const att = (db: ReturnType<typeof memDb>, date: string, pid: number, kind: string) => db.prepare("INSERT INTO attendance (date, shift, person_id, kind) VALUES (?,'주간',?,?)").run(date, pid, kind);
let tok = 0;
const req = (db: ReturnType<typeof memDb>, board: number, pid: number, status: string) => db.prepare("INSERT INTO requests (board_id, post_id, person_id, rank, status, token) VALUES (?,10,?,1,?,?)").run(board, pid, status, `t${++tok}`);

describe('근태 점수 규칙', () => {
  it('기록이 없으면 결근 40 + 지각 20 + 대체 협조 20 = 80점(보통)', () => {
    const p = scoreOf({ absent: 0, late: 0, accepted: 0, declined: 0 });
    expect(p).toEqual({ absent: 40, late: 20, coop: 20, total: 80 });
    expect(scoreGrade(80)).toBe('보통');
  });
  it('결근 1회 −10, 지각·조퇴 1회 −4, 수락 +5, 거절 −5', () => {
    expect(scoreOf({ absent: 2, late: 1, accepted: 3, declined: 1 })).toEqual({ absent: 20, late: 16, coop: 30, total: 66 });
  });
  it('각 항목은 0점 아래로, 만점 위로 가지 않는다', () => {
    expect(scoreOf({ absent: 9, late: 9, accepted: 0, declined: 9 }).total).toBe(0);
    expect(scoreOf({ absent: 0, late: 0, accepted: 9, declined: 0 }).total).toBe(100);
  });
  it('등급 경계', () => {
    expect(scoreGrade(SCORE_RULE.good)).toBe('우수');
    expect(scoreGrade(SCORE_RULE.watch)).toBe('보통');
    expect(scoreGrade(SCORE_RULE.watch - 1)).toBe('관리 필요');
  });
});

describe('현황: 사람별 근태 점수', () => {
  it('경조사·연차·병가는 점수에서 빼고, 결근·지각만 깎는다', () => {
    const db = memDb();
    att(db, '2026-11-01', 2, '결근'); att(db, '2026-11-03', 2, '결근'); att(db, '2026-11-04', 2, '지각');
    att(db, '2026-11-01', 3, '경조사'); att(db, '2026-11-02', 3, '연차'); att(db, '2026-11-03', 3, '병가');
    const s = getStats('2026-11-10', 2, 90, db);
    const by = new Map(s.rows.map((r) => [r.name, r]));
    expect(by.get('나결근')!.parts.total).toBe(80 - 20 - 4);
    expect(by.get('다경조')!.parts.total).toBe(80);
    expect(by.get('다경조')!.excused).toBe(3);
    expect(by.get('다경조')!.records.every((x) => x.effect === '제외')).toBe(true);
  });
  it('대체 요청 수락은 더하고 거절·무응답은 빼며, 아직 답을 기다리는 요청은 세지 않는다', () => {
    const db = memDb();
    req(db, 1, 4, '수락'); req(db, 2, 4, '수락'); req(db, 1, 1, '거절'); req(db, 2, 1, '만료'); req(db, 2, 1, '발송');
    const s = getStats('2026-11-10', 2, 90, db);
    const by = new Map(s.rows.map((r) => [r.name, r]));
    expect(by.get('라수락')!.parts.coop).toBe(30);
    expect(by.get('가성실')!.parts.coop).toBe(10);
    expect(by.get('가성실')!.declined).toBe(2);
    expect(s.summary.accepted).toBe(2);
    expect(s.summary.answered).toBe(4);
  });
  it('기간(90일) 밖 기록, 임시 인원, 다른 공장 사람은 넣지 않는다', () => {
    const db = memDb();
    att(db, '2026-08-01', 2, '결근'); req(db, 3, 1, '거절'); att(db, '2026-11-01', 6, '결근');
    const s = getStats('2026-11-10', 2, 90, db);
    expect(s.since).toBe('2026-08-13');
    expect(s.rows.map((r) => r.name)).not.toContain('마임시');
    expect(s.rows.map((r) => r.name)).not.toContain('바다른');
    expect(s.rows.every((r) => r.parts.total === 80)).toBe(true);
    expect(s.summary.absent).toBe(0);
  });
  it('점수 높은 순으로 정렬하고, 관리 필요 인원을 센다', () => {
    const db = memDb();
    for (const d of ['2026-11-01', '2026-11-02', '2026-11-03']) att(db, d, 2, '결근');
    req(db, 1, 4, '수락');
    const s = getStats('2026-11-10', 2, 90, db);
    expect(s.rows[0].name).toBe('라수락');
    expect(s.rows[s.rows.length - 1].name).toBe('나결근');
    expect(s.summary.watch).toBe(1);
  });
  it('근태 표에 경조사를 넣을 수 있다', () => {
    const db = openDb(':memory:');
    expect(() => db.prepare("INSERT INTO people (id, name) VALUES (1,'x')").run()).not.toThrow();
    expect(() => db.prepare("INSERT INTO attendance (date, shift, person_id, kind) VALUES ('2026-11-01','주간',1,'경조사')").run()).not.toThrow();
  });
});
