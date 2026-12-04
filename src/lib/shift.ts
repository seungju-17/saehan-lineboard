export type Group = 'A' | 'B' | 'C';
export type Shift = '주간' | '야간';
export type DayType = '주' | '야' | '휴';

// 3조 2교대: 주간 4일 → 휴무 2일 → 야간 4일 → 휴무 2일, 12일 주기.
// 기준일 2025-11-01은 1공장 2025년 11월 배치표에서 확인한 실제 달력이다: 그날 C조 주간(1일째), A조 야간(3일째), B조 휴무(1일째).
const PATTERNS: Record<Group, DayType[]> = {
  A: ['야', '야', '휴', '휴', '주', '주', '주', '주', '휴', '휴', '야', '야'],
  B: ['휴', '휴', '야', '야', '야', '야', '휴', '휴', '주', '주', '주', '주'],
  C: ['주', '주', '주', '주', '휴', '휴', '야', '야', '야', '야', '휴', '휴'],
};
export const REFERENCE_DATE = '2025-11-01';

function utc(d: string): number { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }

/**
 * 팀마다 교대 달력이 하루씩 다르다. 위 PATTERNS·기준일은 생산1팀PET 달력이고, 생산1팀PE와 생산2팀은 하루 늦다
 * (그 팀의 오늘 = PET 달력의 어제). 확인: 2027년 근무계획표(직원신상_교대근무표 양식) 365일 전부 일치,
 * 2025년 배치 기록으로는 PE 73%→92%, 2공장 73%→95%로 맞는다.
 */
export type Team = 'PET' | 'PE' | '2공장';
export const TEAM_LAG: Record<Team, number> = { PET: 0, PE: 1, '2공장': 1 };
/** 사람의 팀: 2공장 소속이면 2공장, 1공장 중 PE 소속(unit에 PE)이면 PE, 나머지는 PET */
export function teamOf(p: { home_factory_id?: number | null; unit?: string | null }): Team {
  if (Number(p.home_factory_id) === 2) return '2공장';
  if (p.unit && /PE/.test(p.unit) && !/PET/.test(p.unit)) return 'PE';
  return 'PET';
}
/** 공장 표 전체를 한 달력으로 볼 때(표 머리 표시, 지난 표 찾기): 1공장은 PET, 2공장은 2공장 */
export function factoryTeam(factoryId: number): Team { return Number(factoryId) === 2 ? '2공장' : 'PET'; }

export function dayTypeOf(group: Group, date: string, team: Team = 'PET'): DayType {
  const d = TEAM_LAG[team] ? addDays(date, -TEAM_LAG[team]) : date;
  const diff = Math.round((utc(d) - utc(REFERENCE_DATE)) / 86_400_000);
  return PATTERNS[group][((diff % 12) + 12) % 12];
}
export function groupsOn(date: string, team: Team = 'PET'): { day: Group; night: Group; off: Group } {
  const m: Partial<Record<DayType, Group>> = {};
  for (const g of ['A', 'B', 'C'] as Group[]) m[dayTypeOf(g, date, team)] = g;
  return { day: m['주']!, night: m['야']!, off: m['휴']! };
}
/** 같은 조가 같은 근무를 한 가장 최근 날짜. dates는 최신순. 없으면 첫 번째(=가장 최근). */
export function sameGroupBefore(date: string, shift: Shift, dates: string[], team: Team = 'PET'): string | undefined {
  const key = shift === '주간' ? 'day' : 'night';
  const g = groupsOn(date, team)[key];
  return dates.find((d) => groupsOn(d, team)[key] === g) ?? dates[0];
}
/** 그 날짜가 속한 주의 월요일과 일요일 */
export function weekRange(date: string): { from: string; to: string } { const dow = (new Date(utc(date)).getUTCDay() + 6) % 7; return { from: addDays(date, -dow), to: addDays(date, 6 - dow) }; }
export function addDays(date: string, n: number): string { return new Date(utc(date) + n * 86_400_000).toISOString().slice(0, 10); }
/** 오늘(한국 시간). 체험판은 __LB_TODAY 로 고정한 날짜를 오늘로 본다 (2025년 자료 그대로 쓰기 위해). */
export function todaySeoul(): string {
  const fixed = (globalThis as { __LB_TODAY?: string }).__LB_TODAY;
  if (fixed && /^\d{4}-\d{2}-\d{2}$/.test(fixed)) return fixed;
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
}
export function currentShiftSeoul(): Shift {
  const h = +new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).slice(0, 2);
  return h >= 6 && h < 18 ? '주간' : '야간';
}
const W = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtKo(date: string): string { const d = new Date(date + 'T00:00:00'); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${W[d.getDay()]})`; }
export function fmtShort(date: string): string { const d = new Date(date + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()} (${W[d.getDay()]})`; }
export const SHIFT_HOURS: Record<Shift, string> = { 주간: '06:00–18:00', 야간: '18:00–06:00' };
