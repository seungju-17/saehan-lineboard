import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { openDb } from '../src/lib/db';
import { importRoster, parseRosterSheet, roleOf } from '../src/lib/roster-import';
import { people } from '../src/lib/repo';

/** 「직원 신상 관리」와 같은 모양: 위에 제목 줄, 머리글에 줄바꿈, 오른쪽에 같은 이름의 보조 칸 */
function sheet(rows: unknown[][]): Uint8Array {
  const head = ['No', '성명', '소속\n회사', '근무부서', '근무조', '근무조\n직무코드', '입사일', '근속기간', '근속일수', '연락처', '배치 상태', '비고', '조회키', null, null, '소속\n회사', '근무\n부서'];
  const ws = XLSX.utils.aoa_to_sheet([['직원 신상 관리'], [], [], head, ...rows]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['안내']]), '안내'); XLSX.utils.book_append_sheet(wb, ws, '직원 신상 관리');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
const R = [
  [1, '김반장', '새한', '생산1팀PET', 'A', 'PET1-AM1', '2018-04-02', null, null, '010-1111-2222', '배치됨', null, null, null, null, '새한', '생산1팀PET'],
  [2, '이오피', '새한', '생산2팀', 'B', 'PET2-BM3', null, null, null, null, '배치됨'],
  [3, '박운반', '새한', '생산2팀', 'C', 'PET2-CM5', '2024-01-15', null, null, '01033334444', '배치됨'],
  [4, '최검사', '세영', '생산1팀PE', 'B', 'PE-BW2', null, null, null, null, '배치됨'],
  [5, '정검사', '다연', '생산2팀', 'A', 'PET2-AW4', null, null, null, null, '배치됨'],
  [6, '한출하', '세영', '생산지원팀', '주전반', 'SHP-DM2', null, null, null, null, '배치됨'],
  [7, '오식당', '세영', '업무지원팀', 'A', 'Caf-AW1', null, null, null, null, '배치됨'],
];

describe('직원 명단 가져오기', () => {
  it('직무코드로 직무·성별을 읽는다', () => {
    expect(roleOf('PET1-AM1')).toEqual({ role: '반장', gender: 'M' });
    expect(roleOf('PET1-AM2').role).toBe('OP'); expect(roleOf('PET2-CM3').role).toBe('OP');
    expect(roleOf('PET1-AM4').role).toBe('운반포장'); expect(roleOf('PET2-AM5').role).toBe('운반포장');
    expect(roleOf('PE-CW3')).toEqual({ role: '검사원', gender: 'F' });
    expect(roleOf(null).role).toBe('미정');
  });
  it('라인 배치 대상 부서만 읽고, 지원팀은 이유와 함께 건너뛴다', () => {
    const p = parseRosterSheet(sheet(R));
    expect(p.sheet).toBe('직원 신상 관리');
    expect(p.rows.map((r) => r.name)).toEqual(['김반장', '이오피', '박운반', '최검사', '정검사']);
    expect(p.skipped.map((s) => s.name)).toEqual(['한출하', '오식당']);
    const by = new Map(p.rows.map((r) => [r.name, r]));
    expect(by.get('김반장')).toMatchObject({ home_factory_id: 1, grp: 'A', work_type: '교대', role: '반장', unit: '교대반', hired_on: '2018-04-02', phone: '010-1111-2222', affiliation: '새한' });
    expect(by.get('박운반')).toMatchObject({ home_factory_id: 2, role: '운반포장', phone: '010-3333-4444' });
    expect(by.get('최검사')).toMatchObject({ home_factory_id: 1, unit: 'PE 협력사', gender: 'F' });
    expect(by.get('정검사')).toMatchObject({ unit: '협력사 A조' });
  });
  it('미리 보기는 바꾸지 않고, 반영하면 같은 이름은 고치고 없는 이름은 넣는다. 임시 이름은 정식 인원이 된다', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
    db.prepare(`INSERT INTO people (id, name, grp, work_type, role, home_factory_id, unit, affiliation) VALUES
      (1,'김반장','B','교대','미정',1,'교대반','새한'),(2,'정검사','미정','임시','미정',2,'임시',null),(3,'퇴사자','A','교대','검사원',2,'협력사 A조','세영')`).run();
    const rows = parseRosterSheet(sheet(R)).rows;
    const pre = importRoster(rows, false, db);
    expect(pre.added.sort()).toEqual(['박운반', '이오피', '최검사']);
    expect(pre.changed.find((c) => c.name === '김반장')!.fields).toEqual(expect.arrayContaining(['조', '직무', '입사일', '연락처']));
    expect(pre.missing).toEqual(['퇴사자']);
    expect((db.prepare('SELECT COUNT(*) c FROM people').get() as { c: number }).c).toBe(3);
    importRoster(rows, true, db);
    const ps = new Map(people(db).map((p) => [p.name, p]));
    expect(ps.get('김반장')).toMatchObject({ grp: 'A', role: '반장', hired_on: '2018-04-02', job_code: 'PET1-AM1', dept: '생산1팀PET' });
    expect(ps.get('정검사')).toMatchObject({ work_type: '교대', grp: 'A', role: '검사원', unit: '협력사 A조' });
    expect(ps.get('최검사')!.team).toBe('PE');
    expect(ps.get('퇴사자')!.active).toBe(1); // 엑셀에 없다고 지우지 않는다
    const again = importRoster(rows, false, db);
    expect(again.added).toEqual([]); expect(again.changed).toEqual([]); expect(again.same).toBe(5);
  });
  it('입사일·연락처가 빈칸이면 있던 값을 지우지 않는다', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (2,'F2','2공장',2)").run();
    db.prepare("INSERT INTO people (id, name, grp, work_type, home_factory_id, unit, hired_on, phone) VALUES (1,'이오피','B','교대',2,'교대반','2020-01-01','010-5555-6666')").run();
    importRoster(parseRosterSheet(sheet([R[1]])).rows, true, db);
    expect(db.prepare('SELECT hired_on, phone, role FROM people WHERE id=1').get()).toEqual({ hired_on: '2020-01-01', phone: '010-5555-6666', role: 'OP' });
  });
});
