/** 하루 배치 안내문: 지원팀이 협력사·근무자에게 보내는 「부서별 근무자 배치」(근무배치표 VER.01 양식).
 *  야간 표에서 열면 그날 야간 → 다음날 주간, 다음날이 주말이면 그날 야간까지(주말 양식: 야 → 주 → 야). 주간 표에서 열면 그 주간만(월요일 양식).
 *  생산1팀 = 1공장(PE·PET 구역으로 나눔), 생산2팀 = 2공장. BOX&운반 자리는 「남 BOX&운반」, 라인은 「여 품질검사」. 반장·OP 직책은 양식에 줄이 없어 넣지 않는다. */
import * as XLSX from 'xlsx';
import type { DB } from './db';
import { getDb } from './db';
import { VACATING_KINDS } from './rules';
import { addDays, fmtKo, teamOf, type Shift } from './shift';

export type NoticeRow = { team: '생산1팀' | '생산2팀'; sex: '남' | '여'; job: 'BOX&운반' | '품질검사'; zone: 'PE' | 'PET' | null; names: string[] };
export const NOTICE_DEPTS = ['생산1팀 PE', '생산1팀 PET', '생산2팀', '기타'] as const;
export type NoticeDept = typeof NOTICE_DEPTS[number];
export type NoticeBlock = { date: string; shift: Shift; rows: NoticeRow[]; total: number; notes: Record<NoticeDept, string>; noBoard: string[] };

export const DEFAULT_NOTICE = [
  '1. 개인적인 휴무 시 해당 부서 팀장·반장님께 먼저 보고하고, 최소 근무 투입 하루 전에 연락해 주시기 바랍니다. (중요)',
  '2. 인원 배치 조정 및 인원 조정은 17시 이후에는 불가능합니다. (통근버스 운행 등의 사유)',
  '3. 연락처 : 지원팀 담당자 (사무실 / H.P)',
].join('\n');

/** 안내문에 넣을 교대들 */
export function noticeShifts(date: string, shift: Shift): { date: string; shift: Shift }[] {
  if (shift === '주간') return [{ date, shift: '주간' }];
  const next = addDays(date, 1);
  const wd = new Date(next + 'T00:00:00Z').getUTCDay();
  const out: { date: string; shift: Shift }[] = [{ date, shift: '야간' }, { date: next, shift: '주간' }];
  if (wd === 0 || wd === 6) out.push({ date: next, shift: '야간' });
  return out;
}

const ROW_KEYS: Omit<NoticeRow, 'names'>[] = [
  { team: '생산1팀', sex: '남', job: 'BOX&운반', zone: 'PE' }, { team: '생산1팀', sex: '남', job: 'BOX&운반', zone: 'PET' },
  { team: '생산1팀', sex: '여', job: '품질검사', zone: 'PE' }, { team: '생산1팀', sex: '여', job: '품질검사', zone: 'PET' },
  { team: '생산2팀', sex: '남', job: 'BOX&운반', zone: null }, { team: '생산2팀', sex: '여', job: '품질검사', zone: null },
];

function block(date: string, shift: Shift, db: DB): NoticeBlock {
  const rows: NoticeRow[] = ROW_KEYS.map((k) => ({ ...k, names: [] }));
  const notes = Object.fromEntries(NOTICE_DEPTS.map((d) => [d, ''])) as Record<NoticeDept, string>;
  const extra: Record<NoticeDept, string[]> = { '생산1팀 PE': [], '생산1팀 PET': [], 생산2팀: [], 기타: [] };
  const noBoard: string[] = [];
  const away = new Set((db.prepare(`SELECT person_id FROM attendance WHERE date=? AND shift=? AND kind IN (${VACATING_KINDS.map(() => '?').join(',')})`).all(date, shift, ...VACATING_KINDS) as { person_id: number }[]).map((r) => r.person_id));
  for (const factory of [1, 2]) {
    const team = factory === 1 ? '생산1팀' : '생산2팀';
    const b = db.prepare('SELECT id, note FROM boards WHERE date=? AND shift=? AND factory_id=?').get(date, shift, factory) as { id: number; note: string | null } | undefined;
    if (!b) { noBoard.push(`${factory}공장`); continue; }
    if (b.note) extra.기타.push(`${factory}공장: ${b.note}`);
    const seen = new Set<number>();
    const as = db.prepare(`SELECT a.person_id, p.name, p.gender, po.kind, po.zone, po.fixed FROM assignments a JOIN posts po ON po.id=a.post_id JOIN people p ON p.id=a.person_id
      WHERE a.board_id=? ORDER BY po.sort, a.id`).all(b.id) as { person_id: number; name: string; gender: string | null; kind: string; zone: string; fixed: number }[];
    for (const a of as) {
      if (a.fixed || seen.has(a.person_id) || away.has(a.person_id)) continue;
      seen.add(a.person_id);
      // BOX&운반 자리 → 남 BOX&운반, 라인 → 여 품질검사. 「기타」(교육·선별) 자리는 성별로 나눈다.
      const sex = a.kind === 'support' ? '남' : a.kind === 'machine' ? '여' : a.gender === 'M' ? '남' : '여';
      const zone = factory === 1 ? (a.zone === 'PE' ? 'PE' : 'PET') : null;
      rows.find((r) => r.team === team && r.sex === sex && r.zone === zone)!.names.push(a.name);
    }
  }
  // 근태: 그 교대에 빠지는 사람을 부서별로
  const att = db.prepare(`SELECT at.kind, p.name, p.home_factory_id, p.unit FROM attendance at JOIN people p ON p.id=at.person_id WHERE at.date=? AND at.shift=? ORDER BY at.kind, p.name`).all(date, shift) as { kind: string; name: string; home_factory_id: number | null; unit: string | null }[];
  const byDept = new Map<NoticeDept, Map<string, string[]>>();
  for (const a of att) {
    const t = teamOf(a);
    const dept: NoticeDept = t === '2공장' ? '생산2팀' : t === 'PE' ? '생산1팀 PE' : a.home_factory_id === 1 ? '생산1팀 PET' : '기타';
    if (!byDept.has(dept)) byDept.set(dept, new Map());
    const m = byDept.get(dept)!; m.set(a.kind, [...(m.get(a.kind) ?? []), a.name]);
  }
  for (const [dept, m] of byDept) extra[dept].unshift([...m].map(([k, ns]) => `${k} ${ns.join(', ')}`).join(' · '));
  for (const d of NOTICE_DEPTS) notes[d] = extra[d].join(' / ');
  return { date, shift, rows, total: rows.reduce((t, r) => t + r.names.length, 0), notes, noBoard };
}

