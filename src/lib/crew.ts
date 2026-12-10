import { getDb, type DB } from './db';
import { addDays, groupsOn, type Shift } from './shift';
import { approvedUnavailable, isUnavailable, isWeekend, people, type PersonRow } from './repo';
import { boardNeeds } from './planner';

/** 공장별 인원 나누기 (팀장·담당자).
 *  그날 그 교대에 출근하는 사람을 1공장·2공장에 나눈다. 반장은 자기 공장에 온 사람만 라인에 세운다.
 *  - 출근하는 사람: 근무조 교대 인원(팀별 조 달력) + 주간고정(평일 주간). 결근·휴가·불가일인 사람은 빠진다.
 *  - 자동으로 나누기: 먼저 소속 공장으로 보내고, 한 공장이 모자라고 다른 공장이 남으면 남는 쪽에서 옮긴다
 *    (직책(반장·OP)은 옮기지 않고, 품질검사가 모자라면 여자부터, 그 공장 라인을 할 줄 아는 사람부터).
 *    그래도 모자라면 임시 인원을 넣는다(그 공장 소속 먼저).
 *  - 팀장이 직접 옮긴 사람(수동)은 다시 나눠도 그대로 둔다.
 *  기록이 없는 날은 모두 소속 공장으로 본다(나누기 전과 같은 동작). */
export type CrewKind = '조' | '주간고정' | '임시';
export type CrewPerson = { id: number; name: string; grp: string; work_type: string; kind: CrewKind; gender: string | null; role: string | null; home: number | null; factory: number | null; source: '자동' | '수동' | null; out: string | null };
export type CrewFactory = { id: number; name: string; planned: boolean; need: { women: number; any: number; total: number }; people: CrewPerson[] };
export type CrewView = { date: string; shift: Shift; decided: boolean; factories: CrewFactory[]; rest: CrewPerson[]; out: CrewPerson[] };
export type SplitResult = { slots: number; assigned: number; moved: number; temps: number; short: { date: string; shift: Shift; factoryId: number; missing: number }[] };

const VACATE = ['결근', '연차', '병가', '경조사'];
const FIXED_ROLES = new Set(['반장', 'OP', '설비관리', '생산관리']);

/** 그날 그 교대에 출근하는 사람인지(조 달력·주간고정) */
export function onDuty(p: PersonRow, date: string, shift: Shift): boolean {
  if (p.work_type === '주간고정') return shift === '주간' && !isWeekend(date);
  if (p.work_type !== '교대' || !['A', 'B', 'C'].includes(p.grp)) return false;
  const g = groupsOn(date, p.team); return p.grp === (shift === '주간' ? g.day : g.night);
}

/** 그날 그 교대에 빠지는 사람과 이유 */
export function outReasons(date: string, shift: Shift, db: DB = getDb()): Map<number, string> {
  const m = new Map<number, string>();
  for (const r of db.prepare(`SELECT person_id, kind FROM attendance WHERE date=? AND shift=? AND kind IN (${VACATE.map(() => '?').join(',')})`).all(date, shift, ...VACATE) as { person_id: number; kind: string }[]) m.set(r.person_id, r.kind);
  for (const r of db.prepare("SELECT person_id, kind FROM leave_requests WHERE date=? AND status='승인' AND (shift=? OR kind IN ('연차','병가','경조사'))").all(date, shift) as { person_id: number; kind: string }[]) if (!m.has(r.person_id)) m.set(r.person_id, r.kind);
  const rules = approvedUnavailable(db);
  for (const [pid, rs] of rules) if (!m.has(pid) && isUnavailable(rs, date, shift)) m.set(pid, '불가일');
  return m;
}

