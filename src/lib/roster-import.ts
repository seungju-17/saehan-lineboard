import * as XLSX from 'xlsx';
import type { DB } from './db';
import { getDb } from './db';

/** 직원 명단 가져오기: 「직원 신상 관리」 시트(성명·소속회사·근무부서·근무조·근무조 직무코드·입사일·연락처)를 사람 명단에 맞춘다.
 *  라인에 배치하는 생산1팀PET·생산1팀PE·생산2팀만 가져오고, 생산지원팀·업무지원팀(출하·원료·식당·경비)은 건너뛴다.
 *  같은 이름이 있으면 그 사람을 고치고(임시로 들어온 이름이면 정식 인원으로), 없으면 새로 넣는다. 엑셀에 없는 사람은 지우지 않고 알리기만 한다. */
export type RosterRow = {
  name: string; affiliation: string | null; dept: string; grp: string; work_type: '교대' | '주간고정';
  role: string; gender: 'M' | 'F' | null; job_code: string | null; hired_on: string | null; phone: string | null;
  home_factory_id: number; unit: string;
};
export type RosterParse = { rows: RosterRow[]; skipped: { name: string; why: string }[]; problems: string[]; sheet: string | null };
export type RosterChange = { name: string; fields: string[] };
export type RosterSummary = { applied: boolean; added: string[]; changed: RosterChange[]; same: number; ambiguous: string[]; missing: string[] };

const LINE_DEPTS: Record<string, number> = { 생산1팀PET: 1, 생산1팀PE: 1, 생산2팀: 2 };
const norm = (v: unknown): string => String(v ?? '').replace(/\s+/g, '');

function cellDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null; }
  if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const m = String(v).trim().match(/^(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}

/** 직무코드 「PET1-AM3」: 부서-조·성별(M 남 / W 여)·번호. 남자 1번 반장, 2·3번 OP, 4번부터 운반포장. 여자는 검사원. */
export function roleOf(code: string | null): { role: string; gender: 'M' | 'F' | null } {
  const m = (code ?? '').trim().match(/-([A-Z])([MW])(\d+)$/);
  if (!m) return { role: '미정', gender: null };
  if (m[2] === 'W') return { role: '검사원', gender: 'F' };
  const n = Number(m[3]);
  return { role: n === 1 ? '반장' : n <= 3 ? 'OP' : '운반포장', gender: 'M' };
}

function phoneOf(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return null;
}

export function parseRosterSheet(data: ArrayBuffer | Uint8Array): RosterParse {
  const wb = XLSX.read(data, { type: 'array' });
  const problems: string[] = [];
  for (const sheet of [...wb.SheetNames].sort((a, b) => Number(norm(b).includes('신상')) - Number(norm(a).includes('신상')))) {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, raw: true, defval: null });
    const hi = grid.findIndex((r) => Array.isArray(r) && r.some((c) => norm(c) === '성명'));
    if (hi < 0) continue;
    const head = grid[hi].map(norm);
    const col = (...names: string[]): number => head.findIndex((h) => names.includes(h)); // 같은 이름 칸이 여럿이면 첫 칸
    const c = { name: col('성명'), aff: col('소속회사', '소속'), dept: col('근무부서', '부서'), grp: col('근무조'), code: col('근무조직무코드', '직무코드'), hired: col('입사일'), phone: col('연락처', '전화번호') };
    if (c.dept < 0 || c.grp < 0) { problems.push(`「${sheet}」 시트에 근무부서·근무조 칸이 없습니다.`); continue; }
    const rows: RosterRow[] = []; const skipped: { name: string; why: string }[] = [];
    for (const r of grid.slice(hi + 1)) {
      const name = norm(r?.[c.name]);
      if (!name) continue;
      const dept = norm(r[c.dept]); const grpRaw = norm(r[c.grp]);
      if (!(dept in LINE_DEPTS)) { skipped.push({ name, why: dept ? `${dept}(라인 배치 대상 아님)` : '근무부서 없음' }); continue; }
      const shift = ['A', 'B', 'C'].includes(grpRaw);
      if (!shift && grpRaw !== '주전반') { skipped.push({ name, why: `근무조 「${grpRaw || '빈칸'}」` }); continue; }
      const job_code = c.code >= 0 ? (norm(r[c.code]) || null) : null;
      const affiliation = c.aff >= 0 ? (norm(r[c.aff]) || null) : null;
      const grp = shift ? grpRaw : '주전';
      const { role, gender } = roleOf(job_code);
      const unit = dept === '생산1팀PE' ? 'PE 협력사' : !shift ? '주전반' : affiliation === '새한' ? '교대반' : `협력사 ${grp}조`;
      rows.push({ name, affiliation, dept, grp, work_type: shift ? '교대' : '주간고정', role, gender, job_code, hired_on: c.hired >= 0 ? cellDate(r[c.hired]) : null, phone: c.phone >= 0 ? phoneOf(r[c.phone]) : null, home_factory_id: LINE_DEPTS[dept], unit });
    }
    return { rows, skipped, problems, sheet };
  }
  return { rows: [], skipped: [], problems: problems.length ? problems : ['「성명」 칸이 있는 시트를 찾지 못했습니다. 「직원 신상 관리」 시트를 올려 주세요.'], sheet: null };
}

