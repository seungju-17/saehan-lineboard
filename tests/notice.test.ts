import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { openDb } from '../src/lib/db';
import { DEFAULT_NOTICE, noticeBlocks, noticeSheet, noticeShifts, noticeText } from '../src/lib/notice';

function db() {
  const d = openDb(':memory:');
  d.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1),(2,'F2','2공장',2)").run();
  d.prepare(`INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES
    (1,1,'05','05호기','machine',1,'PET',0,0),(2,1,'PE-1','PE-1','machine',2,'PE',0,0),(3,1,'BOX','BOX&운반','support',3,'PET',0,0),(4,1,'PE BOX','PE BOX&운반','support',4,'PE',0,0),
    (5,1,'OP','OP','op',5,'PET',0,1),(6,1,'기타','교육·선별','etc',6,'PET',0,0),(7,2,'S-1','S-1호','machine',1,'성형',0,0),(8,2,'BOX','BOX&운반','support',2,'지원',0,0)`).run();
  d.prepare(`INSERT INTO people (id, name, grp, work_type, gender, home_factory_id, unit) VALUES
    (1,'가검사','A','교대','F',1,'협력사 A조'),(2,'나피이','A','교대','F',1,'PE 협력사'),(3,'다운반','A','교대','M',1,'교대반'),(4,'라피운','A','교대','M',1,'PE 협력사'),
    (5,'마오피','A','교대','M',1,'교대반'),(6,'바선별','A','교대','M',1,'교대반'),(7,'사이팀','A','교대','F',2,'협력사 A조'),(8,'아이운','A','교대','M',2,'교대반'),(9,'자연차','A','교대','F',1,'협력사 A조')`).run();
  d.prepare("INSERT INTO boards (id, date, shift, factory_id, note) VALUES (1,'2027-01-08','야간',1,'05호기 금형 교체'),(2,'2027-01-08','야간',2,NULL),(3,'2027-01-09','주간',1,NULL)").run();
  d.prepare(`INSERT INTO assignments (board_id, post_id, person_id) VALUES (1,1,1),(1,2,2),(1,3,3),(1,4,4),(1,5,5),(1,6,6),(1,1,9),(2,7,7),(2,8,8),(3,1,1)`).run();
  d.prepare("INSERT INTO attendance (date, shift, person_id, kind) VALUES ('2027-01-08','야간',9,'연차')").run();
  return d;
}

describe('배치 안내문', () => {
  it('야간에서 열면 다음날 주간까지, 다음날이 주말이면 그날 야간까지. 주간은 그 주간만', () => {
    expect(noticeShifts('2027-01-06', '야간')).toEqual([{ date: '2027-01-06', shift: '야간' }, { date: '2027-01-07', shift: '주간' }]); // 수 → 목
    expect(noticeShifts('2027-01-08', '야간').map((s) => `${s.date} ${s.shift}`)).toEqual(['2027-01-08 야간', '2027-01-09 주간', '2027-01-09 야간']); // 금 → 토 주·야
    expect(noticeShifts('2027-01-11', '주간')).toEqual([{ date: '2027-01-11', shift: '주간' }]); // 월요일 주간
  });
  it('공장·구역·자리로 줄을 나누고, 직책과 연차인 사람은 빼며, 근태와 표 비고를 기타 내용에 적는다', () => {
    const [night, day, sat] = noticeBlocks('2027-01-08', '야간', db());
    const names = (team: string, sex: string, zone: string | null) => night.rows.find((r) => r.team === team && r.sex === sex && r.zone === zone)!.names;
    expect(names('생산1팀', '여', 'PET')).toEqual(['가검사']);
    expect(names('생산1팀', '여', 'PE')).toEqual(['나피이']);
    expect(names('생산1팀', '남', 'PET')).toEqual(['다운반', '바선별']); // BOX&운반 + 교육·선별(남)
    expect(names('생산1팀', '남', 'PE')).toEqual(['라피운']);
    expect(names('생산2팀', '여', null)).toEqual(['사이팀']);
    expect(names('생산2팀', '남', null)).toEqual(['아이운']);
    expect(night.total).toBe(7); // 마오피(OP 직책), 자연차(연차) 빠짐
    expect(night.notes['생산1팀 PET']).toBe('연차 자연차');
    expect(night.notes.기타).toBe('1공장: 05호기 금형 교체');
    expect(day.total).toBe(1);
    expect(day.noBoard).toEqual(['2공장']);
    expect(sat.noBoard).toEqual(['1공장', '2공장']);
  });
  it('글로 복사: 사람이 있는 줄만, 공지사항을 끝에', () => {
    const t = noticeText(noticeBlocks('2027-01-08', '야간', db()), DEFAULT_NOTICE);
    expect(t).toContain('■ 1월 8일 (금) 야간근무 · 총 7명');
    expect(t).toContain('생산1팀 PET 여 품질검사 1명: 가검사');
    expect(t).not.toContain('생산2팀 여 품질검사 0명');
    expect(t).toContain('· 생산1팀 PET: 연차 자연차');
    expect(t).toContain('배치된 사람이 없습니다.');
    expect(t.trim().endsWith('(사무실 / H.P)')).toBe(true);
  });
  it('엑셀: 양식 칸(A 부서 · E 근무자 · L 인원 · M 계 · N 총인원)', () => {
    const ws = noticeSheet(noticeBlocks('2027-01-08', '야간', db()), DEFAULT_NOTICE);
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });
    expect(grid[0][0]).toBe('부 서 별  근 무 자  배 치');
    expect(grid[1][0]).toBe('야간근무'); expect(grid[1][13]).toBe(7);
    const pet = grid.find((r) => r[3] === 'PET' && r[2] === null && r[4] === '가검사')!;
    expect(pet[11]).toBe(1);
    const team1 = grid.find((r) => r[0] === '생산1팀')!;
    expect(team1[12]).toBe(5);
    expect(grid.some((r) => r[0] === '공지사항')).toBe(true);
    expect((ws['!merges'] ?? []).length).toBeGreaterThan(20);
  });
});
