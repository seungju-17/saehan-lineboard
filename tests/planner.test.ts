import { describe, expect, it } from 'vitest';
import { openDb } from '../src/lib/db';
import { generateDay, generateMonth } from '../src/lib/planner';
import { confirmMonth, decideUnavailable, getBoard, listProducts, monthView, removePerson, requestUnavailable, sendRequests, setProduct, setProductNeed, setSettings, setSkill } from '../src/lib/repo';
import { importMonth } from '../src/lib/month-import';
import { groupsOn } from '../src/lib/shift';

/** 1공장 라인 05·07, 직책 OP. A·B·C조 각 2명(교대), 주간고정 1명, 임시 1명. */
function db() {
  const d = openDb(':memory:');
  d.prepare("INSERT INTO factories (id, code, name, sort) VALUES (1,'F1','1공장',1)").run();
  d.prepare("INSERT INTO posts (id, factory_id, code, name, kind, sort, zone, unmanned, fixed) VALUES (5,1,'05','05호기','machine',5,'PET',0,0),(7,1,'07','07호기','machine',7,'PET',0,0),(23,1,'OP','OP','op',23,'PET',0,1),(21,1,'기타','교육·선별','etc',21,'PET',0,0)").run();
  d.prepare(`INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES
    (1,'가A','A','교대','교대반','F',1),(2,'나A','A','교대','교대반','F',1),(3,'다B','B','교대','교대반','F',1),(4,'라B','B','교대','교대반','F',1),
    (5,'마C','C','교대','교대반','F',1),(6,'바C','C','교대','교대반','F',1),(7,'사고정','주전','주간고정','주전반','M',1),(8,'아임시','미정','임시','임시',null,1),(9,'자OP','A','교대','교대반','M',1)`).run();
  // 지난 기록: 자OP는 OP를 늘 맡았고, 가A는 05에 5번
  d.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (1,'2026-10-20','주간',1,'확정')").run();
  d.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (1,5,'1KG')").run();
  d.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (1,23,9,'이력'),(1,5,1,'이력')").run();
  for (let i = 0; i < 4; i++) { d.prepare('INSERT INTO boards (id, date, shift, factory_id, status) VALUES (?,?,?,1,?)').run(10 + i, `2026-10-1${i}`, '주간', '확정'); d.prepare("INSERT INTO board_posts (board_id, post_id, product) VALUES (?,5,'1KG')").run(10 + i); d.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (?,5,1,'이력'),(?,23,9,'이력')").run(10 + i, 10 + i); }
  return d;
}
/** 2026-11에서 A조가 주간인 첫 날 */
function aDay(): string { for (let n = 1; n <= 12; n++) { const date = `2026-11-${String(n).padStart(2, '0')}`; if (groupsOn(date).day === 'A') return date; } throw new Error(); }

describe('월 근무표 짜기', () => {
  it('생산 계획(제품·인원)이 있는 표에 그날 근무조 사람을 숙련·경험 순으로 채우고 이유를 남긴다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    const r = generateDay(b.id, 'fill', d);
    const after = getBoard(date, '주간', 1, d);
    const names = (pid: number) => after.assignments.filter((a) => a.post_id === pid).map((a) => a.name).sort();
    expect(r.filled).toBe(4); // 05 두 명, 07 한 명, OP 한 명
    expect(names(5)).toContain('가A'); // 05 경험자
    expect(names(23)).toEqual(['자OP']); // 직책은 늘 맡던 사람
    expect(after.assignments.every((a) => ['가A', '나A', '자OP', '사고정', '아임시'].includes(a.name))).toBe(true); // 쉬는 조(B·C)는 안 쓴다
    expect(after.assignments.find((a) => a.name === '가A')?.reason).toContain('이 라인 5회');
    expect(after.assignments.every((a) => a.source === '자동')).toBe(true);
    expect(r.vacant).toEqual([]);
  });
  it('불가 라인·승인된 불가일은 빼고, 사람이 모자라면 못 채운 자리로 남긴다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 3 }], {}, d);
    setSkill(1, 5, '불가', d); // 가A는 05 불가
    const u = requestUnavailable(2, { kind: '요일', weekday: new Date(`${date}T00:00:00Z`).getUTCDay(), shift: '주간' }, d); decideUnavailable(u.id!, true, null, '팀장', d); // 나A는 그 요일 주간 불가
    const b = getBoard(date, '주간', 1, d);
    const r = generateDay(b.id, 'fill', d);
    const after = getBoard(date, '주간', 1, d);
    const names = after.assignments.filter((a) => a.post_id === 5).map((a) => a.name);
    expect(names).not.toContain('가A'); expect(names).not.toContain('나A');
    expect(r.vacant.length + names.length >= 1).toBe(true);
    expect(r.vacant.find((v) => v.code === '05')?.missing ?? 0).toBe(3 - names.length);
  });
  it('다시 짜기는 자동 자리만 바꾸고 직접 넣은 자리는 둔다 · 월 단위 짜기·보기·확정', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    d.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (?,5,2,'수동')").run(b.id); // 나A 직접 넣음
    const r = generateMonth('2026-11', 1, 'redo', d);
    expect(r.boards).toBe(1); expect(r.filled).toBe(2); // 05 한 명 더 + OP
    const after = getBoard(date, '주간', 1, d);
    expect(after.assignments.find((a) => a.name === '나A')?.source).toBe('수동');
    const cell = monthView('2026-11', 1, d).find((c) => c.date === date && c.shift === '주간')!;
    expect(cell.status).toBe('초안'); expect(cell.workers).toBe(3); expect(cell.vacant).toBe(0); expect(cell.auto).toBe(2);
    const c = confirmMonth('2026-11', 1, d);
    expect(c.boards).toBe(1); expect(c.notified).toBe(3);
    expect(monthView('2026-11', 1, d).find((x) => x.date === date && x.shift === '주간')!.status).toBe('확정');
    // 확정 뒤 빼면 그 사람에게 변경 알림
    removePerson(b.id, 5, 2, false, d);
    const msg = d.prepare("SELECT body FROM messages WHERE person_id=2 AND kind='변경' ORDER BY id DESC LIMIT 1").get() as { body: string } | undefined;
    expect(msg?.body).toContain('빠졌습니다');
  });
  it('제품별 표준 인원을 정하면 제품을 고를 때 그 인원이 필요 인원이 된다', () => {
    const d = db(); const date = aDay();
    const b = getBoard(date, '주간', 1, d);
    setProduct(b.id, 5, '1KG', d);
    expect(getBoard(date, '주간', 1, d).posts.find((p) => p.id === 5)?.need).toBe(1); // 05에 1KG 기록상 1명
    setProductNeed(1, '1KG', 3, d);
    setProduct(b.id, 5, '옹기', d); setProduct(b.id, 5, '1KG', d);
    expect(getBoard(date, '주간', 1, d).posts.find((p) => p.id === 5)?.need).toBe(3);
    setProduct(b.id, 7, '1KG', d); // 기록 없는 라인도 표준 인원
    expect(getBoard(date, '주간', 1, d).posts.find((p) => p.id === 7)?.need).toBe(3);
    expect(listProducts(1, d).find((p) => p.name === '1KG')?.need).toBe(3);
  });

  it('생산 계획이 없는 날은 짜지 않고, 대체 요청을 기다리는 자리는 건드리지 않는다', () => {
    const d = db(); const date = aDay();
    const empty = getBoard(date, '주간', 1, d);
    expect(generateDay(empty.id, 'fill', d)).toMatchObject({ filled: 0, noPlan: true });
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 1 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    d.prepare("INSERT INTO requests (board_id, post_id, person_id, rank, reason, token, expires_at) VALUES (?,5,3,1,'테스트','t-wait',datetime('now','+1 hour'))").run(b.id); // 05에 요청이 나가 답을 기다리는 중
    void sendRequests;
    const r = generateDay(b.id, 'fill', d);
    expect(r.skippedWaiting).toBe(1);
    expect(getBoard(date, '주간', 1, d).assignments.filter((a) => a.post_id === 5).length).toBe(0);
  });
});