/** 나눈 기록. 없으면 null(아직 안 나눔) */
export function crewRows(date: string, shift: Shift, db: DB = getDb()): Map<number, { factory: number; source: '자동' | '수동' }> | null {
  const rows = db.prepare('SELECT person_id, factory_id, source FROM crew WHERE date=? AND shift=?').all(date, shift) as { person_id: number; factory_id: number; source: '자동' | '수동' }[];
  return rows.length ? new Map(rows.map((r) => [r.person_id, { factory: r.factory_id, source: r.source }])) : null;
}
/** 반장에게 온 사람. 아직 안 나눴으면 null(그때는 소속 공장 출근자를 쓴다) */
export function crewIds(date: string, shift: Shift, factoryId: number, db: DB = getDb()): Set<number> | null {
  const rows = crewRows(date, shift, db);
  if (!rows) return null;
  return new Set([...rows].filter(([, v]) => v.factory === factoryId).map(([k]) => k));
}

/** 공장의 그날 필요 인원(생산 계획). 품질검사(기계 라인)는 여자 업무. */
function factoryNeed(date: string, shift: Shift, factoryId: number, db: DB): { planned: boolean; women: number; any: number; total: number } {
  const b = db.prepare('SELECT id FROM boards WHERE date=? AND shift=? AND factory_id=?').get(date, shift, factoryId) as { id: number } | undefined;
  if (!b) return { planned: false, women: 0, any: 0, total: 0 };
  const { posts, needs } = boardNeeds(b.id, db);
  let women = 0, any = 0, planned = false;
  for (const po of posts) { const n = needs.get(po.id); if (!n) continue; planned = planned || !po.fixed; if (po.kind === 'machine' && !po.fixed) women += n; else any += n; }
  return planned ? { planned, women, any, total: women + any } : { planned: false, women: 0, any: 0, total: 0 };
}

const kindOf = (p: PersonRow): CrewKind => p.work_type === '임시' ? '임시' : p.work_type === '주간고정' ? '주간고정' : '조';

export function crewView(date: string, shift: Shift, db: DB = getDb()): CrewView {
  const facs = db.prepare('SELECT id, name FROM factories ORDER BY sort, id').all() as { id: number; name: string }[];
  const ppl = people(db);
  const rows = crewRows(date, shift, db);
  const out = outReasons(date, shift, db);
  const view = (p: PersonRow): CrewPerson => {
    const r = rows?.get(p.id);
    return { id: p.id, name: p.name, grp: p.grp, work_type: p.work_type, kind: kindOf(p), gender: p.gender, role: p.role, home: p.home_factory_id, factory: r ? (r.factory || null) : rows ? null : p.home_factory_id, source: r?.source ?? null, out: out.get(p.id) ?? null };
  };
  const members = ppl.filter((p) => rows?.has(p.id) || (onDuty(p, date, shift)));
  const all = members.map(view);
  return {
    date, shift, decided: !!rows,
    factories: facs.map((f) => { const n = factoryNeed(date, shift, f.id, db); return { id: f.id, name: f.name, planned: n.planned, need: { women: n.women, any: n.any, total: n.total }, people: all.filter((p) => p.factory === f.id && !p.out) }; }),
    rest: all.filter((p) => p.factory === null && !p.out),
    out: all.filter((p) => p.out),
  };
}

