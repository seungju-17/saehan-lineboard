'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MonthCell } from '@/lib/repo';
import { todaySeoul, type Shift } from '@/lib/shift';
import { useSession } from '@/lib/use-session';
import { CAN } from '@/lib/rules';
import { MonthUpload } from '@/components/settings';

const FACTORIES = [[1, '1공장'], [2, '2공장']] as const;
const WD = ['월', '화', '수', '목', '금', '토', '일'];

/** 월 근무표: 날짜 × 교대 격자.
 *  관리자(팀장·담당자)는 생산 계획을 올리고, 그날 출근하는 사람을 공장별로 나눈다(「이 달 공장별 인원 나누기」).
 *  라인 배치는 그 공장 반장이 그날그날 「오늘 배치」에서 받은 인원으로 짜고 확정한다. 이 화면은 반장에게 한 달을 보는 달력이다. */
export function MonthBoard(): React.ReactElement {
  const today = useMemo(() => todaySeoul(), []);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [factory, setFactory] = useState<number>(1);
  const [cells, setCells] = useState<MonthCell[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const session = useSession();
  const role = session?.kind === 'admin' ? session.role : undefined;
  const myFactory = session?.kind === 'admin' ? session.factory_id : null;
  const canPlace = CAN.place(role, myFactory, factory);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 반장은 자기 공장으로 연다
  useEffect(() => { if (myFactory) setFactory(myFactory); }, [myFactory]);
  const load = useCallback(async (): Promise<void> => { const r = await fetch(`/api/month?month=${month}&factory=${factory}`); if (r.ok) setCells((await r.json() as { cells: MonthCell[] }).cells); }, [month, factory]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);
  const shiftMonth = (n: number): void => { const y = +month.slice(0, 4), m = +month.slice(5, 7) - 1 + n; const d = new Date(Date.UTC(y, m, 1)); setMonth(d.toISOString().slice(0, 7)); setFlash(null); };
  const [upOpen, setUpOpen] = useState(false);
  const [lines, setLines] = useState<{ factory: number; code: string; name: string }[] | null>(null);
  async function openUpload(): Promise<void> {
    setUpOpen((v) => !v);
    if (!lines) { const r = await fetch('/api/posts'); if (r.ok) setLines((await r.json() as { factory: number; code: string; name: string }[]).map((x) => ({ factory: x.factory, code: x.code, name: x.name }))); }
  }
  async function splitMonth(): Promise<void> {
    const y0 = +month.slice(0, 4), m0 = +month.slice(5, 7); const last = new Date(Date.UTC(y0, m0, 0)).getUTCDate();
    setBusy(true); setFlash(null);
    const r = await fetch('/api/staffing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'split', from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, mode: 'fill' }) });
    const d = await r.json() as { message?: string; error?: string };
    setBusy(false); setFlash(d.message ?? d.error ?? ''); await load();
  }
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  const first = new Date(Date.UTC(y, m - 1, 1)); const lead = (first.getUTCDay() + 6) % 7; // 월요일 시작
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byKey = new Map((cells ?? []).map((c) => [`${c.date}|${c.shift}`, c]));
  const tot = { planned: 0, drafted: 0, confirmed: 0, vacant: 0 };
  const crewTot = { split: 0 };
  for (const c of cells ?? []) { if (c.planned || c.workers) tot.planned++; if (c.status === '초안' && c.workers) tot.drafted++; if (c.status === '확정') tot.confirmed++; tot.vacant += c.vacant; if (c.planned && c.crew !== null) crewTot.split++; }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight leading-none">월 근무표</h1>
          <div className="mt-1.5 text-sm text-ink-2">{CAN.manage(role) ? '생산 계획을 올리고, 그날 출근하는 사람을 공장별로 나눕니다. 라인 배치는 그날 각 공장 반장님이 받은 인원으로 짭니다.' : '팀장님이 나눠 준 그날 인원이 보입니다. 날짜를 눌러 그날 라인 배치를 짜고 확정합니다.'}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <span className="inline-flex items-center h-9 rounded-md border border-line bg-white">
            <button aria-label="이전 달" onClick={() => shiftMonth(-1)} className="h-9 w-9 text-ink-3 hover:text-ink">‹</button>
            <b className="px-2 text-[15px]">{y}년 {m}월</b>
            <button aria-label="다음 달" onClick={() => shiftMonth(1)} className="h-9 w-9 text-ink-3 hover:text-ink">›</button>
          </span>
          <span className="inline-flex h-9 p-0.5 rounded-md bg-ground border border-line">{FACTORIES.map(([id, n]) => <button key={id} onClick={() => { setFactory(id); setFlash(null); }} aria-pressed={factory === id} className={`px-3.5 rounded text-sm ${factory === id ? 'bg-white shadow-sm font-semibold text-ink' : 'text-ink-2 hover:text-ink'}`}>{n}</button>)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center h-8 px-2.5 rounded bg-chip text-ink-2">계획 있음 <b className="ml-1 text-ink">{tot.planned}</b></span>
        <span className="inline-flex items-center h-8 px-2.5 rounded bg-chip text-ink-2">인원 나눔 <b className="ml-1 text-ink">{crewTot.split}</b></span>
        <span className="inline-flex items-center h-8 px-2.5 rounded bg-chip text-ink-2">라인 짬 <b className="ml-1 text-ink">{tot.drafted}</b></span>
        <span className="inline-flex items-center h-8 px-2.5 rounded bg-ok-bg text-ok">확정 <b className="ml-1">{tot.confirmed}</b></span>
        {tot.vacant > 0 && <span className="inline-flex items-center h-8 px-2.5 rounded bg-vac text-white font-semibold">빈 자리 {tot.vacant}</span>}
        {CAN.manage(role) && <span className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={openUpload} aria-expanded={upOpen} className={`h-10 px-3.5 inline-flex items-center rounded-md border text-[14px] ${upOpen ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink-2 hover:text-ink hover:border-ink-3'}`}>생산 계획·근무표 올리기</button>
          <button type="button" onClick={splitMonth} disabled={busy || tot.planned === 0} title="날짜·교대마다 출근하는 사람을 소속 공장으로 보내고, 모자라는 공장에는 남는 공장 사람을, 그래도 모자라면 임시 인원을 넣습니다. 직접 옮긴 사람은 그대로 둡니다." className="h-10 px-4 rounded-md bg-brand text-white text-[14px] font-semibold hover:bg-brand-2 disabled:opacity-40">{busy ? '처리 중…' : '이 달 공장별 인원 나누기'}</button>
        </span>}
      </div>
      {upOpen && (lines ? <MonthUpload lines={lines} onApplied={() => { void load(); }} /> : <p className="text-sm text-ink-3">불러오는 중…</p>)}
      {flash && <div role="status" className="rounded-lg bg-brand-soft text-brand px-4 py-3 text-sm">{flash}</div>}
      <div className="bg-white border border-line rounded-xl overflow-hidden">
        <div className="grid grid-cols-7 text-center text-xs text-ink-3 border-b border-line">{WD.map((w, i) => <div key={w} className={`py-2 ${i === 5 ? 'text-brand' : i === 6 ? 'text-vac' : ''}`}>{w}</div>)}</div>
        <div className="grid grid-cols-7">
          {Array.from({ length: lead }).map((_, i) => <div key={`e${i}`} className="min-h-24 border-b border-r border-line-2 bg-ground/40" />)}
          {Array.from({ length: days }).map((_, i) => {
            const d = i + 1; const date = `${month}-${String(d).padStart(2, '0')}`; const isToday = date === today;
            return (
              <div key={date} className={`min-h-24 border-b border-r border-line-2 p-1.5 ${isToday ? 'bg-brand-soft/40' : ''}`}>
                <div className={`text-[12px] font-semibold ${isToday ? 'text-brand' : 'text-ink-2'}`}>{d}</div>
                {(['주간', '야간'] as Shift[]).map((sh) => { const c = byKey.get(`${date}|${sh}`); return <Cell key={sh} c={c} date={date} shift={sh} factory={factory} />; })}
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-ink-3">회색 = 계획 없음(진회색 = 계획만) · 노랑 = 인원만 나눔 · 파랑 = 라인 짬(작성 중) · 초록 = 확정 · 빨강 숫자 = 빈 자리. 칸을 누르면 그날 표로 갑니다. 반장님의 「이 날 자동 배치」는 팀장님이 이 공장으로 나눈 사람만 쓰고, 모자라면 그날 표의 「빈 자리 요청 보내기」로 쉬는 조에 묻습니다.{!canPlace && session?.kind === 'admin' ? ` 라인 배치·확정은 ${factory}공장 반장님 몫입니다.` : ''}</p>
    </div>
  );
}

function Cell({ c, date, shift, factory }: { c: MonthCell | undefined; date: string; shift: Shift; factory: number }): React.ReactElement {
  const none = !c || (c.status === '없음') || (!c.planned && c.workers === 0);
  const cls = none ? 'bg-ground text-ink-3' : c!.status === '확정' ? 'bg-ok-bg text-ok' : c!.workers > 0 ? 'bg-brand-soft text-brand' : c!.crew !== null ? 'bg-wait-bg text-wait' : 'bg-chip text-ink-2';
  return (
    <Link href={`/today?date=${date}&shift=${shift}&factory=${factory}`} className={`mt-1 flex items-center justify-between rounded px-1.5 h-6 text-[11px] font-semibold ${cls} hover:brightness-95`} title={`${date} ${shift}`}>
      <span>{shift[0]}</span>
      <span className="tabular-nums">{none ? '–' : c!.workers > 0 ? `${c!.workers}명` : c!.crew !== null ? `인원 ${c!.crew}` : c!.planned ? '0명' : '계획'}{c && c.vacant > 0 ? <span className="ml-1 text-vac">빈 {c.vacant}</span> : null}</span>
    </Link>
  );
}
