'use client';
import { useCallback, useEffect, useState } from 'react';
import { addDays, fmtKo, fmtShort, SHIFT_HOURS } from '@/lib/shift';
import { groupColor } from '@/lib/colors';
import { LEAVE_REASONS } from '@/lib/rules';

type Data = {
  person: { id: number; name: string; affiliation: string | null; grp: string; work_type: string; phone: string | null };
  today: string; dayType: string;
  assignments: { date: string; shift: string; status: string; factory: string; post: string; product: string | null }[];
  messages: { id: number; kind: string; body: string; link: string | null; channel: string; sent_at: string; read_at: string | null }[];
  openRequests: { token: string; expires_at: string | null; date: string; shift: string; factory: string; post: string; product: string | null }[];
  week: { from: string; to: string; shifts: number; hours: number; plannedShifts: number; plannedHours: number; max: number; shiftHours: number };
  attendance: { date: string; shift: string; kind: string; note: string | null }[];
  leaves: { id: number; date: string; shift: string; kind: string; note: string | null; status: string; reply: string | null }[];
  unavailable?: { id: number; kind: '날짜' | '요일'; date: string | null; weekday: number | null; shift: string | null; note: string | null; status: string; reply: string | null }[];
  workDays: { date: string; shift: string; factory: string; post: string }[];
  schedule?: { date: string; plan: '주간' | '야간' | '휴무' | null }[];
  homeFactory?: string;
  error?: string;
};
type Tab = 'work' | 'requests' | 'attendance' | 'inbox';
const W = ['일', '월', '화', '수', '목', '금', '토'];
/** 근태 종류별 색: 결근 빨강, 지각·조퇴·반차 주황, 연차 파랑, 병가 초록, 교육 회색 */
const ATT: Record<string, { ink: string; bg: string }> = {
  결근: { ink: '#c8362b', bg: '#fdecec' }, 지각: { ink: '#d97f1f', bg: '#fdf0e0' }, 조퇴: { ink: '#d97f1f', bg: '#fdf0e0' }, 반차: { ink: '#d97f1f', bg: '#fdf0e0' },
  연차: { ink: '#2b63d9', bg: '#e3ebfa' }, 병가: { ink: '#2a9d6f', bg: '#e1f4ec' }, 교육: { ink: '#4f5b73', bg: '#e8ecf3' }, 경조사: { ink: '#4f5b73', bg: '#e8ecf3' },
};
type Shift2 = '주간' | '야간';
/** 하루 칸: 조 달력(plan) 위에 표 배치·휴가·근태를 얹어 그날 무엇을 하는지 한 줄로 */
type DayView = { date: string; mark: string; tone: 'day' | 'night' | 'off' | 'att' | 'wait'; att?: string; title: string; sub: string; shift: Shift2 | null; canLeave: boolean };
const MARK: Record<DayView['tone'], string> = { day: 'bg-brand-soft text-brand', night: 'bg-navy text-white', off: 'bg-chip text-ink-3', att: '', wait: 'bg-wait-bg text-wait' };
const Chip = ({ kind }: { kind: string }): React.ReactElement => { const c = ATT[kind] ?? ATT['교육']; return <span className="inline-flex items-center h-6 px-2 rounded text-[12px] font-semibold" style={{ color: c.ink, background: c.bg }}>{kind}</span>; };

