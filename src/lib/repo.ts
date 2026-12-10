import crypto from 'node:crypto';
import { getDb, type DB } from './db';
import { addDays, factoryTeam, groupsOn, sameGroupBefore, teamOf, weekRange, type Shift, todaySeoul, fmtKo } from './shift';
import { defaultPassword, hashPassword } from './auth';
import { aggregateExperience, typicalHeadcount, assignmentMessage, rankCandidates, requestMessage, type Person, type SkillLevel, type SkillMap } from './engine';

export type Factory = { id: number; code: string; name: string };
export type Post = { id: number; factory_id: number; code: string; name: string; kind: string; sort: number; zone: string; unmanned: number; fixed: number };
export type PersonRow = Person & { affiliation: string | null; role: string | null; gender: string | null; phone: string | null; home_factory_id: number | null; unit: string; dept?: string | null; job_code?: string | null; hired_on?: string | null };
export type Assignment = { id: number; post_id: number; person_id: number; source: string; reason: string | null; name: string; affiliation: string | null; grp: string; work_type: string; gender: string | null; home_factory_id: number | null; unit: string };
export type AttendanceRow = { person_id: number; kind: string; note: string | null; name: string };
import { DEFAULT_SETTINGS, SETTING_RANGE, VACATING_KINDS, OPTIONAL_KINDS, LEAVE_KINDS, isVacantPost, type AttendanceKind, type LeaveKind, type Settings, type Role } from './rules';
export { ATTENDANCE_KINDS, DEFAULT_SETTINGS, VACATING_KINDS, OPTIONAL_KINDS, LEAVE_KINDS, isVacantPost, needFor, CAN, type AttendanceKind, type LeaveKind, type Settings, type VacancyInput, type Role } from './rules';
export type RequestRow = { id: number; board_id: number; post_id: number; person_id: number; vacated_person_id: number | null; rank: number; reason: string | null; status: string; token: string; channel: string; sent_at: string; expires_at: string | null; responded_at: string | null; name: string; affiliation: string | null; post_code: string; post_name: string; date: string; shift: Shift; factory_id: number; vacated_name: string | null; vacated_kind: string | null; product: string | null };
export type Board = {
  id: number; date: string; shift: Shift; factory_id: number; status: '초안' | '입안' | '확정'; confirmed_at: string | null; copied_from: string | null; note: string | null; return_note: string | null;
  posts: (Post & { product: string | null; vacant: number; stopped: number; need: number | null })[];
  assignments: Assignment[];
  attendance: AttendanceRow[];
  requests: RequestRow[];
  suggestions: Record<number, { id: number; name: string; affiliation: string | null; hint: string }[]>;
  /** 팀장이 이 공장으로 나눠 보낸 그날 인원. decided=false면 아직 안 나눠서 소속 공장 출근자를 쓴다. */
  crew: { decided: boolean; members: { id: number; name: string; grp: string; work_type: string; gender: string | null; placed: boolean }[] };
};

const token = (): string => crypto.randomBytes(12).toString('hex');

export function factories(db: DB = getDb()): Factory[] { return db.prepare('SELECT id, code, name FROM factories ORDER BY sort').all() as Factory[]; }
export function factoryName(id: number, db: DB = getDb()): string { return (db.prepare('SELECT name FROM factories WHERE id=?').get(id) as { name: string } | undefined)?.name ?? ''; }
export function posts(factoryId: number, db: DB = getDb()): Post[] {
  return db.prepare('SELECT id, factory_id, code, name, kind, sort, zone, unmanned, fixed FROM posts WHERE factory_id=? AND active=1 ORDER BY sort').all(factoryId) as Post[];
}
export function people(db: DB = getDb(), activeOnly = true): PersonRow[] {
  return (db.prepare(`SELECT id, name, affiliation, grp, work_type, role, gender, phone, home_factory_id, active, unit, dept, job_code, hired_on FROM people ${activeOnly ? 'WHERE active=1' : ''} ORDER BY name`).all() as PersonRow[]).map((r) => ({ ...r, team: teamOf(r) }));
}
export function findOrCreatePerson(name: string, factoryId: number | null, db: DB = getDb()): { id: number; created: boolean } {
  const clean = name.replace(/\s+/g, '');
  const row = db.prepare("SELECT id FROM people WHERE replace(name,' ','')=? AND active=1 ORDER BY (work_type<>'임시') DESC LIMIT 1").get(clean) as { id: number } | undefined;
  if (row) return { id: row.id, created: false };
  const r = db.prepare('INSERT INTO people (name, grp, work_type, role, home_factory_id) VALUES (?, \'미정\', \'임시\', \'미정\', ?)').run(clean, factoryId);
  return { id: Number(r.lastInsertRowid), created: true };
}
export function listPosts(db: DB = getDb()): { factory: number; code: string; name: string }[] {
  return (db.prepare('SELECT factory_id factory, code, name FROM posts ORDER BY factory_id, sort').all() as { factory: number; code: string; name: string }[]);
}
/** 어려운 라인 지정용: 기계 라인 목록과 지정 여부 */
export type HardLine = { id: number; factory: number; code: string; name: string; zone: string; hard: number };
export function hardLines(db: DB = getDb()): HardLine[] {
  return db.prepare("SELECT id, factory_id factory, code, name, zone, COALESCE(hard,0) hard FROM posts WHERE kind='machine' AND active=1 AND unmanned=0 ORDER BY factory_id, sort").all() as HardLine[];
}
/** 어려운 라인으로 정하거나 푼다. 자동 배치가 이 라인은 이번 달 많이 선 사람을 뒤로 미뤄 돌아가며 맡게 한다. */
export function setHard(postId: number, hard: boolean, db: DB = getDb()): boolean {
  return db.prepare("UPDATE posts SET hard=? WHERE id=? AND kind='machine'").run(hard ? 1 : 0, postId).changes > 0;
}
export function ensureToken(personId: number, db: DB = getDb()): string {
  const r = db.prepare('SELECT token FROM people WHERE id=?').get(personId) as { token: string | null };
  if (r.token) return r.token;
  const t = token(); db.prepare('UPDATE people SET token=? WHERE id=?').run(t, personId); return t;
}

export function isWeekend(date: string): boolean { const d = new Date(date + 'T00:00:00Z').getUTCDay(); return d === 0 || d === 6; }

function boardRow(date: string, shift: Shift, factoryId: number, db: DB): { id: number; status: '초안' | '입안' | '확정'; confirmed_at: string | null; copied_from: string | null; note: string | null; return_note: string | null } | undefined {
  return db.prepare('SELECT id, status, confirmed_at, copied_from, note, return_note FROM boards WHERE date=? AND shift=? AND factory_id=?').get(date, shift, factoryId) as never;
}

/** 보드가 없으면 직전 보드를 복사해 만든다 (버튼 없음). */
/** 표가 없으면 빈 표를 만든다. 받은 월 근무표가 없는 날은 비어 있다(저절로 복사하지 않는다). */
export function ensureBoard(date: string, shift: Shift, factoryId: number, db: DB = getDb()): number {
  const ex = boardRow(date, shift, factoryId, db);
  if (ex) return ex.id;
  return Number(db.prepare('INSERT INTO boards (date, shift, factory_id) VALUES (?,?,?)').run(date, shift, factoryId).lastInsertRowid);
}

/** (화면에서는 쓰지 않음 · 테스트와 자료 준비용) 빈 표에 지난 표를 복사해 온다. "같은 조가 같은 근무를 한 날"의 표에서 교대 인원을, 가장 최근 표에서 제품·주간고정·임시 인원을 가져온다.
 *  사람이 이미 있는 표나 확정된 표에는 아무것도 하지 않는다. 배치표는 월 근무표 올리기로 채우고, 받은 표가 없는 날은 비워 둔다. */
export function copyPrevious(boardId: number, db: DB = getDb()): { from: string | null; people: number } {
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number; status: string } | undefined;
  if (!b || b.status === '확정') return { from: null, people: 0 };
  if ((db.prepare('SELECT COUNT(*) c FROM assignments WHERE board_id=?').get(boardId) as { c: number }).c > 0) return { from: null, people: 0 };
  const { date, shift, factory_id: factoryId } = b; const id = boardId;
  // 가장 최근 표 60장을 본다. 자료 공백이 길어도 마지막 표에서 복사한다. 비어 있는 표(사람 없음)는 원본에서 뺀다.
  const all = db.prepare('SELECT id, date FROM boards WHERE shift=? AND factory_id=? AND date<? AND EXISTS (SELECT 1 FROM assignments a WHERE a.board_id=boards.id) ORDER BY date DESC LIMIT 60').all(shift, factoryId, date) as { id: number; date: string }[];
  // 휴일(토·일)은 최소 인원으로 돌아가므로 지난 휴일 표를 기준으로 삼는다.
  const wk = isWeekend(date);
  const pool = wk ? all.filter((r) => isWeekend(r.date)) : all.filter((r) => !isWeekend(r.date));
  const recent = (pool.length ? pool : all).slice(0, 14);
  const latest = recent[0];
  const srcDate = sameGroupBefore(date, shift, recent.map((r) => r.date), factoryTeam(factoryId));
  const src = recent.find((r) => r.date === srcDate) ?? latest;
  if (!src || !latest) return { from: null, people: 0 };
  db.prepare('DELETE FROM board_posts WHERE board_id=?').run(id);
  db.prepare('UPDATE boards SET copied_from=? WHERE id=?').run(src.date, id);
  // 제품은 지난 표에서 실제로 돌린 라인(사람이 있었고 부동이 아닌)과 무인 라인만 가져온다. 안 돌린 라인은 엑셀처럼 빈 줄로 시작한다.
  db.prepare(`INSERT INTO board_posts (board_id, post_id, product, vacant, need) SELECT ?, bp.post_id,
    CASE WHEN COALESCE(bp.stopped,0)=0 AND (po.unmanned=1 OR EXISTS (SELECT 1 FROM assignments a WHERE a.board_id=bp.board_id AND a.post_id=bp.post_id)) THEN bp.product ELSE NULL END, 0, bp.need
    FROM board_posts bp JOIN posts po ON po.id=bp.post_id WHERE bp.board_id=?`).run(id, latest.id);
  db.prepare(`INSERT OR IGNORE INTO assignments (board_id, post_id, person_id, source) SELECT ?, a.post_id, a.person_id, '복사' FROM assignments a JOIN people p ON p.id=a.person_id WHERE a.board_id=? AND p.work_type='교대'`).run(id, src.id);
  db.prepare(`INSERT OR IGNORE INTO assignments (board_id, post_id, person_id, source) SELECT ?, a.post_id, a.person_id, '복사' FROM assignments a JOIN people p ON p.id=a.person_id WHERE a.board_id=? AND p.work_type<>'교대'`).run(id, latest.id);
  // 사람이 복사되지 않은 유인 라인은 오늘 안 돌리는 것으로 보고 제품도 비운다 (제품은 최근 표, 사람은 같은 조 표에서 오므로 어긋날 수 있다)
  db.prepare(`UPDATE board_posts SET product=NULL, need=NULL WHERE board_id=? AND post_id IN (SELECT po.id FROM posts po WHERE po.kind='machine' AND po.unmanned=0)
    AND NOT EXISTS (SELECT 1 FROM assignments a WHERE a.board_id=board_posts.board_id AND a.post_id=board_posts.post_id)`).run(id);
  // 반대로 사람은 왔는데 최근 표에 제품이 없던 라인은 사람을 데려온 표(같은 조 표)의 제품을 쓴다. 사람만 있고 제품이 빈 줄이 생기지 않게.
  db.prepare(`INSERT OR IGNORE INTO board_posts (board_id, post_id) SELECT DISTINCT ?, post_id FROM assignments WHERE board_id=?`).run(id, id);
  db.prepare(`UPDATE board_posts SET product=(SELECT s.product FROM board_posts s WHERE s.board_id=? AND s.post_id=board_posts.post_id AND COALESCE(s.stopped,0)=0)
    WHERE board_id=? AND (product IS NULL OR product='') AND post_id IN (SELECT po.id FROM posts po WHERE po.kind='machine' AND po.unmanned=0)
    AND EXISTS (SELECT 1 FROM assignments a WHERE a.board_id=board_posts.board_id AND a.post_id=board_posts.post_id)`).run(src.id, id);
  // 필요 인원 = 복사돼 들어온 인원
  db.prepare('UPDATE board_posts SET need=COALESCE(NULLIF((SELECT COUNT(*) FROM assignments a WHERE a.board_id=board_posts.board_id AND a.post_id=board_posts.post_id), 0), need) WHERE board_id=?').run(id);
  db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '복사', ?)").run(id, src.id === latest.id ? src.date : `교대 ${src.date} · 그 외 ${latest.date}`);
  const people = (db.prepare('SELECT COUNT(DISTINCT person_id) c FROM assignments WHERE board_id=?').get(id) as { c: number }).c;
  return { from: src.date, people };
}

