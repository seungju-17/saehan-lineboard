'use client';
import { useCallback, useEffect, useState } from 'react';
import { addDays, fmtKo, fmtShort } from '@/lib/shift';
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
/** 아래 메뉴 4개. 대체 근무 요청은 따로 메뉴를 두지 않고 첫 화면 맨 위에 바로 띄운다. */
type Tab = 'work' | 'leave' | 'records' | 'inbox';
const W = ['일', '월', '화', '수', '목', '금', '토'];
/** 근무 시간은 숫자 대신 말로: 나이 드신 분들이 「06:00–18:00」보다 빨리 읽는다 */
const HOURS: Record<Shift2, string> = { 주간: '아침 6시 ~ 저녁 6시', 야간: '저녁 6시 ~ 다음 날 아침 6시' };
const FROM: Record<Shift2, string> = { 주간: '아침 6시부터', 야간: '저녁 6시부터' };
/** 근태 종류별 색: 결근 빨강, 지각·조퇴·반차 주황, 연차 파랑, 병가 초록, 교육 회색 */
const ATT: Record<string, { ink: string; bg: string }> = {
  결근: { ink: '#b42d23', bg: '#fdecec' }, 지각: { ink: '#a85a0c', bg: '#fdf0e0' }, 조퇴: { ink: '#a85a0c', bg: '#fdf0e0' }, 반차: { ink: '#a85a0c', bg: '#fdf0e0' },
  연차: { ink: '#1f4fb3', bg: '#e3ebfa' }, 병가: { ink: '#1d7a55', bg: '#e1f4ec' }, 교육: { ink: '#3f4a5e', bg: '#e8ecf3' }, 경조사: { ink: '#3f4a5e', bg: '#e8ecf3' },
};
const WAIT = { ink: '#a85a0c', bg: '#fdf0e0' };
type Shift2 = '주간' | '야간';
/** 하루 칸: 조 달력(plan) 위에 표 배치·휴가·근태를 얹어 그날 무엇을 하는지 */
type DayView = {
  date: string; mark: string; tone: 'day' | 'night' | 'off' | 'att' | 'wait'; att?: string;
  big: string; place: string; note: string; product: string | null; shift: Shift2 | null; lineTbd: boolean; canLeave: boolean;
};
const TONE: Record<DayView['tone'], { className: string; style?: React.CSSProperties }> = {
  day: { className: 'bg-brand-soft text-brand-2' }, night: { className: 'bg-navy text-white' }, off: { className: 'bg-chip text-ink-2' },
  att: { className: '' }, wait: { className: '', style: { color: WAIT.ink, background: WAIT.bg } },
};
const toneOf = (v: DayView): { className: string; style?: React.CSSProperties } => v.tone === 'att' ? { className: '', style: { color: (ATT[v.att ?? ''] ?? ATT['교육']).ink, background: (ATT[v.att ?? ''] ?? ATT['교육']).bg } } : TONE[v.tone];
const md = (date: string): string => `${+date.slice(5, 7)}/${+date.slice(8, 10)}`;
const wdOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
const STATUS: Record<string, { label: string; ink: string; bg: string }> = {
  승인: { label: '승인됨', ink: '#1d7a55', bg: '#e1f4ec' }, 거절: { label: '안 됨', ink: '#b42d23', bg: '#fdecec' }, 신청: { label: '기다리는 중', ink: WAIT.ink, bg: WAIT.bg },
};
const Status = ({ s }: { s: string }): React.ReactElement => { const c = STATUS[s] ?? STATUS['신청']; return <span className="shrink-0 inline-flex items-center h-8 px-3 rounded-full text-[16px] font-bold" style={{ color: c.ink, background: c.bg }}>{c.label}</span>; };
/** 고르는 단추 하나. 고르면 파란 테두리와 연한 파랑 바탕 */
const pick = (on: boolean): string => `rounded-xl border-2 font-bold transition-colors ${on ? 'border-brand bg-brand-soft text-brand-2' : 'border-line bg-white text-ink active:bg-ground'}`;
/** 맨 위로. 움직임 줄이기를 켠 휴대폰에서는 미끄러지지 않고 바로 간다. */
const toTop = (): void => { if (typeof window === 'undefined') return; const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); };

/** 근무자 화면. 개인 링크(token)로 열거나, 근무자 로그인 뒤 /me 로 연다.
 *  이용자 나이가 많은 편이라 글자를 크게, 한 화면에 한 가지 일만, 숨은 동작(줄을 눌러야 열리는 것) 없이 단추로 보이게 만든다. */
