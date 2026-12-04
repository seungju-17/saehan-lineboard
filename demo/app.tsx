import { useEffect, useMemo, useState } from 'react';
import { Board } from '../src/components/board';
import { Nav, TopBar } from '../src/components/nav';
import { Requests } from '../src/components/requests';
import { People } from '../src/components/people';
import { Dashboard } from '../src/components/dashboard';
import { MonthBoard } from '../src/components/month-board';
import { PrintBoard } from '../src/components/print-board';
import { NoticeView } from '../src/components/notice-view';
import { Staffing } from '../src/components/staffing';
import { VendorView } from '../src/components/vendor-view';
import { noticeBlocks } from '../src/lib/notice';
import { Respond } from '../src/app/(public)/r/[token]/respond';
import { MyWork } from '../src/app/(public)/me/[token]/my-work';
import { adminInbox, allRequests, ensureToken, factoryName, getBoard, getSettings, listAccounts, listPosts, people, requestByToken, weekHoursFor } from '../src/lib/repo';
import { SettingsForm } from '../src/components/settings';
import { Inbox } from '../src/components/inbox';
import { LOGO } from '../src/lib/logo';
import { fmtKo, SHIFT_HOURS, todaySeoul, type Shift } from '../src/lib/shift';
import { refreshSession } from '../src/lib/use-session';
import { setAsk } from '../src/lib/ask';
import { getDb } from './db-shim';
import { usePathname, navigate } from './next-shim';

export let printParams = new URLSearchParams();
export function setPrintParams(p: URLSearchParams): void { printParams = p; }

/** 체험판 로그인: 역할을 고르거나(관리자), 직원 중 한 명으로 들어간다(근무자). 설치판은 아이디·비밀번호와 전화번호 인증을 쓴다. */
function DemoLogin(): React.ReactElement {
  const accounts = listAccounts();
  const ppl = people(getDb(), true).filter((p) => p.phone).slice(0, 400);
  const [pick, setPick] = useState('');
  const [q, setQ] = useState('');
  // 이름을 끝까지 정확히 쳤을 때만 그 사람으로 본다 (띄어쓰기만 무시)
  const norm = (x: string) => x.replace(/\s+/g, '');
  const typed = q.trim() ? ppl.find((p) => norm(p.name) === norm(q)) : undefined;
  const picked = pick || (typed ? String(typed.id) : '');
  async function asAdmin(username: string): Promise<void> {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username }) });
    await refreshSession(); navigate('/today');
  }
  async function asWorker(): Promise<void> {
    const p = ppl.find((x) => String(x.id) === picked); if (!p) return;
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: p.phone, code: '1234' }) });
    await refreshSession(); navigate('/me');
  }
  return (
    <div className="max-w-xl flex flex-col gap-5">
      <div><h1 className="text-[26px] font-bold tracking-tight leading-none">누구로 들어갈까요?</h1><div className="mt-1.5 text-sm text-ink-2">설치판은 아이디·비밀번호(관리자)와 전화번호 인증(근무자)으로 들어갑니다. 체험판은 고르기만 하면 됩니다.</div></div>
      <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">관리자</h2>
        <div className="flex flex-wrap gap-2">{accounts.map((a) => <button key={a.id} onClick={() => asAdmin(a.username)} className="h-11 px-4 rounded-md border border-line bg-white text-[15px] font-semibold hover:border-ink-3">{a.name} <span className="font-normal text-ink-3">· {a.role}</span></button>)}</div>
        <p className="text-xs text-ink-3">팀장만 2공장 「결정」을 할 수 있고, 반장은 직원·설정 메뉴가 보이지 않습니다.</p>
      </section>
      <section className="bg-white border border-line rounded-xl p-5 flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">근무자</h2>
        <div className="flex flex-col gap-1">
          <input value={q} onChange={(e) => { setQ(e.target.value); setPick(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && picked) void asWorker(); }} aria-label="이름 입력" placeholder="이름을 정확히 입력 (예: 김명희)" className="h-11 rounded-md border border-line px-3 text-[15px] bg-white" />
          {q.trim() ? <p className="text-xs" style={typed ? { color: '#2a9d6f' } : undefined}>{typed ? `${typed.name} · ${typed.work_type === '임시' ? '임시' : typed.grp + '조'} · Enter로 들어가기` : <span className="text-ink-3">이름이 끝까지 정확히 맞아야 합니다. 아니면 아래 목록에서 고르세요.</span>}</p> : null}
        </div>
        <div className="flex gap-2">
          <select value={picked} onChange={(e) => { setPick(e.target.value); setQ(''); }} aria-label="근무자 고르기" className="h-11 flex-1 min-w-0 rounded-md border border-line px-3 text-[15px] bg-white"><option value="">이름을 고르세요</option>{ppl.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.work_type === '임시' ? '임시' : p.grp + '조'} · {p.phone}</option>)}</select>
          <button onClick={asWorker} disabled={!picked} className="h-11 px-4 rounded-md bg-brand text-white font-semibold disabled:opacity-40">폰 화면으로</button>
        </div>
        <p className="text-xs text-ink-3">이름을 정확히 치거나 목록에서 고른 뒤 Enter 또는 「폰 화면으로」. 근무자는 폰에서 전화번호를 넣고 문자로 온 인증번호로 한 번 들어오면 그 뒤로는 유지됩니다.</p>
      </section>
    </div>
  );
}