describe('근태 점수로 인력 배치 우선순위', () => {
  const att = (d: ReturnType<typeof db>, date: string, pid: number, kind: string) => d.prepare("INSERT INTO attendance (date, shift, person_id, kind) VALUES (?,'주간',?,?)").run(date, pid, kind);
  it('출근 조 인원이 자리보다 많으면 근태 점수 높은 사람부터 넣고, 밀린 사람은 점수와 함께 알린다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 }], {}, d); // 라인 자리 1, A조 출근 2명(가A·나A) + 직책 자OP
    att(d, '2026-10-25', 1, '결근'); att(d, '2026-10-26', 1, '결근'); // 가A 60점, 나A 80점
    const b = getBoard(date, '주간', 1, d);
    const r = generateDay(b.id, 'fill', d);
    const after = getBoard(date, '주간', 1, d);
    expect(after.assignments.filter((a) => a.post_id === 7).map((a) => a.name)).toEqual(['나A']);
    expect(after.assignments.find((a) => a.name === '나A')?.reason).toContain('근태 80점');
    expect(r.unplaced).toEqual(['가A 60점']);
  });
  it('경조사·연차는 점수를 깎지 않으므로 우선순위도 내려가지 않는다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 }], {}, d);
    att(d, '2026-10-25', 1, '경조사'); att(d, '2026-10-26', 1, '경조사'); att(d, '2026-10-27', 1, '연차');
    att(d, '2026-10-25', 2, '결근'); // 나A 70점
    const r = generateDay(getBoard(date, '주간', 1, d).id, 'fill', d);
    expect(getBoard(date, '주간', 1, d).assignments.filter((a) => a.post_id === 7).map((a) => a.name)).toEqual(['가A']);
    expect(r.unplaced).toEqual(['나A 70점']);
  });
  it('점수가 같으면 입사일이 빠른(근속이 긴) 사람부터', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 }], {}, d);
    d.prepare("UPDATE people SET hired_on='2025-06-01' WHERE id=1").run(); d.prepare("UPDATE people SET hired_on='2019-03-02' WHERE id=2").run();
    const r = generateDay(getBoard(date, '주간', 1, d).id, 'fill', d);
    expect(getBoard(date, '주간', 1, d).assignments.filter((a) => a.post_id === 7).map((a) => a.name)).toEqual(['나A']);
    expect(r.unplaced).toEqual(['가A 80점']);
  });
  it('자리가 넉넉하면 점수와 상관없이 모두 넣는다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }], {}, d);
    for (const day of ['2026-10-25', '2026-10-26', '2026-10-27']) att(d, day, 1, '결근');
    const r = generateDay(getBoard(date, '주간', 1, d).id, 'fill', d);
    const names = getBoard(date, '주간', 1, d).assignments.filter((a) => a.post_id === 5).map((a) => a.name).sort();
    expect(names).toEqual(['가A', '나A']);
    expect(r.unplaced).toEqual([]);
  });
});