/** 근무자 화면. 개인 링크(token)로 열거나, 근무자 로그인 뒤 /me 로 연다. 폰 한 손 조작 기준. */
export function MyWork({ token }: { token?: string }): React.ReactElement {
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('work');
  const [note, setNote] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [unOpen, setUnOpen] = useState(false);
  const [un, setUn] = useState<{ kind: '날짜' | '요일'; date: string; weekday: number; shift: '' | '주간' | '야간'; note: string }>({ kind: '날짜', date: '', weekday: 1, shift: '', note: '' });
  const [lv, setLv] = useState<{ date: string; shift: Shift2; reason: string; half: boolean }>({ date: '', shift: '주간', reason: '', half: false });
  const [week, setWeek] = useState<0 | 1>(0);
  const q = token ? `?token=${token}` : '';
  const load = useCallback(async (): Promise<void> => { setD(await (await fetch(`/api/public/me${q}`)).json()); }, [q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);
  async function post(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; error?: string }> {
    const r = await fetch('/api/public/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
    const j = await r.json() as { message?: string; error?: string }; return { ok: r.ok, ...j };
  }
  async function read(id: number): Promise<void> { await post({ messageId: id }); await load(); }
  async function respond(reqToken: string, action: 'accept' | 'decline'): Promise<void> {
    const r = await fetch('/api/public/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: reqToken, action }) });
    const j = await r.json() as { message?: string; error?: string };
    setNote(j.message ?? j.error ?? '처리했습니다'); await load();
  }
  async function submitLeave(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const rs = LEAVE_REASONS.find((x) => x.label === lv.reason); if (!rs) return;
    const r = await post({ action: 'leave', date: lv.date, shift: lv.shift, kind: rs.half && lv.half ? '반차' : rs.kind, note: rs.label });
    setNote(r.message ?? r.error ?? '처리했습니다');
    if (r.ok) { setLeaveOpen(false); setLv({ date: '', shift: '주간', reason: '', half: false }); await load(); }
  }
  async function submitUnavailable(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const r = await post({ action: 'unavailable', ukind: un.kind, date: un.kind === '날짜' ? un.date : null, weekday: un.kind === '요일' ? un.weekday : null, ushift: un.shift || null, note: un.note || null });
    setUnOpen(false);
    setNote(r.message ?? r.error ?? '처리했습니다');
    if (r.ok) { setUnOpen(false); setUn({ kind: '날짜', date: '', weekday: 1, shift: '', note: '' }); await load(); }
  }
  if (!d) return <p className="text-ink-3">불러오는 중…</p>;
  if (d.error) return <div className="flex flex-col gap-3"><p className="text-ink-2">{d.error}</p><a href="/login?who=worker" className="h-12 inline-flex items-center justify-center rounded-lg bg-brand text-white font-semibold">근무자 로그인</a></div>;
  const gc = groupColor(d.person.grp, d.person.work_type);
  const unreadCount = d.messages.filter((m) => !m.read_at && m.kind !== '요청').length;
  const pendingLeaves = d.leaves.filter((l) => l.status === '신청').length;
  const tabs: { k: Tab; label: string; badge?: number }[] = [
    { k: 'work', label: '내 근무' }, { k: 'requests', label: '요청', badge: d.openRequests.length }, { k: 'attendance', label: '휴무·근태', badge: pendingLeaves }, { k: 'inbox', label: '알림', badge: unreadCount },
  ];
  // 근태 달력
  const mon = month ?? d.today.slice(0, 7);
  const [y, m] = mon.split('-').map(Number);
  const first = `${mon}-01`; const dow = new Date(first + 'T00:00:00Z').getUTCDay(); const start = addDays(first, -dow);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const attBy = new Map(d.attendance.map((a) => [a.date, a]));
  const workBy = new Map(d.workDays.map((w) => [w.date, w]));
  const monthWork = d.workDays.filter((w) => w.date.startsWith(mon));
  const monthDay = monthWork.filter((w) => w.shift === '주간').length, monthNight = monthWork.length - monthDay;
  const recentAtt = d.attendance.filter((a) => a.date >= addDays(d.today, -62));
  // 달별 근무 시간: 주간·야간 교대 수 × 한 교대 시간. 기록이 있는 달만, 최근 달부터.
  const byMonth = new Map<string, { day: number; night: number }>();
  for (const w of d.workDays) { const k = w.date.slice(0, 7); const v = byMonth.get(k) ?? { day: 0, night: 0 }; if (w.shift === '주간') v.day++; else v.night++; byMonth.set(k, v); }
  const months = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 12);
  const sh = d.week.shiftHours;
  const leaveBy = new Map(d.leaves.filter((l) => l.status !== '거절').map((l) => [l.date, l]));
  // 2주 근무표: 조 달력 → 표 배치 → 휴가 신청 → 근태 기록 순으로 덮어쓴다
  const planBy = new Map((d.schedule ?? []).map((x) => [x.date, x.plan]));
  const asgBy = new Map<string, Data['assignments']>(); for (const a of d.assignments) asgBy.set(a.date, [...(asgBy.get(a.date) ?? []), a]);
  const home = d.homeFactory ?? '';
  const dayView = (date: string): DayView => {
    const plan = planBy.get(date) ?? null; const as = asgBy.get(date) ?? []; const at = attBy.get(date); const lvx = leaveBy.get(date);
    const future = date >= d.today;
    if (at) return { date, mark: at.kind, tone: 'att', att: at.kind, title: at.kind, sub: at.note && at.note !== '체험용 예시' ? at.note : `${at.shift} 근무`, shift: null, canLeave: false };
    if (lvx) return { date, mark: lvx.status === '승인' ? lvx.kind : '신청 중', tone: lvx.status === '승인' ? 'att' : 'wait', att: lvx.status === '승인' ? lvx.kind : undefined, title: lvx.status === '승인' ? `${lvx.kind} (쉬는 날)` : `${lvx.kind} 신청함`, sub: `${lvx.status === '승인' ? '' : '승인 기다리는 중 · '}${lvx.shift} 근무${lvx.note ? ` · ${lvx.note}` : ''}`, shift: null, canLeave: false };
    if (as.length) {
      const a = as[0]; const sh = a.shift as Shift2; const extra = plan === '휴무';
      const other = home && a.factory !== home;
      return { date, mark: sh, tone: sh === '주간' ? 'day' : 'night', title: `${a.factory} ${a.post}${extra ? ' · 대체 근무' : other ? ' · 지원' : ''}`, sub: `${SHIFT_HOURS[sh]}${a.product ? ` · ${a.product}` : ''} · ${a.status === '확정' ? '배치 확정' : '배치 예정'}`, shift: sh, canLeave: future };
    }
    if (plan === '주간' || plan === '야간') return { date, mark: plan, tone: plan === '주간' ? 'day' : 'night', title: `${home || '소속 공장'} 출근`, sub: `${SHIFT_HOURS[plan]} · 라인 배치 전`, shift: plan, canLeave: future };
    if (plan === '휴무') return { date, mark: '휴무', tone: 'off', title: '쉬는 날', sub: '', shift: null, canLeave: false };
    return { date, mark: '—', tone: 'off', title: '근무 예정 없음', sub: '배치되면 알림이 옵니다', shift: null, canLeave: false };
  };
  const weekFrom = (d.schedule?.[0]?.date) ?? d.week.from;
  const weekDays = Array.from({ length: 7 }, (_, i) => dayView(addDays(weekFrom, week * 7 + i)));
  const todayV = dayView(d.today); const tomorrowV = dayView(addDays(d.today, 1));
  function startLeave(v?: DayView): void {
    setLv({ date: v?.date ?? '', shift: v?.shift ?? '주간', reason: '', half: false });
    setTab('attendance'); setLeaveOpen(true); setNote(null);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }
  const planOn = (date: string): Shift2 | null => { const v = dayView(date); return v.shift; };
  const markCls = (v: DayView): { className: string; style?: React.CSSProperties } => v.tone === 'att' ? { className: '', style: { color: (ATT[v.att ?? ''] ?? ATT['교육']).ink, background: (ATT[v.att ?? ''] ?? ATT['교육']).bg } } : { className: MARK[v.tone] };
  const shiftMonth = (n: number): void => { const dt = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(dt.toISOString().slice(0, 7)); };
  return (
    <div className="flex flex-col gap-5 pb-20">
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[24px] font-bold leading-tight truncate">{d.person.name}님</h1>
          <div className="mt-0.5 text-[14px] text-ink-2 flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: gc.ink }} />{[gc.label || d.person.grp, d.person.affiliation, home].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="text-right text-[14px] text-ink-2 shrink-0">{fmtKo(d.today)}</div>
      </header>
      {note && <div role="status" className="bg-ok-bg text-ok rounded-lg px-4 py-3 font-semibold">{note}</div>}

      {tab === 'work' && (
        <div className="flex flex-col gap-5">
          {d.openRequests.length > 0 && (
            <button type="button" onClick={() => setTab('requests')} className="text-left rounded-xl bg-wait-bg px-4 py-3 flex items-center gap-3">
              <span className="flex-1"><span className="block text-[16px] font-bold text-wait">대체 근무 요청 {d.openRequests.length}건</span><span className="block text-[14px] text-ink-2">{fmtShort(d.openRequests[0].date)} {d.openRequests[0].shift} · {d.openRequests[0].factory}</span></span>
              <span className="h-11 px-4 rounded-lg bg-wait text-white font-semibold inline-flex items-center">답하기</span>
            </button>
          )}

          <section aria-labelledby="today-h" className="rounded-2xl bg-white border border-line p-5">
            <h2 id="today-h" className="text-[14px] text-ink-2">오늘</h2>
            <div className="mt-1 flex items-center gap-3">
              <span className={`h-10 px-3 shrink-0 whitespace-nowrap rounded-lg inline-flex items-center text-[17px] font-bold ${markCls(todayV).className}`} style={markCls(todayV).style}>{todayV.mark}</span>
              <span className="text-[22px] font-bold leading-tight">{todayV.title}</span>
            </div>
            {todayV.sub && <p className="mt-2 text-[15px] text-ink-2">{todayV.sub}{todayV.sub.endsWith('라인 배치 전') ? ' (라인은 반장님이 정합니다)' : ''}</p>}
            <p className="mt-3 pt-3 border-t border-line-2 text-[15px]"><span className="text-ink-2">내일</span> <b>{tomorrowV.mark === '—' ? '근무 예정 없음' : tomorrowV.mark}</b>{tomorrowV.shift ? <span className="text-ink-2"> · {tomorrowV.title}</span> : null}</p>
          </section>

          <section aria-labelledby="week-h">
            <div className="flex items-center justify-between gap-3 mb-2">
              <h2 id="week-h" className="text-[18px] font-bold">근무표</h2>
              <div role="group" aria-label="주 고르기" className="inline-flex h-10 p-0.5 rounded-lg bg-chip">
                {(['이번 주', '다음 주'] as const).map((t, i) => <button key={t} type="button" aria-pressed={week === i} onClick={() => setWeek(i as 0 | 1)} className={`px-4 rounded-md text-[15px] ${week === i ? 'bg-white font-semibold text-ink shadow-sm' : 'text-ink-2'}`}>{t}</button>)}
              </div>
            </div>
            <ol className="rounded-2xl bg-white border border-line divide-y divide-line-2 overflow-hidden">
              {weekDays.map((v) => {
                const wd = new Date(v.date + 'T00:00:00Z').getUTCDay(); const isToday = v.date === d.today; const past = v.date < d.today; const mc = markCls(v);
                const body = (
                  <>
                    <span className="w-12 shrink-0 text-center">
                      <span className={`block text-[17px] font-bold ${wd === 0 ? 'text-vac' : wd === 6 ? 'text-brand' : ''}`}>{W[wd]}</span>
                      <span className="block text-[13px] text-ink-2 tabular-nums">{isToday ? '오늘' : `${+v.date.slice(5, 7)}/${+v.date.slice(8, 10)}`}</span>
                    </span>
                    <span className={`w-[64px] h-9 shrink-0 rounded-lg inline-flex items-center justify-center text-[15px] font-bold ${mc.className}`} style={mc.style}>{v.mark}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[16px] font-semibold truncate">{v.title}</span>
                      {v.sub && <span className="block text-[13px] text-ink-2 truncate">{v.sub.replace(' · 라인 배치 전', '')}</span>}
                    </span>
                    {v.canLeave && <span className="shrink-0 text-[14px] text-ink-3" aria-hidden>쉬기 ›</span>}
                  </>
                );
                return (
                  <li key={v.date} className={`${isToday ? 'bg-brand-soft/50' : ''} ${past ? 'opacity-60' : ''}`}>
                    {v.canLeave
                      ? <button type="button" onClick={() => startLeave(v)} aria-label={`${fmtKo(v.date)} ${v.mark} 휴무 신청`} className="w-full min-h-[64px] px-3 py-2 flex items-center gap-3 text-left active:bg-ground">{body}</button>
                      : <div className="min-h-[64px] px-3 py-2 flex items-center gap-3">{body}</div>}
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 text-[14px] text-ink-2">이번 주 근무 <b className="text-ink tabular-nums">{d.week.hours}시간</b> · 예정까지 {d.week.plannedHours}시간 <span className="text-ink-3">(기준 {d.week.max}시간)</span></p>
          </section>

          <button type="button" onClick={() => startLeave()} className="h-14 rounded-xl bg-brand text-white text-[17px] font-bold">휴무 신청하기</button>
        </div>
      )}

      {tab === 'requests' && (
        <div className="flex flex-col gap-4">
          {d.openRequests.length === 0 && <p className="text-ink-3 py-6 text-center">지금 기다리는 대체 요청이 없습니다.</p>}
          {d.openRequests.map((r) => (
            <section key={r.token} className="rounded-xl border-2 border-wait p-4 flex flex-col gap-3">
              <div className="text-ink-2">대체 근무 부탁드려도 될까요?</div>
              <div><div className="text-2xl font-bold">{fmtKo(r.date)}</div><div className="text-xl font-bold">{r.shift} <span className="text-ink-3 text-base font-medium">{SHIFT_HOURS[r.shift as '주간' | '야간']}</span></div></div>
              <div className="text-[15px]">{r.factory} · {r.post}{r.product ? ` · ${r.product}` : ''}</div>
              <button onClick={() => respond(r.token, 'accept')} className="h-14 rounded-xl bg-ok text-white text-lg font-bold">수락</button>
              <button onClick={() => respond(r.token, 'decline')} className="h-12 rounded-xl border border-line text-ink-2">이번엔 어렵습니다</button>
              {r.expires_at && <div className="text-xs text-ink-3">답이 없으면 {r.expires_at.slice(11, 16)}에 다른 분께 넘어갑니다</div>}
            </section>
          ))}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="flex flex-col gap-4">
          <section aria-labelledby="leave-h" className="rounded-2xl bg-white border border-line p-5 flex flex-col gap-4">
            <h2 id="leave-h" className="text-[18px] font-bold">휴무 신청</h2>
            {!leaveOpen ? (
              <button type="button" onClick={() => setLeaveOpen(true)} className="h-14 rounded-xl bg-brand text-white text-[17px] font-bold">쉬는 날 신청하기</button>
            ) : (
              <form onSubmit={submitLeave} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lv-date" className="text-[15px] font-semibold">언제 쉬나요?</label>
                  <input id="lv-date" type="date" required value={lv.date} min={d.today} onChange={(e) => { const v = e.target.value; setLv({ ...lv, date: v, shift: planOn(v) ?? lv.shift }); }} className="h-12 px-3 border border-line rounded-lg text-[17px] text-ink" />
                  <div role="group" aria-label="근무" className="grid grid-cols-2 gap-2">
                    {(['주간', '야간'] as const).map((sh) => <button type="button" key={sh} aria-pressed={lv.shift === sh} onClick={() => setLv({ ...lv, shift: sh })} className={`h-11 rounded-lg border text-[16px] font-semibold ${lv.shift === sh ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-2'}`}>{sh} 근무</button>)}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span id="lv-why" className="text-[15px] font-semibold">무슨 일인가요?</span>
                  <div role="group" aria-labelledby="lv-why" className="grid grid-cols-2 gap-2">
                    {LEAVE_REASONS.map((r, i) => <button type="button" key={r.label} aria-pressed={lv.reason === r.label} onClick={() => setLv({ ...lv, reason: r.label, half: r.half ? lv.half : false })} className={`h-12 rounded-lg border text-[16px] font-semibold ${i === LEAVE_REASONS.length - 1 && LEAVE_REASONS.length % 2 ? 'col-span-2' : ''} ${lv.reason === r.label ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink'}`}>{r.label === '경조사' ? '경조사 (결혼·장례)' : r.label}</button>)}
                  </div>
                  {LEAVE_REASONS.find((r) => r.label === lv.reason)?.half && (
                    <label className="mt-1 h-11 inline-flex items-center gap-2 text-[16px]"><input type="checkbox" checked={lv.half} onChange={(e) => setLv({ ...lv, half: e.target.checked })} className="w-5 h-5 accent-brand" />반나절만 쉬어요</label>
                  )}
                </div>
                <button type="submit" disabled={!lv.date || !lv.reason} className="h-14 rounded-xl bg-brand text-white text-[17px] font-bold disabled:opacity-40">신청 보내기</button>
                <p className="text-[14px] text-ink-2">근무 하루 전까지 신청해 주세요. 팀장·반장님께도 먼저 말씀해 주세요. 경조사는 근태 점수에서 빠집니다.</p>
              </form>
            )}
          </section>
          <button onClick={() => setUnOpen((v) => !v)} className="h-12 rounded-xl border border-line text-ink bg-white font-semibold">{unOpen ? '닫기' : '대체 근무가 어려운 날·요일 미리 알리기'}</button>
          {unOpen && (
            <form onSubmit={submitUnavailable} className="rounded-xl border border-line p-4 flex flex-col gap-3 bg-white">
              <label className="flex flex-col gap-1 text-sm text-ink-2">종류
                <div className="flex gap-2">{(['날짜', '요일'] as const).map((k) => <button type="button" key={k} onClick={() => setUn({ ...un, kind: k })} className={`h-10 flex-1 rounded-md border text-[15px] font-semibold ${un.kind === k ? 'border-brand bg-brand-soft text-brand' : 'border-line'}`}>{k === '날짜' ? '특정 날' : '매주 요일'}</button>)}</div>
              </label>
              {un.kind === '날짜'
                ? <label htmlFor="un-date" className="flex flex-col gap-1 text-sm text-ink-2">날짜<input id="un-date" type="date" required value={un.date} min={d.today} onChange={(e) => setUn({ ...un, date: e.target.value })} className="h-11 px-3 rounded-md border border-line text-[15px]" /></label>
                : <label className="flex flex-col gap-1 text-sm text-ink-2">요일
                    <div className="flex gap-1">{['일', '월', '화', '수', '목', '금', '토'].map((w, i) => <button type="button" key={w} onClick={() => setUn({ ...un, weekday: i })} className={`h-10 flex-1 rounded-md border text-[15px] font-semibold ${un.weekday === i ? 'border-brand bg-brand-soft text-brand' : 'border-line'}`}>{w}</button>)}</div>
                  </label>}
              <label className="flex flex-col gap-1 text-sm text-ink-2">근무
                <div className="flex gap-2">{([['', '주·야 모두'], ['주간', '주간만'], ['야간', '야간만']] as const).map(([v, t]) => <button type="button" key={v} onClick={() => setUn({ ...un, shift: v })} className={`h-10 flex-1 rounded-md border text-[15px] font-semibold ${un.shift === v ? 'border-brand bg-brand-soft text-brand' : 'border-line'}`}>{t}</button>)}</div>
              </label>
              <div className="flex flex-col gap-1 text-sm text-ink-2"><span>사유</span>
                <div className="grid grid-cols-2 gap-2">{['병원', '학원·교육', '가족 일', '기타'].map((t) => <button type="button" key={t} aria-pressed={un.note === t} onClick={() => setUn({ ...un, note: t })} className={`h-10 rounded-md border text-[15px] font-semibold ${un.note === t ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink'}`}>{t}</button>)}</div>
              </div>
              <button type="submit" disabled={un.kind === '날짜' && !un.date} className="h-12 rounded-xl bg-brand text-white font-semibold disabled:opacity-40">알리기</button>
              <p className="text-xs text-ink-3">담당자가 승인하면 다음 달 근무표를 짤 때 그 날·요일은 빼 줍니다. 이미 짜 둔 표는 바뀌지 않으니 그건 휴가 신청으로 해 주세요.</p>
            </form>
          )}
          {(d.unavailable ?? []).length > 0 && (
            <ul className="divide-y divide-line rounded-xl border border-line bg-white">
              {(d.unavailable ?? []).map((u) => (
                <li key={`u${u.id}`} className="px-3 py-2.5 flex items-center gap-2 text-[15px]"><span className="shrink-0">{u.kind === '날짜' ? fmtShort(u.date!) : `매주 ${['일', '월', '화', '수', '목', '금', '토'][u.weekday!]}요일`}{u.shift ? ` ${u.shift}` : ''}</span><span className="text-xs text-ink-3 truncate">{u.note ?? '불가'}</span><span className={`ml-auto text-sm font-semibold ${u.status === '승인' ? 'text-ok' : u.status === '거절' ? 'text-vac' : 'text-wait'}`}>{u.status}</span></li>
              ))}
            </ul>
          )}
          {d.leaves.length > 0 && (
            <ul className="divide-y divide-line rounded-xl border border-line bg-white">
              {d.leaves.map((l) => (
                <li key={l.id} className="px-3 py-2.5 flex items-center gap-2 text-[15px]"><span className="w-32 shrink-0 whitespace-nowrap">{fmtShort(l.date)} {l.shift}</span><Chip kind={l.kind} /><span className={`ml-auto text-sm font-semibold ${l.status === '승인' ? 'text-ok' : l.status === '거절' ? 'text-vac' : 'text-wait'}`}>{l.status}</span>{l.note && <span className="text-[13px] text-ink-2 truncate">{l.note}</span>}{l.reply && <span className="basis-full text-xs text-ink-3">답: {l.reply}</span>}</li>
              ))}
            </ul>
          )}
          <section className="rounded-xl border border-line bg-white p-3">
            <div className="flex items-center justify-between mb-2">
              <button onClick={() => shiftMonth(-1)} aria-label="지난달" className="h-8 w-8 rounded-md hover:bg-ground text-ink-2">‹</button>
              <div className="text-center"><div className="font-bold">{y}년 {m}월 근태</div><div className="text-[11px] text-ink-3">근무 {monthWork.length}일 · 주간 {monthDay} · 야간 {monthNight}</div></div>
              <button onClick={() => shiftMonth(1)} aria-label="다음달" className="h-8 w-8 rounded-md hover:bg-ground text-ink-2">›</button>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] text-ink-3 mb-1">{W.map((w, i) => <div key={w} className={i === 0 ? 'text-vac' : i === 6 ? 'text-brand' : ''}>{w}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((c) => {
                const inM = c.startsWith(mon); const a = attBy.get(c); const l = leaveBy.get(c); const worked = workBy.get(c);
                const col = a ? ATT[a.kind] ?? ATT['교육'] : l ? (l.status === '승인' ? ATT[l.kind] : { ink: '#d97f1f', bg: '#fdf0e0' }) : null;
                return (
                  <div key={c} title={a ? `${a.kind}${a.note ? ' · ' + a.note : ''}` : l ? `${l.kind} ${l.status}` : worked ? `${worked.shift} · ${worked.factory} ${worked.post}` : undefined}
                    className={`h-11 rounded-md text-[12px] flex flex-col items-center justify-center ${inM ? '' : 'opacity-25'} ${c === d.today ? 'ring-1 ring-brand' : ''}`} style={col ? { background: col.bg, color: col.ink, fontWeight: 700 } : worked ? { background: '#eef2f8' } : undefined}>
                    <span>{+c.slice(8, 10)}</span>{col ? <span className="text-[9px] leading-3">{a ? a.kind : l!.status === '승인' ? l!.kind : '신청'}</span> : worked && <span className="text-[9px] leading-3 text-ink-3">{worked.shift === '주간' ? '주' : '야'}</span>}
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-3">
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: '#eef2f8', border: '1px solid #e5eaf3' }} />근무 (주 · 야)</span>
              {Object.entries(ATT).filter(([k]) => ['결근', '지각', '연차', '병가'].includes(k)).map(([k, c]) => <span key={k} className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: c.ink }} />{k}</span>)}
              <span>주황 「신청」은 승인 대기</span>
            </div>
          </section>
          {months.length > 0 && (
            <section className="rounded-xl border border-line bg-white p-3">
              <div className="flex items-baseline justify-between mb-2"><div className="font-bold">달별 근무 시간</div><div className="text-[11px] text-ink-3">한 교대 {sh}시간 기준</div></div>
              <table className="w-full text-[14px] tabular-nums">
                <thead><tr className="text-[11px] text-ink-3"><th className="text-left font-medium py-1">달</th><th className="text-right font-medium py-1">주간</th><th className="text-right font-medium py-1">야간</th><th className="text-right font-medium py-1">합계</th></tr></thead>
                <tbody>
                  {months.map(([k, v]) => (
                    <tr key={k} className={`border-t border-line-2 ${k === mon ? 'font-semibold' : ''}`}>
                      <td className="py-1.5"><button onClick={() => setMonth(k)} className="hover:text-brand">{+k.slice(0, 4)}년 {+k.slice(5, 7)}월</button></td>
                      <td className="py-1.5 text-right">{v.day * sh}시간 <span className="text-ink-3 text-[12px]">({v.day}일)</span></td>
                      <td className="py-1.5 text-right">{v.night * sh}시간 <span className="text-ink-3 text-[12px]">({v.night}일)</span></td>
                      <td className="py-1.5 text-right font-semibold">{(v.day + v.night) * sh}시간</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-ink-3">배치표에 들어간 날을 센 것입니다. 달을 누르면 위 달력이 그달로 넘어갑니다.</p>
            </section>
          )}
          {recentAtt.length === 0 ? <p className="text-ink-3 text-sm text-center">최근 두 달 근태 기록이 없습니다.</p> : (
            <ul className="divide-y divide-line">
              {recentAtt.map((a, i) => <li key={i} className="py-2.5 flex items-center gap-3"><span className="w-32 shrink-0 whitespace-nowrap text-[15px]">{fmtShort(a.date)} {a.shift}</span><Chip kind={a.kind} />{a.note && <span className="text-sm text-ink-3">{a.note}</span>}</li>)}
            </ul>
          )}
          <p className="text-xs text-ink-3">기록이 다르면 담당자에게 말씀해 주세요. 월 근태표는 이 기록으로 만듭니다.</p>
        </div>
      )}

      {tab === 'inbox' && (
        <div className="flex flex-col gap-3">
          {d.messages.length === 0 && <p className="text-ink-3 py-6 text-center">받은 알림이 없습니다.</p>}
          {d.messages.map((msg) => {
            const unread = !msg.read_at && msg.kind !== '요청';
            return (
              <div key={msg.id} className={`rounded-xl p-4 flex flex-col gap-2 ${unread ? 'border-2 border-brand' : 'border border-line'}`}>
                <div className={`leading-snug ${unread ? 'text-lg' : 'text-[15px]'}`}>{msg.body}</div>
                <div className="text-xs text-ink-3 flex items-center gap-2"><span>{msg.sent_at.slice(5, 16)}</span><span className="bg-chip px-1.5 rounded">{msg.channel}</span>{msg.read_at && <span>확인함</span>}</div>
                {unread && <button onClick={() => read(msg.id)} className="h-11 rounded-lg bg-brand text-white font-semibold">확인했습니다</button>}
                {msg.kind === '요청' && msg.link && d.openRequests.some((r) => msg.link!.endsWith(r.token)) && <button onClick={() => setTab('requests')} className="h-11 rounded-lg border border-wait text-wait font-semibold">요청 보기</button>}
              </div>
            );
          })}
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-line" aria-label="근무자 메뉴">
        <div className="mx-auto max-w-md grid grid-cols-4">
          {tabs.map((t) => (
            <button key={t.k} onClick={() => { setTab(t.k); setNote(null); }} aria-current={tab === t.k ? 'page' : undefined} className={`h-14 text-[13px] font-semibold flex flex-col items-center justify-center gap-0.5 ${tab === t.k ? 'text-brand' : 'text-ink-3'}`}>
              <span className="relative">{t.label}{t.badge ? <span className="absolute -top-1.5 -right-4 min-w-4 h-4 px-1 rounded-full bg-vac text-white text-[10px] leading-4 text-center">{t.badge}</span> : null}</span>
              <i className={`w-6 h-0.5 rounded ${tab === t.k ? 'bg-brand' : 'bg-transparent'}`} />
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