/** 한 교대 나누기. mode 'redo'는 자동으로 나눈 기록을 지우고 다시, 'fill'은 아직 안 나눈 출근자만 더한다. 수동 기록은 둘 다 그대로. */
export function splitShift(date: string, shift: Shift, mode: 'fill' | 'redo' = 'fill', db: DB = getDb(), ctx?: { ppl: PersonRow[]; skillF: Map<number, Set<number>> }): Omit<SplitResult, 'slots'> {
  const ppl = ctx?.ppl ?? people(db);
  const skillF = ctx?.skillF ?? skillFactories(db);
  if (mode === 'redo') db.prepare("DELETE FROM crew WHERE date=? AND shift=? AND source='자동'").run(date, shift);
  const facs = (db.prepare('SELECT id FROM factories ORDER BY sort, id').all() as { id: number }[]).map((f) => f.id);
  const out = outReasons(date, shift, db);
  const rows = new Map(((db.prepare('SELECT person_id, factory_id, source FROM crew WHERE date=? AND shift=?').all(date, shift)) as { person_id: number; factory_id: number; source: string }[]).map((r) => [r.person_id, r]));
  // 같은 날 다른 교대에 나눠진 사람은 이 교대에 넣지 않는다(임시 인원이 주야 둘 다 서지 않게)
  const other = new Set((db.prepare('SELECT person_id FROM crew WHERE date=? AND shift<>?').all(date, shift) as { person_id: number }[]).map((r) => r.person_id));
  const ins = db.prepare("INSERT INTO crew (date, shift, person_id, factory_id, source) VALUES (?,?,?,?,'자동') ON CONFLICT(date, shift, person_id) DO UPDATE SET factory_id=excluded.factory_id WHERE crew.source='자동'");
  const at = new Map<number, number>(); // person -> factory (이 교대)
  for (const [pid, r] of rows) at.set(pid, r.factory_id);
  let assigned = 0, moved = 0, temps = 0;
  // 0) 이미 어느 공장 라인에 선 사람은 그 공장에 둔다(반장이 세운 자리와 나누기가 어긋나지 않게)
  const pinned = new Set<number>();
  for (const r of db.prepare('SELECT a.person_id, b.factory_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date=? AND b.shift=?').all(date, shift) as { person_id: number; factory_id: number }[]) {
    if (rows.get(r.person_id)?.source === '수동' || out.has(r.person_id)) continue;
    if (!at.has(r.person_id)) assigned++;
    ins.run(date, shift, r.person_id, r.factory_id); at.set(r.person_id, r.factory_id); pinned.add(r.person_id);
  }
  // 1) 출근자는 소속 공장으로
  for (const p of ppl) {
    if (at.has(p.id) || out.has(p.id) || !onDuty(p, date, shift) || !p.home_factory_id) continue;
    ins.run(date, shift, p.id, p.home_factory_id); at.set(p.id, p.home_factory_id); assigned++;
  }
  // 2) 공장끼리 맞추기. 품질검사(기계 라인)는 여자 업무라 여자 부족도 따로 본다.
  const byId = new Map(ppl.map((p) => [p.id, p]));
  const need = new Map(facs.map((f) => [f, factoryNeed(date, shift, f, db)]));
  const isW = (pid: number): boolean => byId.get(pid)?.gender !== 'M'; // 성별 모름은 여자 자리에 설 수 있는 사람으로 본다
  const countOf = (f: number): { women: number; total: number } => { let women = 0, total = 0; for (const [pid, ff] of at) if (ff === f && !out.has(pid)) { total++; if (isW(pid)) women++; } return { women, total }; };
  const shortOf = (f: number): { women: number; total: number } => { const n = need.get(f)!; if (!n.planned) return { women: 0, total: 0 }; const c = countOf(f); return { women: Math.max(0, n.women - c.women), total: Math.max(0, n.total - c.total) }; };
  const spareOf = (f: number): { women: number; total: number } => { const n = need.get(f)!; if (!n.planned) return { women: 0, total: 0 }; const c = countOf(f); return { women: Math.max(0, c.women - n.women), total: Math.max(0, c.total - n.total) }; };
  const missing = (f: number): number => { const sh = shortOf(f); return Math.max(sh.total, sh.women); };
  for (const f of facs) {
    for (const g of facs) {
      if (g === f) continue;
      for (;;) {
        const sh = shortOf(f), sp = spareOf(g);
        if (sh.total <= 0 && sh.women <= 0) break;
        if (sp.total <= 0) break;
        const wantW = sh.women > 0;
        if (wantW && sp.women <= 0) break; // 저쪽도 여자가 남지 않는다
        const cand = [...at].filter(([pid, ff]) => ff === g && !out.has(pid) && !pinned.has(pid) && rows.get(pid)?.source !== '수동').map(([pid]) => byId.get(pid)!)
          .filter((p) => p && !FIXED_ROLES.has(p.role ?? '') && (wantW ? isW(p.id) : !isW(p.id) || sp.women > 0));
        if (!cand.length) break;
        cand.sort((a, z) => Number(skillF.get(z.id)?.has(f) ?? false) - Number(skillF.get(a.id)?.has(f) ?? false) || a.name.localeCompare(z.name, 'ko'));
        const p = cand[0];
        ins.run(date, shift, p.id, f); at.set(p.id, f); moved++;
      }
    }
  }
  // 3) 그래도 모자라면 임시 인원(여자 부족이면 여자·성별 모름 임시 인원부터)
  for (const f of facs) {
    if (missing(f) <= 0) continue;
    const cand = ppl.filter((p) => p.work_type === '임시' && !at.has(p.id) && !other.has(p.id) && !out.has(p.id))
      .sort((a, z) => Number(z.home_factory_id === f) - Number(a.home_factory_id === f) || Number(skillF.get(z.id)?.has(f) ?? false) - Number(skillF.get(a.id)?.has(f) ?? false) || a.id - z.id);
    for (const p of cand) {
      const sh = shortOf(f);
      if (sh.total <= 0 && sh.women <= 0) break;
      if (sh.women > 0 && !isW(p.id)) continue; // 여자 자리가 남았으면 남자 임시 인원은 건너뛴다
      ins.run(date, shift, p.id, f); at.set(p.id, f); temps++;
    }
  }
  return { assigned, moved, temps, short: facs.map((f) => ({ date, shift, factoryId: f, missing: missing(f) })).filter((x) => x.missing > 0) };
}

