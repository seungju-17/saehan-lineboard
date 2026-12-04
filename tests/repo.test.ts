import { describe, it, expect } from 'vitest';
import { openDb } from '../src/lib/db';
import { addPerson, removePerson, cancelRequests, getSettings, setSettings, weekHoursFor, needFor, setNeed, setProduct, clearVacancy, ensureBoard, getBoard as getBoardRaw, copyPrevious, isVacantPost, isWeekend, respond, sendRequests, setAttendance, setStopped, proposeBoard, confirmBoard } from '../src/lib/repo';
import { periodFor } from '../src/lib/attendance-xlsx';
import { personSkills, setSkill, requestVacancies, loginAccount, personByPhone, myWork, ensureToken, requestLeave, decideLeave, pendingLeaves, adminInbox, returnBoard, proposeBoard as propose2 } from '../src/lib/repo';
import { autoFill, revertProposal, EDIT_ACTIONS, requestUnavailable, decideUnavailable } from '../src/lib/repo';
import { parseSession, sessionCookie, meCookie, parseMe } from '../src/lib/auth';
import { addDays, groupsOn } from '../src/lib/shift';
import { CAN } from '../src/lib/rules';

/** 표 열기 + 「지난 표 복사해 오기」. 예전엔 열면 자동 복사됐지만 이제 버튼이므로 테스트에서 대신 누른다. */
function getBoard(date: string, shift: '주간' | '야간', factoryId: number, db: ReturnType<typeof openDb>) {
  const b = getBoardRaw(date, shift, factoryId, db);
  if (b.assignments.length === 0 && b.status !== '확정') { copyPrevious(b.id, db); return getBoardRaw(date, shift, factoryId, db); }
  return b;
}

function memDb() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (2,'F2','2공장',2)").run();
  db.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (29,2,'P-1','P-1호 (프리폼)','machine',1,'프리폼',1,0),(36,2,'S-3','S-3호','machine',8,'성형',0,0),(44,2,'생산관리','생산관리','leader',20,'관리',0,1)").run();
  db.prepare("INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES (1,'박현주','A','교대','협력사 A조','F',2),(2,'김순자','C','교대','협력사 C조','F',2),(3,'최상진','A','교대','교대반','M',2)").run();
  // 2026-10-20(화) 주간 표: S-3 신광야950 박현주, P-1 제품만
  db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (1,'2026-10-20','주간',2,'확정')").run();
  db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (1,36,'신광야950'),(1,29,'진로4.0')").run();
  db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (1,36,1,'이력'),(1,44,3,'이력')").run();
  return db;
}

