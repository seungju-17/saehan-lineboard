import type { DB } from './db';
import { getDb } from './db';
import { aggregateExperience, rankForSlot, spreadTemps, womenOk, type Person, type SlotCounters, type SpreadLine } from './engine';
import { addDays, groupsOn, todaySeoul, weekRange, type Shift } from './shift';
import { attendanceScores } from './stats';
import { approvedUnavailable, getSettings, isUnavailable, isVacantPost, isWeekend, needFor, people, type UnavailRow } from './repo';
import { typicalHeadcount } from './engine';

/** 라인 배치 짜기 (반장, 그날그날. 한 달 함수는 옛 방식·시험용으로 남겨 둔다).
 *  팀장이 공장별 인원을 나눴으면 이 공장에 온 사람만, 안 나눴으면 그날 출근하는 사람(근무조 교대 인원 → 주간고정(주간만) → 임시) 중에서 라인마다 필요 인원만큼 고른다. 쉬는 조는 쓰지 않는다(그건 대체 요청의 몫).
 *  절대 조건: 라인 불가, 그날 휴가·결근, 승인된 불가일, 이미 그날 다른 자리, 주 최대 시간, 연속 근무 일수.
 *  점수: 직책은 늘 맡던 사람, 라인 숙련·경험, 같은 제품 경험, 이번 달 야간·주말·배치 횟수가 많으면 감점(형평).
 *  근태 점수: 직책을 채운 뒤 출근 조 인원이 남은 라인 자리보다 많으면(비수기·설비 정지·계획 축소), 근태 점수 높은 사람부터 라인에 넣는다. 같은 점수면 입사일 빠른 사람.
 *  점수에서 밀린 사람은 「자리 없는 출근자」로 점수와 함께 알린다. 대체 요청 후보 순서에는 쓰지 않는다.
 *  mode 'fill'은 빈 자리만 채우고, 'redo'는 자동으로 넣었던 자리를 지우고 다시 짠다. 사람이 직접 넣은 자리와 확정된 표는 건드리지 않는다. */
export type GenResult = { boards: number; filled: number; vacant: { date: string; shift: Shift; code: string; missing: number }[]; unplaced: { date: string; shift: Shift; names: string[] }[] };
/** unplaced: 라인이 다 차서 자리가 없는 근무조 출근자. 표에 넣지 않고 알리기만 한다. */

type Ctx = { settings: ReturnType<typeof getSettings>; people: Person[]; rules: Map<number, UnavailRow[]>; skills: Map<number, Map<number, '불가' | '가능' | '숙련'>>; experience: ReturnType<typeof aggregateExperience>; fixedPref: Map<number, Map<number, number>>; score: (personId: number) => number };

function context(factoryId: number, month: string, db: DB): Ctx {
  const skills = new Map<number, Map<number, '불가' | '가능' | '숙련'>>();
  for (const r of db.prepare('SELECT s.person_id, s.post_id, s.level FROM skills s JOIN posts po ON po.id=s.post_id WHERE po.factory_id=?').all(factoryId) as { person_id: number; post_id: number; level: '불가' | '가능' | '숙련' }[]) {
    if (!skills.has(r.person_id)) skills.set(r.person_id, new Map()); skills.get(r.person_id)!.set(r.post_id, r.level);
  }
  const since = addDays(`${month}-01`, -365);
  const hist = db.prepare(`SELECT a.person_id AS personId, a.post_id AS postId, bp.product FROM assignments a JOIN boards b ON b.id=a.board_id
    LEFT JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id WHERE b.factory_id=? AND b.date>=? AND b.date<?`).all(factoryId, since, `${month}-01`) as { personId: number; postId: number; product: string | null }[];
  // 직책 자리(반장·OP 등)는 누가 주로 맡았는지
  const fixedPref = new Map<number, Map<number, number>>();
  for (const r of db.prepare(`SELECT a.post_id, a.person_id, COUNT(*) c FROM assignments a JOIN boards b ON b.id=a.board_id JOIN posts po ON po.id=a.post_id
    WHERE b.factory_id=? AND po.fixed=1 AND b.date>=? GROUP BY a.post_id, a.person_id`).all(factoryId, since) as { post_id: number; person_id: number; c: number }[]) {
    if (!fixedPref.has(r.post_id)) fixedPref.set(r.post_id, new Map()); fixedPref.get(r.post_id)!.set(r.person_id, r.c);
  }
  // 근태 점수 기준일: 오늘(그 달이 이미 끝났으면 그 달 말일)까지 최근 90일
  const [y, m] = month.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const today = todaySeoul();
  const { score } = attendanceScores(today < monthEnd ? today : monthEnd, undefined, db);
  return { score, settings: getSettings(db), people: people(db).map((p) => ({ id: p.id, name: p.name, grp: p.grp, work_type: p.work_type as Person['work_type'], active: p.active, role: p.role, team: p.team, hired_on: p.hired_on ?? null, gender: p.gender })), rules: approvedUnavailable(db), skills, experience: aggregateExperience(hist), fixedPref };
}

