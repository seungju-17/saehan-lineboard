import { getDb, type DB } from './db';
import { addDays, groupsOn, todaySeoul, weekRange, type Shift } from './shift';
import { approvedUnavailable, isUnavailable, isWeekend, people } from './repo';
import { boardNeeds } from './planner';
import { listVendors, vendorRequests, type Vendor, type VendorRequest } from './outsource';

/** 인원 과부족 (주 단위, 공장까지).
 *  관리자(팀장)는 그날 출근하는 사람을 공장별로 나누고(crew.ts), 공장마다 모자라는지 남는지 본다. 라인에 누구를 세울지는 반장이 그날 「오늘 배치」에서 정한다.
 *  필요 인원: 그날 표의 생산 계획(라인별 필요 인원 + 직책). 표가 없으면 「계획 없음」.
 *  가용 인원: 팀장이 나눴으면 이 공장으로 나눈 사람 − 결근·휴가. 안 나눴으면 이 공장 소속 출근 조(교대)와 주간고정(평일 주간) − 휴가·결근·불가일 − 다른 공장 표에 간 사람 + 이 표에 들어온 다른 공장·임시 인원 + 확정된 아웃소싱(표에 아직 안 넣은 만큼).
 *  성별: 기계 라인(품질검사)은 여자 업무라 여자 또는 성별 모름으로만 채운다. 나머지(지원·운반·직책)는 누구나.
 *  부족이면 아웃소싱 요청(주야·남녀), 남으면 다른 공장 지원이나 휴무를 정한다. */
export type StaffCell = {
  date: string; shift: Shift; factoryId: number; weekend: boolean; planned: boolean;
  need: { women: number; any: number; total: number };
  have: { women: number; men: number; unknown: number; total: number; temps: number; extra: number };
  out: number; offCrew: number;
  short: { women: number; any: number };
  spare: { women: number; men: number; unknown: number; total: number };
  vendor: { requested: { women: number; any: number }; confirmed: number };
  toRequest: { women: number; any: number };
  supportFrom: { factoryId: number; count: number } | null;
  /** 팀장이 이 교대 인원을 공장별로 나눴는지(나누기 전에는 소속 공장 출근자로 센다) */
  split: boolean;
};
export type StaffWeek = { from: string; to: string; today: string; days: string[]; factories: { id: number; name: string }[]; cells: StaffCell[]; vendors: Vendor[]; requests: VendorRequest[] };

const VACATE = ['결근', '연차', '병가', '경조사'];

/** 남녀 배분. 기계(여자 업무)부터 여자 → 성별 모름, 나머지는 남자 → 남은 여자 → 남은 모름. */
export function allocate(need: { women: number; any: number }, have: { women: number; men: number; unknown: number }): { short: { women: number; any: number }; spare: { women: number; men: number; unknown: number } } {
  const w1 = Math.min(have.women, need.women); let rem = need.women - w1;
  const a1 = Math.min(have.unknown, rem); rem -= a1;
  const shortW = rem;
  const o1 = Math.min(have.men, need.any); let o = need.any - o1;
  const o2 = Math.min(have.women - w1, o); o -= o2;
  const o3 = Math.min(have.unknown - a1, o); o -= o3;
  return { short: { women: shortW, any: o }, spare: { women: have.women - w1 - o2, men: have.men - o1, unknown: have.unknown - a1 - o3 } };
}