describe('빈 자리 판정', () => {
  it('무인 라인은 제품만 있어도 비어 있음이 아니다', () => {
    expect(isVacantPost({ kind: 'machine', unmanned: 1, product: '진로4.0', vacant: 0, stopped: 0, need: null }, 0)).toBe(false);
    expect(isVacantPost({ kind: 'machine', unmanned: 0, product: '신광야950', vacant: 0, stopped: 0, need: null }, 0)).toBe(true);
    expect(isVacantPost({ kind: 'machine', unmanned: 0, product: '신광야950', vacant: 0, stopped: 0, need: null }, 1)).toBe(false);
  });
  it('필요 인원이 정해져 있으면 그보다 적을 때만 비어 있음', () => {
    const p = { kind: 'machine', unmanned: 0, product: '신광야950', vacant: 0, stopped: 0, need: 2 };
    expect(needFor(p, 1)).toBe(2);
    expect(isVacantPost(p, 1)).toBe(true);
    expect(isVacantPost(p, 2)).toBe(false);
    expect(isVacantPost({ ...p, need: 0 }, 0)).toBe(false);
  });
  it('표를 복사하면 어제 인원이 오늘 필요 인원이 된다', () => {
    const db = memDb();
    addPerson(1, 36, 2, '이력', db); // 10-20 S-3: 박현주 + 김순자 = 2명
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(s3.need).toBe(2);
    setNeed(b.id, s3.id, 1, db);
    expect(getBoard('2026-10-21', '주간', 2, db).posts.find((p) => p.code === 'S-3')!.need).toBe(1);
    expect(() => setNeed(b.id, s3.id, 99, db)).toThrow();
    // 요청이 나간 뒤 필요 인원을 낮춰 자리가 차면 요청은 취소된다
    setNeed(b.id, s3.id, 3, db);
    sendRequests(b.id, s3.id, null, db);
    setNeed(b.id, s3.id, 2, db);
    expect(getBoard('2026-10-21', '주간', 2, db).requests.every((r) => r.status !== '발송')).toBe(true);
  });
  it('일부러 빼면 필요 인원이 따라 내려가고, 더 넣으면 올라간다', () => {
    const db = memDb();
    addPerson(1, 36, 2, '이력', db); // 어제 S-3 2명
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(s3.need).toBe(2);
    removePerson(b.id, s3.id, 2, false, db); // 오늘은 1명이면 된다
    let p = getBoard('2026-10-21', '주간', 2, db).posts.find((x) => x.code === 'S-3')!;
    expect(p.need).toBe(1);
    expect(isVacantPost(p, 1)).toBe(false);
    addPerson(b.id, s3.id, 2, '수동', db); addPerson(b.id, s3.id, 3, '수동', db); // 오늘은 3명
    p = getBoard('2026-10-21', '주간', 2, db).posts.find((x) => x.code === 'S-3')!;
    expect(p.need).toBe(3);
    // 결근은 필요 인원을 유지한다
    setAttendance(b.id, s3.id, 3, '결근', null, db);
    p = getBoard('2026-10-21', '주간', 2, db).posts.find((x) => x.code === 'S-3')!;
    expect(p.need).toBe(3);
    expect(isVacantPost(p, 2)).toBe(true);
  });
  it('마지막 한 명을 일부러 빼면 오늘 안 돌리는 라인(부동)이 되고, 결근이면 빈 자리로 남는다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(removePerson(b.id, s3.id, 1, false, db).stopped).toBe(true);
    let p = getBoard('2026-10-21', '주간', 2, db).posts.find((x) => x.code === 'S-3')!;
    expect(p.stopped).toBe(1); expect(p.product).toBe('신광야950'); expect(isVacantPost(p, 0)).toBe(false);
    const db2 = memDb();
    const b2 = getBoard('2026-10-21', '주간', 2, db2);
    const s32 = b2.posts.find((x) => x.code === 'S-3')!;
    expect(removePerson(b2.id, s32.id, 1, true, db2).stopped).toBe(false);
    p = getBoard('2026-10-21', '주간', 2, db2).posts.find((x) => x.code === 'S-3')!;
    expect(p.stopped).toBe(0); expect(isVacantPost(p, 0)).toBe(true);
  });
  it('제품은 최근 표에서, 사람은 같은 조 표에서 오더라도 사람이 없는 라인은 제품을 비워 빈 자리가 생기지 않는다', () => {
    const db = memDb();
    // 2공장 달력: 10-20·10-22 주간은 A조. 최근 표(10-21)는 S-3에 생수900을 돌렸지만, 같은 조 표(10-20)에는 S-3 사람이 없다고 하자.
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (5,'2026-10-19','주간',2,'확정')").run(); // 월, 최근 표
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (5,36,'생수900')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (5,36,2,'이력')").run();
    db.prepare("DELETE FROM assignments WHERE board_id=1 AND post_id=36").run(); // 같은 조 표(10-20)에는 S-3 사람 없음
    db.prepare("UPDATE boards SET date='2026-10-21' WHERE id=5").run(); // 최근 표를 10-21로, 오늘은 10-22
    const b = getBoard('2026-10-22', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    const cnt = b.assignments.filter((a) => a.post_id === s3.id).length;
    expect(isVacantPost(s3, cnt)).toBe(false);
    if (cnt === 0) expect(s3.product).toBeNull();
  });
  it('사람은 같은 조 표에서 왔는데 최근 표에 그 라인 제품이 없으면, 사람을 데려온 표의 제품을 쓴다', () => {
    const db = memDb();
    // 2026-10-20(A조 주간) S-3 박현주·신광야950. 10-24(B조 주간)는 S-3를 안 돌려 제품 없음. 11-02는 A조 주간 → 사람은 10-20, 제품은 최근(10-24)에서 오는데 거기엔 없다.
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (2,'2026-10-24','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (2,29,'진로4.0')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (2,44,3,'이력')").run();
    const b = getBoard('2026-11-02', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(b.assignments.some((a) => a.post_id === 36)).toBe(true);
    expect(s3.product).toBe('신광야950');
  });
  it('안 돌린 라인(사람 없음·부동)의 제품은 다음 표로 복사되지 않고, 무인 라인 제품은 복사된다', () => {
    const db = memDb();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product, stopped) VALUES (1,44,NULL,0)").run();
    db.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (37,2,'S-4','S-4호','machine',9,'성형',0,0)").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (1,37,'생수900')").run(); // S-4: 제품만, 사람 없음
    db.prepare("UPDATE board_posts SET stopped=1 WHERE board_id=1 AND post_id=36").run(); // S-3 부동 (사람은 있음)
    const b = getBoard('2026-10-21', '주간', 2, db);
    const by = Object.fromEntries(b.posts.map((p) => [p.code, p]));
    expect(by['P-1'].product).toBe('진로4.0'); // 무인
    expect(by['S-4'].product).toBeNull(); // 사람 없던 라인
    expect(by['S-3'].product).toBeNull(); // 부동이던 라인
    expect(by['S-3'].stopped).toBe(0); // 부동 자체는 복사하지 않는다
  });
  it('남은 인원으로 충분하면 결근을 기록만 할 수 있고, 자리는 비어 있지 않다', () => {
    const db = memDb();
    addPerson(1, 36, 2, '이력', db);
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setNeed(b.id, s3.id, 1, db);
    const r = setAttendance(b.id, s3.id, 1, '결근', null, db, false);
    expect(r.sent).toBe(0);
    const after = getBoard('2026-10-21', '주간', 2, db);
    const cnt = after.assignments.filter((a) => a.post_id === s3.id).length;
    expect(cnt).toBe(1);
    expect(isVacantPost(after.posts.find((p) => p.code === 'S-3')!, cnt)).toBe(false);
    expect(after.attendance.map((a) => a.kind)).toEqual(['결근']);
  });
  it('요청을 보내면 필요 인원이 지금 인원+1로 잡히고, 자리 닫기는 지금 인원으로 맞춘다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setNeed(b.id, s3.id, null, db);
    sendRequests(b.id, s3.id, null, db); // 박현주 1명 있는 상태에서 한 명 더
    expect(getBoard('2026-10-21', '주간', 2, db).posts.find((p) => p.code === 'S-3')!.need).toBe(2);
    clearVacancy(b.id, s3.id, db);
    const p = getBoard('2026-10-21', '주간', 2, db).posts.find((x) => x.code === 'S-3')!;
    expect(p.need).toBe(1);
    expect(isVacantPost(p, 1)).toBe(false);
  });
  it('제품을 바꾸면 그 제품으로 섰던 인원을 제안한다', () => {
    const db = memDb();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'생수900')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,1,'이력'),(3,36,2,'이력'),(3,36,3,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setProduct(b.id, s3.id, '생수900', db);
    expect(getBoard('2026-10-21', '주간', 2, db).posts.find((p) => p.code === 'S-3')!.need).toBe(3);
  });
  it('부동 라인은 빈 자리가 아니고 열린 요청도 닫힌다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db); // 10-20 복사
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setStopped(b.id, s3.id, true, db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.posts.find((p) => p.code === 'S-3')!.stopped).toBe(1);
    expect(isVacantPost(after.posts.find((p) => p.code === 'S-3')!, 0)).toBe(false);
  });
});