export function MyWork({ token }: { token?: string }): React.ReactElement {
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('work');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [unOpen, setUnOpen] = useState(false);
  const [recOpen, setRecOpen] = useState(false);
  const [hrsOpen, setHrsOpen] = useState(false);
  const [other, setOther] = useState(false);
  /** 보내는 중인 일. 나이 드신 분들이 단추를 두 번 누르는 일이 잦아 같은 신청이 두 번 가지 않게 막는다. */
  const [busy, setBusy] = useState<string | null>(null);
  /** 「이번엔 어려워요」를 한 번 더 묻는 요청. 잘못 눌러 대체 근무를 놓치지 않게. */
  const [declining, setDeclining] = useState<string | null>(null);
  const [un, setUn] = useState<{ kind: '날짜' | '요일'; date: string; weekday: number; shift: '' | '주간' | '야간'; note: string }>({ kind: '날짜', date: '', weekday: 1, shift: '', note: '' });
  const [lv, setLv] = useState<{ date: string; shift: Shift2; reason: string; half: boolean }>({ date: '', shift: '주간', reason: '', half: false });
  const q = token ? `?token=${token}` : '';
  const load = useCallback(async (): Promise<void> => { setD(await (await fetch(`/api/public/me${q}`)).json()); }, [q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 조회 결과 반영
  useEffect(() => { load(); }, [load]);
  // 휴대폰 「뒤로」 단추: 앱을 나가지 않고 앞서 보던 메뉴로 돌아간다
  useEffect(() => {
    const back = (e: PopStateEvent): void => { setTab(((e.state as { mwTab?: Tab } | null)?.mwTab) ?? 'work'); setNote(null); };
    window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back);
  }, []);
  async function once(key: string, fn: () => Promise<void>): Promise<void> {
    if (busy) return; setBusy(key);
    try { await fn(); } finally { setBusy(null); }
  }
  async function post(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; error?: string }> {
    const r = await fetch('/api/public/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
    const j = await r.json() as { message?: string; error?: string }; return { ok: r.ok, ...j };
  }
  const say = (ok: boolean, text: string): void => { setNote({ ok, text }); toTop(); };
  const read = (id: number): Promise<void> => once(`read${id}`, async () => { await post({ messageId: id }); await load(); });
  const respond = (reqToken: string, action: 'accept' | 'decline'): Promise<void> => once(`${action}${reqToken}`, async () => {
    const r = await fetch('/api/public/respond', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: reqToken, action }) });
    const j = await r.json() as { message?: string; error?: string };
    setDeclining(null); say(r.ok, j.message ?? j.error ?? '처리했습니다'); await load();
  });
  function submitLeave(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    return once('leave', async () => {
      const rs = LEAVE_REASONS.find((x) => x.label === lv.reason); if (!rs || !lv.date) return;
      const r = await post({ action: 'leave', date: lv.date, shift: lv.shift, kind: rs.half && lv.half ? '반차' : rs.kind, note: rs.label });
      say(r.ok, r.message ?? r.error ?? '처리했습니다');
      if (r.ok) { setLv({ date: '', shift: '주간', reason: '', half: false }); setOther(false); await load(); }
    });
  }
  function submitUnavailable(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    return once('unavailable', async () => {
      const r = await post({ action: 'unavailable', ukind: un.kind, date: un.kind === '날짜' ? un.date : null, weekday: un.kind === '요일' ? un.weekday : null, ushift: un.shift || null, note: un.note || null });
      say(r.ok, r.message ?? r.error ?? '처리했습니다');
      if (r.ok) { setUnOpen(false); setUn({ kind: '날짜', date: '', weekday: 1, shift: '', note: '' }); await load(); }
    });
  }
  if (!d) return <p className="text-[18px] text-ink-2">불러오는 중…</p>;
  if (d.error) return <div className="flex flex-col gap-4"><p className="text-[19px] text-ink">{d.error}</p><a href="/login?who=worker" className="h-16 inline-flex items-center justify-center rounded-xl bg-brand text-white text-[20px] font-bold">근무자 로그인</a></div>;
  const gc = groupColor(d.person.grp, d.person.work_type);
  const unread = d.messages.filter((m) => !m.read_at && m.kind !== '요청');
  const pendingLeaves = d.leaves.filter((l) => l.status === '신청').length;
  const tabs: { k: Tab; label: string; badge?: number }[] = [
    { k: 'work', label: '내 근무', badge: d.openRequests.length }, { k: 'leave', label: '쉬는 날', badge: pendingLeaves }, { k: 'records', label: '근태 기록' }, { k: 'inbox', label: '알림', badge: unread.length },
  ];
  // 근태 달력
  const mon = month ?? d.today.slice(0, 7);
  const [y, m] = mon.split('-').map(Number);
  const first = `${mon}-01`; const start = addDays(first, -wdOf(first));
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
  // 승인된 「대체 근무가 어려운 날」: 그날 쉬는 날이면 부탁이 오지 않는다고 적어 준다
  const noRules = (d.unavailable ?? []).filter((u) => u.status === '승인');
  const noAsk = (date: string): string => {
    const hit = noRules.filter((u) => u.kind === '날짜' ? u.date === date : u.weekday === wdOf(date));
    if (!hit.length) return '';
    const shifts = new Set(hit.map((u) => u.shift));
    return shifts.has(null) || (shifts.has('주간') && shifts.has('야간')) ? '대체 근무 부탁이 오지 않아요' : `${[...shifts][0]} 대체 부탁은 오지 않아요`;
  };
  const dayView = (date: string): DayView => {
    const plan = planBy.get(date) ?? null; const as = asgBy.get(date) ?? []; const at = attBy.get(date); const lvx = leaveBy.get(date);
    const future = date >= d.today;
    const base = { date, product: null, lineTbd: false, canLeave: false, shift: null };
    if (at) return { ...base, mark: at.kind, tone: 'att', att: at.kind, big: at.kind, place: `${at.shift} 근무 날`, note: at.note && at.note !== '체험용 예시' ? at.note : '' };
    if (lvx) {
      const ok = lvx.status === '승인';
      return { ...base, mark: ok ? lvx.kind : '신청 중', tone: ok ? 'att' : 'wait', att: ok ? lvx.kind : undefined, big: ok ? `${lvx.kind} · 쉬는 날` : '휴무 신청 중', place: ok ? `${lvx.shift} 근무 대신 쉼` : '승인을 기다리고 있어요', note: lvx.note ?? '' };
    }
    if (as.length) {
      const a = as[0]; const s = a.shift as Shift2;
      return { ...base, mark: s, tone: s === '주간' ? 'day' : 'night', big: `${s} 근무`, place: `${a.factory} ${a.post}`, note: plan === '휴무' ? '대체 근무' : home && a.factory !== home ? '다른 공장 지원' : '', product: a.product, shift: s, canLeave: future };
    }
    if (plan === '주간' || plan === '야간') return { ...base, mark: plan, tone: plan === '주간' ? 'day' : 'night', big: `${plan} 근무`, place: home || '소속 공장', note: '', lineTbd: true, shift: plan, canLeave: future };
    if (plan === '휴무') return { ...base, mark: '휴무', tone: 'off', big: '쉬는 날', place: '', note: noAsk(date) };
    return { ...base, mark: '—', tone: 'off', big: '근무 없음', place: '', note: '배치되면 알림이 와요' };
  };
  const weekFrom = (d.schedule?.[0]?.date) ?? d.week.from;
  const twoWeeks = Array.from({ length: 14 }, (_, i) => dayView(addDays(weekFrom, i)));
  const todayV = dayView(d.today); const tomorrowV = dayView(addDays(d.today, 1));
  const leaveDays = twoWeeks.filter((v) => v.canLeave);
  const reason = LEAVE_REASONS.find((r) => r.label === lv.reason);
  const ready = !!lv.date && !!lv.reason;
  const planOn = (date: string): Shift2 | null => dayView(date).shift;
  const go = (t: Tab): void => {
    if (t !== tab) window.history.pushState({ ...(window.history.state ?? {}), mwTab: t }, '');
    setTab(t); setNote(null); window.scrollTo({ top: 0 });
  };
  const shiftMonth = (n: number): void => { const dt = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(dt.toISOString().slice(0, 7)); };
  const tt = toneOf(todayV);
  const dark = todayV.tone === 'night';

  const weekList = (label: string, days: DayView[]): React.ReactElement => (
    <section aria-label={label}>
      <h2 className="text-[22px] font-bold mb-2">{label}</h2>
      <ol className="rounded-2xl bg-white border border-line divide-y divide-line-2 overflow-hidden">
        {days.map((v) => {
          const wd = wdOf(v.date); const isToday = v.date === d.today; const past = v.date < d.today; const c = toneOf(v);
          return (
            <li key={v.date} aria-current={isToday ? 'date' : undefined} className={`min-h-[72px] px-4 py-3 flex items-center gap-3 ${isToday ? 'bg-brand-soft/60' : ''} ${past ? 'opacity-55' : ''}`}>
              <span className="w-[68px] shrink-0 whitespace-nowrap">
                <span className={`block text-[20px] font-bold leading-tight ${wd === 0 ? 'text-vac' : wd === 6 ? 'text-brand' : ''}`}>{W[wd]}요일</span>
                <span className="block text-[16px] text-ink-2 tabular-nums">{isToday ? '오늘' : md(v.date)}</span>
              </span>
              <span className={`w-[76px] h-11 shrink-0 rounded-lg inline-flex items-center justify-center text-[18px] font-bold whitespace-nowrap ${c.className}`} style={c.style}>{v.mark}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[18px] font-semibold leading-snug break-keep">{(v.place || v.big).replace(/-/g, '\u2011')}</span>
                {v.note && <span className="block text-[16px] text-ink-2 leading-snug break-keep">{v.note}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );

  return (
    <div className="flex flex-col gap-6 pb-24 text-[18px]">
      <header>
        <h1 className="text-[28px] font-bold leading-tight break-keep">{d.person.name}님</h1>
        <p className="mt-1 text-[18px] text-ink-2 flex items-center gap-2"><i className="w-3 h-3 rounded-sm shrink-0" style={{ background: gc.ink }} />{[gc.label || d.person.grp, home, d.person.affiliation].filter(Boolean).join(' · ')}</p>
      </header>
      <div role="status" aria-live="polite" className={note ? `rounded-xl px-4 py-4 text-[19px] font-bold ${note.ok ? 'bg-ok-bg text-[#1d7a55]' : 'bg-vac-bg text-[#b42d23]'}` : 'sr-only'}>{note?.text}</div>

      {tab === 'work' && (
        <div className="flex flex-col gap-7">
          {d.openRequests.map((r) => (
            <section key={r.token} aria-label="대체 근무 부탁" className="rounded-2xl border-[3px] border-wait bg-white p-5 flex flex-col gap-4">
              <p className="text-[20px] font-bold" style={{ color: WAIT.ink }}>대체 근무를 부탁드려요</p>
              <div>
                <p className="text-[26px] font-bold leading-tight">{fmtKo(r.date)} {r.shift}</p>
                <p className="mt-1 text-[19px]">{HOURS[r.shift as Shift2]}</p>
                <p className="text-[19px]">{r.factory} {r.post}{r.product ? ` · ${r.product}` : ''}</p>
              </div>
              {declining === r.token ? (
                <div role="group" aria-label="거절 확인" className="rounded-xl bg-ground p-4 flex flex-col gap-3">
                  <p className="text-[19px] font-bold">이번 부탁을 거절할까요?</p>
                  <button type="button" disabled={!!busy} onClick={() => respond(r.token, 'decline')} className="h-14 rounded-xl bg-ink text-white text-[19px] font-bold active:opacity-80">{busy === `decline${r.token}` ? '보내는 중…' : '네, 이번엔 어려워요'}</button>
                  <button type="button" onClick={() => setDeclining(null)} className="h-14 rounded-xl border-2 border-line bg-white text-[19px] font-bold active:bg-ground">돌아가기</button>
                </div>
              ) : (
                <>
                  <button type="button" disabled={!!busy} onClick={() => respond(r.token, 'accept')} className="h-16 rounded-xl bg-ok text-white text-[21px] font-bold active:opacity-80">{busy === `accept${r.token}` ? '보내는 중…' : '네, 할게요'}</button>
                  <button type="button" disabled={!!busy} onClick={() => setDeclining(r.token)} className="h-14 rounded-xl border-2 border-line bg-white text-[19px] font-bold text-ink active:bg-ground">이번엔 어려워요</button>
                </>
              )}
              {r.expires_at && <p className="text-[16px] text-ink-2">{r.expires_at.slice(11, 16)}까지 답이 없으면 다른 분께 넘어가요.</p>}
            </section>
          ))}

          <section aria-labelledby="today-h" className={`rounded-2xl p-5 ${tt.className}`} style={tt.style}>
            <h2 id="today-h" className={`text-[18px] font-semibold ${dark ? 'text-white/80' : ''}`}>오늘 · {fmtKo(d.today)}</h2>
            <p className="mt-1 text-[32px] font-extrabold leading-tight">{todayV.big}</p>
            {todayV.shift && <p className="mt-1 text-[20px] font-semibold">{HOURS[todayV.shift]}</p>}
            {todayV.place && <p className="mt-2 text-[20px]">{todayV.place}{todayV.note ? ` · ${todayV.note}` : ''}</p>}
            {todayV.product && <p className="text-[18px]">제품 {todayV.product}</p>}
            {todayV.lineTbd && <p className={`mt-1 text-[17px] ${dark ? 'text-white/85' : 'text-ink-2'}`}>라인은 반장님이 정해 드려요.</p>}
            <p className={`mt-4 pt-4 border-t text-[20px] ${dark ? 'border-white/25' : 'border-black/10'}`}>
              <span className={dark ? 'text-white/80' : 'text-ink-2'}>내일</span> <b>{tomorrowV.big}</b>{tomorrowV.shift ? <span> · {FROM[tomorrowV.shift]}</span> : null}
            </p>
          </section>

          {unread.length > 0 && (
            <button type="button" onClick={() => go('inbox')} className="h-16 px-5 rounded-xl border-2 border-brand bg-white text-left flex items-center justify-between text-[19px] font-bold text-brand-2">
              <span>새 알림 {unread.length}개</span><span aria-hidden>보기 ›</span>
            </button>
          )}

          {weekList('이번 주', twoWeeks.slice(0, 7))}
          {weekList('다음 주', twoWeeks.slice(7))}

          <button type="button" onClick={() => go('leave')} className="h-16 rounded-xl bg-brand text-white text-[20px] font-bold active:bg-brand-2">쉬는 날 신청하기</button>
        </div>
      )}

      {tab === 'leave' && (
        <div className="flex flex-col gap-7">
          <form onSubmit={submitLeave} aria-labelledby="leave-h" className="flex flex-col gap-6">
            <h2 id="leave-h" className="text-[24px] font-bold">쉬는 날 신청</h2>
            <fieldset className="flex flex-col gap-3">
              <legend className="text-[20px] font-bold mb-3">언제 쉬나요?</legend>
              {leaveDays.length === 0 && <p className="text-[18px] text-ink-2">앞으로 2주 안에는 근무 날이 없어요.</p>}
              <div className="grid grid-cols-2 gap-3">
                {leaveDays.map((v) => {
                  const on = !other && lv.date === v.date;
                  return (
                    <button type="button" key={v.date} aria-pressed={on} onClick={() => { setOther(false); setLv({ ...lv, date: v.date, shift: v.shift ?? '주간' }); }} className={`min-h-[72px] px-3 py-2 text-left ${pick(on)}`}>
                      <span className="block text-[20px] leading-tight">{md(v.date)} {W[wdOf(v.date)]}요일</span>
                      <span className="block text-[17px] font-semibold">{v.mark} 근무</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" aria-pressed={other} onClick={() => { setOther(true); setLv({ ...lv, date: '' }); }} className={`h-14 text-[18px] ${pick(other)}`}>다른 날짜 고르기</button>
              {other && (
                <div className="flex flex-col gap-3">
                  <label htmlFor="lv-date" className="text-[18px] font-semibold">날짜</label>
                  <input id="lv-date" name="leave-date" autoComplete="off" type="date" required value={lv.date} min={d.today} onChange={(e) => { const v = e.target.value; setLv({ ...lv, date: v, shift: planOn(v) ?? lv.shift }); }} className="h-14 px-4 border-2 border-line rounded-xl text-[19px] text-ink bg-white" />
                  <div role="group" aria-label="근무" className="grid grid-cols-2 gap-3">
                    {(['주간', '야간'] as const).map((s) => <button type="button" key={s} aria-pressed={lv.shift === s} onClick={() => setLv({ ...lv, shift: s })} className={`h-14 text-[18px] ${pick(lv.shift === s)}`}>{s} 근무</button>)}
                  </div>
                </div>
              )}
            </fieldset>

            <fieldset className="flex flex-col">
              <legend className="text-[20px] font-bold mb-3">무슨 일인가요?</legend>
              <div className="grid grid-cols-2 gap-3">
                {LEAVE_REASONS.map((r, i) => <button type="button" key={r.label} aria-pressed={lv.reason === r.label} onClick={() => setLv({ ...lv, reason: r.label, half: r.half ? lv.half : false })} className={`h-16 text-[19px] ${i === LEAVE_REASONS.length - 1 && LEAVE_REASONS.length % 2 ? 'col-span-2' : ''} ${pick(lv.reason === r.label)}`}>{r.label === '경조사' ? '경조사 (결혼·장례)' : r.label}</button>)}
              </div>
            </fieldset>

            {reason?.half && (
              <fieldset className="flex flex-col">
                <legend className="text-[20px] font-bold mb-3">얼마나 쉬나요?</legend>
                <div className="grid grid-cols-2 gap-3">
                  {([[false, '하루 종일'], [true, '반나절']] as const).map(([h, t]) => <button type="button" key={t} aria-pressed={lv.half === h} onClick={() => setLv({ ...lv, half: h })} className={`h-16 text-[19px] ${pick(lv.half === h)}`}>{t}</button>)}
                </div>
              </fieldset>
            )}

            <div className="flex flex-col gap-2">
              <button type="submit" disabled={!ready || !!busy} aria-describedby="leave-help" className={`h-16 rounded-xl text-[20px] font-bold ${ready ? 'bg-brand text-white active:bg-brand-2' : 'bg-chip text-ink-2'}`}>
                {busy === 'leave' ? '보내는 중…' : ready ? `${md(lv.date)} ${lv.shift} 쉬겠다고 신청하기` : '날짜와 이유를 골라 주세요'}
              </button>
              <p id="leave-help" className="text-[17px] text-ink-2 leading-relaxed">근무 하루 전까지 신청해 주세요. 반장님께도 먼저 말씀해 주세요. 경조사는 근태 점수에 들어가지 않아요.</p>
            </div>
          </form>

          {d.leaves.length > 0 && (
            <section aria-labelledby="my-leave-h">
              <h2 id="my-leave-h" className="text-[22px] font-bold mb-2">내가 낸 신청</h2>
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {d.leaves.map((l) => (
                  <li key={l.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-[19px] font-bold whitespace-nowrap">{fmtShort(l.date)} {l.shift}</span>
                    <Status s={l.status} />
                    <span className="basis-full text-[17px] text-ink-2">{l.kind === '반차' ? '반나절' : l.kind}{l.note ? ` · ${l.note}` : ''}</span>
                    {l.reply && <span className="basis-full text-[17px]">답: {l.reply}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="un-h" className="flex flex-col gap-3">
            <h2 id="un-h" className="text-[22px] font-bold">대체 근무가 어려운 날</h2>
            <p className="text-[17px] text-ink-2 leading-relaxed">병원이나 학원처럼 미리 정해진 날이 있으면 알려 주세요. 승인되면 그날은 대체 근무 부탁이 오지 않고, 다음 달 근무표를 짤 때도 빼 드려요.</p>
            {!unOpen && <button type="button" onClick={() => setUnOpen(true)} className="h-14 rounded-xl border-2 border-line bg-white text-[19px] font-bold">어려운 날 알리기</button>}
            {unOpen && (
              <form onSubmit={submitUnavailable} className="rounded-2xl border border-line bg-white p-4 flex flex-col gap-5">
                <fieldset><legend className="text-[18px] font-bold mb-2">한 번인가요, 매주인가요?</legend>
                  <div className="grid grid-cols-2 gap-3">{(['날짜', '요일'] as const).map((k) => <button type="button" key={k} aria-pressed={un.kind === k} onClick={() => setUn({ ...un, kind: k })} className={`h-14 text-[18px] ${pick(un.kind === k)}`}>{k === '날짜' ? '그날 한 번' : '매주 같은 요일'}</button>)}</div>
                </fieldset>
                {un.kind === '날짜'
                  ? <div className="flex flex-col gap-2"><label htmlFor="un-date" className="text-[18px] font-bold">날짜</label><input id="un-date" name="unavailable-date" autoComplete="off" type="date" required value={un.date} min={d.today} onChange={(e) => setUn({ ...un, date: e.target.value })} className="h-14 px-4 rounded-xl border-2 border-line text-[19px] bg-white" /></div>
                  : <fieldset><legend className="text-[18px] font-bold mb-2">요일</legend>
                      <div className="grid grid-cols-7 gap-1.5">{W.map((w, i) => <button type="button" key={w} aria-pressed={un.weekday === i} onClick={() => setUn({ ...un, weekday: i })} className={`h-14 text-[19px] ${pick(un.weekday === i)}`}>{w}</button>)}</div>
                    </fieldset>}
                <fieldset><legend className="text-[18px] font-bold mb-2">근무</legend>
                  <div className="grid grid-cols-3 gap-2">{([['', '주·야 모두'], ['주간', '주간만'], ['야간', '야간만']] as const).map(([v, t]) => <button type="button" key={v} aria-pressed={un.shift === v} onClick={() => setUn({ ...un, shift: v })} className={`h-14 text-[17px] ${pick(un.shift === v)}`}>{t}</button>)}</div>
                </fieldset>
                <fieldset><legend className="text-[18px] font-bold mb-2">이유</legend>
                  <div className="grid grid-cols-2 gap-3">{['병원', '학원·교육', '가족 일', '기타'].map((t) => <button type="button" key={t} aria-pressed={un.note === t} onClick={() => setUn({ ...un, note: t })} className={`h-14 text-[18px] ${pick(un.note === t)}`}>{t}</button>)}</div>
                </fieldset>
                <button type="submit" disabled={(un.kind === '날짜' && !un.date) || !!busy} className={`h-16 rounded-xl text-[20px] font-bold ${un.kind === '날짜' && !un.date ? 'bg-chip text-ink-2' : 'bg-brand text-white active:bg-brand-2'}`}>{busy === 'unavailable' ? '보내는 중…' : un.kind === '날짜' && !un.date ? '날짜를 골라 주세요' : '알리기'}</button>
                <button type="button" onClick={() => setUnOpen(false)} className="h-12 text-[18px] text-ink-2 underline underline-offset-4">닫기</button>
              </form>
            )}
            {(d.unavailable ?? []).length > 0 && (
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {(d.unavailable ?? []).map((u) => (
                  <li key={`u${u.id}`} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-[19px] font-bold">{u.kind === '날짜' ? fmtShort(u.date!) : `매주 ${W[u.weekday!]}요일`}{u.shift ? ` ${u.shift}` : ''}</span>
                    <Status s={u.status} />
                    {u.note && <span className="basis-full text-[17px] text-ink-2">{u.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'records' && (
        <div className="flex flex-col gap-7">
          <section aria-labelledby="hours-h" className="rounded-2xl bg-white border border-line p-5">
            <h2 id="hours-h" className="text-[18px] font-semibold text-ink-2">이번 주 일한 시간</h2>
            <p className="mt-1 text-[32px] font-extrabold tabular-nums leading-tight">{d.week.hours}시간</p>
            <p className="mt-1 text-[18px]">이번 주 예정까지 합치면 <b className="tabular-nums">{d.week.plannedHours}시간</b></p>
            <p className="text-[17px] text-ink-2">한 주 기준 {d.week.max}시간</p>
          </section>

          <section aria-labelledby="cal-h" className="rounded-2xl border border-line bg-white p-3">
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="지난달" className="h-12 w-12 rounded-xl border-2 border-line text-[22px] text-ink">‹</button>
              <div className="text-center"><h2 id="cal-h" className="text-[21px] font-bold">{y}년 {m}월</h2><p className="text-[16px] text-ink-2">근무 {monthWork.length}일 · 주간 {monthDay} · 야간 {monthNight}</p></div>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="다음달" className="h-12 w-12 rounded-xl border-2 border-line text-[22px] text-ink">›</button>
            </div>
            <div className="grid grid-cols-7 text-center text-[16px] font-semibold text-ink-2 mb-1">{W.map((w, i) => <div key={w} className={i === 0 ? 'text-vac' : i === 6 ? 'text-brand' : ''}>{w}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((c) => {
                const inM = c.startsWith(mon); const a = attBy.get(c); const l = leaveBy.get(c); const worked = workBy.get(c);
                const col = a ? ATT[a.kind] ?? ATT['교육'] : l ? (l.status === '승인' ? ATT[l.kind] ?? ATT['교육'] : WAIT) : null;
                return (
                  <div key={c} title={a ? `${a.kind}${a.note ? ' · ' + a.note : ''}` : l ? `${l.kind} ${l.status}` : worked ? `${worked.shift} · ${worked.factory} ${worked.post}` : undefined}
                    className={`h-14 rounded-lg flex flex-col items-center justify-center ${inM ? '' : 'invisible'} ${c === d.today ? 'ring-2 ring-brand' : ''}`} style={col ? { background: col.bg, color: col.ink } : worked ? { background: '#eef2f8' } : undefined}>
                    <span className="text-[17px] font-semibold leading-tight">{+c.slice(8, 10)}</span>
                    {col ? <span className="text-[12px] font-bold leading-tight">{a ? a.kind : l!.status === '승인' ? l!.kind : '신청'}</span> : worked && <span className="text-[12px] text-ink-2 leading-tight">{worked.shift === '주간' ? '주간' : '야간'}</span>}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[15px] text-ink-2">
              <span className="inline-flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded" style={{ background: '#eef2f8', border: '1px solid #dfe3ea' }} />근무</span>
              {Object.entries(ATT).filter(([k]) => ['결근', '지각', '연차', '병가'].includes(k)).map(([k, c]) => <span key={k} className="inline-flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded" style={{ background: c.ink }} />{k}</span>)}
              <span className="inline-flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded" style={{ background: WAIT.ink }} />신청 중</span>
            </div>
          </section>

          <section aria-labelledby="rec-h" className="flex flex-col gap-3">
            <h2 id="rec-h" className="sr-only">더 보기</h2>
            <button type="button" aria-expanded={recOpen} aria-controls="rec-body" onClick={() => setRecOpen((v) => !v)} className="w-full min-h-16 px-5 rounded-2xl border-2 border-line bg-white flex items-center justify-between gap-3 text-left active:bg-ground">
              <span><span className="block text-[20px] font-bold">최근 두 달 근태</span><span className="block text-[16px] text-ink-2">{recentAtt.length === 0 ? '결근·지각 기록 없음' : `기록 ${recentAtt.length}건`}</span></span>
              <span aria-hidden className="text-[18px] font-semibold text-brand whitespace-nowrap">{recOpen ? '접기 ▲' : '보기 ▼'}</span>
            </button>
            {recOpen && <div id="rec-body">
            {recentAtt.length === 0 ? <p className="text-[18px] text-ink-2">결근·지각 같은 기록이 없어요.</p> : (
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {recentAtt.map((a, i) => { const c = ATT[a.kind] ?? ATT['교육']; return (
                  <li key={i} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-[19px] font-bold whitespace-nowrap">{fmtShort(a.date)} {a.shift}</span>
                    <span className="inline-flex items-center h-8 px-3 rounded-full text-[16px] font-bold" style={{ color: c.ink, background: c.bg }}>{a.kind}</span>
                    {a.note && a.note !== '체험용 예시' && <span className="basis-full text-[17px] text-ink-2">{a.note}</span>}
                  </li>
                ); })}
              </ul>
            )}
            <p className="mt-2 text-[17px] text-ink-2">기록이 다르면 담당자에게 말씀해 주세요.</p>
            </div>}

          {months.length > 0 && (<>
            <button type="button" aria-expanded={hrsOpen} aria-controls="mh-body" onClick={() => setHrsOpen((v) => !v)} className="w-full min-h-16 px-5 rounded-2xl border-2 border-line bg-white flex items-center justify-between gap-3 text-left active:bg-ground">
              <span><span id="mh-h" className="block text-[20px] font-bold">달별 근무 시간</span><span className="block text-[16px] text-ink-2">{months.length}달 기록</span></span>
              <span aria-hidden className="text-[18px] font-semibold text-brand whitespace-nowrap">{hrsOpen ? '접기 ▲' : '보기 ▼'}</span>
            </button>
            {hrsOpen && <div id="mh-body">
              <p className="text-[16px] text-ink-2 mb-2">한 번 근무를 {sh}시간으로 셌어요. 달을 누르면 위 달력이 그 달로 바뀝니다.</p>
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {months.map(([k, v]) => (
                  <li key={k}>
                    <button type="button" onClick={() => { setMonth(k); toTop(); }} className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-ground">
                      <span><span className="block text-[19px] font-bold">{+k.slice(0, 4)}년 {+k.slice(5, 7)}월</span><span className="block text-[16px] text-ink-2">주간 {v.day}번 · 야간 {v.night}번</span></span>
                      <span className="text-[21px] font-bold tabular-nums">{(v.day + v.night) * sh}시간</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>}
          </>)}
          </section>
        </div>
      )}

      {tab === 'inbox' && (
        <div className="flex flex-col gap-4">
          <h2 className="text-[24px] font-bold">알림</h2>
          {d.messages.length === 0 && <p className="text-[18px] text-ink-2 py-6 text-center">받은 알림이 없어요.</p>}
          {d.messages.map((msg) => {
            const isNew = !msg.read_at && msg.kind !== '요청';
            return (
              <div key={msg.id} className={`rounded-2xl bg-white p-4 flex flex-col gap-3 ${isNew ? 'border-[3px] border-brand' : 'border border-line'}`}>
                <p className="text-[19px] leading-relaxed break-keep">{msg.body}</p>
                <p className="text-[16px] text-ink-2">{+msg.sent_at.slice(5, 7)}월 {+msg.sent_at.slice(8, 10)}일 {msg.sent_at.slice(11, 16)}{msg.read_at ? ' · 확인함' : ''}</p>
                {isNew && <button type="button" disabled={!!busy} onClick={() => read(msg.id)} className="h-14 rounded-xl bg-brand text-white text-[19px] font-bold active:bg-brand-2">확인했어요</button>}
                {msg.kind === '요청' && msg.link && d.openRequests.some((r) => msg.link!.endsWith(r.token)) && <button type="button" onClick={() => go('work')} className="h-14 rounded-xl border-2 border-wait text-[19px] font-bold" style={{ color: WAIT.ink }}>부탁에 답하기</button>}
              </div>
            );
          })}
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-line pb-[env(safe-area-inset-bottom)]" aria-label="근무자 메뉴">
        <div className="mx-auto max-w-md grid grid-cols-4">
          {tabs.map((t) => (
            <button key={t.k} type="button" onClick={() => go(t.k)} aria-current={tab === t.k ? 'page' : undefined} className={`relative h-[68px] text-[17px] font-bold flex flex-col items-center justify-center ${tab === t.k ? 'text-brand-2' : 'text-ink-2'}`}>
              <i className={`absolute top-0 left-3 right-3 h-1 rounded-b ${tab === t.k ? 'bg-brand' : 'bg-transparent'}`} />
              <span className="inline-flex items-center gap-1 whitespace-nowrap">{t.label}{t.badge ? <><span aria-hidden className="min-w-6 h-6 px-1.5 rounded-full bg-vac text-white text-[14px] leading-6 text-center">{t.badge}</span><span className="sr-only">, {t.badge}건</span></> : null}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
