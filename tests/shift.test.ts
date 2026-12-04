import { describe, it, expect } from 'vitest';
import { addDays, dayTypeOf, groupsOn, teamOf, type Group, type Team } from '../src/lib/shift';

// 새한프라텍_직원신상_교대근무표_양식(2027).xlsx 의 2027-01-01부터 12일치(12일마다 반복)
const XLSX_2027: Record<Team, Record<Group, string>> = {
  PET: { A: '주주휴휴야야야야휴휴주주', B: '휴휴주주주주휴휴야야야야', C: '야야야야휴휴주주주주휴휴' },
  PE: { A: '주주주휴휴야야야야휴휴주', B: '야휴휴주주주주휴휴야야야', C: '휴야야야야휴휴주주주주휴' },
  '2공장': { A: '주주주휴휴야야야야휴휴주', B: '야휴휴주주주주휴휴야야야', C: '휴야야야야휴휴주주주주휴' },
};

describe('팀별 교대 달력 (2027 엑셀 근무표와 대조)', () => {
  for (const team of Object.keys(XLSX_2027) as Team[]) {
    for (const g of ['A', 'B', 'C'] as Group[]) {
      it(`${team} ${g}조: 2027년 365일이 엑셀과 같다`, () => {
        const cycle = XLSX_2027[team][g];
        const got = Array.from({ length: 365 }, (_, i) => dayTypeOf(g, addDays('2027-01-01', i), team)).join('');
        const want = Array.from({ length: 365 }, (_, i) => cycle[i % 12]).join('');
        expect(got).toBe(want);
      });
    }
  }
  it('PE와 2공장은 PET보다 하루 늦게 돈다', () => {
    for (let i = 0; i < 30; i++) {
      const d = addDays('2027-03-01', i);
      expect(groupsOn(d, 'PE')).toEqual(groupsOn(addDays(d, -1), 'PET'));
      expect(groupsOn(d, '2공장')).toEqual(groupsOn(d, 'PE'));
    }
  });
  it('팀을 주지 않으면 PET 달력', () => {
    expect(groupsOn('2027-01-01')).toEqual(groupsOn('2027-01-01', 'PET'));
  });
});

describe('teamOf', () => {
  it('2공장 소속은 2공장, 1공장 PE 협력사는 PE, 나머지는 PET', () => {
    expect(teamOf({ home_factory_id: 2, unit: 'PE 협력사' })).toBe('2공장');
    expect(teamOf({ home_factory_id: 1, unit: 'PE 협력사' })).toBe('PE');
    expect(teamOf({ home_factory_id: 1, unit: 'PET' })).toBe('PET');
    expect(teamOf({ home_factory_id: 1, unit: null })).toBe('PET');
    expect(teamOf({})).toBe('PET');
  });
});