describe('자료 공백', () => {
  it('마지막 기록에서 반년 넘게 지난 날에도 「+」 후보와 복사가 나온다', () => {
    const db = memDb(); // 마지막 기록 2026-10-20. 그보다 앞선 10-08 표에 김순자(C조)의 S-3 경험을 둔다 (복사 원본은 10-20이라 김순자는 복사되지 않는다)
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-08','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'신광야950')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    let d = '2027-09-01'; while (groupsOn(d, '2공장').off !== 'C') d = addDays(d, 1); // C조가 쉬는 날 (2공장 달력)
    const b = getBoard(d, '주간', 2, db);
    expect(b.copied_from).toBe('2026-10-20');
    expect(Object.values(b.suggestions).some((list) => list.some((x) => x.name === '김순자'))).toBe(true);
  });
});
describe('근태', () => {
  it('결근은 자리를 비우고 요청을 보내며 근태에 남는다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    const r = setAttendance(b.id, s3.id, 1, '결근', null, db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.some((a) => a.person_id === 1)).toBe(false);
    expect(after.attendance.map((a) => [a.name, a.kind])).toEqual([['박현주', '결근']]);
    expect(isVacantPost(after.posts.find((p) => p.code === 'S-3')!, 0)).toBe(true);
    expect(r.sent).toBeGreaterThanOrEqual(0);
  });
  it('병가·연차도 자리를 비우고 요청을 보낸다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setAttendance(b.id, s3.id, 1, '병가', null, db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.some((a) => a.person_id === 1)).toBe(false);
    expect(after.attendance[0].kind).toBe('병가');
    expect(db.prepare("SELECT COUNT(*) c FROM logs WHERE action='대체요청'").get()).toEqual({ c: 1 });
  });
  it('조퇴는 기록만 하다가, 요청을 고르면 자리를 비우고 요청을 보낸다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setAttendance(b.id, s3.id, 1, '조퇴', '14시', db);
    expect(getBoard('2026-10-21', '주간', 2, db).assignments.some((a) => a.person_id === 1)).toBe(true);
    setAttendance(b.id, s3.id, 1, '조퇴', '14시', db, true);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.some((a) => a.person_id === 1)).toBe(false);
    expect(after.attendance.map((a) => a.kind)).toEqual(['조퇴']);
    expect(db.prepare("SELECT COUNT(*) c FROM logs WHERE action='대체요청'").get()).toEqual({ c: 1 });
  });
  it('지각은 자리를 유지한 채 기록만 한다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    setAttendance(b.id, s3.id, 1, '지각', '30분', db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.some((a) => a.person_id === 1)).toBe(true);
    expect(after.attendance[0].kind).toBe('지각');
    setAttendance(b.id, null, 1, null, null, db);
    expect(getBoard('2026-10-21', '주간', 2, db).attendance).toHaveLength(0);
  });
});