/** 이번 달 사람별 누적(형평용): 지금까지 짠 표 기준 */
function counters(month: string, factoryId: number, db: DB): Map<number, SlotCounters> {
  const m = new Map<number, SlotCounters>();
  for (const r of db.prepare(`SELECT DISTINCT a.person_id, b.date, b.shift FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date LIKE ? AND b.factory_id=?`).all(`${month}-%`, factoryId) as { person_id: number; date: string; shift: Shift }[]) {
    const c = m.get(r.person_id) ?? { shifts: 0, nights: 0, weekends: 0 };
    c.shifts++; if (r.shift === '야간') c.nights++; if (isWeekend(r.date)) c.weekends++; m.set(r.person_id, c);
  }
  return m;
}

function consecutiveDaysBefore(personId: number, date: string, db: DB): number {
  let n = 0; let d = addDays(date, -1);
  while (n < 31) {
    const has = db.prepare('SELECT 1 FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.person_id=? AND b.date=? LIMIT 1').get(personId, d);
    if (!has) break; n++; d = addDays(d, -1);
  }
  return n;
}

export type NeedPost = { id: number; code: string; kind: string; unmanned: number; fixed: number; hard: number; product: string | null; need: number | null; stopped: number; vacant: number };
/** 표의 자리마다 필요 인원. null = 이번 교대에 채우지 않는 자리(무인·부동·안 돌리는 라인).
 *  직책은 1명, 지원 자리는 적힌 만큼, 기계 라인은 적힌 값 → 제품 기준 인원 → 지난 표에서 그 제품으로 보통 선 인원. 쓰지는 않고 계산만 한다. */
export function boardNeeds(boardId: number, db: DB = getDb()): { posts: NeedPost[]; needs: Map<number, number | null> } {
  const b = db.prepare('SELECT date, factory_id FROM boards WHERE id=?').get(boardId) as { date: string; factory_id: number };
  const posts = db.prepare(`SELECT po.id, po.code, po.kind, po.unmanned, po.fixed, COALESCE(po.hard,0) hard, bp.product, bp.need, COALESCE(bp.stopped,0) stopped, COALESCE(bp.vacant,0) vacant
    FROM posts po LEFT JOIN board_posts bp ON bp.board_id=? AND bp.post_id=po.id WHERE po.factory_id=? AND po.active=1 ORDER BY po.fixed DESC, po.sort`).all(boardId, b.factory_id) as NeedPost[];
  const std = new Map((db.prepare('SELECT name, need FROM products WHERE factory_id=?').all(b.factory_id) as { name: string; need: number }[]).map((r) => [r.name, r.need]));
  const needs = new Map<number, number | null>();
  for (const po of posts) {
    let need: number | null;
    if (po.stopped || po.unmanned) need = null;
    else if (po.fixed) need = 1;
    else if (po.kind !== 'machine') need = po.need ?? 0;
    else if (!po.product && !(po.need ?? 0)) need = null;
    else if (po.need !== null) need = po.need;
    else if (po.product && std.has(po.product)) need = std.get(po.product)!;
    else {
      const counts = po.product ? (db.prepare(`SELECT COUNT(DISTINCT a.person_id) c FROM assignments a JOIN boards bo ON bo.id=a.board_id JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id
        WHERE a.post_id=? AND bp.product=? AND bo.date<? GROUP BY a.board_id`).all(po.id, po.product, b.date) as { c: number }[]).map((r) => r.c) : [];
      need = typicalHeadcount(counts, 1);
    }
    needs.set(po.id, need);
  }
  return { posts, needs };
}

