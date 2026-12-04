import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { scoreSheet, scoreSheetName, SHEET_HEAD } from '../src/lib/score-sheet';
import { scoreOf, scoreGrade } from '../src/lib/rules';
import type { Stats } from '../src/lib/stats';

describe('근태평가표 엑셀', () => {
  it('한 사람 한 줄로 항목별 점수와 빈 반장 의견 칸을 적고, 기준을 아래에 남긴다', () => {
    const parts = scoreOf({ absent: 1, late: 2, accepted: 3, declined: 1 });
    const s: Stats = { date: '2026-11-10', factory_id: 1, days: 90, since: '2026-08-13', summary: { people: 1, avg: parts.total, watch: 0, absent: 1, accepted: 3, answered: 4 },
      rows: [{ id: 1, name: '가', grp: 'A', work_type: '교대', affiliation: '교대반', absent: 1, late: 2, excused: 2, accepted: 3, declined: 1, parts, grade: scoreGrade(parts.total), records: [] }] };
    const wb = scoreSheet(s, '1공장');
    const aoa = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets['근태평가표'], { header: 1, blankrows: true });
    expect(aoa[0][0]).toBe('근태평가표 · 1공장');
    expect(aoa[3]).toEqual([...SHEET_HEAD]);
    expect(aoa[4].slice(0, 14)).toEqual([1, '가', 'A조', '교대반', 1, 2, 2, 3, 1, 30, 12, 30, 72, '보통']);
    expect(String(aoa[aoa.length - 2][0])).toContain('경조사');
    expect(scoreSheetName(s, '1공장')).toBe('근태평가표_1공장_2026-11-10.xlsx');
  });
});