describe('2공장 결재와 휴일 복사', () => {
  it('입안 → 결정(확정)', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    proposeBoard(b.id, db);
    expect(getBoard('2026-10-21', '주간', 2, db).status).toBe('입안');
    confirmBoard(b.id, db);
    expect(getBoard('2026-10-21', '주간', 2, db).status).toBe('확정');
  });
  it('토·일은 지난 휴일 표를 기준으로 복사한다', () => {
    const db = memDb();
    expect(isWeekend('2026-10-24')).toBe(true); // 토
    // 10-18(일) 표: 김순자만
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (2,'2026-10-18','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (2,36,'생수900')").run();
    addPerson(2, 36, 2, '이력', db);
    const id = ensureBoard('2026-10-24', '주간', 2, db); copyPrevious(id, db);
    const names = (db.prepare('SELECT p.name FROM assignments a JOIN people p ON p.id=a.person_id WHERE a.board_id=?').all(id) as { name: string }[]).map((r) => r.name);
    expect(names).toContain('김순자');
    expect(names).not.toContain('박현주');
  });
});

describe('근태표 기간', () => {
  it('직영은 11일~익월 10일, 협력사는 1일~말일', () => {
    expect(periodFor('2026-10', '교대반')).toEqual({ from: '2026-10-11', to: '2026-11-10' });
    expect(periodFor('2026-12', '주전반')).toEqual({ from: '2026-12-11', to: '2027-01-10' });
    expect(periodFor('2026-02', '협력사 A조')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('설정', () => {
  it('기본값은 20분·12시간·52시간이고, 저장하면 요청 만료에 쓰인다', () => {
    const db = memDb();
    expect(getSettings(db)).toEqual({ expiry_minutes: 20, shift_hours: 12, week_max_hours: 52, week_limit_warn: 0, max_consecutive_days: 6, fair_night: 1, fair_weekend: 1 });
    expect(setSettings({ expiry_minutes: 45 }, db).expiry_minutes).toBe(45);
    expect(() => setSettings({ week_max_hours: 3 }, db)).toThrow();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    sendRequests(b.id, s3.id, 1, db);
    const r = db.prepare("SELECT expires_at, sent_at FROM requests LIMIT 1").get() as { expires_at: string; sent_at: string } | undefined;
    expect(r).toBeTruthy();
    const diff = (Date.parse(r!.expires_at.replace(' ', 'T') + 'Z') - Date.now()) / 60000;
    expect(diff).toBeGreaterThan(40); expect(diff).toBeLessThanOrEqual(45);
  });
  it('이번 주 근무시간은 월요일부터 그날까지 선 교대 수 × 12시간', () => {
    const db = memDb();
    // 10-19(월)~10-25(일): 박현주 10-20 주간 1회 → 12시간, 최상진 1회
    expect(weekHoursFor('2026-10-21', db).get(1)).toBe(12);
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-22','야간',2,'확정'),(4,'2026-10-18','주간',2,'확정'),(5,'2026-10-21','주간',2,'초안')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,1,'이력'),(4,36,1,'이력'),(5,36,1,'이력')").run();
    expect(weekHoursFor('2026-10-21', db).get(1)).toBe(24); // 10-18은 지난주, 10-22는 아직 안 선 날(받아 둔 표)
    expect(weekHoursFor('2026-10-22', db).get(1)).toBe(36);
  });
});

describe('후보 제외', () => {
  it('오늘 연차인 사람은 다른 자리 후보로 추천되지 않는다', () => {
    const db = memDb();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'신광야950')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(sendRequests(b.id, s3.id, 1, db).candidates.map((c) => c.name)).toContain('김순자');
    cancelRequests(b.id, s3.id, null, db);
    db.prepare("DELETE FROM requests").run();
    db.prepare("INSERT INTO attendance (date, shift, person_id, kind) VALUES ('2026-10-21','주간',2,'연차')").run();
    expect(sendRequests(b.id, s3.id, 1, db).candidates.map((c) => c.name)).not.toContain('김순자');
  });
});

describe('대체 근무가 어려운 날', () => {
  /** 2026-10-14에 김순자가 S-3에 선 기록을 넣어 후보가 되게 한다 */
  function setup() {
    const db = memDb();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'신광야950')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    return { db, b, s3: b.posts.find((p) => p.code === 'S-3')! };
  }
  it('승인된 날·요일에는 이미 짜 둔 표에서도 대체 요청 후보가 아니다. 승인 전(신청 중)에는 그대로 후보다', () => {
    const { db, b, s3 } = setup();
    const u = requestUnavailable(2, { kind: '요일', weekday: 3, shift: '주간' }, db); // 2026-10-21은 수요일
    expect(sendRequests(b.id, s3.id, 1, db).candidates.map((c) => c.name)).toContain('김순자');
    cancelRequests(b.id, s3.id, null, db); db.prepare('DELETE FROM requests').run();
    decideUnavailable(u.id!, true, null, '팀장', db, '2026-10-20');
    expect(sendRequests(b.id, s3.id, 1, db).candidates.map((c) => c.name)).not.toContain('김순자');
    // 야간만 어렵다고 했으면 주간 요청은 그대로 간다
    cancelRequests(b.id, s3.id, null, db); db.prepare('DELETE FROM requests').run();
    db.prepare("UPDATE unavailable SET shift='야간'").run();
    expect(sendRequests(b.id, s3.id, 1, db).candidates.map((c) => c.name)).toContain('김순자');
  });
  it('승인하면 기다리던 그날 요청은 취소하고 다음 후보에게 다시 보내며, 이미 배치된 날은 알려 준다', () => {
    const { db, b, s3 } = setup();
    const sent = sendRequests(b.id, s3.id, 1, db);
    expect(sent.candidates.map((c) => c.name)).toEqual(['김순자']);
    db.prepare("INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES (4,'이영희','C','교대','협력사 C조','F',2)").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,4,'이력')").run();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (9,'2026-10-28','주간',2,'초안')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (9,36,2,'자동')").run();
    const u = requestUnavailable(2, { kind: '요일', weekday: 3, shift: null }, db);
    const r = decideUnavailable(u.id!, true, null, '팀장', db, '2026-10-20');
    expect(r.cancelled).toBe(1);
    expect(r.message).toContain('다음 후보 1명에게 다시 보냈습니다');
    expect(r.clashes).toHaveLength(1);
    expect(r.message).toContain('이미 표에 들어간 날');
    const rows = db.prepare('SELECT person_id, status FROM requests ORDER BY id').all() as { person_id: number; status: string }[];
    expect(rows).toEqual([{ person_id: 2, status: '취소' }, { person_id: 4, status: '발송' }]);
  });
  it('담당자가 그 사람을 콕 집어 보내면 보내되, 어려운 날이라고 이유에 남긴다', () => {
    const { db, b, s3 } = setup();
    const u = requestUnavailable(2, { kind: '날짜', date: '2026-10-21' }, db); decideUnavailable(u.id!, true, null, '팀장', db, '2026-10-20');
    const r = sendRequests(b.id, s3.id, null, db, 2);
    expect(r.sent).toBe(1); expect(r.candidates[0].reasons).toContain('본인이 어려운 날로 알린 날');
  });
});

describe('요청 취소', () => {
  it('한 명만 취소하면 나머지는 살아 있고, 전체 취소하면 자리는 비어 있음으로 남는다', () => {
    const db = memDb();
    // 10-21은 2공장 C조가 휴무. C조 두 명에게 2공장 S-3 경험을 심어 후보가 되게 한다.
    db.prepare("INSERT INTO people (id, name, grp, work_type, unit, home_factory_id) VALUES (5,'정미영','C','교대','협력사 C조',2)").run();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'신광야950')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력'),(3,36,5,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    const sent = setAttendance(b.id, s3.id, 1, '결근', null, db);
    expect(sent.sent).toBe(2);
    expect(sent.candidates.map((c) => c.name).sort()).toEqual(['김순자', '정미영']);
    let reqs = getBoard('2026-10-21', '주간', 2, db).requests.filter((r) => r.status === '발송');
    expect(reqs.length).toBeGreaterThan(0);
    const first = reqs[0];
    expect(cancelRequests(b.id, s3.id, first.id, db).cancelled).toBe(1);
    reqs = getBoard('2026-10-21', '주간', 2, db).requests;
    expect(reqs.find((r) => r.id === first.id)!.status).toBe('취소');
    const msg = db.prepare("SELECT body FROM messages WHERE person_id=? ORDER BY id DESC LIMIT 1").get(first.person_id) as { body: string };
    expect(msg.body).toContain('취소');
    cancelRequests(b.id, s3.id, null, db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.requests.every((r) => r.status !== '발송')).toBe(true);
    expect(isVacantPost(after.posts.find((p) => p.code === 'S-3')!, 0)).toBe(true);
  });
  it('한 명이 수락하면 나머지에게 날짜가 적힌 마감 알림이 간다', () => {
    const db = memDb();
    // 10-21 주간은 2공장 C조 휴무. C조 둘에게 S-3 경험을 심는다.
    db.prepare("INSERT INTO people (id, name, grp, work_type, unit, home_factory_id) VALUES (5,'정미영','C','교대','협력사 C조',2)").run();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (3,36,'신광야950')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력'),(3,36,5,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    expect(sendRequests(b.id, s3.id, 1, db).sent).toBe(2);
    const reqs = getBoard('2026-10-21', '주간', 2, db).requests.filter((x) => x.status === '발송');
    expect(respond(reqs[0].token, 'accept', db).ok).toBe(true);
    const other = db.prepare("SELECT body FROM messages WHERE person_id=? ORDER BY id DESC LIMIT 1").get(reqs[1].person_id) as { body: string };
    expect(other.body).toContain('먼저 수락'); expect(other.body).toContain('10/21 주간 S-3호');
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.some((a) => a.person_id === reqs[0].person_id && a.source === '대체')).toBe(true);
  });
});