export function noticeBlocks(date: string, shift: Shift, db: DB = getDb()): NoticeBlock[] {
  return noticeShifts(date, shift).map((s) => block(s.date, s.shift, db));
}

const rowLabel = (r: NoticeRow): string => `${r.team}${r.zone ? ` ${r.zone}` : ''} ${r.sex} ${r.job}`;

/** 카카오톡 등에 붙여 넣는 글 */
export function noticeText(blocks: NoticeBlock[], notice: string): string {
  const out: string[] = ['[부서별 근무자 배치]'];
  for (const b of blocks) {
    out.push('', `■ ${fmtKo(b.date)} ${b.shift}근무 · 총 ${b.total}명`);
    for (const r of b.rows) if (r.names.length) out.push(`${rowLabel(r)} ${r.names.length}명: ${r.names.join(', ')}`);
    if (b.total === 0) out.push('배치된 사람이 없습니다.');
    for (const d of NOTICE_DEPTS) if (b.notes[d]) out.push(`· ${d}: ${b.notes[d]}`);
  }
  if (notice.trim()) out.push('', '※ 공지사항', notice.trim());
  return out.join('\n');
}

/** 엑셀(근무배치표 양식 칸 배치: A 부서 · B 성별 · C 직무 · D 구분 · E~K 근무자 · L 인원 · M 계 · N 비고) */
export function noticeSheet(blocks: NoticeBlock[], notice: string): XLSX.WorkSheet {
  const aoa: (string | number | null)[][] = [['부 서 별  근 무 자  배 치']];
  const merges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 13 } }];
  const m = (r1: number, c1: number, r2: number, c2: number): void => { if (r1 !== r2 || c1 !== c2) merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } }); };
  const put = (cells: (string | number | null)[]): number => { const r = aoa.length; const row = Array<string | number | null>(14).fill(null); cells.forEach((v, i) => { row[i] = v; }); aoa.push(row); return r; };
  for (const b of blocks) {
    let r = put([`${b.shift}근무`, null, null, null, fmtKo(b.date), null, null, null, null, null, null, '총인원', null, b.total]);
    m(r, 0, r, 3); m(r, 4, r, 10); m(r, 11, r, 12);
    r = put(['부서', null, null, null, '부 서 별  근 무 자  배 치', null, null, null, null, null, null, '인원', '계', '비고']); m(r, 0, r, 3); m(r, 4, r, 10);
    for (const team of ['생산1팀', '생산2팀'] as const) {
      const rs = b.rows.filter((x) => x.team === team);
      const start = aoa.length; const sum = rs.reduce((t, x) => t + x.names.length, 0);
      rs.forEach((x, i) => {
        const prev = rs[i - 1];
        const rr = put([i === 0 ? team : null, prev?.sex === x.sex ? null : x.sex, prev?.job === x.job ? null : x.job, x.zone, x.names.join(', '), null, null, null, null, null, null, x.names.length, i === 0 ? sum : null, null]);
        m(rr, 4, rr, 10);
        if (prev?.sex === x.sex) { m(rr - 1, 1, rr, 1); m(rr - 1, 2, rr, 2); }
      });
      m(start, 0, aoa.length - 1, 0); m(start, 12, aoa.length - 1, 12);
    }
    r = put(['부서', null, null, null, '기타 내용', null, null, null, null, null, null, '비고']); m(r, 0, r, 3); m(r, 4, r, 10); m(r, 11, r, 13);
    for (const d of NOTICE_DEPTS) { r = put([d, null, null, null, b.notes[d] || null]); m(r, 0, r, 3); m(r, 4, r, 10); m(r, 11, r, 13); }
    put([]);
  }
  const lines = notice.trim() ? notice.trim().split('\n') : [];
  lines.forEach((t, i) => { const r = put([i === 0 ? '공지사항' : null, null, t]); m(r, 2, r, 13); });
  if (lines.length) m(aoa.length - lines.length, 0, aoa.length - 1, 1);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [8, 5, 10, 6, 10, 10, 10, 10, 10, 10, 10, 7, 6, 12].map((wch) => ({ wch }));
  return ws;
}

export function noticeFileName(blocks: NoticeBlock[]): string {
  const b = blocks[0];
  return `근무배치표_${b.date}_${blocks.map((x) => x.shift[0]).join('')}.xlsx`;
}