const LABEL: Record<string, string> = { affiliation: '소속', dept: '부서', grp: '조', work_type: '근무 형태', role: '직무', gender: '성별', job_code: '직무코드', hired_on: '입사일', phone: '연락처', home_factory_id: '공장', unit: '구분', active: '재직' };
type Existing = { id: number; name: string; work_type: string; active: number } & Record<string, unknown>;

/** apply=false면 무엇이 바뀌는지만 돌려준다(미리 보기). */
export function importRoster(rows: RosterRow[], apply: boolean, db: DB = getDb()): RosterSummary {
  const all = db.prepare('SELECT id, name, affiliation, dept, grp, work_type, role, gender, job_code, hired_on, phone, home_factory_id, unit, active FROM people').all() as Existing[];
  const byName = new Map<string, Existing[]>();
  for (const p of all) { const k = norm(p.name); byName.set(k, [...(byName.get(k) ?? []), p]); }
  const out: RosterSummary = { applied: apply, added: [], changed: [], same: 0, ambiguous: [], missing: [] };
  const seen = new Set<number>();
  const run = (): void => {
    for (const r of rows) {
      const hits = byName.get(norm(r.name)) ?? [];
      const regular = hits.filter((h) => h.work_type !== '임시');
      const target = regular.length === 1 ? regular[0] : regular.length === 0 ? hits[0] : null;
      if (regular.length > 1) { out.ambiguous.push(r.name); regular.forEach((h) => seen.add(h.id)); continue; }
      const want: Record<string, unknown> = { affiliation: r.affiliation, dept: r.dept, grp: r.grp, work_type: r.work_type, role: r.role, job_code: r.job_code, home_factory_id: r.home_factory_id, unit: r.unit, active: 1 };
      if (r.gender) want.gender = r.gender;
      if (r.hired_on) want.hired_on = r.hired_on; // 빈칸이면 있던 값을 지우지 않는다
      if (r.phone) want.phone = r.phone;
      if (!target) {
        out.added.push(r.name);
        if (apply) { const keys = Object.keys(want); db.prepare(`INSERT INTO people (name, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`).run(r.name, ...keys.map((k) => want[k] as string | number | null)); }
        continue;
      }
      seen.add(target.id);
      const diff = Object.keys(want).filter((k) => String(target[k] ?? '') !== String(want[k] ?? ''));
      if (!diff.length) { out.same++; continue; }
      out.changed.push({ name: r.name, fields: diff.map((k) => LABEL[k] ?? k) });
      if (apply) db.prepare(`UPDATE people SET ${diff.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...diff.map((k) => want[k] as string | number | null), target.id);
    }
  };
  if (apply) { db.prepare('BEGIN').run(); try { run(); db.prepare('COMMIT').run(); } catch (e) { db.prepare('ROLLBACK').run(); throw e; } } else run();
  // 엑셀에 없는 정식 인원(교대·주간고정): 지우지 않고 이름만 알린다
  out.missing = all.filter((p) => p.active === 1 && p.work_type !== '임시' && !seen.has(p.id) && !rows.some((r) => norm(r.name) === norm(p.name))).map((p) => p.name).sort((a, b) => a.localeCompare(b, 'ko'));
  return out;
}