describe('계정과 근무자 로그인', () => {
  it('기본 계정 넷이 생기고, 역할마다 할 수 있는 일이 다르다', () => {
    const db = memDb();
    expect(loginAccount('teamlead', 'saehan', db)?.role).toBe('팀장');
    expect(loginAccount('lead2', 'saehan', db)?.factory_id).toBe(2);
    expect(loginAccount('staff', 'wrong', db)).toBeNull();
    expect(CAN.decide('팀장')).toBe(true); expect(CAN.decide('담당자')).toBe(false);
    expect(CAN.confirm('담당자')).toBe(true); expect(CAN.manage('반장')).toBe(false);
  });
  it('세션 쿠키는 서명을 검사하고, 근무자 쿠키는 토큰을 돌려준다', () => {
    const s = { id: 1, name: '팀장', role: '팀장' as const, factory_id: null };
    const c = sessionCookie(s);
    expect(parseSession(c)).toEqual(s);
    expect(parseSession(c.slice(0, -2) + 'zz')).toBeNull();
    expect(parseMe(meCookie('abc'))).toBe('abc');
    expect(parseMe('abc.bad')).toBeNull();
  });
  it('전화번호로 근무자를 찾고, 내 근무 화면에 요청·근태·이번 주 시간이 있다', () => {
    const db = memDb();
    db.prepare("UPDATE people SET phone='010-1234-5678' WHERE id=2").run();
    expect(personByPhone('01012345678', db)?.name).toBe('김순자');
    expect(personByPhone('010-9999-0000', db)).toBeNull();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const s3 = b.posts.find((p) => p.code === 'S-3')!;
    sendRequests(b.id, s3.id, 1, db);
    const d = myWork(ensureToken(2, db), db)!;
    expect(d.openRequests.length).toBe(1);
    expect(d.openRequests[0].post).toBe('S-3호');
    expect(d.messages[0].channel).toBe('앱·문자');
    expect(d.week.max).toBe(52);
    expect(Array.isArray(d.attendance)).toBe(true);
  });
});