/** 표 하나 짜기. 반환: 채운 수, 못 채운 자리, 배치 못 한 출근자 */
export function generateDay(boardId: number, mode: 'fill' | 'redo', db: DB = getDb(), ctx?: Ctx): { filled: number; vacant: { code: string; missing: number }[]; unplaced: string[]; skippedWaiting: number; noPlan: boolean } {
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number; status: string };
  if (b.status === '확정') return { filled: 0, vacant: [], unplaced: [], skippedWaiting: 0, noPlan: false };
  // 생산 계획(제품이나 필요 인원)이 하나도 없는 날은 짜지 않는다. 직책만 채워 넣으면 빈 날이 짠 것처럼 보인다.
  const planned = db.prepare("SELECT 1 FROM board_posts WHERE board_id=? AND ((product IS NOT NULL AND product<>'') OR COALESCE(need,0)>0) LIMIT 1").get(boardId);
  const hasPeople = (db.prepare('SELECT COUNT(*) c FROM assignments WHERE board_id=?').get(boardId) as { c: number }).c > 0;
  if (!planned && !hasPeople) return { filled: 0, vacant: [], unplaced: [], skippedWaiting: 0, noPlan: true };
  const c = ctx ?? context(b.factory_id, b.date.slice(0, 7), db);
  if (mode === 'redo') db.prepare("DELETE FROM assignments WHERE board_id=? AND source='자동'").run(boardId);
  const month = b.date.slice(0, 7);
  // 그날 이 교대에 출근하는 조. 팀마다 달력이 하루씩 다르다(PET / PE / 2공장)
  const onDutyOf = (p: Person): string => { const g = groupsOn(b.date, p.team); return b.shift === '주간' ? g.day : g.night; };
  // 그날 못 서는 사람: 결근·연차·병가 기록, 승인된 휴가, 불가일, 이미 그날 다른 표에 선 사람
  const out = new Set<number>();
  for (const r of db.prepare("SELECT person_id FROM attendance WHERE date=? AND kind IN ('결근','연차','병가')").all(b.date) as { person_id: number }[]) out.add(r.person_id);
  for (const r of db.prepare("SELECT person_id FROM leave_requests WHERE date=? AND status='승인' AND (shift=? OR kind='연차' OR kind='병가')").all(b.date, b.shift) as { person_id: number }[]) out.add(r.person_id);
  for (const r of db.prepare('SELECT a.person_id FROM assignments a JOIN boards bo ON bo.id=a.board_id WHERE bo.date=? AND a.board_id<>?').all(b.date, boardId) as { person_id: number }[]) out.add(r.person_id);
  const w = weekRange(b.date);
  const hoursSoFar = new Map<number, number>();
  for (const r of db.prepare('SELECT a.person_id, COUNT(DISTINCT bo.date || bo.shift) c FROM assignments a JOIN boards bo ON bo.id=a.board_id WHERE bo.date BETWEEN ? AND ? AND a.board_id<>? GROUP BY a.person_id').all(w.from, b.date, boardId) as { person_id: number; c: number }[]) hoursSoFar.set(r.person_id, r.c * c.settings.shift_hours);
  const overHours = (id: number): boolean => (hoursSoFar.get(id) ?? 0) + c.settings.shift_hours > c.settings.week_max_hours;
  const can = (p: Person): boolean => {
    if (out.has(p.id) || isUnavailable(c.rules.get(p.id), b.date, b.shift)) return false;
    if (overHours(p.id) && c.settings.week_limit_warn !== 1) return false; // 경고만이면 빼지 않고 맨 뒤로(rankOf)
    if (consecutiveDaysBefore(p.id, b.date, db) >= c.settings.max_consecutive_days) return false;
    return true;
  };
  // 출근자 풀: 근무조 교대 인원 → 주간고정(주간) → 임시. 이 공장 소속을 먼저.
  const home = new Map((db.prepare('SELECT id, home_factory_id FROM people').all() as { id: number; home_factory_id: number | null }[]).map((r) => [r.id, r.home_factory_id]));
  // 팀장이 공장별 인원을 나눴으면(crew) 이 공장에 온 사람만 쓴다. 안 나눈 날은 예전처럼 출근하는 사람 전체(소속 공장 먼저).
  const crewAll = db.prepare('SELECT person_id, factory_id FROM crew WHERE date=? AND shift=?').all(b.date, b.shift) as { person_id: number; factory_id: number }[];
  const crew = crewAll.length ? new Set(crewAll.filter((r) => r.factory_id === b.factory_id).map((r) => r.person_id)) : null;
  const tier = (p: Person): number => crew
    ? (crew.has(p.id) ? (p.work_type === '임시' ? 2 : p.work_type === '주간고정' ? 1 : 0) : 9)
    : (p.work_type === '교대' && p.grp === onDutyOf(p) ? 0 : p.work_type === '주간고정' && b.shift === '주간' ? 1 : p.work_type === '임시' ? 2 : 9) + (home.get(p.id) === b.factory_id ? 0 : 0.5);
  const pool = c.people.filter((p) => tier(p) < 9 && can(p)).sort((a, z) => tier(a) - tier(z));
  const { posts, needs } = boardNeeds(boardId, db);
  const cnt = counters(month, b.factory_id, db);
  // 어려운 라인 돌아가기: 이번 달(이 표 말고) 사람이 그 라인에 선 횟수
  const onPost = new Map<number, Map<number, number>>();
  for (const r of db.prepare('SELECT a.post_id, a.person_id, COUNT(*) c FROM assignments a JOIN boards bo ON bo.id=a.board_id WHERE bo.date LIKE ? AND bo.factory_id=? AND a.board_id<>? GROUP BY a.post_id, a.person_id').all(`${month}-%`, b.factory_id, boardId) as { post_id: number; person_id: number; c: number }[]) {
    if (!onPost.has(r.post_id)) onPost.set(r.post_id, new Map()); onPost.get(r.post_id)!.set(r.person_id, r.c);
  }
  const used = new Set<number>((db.prepare('SELECT person_id FROM assignments WHERE board_id=?').all(boardId) as { person_id: number }[]).map((r) => r.person_id));
  const insert = db.prepare("INSERT OR IGNORE INTO assignments (board_id, post_id, person_id, source, reason) VALUES (?,?,?,'자동',?)");
  let filled = 0; const vacant: { code: string; missing: number }[] = []; let skippedWaiting = 0;
  // 대체 요청이 나가 답을 기다리는 자리는 건드리지 않는다 (수락이 오면 겹친다)
  const waiting = new Set((db.prepare("SELECT DISTINCT post_id FROM requests WHERE board_id=? AND status='발송'").all(boardId) as { post_id: number }[]).map((r) => r.post_id));
  const haveOf = (postId: number): number => (db.prepare('SELECT COUNT(*) c FROM assignments WHERE board_id=? AND post_id=?').get(boardId, postId) as { c: number }).c;
  // 정해지지 않았던 기계 라인 필요 인원은 표에 적어 둔다(표에서 보이고 다시 짜도 같게)
  for (const po of posts) { const need = needs.get(po.id); if (need !== null && need !== undefined && po.kind === 'machine' && po.need === null && need > 0) db.prepare('INSERT INTO board_posts (board_id, post_id, need) VALUES (?,?,?) ON CONFLICT(board_id, post_id) DO UPDATE SET need=excluded.need').run(boardId, po.id, need); }
  // 근태 점수로 고르기: 직책을 채운 뒤, 이 공장 출근 조 인원이 남은 라인 자리보다 많으면 점수 낮은 사람을 뒤로 돌린다(reserve).
  let reserve: Set<number> | null = null;
  const pickByScore = (): Set<number> => {
    const slots = posts.filter((po) => !po.fixed && !waiting.has(po.id)).reduce((t, po) => t + Math.max(0, (needs.get(po.id) ?? 0) - haveOf(po.id)), 0);
    const crew = pool.filter((p) => tier(p) === 0 && !used.has(p.id));
    if (crew.length <= slots) return new Set();
    const shifts = (id: number): number => cnt.get(id)?.shifts ?? 0;
    // 점수가 같으면 입사일 빠른 사람(근속 긴 사람) → 이번 달 덜 선 사람
    const hired = (p: Person): string => p.hired_on ?? '9999-12-31';
    crew.sort((a, z) => c.score(z.id) - c.score(a.id) || hired(a).localeCompare(hired(z)) || shifts(a.id) - shifts(z.id) || a.name.localeCompare(z.name, 'ko'));
    return new Set(crew.slice(slots).map((p) => p.id));
  };
  const rankOf = (id: number): number => tier(c.people.find((p) => p.id === id)!) + (reserve?.has(id) ? 0.25 : 0) + (overHours(id) ? 20 : 0);
  for (const po of posts) {
    const need = needs.get(po.id);
    if (need === null || need === undefined) continue;
    if (!po.fixed && reserve === null) reserve = pickByScore();
    let missing = need - haveOf(po.id);
    if (missing <= 0) continue;
    if (waiting.has(po.id)) { skippedWaiting++; continue; }
    const ranked = rankForSlot({ postId: po.id, product: po.product, pool: pool.filter((p) => !used.has(p.id)), experience: c.experience, skills: c.skills, counters: cnt,
      isNight: b.shift === '야간', isWeekend: isWeekend(b.date), fairNight: c.settings.fair_night === 1, fairWeekend: c.settings.fair_weekend === 1, fixedPreference: c.fixedPref.get(po.id), womenOnly: po.kind === 'machine', rotate: po.hard === 1, monthOnPost: onPost.get(po.id) });
    // 직책 자리는 그 자리를 맡아 본 사람 → 없으면 같은 역할(OP·반장)인 출근자. 기계 라인은 임시 인원을 교대 인원 뒤에
    const roleOk = (pid: number): boolean => { const r = c.people.find((p) => p.id === pid)?.role ?? ''; return po.kind === 'op' ? r === 'OP' : po.kind === 'leader' ? r === '반장' : false; };
    const held = ranked.filter((r) => (c.fixedPref.get(po.id)?.get(r.personId) ?? 0) > 0);
    const order = po.fixed ? (held.length ? held : ranked.filter((r) => roleOk(r.personId))).sort((a, z) => Number(overHours(a.personId)) - Number(overHours(z.personId))) : ranked.sort((a, z) => rankOf(a.personId) - rankOf(z.personId) || z.score - a.score);
    for (const r of order) {
      if (missing <= 0) break;
      const p = c.people.find((x) => x.id === r.personId)!;
      const why = `${p.work_type === '교대' ? `${p.grp}조 ${b.shift}` : p.work_type} · ${r.reason}${reserve?.size && !po.fixed ? ` · 근태 ${c.score(p.id)}점` : ''}${overHours(p.id) ? ` · 주 ${c.settings.week_max_hours}시간 넘음` : ''}`;
      insert.run(boardId, po.id, r.personId, why); used.add(r.personId); filled++; missing--;
      const cc = cnt.get(r.personId) ?? { shifts: 0, nights: 0, weekends: 0 }; cc.shifts++; if (b.shift === '야간') cc.nights++; if (isWeekend(b.date)) cc.weekends++; cnt.set(r.personId, cc);
    }
    if (missing > 0) vacant.push({ code: po.code, missing });
  }
  // 임시(일용직) 인원이 한 라인에 몰리지 않게 교대 인원과 맞바꿔 나눈다 (자동으로 넣은 사람끼리만)
  const machineIds = new Set(posts.filter((po) => po.kind === 'machine' && !po.fixed && (needs.get(po.id) ?? 0) > 0).map((po) => po.id));
  const placed = db.prepare('SELECT post_id, person_id, source FROM assignments WHERE board_id=?').all(boardId) as { post_id: number; person_id: number; source: string }[];
  const byId = new Map(c.people.map((p) => [p.id, p]));
  const lines: SpreadLine[] = [...machineIds].map((postId) => ({ postId, members: placed.filter((a) => a.post_id === postId).map((a) => ({ personId: a.person_id, temp: byId.get(a.person_id)?.work_type === '임시', movable: a.source === '자동' })) }));
  const expCount = new Map<string, number>(); for (const e of c.experience) expCount.set(`${e.personId}|${e.postId}`, (expCount.get(`${e.personId}|${e.postId}`) ?? 0) + e.count);
  const expOn = (pid: number, postId: number): number => expCount.get(`${pid}|${postId}`) ?? 0;
  const canStand = (pid: number, postId: number): boolean => { const lv = c.skills.get(pid)?.get(postId); const p = byId.get(pid); return lv !== '불가' && !!p && womenOk(p, lv, expOn(pid, postId)); };
  const moveTo = db.prepare("UPDATE assignments SET post_id=?, reason=COALESCE(reason,'') || ' · 임시 인원 나눔' WHERE board_id=? AND person_id=? AND post_id=?");
  for (const s of spreadTemps(lines, canStand, expOn)) { moveTo.run(s.to, boardId, s.temp, s.from); moveTo.run(s.from, boardId, s.regular, s.to); }
  // 라인이 다 찼는데 남은 이 공장 근무조 인원은 표에 넣지 않고 「자리 없는 출근자」로 알린다.
  // (「기타」에는 생산 계획에 기타 인원을 적어 둔 만큼만 위에서 채운다.) 담당자가 라인을 더 돌리거나 직접 넣어 정한다.
  const unplaced = pool.filter((p) => !used.has(p.id) && (crew ? crew.has(p.id) : p.work_type === '교대' && p.grp === onDutyOf(p) && home.get(p.id) === b.factory_id)).map((p) => `${p.name} ${c.score(p.id)}점`);
  db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '자동배치', ?)").run(boardId, `${filled}명, 못 채움 ${vacant.length}자리, 자리 없는 출근자 ${unplaced.length}명`);
  return { filled, vacant, unplaced, skippedWaiting, noPlan: false };
}