/** 사람마다 「할 줄 아는 라인」이 있는 공장 */
function skillFactories(db: DB): Map<number, Set<number>> {
  const m = new Map<number, Set<number>>();
  for (const r of db.prepare("SELECT s.person_id, po.factory_id FROM skills s JOIN posts po ON po.id=s.post_id WHERE s.level IN ('가능','숙련')").all() as { person_id: number; factory_id: number }[]) {
    if (!m.has(r.person_id)) m.set(r.person_id, new Set()); m.get(r.person_id)!.add(r.factory_id);
  }
  return m;
}

/** 기간 나누기(주·달). 생산 계획이 있는 교대만. */
export function splitRange(from: string, to: string, mode: 'fill' | 'redo' = 'fill', db: DB = getDb()): SplitResult {
  const slots = db.prepare('SELECT DISTINCT date, shift FROM boards WHERE date BETWEEN ? AND ? ORDER BY date, shift').all(from, to) as { date: string; shift: Shift }[];
  const ctx = { ppl: people(db), skillF: skillFactories(db) };
  const res: SplitResult = { slots: 0, assigned: 0, moved: 0, temps: 0, short: [] };
  const run = (): void => {
    for (const s of slots) {
      const planned = db.prepare("SELECT 1 FROM boards b JOIN board_posts bp ON bp.board_id=b.id WHERE b.date=? AND b.shift=? AND ((bp.product IS NOT NULL AND bp.product<>'') OR COALESCE(bp.need,0)>0) LIMIT 1").get(s.date, s.shift);
      if (!planned) continue;
      const r = splitShift(s.date, s.shift, mode, db, ctx);
      res.slots++; res.assigned += r.assigned; res.moved += r.moved; res.temps += r.temps; res.short.push(...r.short);
    }
  };
  db.prepare('BEGIN').run(); try { run(); db.prepare('COMMIT').run(); } catch (e) { db.prepare('ROLLBACK').run(); throw e; }
  return res;
}