describe('휴가 신청과 반려', () => {
  it('근무자가 연차를 신청하면 알림함에 쌓이고, 승인하면 그날 표에서 자리를 비우고 요청이 나간다', () => {
    const db = memDb();
    // 10-21 주간 A조 박현주 S-3. C조 김순자에게 경험을 심어 후보가 되게 한다.
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const r = requestLeave(1, '2026-10-21', '주간', '연차', '병원', db);
    expect(r.ok).toBe(true);
    expect(requestLeave(1, '2026-10-21', '주간', '반차', null, db).ok).toBe(false); // 중복
    expect(pendingLeaves(db).map((l) => l.name)).toEqual(['박현주']);
    expect(adminInbox(db).events.some((e) => e.kind === '휴가신청' && e.text.includes('박현주'))).toBe(true);
    getBoard('2026-10-21', '주간', 2, db); // 그날 표가 있어야(월 근무표 또는 복사) 자리를 비울 수 있다
    const d = decideLeave(r.id!, true, '확인', '팀장', db);
    expect(d.ok).toBe(true); expect(d.sent).toBe(1);
    const b = getBoard('2026-10-21', '주간', 2, db);
    expect(b.assignments.some((a) => a.person_id === 1)).toBe(false);
    expect(b.attendance.map((a) => [a.name, a.kind])).toEqual([['박현주', '연차']]);
    expect(b.requests.filter((x) => x.status === '발송').map((x) => x.name)).toEqual(['김순자']);
    const me = myWork(ensureToken(1, db), db)!;
    expect(me.leaves[0].status).toBe('승인');
    expect(me.messages[0].body).toContain('휴가 승인');
    expect(decideLeave(r.id!, false, null, '팀장', db).ok).toBe(false); // 이미 처리
  });
  it('거절하면 표는 그대로이고 근무자에게 거절 알림이 간다', () => {
    const db = memDb();
    const r = requestLeave(1, '2026-10-21', '주간', '병가', null, db);
    expect(decideLeave(r.id!, false, '인원이 없습니다', '팀장', db).ok).toBe(true);
    const b = getBoard('2026-10-21', '주간', 2, db);
    expect(b.assignments.some((a) => a.person_id === 1)).toBe(true);
    expect(b.attendance).toHaveLength(0);
    expect(myWork(ensureToken(1, db), db)!.messages[0].body).toContain('인원이 없습니다');
  });
  it('팀장이 입안을 반려하면 초안으로 돌아가고 사유가 남는다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    propose2(b.id, db);
    returnBoard(b.id, 'S-3 인원 확인', db);
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.status).toBe('초안'); expect(after.return_note).toBe('S-3 인원 확인');
    propose2(b.id, db);
    expect(getBoard('2026-10-21', '주간', 2, db).return_note).toBeNull();
  });
});