/** 달력용: 그 달에 있는 표의 상태·근무 인원·빈 자리 수 */
export function monthSummary(month: string, shift: Shift, factoryId: number, db: DB = getDb()): { date: string; status: string; vacant: number; workers: number }[] {
  const rows = db.prepare('SELECT id, date, status FROM boards WHERE shift=? AND factory_id=? AND date LIKE ? ORDER BY date').all(shift, factoryId, `${month}-%`) as { id: number; date: string; status: string }[];
  const ps = posts(factoryId, db);
  return rows.map((b) => {
    const bp = new Map((db.prepare('SELECT post_id, product, vacant, stopped, need FROM board_posts WHERE board_id=?').all(b.id) as { post_id: number; product: string | null; vacant: number; stopped: number; need: number | null }[]).map((r) => [r.post_id, r]));
    const cnt = new Map<number, number>();
    let workers = 0;
    const seen = new Set<number>();
    for (const r of db.prepare('SELECT post_id, person_id FROM assignments WHERE board_id=?').all(b.id) as { post_id: number; person_id: number }[]) { cnt.set(r.post_id, (cnt.get(r.post_id) ?? 0) + 1); if (!seen.has(r.person_id)) { seen.add(r.person_id); workers++; } }
    const vacant = ps.filter((p) => { const x = bp.get(p.id); return isVacantPost({ kind: p.kind, unmanned: p.unmanned, product: x?.product ?? null, vacant: x?.vacant ?? 0, stopped: x?.stopped ?? 0, need: x?.need ?? null }, cnt.get(p.id) ?? 0); }).length;
    return { date: b.date, status: b.status, vacant, workers };
  });
}
export function getBoard(date: string, shift: Shift, factoryId: number, db: DB = getDb()): Board {
  const id = ensureBoard(date, shift, factoryId, db);
  expireDue(db);
  const b = boardRow(date, shift, factoryId, db)!;
  const ps = posts(factoryId, db);
  const bp = new Map((db.prepare('SELECT post_id, product, vacant, stopped, need FROM board_posts WHERE board_id=?').all(id) as { post_id: number; product: string | null; vacant: number; stopped: number; need: number | null }[]).map((r) => [r.post_id, r]));
  const assignments = db.prepare(`SELECT a.id, a.post_id, a.person_id, a.source, a.reason, p.name, p.affiliation, p.grp, p.work_type, p.gender, p.home_factory_id, p.unit
    FROM assignments a JOIN people p ON p.id=a.person_id WHERE a.board_id=? ORDER BY a.id`).all(id) as Assignment[];
  const requests = requestsFor(`r.board_id=${id}`, db);
  const attendance = db.prepare('SELECT t.person_id, t.kind, t.note, p.name FROM attendance t JOIN people p ON p.id=t.person_id WHERE t.date=? AND t.shift=? ORDER BY t.id').all(date, shift) as AttendanceRow[];
  return {
    id, date, shift, factory_id: factoryId, status: b.status, confirmed_at: b.confirmed_at, copied_from: b.copied_from, note: b.note, return_note: b.return_note,
    posts: ps.map((p) => ({ ...p, product: bp.get(p.id)?.product ?? null, vacant: bp.get(p.id)?.vacant ?? 0, stopped: bp.get(p.id)?.stopped ?? 0, need: bp.get(p.id)?.need ?? null })),
    assignments, requests, attendance, suggestions: suggestionsFor(date, shift, factoryId, ps, assignments, db), crew: crewOfBoard(date, shift, factoryId, assignments, db),
  };
}
function crewOfBoard(date: string, shift: Shift, factoryId: number, assignments: Assignment[], db: DB): Board['crew'] {
  const decided = !!db.prepare('SELECT 1 FROM crew WHERE date=? AND shift=? LIMIT 1').get(date, shift);
  if (!decided) return { decided, members: [] };
  const placed = new Set(assignments.map((a) => a.person_id));
  const out = new Set((db.prepare("SELECT person_id FROM attendance WHERE date=? AND shift=? AND kind IN ('결근','연차','병가','경조사')").all(date, shift) as { person_id: number }[]).map((r) => r.person_id));
  const rows = db.prepare('SELECT p.id, p.name, p.grp, p.work_type, p.gender FROM crew c JOIN people p ON p.id=c.person_id WHERE c.date=? AND c.shift=? AND c.factory_id=? ORDER BY p.work_type, p.grp, p.name').all(date, shift, factoryId) as { id: number; name: string; grp: string; work_type: string; gender: string | null }[];
  return { decided, members: rows.filter((r) => !out.has(r.id)).map((r) => ({ ...r, placed: placed.has(r.id) })) };
}

function requestsFor(where: string, db: DB): RequestRow[] {
  return db.prepare(`SELECT r.*, p.name, p.affiliation, po.code AS post_code, po.name AS post_name, b.date, b.shift, b.factory_id, v.name AS vacated_name, t.kind AS vacated_kind, bp.product
    FROM requests r JOIN people p ON p.id=r.person_id JOIN posts po ON po.id=r.post_id JOIN boards b ON b.id=r.board_id LEFT JOIN people v ON v.id=r.vacated_person_id LEFT JOIN attendance t ON t.date=b.date AND t.shift=b.shift AND t.person_id=r.vacated_person_id LEFT JOIN board_posts bp ON bp.board_id=r.board_id AND bp.post_id=r.post_id
    WHERE ${where} ORDER BY r.sent_at DESC, r.rank`).all() as RequestRow[];
}
export function allRequests(db: DB = getDb()): RequestRow[] { expireDue(db); return requestsFor('1=1', db).slice(0, 400); }