describe('성별 업무와 임시 인원 나누기', () => {
  it('남자는 해 본 적 없는 품질검사(기계) 라인에 자동으로 넣지 않는다. 여자·성별 모름은 넣는다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 2 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 2 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    const r = generateDay(b.id, 'fill', d);
    const after = getBoard(date, '주간', 1, d);
    const onMachine = after.assignments.filter((a) => a.post_id === 5 || a.post_id === 7).map((a) => a.name);
    expect(onMachine).not.toContain('사고정'); // 주간고정 남자
    expect(onMachine).toContain('아임시'); // 성별 모름
    expect(r.vacant.reduce((t, v) => t + v.missing, 0)).toBe(1);
  });
  it('남자도 그 라인 숙련도를 정해 두면 넣는다', () => {
    const d = db(); const date = aDay();
    importMonth([{ date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 4 }], {}, d);
    setSkill(7, 7, '가능', d);
    const b = getBoard(date, '주간', 1, d);
    generateDay(b.id, 'fill', d);
    expect(getBoard(date, '주간', 1, d).assignments.filter((a) => a.post_id === 7).map((a) => a.name)).toContain('사고정');
  });
  it('임시 인원이 한 라인에 몰리면 교대 인원과 맞바꿔 나눈다', () => {
    const d = db(); const date = aDay();
    d.prepare("INSERT INTO people (id, name, grp, work_type, unit, gender, home_factory_id) VALUES (10,'차A','A','교대','교대반','F',1),(11,'카A','A','교대','교대반','F',1),(12,'타임시','미정','임시','임시',null,1),(13,'파임시','미정','임시','임시',null,1)").run();
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 3 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 3 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    generateDay(b.id, 'fill', d);
    const after = getBoard(date, '주간', 1, d);
    const temps = (pid: number) => after.assignments.filter((a) => a.post_id === pid && a.work_type === '임시').length;
    expect(temps(5) + temps(7)).toBe(2);
    expect(Math.abs(temps(5) - temps(7))).toBeLessThan(2);
    expect(after.assignments.some((a) => a.reason?.includes('임시 인원 나눔'))).toBe(true);
    expect(after.assignments.filter((a) => a.post_id === 5).map((a) => a.name)).toContain('가A'); // 05 경험자는 그대로
  });
});

describe('대체 후보에도 성별 업무 규칙', () => {
  it('품질검사 라인 후보에서 해 본 적 없는 남자는 빠지고, 지원 라인에는 남녀 모두 나온다', async () => {
    const { rankCandidates } = await import('../src/lib/engine');
    const people = [{ id: 1, name: '여', grp: '임시', work_type: '임시' as const, active: 1, gender: 'F' }, { id: 2, name: '남', grp: '임시', work_type: '임시' as const, active: 1, gender: 'M' }];
    const base = { date: '2026-11-10', shift: '주간' as const, product: null, people, experience: [], assignedThatDay: new Set<number>(), recentSubs: new Map(), requireExperience: false, womenPosts: new Set([5]) };
    expect(rankCandidates({ ...base, postId: 5 }).map((c) => c.name)).toEqual(['여']);
    expect(rankCandidates({ ...base, postId: 6 }).map((c) => c.name).sort()).toEqual(['남', '여']);
    expect(rankCandidates({ ...base, postId: 5, experience: [{ personId: 2, postId: 5, product: null, count: 1 }] }).map((c) => c.name).sort()).toEqual(['남', '여']);
  });
});

