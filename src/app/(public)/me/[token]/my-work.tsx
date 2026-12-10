'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addDays } from '@/lib/shift';
import { LEAVE_REASONS } from '@/lib/rules';
import { dayLong, dayShort, md as mdL, trBody, trFactory, trServer, weekday } from '@/lib/i18n';
import { useLang } from '@/lib/use-lang';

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
  schedule?: { date: string; plan: '주간' | '야간' | '휴무' | null; factory?: string | null }[];
  homeFactory?: string;
  error?: string;
};
/** 아래 메뉴 4개. 「오늘」은 폰 한 장에 오늘 근무와 신청 단추만, 앞으로 2주와 근태 기록은 「근무표」에 따로 둔다.
 *  대체 근무 요청은 따로 메뉴를 두지 않고 「오늘」 맨 위에 바로 띄운다. */
type Tab = 'work' | 'schedule' | 'leave' | 'inbox';
const isTab = (v: unknown): v is Tab => v === 'work' || v === 'schedule' || v === 'leave' || v === 'inbox';
const WD7 = [0, 1, 2, 3, 4, 5, 6];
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
const wdOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
const STATUS: Record<string, { label: string; ink: string; bg: string }> = {
  승인: { label: '승인됨', ink: '#1d7a55', bg: '#e1f4ec' }, 거절: { label: '안 됨', ink: '#b42d23', bg: '#fdecec' }, 신청: { label: '기다리는 중', ink: WAIT.ink, bg: WAIT.bg },
};
const Status = ({ s, t }: { s: string; t: (k: string) => string }): React.ReactElement => { const c = STATUS[s] ?? STATUS['신청']; return <span className="shrink-0 inline-flex items-center h-8 px-3 rounded-full text-[16px] font-bold" style={{ color: c.ink, background: c.bg }}>{t(c.label)}</span>; };
/** 고르는 단추 하나. 고르면 파란 테두리와 연한 파랑 바탕 */
const pick = (on: boolean): string => `rounded-xl border-2 font-bold transition-colors ${on ? 'border-brand bg-brand-soft text-brand-2' : 'border-line bg-white text-ink active:bg-ground'}`;
/** 맨 위로. 움직임 줄이기를 켠 휴대폰에서는 미끄러지지 않고 바로 간다. */
/** 아래 메뉴 그림. 글을 잘 못 읽어도(외국인 근무자 포함) 그림으로 메뉴를 찾는다. */
const svg = (d: React.ReactNode): React.ReactElement => <svg aria-hidden viewBox="0 0 24 24" className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const ICON: Record<Tab, React.ReactElement> = {
  work: svg(<><path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z" /></>),
  schedule: svg(<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  leave: svg(<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M9.5 13.5l5 4M14.5 13.5l-5 4" /></>),
  inbox: svg(<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>),
};
/** 다음 질문이 화면 아래에 숨어 있으면 보이게 끌어올린다. 고른 뒤 어디를 봐야 할지 헤매지 않게. */
const showNext = (el: HTMLElement | null): void => {
  if (!el || typeof window === 'undefined') return;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }));
};
const toTop = (): void => { if (typeof window === 'undefined') return; const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); };

/** 근무자 화면. 개인 링크(token)로 열거나, 근무자 로그인 뒤 /me 로 연다.
 *  이용자 나이가 많은 편이라 글자를 크게, 한 화면에 한 가지 일만, 숨은 동작(줄을 눌러야 열리는 것) 없이 단추로 보이게 만든다. */
