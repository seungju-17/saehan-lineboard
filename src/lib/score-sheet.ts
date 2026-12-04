import * as XLSX from 'xlsx';
import { SCORE_RULE } from './rules';
import type { ScoreRow, Stats } from './stats';

/** 근태평가표(엑셀). 현황 화면의 근태 점수를 항목별로 풀어 한 사람 한 줄로 적고, 끝에 반장 의견 칸을 비워 둔다.
 *  경조사·연차·병가·반차·교육은 정당한 휴가로 세기만 하고 점수에는 넣지 않는다. */
export const SHEET_HEAD = ['순위', '이름', '조', '소속', '결근(회)', '지각·조퇴(회)', '정당한 휴가(회)', '대체 수락(회)', '대체 거절·무응답(회)',
  `결근 점수(${SCORE_RULE.absent.max})`, `지각·조퇴 점수(${SCORE_RULE.late.max})`, `협조 점수(${SCORE_RULE.coop.max})`, '합계(100)', '등급', '반장 의견'] as const;

const who = (r: ScoreRow): string => (r.work_type === '주간고정' ? '주간고정' : ['A', 'B', 'C'].includes(r.grp) ? `${r.grp}조` : r.grp);

export function scoreSheetRows(rows: ScoreRow[]): (string | number)[][] {
  return rows.map((r, i) => [i + 1, r.name, who(r), r.affiliation ?? '', r.absent, r.late, r.excused, r.accepted, r.declined, r.parts.absent, r.parts.late, r.parts.coop, r.parts.total, r.grade, '']);
}

export function scoreSheet(s: Stats, factoryName: string, rows: ScoreRow[] = s.rows, groupLabel = '전체'): XLSX.WorkBook {
  const R = SCORE_RULE;
  const aoa: (string | number)[][] = [
    [`근태평가표 · ${factoryName}${groupLabel !== '전체' ? ` · ${groupLabel}` : ''}`],
    [`기간 ${s.since} ~ ${s.date} (최근 ${s.days}일) · ${rows.length}명 · 점수 높은 순`],
    [],
    [...SHEET_HEAD],
    ...scoreSheetRows(rows),
    [],
    [`점수 기준: 결근 1회 -${R.absent.per}점(${R.absent.max}점 만점), 지각·조퇴 1회 -${R.late.per}점(${R.late.max}점 만점), 대체 협조 ${R.coop.start}점에서 수락 +${R.coop.per}, 거절·무응답 -${R.coop.per}(${R.coop.max}점 만점).`],
    [`등급: ${R.good}점 이상 우수, ${R.watch}점 미만 관리 필요. 경조사·연차·병가·반차·교육은 정당한 휴가라 점수에 넣지 않습니다.`],
    ['평가 항목과 배점은 반장님과 정해 바꿀 수 있습니다. 「반장 의견」 칸은 직접 적어 주세요.'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [6, 10, 9, 14, 9, 12, 13, 12, 17, 12, 15, 12, 10, 10, 28].map((wch) => ({ wch }));
  ws['!merges'] = [0, 1, aoa.length - 3, aoa.length - 2, aoa.length - 1].map((r) => ({ s: { r, c: 0 }, e: { r, c: SHEET_HEAD.length - 1 } }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '근태평가표');
  return wb;
}

export const scoreSheetName = (s: Stats, factoryName: string): string => `근태평가표_${factoryName}_${s.date}.xlsx`;
