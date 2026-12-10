import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DICT, dayLong, trBody, trFactory, trServer, tr } from '../src/lib/i18n';
import { LEAVE_REASONS } from '../src/lib/rules';

const OTHER = ['en', 'vi', 'ne', 'uz'] as const;
const holes = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();
const read = (p: string): string => readFileSync(p, 'utf-8');
const WORKER_FILES = ['src/app/(public)/me/[token]/my-work.tsx', 'src/app/(public)/r/[token]/respond.tsx', 'src/app/login/page.tsx', 'src/components/lang-picker.tsx'];

describe('번역 사전', () => {
  it('모든 말에 네 언어가 다 있고 {자리}가 한국어와 같다', () => {
    for (const [k, e] of Object.entries(DICT)) {
      const ko = e.ko ?? k;
      for (const l of OTHER) {
        expect(e[l], `${k} · ${l}`).toBeTruthy();
        expect(holes(e[l]), `${k} · ${l}`).toEqual(holes(ko));
      }
    }
  });

  it('근무자 화면에서 t(…)로 쓰는 말이 모두 사전에 있다', () => {
    const missing: string[] = [];
    for (const f of WORKER_FILES) {
      for (const m of read(f).matchAll(/\bt\('([^']+)'/g)) if (!DICT[m[1]]) missing.push(`${f}: ${m[1]}`);
    }
    // 값으로 넘겨 번역하는 말 (근무, 근태, 휴무 사유, 신청 상태)
    const dyn = ['주간', '야간', '휴무', '결근', '지각', '조퇴', '반차', '연차', '병가', '교육', '경조사', '승인됨', '안 됨', '기다리는 중',
      '아침 6시 ~ 저녁 6시', '저녁 6시 ~ 다음 날 아침 6시', '아침 6시부터', '저녁 6시부터', '하루 종일', '반나절', '주·야 모두', '주간만', '야간만',
      '병원', '학원·교육', '가족 일', '기타', ...LEAVE_REASONS.map((r) => r.label)];
    for (const k of dyn) if (!DICT[k]) missing.push(k);
    expect(missing).toEqual([]);
  });

  it('근무자가 받는 서버 답을 모두 옮긴다', () => {
    const src = ['src/app/api/public/me/route.ts', 'src/app/api/public/respond/route.ts', 'src/app/api/login/route.ts', 'src/lib/repo.ts', 'demo/api.ts'].map(read).join('\n');
    const msgs = new Set([...src.matchAll(/(?:message|error): '([^']*[가-힣][^']*)'/g)].map((m) => m[1]));
    // 관리자·협력 업체 화면에만 가는 답
    const admin = new Set(['아이디나 비밀번호가 맞지 않습니다', '로그인이 필요합니다', '신청을 찾을 수 없습니다', '이미 처리된 신청입니다', '거절했습니다', '거절했습니다.',
      '올릴 줄이 없습니다', '가져올 사람이 없습니다', '아이디는 teamlead · staff · lead1 · lead2 중 하나입니다', '라인을 찾을 수 없습니다', '링크가 올바르지 않습니다', '팀장·담당자만 할 수 있습니다']);
    const left = [...msgs].filter((m) => !admin.has(m) && trServer('en', m) === m);
    expect(left).toEqual([]);
  });
});

describe('옮기기', () => {
  it('없는 말은 한국어 그대로, 한국어는 바꾸지 않는다', () => {
    expect(tr('en', '사전에 없는 말')).toBe('사전에 없는 말');
    expect(tr('ko', '수락')).toBe('수락');
    expect(tr('vi', '{n}분 안에 답이 없으면 다른 분께 넘어갑니다.', { n: 20 })).toContain('20');
  });
  it('공장 이름과 날짜', () => {
    expect(trFactory('en', '2공장')).toBe('Factory 2');
    expect(trFactory('uz', '1공장')).toBe('1-zavod');
    expect(dayLong('ko', '2026-11-10')).toBe('11월 10일 (화)');
    expect(dayLong('en', '2026-11-10')).toBe('Tue, Nov 10');
  });
  it('알림 글은 정해진 말만 옮기고 라인 이름은 둔다', () => {
    const out = trBody('en', '[배치 안내] 11월 12일 주간 2공장 사출 3번');
    expect(out).toContain('Factory 2');
    expect(out).toContain('사출 3번');
    expect(out).not.toContain('주간');
  });
});
