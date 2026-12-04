'use client';
import { useEffect } from 'react';
import { LANGS, isLang } from '@/lib/i18n';
import { setLang, useLang } from '@/lib/use-lang';

/** 언어 고르기. 한 번 고르면 바꿀 일이 드물어 머리줄 오른쪽에 작게 둔다.
 *  지구 모양과 그 나라 글자로 쓴 언어 이름만 보이고, 읽어 주기에는 「Language · 언어」로 알린다. */
export function LangPicker({ className = '' }: { className?: string }): React.ReactElement {
  const { lang } = useLang();
  // 화면 언어를 문서에도 적어 둔다 (글꼴 고르기·읽어 주기 기능). 근무자 화면을 떠나면 한국어로 돌린다.
  useEffect(() => { document.documentElement.lang = lang; return () => { document.documentElement.lang = 'ko'; }; }, [lang]);
  return (
    <span className={`relative inline-flex items-center text-ink-2 ${className}`}>
      <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-2.5 w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z" />
      </svg>
      <select name="language" aria-label="Language · 언어" value={lang} onChange={(e) => { if (isLang(e.target.value)) setLang(e.target.value); }}
        className="h-10 appearance-none rounded-lg bg-chip pl-9 pr-8 text-[16px] font-semibold text-ink">
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
      <svg aria-hidden viewBox="0 0 12 12" className="pointer-events-none absolute right-2.5 w-3 h-3" fill="currentColor"><path d="M2 4h8L6 9z" /></svg>
    </span>
  );
}

/** 근무자 화면 맨 위 줄: 로고, 「근무자 화면」, 언어 고르기 */
export function PublicHeader({ logo }: { logo: string }): React.ReactElement {
  const { t } = useLang();
  return (
    <div className="flex items-center gap-2.5 text-ink-3">
      <img src={logo} alt="새한프라텍" className="h-[18px] w-auto shrink-0" />
      <span className="text-xs truncate">{t('근무자 화면')}</span>
      <LangPicker className="ml-auto shrink-0" />
    </div>
  );
}