/** 한 달 전체. 표가 없는 날은 건너뛴다(생산 계획이 있어야 짠다). */
export function generateMonth(month: string, factoryId: number, mode: 'fill' | 'redo', db: DB = getDb()): GenResult {
  const ctx = context(factoryId, month, db);
  const boards = db.prepare("SELECT id, date, shift FROM boards WHERE factory_id=? AND date LIKE ? AND status<>'확정' ORDER BY date, shift").all(factoryId, `${month}-%`) as { id: number; date: string; shift: Shift }[];
  const res: GenResult = { boards: 0, filled: 0, vacant: [], unplaced: [] };
  const run = (): void => {
    for (const b of boards) {
      const planned = db.prepare("SELECT 1 FROM board_posts WHERE board_id=? AND (product IS NOT NULL AND product<>'' OR COALESCE(need,0)>0) LIMIT 1").get(b.id);
      if (!planned) continue;
      const r = generateDay(b.id, mode, db, ctx);
      res.boards++; res.filled += r.filled;
      for (const v of r.vacant) res.vacant.push({ date: b.date, shift: b.shift, ...v });
      if (r.unplaced.length) res.unplaced.push({ date: b.date, shift: b.shift, names: r.unplaced });
    }
  };
  db.prepare('BEGIN').run(); try { run(); db.prepare('COMMIT').run(); } catch (e) { db.prepare('ROLLBACK').run(); throw e; }
  return res;
}
export { isVacantPost, needFor };