describe('주 최대 시간: 막기와 경고만', () => {
  it('막기(기본)는 후보에서 빼고, 경고만이면 맨 뒤에 넣고 이유에 적는다', async () => {
    const { rankCandidates } = await import('../src/lib/engine');
    const people = [{ id: 1, name: '많이', grp: '임시', work_type: '임시' as const, active: 1, gender: 'F' }, { id: 2, name: '적게', grp: '임시', work_type: '임시' as const, active: 1, gender: 'F' }];
    const experience = [{ personId: 1, postId: 5, product: null, count: 9 }, { personId: 2, postId: 5, product: null, count: 1 }];
    const base = { date: '2026-11-10', shift: '주간' as const, postId: 5, product: null, people, experience, assignedThatDay: new Set<number>(), recentSubs: new Map(), weekHours: new Map([[1, 48], [2, 12]]), shiftHours: 12, maxWeekHours: 52 };
    expect(rankCandidates(base).map((c) => c.name)).toEqual(['적게']);
    const warn = rankCandidates({ ...base, warnHours: true });
    expect(warn.map((c) => c.name)).toEqual(['적게', '많이']); // 경험이 많아도 넘는 사람은 뒤
    expect(warn[1].reasons.join(' ')).toContain('주 52시간 넘음');
  });
  it('자동 배치도 경고만이면 넘는 사람을 넣되 맨 뒤로 하고 이유를 남긴다', () => {
    const d = db(); const date = aDay();
    setSettings({ week_max_hours: 12 }, d); // 한 교대만 서도 넘게
    // 같은 주 앞날에 가A를 한 번 세워 둔다
    const prev = new Date(`${date}T00:00:00Z`); const wd = (prev.getUTCDay() + 6) % 7;
    const mon = new Date(prev.getTime() - wd * 86400000).toISOString().slice(0, 10);
    if (mon !== date) { d.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (90,?,'주간',1,'확정')").run(mon); d.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (90,7,1,'이력')").run(); }
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 1 }], {}, d);
    const b = getBoard(date, '주간', 1, d);
    generateDay(b.id, 'fill', d);
    if (mon !== date) expect(getBoard(date, '주간', 1, d).assignments.some((a) => a.name === '가A')).toBe(false);
    setSettings({ week_limit_warn: 1, week_max_hours: 12 }, d);
    importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 4 }], {}, d);
    generateDay(b.id, 'fill', d);
    const a = getBoard(date, '주간', 1, d).assignments.find((x) => x.name === '가A');
    if (mon !== date) { expect(a).toBeTruthy(); expect(a!.reason).toContain('주 12시간 넘음'); }
  });
});

describe('어려운 라인 돌아가며 맡기기', () => {
  it('어려운 라인으로 정하면 이번 달 그 라인에 많이 선 사람을 뒤로 미룬다', async () => {
    const { setHard, hardLines } = await import('../src/lib/repo');
    const make = (hard: boolean) => {
      const d = db(); const date = aDay();
      // 이번 달 앞날에 가A가 05에 3번 섰다
      for (let i = 0; i < 3; i++) { d.prepare("INSERT INTO boards (id, date, shift, factory_id, status) VALUES (?,?,'야간',1,'확정')").run(70 + i, `2026-11-0${2 + i}`); d.prepare("INSERT INTO assignments (board_id, post_id, person_id, source) VALUES (?,5,1,'이력')").run(70 + i); }
      if (hard) setHard(5, true, d);
      importMonth([{ date, shift: '주간', factory: 1, line: '05', product: '1KG', name: '', need: 1 }, { date, shift: '주간', factory: 1, line: '07', product: '옹기', name: '', need: 1 }], {}, d);
      const b = getBoard(date, '주간', 1, d);
      generateDay(b.id, 'fill', d);
      return { d, a: getBoard(date, '주간', 1, d).assignments.filter((x) => x.post_id === 5) };
    };
    expect(make(false).a.map((x) => x.name)).toEqual(['가A']); // 보통 라인은 경험자
    const { d, a } = make(true);
    expect(a.map((x) => x.name)).toEqual(['나A']); // 어려운 라인은 덜 선 사람
    expect(a[0].reason).toContain('어려운 라인');
    expect(hardLines(d).find((l) => l.id === 5)?.hard).toBe(1);
    expect(setHard(23, true, d)).toBe(false); // 직책 자리는 지정하지 않는다
  });
});