export function MyWork({ token }: { token?: string }): React.ReactElement {
  const { lang, t } = useLang();
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('work');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [unOpen, setUnOpen] = useState(false);
  const [recOpen, setRecOpen] = useState(false);
  const [other, setOther] = useState(false);
  /** 보내는 중인 일. 나이 드신 분들이 단추를 두 번 누르는 일이 잦아 같은 신청이 두 번 가지 않게 막는다. */
  const [busy, setBusy] = useState<string | null>(null);
  const reasonRef = useRef<HTMLFieldSetElement>(null); const halfRef = useRef<HTMLFieldSetElement>(null); const sendRef = useRef<HTMLDivElement>(null);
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
    const back = (e: PopStateEvent): void => { const v = (e.state as { mwTab?: unknown } | null)?.mwTab; setTab(isTab(v) ? v : 'work'); setNote(null); };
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
    setDeclining(null); say(r.ok, trServer(lang, j.message ?? j.error ?? '처리했습니다')); await load();
  });
  function submitLeave(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    return once('leave', async () => {
      const rs = LEAVE_REASONS.find((x) => x.label === lv.reason); if (!rs || !lv.date) return;
      const r = await post({ action: 'leave', date: lv.date, shift: lv.shift, kind: rs.half && lv.half ? '반차' : rs.kind, note: rs.label });
      say(r.ok, trServer(lang, r.message ?? r.error ?? '처리했습니다'));
      if (r.ok) { setLv({ date: '', shift: '주간', reason: '', half: false }); setOther(false); await load(); }
    });
  }
  function submitUnavailable(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    return once('unavailable', async () => {
      const r = await post({ action: 'unavailable', ukind: un.kind, date: un.kind === '날짜' ? un.date : null, weekday: un.kind === '요일' ? un.weekday : null, ushift: un.shift || null, note: un.note || null });
      say(r.ok, trServer(lang, r.message ?? r.error ?? '처리했습니다'));
      if (r.ok) { setUnOpen(false); setUn({ kind: '날짜', date: '', weekday: 1, shift: '', note: '' }); await load(); }
    });
  }
  if (!d) return <p className="text-[18px] text-ink-2">{t('불러오는 중…')}</p>;
  if (d.error) return <div className="flex flex-col gap-4"><p className="text-[19px] text-ink">{trServer(lang, d.error)}</p><a href="/login?who=worker" className="h-16 inline-flex items-center justify-center rounded-xl bg-brand text-white text-[20px] font-bold">{t('근무자 로그인')}</a></div>;
  const unread = d.messages.filter((m) => !m.read_at && m.kind !== '요청');
  const pendingLeaves = d.leaves.filter((l) => l.status === '신청').length;
  const tabs: { k: Tab; label: string; badge?: number; icon: React.ReactElement }[] = [
    { k: 'work', label: t('tab.work'), badge: d.openRequests.length, icon: ICON.work }, { k: 'schedule', label: t('tab.schedule'), icon: ICON.schedule }, { k: 'leave', label: t('tab.leave'), badge: pendingLeaves, icon: ICON.leave }, { k: 'inbox', label: t('tab.inbox'), badge: unread.length, icon: ICON.inbox },
  ];
  const attBy = new Map(d.attendance.map((a) => [a.date, a]));
  const recentAtt = d.attendance.filter((a) => a.date >= addDays(d.today, -62));
  const leaveBy = new Map(d.leaves.filter((l) => l.status !== '거절').map((l) => [l.date, l]));
  // 2주 근무표: 조 달력 → 표 배치 → 휴가 신청 → 근태 기록 순으로 덮어쓴다
  const planBy = new Map((d.schedule ?? []).map((x) => [x.date, x.plan]));
  const crewFacBy = new Map((d.schedule ?? []).map((x) => [x.date, x.factory ?? null]));
  const asgBy = new Map<string, Data['assignments']>(); for (const a of d.assignments) asgBy.set(a.date, [...(asgBy.get(a.date) ?? []), a]);
  const home = trFactory(lang, d.homeFactory ?? '');
  const md = (date: string): string => mdL(lang, date);
  const wdName = (i: number): string => lang === 'ko' ? weekday('ko', i, true) : weekday(lang, i);
  // 승인된 「대체 근무가 어려운 날」: 그날 쉬는 날이면 부탁이 오지 않는다고 적어 준다
  const noRules = (d.unavailable ?? []).filter((u) => u.status === '승인');
  const noAsk = (date: string): string => {
    const hit = noRules.filter((u) => u.kind === '날짜' ? u.date === date : u.weekday === wdOf(date));
    if (!hit.length) return '';
    const shifts = new Set(hit.map((u) => u.shift));
    return shifts.has(null) || (shifts.has('주간') && shifts.has('야간')) ? t('대체 근무 부탁이 오지 않아요') : t(`${[...shifts][0]} 대체 부탁은 오지 않아요`);
  };
  const dayView = (date: string): DayView => {
    const plan = planBy.get(date) ?? null; const as = asgBy.get(date) ?? []; const at = attBy.get(date); const lvx = leaveBy.get(date);
    const future = date >= d.today;
    const base = { date, product: null, lineTbd: false, canLeave: false, shift: null };
    if (at) return { ...base, mark: t(at.kind), tone: 'att', att: at.kind, big: t(at.kind), place: t(`${at.shift} 근무 날`), note: at.note && at.note !== '체험용 예시' ? at.note : '' };
    if (lvx) {
      const ok = lvx.status === '승인';
      return { ...base, mark: ok ? t(lvx.kind) : t('신청 중'), tone: ok ? 'att' : 'wait', att: ok ? lvx.kind : undefined, big: ok ? t('{kind} · 쉬는 날', { kind: t(lvx.kind) }) : t('휴무 신청 중'), place: ok ? t(`${lvx.shift} 근무 대신 쉼`) : t('승인을 기다리고 있어요'), note: lvx.note ? t(lvx.note) : '' };
    }
    if (as.length) {
      const a = as[0]; const s = a.shift as Shift2;
      return { ...base, mark: t(s), tone: s === '주간' ? 'day' : 'night', big: t(`${s} 근무`), place: `${trFactory(lang, a.factory)} ${a.post}`, note: plan === '휴무' ? t('대체 근무') : d.homeFactory && a.factory !== d.homeFactory ? t('다른 공장 지원') : '', product: a.product, shift: s, canLeave: future };
    }
    if (plan === '주간' || plan === '야간') { const cf = crewFacBy.get(date); const other = !!cf && !!d.homeFactory && !d.homeFactory.startsWith(cf); return { ...base, mark: t(plan), tone: plan === '주간' ? 'day' : 'night', big: t(`${plan} 근무`), place: cf ? trFactory(lang, cf) : home || t('소속 공장'), note: other ? t('다른 공장 지원') : '', lineTbd: true, shift: plan, canLeave: future }; }
    if (plan === '휴무') return { ...base, mark: t('휴무'), tone: 'off', big: t('쉬는 날'), place: '', note: noAsk(date) };
    return { ...base, mark: '—', tone: 'off', big: t('근무 없음'), place: '', note: t('배치되면 알림이 와요') };
  };
  // 오늘은 위 큰 카드에, 내일부터 2주는 목록에 (뒤 일주일은 접어 둔다)
  const todayV = dayView(d.today); const tomorrow = addDays(d.today, 1); const tomorrowV = dayView(tomorrow);
  const ahead = Array.from({ length: 14 }, (_, i) => dayView(addDays(d.today, i + 1)));
  const leaveDays = [todayV, ...ahead].filter((v) => v.canLeave);
  const reason = LEAVE_REASONS.find((r) => r.label === lv.reason);
  const ready = !!lv.date && !!lv.reason;
  const planOn = (date: string): Shift2 | null => dayView(date).shift;
  const go = (t: Tab): void => {
    if (t !== tab) window.history.pushState({ ...(window.history.state ?? {}), mwTab: t }, '');
    setTab(t); setNote(null); window.scrollTo({ top: 0 });
  };
  const tt = toneOf(todayV);
  const dark = todayV.tone === 'night';

  const weekList = (label: string, days: DayView[]): React.ReactElement => (
    <section aria-label={label}>
      <h2 className="text-[22px] font-bold mb-2">{label}</h2>
      <ol className="rounded-2xl bg-white border border-line divide-y divide-line-2 overflow-hidden">
        {days.map((v) => {
          const wd = wdOf(v.date); const c = toneOf(v);
          // 오른쪽에는 칸에 없는 말만: 근무 날은 시작 시간과 (정해졌으면) 라인, 쉬는 날은 알릴 것이 있을 때만
          const main = v.shift ? t(FROM[v.shift]) : v.tone === 'off' ? v.note : v.place;
          const sub = v.shift ? [v.lineTbd ? '' : v.place, v.note].filter(Boolean).join(' · ') : v.tone === 'off' ? '' : v.note;
          return (
            <li key={v.date} className="min-h-[72px] px-4 py-3 flex items-center gap-3">
              <span className="w-[68px] shrink-0 whitespace-nowrap">
                <span className={`block text-[20px] font-bold leading-tight ${wd === 0 ? 'text-vac' : wd === 6 ? 'text-brand' : ''}`}>{wdName(wd)}</span>
                <span className="block text-[16px] text-ink-2 tabular-nums">{v.date === tomorrow ? t('내일') : md(v.date)}</span>
              </span>
              <span className={`min-w-[80px] max-w-[132px] px-2 min-h-11 py-1 shrink-0 rounded-lg inline-flex items-center justify-center text-center text-[18px] font-bold leading-tight ${c.className}`} style={c.style}>{v.mark}</span>
              <span className="flex-1 min-w-0">
                {main && <span className="block text-[18px] font-semibold leading-snug break-keep">{main.replace(/-/g, '\u2011')}</span>}
                {sub && <span className="block text-[16px] text-ink-2 leading-snug break-keep">{sub.replace(/-/g, '\u2011')}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );

  return (
    <div className="flex flex-col gap-6 pb-28 text-[18px]">
      <header>
        <h1 className="text-[28px] font-bold leading-tight break-keep">{t('{name}님', { name: d.person.name })}</h1>
      </header>
      <div role="status" aria-live="polite" className={note ? `rounded-xl px-4 py-4 text-[19px] font-bold ${note.ok ? 'bg-ok-bg text-[#1d7a55]' : 'bg-vac-bg text-[#b42d23]'}` : 'sr-only'}>{note?.text}</div>

      {tab === 'work' && (
        <div className="flex flex-col gap-7">
          {d.openRequests.map((r) => (
            <section key={r.token} aria-label={t('대체 근무 부탁')} className="rounded-2xl border-[3px] border-wait bg-white p-5 flex flex-col gap-4">
              <p className="text-[20px] font-bold" style={{ color: WAIT.ink }}>{t('대체 근무를 부탁드려요')}</p>
              <div>
                <p className="text-[26px] font-bold leading-tight">{dayLong(lang, r.date)} · {t(r.shift)}</p>
                <p className="mt-1 text-[19px]">{t(HOURS[r.shift as Shift2])}</p>
                <p className="text-[19px]">{trFactory(lang, r.factory)} {r.post}{r.product ? ` · ${r.product}` : ''}</p>
              </div>
              {declining === r.token ? (
                <div role="group" aria-label={t('거절 확인')} className="rounded-xl bg-ground p-4 flex flex-col gap-3">
                  <p className="text-[19px] font-bold">{t('이번 부탁을 거절할까요?')}</p>
                  <button type="button" disabled={!!busy} onClick={() => respond(r.token, 'decline')} className="h-14 rounded-xl bg-ink text-white text-[19px] font-bold active:opacity-80">{busy === `decline${r.token}` ? t('보내는 중…') : t('네, 이번엔 어려워요')}</button>
                  <button type="button" onClick={() => setDeclining(null)} className="h-14 rounded-xl border-2 border-line bg-white text-[19px] font-bold active:bg-ground">{t('돌아가기')}</button>
                </div>
              ) : (
                <>
                  <button type="button" disabled={!!busy} onClick={() => respond(r.token, 'accept')} className="h-16 rounded-xl bg-ok text-white text-[21px] font-bold active:opacity-80">{busy === `accept${r.token}` ? t('보내는 중…') : t('네, 할게요')}</button>
                  <button type="button" disabled={!!busy} onClick={() => setDeclining(r.token)} className="h-14 rounded-xl border-2 border-line bg-white text-[19px] font-bold text-ink active:bg-ground">{t('이번엔 어려워요')}</button>
                </>
              )}
              {r.expires_at && <p className="text-[16px] text-ink-2">{t('{time}까지 답이 없으면 다른 분께 넘어가요.', { time: r.expires_at.slice(11, 16) })}</p>}
            </section>
          ))}

          <section aria-labelledby="today-h" className={`rounded-2xl p-5 ${tt.className}`} style={tt.style}>
            <h2 id="today-h" className={`text-[18px] font-semibold ${dark ? 'text-white/80' : ''}`}>{t('오늘')} · {dayLong(lang, d.today)}</h2>
            <p className="mt-1 text-[32px] font-extrabold leading-tight">{todayV.big}</p>
            {todayV.shift && <p className="mt-1 text-[20px] font-semibold">{t(HOURS[todayV.shift])}</p>}
            {todayV.place && <p className="mt-2 text-[20px]">{todayV.place}{todayV.note ? ` · ${todayV.note}` : ''}</p>}
            {todayV.product && <p className="text-[18px]">{t('제품 {p}', { p: todayV.product })}</p>}
            <p className={`mt-4 pt-4 border-t text-[20px] ${dark ? 'border-white/25' : 'border-black/10'}`}>
              <span className={dark ? 'text-white/80' : 'text-ink-2'}>{t('내일')}</span> <b>{tomorrowV.big}</b>{tomorrowV.shift ? <span> · {t(FROM[tomorrowV.shift])}</span> : null}
            </p>
          </section>

          <button type="button" onClick={() => go('leave')} className="h-16 -mt-3 rounded-xl bg-brand text-white text-[20px] font-bold active:bg-brand-2">{t('쉬는 날 신청하기')}</button>

          {unread.length > 0 && (
            <button type="button" onClick={() => go('inbox')} className="h-16 px-5 rounded-xl border-2 border-brand bg-white text-left flex items-center justify-between text-[19px] font-bold text-brand-2">
              <span>{t('새 알림 {n}개', { n: unread.length })}</span><span aria-hidden>{t('보기 ›')}</span>
            </button>
          )}

          <button type="button" onClick={() => go('schedule')} className="h-16 px-5 rounded-xl border-2 border-line bg-white flex items-center justify-between gap-3 text-left text-[19px] font-bold text-ink active:bg-ground">
            <span>{t('앞으로 2주 근무 보기')}</span><span aria-hidden className="text-brand">›</span>
          </button>
        </div>
      )}

      {tab === 'schedule' && (
        <div className="flex flex-col gap-7">
          {weekList(t('앞으로 일주일'), ahead.slice(0, 7))}
          {weekList(t('그다음 일주일'), ahead.slice(7))}

          <section aria-labelledby="rec-h" className="flex flex-col gap-3">
            <button type="button" aria-expanded={recOpen} aria-controls="rec-body" onClick={() => setRecOpen((v) => !v)} className="w-full min-h-16 px-5 py-2 rounded-2xl border-2 border-line bg-white flex items-center justify-between gap-3 text-left active:bg-ground">
              <span><span id="rec-h" className="block text-[20px] font-bold">{t('최근 두 달 근태')}</span><span className="block text-[16px] text-ink-2">{recentAtt.length === 0 ? t('결근·지각 기록 없음') : t('기록 {n}건', { n: recentAtt.length })}</span></span>
              <span aria-hidden className="text-[18px] font-semibold text-brand whitespace-nowrap">{recOpen ? t('접기 ▲') : t('보기 ▼')}</span>
            </button>
            {recOpen && <div id="rec-body">
              {recentAtt.length > 0 && (
                <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                  {recentAtt.map((a, i) => { const c = ATT[a.kind] ?? ATT['교육']; return (
                    <li key={i} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-[19px] font-bold whitespace-nowrap">{dayShort(lang, a.date)} {t(a.shift)}</span>
                      <span className="inline-flex items-center h-8 px-3 rounded-full text-[16px] font-bold" style={{ color: c.ink, background: c.bg }}>{t(a.kind)}</span>
                      {a.note && a.note !== '체험용 예시' && <span className="basis-full text-[17px] text-ink-2">{a.note}</span>}
                    </li>
                  ); })}
                </ul>
              )}
              <p className="mt-2 text-[17px] text-ink-2">{t('기록이 다르면 담당자에게 말씀해 주세요.')}</p>
            </div>}
          </section>
        </div>
      )}

      {tab === 'leave' && (
        <div className="flex flex-col gap-7">
          <form onSubmit={submitLeave} aria-labelledby="leave-h" className="flex flex-col gap-6">
            <h2 id="leave-h" className="text-[24px] font-bold">{t('쉬는 날 신청')}</h2>
            <fieldset className="flex flex-col gap-3">
              <legend className="text-[20px] font-bold mb-3">{t('언제 쉬나요?')}</legend>
              {leaveDays.length === 0 && <p className="text-[18px] text-ink-2">{t('앞으로 2주 안에는 근무 날이 없어요.')}</p>}
              <div className="grid grid-cols-2 gap-3">
                {leaveDays.map((v) => {
                  const on = !other && lv.date === v.date;
                  return (
                    <button type="button" key={v.date} aria-pressed={on} onClick={() => { setOther(false); setLv({ ...lv, date: v.date, shift: v.shift ?? '주간' }); showNext(reasonRef.current); }} className={`min-h-[72px] px-3 py-2 text-left ${pick(on)}`}>
                      <span className="block text-[20px] leading-tight">{lang === 'ko' ? `${md(v.date)} ${wdName(wdOf(v.date))}` : `${wdName(wdOf(v.date))} ${md(v.date)}`}</span>
                      <span className="block text-[17px] font-semibold">{v.shift ? t(`${v.shift} 근무`) : v.mark}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" aria-pressed={other} onClick={() => { setOther(true); setLv({ ...lv, date: '' }); }} className={`h-14 text-[18px] ${pick(other)}`}>{t('다른 날짜 고르기')}</button>
              {other && (
                <div className="flex flex-col gap-3">
                  <label htmlFor="lv-date" className="text-[18px] font-semibold">{t('날짜')}</label>
                  <input id="lv-date" name="leave-date" autoComplete="off" type="date" required value={lv.date} min={d.today} onChange={(e) => { const v = e.target.value; setLv({ ...lv, date: v, shift: planOn(v) ?? lv.shift }); }} className="h-14 px-4 border-2 border-line rounded-xl text-[19px] text-ink bg-white" />
                  <div role="group" aria-label={t('근무')} className="grid grid-cols-2 gap-3">
                    {(['주간', '야간'] as const).map((s) => <button type="button" key={s} aria-pressed={lv.shift === s} onClick={() => setLv({ ...lv, shift: s })} className={`h-14 text-[18px] ${pick(lv.shift === s)}`}>{t(`${s} 근무`)}</button>)}
                  </div>
                </div>
              )}
            </fieldset>

            <fieldset ref={reasonRef} className="flex flex-col scroll-mb-28">
              <legend className="text-[20px] font-bold mb-3">{t('무슨 일인가요?')}</legend>
              <div className="grid grid-cols-2 gap-3">
                {LEAVE_REASONS.map((r, i) => <button type="button" key={r.label} aria-pressed={lv.reason === r.label} onClick={() => { setLv({ ...lv, reason: r.label, half: r.half ? lv.half : false }); setTimeout(() => showNext(r.half ? halfRef.current : sendRef.current), 0); }} className={`h-16 text-[19px] ${i === LEAVE_REASONS.length - 1 && LEAVE_REASONS.length % 2 ? 'col-span-2' : ''} ${pick(lv.reason === r.label)}`}>{r.label === '경조사' ? t('경조사 (결혼·장례)') : t(r.label)}</button>)}
              </div>
            </fieldset>

            {reason?.half && (
              <fieldset ref={halfRef} className="flex flex-col scroll-mb-28">
                <legend className="text-[20px] font-bold mb-3">{t('얼마나 쉬나요?')}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {([[false, '하루 종일'], [true, '반나절']] as const).map(([h, label]) => <button type="button" key={label} aria-pressed={lv.half === h} onClick={() => { setLv({ ...lv, half: h }); showNext(sendRef.current); }} className={`h-16 text-[19px] ${pick(lv.half === h)}`}>{t(label)}</button>)}
                </div>
              </fieldset>
            )}

            <div ref={sendRef} className="flex flex-col gap-2 scroll-mb-28">
              <button type="submit" disabled={!ready || !!busy} aria-describedby="leave-help" className={`h-16 rounded-xl text-[20px] font-bold ${ready ? 'bg-brand text-white active:bg-brand-2' : 'bg-chip text-ink-2'}`}>
                {busy === 'leave' ? t('보내는 중…') : ready ? t('{date} {shift} 쉬겠다고 신청하기', { date: md(lv.date), shift: lang === 'ko' ? lv.shift : t(`${lv.shift} 근무`) }) : t('날짜와 이유를 골라 주세요')}
              </button>
              <p id="leave-help" className="text-[17px] text-ink-2 leading-relaxed">{t('근무 하루 전까지, 반장님께 먼저 말씀드리고 신청해 주세요.')}</p>
            </div>
          </form>

          {d.leaves.length > 0 && (
            <section aria-labelledby="my-leave-h">
              <h2 id="my-leave-h" className="text-[22px] font-bold mb-2">{t('내가 낸 신청')}</h2>
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {d.leaves.map((l) => (
                  <li key={l.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-[19px] font-bold whitespace-nowrap">{dayShort(lang, l.date)} {t(l.shift)}</span>
                    <Status s={l.status} t={t} />
                    <span className="basis-full text-[17px] text-ink-2">{l.kind === '반차' ? t('반나절') : t(l.kind)}{l.note ? ` · ${t(l.note)}` : ''}</span>
                    {l.reply && <span className="basis-full text-[17px]">{t('답: {r}', { r: l.reply })}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 자주 쓰지 않는 일이라 맨 아래 작은 글씨로 둔다. 누르면 설명과 함께 펼친다. */}
          <section aria-label={t('대체 근무가 어려운 날')} className="flex flex-col gap-3">
            {!unOpen && <button type="button" onClick={() => setUnOpen(true)} className="self-start min-h-12 text-[18px] font-semibold text-ink-2 underline underline-offset-4 text-left">{t('대체 근무가 어려운 날 알리기')}</button>}
            {unOpen && (
              <form onSubmit={submitUnavailable} className="rounded-2xl border border-line bg-white p-4 flex flex-col gap-5">
                <div>
                  <h2 className="text-[22px] font-bold">{t('대체 근무가 어려운 날')}</h2>
                  <p className="mt-1 text-[17px] text-ink-2 leading-relaxed">{t('병원이나 학원처럼 미리 정해진 날이 있으면 알려 주세요. 승인되면 그날은 대체 근무 부탁이 오지 않고, 다음 달 근무표를 짤 때도 빼 드려요.')}</p>
                </div>
                <fieldset><legend className="text-[18px] font-bold mb-2">{t('한 번인가요, 매주인가요?')}</legend>
                  <div className="grid grid-cols-2 gap-3">{(['날짜', '요일'] as const).map((k) => <button type="button" key={k} aria-pressed={un.kind === k} onClick={() => setUn({ ...un, kind: k })} className={`h-14 text-[18px] ${pick(un.kind === k)}`}>{k === '날짜' ? t('그날 한 번') : t('매주 같은 요일')}</button>)}</div>
                </fieldset>
                {un.kind === '날짜'
                  ? <div className="flex flex-col gap-2"><label htmlFor="un-date" className="text-[18px] font-bold">{t('날짜')}</label><input id="un-date" name="unavailable-date" autoComplete="off" type="date" required value={un.date} min={d.today} onChange={(e) => setUn({ ...un, date: e.target.value })} className="h-14 px-4 rounded-xl border-2 border-line text-[19px] bg-white" /></div>
                  : <fieldset><legend className="text-[18px] font-bold mb-2">{t('요일')}</legend>
                      <div className="grid grid-cols-7 gap-1.5">{WD7.map((i) => <button type="button" key={i} aria-pressed={un.weekday === i} aria-label={weekday(lang, i, true)} onClick={() => setUn({ ...un, weekday: i })} className={`h-14 px-0 ${lang === 'ko' ? 'text-[19px]' : 'text-[14px]'} ${pick(un.weekday === i)}`}>{weekday(lang, i)}</button>)}</div>
                    </fieldset>}
                <fieldset><legend className="text-[18px] font-bold mb-2">{t('근무')}</legend>
                  <div className="grid grid-cols-3 gap-2">{([['', '주·야 모두'], ['주간', '주간만'], ['야간', '야간만']] as const).map(([v, label]) => <button type="button" key={v} aria-pressed={un.shift === v} onClick={() => setUn({ ...un, shift: v })} className={`h-14 text-[17px] ${pick(un.shift === v)}`}>{t(label)}</button>)}</div>
                </fieldset>
                <fieldset><legend className="text-[18px] font-bold mb-2">{t('이유')}</legend>
                  <div className="grid grid-cols-2 gap-3">{['병원', '학원·교육', '가족 일', '기타'].map((k) => <button type="button" key={k} aria-pressed={un.note === k} onClick={() => setUn({ ...un, note: k })} className={`h-14 text-[18px] ${pick(un.note === k)}`}>{t(k)}</button>)}</div>
                </fieldset>
                <button type="submit" disabled={(un.kind === '날짜' && !un.date) || !!busy} className={`h-16 rounded-xl text-[20px] font-bold ${un.kind === '날짜' && !un.date ? 'bg-chip text-ink-2' : 'bg-brand text-white active:bg-brand-2'}`}>{busy === 'unavailable' ? t('보내는 중…') : un.kind === '날짜' && !un.date ? t('날짜를 골라 주세요') : t('알리기')}</button>
                <button type="button" onClick={() => setUnOpen(false)} className="h-12 text-[18px] text-ink-2 underline underline-offset-4">{t('닫기')}</button>
              </form>
            )}
            {(d.unavailable ?? []).length > 0 && (
              <ul className="rounded-2xl border border-line bg-white divide-y divide-line-2">
                {(d.unavailable ?? []).map((u) => (
                  <li key={`u${u.id}`} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-[19px] font-bold">{u.kind === '날짜' ? dayShort(lang, u.date!) : t('매주 {wd}', { wd: weekday(lang, u.weekday!, true) })}{u.shift ? ` ${t(u.shift)}` : ''}</span>
                    <Status s={u.status} t={t} />
                    {u.note && <span className="basis-full text-[17px] text-ink-2">{t(u.note)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'inbox' && (
        <div className="flex flex-col gap-4">
          <h2 className="text-[24px] font-bold">{t('tab.inbox')}</h2>
          {d.messages.length === 0 && <p className="text-[18px] text-ink-2 py-6 text-center">{t('받은 알림이 없어요.')}</p>}
          {d.messages.map((msg) => {
            const isNew = !msg.read_at && msg.kind !== '요청';
            return (
              <div key={msg.id} className={`rounded-2xl bg-white p-4 flex flex-col gap-3 ${isNew ? 'border-[3px] border-brand' : 'border border-line'}`}>
                <p className="text-[19px] leading-relaxed break-keep">{trBody(lang, msg.body)}</p>
                <p className="text-[16px] text-ink-2">{lang === 'ko' ? `${+msg.sent_at.slice(5, 7)}월 ${+msg.sent_at.slice(8, 10)}일` : md(msg.sent_at.slice(0, 10))} {msg.sent_at.slice(11, 16)}{msg.read_at ? t(' · 확인함') : ''}</p>
                {isNew && <button type="button" disabled={!!busy} onClick={() => read(msg.id)} className="h-14 rounded-xl bg-brand text-white text-[19px] font-bold active:bg-brand-2">{t('확인했어요')}</button>}
                {msg.kind === '요청' && msg.link && d.openRequests.some((r) => msg.link!.endsWith(r.token)) && <button type="button" onClick={() => go('work')} className="h-14 rounded-xl border-2 border-wait text-[19px] font-bold" style={{ color: WAIT.ink }}>{t('부탁에 답하기')}</button>}
              </div>
            );
          })}
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-line pb-[env(safe-area-inset-bottom)]" aria-label={t('근무자 메뉴')}>
        <div className="mx-auto max-w-md grid grid-cols-4">
          {tabs.map((tb) => (
            <button key={tb.k} type="button" onClick={() => go(tb.k)} aria-current={tab === tb.k ? 'page' : undefined} className={`relative h-[78px] px-1 ${lang === 'ko' ? 'text-[17px]' : 'text-[15px] leading-tight'} font-bold flex flex-col items-center justify-center gap-0.5 ${tab === tb.k ? 'text-brand-2 bg-brand-soft/60' : 'text-ink-2'}`}>
              <i className={`absolute top-0 left-3 right-3 h-1 rounded-b ${tab === tb.k ? 'bg-brand' : 'bg-transparent'}`} />
              <span className="relative">{tb.icon}{tb.badge ? <><span aria-hidden className="absolute -top-1.5 -right-4 min-w-6 h-6 px-1.5 rounded-full bg-vac text-white text-[14px] leading-6 text-center">{tb.badge}</span><span className="sr-only">{t(', {n}건', { n: tb.badge })}</span></> : null}</span>
              <span className={`text-center ${lang === 'ko' ? 'whitespace-nowrap' : ''}`}>{tb.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