/** 한 사람을 다른 공장으로(팀장이 직접). factoryId null이면 이 교대에서 뺀다(쉬게 하거나 다른 일). 이미 그 공장 라인에 서 있으면 그 자리에서 뺀다. */
export function moveCrew(date: string, shift: Shift, personId: number, factoryId: number | null, db: DB = getDb()): { ok: boolean; message: string; removedFrom?: string } {
  const p = db.prepare('SELECT name FROM people WHERE id=?').get(personId) as { name: string } | undefined;
  if (!p) return { ok: false, message: '없는 사람입니다' };
  // 처음 손대는 교대면 먼저 자동으로 나눠 둔다(한 사람만 기록되면 나머지가 다 빠진 것처럼 보이므로)
  if (!crewRows(date, shift, db)) splitShift(date, shift, 'fill', db);
  let removedFrom: string | undefined;
  const placed = db.prepare('SELECT a.id, b.factory_id, po.code FROM assignments a JOIN boards b ON b.id=a.board_id JOIN posts po ON po.id=a.post_id WHERE b.date=? AND b.shift=? AND a.person_id=?').all(date, shift, personId) as { id: number; factory_id: number; code: string }[];
  for (const a of placed) if (a.factory_id !== factoryId) { db.prepare('DELETE FROM assignments WHERE id=?').run(a.id); removedFrom = `${a.factory_id}공장 ${a.code}`; }
  if (factoryId === null) {
    db.prepare("INSERT INTO crew (date, shift, person_id, factory_id, source) VALUES (?,?,?,0,'수동') ON CONFLICT(date, shift, person_id) DO UPDATE SET factory_id=0, source='수동'").run(date, shift, personId);
    return { ok: true, message: `${p.name}: 이 교대에서 뺐습니다.${removedFrom ? ` (${removedFrom} 자리에서도 뺌)` : ''}`, removedFrom };
  }
  db.prepare("INSERT INTO crew (date, shift, person_id, factory_id, source) VALUES (?,?,?,?,'수동') ON CONFLICT(date, shift, person_id) DO UPDATE SET factory_id=excluded.factory_id, source='수동'").run(date, shift, personId, factoryId);
  return { ok: true, message: `${p.name}: ${factoryId}공장으로 보냈습니다.${removedFrom ? ` (${removedFrom} 자리에서 뺌)` : ''}`, removedFrom };
}

/** 남는 공장에서 모자라는 공장으로 n명 데려오기 (자동으로 고름, 직책 제외, 여자·그 공장 라인 가능한 사람 먼저) */
export function takeCrew(date: string, shift: Shift, fromFactory: number, toFactory: number, count: number, db: DB = getDb()): { ok: boolean; message: string; moved: number } {
  if (!crewRows(date, shift, db)) splitShift(date, shift, 'fill', db);
  const skillF = skillFactories(db);
  const byId = new Map(people(db).map((p) => [p.id, p]));
  const out = outReasons(date, shift, db);
  const placedThere = new Set((db.prepare('SELECT a.person_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date=? AND b.shift=? AND b.factory_id=?').all(date, shift, fromFactory) as { person_id: number }[]).map((r) => r.person_id));
  const cand = (db.prepare('SELECT person_id FROM crew WHERE date=? AND shift=? AND factory_id=?').all(date, shift, fromFactory) as { person_id: number }[])
    .map((r) => byId.get(r.person_id)!).filter((p) => p && !out.has(p.id) && !FIXED_ROLES.has(p.role ?? ''))
    .sort((a, z) => Number(placedThere.has(a.id)) - Number(placedThere.has(z.id)) || Number(z.gender !== 'M') - Number(a.gender !== 'M') || Number(skillF.get(z.id)?.has(toFactory) ?? false) - Number(skillF.get(a.id)?.has(toFactory) ?? false) || a.name.localeCompare(z.name, 'ko'));
  const picks = cand.slice(0, Math.max(0, count));
  for (const p of picks) moveCrew(date, shift, p.id, toFactory, db);
  return { ok: picks.length > 0, message: picks.length ? `${fromFactory}공장에서 ${picks.length}명을 ${toFactory}공장으로 보냈습니다.` : `${fromFactory}공장에서 보낼 사람이 없습니다.`, moved: picks.length };
}

/** 근무자 화면용: 앞으로 며칠 이 사람이 나눠진 공장(기록이 있는 날만) */
export function myCrew(personId: number, from: string, days: number, db: DB = getDb()): Map<string, { shift: Shift; factory: number }> {
  const rows = db.prepare('SELECT date, shift, factory_id FROM crew WHERE person_id=? AND date BETWEEN ? AND ? AND factory_id>0').all(personId, from, addDays(from, days)) as { date: string; shift: Shift; factory_id: number }[];
  return new Map(rows.map((r) => [r.date, { shift: r.shift, factory: r.factory_id }]));
}
