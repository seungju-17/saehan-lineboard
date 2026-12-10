/** 화면과 서버가 같이 쓰는 순수 규칙. DB나 node 모듈을 끌어오지 않는다. */

export const ATTENDANCE_KINDS = ['결근', '연차', '병가', '경조사', '반차', '지각', '조퇴', '교육'] as const;
export type AttendanceKind = typeof ATTENDANCE_KINDS[number];
/** 자리를 비우는 근태(자동으로 대체 요청), 담당자가 요청 여부를 고르는 근태(반차·조퇴·교육), 기록만 하는 근태(지각) */
export const VACATING_KINDS: AttendanceKind[] = ['결근', '연차', '병가', '경조사'];
export const OPTIONAL_KINDS: AttendanceKind[] = ['반차', '조퇴', '교육'];

/**
 * 근태 점수 (100점, 최근 90일). 높을수록 대체 요청·배치에서 먼저 고려한다.
 *  결근 40점: 결근 1회마다 10점 뺌.
 *  지각·조퇴 20점: 1회마다 4점 뺌.
 *  대체 협조 40점: 20점에서 시작해 수락 1건마다 5점 더하고, 거절·무응답 1건마다 5점 뺌.
 * 경조사(결혼·장례 등)·연차·병가·반차·교육은 정당한 사유라 점수에 넣지 않는다.
 */
export const SCORE_RULE = {
  days: 90,
  absent: { max: 40, per: 10 },
  late: { max: 20, per: 4 },
  coop: { max: 40, start: 20, per: 5 },
  good: 90, // 이상이면 우수
  watch: 60, // 미만이면 관리 필요
} as const;
export const LATE_KINDS: AttendanceKind[] = ['지각', '조퇴'];
export const EXCUSED_KINDS: AttendanceKind[] = ['경조사', '연차', '병가', '반차', '교육'];
export type ScoreCounts = { absent: number; late: number; accepted: number; declined: number };
export type ScoreParts = { absent: number; late: number; coop: number; total: number };
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export function scoreOf(c: ScoreCounts): ScoreParts {
  const R = SCORE_RULE;
  const absent = clamp(R.absent.max - R.absent.per * c.absent, 0, R.absent.max);
  const late = clamp(R.late.max - R.late.per * c.late, 0, R.late.max);
  const coop = clamp(R.coop.start + R.coop.per * (c.accepted - c.declined), 0, R.coop.max);
  return { absent, late, coop, total: absent + late + coop };
}
export function scoreGrade(total: number): '우수' | '보통' | '관리 필요' { return total >= SCORE_RULE.good ? '우수' : total >= SCORE_RULE.watch ? '보통' : '관리 필요'; }

/** 근무자가 폰에서 신청할 수 있는 휴가 종류 */
export const LEAVE_KINDS = ['연차', '반차', '병가', '경조사'] as const;
/** 근무자가 휴무를 신청할 때 고르는 사유. 글을 쓰지 않고 누르기만 한다. 사유가 휴가 종류를 정하고(병원만 반나절을 물어 반차), 사유 이름은 메모로 남는다. 고를 것을 줄이려고 세 가지만 둔다. */
export const LEAVE_REASONS: { label: string; kind: '연차' | '병가' | '경조사'; half: boolean }[] = [
  { label: '병원', kind: '병가', half: true }, { label: '경조사', kind: '경조사', half: false }, { label: '개인 사정', kind: '연차', half: false },
];
export type LeaveKind = typeof LEAVE_KINDS[number];

export type VacancyInput = { kind: string; unmanned: number; product: string | null; vacant: number; stopped: number; need?: number | null };
/** 그 자리에 필요한 인원. 정해 둔 값이 있으면 그 값, 없으면 제품이 걸린 유인 라인은 1명, 그 밖에는 0. 무인·부동은 0. */
export function needFor(p: VacancyInput, count: number): number {
  if (Number(p.unmanned) === 1 || Number(p.stopped) === 1) return 0;
  if (p.need !== null && p.need !== undefined) return Number(p.need);
  if (Number(p.vacant) === 1) return count + 1;
  return p.kind === 'machine' && p.product ? 1 : 0;
}
/** 빈 자리 판정: 있는 사람이 필요 인원보다 적을 때. 무인 라인·부동 라인은 비어 있어도 빈 자리가 아니다. */
export function isVacantPost(p: VacancyInput, count: number): boolean { return count < needFor(p, count); }

/** 설정값. 없으면 기본값(근로기준법 주 52시간, 12시간 교대, 요청 만료 20분) */
/** week_limit_warn: 0이면 주 최대 시간을 넘는 사람을 빼고(막기), 1이면 빼지 않고 맨 뒤에 「주 N시간 넘음」으로 보여 준다(경고만). */
export type Settings = { expiry_minutes: number; shift_hours: number; week_max_hours: number; week_limit_warn: number; max_consecutive_days: number; fair_night: number; fair_weekend: number };
export const DEFAULT_SETTINGS: Settings = { expiry_minutes: 20, shift_hours: 12, week_max_hours: 52, week_limit_warn: 0, max_consecutive_days: 6, fair_night: 1, fair_weekend: 1 };
export const SETTING_RANGE: Record<keyof Settings, [number, number]> = { expiry_minutes: [5, 240], shift_hours: [4, 24], week_max_hours: [12, 84], week_limit_warn: [0, 1], max_consecutive_days: [2, 14], fair_night: [0, 1], fair_weekend: [0, 1] };

/** 역할과 권한. 현장 방식대로 나눈다.
 *  - 팀장·담당자(관리자): 부서 단위까지. 생산 계획 올리기, 인원 과부족·아웃소싱 요청, 직원·설정, 휴무 승인. 라인 표는 보기만 한다.
 *  - 반장: 자기 공장의 라인 배치. 라인에 사람 넣기·빼기, 자동 배치, 그날 필요 인원·제품·부동, 월 근무표 짜기와 확정·알림.
 *  - 결근 기록과 대체 요청(보내기·다음 후보·취소)은 둘 다 할 수 있다. 반장이 자리를 비운 날에도 결원 처리가 멈추지 않게. */
export type Role = '팀장' | '담당자' | '반장';
export const CAN = {
  confirm: (r: Role | undefined): boolean => r === '팀장' || r === '담당자',
  decide: (r: Role | undefined): boolean => r === '팀장',
  manage: (r: Role | undefined): boolean => r === '팀장' || r === '담당자',
  /** 라인 배치: 반장만, 공장이 정해진 반장은 자기 공장만 */
  place: (r: Role | undefined, accountFactory: number | null | undefined, factory: number): boolean => r === '반장' && (accountFactory == null || accountFactory === factory),
};
/** 오늘 배치 화면에서 반장만 할 수 있는 동작(라인에 누구를 세우는지 바꾸는 것). 나머지(결근 기록·대체 요청)는 관리자도 된다. */
export const PLACE_ACTIONS = new Set(['product', 'add', 'remove', 'need', 'stop', 'note', 'propose', 'return', 'autofill', 'generate_day', 'confirm', 'unconfirm']);
/** 권한이 없을 때 돌려줄 말 */
export function placeDenied(factory: number): string { return `라인 배치는 ${factory}공장 반장님만 바꿀 수 있습니다. 관리자는 인원 과부족 화면에서 공장별 인원을 나눠 주세요.`; }