export function getSettings(db: DB = getDb()): Settings {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]) {
    if (r.key in out) { const n = Number(r.value); if (Number.isFinite(n)) out[r.key as keyof Settings] = n; }
  }
  return out;
}
export function setSettings(patch: Partial<Settings>, db: DB = getDb()): Settings {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (patch[k] === undefined) continue;
    const n = Number(patch[k]); const [lo, hi] = SETTING_RANGE[k];
    if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${k}: ${lo}~${hi} 사이 정수여야 합니다`);
    up.run(k, String(n));
  }
  return getSettings(db);
}
/** 이번 주(월~일) 사람별 근무시간. 배치된 교대 수 × 한 교대 시간. 공장 구분 없이 센다. */
/** 이번 주(월~일) 그날까지 선 교대 수 × 교대 시간. 그날 뒤에 잡힌 표(받아 둔 월 근무표)는 아직 선 게 아니므로 세지 않는다. */
export function weekHoursFor(date: string, db: DB = getDb(), shiftHours = getSettings(db).shift_hours): Map<number, number> {
  const w = { from: weekRange(date).from, to: date };
  const out = new Map<number, number>();
  for (const r of db.prepare('SELECT a.person_id, COUNT(DISTINCT b.date || b.shift) c FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date BETWEEN ? AND ? GROUP BY a.person_id').all(w.from, w.to) as { person_id: number; c: number }[]) out.set(r.person_id, r.c * shiftHours);
  return out;
}

/** 후보 계산에 필요한 경험·가용 정보 */
/** 그 공장 라인들의 숙련도 표: person → post → 수준 */
function skillMap(factoryId: number, db: DB): SkillMap {
  const m: SkillMap = new Map();
  for (const r of db.prepare('SELECT s.person_id, s.post_id, s.level FROM skills s JOIN posts po ON po.id=s.post_id WHERE po.factory_id=?').all(factoryId) as { person_id: number; post_id: number; level: SkillLevel }[]) {
    if (!m.has(r.person_id)) m.set(r.person_id, new Map()); m.get(r.person_id)!.set(r.post_id, r.level);
  }
  return m;
}
export type SkillRow = { post_id: number; code: string; name: string; factory_id: number; zone: string; level: SkillLevel | null; count: number };
/** 한 사람의 라인별 숙련도와 그 라인에 선 횟수(전체 기록). 유인 기계 라인만. */
export function personSkills(personId: number, db: DB = getDb()): SkillRow[] {
  return db.prepare(`SELECT po.id post_id, po.code, po.name, po.factory_id, po.zone, s.level,
      (SELECT COUNT(DISTINCT a.board_id) FROM assignments a WHERE a.person_id=? AND a.post_id=po.id) count
    FROM posts po LEFT JOIN skills s ON s.post_id=po.id AND s.person_id=? WHERE po.kind='machine' AND po.unmanned=0 ORDER BY po.factory_id, po.sort`).all(personId, personId) as SkillRow[];
}
/** 숙련도 정하기. null이면 지운다(기록으로만 판단). */
export function setSkill(personId: number, postId: number, level: SkillLevel | null, db: DB = getDb()): void {
  if (level === null) { db.prepare('DELETE FROM skills WHERE person_id=? AND post_id=?').run(personId, postId); return; }
  if (!['불가', '가능', '숙련'].includes(level)) throw new Error('숙련도는 불가·가능·숙련 중 하나');
  db.prepare('INSERT INTO skills (person_id, post_id, level) VALUES (?,?,?) ON CONFLICT(person_id, post_id) DO UPDATE SET level=excluded.level').run(personId, postId, level);
}

/** 여자 업무(품질검사) 라인: 기계 라인. 남자는 그 라인을 해 봤거나 숙련도가 정해진 경우만 후보가 된다(engine.womenOk). */
export function womenPosts(db: DB = getDb()): Set<number> {
  return new Set((db.prepare("SELECT id FROM posts WHERE kind='machine'").all() as { id: number }[]).map((r) => r.id));
}

function rankContext(date: string, shift: Shift, factoryId: number, db: DB) {
  const st = getSettings(db);
  // 경험은 그날 기준 지난 180일. 그 사이에 기록이 없으면(자료 공백·체험판) 가장 최근 기록 180일치를 대신 본다.
  const lastRec = (db.prepare('SELECT MAX(b.date) d FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.factory_id=? AND b.date<?').get(factoryId, date) as { d: string | null }).d;
  const since = lastRec && lastRec < addDays(date, -180) ? addDays(lastRec, -180) : addDays(date, -180), recentSince = addDays(date, -30);
  const hist = db.prepare(`SELECT a.person_id AS personId, a.post_id AS postId, bp.product FROM assignments a JOIN boards b ON b.id=a.board_id
    LEFT JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id WHERE b.factory_id=? AND b.date>=? AND b.date<?`).all(factoryId, since, date) as { personId: number; postId: number; product: string | null }[];
  const today = new Set((db.prepare('SELECT a.person_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date=?').all(date) as { person_id: number }[]).map((r) => r.person_id));
  // 오늘 결근·연차·병가로 빠진 사람은 다른 자리 후보로도 올리지 않는다 (지각·조퇴 등 기록만 한 사람은 그대로 근무 중이라 위에서 이미 걸러진다)
  for (const r of db.prepare("SELECT person_id FROM attendance WHERE date=? AND kind IN ('결근','연차','병가','경조사','반차')").all(date) as { person_id: number }[]) today.add(r.person_id);
  // 본인이 「대체 근무가 어려운 날」로 알리고 승인된 날·요일은 이미 짜 둔 표에서도 대체 요청·자동 배치 후보로 올리지 않는다
  const rules = approvedUnavailable(db); const unavail = new Set<number>();
  for (const [pid, rs] of rules) if (isUnavailable(rs, date, shift)) { unavail.add(pid); today.add(pid); }
  // 반차·조퇴·교육으로 자리를 비우고 요청을 보낸 사람도 그날은 뺀다 (자리에서 빠졌으면 요청 기록이 있다)
  for (const r of db.prepare("SELECT DISTINCT r.vacated_person_id person_id FROM requests r JOIN boards b ON b.id=r.board_id WHERE b.date=? AND r.vacated_person_id IS NOT NULL").all(date) as { person_id: number }[]) today.add(r.person_id);
  const recent = new Map<number, number>();
  for (const r of db.prepare(`SELECT a.person_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.source='대체' AND b.date>=? AND b.date<?`).all(recentSince, date) as { person_id: number }[]) recent.set(r.person_id, (recent.get(r.person_id) ?? 0) + 1);
  return { people: people(db), skills: skillMap(factoryId, db), experience: aggregateExperience(hist), assignedThatDay: today, recentSubs: recent, weekHours: weekHoursFor(date, db, st.shift_hours), shiftHours: st.shift_hours, maxWeekHours: st.week_max_hours, warnHours: st.week_limit_warn === 1, womenPosts: womenPosts(db), unavail };
}

/** 라인별 "+ 이름" 추천: 그 라인 경험자 중 오늘 투입 가능한 사람 */
function suggestionsFor(date: string, shift: Shift, factoryId: number, ps: Post[], assignments: Assignment[], db: DB): Board['suggestions'] {
  const ctx = rankContext(date, shift, factoryId, db);
  const pmap = new Map(ctx.people.map((p) => [p.id, p]));
  const out: Board['suggestions'] = {};
  const assignedHere = new Set(assignments.map((a) => a.person_id));
  for (const p of ps) {
    const c = rankCandidates({ date, shift, postId: p.id, product: null, people: ctx.people, experience: ctx.experience, assignedThatDay: new Set([...ctx.assignedThatDay, ...assignedHere]), recentSubs: ctx.recentSubs, skills: ctx.skills, weekHours: ctx.weekHours, shiftHours: ctx.shiftHours, maxWeekHours: ctx.maxWeekHours, warnHours: ctx.warnHours, womenPosts: ctx.womenPosts, limit: 8 });
    out[p.id] = c.map((x) => ({ id: x.personId, name: x.name, affiliation: pmap.get(x.personId)?.affiliation ?? null, hint: x.reasons.slice(0, 2).join(' · ') }));
  }
  return out;
}

/** 필요 인원 바꾸기. null 이면 기본값으로 돌아간다. */
export function setNeed(boardId: number, postId: number, need: number | null, db: DB = getDb()): void {
  if (need !== null && (!Number.isInteger(need) || need < 0 || need > 20)) throw new Error('필요 인원은 0~20 사이여야 합니다');
  ensureBp(boardId, postId, db);
  db.prepare('UPDATE board_posts SET need=?, vacant=0 WHERE board_id=? AND post_id=?').run(need, boardId, postId);
  db.prepare("INSERT INTO logs (board_id, post_id, action, detail) VALUES (?,?,'인원',?)").run(boardId, postId, need === null ? '기본' : `${need}명`);
  // 필요 인원을 낮춰서 자리가 찼으면 기다리는 요청은 거둔다
  if (need !== null && countAt(boardId, postId, db) >= need) cancelRequests(boardId, postId, null, db);
}
function countAt(boardId: number, postId: number, db: DB): number {
  return (db.prepare('SELECT COUNT(*) c FROM assignments WHERE board_id=? AND post_id=?').get(boardId, postId) as { c: number }).c;
}
/** 라인 부동(세움)/해제. 부동이면 빈 자리로 치지 않고 요청도 닫는다. */
export function setStopped(boardId: number, postId: number, stopped: boolean, db: DB = getDb()): void {
  ensureBp(boardId, postId, db);
  db.prepare('UPDATE board_posts SET stopped=?, vacant=CASE WHEN ? THEN 0 ELSE vacant END WHERE board_id=? AND post_id=?').run(stopped ? 1 : 0, stopped ? 1 : 0, boardId, postId);
  if (stopped) db.prepare("UPDATE requests SET status='취소', responded_at=datetime('now','localtime') WHERE board_id=? AND post_id=? AND status='발송'").run(boardId, postId);
  db.prepare("INSERT INTO logs (board_id, post_id, action) VALUES (?,?,?)").run(boardId, postId, stopped ? '부동' : '부동해제');
}
export function setNote(boardId: number, note: string | null, db: DB = getDb()): void {
  db.prepare('UPDATE boards SET note=? WHERE id=?').run(note && note.trim() ? note.trim() : null, boardId);
}
export type SendResult = { sent: number; candidates: { name: string; reasons: string[] }[] };
/** 근태 표시. 결근·연차·병가는 자리를 비우고 대체 요청. 반차·조퇴·교육은 request=true 일 때만 비우고 요청, 아니면 기록만. 지각은 기록만. kind=null 이면 지움. */
export function setAttendance(boardId: number, postId: number | null, personId: number, kind: AttendanceKind | null, note: string | null, db: DB = getDb(), request?: boolean): SendResult {
  const b = db.prepare('SELECT date, shift FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift };
  if (!kind) { db.prepare('DELETE FROM attendance WHERE date=? AND shift=? AND person_id=?').run(b.date, b.shift, personId); return { sent: 0, candidates: [] }; }
  db.prepare('INSERT INTO attendance (date, shift, person_id, kind, note) VALUES (?,?,?,?,?) ON CONFLICT(date, shift, person_id) DO UPDATE SET kind=excluded.kind, note=excluded.note').run(b.date, b.shift, personId, kind, note);
  db.prepare("INSERT INTO logs (board_id, post_id, person_id, action, detail) VALUES (?,?,?,'근태',?)").run(boardId, postId, personId, kind);
  const send = request ?? VACATING_KINDS.includes(kind);
  if (postId && (VACATING_KINDS.includes(kind) || (send && OPTIONAL_KINDS.includes(kind)))) {
    removePerson(boardId, postId, personId, true, db);
    if (send) return sendRequests(boardId, postId, personId, db);
    // 요청 없이 자리만 비움: 남은 인원으로 충분하다는 뜻이므로 필요 인원을 지금 인원으로 맞춘다
    db.prepare('UPDATE board_posts SET need=COALESCE(need, ?) WHERE board_id=? AND post_id=?').run(countAt(boardId, postId, db), boardId, postId);
  }
  return { sent: 0, candidates: [] };
}
/** (화면에서는 쓰지 않음) 입안. 월 근무표 구조에서는 확정 한 단계만 쓴다. */
export function proposeBoard(boardId: number, db: DB = getDb()): void {
  db.prepare("UPDATE boards SET status='입안', return_note=NULL WHERE id=? AND status='초안'").run(boardId);
  db.prepare("INSERT INTO logs (board_id, action) VALUES (?, '입안')").run(boardId);
}
/** 팀장(1공장은 담당자도)이 입안을 돌려보냄(반려). 사유가 표 머리에 남고 작성자가 고쳐서 다시 입안한다. */
export function returnBoard(boardId: number, note: string | null, db: DB = getDb()): void {
  db.prepare("UPDATE boards SET status='초안', return_note=? WHERE id=? AND status='입안'").run(note && note.trim() ? note.trim() : '사유 없음', boardId);
  db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '반려', ?)").run(boardId, note ?? null);
}

/** 근무자 휴가 신청(연차·반차·병가). 담당자가 승인하면 그날 표에 근태로 들어가고, 자리를 비우는 종류면 대체 요청까지 나간다. */
export type LeaveRow = { id: number; person_id: number; name: string; grp: string; work_type: string; home_factory_id: number | null; date: string; shift: Shift; kind: LeaveKind; note: string | null; status: '신청' | '승인' | '거절'; reply: string | null; decided_by: string | null; created_at: string; decided_at: string | null };
const LEAVE_SELECT = 'SELECT l.*, p.name, p.grp, p.work_type, p.home_factory_id FROM leave_requests l JOIN people p ON p.id=l.person_id';
export function requestLeave(personId: number, date: string, shift: Shift, kind: LeaveKind, note: string | null, db: DB = getDb()): { ok: boolean; message: string; id?: number } {
  if (!LEAVE_KINDS.includes(kind)) return { ok: false, message: '휴가 종류가 올바르지 않습니다' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, message: '날짜가 올바르지 않습니다' };
  const dup = db.prepare("SELECT id FROM leave_requests WHERE person_id=? AND date=? AND shift=? AND status IN ('신청','승인')").get(personId, date, shift);
  if (dup) return { ok: false, message: '같은 날 같은 근무에 이미 신청이 있습니다' };
  const r = db.prepare('INSERT INTO leave_requests (person_id, date, shift, kind, note) VALUES (?,?,?,?,?)').run(personId, date, shift, kind, note && note.trim() ? note.trim() : null);
  return { ok: true, message: '신청했습니다. 담당자가 승인하면 알림으로 알려 드립니다.', id: Number(r.lastInsertRowid) };
}
export function myLeaves(personId: number, db: DB = getDb()): LeaveRow[] {
  return db.prepare(`${LEAVE_SELECT} WHERE l.person_id=? ORDER BY l.date DESC, l.id DESC LIMIT 30`).all(personId) as LeaveRow[];
}
export function pendingLeaves(db: DB = getDb()): LeaveRow[] {
  return db.prepare(`${LEAVE_SELECT} WHERE l.status='신청' ORDER BY l.date, l.id`).all() as LeaveRow[];
}
export function recentLeaves(days = 14, db: DB = getDb()): LeaveRow[] {
  return db.prepare(`${LEAVE_SELECT} WHERE l.created_at >= datetime('now','localtime', ?) ORDER BY l.id DESC LIMIT 100`).all(`-${days} days`) as LeaveRow[];
}
export function decideLeave(id: number, approve: boolean, reply: string | null, by: string, db: DB = getDb()): { ok: boolean; message: string; sent?: number } {
  const l = db.prepare(`${LEAVE_SELECT} WHERE l.id=?`).get(id) as LeaveRow | undefined;
  if (!l) return { ok: false, message: '신청을 찾을 수 없습니다' };
  if (l.status !== '신청') return { ok: false, message: '이미 처리된 신청입니다' };
  const now = "datetime('now','localtime')";
  db.prepare(`UPDATE leave_requests SET status=?, reply=?, decided_by=?, decided_at=${now} WHERE id=?`).run(approve ? '승인' : '거절', reply && reply.trim() ? reply.trim() : null, by, id);
  const md = `${+l.date.slice(5, 7)}/${+l.date.slice(8, 10)}`;
  if (!approve) { sendMessage(l.person_id, '근태', `[휴가 거절] ${md} ${l.shift} ${l.kind} — ${reply && reply.trim() ? reply.trim() : '담당자에게 문의해 주세요'}`, null, db); return { ok: true, message: '거절했습니다' }; }
  // 승인: 그날 표(없으면 만들어서)에서 그 사람을 찾아 근태 처리. 연차·병가는 자리를 비우고 대체 요청, 반차는 기록만.
  let sent = 0;
  const factoryId = l.home_factory_id ?? 1;
  const b = getBoard(l.date, l.shift, factoryId, db);
  const a = b.assignments.find((x) => x.person_id === l.person_id);
  if (a) sent = setAttendance(b.id, a.post_id, l.person_id, l.kind, l.note, db).sent;
  else db.prepare('INSERT INTO attendance (date, shift, person_id, kind, note) VALUES (?,?,?,?,?) ON CONFLICT(date, shift, person_id) DO UPDATE SET kind=excluded.kind, note=excluded.note').run(l.date, l.shift, l.person_id, l.kind, l.note);
  sendMessage(l.person_id, '근태', `[휴가 승인] ${md} ${l.shift} ${l.kind}${reply && reply.trim() ? ' — ' + reply.trim() : ''}`, null, db);
  return { ok: true, message: a ? `승인했습니다. ${md} 표에서 자리를 비우고 ${sent}명에게 대체 요청을 보냈습니다.` : `승인했습니다. ${md} 표에 근태로 남깁니다.`, sent };
}

/** 관리자 알림함: 처리할 휴가 신청과 최근 일(수락·거절·신청) */
export type InboxEvent = { at: string; kind: '수락' | '거절' | '만료' | '휴가신청' | '휴가승인' | '휴가거절'; text: string; link: string };
export function adminInbox(db: DB = getDb()): { pending: LeaveRow[]; pendingUnavail: UnavailRow[]; events: InboxEvent[] } {
  expireDue(db);
  const pending = pendingLeaves(db);
  const pendingUnavail = pendingUnavailable(db);
  const resp = db.prepare(`SELECT r.status, r.responded_at, p.name, po.code, b.date, b.shift, b.factory_id FROM requests r JOIN people p ON p.id=r.person_id JOIN posts po ON po.id=r.post_id JOIN boards b ON b.id=r.board_id
    WHERE r.responded_at IS NOT NULL AND r.status IN ('수락','거절') AND r.responded_at >= datetime('now','localtime','-7 days') ORDER BY r.responded_at DESC LIMIT 60`).all() as { status: '수락' | '거절'; responded_at: string; name: string; code: string; date: string; shift: Shift; factory_id: number }[];
  const md = (d: string): string => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const events: InboxEvent[] = resp.map((r) => ({ at: r.responded_at, kind: r.status, text: `${r.name} ${r.status === '수락' ? '수락' : '거절'} · ${md(r.date)} ${r.shift} ${factoryName(r.factory_id, db)} ${r.code}`, link: `/today?date=${r.date}&shift=${r.shift}&factory=${r.factory_id}` }));
  for (const l of recentLeaves(14, db)) {
    events.push({ at: l.status === '신청' ? l.created_at : (l.decided_at ?? l.created_at), kind: l.status === '신청' ? '휴가신청' : l.status === '승인' ? '휴가승인' : '휴가거절', text: `${l.name} ${l.kind} ${l.status === '신청' ? '신청' : l.status} · ${md(l.date)} ${l.shift}${l.note ? ' · ' + l.note : ''}`, link: '/inbox' });
  }
  events.sort((x, y) => (x.at < y.at ? 1 : -1));
  return { pending, pendingUnavail, events: events.slice(0, 80) };
}

export function setProduct(boardId: number, postId: number, product: string | null, db: DB = getDb()): void {
  const before = db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(boardId, postId) as { product: string | null } | undefined;
  db.prepare('INSERT INTO board_posts (board_id, post_id, product) VALUES (?,?,?) ON CONFLICT(board_id, post_id) DO UPDATE SET product=excluded.product').run(boardId, postId, product || null);
  // 제품이 바뀌면 그 제품으로 섰던 날의 인원을 필요 인원으로 제안한다
  if (product && product !== (before?.product ?? null)) {
    const b = db.prepare('SELECT date, factory_id FROM boards WHERE id=?').get(boardId) as { date: string; factory_id: number };
    // 제품별 표준 인원이 정해져 있으면 그 값을 쓴다
    const std = db.prepare('SELECT need FROM products WHERE factory_id=? AND name=?').get(b.factory_id, product) as { need: number } | undefined;
    if (std) { db.prepare('UPDATE board_posts SET need=? WHERE board_id=? AND post_id=?').run(std.need, boardId, postId); return; }
    const counts = (db.prepare(`SELECT COUNT(*) c FROM assignments a JOIN boards bo ON bo.id=a.board_id JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id
      WHERE a.post_id=? AND bp.product=? AND bo.date>=? AND bo.date<? GROUP BY a.board_id`).all(postId, product, addDays(b.date, -365), b.date) as { c: number }[]).map((r) => r.c);
    if (counts.length) db.prepare('UPDATE board_posts SET need=? WHERE board_id=? AND post_id=?').run(typicalHeadcount(counts, 1), boardId, postId);
  }
}
export function addPerson(boardId: number, postId: number, personId: number, source = '수동', db: DB = getDb()): void {
  // 같은 날·같은 교대에 다른 표(다른 공장 포함)에 이미 있는 사람은 넣지 않는다. 2025년 기록에는 한 사람이 두 공장에 동시에 적힌 경우가 있었다.
  const other = db.prepare(`SELECT f.name factory, po.code FROM assignments a JOIN boards o ON o.id=a.board_id JOIN boards b ON b.id=? JOIN factories f ON f.id=o.factory_id JOIN posts po ON po.id=a.post_id
    WHERE a.person_id=? AND o.date=b.date AND o.shift=b.shift AND o.id<>b.id LIMIT 1`).get(boardId, personId) as { factory: string; code: string } | undefined;
  if (other) throw new Error(`이미 같은 교대에 ${other.factory} ${other.code}에 배치된 사람입니다. 그 자리에서 먼저 빼 주세요.`);
  db.prepare('INSERT INTO board_posts (board_id, post_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(boardId, postId);
  db.prepare('INSERT OR IGNORE INTO assignments (board_id, post_id, person_id, source) VALUES (?,?,?,?)').run(boardId, postId, personId, source);
  // 필요 인원보다 많이 넣었으면 오늘은 그만큼 필요한 것으로 본다 (대체·자동 투입은 빈 자리를 채우는 것이라 제외)
  if (source === '수동' || source === '복사') db.prepare('UPDATE board_posts SET vacant=0, need=CASE WHEN need IS NOT NULL AND need < ? THEN ? ELSE need END WHERE board_id=? AND post_id=?').run(countAt(boardId, postId, db), countAt(boardId, postId, db), boardId, postId);
  else db.prepare('UPDATE board_posts SET vacant=0 WHERE board_id=? AND post_id=?').run(boardId, postId);
  db.prepare("INSERT INTO logs (board_id, post_id, person_id, action) VALUES (?,?,?,'추가')").run(boardId, postId, personId);
  notifyIfConfirmed(boardId, postId, personId, 'in', db);
}
/** 확정(알림을 보낸) 표를 고치면 해당 근무자에게 바로 변경 알림. 확정 전에는 보내지 않는다. */
function notifyIfConfirmed(boardId: number, postId: number, personId: number, dir: 'in' | 'out', db: DB): void {
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number; status: string } | undefined;
  if (!b || b.status !== '확정') return;
  const post = db.prepare('SELECT name FROM posts WHERE id=?').get(postId) as { name: string };
  const product = (db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(boardId, postId) as { product: string | null } | undefined)?.product ?? null;
  const fac = factoryName(b.factory_id, db);
  const body = dir === 'in' ? assignmentMessage({ date: b.date, shift: b.shift, factory: fac, post: post.name, product, changed: true })
    : `[배치 변경] ${+b.date.slice(5, 7)}/${+b.date.slice(8, 10)} ${b.shift} ${fac} ${post.name}에서 빠졌습니다`;
  sendMessage(personId, '변경', body, `/me`, db);
}

/** 제품별 표준 인원. 최근 1년 표에 나온 제품마다 정해 둔 인원과 기록에서 본 보통 인원을 함께 준다. */
export type ProductRow = { name: string; need: number | null; typical: number; times: number };
export function listProducts(factoryId: number, db: DB = getDb()): ProductRow[] {
  const rows = db.prepare(`SELECT bp.product name, COUNT(*) times FROM board_posts bp JOIN boards b ON b.id=bp.board_id JOIN posts po ON po.id=bp.post_id
    WHERE b.factory_id=? AND bp.product IS NOT NULL AND bp.product<>'' AND po.kind='machine' AND po.unmanned=0 AND b.date>=? GROUP BY bp.product ORDER BY times DESC, bp.product`).all(factoryId, addDays(todaySeoul(), -365)) as { name: string; times: number }[];
  const std = new Map((db.prepare('SELECT name, need FROM products WHERE factory_id=?').all(factoryId) as { name: string; need: number }[]).map((r) => [r.name, r.need]));
  return rows.map((r) => {
    const counts = (db.prepare(`SELECT COUNT(DISTINCT a.person_id) c FROM assignments a JOIN boards bo ON bo.id=a.board_id JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id
      WHERE bo.factory_id=? AND bp.product=? GROUP BY a.board_id, a.post_id`).all(factoryId, r.name) as { c: number }[]).map((x) => x.c);
    return { name: r.name, need: std.get(r.name) ?? null, typical: typicalHeadcount(counts, 1), times: r.times };
  });
}
export function setProductNeed(factoryId: number, name: string, need: number | null, db: DB = getDb()): void {
  if (need === null) { db.prepare('DELETE FROM products WHERE factory_id=? AND name=?').run(factoryId, name); return; }
  if (!Number.isInteger(need) || need < 0 || need > 20) throw new Error('표준 인원은 0~20 사이여야 합니다');
  db.prepare('INSERT INTO products (factory_id, name, need) VALUES (?,?,?) ON CONFLICT(factory_id, name) DO UPDATE SET need=excluded.need').run(factoryId, name, need);
}

/** 근무자가 미리 알리는 불가일: 특정 날짜 또는 매주 요일(0=일 … 6=토), 교대는 비우면 둘 다. 담당자가 승인하면 월 근무표를 짤 때 뺀다. */
export type UnavailRow = { id: number; person_id: number; name: string; grp: string; work_type: string; kind: '날짜' | '요일'; date: string | null; weekday: number | null; shift: Shift | null; note: string | null; status: '신청' | '승인' | '거절'; reply: string | null; created_at: string };
export function requestUnavailable(personId: number, r: { kind: '날짜' | '요일'; date?: string | null; weekday?: number | null; shift?: Shift | null; note?: string | null }, db: DB = getDb()): { ok: boolean; message: string; id?: number } {
  if (r.kind === '날짜' && !/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '')) return { ok: false, message: '날짜를 골라 주세요' };
  if (r.kind === '요일' && !(Number.isInteger(r.weekday) && (r.weekday as number) >= 0 && (r.weekday as number) <= 6)) return { ok: false, message: '요일을 골라 주세요' };
  const dup = db.prepare("SELECT id FROM unavailable WHERE person_id=? AND kind=? AND COALESCE(date,'')=COALESCE(?, '') AND COALESCE(weekday,-1)=COALESCE(?,-1) AND COALESCE(shift,'')=COALESCE(?, '') AND status<>'거절'").get(personId, r.kind, r.date ?? null, r.weekday ?? null, r.shift ?? null);
  if (dup) return { ok: false, message: '이미 신청한 내용입니다' };
  const id = Number(db.prepare('INSERT INTO unavailable (person_id, kind, date, weekday, shift, note) VALUES (?,?,?,?,?,?)').run(personId, r.kind, r.kind === '날짜' ? r.date : null, r.kind === '요일' ? r.weekday : null, r.shift ?? null, r.note?.trim() || null).lastInsertRowid);
  return { ok: true, message: '신청했습니다. 담당자가 확인하면 알려 드립니다.', id };
}
const UNAVAIL_SELECT = 'SELECT u.*, p.name, p.grp, p.work_type FROM unavailable u JOIN people p ON p.id=u.person_id';
export function myUnavailable(personId: number, db: DB = getDb()): UnavailRow[] { return db.prepare(`${UNAVAIL_SELECT} WHERE u.person_id=? ORDER BY u.created_at DESC LIMIT 30`).all(personId) as UnavailRow[]; }
export function pendingUnavailable(db: DB = getDb()): UnavailRow[] { return db.prepare(`${UNAVAIL_SELECT} WHERE u.status='신청' ORDER BY u.created_at`).all() as UnavailRow[]; }
export function decideUnavailable(id: number, approve: boolean, reply: string | null, by: string, db: DB = getDb(), today: string = todaySeoul()): { ok: boolean; message: string; cancelled?: number; clashes?: string[] } {
  const r = db.prepare(`${UNAVAIL_SELECT} WHERE u.id=?`).get(id) as UnavailRow | undefined;
  if (!r || r.status !== '신청') return { ok: false, message: '이미 처리된 신청입니다' };
  db.prepare("UPDATE unavailable SET status=?, reply=?, decided_by=?, decided_at=datetime('now','localtime') WHERE id=?").run(approve ? '승인' : '거절', reply?.trim() || null, by, id);
  const what = describeUnavail(r);
  sendMessage(r.person_id, '근태', `[불가일 ${approve ? '승인' : '거절'}] ${what}${reply?.trim() ? ` — ${reply.trim()}` : ''}`, '/me', db);
  if (!approve) return { ok: true, message: '거절했습니다.' };
  const { cancelled, resent, clashes } = applyUnavailable(r, db, today);
  const parts = [`승인했습니다. ${what}에는 대체 요청을 보내지 않고, 월 근무표를 짤 때도 뺍니다.`];
  if (cancelled) parts.push(resent ? `기다리던 대체 요청 ${cancelled}건은 취소하고 다음 후보 ${resent}명에게 다시 보냈습니다.` : `기다리던 대체 요청 ${cancelled}건은 취소했습니다. 같은 자리에 다른 분께 간 요청은 그대로 기다립니다.`);
  if (clashes.length) parts.push(`이미 표에 들어간 날이 있습니다: ${clashes.join(', ')}. 그 표에서 직접 바꿔 주세요.`);
  return { ok: true, message: parts.join(' '), cancelled, clashes };
}
/** 승인된 불가일을 이미 짜 둔 앞날에도 적용한다.
 *  그 사람에게 가 있던(아직 답 안 한) 대체 요청은 취소하고, 그 자리에 기다리는 요청이 하나도 안 남으면 다음 후보에게 다시 보낸다.
 *  이미 표에 배치된 날은 마음대로 빼지 않고 담당자에게 알려 준다. */
function applyUnavailable(r: UnavailRow, db: DB, today: string): { cancelled: number; resent: number; clashes: string[] } {
  const rule = [r];
  const pend = db.prepare(`SELECT q.id, q.board_id, q.post_id, q.vacated_person_id, b.date, b.shift, b.status FROM requests q JOIN boards b ON b.id=q.board_id
    WHERE q.person_id=? AND q.status='발송' AND b.date>=?`).all(r.person_id, today) as { id: number; board_id: number; post_id: number; vacated_person_id: number | null; date: string; shift: Shift; status: string }[];
  const hit = pend.filter((q) => isUnavailable(rule, q.date, q.shift));
  const cancel = db.prepare("UPDATE requests SET status='취소', responded_at=datetime('now','localtime') WHERE id=?");
  for (const q of hit) cancel.run(q.id);
  const redo = new Map<string, typeof hit[number]>(); for (const q of hit) redo.set(`${q.board_id}|${q.post_id}`, q);
  let resent = 0;
  for (const q of redo.values()) {
    const waiting = (db.prepare("SELECT COUNT(*) c FROM requests WHERE board_id=? AND post_id=? AND status='발송'").get(q.board_id, q.post_id) as { c: number }).c;
    if (!waiting && q.status !== '확정') resent += sendRequests(q.board_id, q.post_id, q.vacated_person_id, db).sent;
  }
  const asg = db.prepare(`SELECT b.date, b.shift, f.name factory FROM assignments a JOIN boards b ON b.id=a.board_id JOIN factories f ON f.id=b.factory_id
    WHERE a.person_id=? AND b.date>=? ORDER BY b.date, b.shift`).all(r.person_id, today) as { date: string; shift: Shift; factory: string }[];
  const clashes = asg.filter((a) => isUnavailable(rule, a.date, a.shift)).map((a) => `${fmtKo(a.date)} ${a.shift} ${a.factory}`);
  return { cancelled: hit.length, resent, clashes };
}
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function describeUnavail(r: { kind: '날짜' | '요일'; date: string | null; weekday: number | null; shift: Shift | null }): string {
  const sh = r.shift ? ` ${r.shift}` : '';
  return r.kind === '날짜' ? `${fmtKo(r.date!)}${sh}` : `매주 ${WD[r.weekday!]}요일${sh}`;
}
/** 승인된 불가일 규칙을 빠르게 보려고 사람별로 묶는다 */
export function approvedUnavailable(db: DB = getDb()): Map<number, UnavailRow[]> {
  const m = new Map<number, UnavailRow[]>();
  for (const r of db.prepare(`${UNAVAIL_SELECT} WHERE u.status='승인'`).all() as UnavailRow[]) m.set(r.person_id, [...(m.get(r.person_id) ?? []), r]);
  return m;
}
export function isUnavailable(rules: UnavailRow[] | undefined, date: string, shift: Shift): boolean {
  if (!rules?.length) return false;
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  return rules.some((r) => (r.shift === null || r.shift === shift) && ((r.kind === '날짜' && r.date === date) || (r.kind === '요일' && r.weekday === wd)));
}

/** 월 보기: 날짜 × 교대마다 표 상태·인원·빈 자리·자동 배치 수. 표가 없으면 status '없음'. */
export type MonthCell = { date: string; shift: Shift; status: '없음' | '초안' | '확정'; planned: boolean; workers: number; vacant: number; auto: number; crew: number | null };
/** crew: 팀장이 이 공장으로 나눈 인원(결근 빼기 전). 아직 안 나눴으면 null. */
export function monthView(month: string, factoryId: number, db: DB = getDb()): MonthCell[] {
  const y = +month.slice(0, 4), m = +month.slice(5, 7); const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: MonthCell[] = [];
  const crewN = new Map<string, number>(); const split = new Set<string>();
  for (const r of db.prepare('SELECT date, shift, factory_id, COUNT(*) n FROM crew WHERE date LIKE ? GROUP BY date, shift, factory_id').all(`${month}-%`) as { date: string; shift: Shift; factory_id: number; n: number }[]) { split.add(`${r.date}|${r.shift}`); if (r.factory_id === factoryId) crewN.set(`${r.date}|${r.shift}`, r.n); }
  for (let d = 1; d <= days; d++) for (const shift of ['주간', '야간'] as Shift[]) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const b = boardRow(date, shift, factoryId, db);
    const k = `${date}|${shift}`; const crew = split.has(k) ? crewN.get(k) ?? 0 : null;
    if (!b) { out.push({ date, shift, status: '없음', planned: false, workers: 0, vacant: 0, auto: 0, crew }); continue; }
    const full = getBoard(date, shift, factoryId, db);
    const byPost = new Map<number, number>(); const seen = new Set<number>(); let auto = 0;
    for (const a of full.assignments) { byPost.set(a.post_id, (byPost.get(a.post_id) ?? 0) + 1); seen.add(a.person_id); if (a.source === '자동') auto++; }
    const vacant = full.posts.filter((p) => isVacantPost(p, byPost.get(p.id) ?? 0)).length;
    const planned = full.posts.some((p) => p.product || (p.need ?? 0) > 0);
    out.push({ date, shift, status: b.status === '확정' ? '확정' : '초안', planned, workers: seen.size, vacant, auto, crew });
  }
  return out;
}
/** 이 달 확정: 사람이 들어 있는 표를 모두 확정하고 근무자에게 알림. 이미 확정된 표는 건너뛴다. */
export function confirmMonth(month: string, factoryId: number, db: DB = getDb()): { boards: number; notified: number } {
  const rows = db.prepare(`SELECT id FROM boards WHERE factory_id=? AND date LIKE ? AND status<>'확정' AND EXISTS (SELECT 1 FROM assignments a WHERE a.board_id=boards.id) ORDER BY date, shift`).all(factoryId, `${month}-%`) as { id: number }[];
  let notified = 0; for (const r of rows) notified += confirmBoard(r.id, db).notified;
  return { boards: rows.length, notified };
}

function ensureBp(boardId: number, postId: number, db: DB): void {
  db.prepare('INSERT INTO board_posts (board_id, post_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(boardId, postId);
}
/** 사람 빼기. absent=false(일부러 뺌)이면 필요 인원을 남은 인원으로 낮추고, 유인 라인에서 마지막 한 명까지 빼면 오늘 안 돌리는 라인으로 보고 부동 처리한다. */
export function removePerson(boardId: number, postId: number, personId: number, absent: boolean, db: DB = getDb()): { stopped: boolean } {
  db.prepare('DELETE FROM assignments WHERE board_id=? AND post_id=? AND person_id=?').run(boardId, postId, personId);
  db.prepare("INSERT INTO logs (board_id, post_id, person_id, action) VALUES (?,?,?,?)").run(boardId, postId, personId, absent ? '결근' : '빼기');
  if (!absent) notifyIfConfirmed(boardId, postId, personId, 'out', db);
  ensureBp(boardId, postId, db);
  if (absent) return { stopped: false };
  const left = countAt(boardId, postId, db);
  db.prepare('UPDATE board_posts SET need=CASE WHEN need IS NOT NULL AND need > ? THEN ? ELSE need END WHERE board_id=? AND post_id=?').run(left, left, boardId, postId);
  if (left === 0) {
    const r = db.prepare('SELECT po.kind, po.unmanned, bp.product, bp.stopped FROM board_posts bp JOIN posts po ON po.id=bp.post_id WHERE bp.board_id=? AND bp.post_id=?').get(boardId, postId) as { kind: string; unmanned: number; product: string | null; stopped: number };
    if (r.kind === 'machine' && !r.unmanned && r.product && !r.stopped) { setStopped(boardId, postId, true, db); return { stopped: true }; }
  }
  return { stopped: false };
}
export function clearVacancy(boardId: number, postId: number, db: DB = getDb()): void {
  ensureBp(boardId, postId, db);
  db.prepare('UPDATE board_posts SET vacant=0, need=? WHERE board_id=? AND post_id=?').run(countAt(boardId, postId, db), boardId, postId);
  db.prepare("UPDATE requests SET status='취소', responded_at=datetime('now','localtime') WHERE board_id=? AND post_id=? AND status='발송'").run(boardId, postId);
}

/** 보낸 요청 거두기. 자리는 그대로 비워 둔다. requestId를 주면 그 한 명만. */
export function cancelRequests(boardId: number, postId: number, requestId: number | null, db: DB = getDb()): { cancelled: number } {
  const rows = db.prepare(`SELECT r.id, r.person_id, b.date, b.shift, b.factory_id, po.name AS post_name, bp.product FROM requests r JOIN boards b ON b.id=r.board_id JOIN posts po ON po.id=r.post_id
    LEFT JOIN board_posts bp ON bp.board_id=r.board_id AND bp.post_id=r.post_id WHERE r.board_id=? AND r.post_id=? AND r.status='발송' ${requestId ? 'AND r.id=?' : ''}`).all(...(requestId ? [boardId, postId, requestId] : [boardId, postId])) as { id: number; person_id: number; date: string; shift: Shift; factory_id: number; post_name: string; product: string | null }[];
  for (const r of rows) {
    db.prepare("UPDATE requests SET status='취소', responded_at=datetime('now','localtime') WHERE id=?").run(r.id);
    sendMessage(r.person_id, '요청', `[대체 요청 취소] ${+r.date.slice(5, 7)}/${+r.date.slice(8, 10)} ${r.shift} ${factoryName(r.factory_id, db)} ${r.post_name}${r.product ? ' ' + r.product : ''} — 이 요청은 취소되었습니다. 응답하지 않으셔도 됩니다.`, null, db);
  }
  if (rows.length) db.prepare("INSERT INTO logs (board_id, post_id, action, detail) VALUES (?,?,'요청취소',?)").run(boardId, postId, `${rows.length}명`);
  return { cancelled: rows.length };
}

/** 대체 요청 보내기. only를 주면 담당자가 고른 그 한 사람에게만 보낸다(후보 목록에서 이름을 눌렀을 때). */
export function sendRequests(boardId: number, postId: number, vacatedId: number | null, db: DB = getDb(), only?: number): SendResult {
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number; status: string };
  const post = db.prepare('SELECT code, name FROM posts WHERE id=?').get(postId) as { code: string; name: string };
  const product = (db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(boardId, postId) as { product: string | null } | undefined)?.product ?? null;
  const asked = new Set((db.prepare('SELECT person_id FROM requests WHERE board_id=? AND post_id=?').all(boardId, postId) as { person_id: number }[]).map((r) => r.person_id));
  if (vacatedId) asked.add(vacatedId);
  const ctx = rankContext(b.date, b.shift, b.factory_id, db);
  let ranked = rankCandidates({ date: b.date, shift: b.shift, postId, product, ...ctx, excludeIds: asked, limit: only ? 50 : 3 });
  if (only) {
    const hit = ranked.find((c) => c.personId === only);
    const who = db.prepare('SELECT name FROM people WHERE id=?').get(only) as { name: string } | undefined;
    ranked = asked.has(only) || !who ? [] : [hit ?? { personId: only, name: who.name, score: 0, reasons: ctx.unavail.has(only) ? ['담당자가 고름', '본인이 어려운 날로 알린 날'] : ['담당자가 고름'] }];
  }
  const expires = new Date(Date.now() + getSettings(db).expiry_minutes * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const fac = factoryName(b.factory_id, db);
  const ins = db.prepare('INSERT INTO requests (board_id, post_id, person_id, vacated_person_id, rank, reason, token, expires_at) VALUES (?,?,?,?,?,?,?,?)');
  const startRank = (db.prepare('SELECT COUNT(*) c FROM requests WHERE board_id=? AND post_id=?').get(boardId, postId) as { c: number }).c;
  ranked.forEach((c, i) => {
    const t = token();
    ins.run(boardId, postId, c.personId, vacatedId, startRank + i + 1, c.reasons.join(' · '), t, expires);
    sendMessage(c.personId, '요청', requestMessage({ date: b.date, shift: b.shift, factory: fac, post: post.name, product }), `/r/${t}`, db);
  });
  ensureBp(boardId, postId, db);
  // 필요 인원이 안 정해진 자리면 지금 인원보다 한 명 더 필요한 것으로 본다
  db.prepare('UPDATE board_posts SET vacant=1, need=COALESCE(need, ?) WHERE board_id=? AND post_id=?').run(countAt(boardId, postId, db) + 1, boardId, postId);
  db.prepare("INSERT INTO logs (board_id, post_id, person_id, action, detail) VALUES (?,?,?,'대체요청',?)").run(boardId, postId, vacatedId, `${ranked.length}명`);
  return { sent: ranked.length, candidates: ranked.map((c) => ({ name: c.name, reasons: c.reasons })) };
}
/** 빈 자리 전부에 요청 보내기. 필요 인원보다 사람이 적은 라인마다 후보에게 요청한다(이미 기다리는 요청이 있는 자리는 건너뜀). 표에 바로 넣지 않고 수락한 사람이 들어간다. */
export function requestVacancies(boardId: number, db: DB = getDb()): { lines: number; sent: number; noCand: string[]; skipped: number } {
  const b = db.prepare('SELECT status FROM boards WHERE id=?').get(boardId) as { status: string };
  const out = { lines: 0, sent: 0, noCand: [] as string[], skipped: 0 };
  if (b.status === '확정') return out;
  const posts = db.prepare(`SELECT po.id, po.code, po.kind, po.unmanned, bp.product, bp.vacant, bp.stopped, bp.need,
      (SELECT COUNT(DISTINCT a.person_id) FROM assignments a WHERE a.board_id=bp.board_id AND a.post_id=po.id) cnt,
      (SELECT COUNT(*) FROM requests r WHERE r.board_id=bp.board_id AND r.post_id=po.id AND r.status='발송') waiting
    FROM board_posts bp JOIN posts po ON po.id=bp.post_id WHERE bp.board_id=? AND COALESCE(bp.stopped,0)=0 AND po.unmanned=0 ORDER BY po.sort`).all(boardId) as
    { id: number; code: string; kind: string; unmanned: number; product: string | null; vacant: number; stopped: number; need: number | null; cnt: number; waiting: number }[];
  for (const p of posts) {
    if (!isVacantPost({ kind: p.kind, unmanned: p.unmanned, product: p.product, vacant: p.vacant, stopped: p.stopped, need: p.need }, p.cnt)) continue;
    if (p.waiting > 0) { out.skipped++; continue; }
    const r = sendRequests(boardId, p.id, null, db);
    out.lines++; out.sent += r.sent; if (r.sent === 0) out.noCand.push(p.code);
  }
  return out;
}
export function nextCandidates(boardId: number, postId: number, db: DB = getDb()): SendResult {
  db.prepare("UPDATE requests SET status='만료', responded_at=datetime('now','localtime') WHERE board_id=? AND post_id=? AND status='발송'").run(boardId, postId);
  const v = db.prepare('SELECT vacated_person_id FROM requests WHERE board_id=? AND post_id=? LIMIT 1').get(boardId, postId) as { vacated_person_id: number | null } | undefined;
  return sendRequests(boardId, postId, v?.vacated_person_id ?? null, db);
}
export function expireDue(db: DB = getDb()): void {
  db.prepare("UPDATE requests SET status='만료', responded_at=datetime('now','localtime') WHERE status='발송' AND expires_at < datetime('now')").run();
}

/** 알림 발송. 지금은 DB에만 저장(데모). 알림톡·SMS 연동 시 이 함수만 바꾼다. */
/** 알림. 앱 알림함에 쌓이고, 전화번호가 있으면 문자로도 간다(도입 때 문자 발송 연결). channel에 어디로 갔는지 남긴다. */
export function sendMessage(personId: number, kind: '요청' | '배치' | '변경' | '근태', body: string, link: string | null, db: DB = getDb()): void {
  const p = db.prepare('SELECT phone FROM people WHERE id=?').get(personId) as { phone: string | null } | undefined;
  db.prepare('INSERT INTO messages (person_id, kind, body, link, channel) VALUES (?,?,?,?,?)').run(personId, kind, body, link, p?.phone ? '앱·문자' : '앱');
}

/** 관리자 계정. 비어 있으면 기본 계정 넷(팀장·담당자·반장 1공장·반장 2공장)을 만든다. 비밀번호는 LINEBOARD_PASSWORD(기본 saehan). */
export type Account = { id: number; username: string; name: string; role: Role; factory_id: number | null };
export function ensureDefaultAccounts(db: DB = getDb()): void {
  const n = (db.prepare('SELECT COUNT(*) c FROM accounts').get() as { c: number }).c;
  if (n > 0) return;
  const ins = db.prepare('INSERT INTO accounts (username, name, role, factory_id, password_hash) VALUES (?,?,?,?,?)');
  const h = hashPassword(defaultPassword());
  ins.run('teamlead', '팀장', '팀장', null, h);
  ins.run('staff', '지원팀 담당자', '담당자', null, h);
  ins.run('lead1', '1공장 반장', '반장', 1, h);
  ins.run('lead2', '2공장 반장', '반장', 2, h);
}
export function loginAccount(username: string, password: string, db: DB = getDb()): Account | null {
  ensureDefaultAccounts(db);
  const r = db.prepare('SELECT id, username, name, role, factory_id, password_hash FROM accounts WHERE username=? AND active=1').get(username.trim()) as (Account & { password_hash: string }) | undefined;
  if (!r || r.password_hash !== hashPassword(password)) return null;
  const { password_hash: _h, ...a } = r; void _h;
  return a;
}
export function listAccounts(db: DB = getDb()): Account[] { ensureDefaultAccounts(db); return db.prepare('SELECT id, username, name, role, factory_id FROM accounts WHERE active=1 ORDER BY id').all() as Account[]; }
/** 근무자 찾기: 전화번호 숫자만 비교 */
export function personByPhone(phone: string, db: DB = getDb()): { id: number; name: string; token: string } | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const rows = db.prepare("SELECT id, name, phone FROM people WHERE active=1 AND phone IS NOT NULL AND phone<>''").all() as { id: number; name: string; phone: string }[];
  const p = rows.find((r) => r.phone.replace(/\D/g, '') === digits);
  return p ? { id: p.id, name: p.name, token: ensureToken(p.id, db) } : null;
}
export function personByToken(tok: string, db: DB = getDb()): { id: number; name: string } | null {
  return (db.prepare('SELECT id, name FROM people WHERE token=?').get(tok) as { id: number; name: string } | undefined) ?? null;
}
export function respond(tok: string, action: 'accept' | 'decline', db: DB = getDb()): { ok: boolean; message: string } {
  const r = db.prepare('SELECT * FROM requests WHERE token=?').get(tok) as (RequestRow & { board_id: number }) | undefined;
  if (!r) return { ok: false, message: '요청을 찾을 수 없습니다' };
  if (r.status !== '발송') return { ok: false, message: r.status === '수락' ? '이미 수락한 요청입니다' : '마감된 요청입니다' };
  const now = "datetime('now','localtime')";
  if (action === 'decline') { db.prepare(`UPDATE requests SET status='거절', responded_at=${now} WHERE id=?`).run(r.id); return { ok: true, message: '알겠습니다. 다음에 또 부탁드릴게요.' }; }
  const taken = db.prepare("SELECT 1 FROM requests WHERE board_id=? AND post_id=? AND status='수락'").get(r.board_id, r.post_id);
  if (taken) { db.prepare(`UPDATE requests SET status='만료', responded_at=${now} WHERE id=?`).run(r.id); return { ok: false, message: '다른 분이 먼저 수락했습니다' }; }
  // 그 사이 같은 교대에 다른 자리(다른 공장 포함)에 들어갔으면 받지 않는다(한 사람이 두 곳에 동시에 적히지 않게)
  const busy = db.prepare('SELECT 1 FROM assignments a JOIN boards o ON o.id=a.board_id JOIN boards b ON b.id=? WHERE a.person_id=? AND o.date=b.date AND o.shift=b.shift AND o.id<>b.id').get(r.board_id, r.person_id);
  if (busy) { db.prepare(`UPDATE requests SET status='만료', responded_at=${now} WHERE id=?`).run(r.id); return { ok: false, message: '같은 시간에 이미 다른 자리에 배치되어 있어 이 요청은 받을 수 없습니다' }; }
  db.prepare(`UPDATE requests SET status='수락', responded_at=${now} WHERE id=?`).run(r.id);
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(r.board_id) as { date: string; shift: Shift; factory_id: number; status: string };
  const post = db.prepare('SELECT name FROM posts WHERE id=?').get(r.post_id) as { name: string };
  const others = db.prepare("SELECT person_id FROM requests WHERE board_id=? AND post_id=? AND status='발송'").all(r.board_id, r.post_id) as { person_id: number }[];
  db.prepare(`UPDATE requests SET status='만료', responded_at=${now} WHERE board_id=? AND post_id=? AND status='발송'`).run(r.board_id, r.post_id);
  for (const o of others) sendMessage(o.person_id, '요청', `[대체 요청 마감] ${+b.date.slice(5, 7)}/${+b.date.slice(8, 10)} ${b.shift} ${post.name} — 다른 분이 먼저 수락했습니다. 감사합니다.`, null, db);
  addPerson(r.board_id, r.post_id, r.person_id, '대체', db);
  if (b.status === '확정') {
    const product = (db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(r.board_id, r.post_id) as { product: string | null } | undefined)?.product ?? null;
    sendMessage(r.person_id, '배치', assignmentMessage({ date: b.date, shift: b.shift, factory: factoryName(b.factory_id, db), post: post.name, product }), `/me/${ensureToken(r.person_id, db)}`, db);
  }
  return { ok: true, message: '수락했습니다. 배치표에 들어갔습니다.' };
}

/** 자동 채우기: 제품이 적힌 라인마다 과거 표의 보통 인원만큼, 후보 순위대로 채운다. 이미 있는 사람은 그대로 둔다. */
export type AutoFillResult = { filled: number; lines: number; need: number; short: { code: string; missing: number }[] };
export function autoFill(boardId: number, db: DB = getDb()): AutoFillResult {
  const b = db.prepare('SELECT date, shift, factory_id, status FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number; status: string };
  if (b.status === '확정') return { filled: 0, lines: 0, need: 0, short: [] };
  const targets = db.prepare(`SELECT bp.post_id, po.code, bp.product, bp.need FROM board_posts bp JOIN posts po ON po.id=bp.post_id
    WHERE bp.board_id=? AND po.kind='machine' AND po.unmanned=0 AND COALESCE(bp.stopped,0)=0 AND bp.product IS NOT NULL AND bp.product<>'' ORDER BY po.sort`).all(boardId) as { post_id: number; code: string; product: string; need: number | null }[];
  const since = addDays(b.date, -365);
  const histCounts = db.prepare(`SELECT a.post_id, bp.product, COUNT(*) c FROM assignments a JOIN boards bo ON bo.id=a.board_id
    JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id WHERE bo.factory_id=? AND bo.date>=? AND bo.date<? GROUP BY a.board_id, a.post_id`).all(b.factory_id, since, b.date) as { post_id: number; product: string | null; c: number }[];
  const ctx = rankContext(b.date, b.shift, b.factory_id, db);
  const taken = new Set<number>();
  let filled = 0, lines = 0, need = 0;
  const short: { code: string; missing: number }[] = [];
  for (const t of targets) {
    const same = histCounts.filter((h) => h.post_id === t.post_id && h.product === t.product).map((h) => h.c);
    const any = histCounts.filter((h) => h.post_id === t.post_id).map((h) => h.c);
    const want = t.need ?? typicalHeadcount(same.length ? same : any, 1);
    const have = countAt(boardId, t.post_id, db);
    if (have >= want) continue;
    need += want - have;
    const picks = rankCandidates({ date: b.date, shift: b.shift, postId: t.post_id, product: t.product, ...ctx, excludeIds: taken, limit: want - have });
    if (picks.length) lines++;
    for (const c of picks) { addPerson(boardId, t.post_id, c.personId, '자동', db); taken.add(c.personId); ctx.assignedThatDay.add(c.personId); filled++; }
    // 못 채운 라인은 결과에 남겨 담당자가 직접 넣게 한다
    if (picks.length < want - have) short.push({ code: t.code, missing: want - have - picks.length });
  }
  if (filled) db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '자동채우기', ?)").run(boardId, `${lines}라인 ${filled}명${short.length ? ` · 못 채움 ${short.map((x) => `${x.code} ${x.missing}명`).join(', ')}` : ''}`);
  return { filled, lines, need, short };
}

/** 입안된 표의 배치 내용을 고치면 결재 대상이 바뀐 것이므로 초안으로 되돌린다. 근태 처리·대체 요청은 당일 일이라 입안을 유지한다. 되돌렸으면 true. */
export function revertProposal(boardId: number, action: string, db: DB = getDb()): boolean {
  const r = db.prepare("UPDATE boards SET status='초안' WHERE id=? AND status='입안'").run(boardId);
  if (r.changes === 0) return false;
  db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '입안취소', ?)").run(boardId, `${action} 때문에 초안으로`);
  return true;
}
/** 입안을 되돌리는 편집 동작. 근태(attend·absent)와 요청(send·next·cancel·cancel_requests)은 포함하지 않는다. */
export const EDIT_ACTIONS = new Set(['product', 'add', 'remove', 'need', 'stop', 'note', 'autofill']);

/** 라인 코드로 대체 후보를 본다(봇·검색용). 이미 그날 배치된 사람 제외. */
export function candidatesFor(date: string, shift: Shift, factoryId: number, postCode: string, limit = 5, db: DB = getDb()): { personId: number; name: string; reasons: string[] }[] {
  const post = db.prepare('SELECT id FROM posts WHERE factory_id=? AND (code=? OR code=?)').get(factoryId, postCode, postCode.padStart(2, '0')) as { id: number } | undefined;
  if (!post) return [];
  const b = db.prepare('SELECT id FROM boards WHERE date=? AND shift=? AND factory_id=?').get(date, shift, factoryId) as { id: number } | undefined;
  const product = b ? ((db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(b.id, post.id) as { product: string | null } | undefined)?.product ?? null) : null;
  const ctx = rankContext(date, shift, factoryId, db);
  return rankCandidates({ date, shift, postId: post.id, product, ...ctx, limit }).map((c) => ({ personId: c.personId, name: c.name, reasons: c.reasons }));
}

export function confirmBoard(boardId: number, db: DB = getDb()): { notified: number } {
  const b = db.prepare('SELECT date, shift, factory_id FROM boards WHERE id=?').get(boardId) as { date: string; shift: Shift; factory_id: number };
  const fac = factoryName(b.factory_id, db);
  const rows = db.prepare(`SELECT a.person_id, po.name AS post, bp.product FROM assignments a JOIN posts po ON po.id=a.post_id
    LEFT JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id WHERE a.board_id=?`).all(boardId) as { person_id: number; post: string; product: string | null }[];
  const prefix = `${+b.date.slice(5, 7)}/${+b.date.slice(8, 10)} ${b.shift} ${fac}`;
  const sent = db.prepare("SELECT person_id, body FROM messages WHERE kind IN ('배치','변경') AND body LIKE ?").all(`%${prefix}%`) as { person_id: number; body: string }[];
  let notified = 0;
  for (const r of rows) {
    const body = assignmentMessage({ date: b.date, shift: b.shift, factory: fac, post: r.post, product: r.product });
    const same = sent.some((s) => s.person_id === r.person_id && s.body.replace(/^\[[^\]]+\]/, '') === body.replace(/^\[[^\]]+\]/, ''));
    if (same) continue;
    const changed = sent.some((s) => s.person_id === r.person_id);
    sendMessage(r.person_id, changed ? '변경' : '배치', changed ? assignmentMessage({ date: b.date, shift: b.shift, factory: fac, post: r.post, product: r.product, changed: true }) : body, `/me/${ensureToken(r.person_id, db)}`, db);
    notified++;
  }
  db.prepare("UPDATE boards SET status='확정', confirmed_at=datetime('now','localtime') WHERE id=?").run(boardId);
  db.prepare("INSERT INTO logs (board_id, action, detail) VALUES (?, '확정', ?)").run(boardId, `${rows.length}명, 알림 ${notified}`);
  return { notified };
}
export function unconfirmBoard(boardId: number, db: DB = getDb()): void {
  db.prepare("UPDATE boards SET status='초안', confirmed_at=NULL WHERE id=?").run(boardId);
  db.prepare("INSERT INTO logs (board_id, action) VALUES (?, '확정해제')").run(boardId);
}

export function myWork(tok: string, db: DB = getDb()) {
  const p = db.prepare('SELECT id, name, affiliation, grp, work_type, home_factory_id, unit FROM people WHERE token=?').get(tok) as { id: number; name: string; affiliation: string | null; grp: string; work_type: string; home_factory_id: number | null; unit: string | null } | undefined;
  if (!p) return null;
  const today = todaySeoul();
  const rows = db.prepare(`SELECT b.date, b.shift, b.status, b.factory_id, po.name AS post, bp.product FROM assignments a JOIN boards b ON b.id=a.board_id JOIN posts po ON po.id=a.post_id
    LEFT JOIN board_posts bp ON bp.board_id=a.board_id AND bp.post_id=a.post_id WHERE a.person_id=? AND b.date BETWEEN ? AND ? ORDER BY b.date, b.shift`).all(p.id, addDays(weekRange(today).from, 0), addDays(weekRange(today).from, 13)) as { date: string; shift: Shift; status: string; factory_id: number; post: string; product: string | null }[];
  const messages = db.prepare('SELECT id, kind, body, link, channel, sent_at, read_at FROM messages WHERE person_id=? ORDER BY sent_at DESC LIMIT 30').all(p.id) as { id: number; kind: string; body: string; link: string | null; channel: string; sent_at: string; read_at: string | null }[];
  const facs = new Map(factories(db).map((f) => [f.id, f.name]));
  expireDue(db);
  const open = db.prepare(`SELECT r.token, r.expires_at, b.date, b.shift, b.factory_id, po.name AS post, bp.product FROM requests r JOIN boards b ON b.id=r.board_id JOIN posts po ON po.id=r.post_id
    LEFT JOIN board_posts bp ON bp.board_id=r.board_id AND bp.post_id=r.post_id WHERE r.person_id=? AND r.status='발송' ORDER BY r.sent_at DESC`).all(p.id) as { token: string; expires_at: string | null; date: string; shift: Shift; factory_id: number; post: string; product: string | null }[];
  const st = getSettings(db);
  const w = weekRange(today);
  // 이번 주: 오늘까지 선 교대(지금까지)와 주 전체 예정(받아 둔 표 포함)을 따로 센다
  const weekShifts = (db.prepare('SELECT COUNT(DISTINCT b.date || b.shift) c FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.person_id=? AND b.date BETWEEN ? AND ?').get(p.id, w.from, today) as { c: number }).c;
  const weekPlanned = (db.prepare('SELECT COUNT(DISTINCT b.date || b.shift) c FROM assignments a JOIN boards b ON b.id=a.board_id WHERE a.person_id=? AND b.date BETWEEN ? AND ?').get(p.id, w.from, w.to) as { c: number }).c;
  // 달력은 지난 1년치 근무·근태를 보여 준다 (체험판은 2025년 표를 옮긴 기록이 그대로 보인다)
  const attendance = db.prepare('SELECT date, shift, kind, note FROM attendance WHERE person_id=? AND date>=? ORDER BY date DESC, shift').all(p.id, addDays(today, -400)) as { date: string; shift: Shift; kind: string; note: string | null }[];
  const leaves = myLeaves(p.id, db).map((l) => ({ id: l.id, date: l.date, shift: l.shift, kind: l.kind, note: l.note, status: l.status, reply: l.reply }));
  // 한 교대에 여러 라인을 같이 봐도 근무일은 하루 한 번만 센다
  const workDays = (db.prepare(`SELECT b.date, b.shift, b.factory_id, MIN(po.name) AS post FROM assignments a JOIN boards b ON b.id=a.board_id JOIN posts po ON po.id=a.post_id
    WHERE a.person_id=? AND b.date>=? GROUP BY b.date, b.shift, b.factory_id ORDER BY b.date, b.shift`).all(p.id, addDays(today, -400)) as { date: string; shift: Shift; factory_id: number; post: string }[])
    .map((w) => ({ date: w.date, shift: w.shift, factory: facs.get(w.factory_id) ?? '', post: w.post }));
  // 근무표(오늘부터 15일: 오늘과 앞으로 2주): 조 달력으로 주간·야간·휴무를 정하고, 출근 공장은 소속 공장. 표에 배치되면 화면에서 그 배치가 앞선다.
  const team = teamOf(p);
  const planOf = (date: string): '주간' | '야간' | '휴무' | null => {
    if (p.work_type === '교대' && ['A', 'B', 'C'].includes(p.grp)) { const gg = groupsOn(date, team); return p.grp === gg.day ? '주간' : p.grp === gg.night ? '야간' : '휴무'; }
    if (p.work_type === '주간고정') { const wd = new Date(date + 'T00:00:00Z').getUTCDay(); return wd === 0 || wd === 6 ? '휴무' : '주간'; }
    return null; // 임시 인원은 조 달력이 없다
  };
  // 팀장이 공장별로 나눈 날은 그 공장(다른 공장 지원이면 그 공장)으로 보여 준다
  const crewOn = new Map((db.prepare('SELECT date, shift, factory_id FROM crew WHERE person_id=? AND date BETWEEN ? AND ? AND factory_id>0').all(p.id, today, addDays(today, 14)) as { date: string; shift: Shift; factory_id: number }[]).map((r) => [r.date, r]));
  const schedule = Array.from({ length: 15 }, (_, i) => { const date = addDays(today, i); const c = crewOn.get(date); return { date, plan: c ? c.shift : planOf(date), factory: c ? facs.get(c.factory_id) ?? null : null }; });
  const facName = p.home_factory_id ? facs.get(p.home_factory_id) ?? '' : '';
  const homeFactory = team === 'PE' ? facName.replace(/\s*PET$/, '') + ' PE' : facName;
  const g = groupsOn(today, team);
  const dayType = p.work_type === '교대' && ['A', 'B', 'C'].includes(p.grp) ? (p.grp === g.day ? '주간' : p.grp === g.night ? '야간' : '휴무') : p.work_type;
  return {
    person: { ...p, phone: (db.prepare('SELECT phone FROM people WHERE id=?').get(p.id) as { phone: string | null }).phone },
    today, dayType,
    assignments: rows.map((r) => ({ ...r, factory: facs.get(r.factory_id) ?? '' })),
    messages,
    openRequests: open.map((r) => ({ ...r, factory: facs.get(r.factory_id) ?? '' })),
    week: { from: w.from, to: w.to, shifts: weekShifts, hours: weekShifts * st.shift_hours, plannedShifts: weekPlanned, plannedHours: weekPlanned * st.shift_hours, max: st.week_max_hours, shiftHours: st.shift_hours },
    attendance, leaves, unavailable: myUnavailable(p.id, db), workDays, schedule, homeFactory,
  };
}
export function markRead(tok: string, messageId: number, db: DB = getDb()): boolean {
  const p = db.prepare('SELECT id FROM people WHERE token=?').get(tok) as { id: number } | undefined;
  if (!p) return false;
  db.prepare("UPDATE messages SET read_at=datetime('now','localtime') WHERE id=? AND person_id=?").run(messageId, p.id);
  return true;
}
export function requestByToken(tok: string, db: DB = getDb()): (RequestRow & { product: string | null }) | null {
  expireDue(db);
  const r = requestsFor(`r.token='${tok.replace(/[^a-f0-9]/g, '')}'`, db)[0];
  if (!r) return null;
  const product = (db.prepare('SELECT product FROM board_posts WHERE board_id=? AND post_id=?').get(r.board_id, r.post_id) as { product: string | null } | undefined)?.product ?? null;
  return { ...r, product };
}