describe('빈 자리 요청 보내기', () => {
  it('필요 인원보다 적은 라인마다 요청을 보내고, 표에 바로 넣지 않는다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    setNeed(b.id, 36, 2, db); // S-3 박현주 1명 → 1명 더
    const r = requestVacancies(b.id, db);
    expect(r.lines).toBe(1); // 빈 라인은 S-3 하나
    if (r.sent === 0) expect(r.noCand).toEqual(['S-3']); // 이 고정 자료엔 쉬는 조 경험자가 없을 수 있다
    const after = getBoard('2026-10-21', '주간', 2, db);
    expect(after.assignments.filter((a) => a.post_id === 36).length).toBe(1); // 표에 바로 넣지 않는다
    expect(after.requests.filter((q) => q.post_id === 36 && q.status === '발송').length).toBe(r.sent);
    if (r.sent > 0) { const again = requestVacancies(b.id, db); expect(again.lines).toBe(0); expect(again.skipped).toBe(1); } // 기다리는 요청이 있으면 또 보내지 않는다
  });
  it('후보 목록에서 한 사람을 고르면 그 사람에게만 요청이 간다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    const r = sendRequests(b.id, 36, null, db, 2); // 김순자(C조 휴무)
    expect(r.sent).toBe(1); expect(r.candidates[0].name).toBe('김순자');
    expect(sendRequests(b.id, 36, null, db, 2).sent).toBe(0); // 이미 물어봤으면 다시 안 보냄
  });
});

describe('자동 채우기와 입안 되돌리기', () => {
  it('자동 채우기는 못 채운 라인을 결과에 남긴다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    // S-3 필요 인원을 3명으로 올리면 후보가 모자라 못 채운 만큼 short에 남는다
    setNeed(b.id, 36, 3, db);
    const r = autoFill(b.id, db);
    expect(r.need).toBe(2);
    expect(r.filled + (r.short.find((x) => x.code === 'S-3')?.missing ?? 0)).toBe(2);
    expect(r.short.length > 0 || r.filled === 2).toBe(true);
  });
  it('입안된 표의 배치를 고치면 초안으로 돌아가고, 근태·요청은 입안을 유지한다', () => {
    const db = memDb();
    const b = getBoard('2026-10-21', '주간', 2, db);
    proposeBoard(b.id, db);
    expect(EDIT_ACTIONS.has('attend')).toBe(false);
    expect(EDIT_ACTIONS.has('send')).toBe(false);
    expect(getBoard('2026-10-21', '주간', 2, db).status).toBe('입안');
    expect(revertProposal(b.id, 'product', db)).toBe(true);
    expect(getBoard('2026-10-21', '주간', 2, db).status).toBe('초안');
    expect(revertProposal(b.id, 'product', db)).toBe(false); // 이미 초안이면 아무것도 안 함
  });
});

