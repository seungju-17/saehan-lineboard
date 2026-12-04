/**
 * 체험판 전용: 현황(근태 점수)을 보여 주기 위한 예시 근태·대체 요청 기록을 넣는다.
 * 실제 회사 기록이 아니다. 근태 메모와 요청 사유에 '체험용 예시'가 붙는다. 설치판 시드에는 쓰지 않는다.
 * 대체 요청은 이미 있는 표(체험판에서는 11월 1~9일)에만 붙인다.
 * 실행: LINEBOARD_DB=demo/dist/demo.db pnpm tsx scripts/demo-sample.ts <오늘=2026-11-10>
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb } from '../src/lib/db';
import { addDays, dayTypeOf, teamOf, type Group } from '../src/lib/shift';

const ROOT = path.resolve(__dirname, '..');
const db = openDb(process.env.LINEBOARD_DB ?? path.join(ROOT, 'data', 'lineboard.db'));
const TODAY = process.argv[2] ?? '2026-11-10';
const NOTE = '체험용 예시';

// 같은 결과가 나오도록 씨앗을 고정한 난수
let seed = 20261110;
const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const weighted = (table: [number, number][]): number => { let x = rnd(); for (const [v, w] of table) { if ((x -= w) < 0) return v; } return table[table.length - 1][0]; };

const people = db.prepare("SELECT id, grp, work_type, home_factory_id, unit FROM people WHERE active=1 AND work_type<>'임시' AND home_factory_id IS NOT NULL").all() as { id: number; grp: string; work_type: string; home_factory_id: number; unit: string | null }[];
const days = Array.from({ length: 89 }, (_, i) => addDays(TODAY, -(i + 1))); // 어제부터 89일 전까지
const workDays = (p: { grp: string; work_type: string; home_factory_id: number; unit: string | null }): { date: string; shift: '주간' | '야간' }[] => {
  if (p.work_type === '주간고정') return days.filter((d) => ![0, 6].includes(new Date(d + 'T00:00:00').getDay())).map((d) => ({ date: d, shift: '주간' }));
  if (!['A', 'B', 'C'].includes(p.grp)) return [];
  return days.flatMap((d) => { const t = dayTypeOf(p.grp as Group, d, teamOf(p)); return t === '휴' ? [] : [{ date: d, shift: t === '주' ? '주간' as const : '야간' as const }]; });
};
const offDays = (p: { grp: string; home_factory_id: number; unit: string | null }): string[] => (['A', 'B', 'C'].includes(p.grp) ? days.filter((d) => dayTypeOf(p.grp as Group, d, teamOf(p)) === '휴') : []);

const insAtt = db.prepare('INSERT OR IGNORE INTO attendance (date, shift, person_id, kind, note) VALUES (?,?,?,?,?)');
const boardOf = db.prepare('SELECT id FROM boards WHERE date=? AND shift=? AND factory_id=?');
const postOf = db.prepare("SELECT id FROM posts WHERE factory_id=? AND kind='machine' AND unmanned=0 AND active=1 ORDER BY sort");
const insReq = db.prepare('INSERT INTO requests (board_id, post_id, person_id, rank, reason, status, token, channel, sent_at, expires_at, responded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');

let nAtt = 0, nReq = 0;
db.exec('BEGIN');
for (const p of people) {
  const work = workDays(p);
  if (work.length === 0) continue;
  const take = (n: number): { date: string; shift: '주간' | '야간' }[] => Array.from({ length: n }, () => pick(work));
  const plan: [string, number][] = [
    ['결근', weighted([[0, 0.62], [1, 0.2], [2, 0.1], [3, 0.05], [4, 0.03]])],
    ['지각', weighted([[0, 0.7], [1, 0.18], [2, 0.08], [3, 0.04]])],
    ['조퇴', weighted([[0, 0.88], [1, 0.12]])],
    ['경조사', weighted([[0, 0.9], [1, 0.06], [2, 0.04]])],
    ['연차', weighted([[0, 0.55], [1, 0.25], [2, 0.15], [3, 0.05]])],
    ['병가', weighted([[0, 0.9], [1, 0.1]])],
  ];
  for (const [kind, n] of plan) for (const w of take(n)) nAtt += insAtt.run(w.date, w.shift, p.id, kind, NOTE).changes;

  // 대체 요청: 쉬는 날에 받은 요청. 사람마다 수락 성향이 다르다.
  // 이미 있는 표에만 붙인다(표가 없던 날에 빈 표를 만들지 않는다)
  const off = offDays(p).filter((d) => boardOf.get(d, '주간', p.home_factory_id) || boardOf.get(d, '야간', p.home_factory_id));
  if (off.length === 0) continue;
  const asked = weighted([[0, 0.3], [1, 0.25], [2, 0.2], [3, 0.15], [4, 0.1]]);
  const willing = pick([0.9, 0.75, 0.5, 0.25]);
  const posts = postOf.all(p.home_factory_id) as { id: number }[];
  const used = new Set<string>(); // 한 교대에 한 사람에게 요청은 한 번
  for (let i = 0; i < asked; i++) {
    const date = pick(off);
    const shift = boardOf.get(date, '주간', p.home_factory_id) && (rnd() < 0.5 || !boardOf.get(date, '야간', p.home_factory_id)) ? '주간' : '야간';
    const b = boardOf.get(date, shift, p.home_factory_id) as { id: number };
    if (used.has(date + shift)) continue;
    used.add(date + shift);
    const x = rnd(), status = x < willing ? '수락' : x < willing + (1 - willing) * 0.7 ? '거절' : '만료';
    const at = `${date} ${shift === '주간' ? '05:20' : '17:20'}:00`;
    insReq.run(b.id, pick(posts).id, p.id, 1 + Math.floor(rnd() * 3), NOTE, status, randomBytes(12).toString('hex'), '데모', at, at, status === '만료' ? null : at);
    nReq++;
  }
}
db.exec('COMMIT');
console.log(`demo sample: attendance ${nAtt}, requests ${nReq} (${days[days.length - 1]} ~ ${days[0]})`);
