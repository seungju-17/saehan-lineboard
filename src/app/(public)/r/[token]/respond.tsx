'use client';
import { useState } from 'react';
import { dayLong, trFactory, trServer } from '@/lib/i18n';
import { useLang } from '@/lib/use-lang';

export type RequestCardData = { name: string; date: string; shift: '주간' | '야간'; hours: string; factory: string; post: string; product: string | null; status: string };

/** 대체 근무 부탁 화면. 근무자가 고른 언어로 보여 준다. 라인·제품 이름은 공장에서 쓰는 이름 그대로 둔다. */
export function RequestCard({ r, token, minutes = 20, children }: { r: RequestCardData | null; token: string; minutes?: number; children?: React.ReactNode }): React.ReactElement {
  const { lang, t } = useLang();
  if (!r) return <p className="text-ink-2">{t('요청을 찾을 수 없습니다')}</p>;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-ink-2">{t('{name}님, 대체 근무 부탁드려도 될까요?', { name: r.name })}</p>
      <div>
        <div className="text-3xl font-bold leading-tight">{dayLong(lang, r.date)}</div>
        <div className="text-3xl font-bold leading-tight">{t(r.shift)} <span className="text-ink-3 text-xl font-medium">{r.hours}</span></div>
      </div>
      <dl className="grid grid-cols-[minmax(4rem,auto)_1fr] gap-x-4 gap-y-2 text-lg">
        <dt className="text-ink-3">{t('공장')}</dt><dd className="font-medium">{trFactory(lang, r.factory)}</dd>
        <dt className="text-ink-3">{t('라인')}</dt><dd className="font-medium">{r.post}</dd>
        <dt className="text-ink-3">{t('제품')}</dt><dd className="font-medium">{r.product ?? '—'}</dd>
      </dl>
      {r.status === '발송' ? <Respond token={token} minutes={minutes} />
        : <div className="text-lg font-semibold">{t(r.status === '수락' ? '수락했습니다.' : r.status === '거절' ? '거절로 처리되었습니다.' : '마감된 요청입니다')}</div>}
      {children}
    </div>
  );
}

export function Respond({ token, minutes = 20 }: { token: string; minutes?: number }): React.ReactElement {
  const { lang, t } = useLang();
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go(action: 'accept' | 'decline'): Promise<void> {
    setBusy(true);
    const r = await fetch('/api/public/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action }) });
    const d = await r.json() as { message?: string; error?: string };
    setDone(d.message ?? d.error ?? '처리되었습니다'); setBusy(false);
  }
  if (done) return <div className="text-lg font-semibold">{trServer(lang, done)}</div>;
  return (
    <div className="flex flex-col gap-3 pt-2">
      <button onClick={() => go('accept')} disabled={busy} className="h-16 rounded-xl bg-ok text-white text-xl font-bold hover:brightness-95 disabled:opacity-50">{t('수락')}</button>
      <button onClick={() => go('decline')} disabled={busy} className="min-h-14 px-3 py-2 rounded-xl border border-line text-lg text-ink-2 hover:border-ink-3 disabled:opacity-50">{t('이번엔 어렵습니다')}</button>
      <p className="text-sm text-ink-3">{t('{n}분 안에 답이 없으면 다른 분께 넘어갑니다.', { n: minutes })}</p>
    </div>
  );
}