function Mark(): React.ReactElement {
  return <span className="grid grid-cols-2 gap-0.5 w-3.5 h-3.5" aria-hidden><i className="bg-brand rounded-[1px]" /><i className="bg-brand/40 rounded-[1px]" /><i className="bg-brand/40 rounded-[1px]" /><i className="bg-brand rounded-[1px]" /></span>;
}

function Public({ children, back, label }: { children: React.ReactNode; back?: boolean; label?: string }): React.ReactElement {
  return (
    <main className="min-h-screen bg-ground">
      <div className="mx-auto max-w-md min-h-screen bg-white px-5 py-6 pb-24 flex flex-col gap-6">
        <div className="flex items-center gap-2.5 text-ink-3"><img src={LOGO} alt="새한프라텍" className="h-[18px] w-auto" /><span className="text-xs">{label ?? '근무자 휴대폰 화면'}</span></div>
        {children}
        {back !== false && <a href="/today" className="mt-auto text-sm text-ink-3 underline underline-offset-2">담당자 화면으로 돌아가기</a>}
      </div>
    </main>
  );
}

function RespondPage({ token }: { token: string }): React.ReactElement {
  const r = requestByToken(token);
  if (!r) return <p className="text-ink-2">요청을 찾을 수 없습니다.</p>;
  const meTok = ensureToken(r.person_id);
  return (
    <div className="flex flex-col gap-6">
      <p className="text-ink-2">{r.name}님, 대체 근무 부탁드려도 될까요?</p>
      <div>
        <div className="text-3xl font-bold leading-tight">{fmtKo(r.date)}</div>
        <div className="text-3xl font-bold leading-tight">{r.shift} <span className="text-ink-3 text-xl font-medium">{SHIFT_HOURS[r.shift]}</span></div>
      </div>
      <dl className="grid grid-cols-[4rem_1fr] gap-y-2 text-lg">
        <dt className="text-ink-3">공장</dt><dd className="font-medium">{factoryName(r.factory_id)}</dd>
        <dt className="text-ink-3">라인</dt><dd className="font-medium">{r.post_name}</dd>
        <dt className="text-ink-3">제품</dt><dd className="font-medium">{r.product ?? '—'}</dd>
      </dl>
      {r.status === '발송' ? <Respond token={token} minutes={getSettings().expiry_minutes} /> : <div className="text-lg font-semibold">{r.status === '수락' ? '수락했습니다.' : r.status === '거절' ? '거절로 처리되었습니다.' : '마감된 요청입니다.'}</div>}
      <a href={`/me/${meTok}`} className="text-sm text-ink-2 underline underline-offset-2">{r.name}님의 근무 화면 보기</a>
    </div>
  );
}

function PrintView(): React.ReactElement {
  const date = printParams.get('date') ?? '', shift = (printParams.get('shift') ?? '주간') as Shift, factory = Number(printParams.get('factory') ?? 2);
  if (!date) return <p className="text-ink-2">표 화면에서 「인쇄」를 누르면 여기로 옵니다.</p>;
  const b = getBoard(date, shift, factory);
  return <PrintBoard b={b} factoryName={factoryName(factory)} action={<span className="inline-flex items-center gap-2 print:hidden"><span className="text-xs text-ink-3">A4 한 장</span><button onClick={() => window.print()} className="h-10 px-4 rounded-md bg-brand text-white font-semibold">인쇄</button></span>} />;
}

function NoticeDemo(): React.ReactElement {
  const date = printParams.get('date') ?? '', shift = (printParams.get('shift') === '야간' ? '야간' : '주간') as Shift;
  if (!date) return <p className="text-ink-2">표 화면에서 「배치 안내문」을 누르면 여기로 옵니다.</p>;
  return <NoticeView blocks={noticeBlocks(date, shift)} />;
}

