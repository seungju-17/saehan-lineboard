import { describe, expect, it } from 'vitest';
import { CAN, PLACE_ACTIONS } from '../src/lib/rules';

describe('역할 나눔: 관리자는 부서 단위, 라인 배치는 반장', () => {
  it('라인 배치는 반장만, 공장이 정해진 반장은 자기 공장만', () => {
    expect(CAN.place('반장', 1, 1)).toBe(true);
    expect(CAN.place('반장', 1, 2)).toBe(false);
    expect(CAN.place('반장', null, 2)).toBe(true);
    expect(CAN.place('팀장', null, 1)).toBe(false);
    expect(CAN.place('담당자', null, 2)).toBe(false);
    expect(CAN.place(undefined, null, 1)).toBe(false);
  });
  it('관리자는 직원·설정·인원 과부족을 맡고 반장은 못 한다', () => {
    expect(CAN.manage('팀장')).toBe(true);
    expect(CAN.manage('담당자')).toBe(true);
    expect(CAN.manage('반장')).toBe(false);
  });
  it('사람을 넣고 빼고 짜고 확정하는 동작은 반장 몫, 결근 기록과 대체 요청은 관리자도 된다', () => {
    for (const a of ['add', 'remove', 'generate_day', 'autofill', 'need', 'product', 'stop', 'confirm', 'unconfirm']) expect(PLACE_ACTIONS.has(a)).toBe(true);
    for (const a of ['attend', 'absent', 'send', 'next', 'cancel', 'cancel_requests', 'request_all']) expect(PLACE_ACTIONS.has(a)).toBe(false);
  });
});

import { openDb } from '../src/lib/db';
import { addPerson, getBoard, respond } from '../src/lib/repo';
describe('같은 교대 중복 배치 막기', () => {
  it('한 사람을 같은 날·같은 교대의 다른 공장 표에 또 넣으면 막는다. 다른 교대는 된다', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
    db.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (11,1,'S-1','S-1호','machine',1,'성형',0,0),(21,2,'S-3','S-3호','machine',1,'성형',0,0)").run();
    db.prepare("INSERT INTO people (id, name, grp, work_type, home_factory_id) VALUES (1,'테스트','A','교대',1),(2,'다른사람','B','교대',2)").run();
    const pid = 1;
    const b1 = getBoard('2026-03-02', '주간', 1, db), b2 = getBoard('2026-03-02', '주간', 2, db), b3 = getBoard('2026-03-02', '야간', 2, db);
    addPerson(b1.id, 11, pid, '수동', db);
    expect(() => addPerson(b2.id, 21, pid, '수동', db)).toThrow(/이미 같은 교대/);
    expect(() => addPerson(b3.id, 21, pid, '수동', db)).not.toThrow();
    // 대체 요청을 받았어도 그 사이 같은 교대 다른 자리에 들어갔으면 수락되지 않는다
    db.prepare("INSERT INTO requests (board_id, post_id, person_id, token, status, rank) VALUES (?,21,1,'tok1','발송',1)").run(b2.id);
    const r = respond('tok1', 'accept', db);
    expect(r.ok).toBe(false);
    expect(db.prepare('SELECT COUNT(*) c FROM assignments WHERE board_id=?').get(b2.id)).toEqual({ c: 0 });
  });
});