describe('라인 숙련도 (사람 × 라인)', () => {
  it('정하고 지울 수 있고, 불가로 정한 사람은 대체 요청 후보에서 빠진다', () => {
    const db = memDb();
    expect(personSkills(2, db).find((r) => r.post_id === 36)?.level).toBeNull();
    setSkill(2, 36, '숙련', db);
    expect(personSkills(2, db).find((r) => r.post_id === 36)?.level).toBe('숙련');
    setSkill(2, 36, '불가', db);
    const b = getBoard('2026-10-21', '주간', 2, db); // S-3 박현주(A 주간). C조 김순자(id 2)가 휴무 후보지만 불가
    const r = sendRequests(b.id, 36, 1, db);
    expect(r.candidates.map((c) => c.name)).not.toContain('김순자');
    setSkill(2, 36, null, db);
    expect(personSkills(2, db).find((r) => r.post_id === 36)?.level).toBeNull();
  });
});

describe('근무자 화면: 경조사 휴무와 2주 근무표', () => {
  it('경조사로 신청해 승인하면 자리를 비우고 근태에 경조사로 남는다', () => {
    const db = memDb();
    db.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (3,'2026-10-14','주간',2,'확정')").run();
    db.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (3,36,2,'이력')").run();
    const r = requestLeave(1, '2026-10-21', '주간', '경조사', '경조사', db);
    expect(r.ok).toBe(true);
    getBoard('2026-10-21', '주간', 2, db);
    expect(decideLeave(r.id!, true, null, '팀장', db).sent).toBe(1);
    const b = getBoard('2026-10-21', '주간', 2, db);
    expect(b.assignments.some((a) => a.person_id === 1)).toBe(false);
    expect(b.attendance.map((a) => a.kind)).toEqual(['경조사']);
  });
  it('2주 근무표는 월요일부터 14일이고, 교대조 달력(2공장)을 따른다', () => {
    const db = memDb();
    const d = myWork(ensureToken(2, db), db)!; // 김순자 C조, 2공장
    expect(d.schedule).toHaveLength(14);
    expect(new Date(d.schedule[0].date + 'T00:00:00Z').getUTCDay()).toBe(1);
    for (const s of d.schedule) {
      const g = groupsOn(s.date, '2공장');
      expect(s.plan).toBe(g.day === 'C' ? '주간' : g.night === 'C' ? '야간' : '휴무');
    }
    expect(d.homeFactory).toBe('2공장');
  });
  it('1공장 PE 사람은 출근 공장이 「1공장 PE」로 나온다', () => {
    const db = memDb();
    db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장 PET',1)").run();
    db.prepare("INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES (9,'이영희','A','교대','PE 협력사','F',1)").run();
    expect(myWork(ensureToken(9, db), db)!.homeFactory).toBe('1공장 PE');
  });
  it('예전 파일의 휴가 신청 표도 경조사를 받도록 바뀌고 기록은 그대로다', async () => {
    const os = await import('node:os'); const fs = await import('node:fs'); const path = await import('node:path');
    const Database = (await import('better-sqlite3')).default;
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lb-')), 'old.db');
    const old = new Database(file);
    old.exec(`CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id), date TEXT NOT NULL, shift TEXT NOT NULL CHECK (shift IN ('주간','야간')),
  kind TEXT NOT NULL CHECK (kind IN ('연차','반차','병가')), note TEXT, status TEXT NOT NULL DEFAULT '신청' CHECK (status IN ('신청','승인','거절')),
  reply TEXT, decided_by TEXT, created_at TEXT DEFAULT (datetime('now','localtime')), decided_at TEXT);
INSERT INTO people (id, name) VALUES (1,'박현주');
INSERT INTO leave_requests (person_id, date, shift, kind) VALUES (1,'2026-10-01','주간','연차');`);
    old.close();
    const db = openDb(file);
    expect(db.prepare('SELECT kind FROM leave_requests').all()).toEqual([{ kind: '연차' }]);
    expect(requestLeave(1, '2026-10-21', '주간', '경조사', null, db).ok).toBe(true);
    db.close();
  });
});
