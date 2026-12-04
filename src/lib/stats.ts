/** 현황 화면용 집계: 사람별 근태 점수. 근태 기록(attendance)과 대체 요청 응답(requests)으로만 계산한다. 추정치 없음. */
import { getDb, type DB } from './db';
import { addDays } from './shift';
import { EXCUSED_KINDS, LATE_KINDS, SCORE_RULE, scoreGrade, scoreOf, type ScoreParts } from './rules';

export type ScoreRecord = { date: string; what: string; effect: string };
export type ScoreRow = {
  id: number; name: string; grp: string; work_type: string; affiliation: string | null;
  absent: number; late: number; excused: number; accepted: number; declined: number;
  parts: ScoreParts; grade: ReturnType<typeof scoreGrade>; records: ScoreRecord[];
};
export type Stats = {
  date: string; factory_id: number; days: number; since: string;
  rows: ScoreRow[];
  summary: { people: number; avg: number | null; watch: number; absent: number; accepted: number; answered: number };
};

type Person = { id: number; name: string; grp: string; work_type: string; affiliation: string | null };

type Tally = { absent: number; late: number; excused: number; accepted: number; declined: number; records: (ScoreRecord & { sort: string })[] };

/** 기간 since~date 의 근태·대체 요청 응답을 사람별로 센다. ids가 있으면 그 사람만. */
function tally(since: string, date: string, db: DB, ids?: Set<number>): Map<number, Tally> {
  const att = db.prepare('SELECT person_id, date, shift, kind FROM attendance WHERE date>=? AND date<=? ORDER BY date DESC').all(since, date) as { person_id: number; date: string; shift: string; kind: string }[];
  const req = db.prepare(`SELECT r.person_id, b.date, b.shift, r.status FROM requests r JOIN boards b ON b.id=r.board_id
    WHERE b.date>=? AND b.date<=? AND r.status IN ('수락','거절','만료') ORDER BY b.date DESC`).all(since, date) as { person_id: number; date: string; shift: string; status: string }[];
  const acc = new Map<number, Tally>();
  const get = (id: number): Tally => { let e = acc.get(id); if (!e) { e = { absent: 0, late: 0, excused: 0, accepted: 0, declined: 0, records: [] }; acc.set(id, e); } return e; };
  const R = SCORE_RULE;
  for (const a of att) {
    if (ids && !ids.has(a.person_id)) continue;
    if (a.kind === '결근') { const e = get(a.person_id); e.absent++; e.records.push({ date: a.date, sort: a.date, what: `${a.shift} 결근`, effect: `−${R.absent.per}` }); }
    else if ((LATE_KINDS as string[]).includes(a.kind)) { const e = get(a.person_id); e.late++; e.records.push({ date: a.date, sort: a.date, what: `${a.shift} ${a.kind}`, effect: `−${R.late.per}` }); }
    else if ((EXCUSED_KINDS as string[]).includes(a.kind)) { const e = get(a.person_id); e.excused++; e.records.push({ date: a.date, sort: a.date, what: `${a.shift} ${a.kind}`, effect: '제외' }); }
  }
  for (const r of req) {
    if (ids && !ids.has(r.person_id)) continue;
    const e = get(r.person_id);
    if (r.status === '수락') { e.accepted++; e.records.push({ date: r.date, sort: r.date, what: `${r.shift} 대체 요청 수락`, effect: `+${R.coop.per}` }); }
    else { e.declined++; e.records.push({ date: r.date, sort: r.date, what: `${r.shift} 대체 요청 ${r.status === '만료' ? '무응답' : '거절'}`, effect: `−${R.coop.per}` }); }
  }
  return acc;
}

/** 인력 배치용: date까지 최근 days일 근태 점수(총점). 기록이 없는 사람은 기본점(결근·지각 만점 + 대체 협조 시작점). */
export function attendanceScores(date: string, days: number = SCORE_RULE.days, db: DB = getDb()): { score: (personId: number) => number } {
  const acc = tally(addDays(date, -(days - 1)), date, db);
  const base = scoreOf({ absent: 0, late: 0, accepted: 0, declined: 0 }).total;
  return { score: (id) => { const e = acc.get(id); return e ? scoreOf(e).total : base; } };
}

/** 기간: since(포함) ~ date(포함). since = date - days + 1 */
export function getStats(date: string, factoryId: number, days: number = SCORE_RULE.days, db: DB = getDb()): Stats {
  const since = addDays(date, -(days - 1));
  const people = db.prepare("SELECT id, name, grp, work_type, affiliation FROM people WHERE active=1 AND work_type<>'임시' AND home_factory_id=? ORDER BY name").all(factoryId) as Person[];
  const acc = tally(since, date, db, new Set(people.map((p) => p.id)));
  const R = SCORE_RULE;

  const rows: ScoreRow[] = people.map((p) => {
    const e = acc.get(p.id) ?? { absent: 0, late: 0, excused: 0, accepted: 0, declined: 0, records: [] };
    const parts = scoreOf(e);
    const records = e.records.sort((x, y) => (x.sort < y.sort ? 1 : x.sort > y.sort ? -1 : 0)).map(({ date: d, what, effect }) => ({ date: d, what, effect }));
    return { ...p, absent: e.absent, late: e.late, excused: e.excused, accepted: e.accepted, declined: e.declined, parts, grade: scoreGrade(parts.total), records };
  });
  rows.sort((a, b) => b.parts.total - a.parts.total || a.absent - b.absent || b.accepted - a.accepted || a.name.localeCompare(b.name, 'ko'));

  const n = rows.length;
  const summary = {
    people: n,
    avg: n ? Math.round(rows.reduce((t, r) => t + r.parts.total, 0) / n) : null,
    watch: rows.filter((r) => r.parts.total < R.watch).length,
    absent: rows.reduce((t, r) => t + r.absent, 0),
    accepted: rows.reduce((t, r) => t + r.accepted, 0),
    answered: rows.reduce((t, r) => t + r.accepted + r.declined, 0),
  };
  return { date, factory_id: factoryId, days, since, rows, summary };
}