export function staffingWeek(date: string = todaySeoul(), db: DB = getDb(), today: string = todaySeoul()): StaffWeek {
  const { from, to } = weekRange(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const factories = db.prepare('SELECT id, name FROM factories ORDER BY sort, id').all() as { id: number; name: string }[];
  const ppl = people(db);
  const byId = new Map(ppl.map((p) => [p.id, p]));
  const rules = approvedUnavailable(db);
  const vendors = listVendors(db);
  const requests = vendorRequests(from, to, db, today);
  // 그날 교대에 빠지는 사람: 자리를 비우는 근태, 승인된 휴가(연차·병가는 그날 전체)
  const att = db.prepare(`SELECT date, shift, person_id FROM attendance WHERE date BETWEEN ? AND ? AND kind IN (${VACATE.map(() => '?').join(',')})`).all(from, to, ...VACATE) as { date: string; shift: Shift; person_id: number }[];
  const lv = db.prepare("SELECT date, shift, kind, person_id FROM leave_requests WHERE status='승인' AND date BETWEEN ? AND ?").all(from, to) as { date: string; shift: Shift; kind: string; person_id: number }[];
  const outKey = new Set<string>();
  for (const a of att) outKey.add(`${a.date}|${a.shift}|${a.person_id}`);
  for (const l of lv) { for (const s of (l.kind === '연차' || l.kind === '병가' || l.kind === '경조사') ? ['주간', '야간'] : [l.shift]) outKey.add(`${l.date}|${s}|${l.person_id}`); }
  // 표와 배치
  const boards = db.prepare('SELECT id, date, shift, factory_id FROM boards WHERE date BETWEEN ? AND ?').all(from, to) as { id: number; date: string; shift: Shift; factory_id: number }[];
  const boardOf = new Map(boards.map((b) => [`${b.date}|${b.shift}|${b.factory_id}`, b.id]));
  const asg = db.prepare('SELECT a.board_id, a.person_id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.date BETWEEN ? AND ?').all(from, to) as { board_id: number; person_id: number }[];
  const onBoard = new Map<number, number[]>(); for (const a of asg) onBoard.set(a.board_id, [...(onBoard.get(a.board_id) ?? []), a.person_id]);
  const boardKey = new Map(boards.map((b) => [b.id, b]));
  // 다른 공장 표에 간 사람(그날 그 교대)
  const placedAt = new Map<string, number>(); // date|shift|person -> factory
  for (const a of asg) { const b = boardKey.get(a.board_id)!; placedAt.set(`${b.date}|${b.shift}|${a.person_id}`, b.factory_id); }

  // 팀장이 나눈 공장별 인원(날짜|교대 → 사람 → 공장, 0은 이 교대에서 뺀 사람)
  const crewBy = new Map<string, Map<number, number>>();
  for (const r of db.prepare('SELECT date, shift, person_id, factory_id FROM crew WHERE date BETWEEN ? AND ?').all(from, to) as { date: string; shift: Shift; person_id: number; factory_id: number }[]) {
    const k = `${r.date}|${r.shift}`; if (!crewBy.has(k)) crewBy.set(k, new Map()); crewBy.get(k)!.set(r.person_id, r.factory_id);
  }
  const cells: StaffCell[] = [];
  for (const d of days) for (const shift of ['주간', '야간'] as Shift[]) for (const f of factories) {
    const weekend = isWeekend(d);
    const onDuty = (p: typeof ppl[number]): boolean => {
      if (p.home_factory_id !== f.id) return false;
      if (p.work_type === '주간고정') return shift === '주간' && !weekend;
      if (p.work_type !== '교대' || !['A', 'B', 'C'].includes(p.grp)) return false;
      const g = groupsOn(d, p.team); return p.grp === (shift === '주간' ? g.day : g.night);
    };
    const isOut = (pid: number): boolean => outKey.has(`${d}|${shift}|${pid}`) || isUnavailable(rules.get(pid), d, shift);
    const rows = crewBy.get(`${d}|${shift}`);
    const crew = rows ? ppl.filter((p) => rows.get(p.id) === f.id) : ppl.filter(onDuty);
    const counted = new Set<number>();
    let out = 0;
    const have = { women: 0, men: 0, unknown: 0, total: 0, temps: 0, extra: 0 };
    const add = (g: string | null | undefined): void => { if (g === 'M') have.men++; else if (g === 'F') have.women++; else have.unknown++; };
    for (const p of crew) {
      if (isOut(p.id)) { out++; continue; }
      if (!rows) { const at = placedAt.get(`${d}|${shift}|${p.id}`); if (at !== undefined && at !== f.id) continue; } // 다른 공장 지원 중
      if (p.work_type === '임시') have.temps++;
      add(p.gender); counted.add(p.id);
    }
    const bid = boardOf.get(`${d}|${shift}|${f.id}`);
    for (const pid of bid ? onBoard.get(bid) ?? [] : []) {
      const p = byId.get(pid); if (!p) continue;
      if (counted.has(pid) || (!rows && p.home_factory_id === f.id && onDuty(p))) continue; // 위에서 셌다
      if (rows?.has(pid)) continue; // 나눈 교대에서 다른 공장(또는 빼기)으로 정해진 사람은 그쪽 인원이다
      if (p.work_type === '임시') have.temps++;
      add(p.gender);
    }
    // 아웃소싱: 확정 인원 중 표에 아직 안 들어간 만큼(표의 임시 인원을 먼저 그 몫으로 본다)
    const reqs = requests.filter((r) => r.date === d && r.shift === shift && r.factory_id === f.id);
    const confirmed = reqs.filter((r) => r.status === '확정');
    const confTotal = confirmed.reduce((t, r) => t + (r.confirmed ?? 0), 0);
    let extra = Math.max(0, confTotal - have.temps);
    // 표에 아직 안 들어간 확정 인원은 요청한 성별 비율대로 더한다(무관은 성별 모름)
    if (extra > 0) {
      const share = (g: string): number => confirmed.filter((r) => r.gender === g).reduce((t, r) => t + (r.confirmed ?? 0), 0);
      const w = Math.round(extra * share('여') / confTotal), m = Math.round(extra * share('남') / confTotal);
      have.women += w; have.men += m; have.unknown += extra - w - m;
    } else extra = 0;
    have.extra = extra;
    have.total = have.women + have.men + have.unknown;
    // 필요 인원
    let need = { women: 0, any: 0, total: 0 }; let planned = false;
    if (bid) {
      const { posts, needs } = boardNeeds(bid, db);
      for (const po of posts) { const n = needs.get(po.id); if (!n) continue; planned = planned || !po.fixed; if (po.kind === 'machine' && !po.fixed) need.women += n; else need.any += n; }
      if (!planned) need = { women: 0, any: 0, total: 0 };
    }
    need.total = need.women + need.any;
    const al = planned ? allocate(need, have) : { short: { women: 0, any: 0 }, spare: { women: 0, men: 0, unknown: 0 } };
    const pending = reqs.filter((r) => r.status === '요청');
    const requested = { women: pending.filter((r) => r.gender === '여').reduce((t, r) => t + r.count, 0), any: pending.filter((r) => r.gender !== '여').reduce((t, r) => t + r.count, 0) };
    // 쉬는 조(대체 요청 대상) 인원
    const offCrew = ppl.filter((p) => p.home_factory_id === f.id && p.work_type === '교대' && ['A', 'B', 'C'].includes(p.grp) && groupsOn(d, p.team).off === p.grp && !isOut(p.id)).length;
    cells.push({
      date: d, shift, factoryId: f.id, weekend, planned, need, have, out, offCrew,
      short: al.short, spare: { ...al.spare, total: planned ? al.spare.women + al.spare.men + al.spare.unknown : 0 },
      vendor: { requested, confirmed: confTotal },
      toRequest: { women: Math.max(0, al.short.women - requested.women), any: Math.max(0, al.short.any - requested.any) },
      supportFrom: null, split: !!rows,
    });
  }
  // 다른 공장 지원 제안: 같은 날 같은 교대에 다른 공장이 남으면, 남녀를 맞춰 보낼 수 있는 만큼
  for (const c of cells) {
    if (c.short.women + c.short.any === 0) continue;
    for (const o of cells) {
      if (o === c || o.date !== c.date || o.shift !== c.shift || !o.planned || o.spare.total === 0) continue;
      const wFit = Math.min(c.short.women, o.spare.women + o.spare.unknown);
      const anyFit = Math.min(c.short.any, o.spare.total - wFit);
      const n = wFit + anyFit;
      if (n > 0 && (!c.supportFrom || n > c.supportFrom.count)) c.supportFrom = { factoryId: o.factoryId, count: n };
    }
  }
  return { from, to, today, days, factories, cells, vendors, requests };
}