function Confirm({ q, onDone }: { q: { message: string; ok?: string; cancel?: string; resolve: (v: boolean) => void } | null; onDone: () => void }): React.ReactElement | null {
  if (!q) return null;
  const answer = (v: boolean): void => { q.resolve(v); onDone(); };
  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-6 overscroll-contain" onClick={() => answer(false)} onKeyDown={(e) => { if (e.key === 'Escape') answer(false); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-msg" className="bg-white rounded-xl p-5 w-full max-w-sm shadow-[0_16px_48px_rgba(27,37,55,0.25)]" onClick={(e) => e.stopPropagation()}>
        <div id="confirm-msg" className="text-[17px] font-semibold leading-snug">{q.message}</div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => answer(false)} className="h-10 px-4 rounded-md border border-line text-[15px] hover:border-ink-3">{q.cancel ?? '취소'}</button>
          <button autoFocus onClick={() => answer(true)} className="h-10 px-5 rounded-md bg-brand text-white text-[15px] font-semibold hover:bg-brand-2">{q.ok ?? '확인'}</button>
        </div>
      </div>
    </div>
  );
}

export function App(): React.ReactElement {
  const path = usePathname();
  const [q, setQ] = useState<{ message: string; ok?: string; cancel?: string; resolve: (v: boolean) => void } | null>(null);
  useEffect(() => { setAsk((message, o) => new Promise<boolean>((resolve) => setQ({ message, ok: o?.ok, cancel: o?.cancel, resolve }))); }, []);
  const requests = useMemo(() => (path === '/requests' ? allRequests() : []), [path]);
  const ppl = useMemo(() => { if (path !== '/people') return []; const h = weekHoursFor(todaySeoul()); return people(getDb(), false).map((p) => ({ ...p, week_hours: h.get(p.id) ?? 0 })); }, [path]);
  const inbox = useMemo(() => (path === '/inbox' ? adminInbox() : { pending: [], events: [] }), [path]);
  let page: React.ReactElement;
  if (path.startsWith('/r/')) return <><Public><RespondPage token={path.slice(3)} /></Public><Confirm q={q} onDone={() => setQ(null)} /></>;
  if (path.startsWith('/me/')) return <Public><MyWork token={path.slice(4)} /></Public>;
  if (path === '/me') return <Public><MyWork /></Public>;
  if (path.startsWith('/v/')) return <Public label="협력 업체 휴대폰 화면"><VendorView token={path.slice(3)} /></Public>;
  if (path === '/requests') page = <Requests key="req" initial={requests} />;
  else if (path === '/people') page = <People key="ppl" initial={ppl} maxHours={getSettings().week_max_hours} shiftHours={getSettings().shift_hours} />;
  else if (path === '/inbox') page = <Inbox key="inbox" initial={inbox} />;
  else if (path === '/settings') page = <SettingsForm key="set" initial={getSettings()} lines={listPosts()} />;
  else if (path === '/dashboard') page = <Dashboard />;
  else if (path === '/month') page = <MonthBoard />;
  else if (path === '/staffing') page = <Staffing />;
  else if (path === '/print') page = <PrintView />;
  else if (path === '/notice') page = <NoticeDemo />;
  else if (path === '/login') page = <DemoLogin />;
  else page = <Board />;
  return (
    <div className="min-h-screen lb-sky flex flex-col">
      <TopBar />
      <div className="flex-1 lg:flex">
        <Nav />
        <div className="flex-1 min-w-0">
          <div className="lb-no-print bg-brand-soft text-brand text-[13px]"><div className="px-4 sm:px-6 lg:px-8 py-1.5 flex flex-wrap items-center gap-x-2"><span className="font-semibold">브라우저 안에서 그대로 실행 중</span><span className="text-brand/80">2025년 8~11월 실제 표와 2026년 11월 예시 월 근무표가 들어 있고 체험판의 「오늘」은 {fmtKo(todaySeoul())}입니다. 11월 말까지는 받아 둔 표가 초안으로 들어 있고, 12월은 설정에서 생산 계획 예시를 올린 뒤 「월 근무표」에서 「이 달 근무표 짜기」로 채워 볼 수 있습니다. 「현황」의 근태 점수는 체험용 예시 근태·대체 요청 기록으로 계산합니다. 새로고침하면 처음 상태로 돌아갑니다. 「나가기」로 역할을 바꿀 수 있습니다.</span></div></div>
          <main className="px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 max-w-[1280px]">{page}</main>
        </div>
      </div>
      <Confirm q={q} onDone={() => setQ(null)} />
    </div>
  );
}
